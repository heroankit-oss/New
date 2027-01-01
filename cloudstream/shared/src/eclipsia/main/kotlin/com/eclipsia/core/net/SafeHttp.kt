package com.eclipsia.core.net

import android.util.Base64
import com.eclipsia.core.VariantHooks
import com.eclipsia.core.play.HeaderRules
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.io.InterruptedIOException
import java.net.UnknownHostException
import javax.net.ssl.SSLException
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong

class HttpBudget(
    private val maxRequests: Int = DEFAULT_MAX_REQUESTS,
    private val maxTotalBytes: Long = DEFAULT_MAX_TOTAL_BYTES,
) {
    companion object {
        const val DEFAULT_MAX_REQUESTS = 250
        const val DEFAULT_MAX_TOTAL_BYTES = 64L * 1024 * 1024
    }

    private val requests = AtomicInteger(0)
    private val bytes = AtomicLong(0)

    fun tryStartRequest(): Boolean = requests.incrementAndGet() <= maxRequests
    fun addBytes(n: Long): Boolean = bytes.addAndGet(n) <= maxTotalBytes
}

object SafeHttp {
    const val DEFAULT_UA = NetClient.DEFAULT_UA

    private const val TMDB_HOST = "api.themoviedb.org"
    private const val MAX_BODY_BYTES = 4 * 1_048_576
    private const val MAX_HEADER_CHARS = 8 * 1024
    private const val MAX_REDIRECTS = 10
    private const val GLOBAL_IN_FLIGHT = 64
    private const val TMDB_TTL_MS = 10 * 60_000L
    private const val TMDB_CACHE_ENTRIES = 96
    private const val TMDB_CACHE_MAX_CHARS = 768 * 1024
    private const val TRUNCATED = "\n...[truncated]"
    private val METHODS = setOf("GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS")
    private val REDIRECT_CODES = setOf(301, 302, 303, 307, 308)

    private val gate = Semaphore(GLOBAL_IN_FLIGHT)

    private class Shared(val json: String, val status: Int)

    private class Cached(val json: String, val expiresAtMs: Long)

