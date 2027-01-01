package com.soryn

import java.io.File
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SorynSourceTest {
    private val source = JSONObject(File("src/main/assets/core/source.json").readText())

    @Test
    fun hasRequiredFields() {
        listOf("id", "name", "baseUrl").forEach { assertTrue(it, source.optString(it).isNotBlank()) }
        assertTrue(source.optInt("version", 0) >= 1)
        assertTrue(source.getString("baseUrl").startsWith("https://"))
    }

    @Test
    fun variantsAreUniqueAndComplete() {
        val variants = source.getJSONArray("variants")
        assertTrue(variants.length() > 0)
        val ids = (0 until variants.length()).map { variants.getJSONObject(it).getString("id") }
        assertEquals(ids.size, ids.toSet().size)
        for (i in 0 until variants.length()) {
            val v = variants.getJSONObject(i)
            assertTrue(v.getString("name").isNotBlank())
            assertTrue(v.getString("shortName").isNotBlank())
            assertEquals(v.getString("id"), v.getJSONObject("config").getString("providerId"))
        }
    }

    @Test
    fun typesAreKnown() {
        val types = source.getJSONArray("types")
        val values = (0 until types.length()).map { types.getString(it) }
        assertFalse(values.isEmpty())
        assertTrue(values.all { it == "movie" || it == "series" })
    }
}
