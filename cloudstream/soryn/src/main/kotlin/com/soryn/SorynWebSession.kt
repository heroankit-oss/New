package com.soryn

import com.lagradost.cloudstream3.app
import com.lagradost.cloudstream3.network.CloudflareKiller
import com.lagradost.cloudstream3.utils.Qualities
import java.net.URLEncoder
import org.json.JSONArray
import org.json.JSONObject

class SorynWebPlaylist(
    val referer: String,
    val streams: List<WebStream>,
    val subs: List<WebSub>,
) {
    class WebStream(val url: String, val label: String, val quality: Int)
    class WebSub(val label: String, val url: String)
}

object SorynWebSession {
    private const val WEB_UA =
        "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Mobile Safari/537.36"
    private const val CF_MSG =
        "Cloudflare verification needed - open the site in a browser once, pass the check, then re-paste the cookies"

    private val killer by lazy { CloudflareKiller() }
    private var seededHost: String? = null

    fun enabled(): Boolean = SorynSettings.webCookie.isNotBlank() && SorynSettings.webDomain.isNotBlank()

    fun seedCookies() {
        val host = host() ?: return
        val cookie = SorynSettings.webCookie
        if (cookie.isBlank()) return
        if (seededHost == host && killer.savedCookies.containsKey(host)) return
        runCatching { killer.savedCookies[host] = CloudflareKiller.parseCookieMap(cookie) }
        seededHost = host
    }

    private fun host(): String? = SorynSettings.webDomain.trim().takeIf { it.isNotBlank() }

    suspend fun resolve(id: String, title: String): SorynWebPlaylist? {
        if (!enabled() || id.isBlank()) return null
        val base = "https://" + host()!!.trimEnd('/')
        seedCookies()
        val home = "$base/home"
        val xhrHeaders = mapOf(
            "Accept" to "application/json, text/javascript, */*; q=0.01",
            "Accept-Language" to "en-IN,en-US;q=0.9,en;q=0.8",
            "X-Requested-With" to "XMLHttpRequest",
            "User-Agent" to WEB_UA,
            "Referer" to home,
        )
        val token = runCatching { fetchToken(base, id, xhrHeaders) }.getOrNull() ?: return null
        val tm = System.currentTimeMillis() / 1000
        val url = "$base/playlist.php?id=$id&t=${URLEncoder.encode(title.ifBlank { "Play" }, "UTF-8")}&tm=$tm&h=${URLEncoder.encode(token, "UTF-8")}"
        val referer = "$base/play.php?id=$id&in=$token"
        val resp = runCatching {
            app.get(url, headers = xhrHeaders + mapOf("Referer" to referer), interceptor = killer)
        }.getOrNull() ?: return null
        if (resp.statusCode == 403 || resp.statusCode == 503) throw IllegalStateException(CF_MSG)
        val text = resp.text.trim()
        if (text.isEmpty()) return null
        val parsed = parsePlaylist(text, base) ?: return null
        return SorynWebPlaylist(referer = home, streams = parsed.streams, subs = parsed.subs)
    }

    private suspend fun fetchToken(base: String, id: String, xhrHeaders: Map<String, String>): String? {
        val post = runCatching {
            app.post("$base/play.php", data = mapOf("id" to id), headers = xhrHeaders, interceptor = killer).text.trim()
        }.getOrNull().orEmpty()
        extractToken(post)?.let { return it }
        val get = runCatching {
            app.get("$base/play.php?id=$id", headers = xhrHeaders, interceptor = killer).text.trim()
        }.getOrNull().orEmpty()
        return extractToken(get)
    }

    fun extractToken(text: String): String? {
        val body = text.trim()
        if (body.isEmpty()) return null
        val cleaned = if (body.startsWith("[")) {
            val arr = runCatching { JSONArray(body) }.getOrNull() ?: body
            (arr as? JSONArray)?.optJSONObject(0)?.toString() ?: body
        } else body
        val json = runCatching { JSONObject(cleaned) }.getOrNull()
        if (json != null) {
            for (k in listOf("h", "in", "token", "link")) {
                val v = json.optString(k).trim()
                if (v.isNotBlank() && !v.startsWith("http")) return v
            }
        }
        return Regex("[?&](?:in|h)=([A-Za-z0-9:._-]{20,})").find(body)?.groupValues?.get(1)
    }

    fun parsePlaylist(text: String, base: String): SorynWebPlaylist? {
        var body = text.trim()
        if (body.isEmpty()) return null
        if (body.startsWith("[")) {
            val arr = runCatching { JSONArray(body) }.getOrNull() ?: return null
            body = arr.optJSONObject(0)?.toString() ?: return null
        }
        val obj = runCatching { JSONObject(body) }.getOrNull() ?: return null
        val streams = ArrayList<SorynWebPlaylist.WebStream>()
        val src = obj.optJSONArray("sources")
        if (src != null) {
            for (i in 0 until src.length()) {
                val s = src.optJSONObject(i) ?: continue
                val file = s.optString("file").trim()
                if (file.isEmpty()) continue
                val label = s.optString("label").trim()
                streams.add(SorynWebPlaylist.WebStream(fixUrl(file, base), label, qualityOf(label)))
            }
        }
        if (streams.isEmpty()) {
            val single = obj.optString("file").trim()
            if (single.isNotEmpty()) streams.add(SorynWebPlaylist.WebStream(fixUrl(single, base), "", Qualities.Unknown.value))
        }
        if (streams.isEmpty()) return null
        val subs = ArrayList<SorynWebPlaylist.WebSub>()
        val tracks = obj.optJSONArray("tracks")
        if (tracks != null) {
            for (i in 0 until tracks.length()) {
                val t = tracks.optJSONObject(i) ?: continue
                val kind = t.optString("kind")
                if (!kind.equals("captions", true) && !kind.equals("subtitles", true)) continue
                val f = t.optString("file").trim()
                if (f.isEmpty()) continue
                val label = t.optString("label").ifBlank { t.optString("name") }.ifBlank { "Subtitles" }
                subs.add(SorynWebPlaylist.WebSub(label, fixSubUrl(f)))
            }
        }
        return SorynWebPlaylist(referer = "$base/home", streams = streams, subs = subs)
    }

    private fun fixUrl(file: String, base: String): String = when {
        file.startsWith("http") -> file
        file.startsWith("//") -> "https:$file"
        else -> base + file
    }

    private fun fixSubUrl(file: String): String = when {
        file.startsWith("http") -> file
        file.startsWith("//") -> "https:$file"
        else -> "https://subscdn.top$file"
    }

    private fun qualityOf(label: String): Int = when {
        label.contains("1080", true) || label.contains("Full HD", true) -> Qualities.P1080.value
        label.contains("720", true) || label.contains("Mid HD", true) -> Qualities.P720.value
        label.contains("480", true) || label.contains("Low HD", true) -> Qualities.P480.value
        label.contains("360", true) -> Qualities.P360.value
        else -> Qualities.Unknown.value
    }
}
