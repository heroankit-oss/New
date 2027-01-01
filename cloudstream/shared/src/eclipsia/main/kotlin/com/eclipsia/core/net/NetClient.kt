package com.eclipsia.core.net

import com.eclipsia.core.play.HeaderRules
import com.lagradost.cloudstream3.app
import kotlinx.coroutines.CancellationException
import okhttp3.Dns
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.nio.charset.Charset
import java.util.concurrent.TimeUnit

class NetResponse(
    val code: Int,
    val bytes: ByteArray,
    private val charset: String,
    val retryAfter: String?,
    val finalUrl: String,
    val contentType: String? = null,
    val etag: String? = null,
) {
    val text: String by lazy {
        val cs = runCatching { Charset.forName(charset) }.getOrDefault(Charsets.UTF_8)
        String(bytes, cs)
    }
}

class PeekResult(val response: NetResponse?, val blocked: Boolean)

object NetClient {
    const val DEFAULT_UA =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36"
    const val JSON_MAX_BYTES = 4L * 1_048_576
    const val IMAGE_MAX_BYTES = 5L * 1_048_576
    private const val DEFAULT_TIMEOUT_MS = 15_000L

    private fun hostDns(): Dns = app.baseClient.dns

    private class State(
        val policy: AddressPolicy,
        val cleartext: Set<String>,
        direct: (String) -> Boolean,
        dns: Dns,
    ) {
        val plain: OkHttpClient = NetPolicy.client(dns, policy, followRedirects = false, direct = direct)
        val following: OkHttpClient = NetPolicy.client(dns, policy, followRedirects = true, direct = direct)
    }

    @Volatile
    private var state: State? = null

    fun init(
        policy: AddressPolicy = AddressPolicy.Default,
        cleartext: Set<String> = emptySet(),
        directHosts: Set<String> = emptySet(),
        dns: Dns? = null,
    ) {
        state = State(policy, cleartext.map { it.lowercase() }.toSet(), { it in directHosts }, dns ?: hostDns())
    }

    private fun current(): State = checkNotNull(state) { "NetClient.init was not called" }

    fun policy(): AddressPolicy = current().policy

    fun client(followRedirects: Boolean): OkHttpClient =
        current().let { if (followRedirects) it.following else it.plain }

    fun cleartextAllowed(url: HttpUrl): Boolean = "${url.host.lowercase()}:${url.port}" in current().cleartext

    private fun permitted(url: HttpUrl, allowCleartext: Boolean): Boolean {
        if (!url.isHttps && !allowCleartext && !cleartextAllowed(url)) return false
        return current().policy.literalAllowed(url.host)
    }

    private fun build(url: String, headers: Map<String, String>): Request.Builder? {
        val parsed = url.trim().toHttpUrlOrNull() ?: return null
        val builder = Request.Builder().url(parsed)
        var hasAgent = false
        for ((k, v) in headers) {
            if (!HeaderRules.isValid(k, v) || HeaderRules.isRequestForbidden(k)) continue
            if (k.equals("user-agent", true)) hasAgent = true
            builder.header(k, v)
        }
        if (!hasAgent) builder.header("User-Agent", DEFAULT_UA)
        return builder
    }

    private suspend fun call(
        builder: Request.Builder,
        timeoutMs: Long,
        maxBytes: Long,
        allowCleartext: Boolean,
    ): NetResponse? {
        val request = builder.build()
        if (!permitted(request.url, allowCleartext)) return null
        return try {
            val client = current().following.newBuilder()
                .callTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                .build()
            client.newCall(request).readWith { resp ->
                val source = resp.body.source()
                source.request(maxBytes + 1)
                if (source.buffer.size > maxBytes) {
                    null
                } else {
                    NetResponse(
                        resp.code,
                        source.buffer.readByteArray(),
                        resp.body.contentType()?.charset()?.name() ?: "utf-8",
                        resp.header("Retry-After"),
                        resp.request.url.toString(),
                        etag = resp.header("ETag"),
                    )
                }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            null
        }
    }

    suspend fun peek(
        url: String,
        headers: Map<String, String>,
        maxBytes: Long,
        timeoutMs: Long,
        allowCleartext: Boolean,
    ): PeekResult {
        val builder = build(url, headers) ?: return PeekResult(null, false)
        val request = builder.get().build()
        if (!permitted(request.url, allowCleartext)) return PeekResult(null, true)
        return try {
            val client = current().following.newBuilder()
                .callTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                .build()
            val response = client.newCall(request).readWith { resp ->
                val source = resp.body.source()
                source.request(maxBytes)
                val count = minOf(source.buffer.size, maxBytes)
                NetResponse(
                    resp.code,
                    source.buffer.readByteArray(count),
                    resp.body.contentType()?.charset()?.name() ?: "utf-8",
                    resp.header("Retry-After"),
                    resp.request.url.toString(),
                    resp.header("Content-Type"),
                )
            }
            PeekResult(response, false)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            PeekResult(null, e.message == "blocked")
        }
    }

    suspend fun get(
        url: String,
        headers: Map<String, String> = emptyMap(),
        timeoutMs: Long = DEFAULT_TIMEOUT_MS,
        maxBytes: Long = JSON_MAX_BYTES,
        allowCleartext: Boolean = false,
    ): NetResponse? {
        val builder = build(url, headers) ?: return null
        return call(builder.get(), timeoutMs, maxBytes, allowCleartext)
    }

    suspend fun head(
        url: String,
        headers: Map<String, String> = emptyMap(),
        timeoutMs: Long = DEFAULT_TIMEOUT_MS,
        allowCleartext: Boolean = false,
    ): NetResponse? {
        val builder = build(url, headers) ?: return null
        return call(builder.head(), timeoutMs, JSON_MAX_BYTES, allowCleartext)
    }

    suspend fun postJson(
        url: String,
        json: String,
        headers: Map<String, String> = emptyMap(),
        timeoutMs: Long = DEFAULT_TIMEOUT_MS,
        maxBytes: Long = JSON_MAX_BYTES,
        allowCleartext: Boolean = false,
    ): NetResponse? {
        val builder = build(url, headers) ?: return null
        return call(builder.post(json.toRequestBody("application/json".toMediaTypeOrNull())), timeoutMs, maxBytes, allowCleartext)
    }
}
