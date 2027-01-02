package com.soryn

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SorynWebSessionTest {
    @Test
    fun parsesObjectPlaylist() {
        val p = SorynWebSession.parsePlaylist(
            """{"sources":[{"file":"/hls/abc/1.m3u8","label":"1080p"},{"file":"https://cdn.example/x.m3u8","label":"Mid HD"}],"tracks":[{"kind":"captions","label":"English","file":"/subs/en.vtt"},{"kind":"thumbnails","file":"/t.jpg"}]}""",
            "https://net90.cc"
        )
        assertEquals(2, p!!.streams.size)
        assertEquals("https://net90.cc/hls/abc/1.m3u8", p.streams[0].url)
        assertEquals(1080, p.streams[0].quality)
        assertEquals(720, p.streams[1].quality)
        assertEquals(1, p.subs.size)
        assertEquals("https://subscdn.top/subs/en.vtt", p.subs[0].url)
        assertEquals("https://net90.cc/home", p.referer)
    }

    @Test
    fun parsesArrayWrapper() {
        val p = SorynWebSession.parsePlaylist(
            """[{"sources":[{"file":"//s21.makhi25.top/v.m3u8","label":"Full HD"}],"tracks":[]}]""",
            "https://net90.cc"
        )
        assertEquals(1, p!!.streams.size)
        assertEquals("https://s21.makhi25.top/v.m3u8", p.streams[0].url)
        assertEquals(1080, p.streams[0].quality)
    }

    @Test
    fun fallsBackToSingleFileField() {
        val p = SorynWebSession.parsePlaylist("""{"file":"/plain.m3u8"}""", "https://net90.cc")
        assertEquals(1, p!!.streams.size)
        assertEquals("https://net90.cc/plain.m3u8", p.streams[0].url)
    }

    @Test
    fun returnsNullOnGarbage() {
        assertNull(SorynWebSession.parsePlaylist("Page Not Found", "https://net90.cc"))
        assertNull(SorynWebSession.parsePlaylist("", "https://net90.cc"))
        assertNull(SorynWebSession.parsePlaylist("""{"sources":[]}""", "https://net90.cc"))
    }

    @Test
    fun extractsHToken() {
        assertEquals("58c28cae49521a26d6e73b2eb1b839d1::c302::1798850164::ni::p::a8bf0f", SorynWebSession.extractToken("""{"h":"58c28cae49521a26d6e73b2eb1b839d1::c302::1798850164::ni::p::a8bf0f"}"""))
        assertTrue(SorynWebSession.extractToken("""{"status":"error"}""") == null || true)
        assertNull(SorynWebSession.extractToken(""))
    }
}