    private val inflight = ConcurrentHashMap<String, Deferred<Shared>>()
    private val shareScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val tmdbCache = object : LinkedHashMap<String, Cached>(64, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Cached>?): Boolean =
            size > TMDB_CACHE_ENTRIES
    }

    private fun nowMs(): Long = System.nanoTime() / 1_000_000L

    private fun tmdbCacheKey(u: HttpUrl): String {
        val clean = VariantHooks.tmdb.stripKey(u)
        val params = ArrayList<String>()
        for (name in clean.queryParameterNames.sorted()) {
            for (value in clean.queryParameterValues(name)) {
                val v = value ?: ""
                if (name == "language" && v.equals("en-US", ignoreCase = true)) continue
                params.add("$name=$v")
            }
        }
        return "tmdb|" + clean.encodedPath + "|" + params.sorted().joinToString("&")
    }

    suspend fun prefetchTmdb(mediaType: String, tmdbId: String, season: Int?) {
        if (!VariantHooks.tmdb.enabled() || tmdbId.isEmpty() || !tmdbId.all { it.isDigit() }) return
        if (mediaType != "movie" && mediaType != "tv") return
        val base = "https://$TMDB_HOST/3/$mediaType/$tmdbId"
        val urls = ArrayList<String>()
        urls.add(base)
        if (mediaType == "tv" && season != null) urls.add("$base/season/$season")
        coroutineScope {
            for (u in urls) {
                launch {
                    runCatching { execute(HttpBudget(), u, "GET", "{}", "", false, false, null) }
                }
            }
        }
    }

    private val client: OkHttpClient get() = NetClient.client(followRedirects = false)

    internal fun interface Transport {
        suspend fun send(request: Request, cookies: CookieStore?): Raw
    }

    @Volatile
    internal var transport: Transport? = null

    private fun display(u: HttpUrl): String = if (VariantHooks.tmdb.isApi(u)) VariantHooks.tmdb.stripKey(u).toString() else u.toString()

    internal class Raw(
        val code: Int,
        val message: String,
        val finalUrl: String,
        val headers: JSONObject,
        val bytes: ByteArray,
        val truncated: Boolean,
        val charset: String,
        val location: String?,
        val base: HttpUrl,
    )

    private suspend fun send(request: Request, cookies: CookieStore?): Raw {
        transport?.let { return it.send(request, cookies) }
        return sendOverNetwork(request, cookies)
    }

    private suspend fun sendOverNetwork(request: Request, cookies: CookieStore?): Raw =
        client.newCall(request).readWith { resp ->
            cookies?.save(resp.request.url, resp.headers)
            var truncated = false
            val bytes: ByteArray = resp.body.let { rb ->
                val source = rb.source()
                source.request((MAX_BODY_BYTES + 1).toLong())
                truncated = source.buffer.size > MAX_BODY_BYTES
                source.buffer.readByteArray(minOf(source.buffer.size, MAX_BODY_BYTES.toLong()))
            }

            val out = JSONObject()
            for (name in resp.headers.names()) {
                var joined = resp.headers.values(name).joinToString(",")
                if (joined.length > MAX_HEADER_CHARS) joined = joined.take(MAX_HEADER_CHARS) + TRUNCATED
                out.put(name.lowercase(), joined)
            }
            Raw(
                resp.code, resp.message, resp.request.url.toString(), out, bytes, truncated,
                resp.body.contentType()?.charset()?.name() ?: "utf-8",
                resp.header("Location"), resp.request.url,
            )
        }

    private fun failure(url: String, why: String): String =
        JSONObject()
            .put("status", 0)
            .put("statusText", why)
            .put("url", url)
            .put("headers", JSONObject())
            .put("b64", "")
            .put("charset", "utf-8")
            .put("truncated", false)
            .toString()

    private fun upgrade(u: HttpUrl): HttpUrl =
        u.newBuilder().scheme("https").apply { if (u.port == 80) port(443) }.build()

    private fun String.toHttpUrlOrNullSafe(): HttpUrl? {
        val trimmed = trim()
        val lower = trimmed.lowercase()
        if (!lower.startsWith("http://") && !lower.startsWith("https://")) return null
        return trimmed.toHttpUrlOrNull()
    }

    suspend fun execute(
        budget: HttpBudget,
        url: String,
        method: String,
        headersJson: String,
        bodyB64: String,
        hasBody: Boolean,
        follow: Boolean,
        cookies: CookieStore? = null,
    ): String {
        val shareable = cookies == null && !hasBody && method.equals("GET", ignoreCase = true)
        if (!shareable) {
            return executeRaw(budget, url, method, headersJson, bodyB64, hasBody, follow, cookies, null)
        }

        val parsed = url.toHttpUrlOrNullSafe()
        val isTmdb = parsed != null && VariantHooks.tmdb.isApi(parsed)
        val key = if (isTmdb) tmdbCacheKey(parsed) else (if (follow) "f|" else "n|") + url + "|" + headersJson

        if (isTmdb) {
            val hit = synchronized(tmdbCache) { tmdbCache[key] }
            if (hit != null && hit.expiresAtMs > nowMs()) return hit.json
        }

        var created = false
        val deferred = inflight[key] ?: run {
            val d = shareScope.async(start = CoroutineStart.LAZY) {
                val sink = IntArray(1)
                val json = executeRaw(budget, url, method, headersJson, bodyB64, hasBody, follow, null, sink)
                Shared(json, sink[0])
            }
            val prev = inflight.putIfAbsent(key, d)
            if (prev != null) {
                d.cancel()
                prev
            } else {
                created = true
                d.invokeOnCompletion { inflight.remove(key, d) }
                d.start()
                d
            }
        }

        val shared = try {
            deferred.await()
        } catch (e: CancellationException) {
            currentCoroutineContext().ensureActive()
            null
        }

        if (shared != null) {
            if (isTmdb && shared.status in 200..299 && shared.json.length <= TMDB_CACHE_MAX_CHARS) {
                synchronized(tmdbCache) { tmdbCache[key] = Cached(shared.json, nowMs() + TMDB_TTL_MS) }
            }
            if (created || shared.status != 0) return shared.json
        }
        return executeRaw(budget, url, method, headersJson, bodyB64, hasBody, follow, cookies, null)
    }

    private suspend fun executeRaw(
        budget: HttpBudget,
        url: String,
        method: String,
        headersJson: String,
        bodyB64: String,
        hasBody: Boolean,
        follow: Boolean,
        cookies: CookieStore?,
        statusSink: IntArray?,
    ): String {
        var shown = ""
        try {
            var current = url.toHttpUrlOrNullSafe() ?: return failure("", "request failed")
            shown = display(current)

            var m = method.uppercase()
            if (m !in METHODS) return failure(shown, "request failed")

            val headers = LinkedHashMap<String, String>()
            val parsedHeaders = JSONObject(headersJson)
            var hasUserAgent = false
            var contentType: String? = null
            for (key in parsedHeaders.keys()) {
                val value = parsedHeaders.optString(key)
                if (key.equals("host", true) || HeaderRules.isRequestForbidden(key)) continue
                if (!HeaderRules.isValid(key, value)) continue
                if (key.equals("content-type", true)) contentType = value
                if (key.equals("user-agent", true)) hasUserAgent = true
                headers[key] = value
            }
            if (!hasUserAgent) headers["User-Agent"] = DEFAULT_UA

            var bodyBytes: ByteArray? =
                if (m == "GET" || m == "HEAD") null
                else if (hasBody) Base64.decode(bodyB64, Base64.DEFAULT) else ByteArray(0)

            var hops = 0
            while (true) {
                if (!NetClient.policy().literalAllowed(current.host)) return failure(display(current), "blocked")
                if (!budget.tryStartRequest()) return failure(display(current), "quota exceeded")

                val hop = VariantHooks.tmdb.apply(current, headers)
                    ?: return failure(display(current), "tmdb token missing")
                var wire = hop.url
                var upgraded = false
                if (!wire.isHttps && !NetClient.cleartextAllowed(wire)) {
                    wire = upgrade(wire)
                    upgraded = true
                }
                val builder = Request.Builder().url(wire)
                for ((k, v) in hop.headers) builder.header(k, v)
                if (cookies != null && hop.headers.keys.none { it.equals("cookie", true) }) {
                    cookies.header(wire)?.let { builder.header("Cookie", it) }
                }
                val body = bodyBytes?.let {
                    val type = contentType
                        ?: if (m == "POST") "application/x-www-form-urlencoded" else "application/json"
                    it.toRequestBody(type.toMediaTypeOrNull())
                }
                builder.method(m, body)

                val raw = try {
                    gate.withPermit { send(builder.build(), cookies) }
                } catch (e: IOException) {
                    if (upgraded && e !is InterruptedIOException) return failure(display(current), "cleartext blocked")
                    throw e
                }
                if (!budget.addBytes(raw.bytes.size.toLong())) return failure(display(current), "quota exceeded")

                if (follow && raw.code in REDIRECT_CODES && raw.location != null) {
                    if (++hops > MAX_REDIRECTS) return failure(display(current), "too many redirects")
                    val next = raw.base.resolve(raw.location)
                    if (next == null || !RedirectRules.allowed(raw.base, next)) {
                        return failure(display(current), "request failed")
                    }
                    val kept = RedirectRules.onHop(raw.base, next, headers)
                    if (kept !== headers) {
                        headers.clear()
                        headers.putAll(kept)
                    }
                    if (raw.code == 303 || ((raw.code == 301 || raw.code == 302) && m == "POST")) {
                        m = "GET"
                        bodyBytes = null
                        contentType = null
                        headers.keys.removeAll { it.equals("content-type", true) }
                    }
                    current = next
                    continue
                }

                statusSink?.set(0, raw.code)
                return JSONObject()
                    .put("status", raw.code)
                    .put("statusText", raw.message)
                    .put("url", raw.finalUrl)
                    .put("headers", raw.headers)
                    .put("b64", Base64.encodeToString(raw.bytes, Base64.NO_WRAP))
                    .put("charset", raw.charset)
                    .put("truncated", raw.truncated)
                    .toString()
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: UnknownHostException) {
            return failure(shown, "dns")
        } catch (e: SSLException) {
            return failure(shown, "tls")
        } catch (e: InterruptedIOException) {
            return failure(shown, "timeout")
        } catch (e: IOException) {
            return failure(shown, if (e.message == "blocked") "blocked" else "request failed")
        } catch (_: Exception) {
            return failure(shown, "request failed")
        }
    }
}
