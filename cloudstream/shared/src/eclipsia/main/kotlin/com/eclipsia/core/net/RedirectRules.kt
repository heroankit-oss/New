package com.eclipsia.core.net

import okhttp3.HttpUrl

object RedirectRules {
    private val CROSS_ORIGIN_KEEP = setOf("accept", "accept-language", "user-agent", "content-type", "range", "referer")

    fun sameOrigin(a: HttpUrl, b: HttpUrl): Boolean = a.scheme == b.scheme && a.host == b.host && a.port == b.port

    fun allowed(from: HttpUrl, to: HttpUrl): Boolean =
        (to.scheme == "http" || to.scheme == "https") && !(from.isHttps && !to.isHttps)

    fun originOf(url: HttpUrl): String {
        val default = HttpUrl.defaultPort(url.scheme)
        val host = if (url.host.contains(':')) "[${url.host}]" else url.host
        return "${url.scheme}://$host${if (url.port == default) "" else ":${url.port}"}/"
    }

    fun onHop(from: HttpUrl, to: HttpUrl, headers: Map<String, String>): Map<String, String> {
        if (sameOrigin(from, to)) return headers
        val out = LinkedHashMap<String, String>()
        for ((k, v) in headers) {
            val lower = k.lowercase()
            if (lower !in CROSS_ORIGIN_KEEP) continue
            if (lower == "referer") out[k] = originOf(from) else out[k] = v
        }
        return out
    }
}
