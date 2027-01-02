package com.eclipsia.core.play

object HeaderRules {
    private val TOKEN = Regex("^[!#$%&'*+\\-.^_`|~0-9A-Za-z]+$")

    private val FORBIDDEN = setOf(
        "range", "accept-encoding", "content-length", "connection", "keep-alive",
        "transfer-encoding", "te", "upgrade", "proxy-connection",
    )

    fun isRequestForbidden(name: String): Boolean = name.lowercase().let { it != "range" && it in FORBIDDEN }

    fun isValid(name: String, value: String): Boolean {
        if (!TOKEN.matches(name)) return false
        for (c in value) {
            if (c == '\t') continue
            if (c < ' ' || c > '~') return false
        }
        return true
    }

    fun sanitize(raw: Map<String, String>): Map<String, String> {
        val out = LinkedHashMap<String, String>()
        val keyByLower = HashMap<String, String>()
        for ((k, v) in raw) {
            val name = k.trim()
            val value = v.trim()
            if (name.isEmpty() || value.isEmpty()) continue
            val lower = name.lowercase()
            if (lower in FORBIDDEN) continue
            if (!isValid(name, value)) continue
            keyByLower[lower]?.let { out.remove(it) }
            keyByLower[lower] = name
            out[name] = value
        }
        return out
    }

    fun find(headers: Map<String, String>, name: String): String? =
        headers.entries.firstOrNull { it.key.equals(name, ignoreCase = true) }?.value

    fun without(headers: Map<String, String>, name: String): Map<String, String> =
        headers.filterKeys { !it.equals(name, ignoreCase = true) }

    fun normalizeUrl(raw: String): String? {
        var u = raw.trim().trim('"', '\'')
        if (u.isEmpty()) return null
        if (u.startsWith("//")) u = "https:$u"
        val lower = u.lowercase()
        if (lower.startsWith("data:")) return if (DataUrls.parsePlaylist(u) != null) u else null
        if (lower.startsWith("magnet:")) return u
        if (!lower.startsWith("http://") && !lower.startsWith("https://")) return null
        u = u.replace("\\/", "/").replace("&amp;", "&")
        return encodeIllegal(u)
    }

    private const val HEX = "0123456789ABCDEF"

    fun encodeIllegal(url: String): String {
        val out = StringBuilder(url.length + 16)
        var i = 0
        while (i < url.length) {
            val cp = url.codePointAt(i)
            val n = Character.charCount(cp)
            val bad = cp <= 0x20 || cp >= 0x7F || cp == '"'.code || cp == '<'.code || cp == '>'.code ||
                cp == '\\'.code || cp == '^'.code || cp == '`'.code || cp == '{'.code || cp == '|'.code || cp == '}'.code
            if (!bad) {
                out.append(url, i, i + n)
            } else {
                for (byte in url.substring(i, i + n).toByteArray(Charsets.UTF_8)) {
                    val v = byte.toInt() and 0xFF
                    out.append('%').append(HEX[v shr 4]).append(HEX[v and 0xF])
                }
            }
            i += n
        }
        return out.toString()
    }
}

object DataUrls {
    class Payload(val base64: Boolean, val data: String)

    private val PLAYLIST_MIMES = setOf(
        "application/vnd.apple.mpegurl", "application/x-mpegurl", "application/mpegurl",
        "audio/mpegurl", "audio/x-mpegurl",
    )

    fun parsePlaylist(url: String): Payload? {
        val u = url.trim()
        if (!u.startsWith("data:", ignoreCase = true)) return null
        val comma = u.indexOf(',')
        if (comma < 0) return null
        val meta = u.substring(5, comma).split(';').map { it.trim().lowercase() }
        if (meta.firstOrNull() !in PLAYLIST_MIMES) return null
        return Payload(base64 = "base64" in meta, data = u.substring(comma + 1))
    }
}
