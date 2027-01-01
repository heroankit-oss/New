package com.soryn

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SorynSettingsTest {
    private fun variant(id: String) = SorynVariant(id, "NetMirror $id", id.uppercase(), true, JSONObject())

    private fun card(title: String) = SorynCard(title, "https://a.example/$title", null, false)

    @Test
    fun displayNamePrefixFollowsSortOrder() {
        val order = listOf("netflix", "prime", "disney", "hotstar", "marvel", "pixar", "starwars")
        val prefixes = order.map { SorynSettings.displayName(variant(it)).first() }
        assertEquals(prefixes.sorted(), prefixes)
        assertEquals(order.size, prefixes.toSet().size)
    }

    @Test
    fun unknownVariantSortsAfterKnownOnes() {
        val known = SorynSettings.displayName(variant("starwars")).first()
        val unknown = SorynSettings.displayName(variant("zzz")).first()
        assertTrue(unknown > known)
    }

    @Test
    fun displayNameUsesShortNameByDefault() {
        assertTrue(SorynSettings.displayName(variant("prime")).endsWith("PRIME"))
    }

    @Test
    fun applyRowsKeepsInsertionOrderWithoutStoredPreferences() {
        val rows = linkedMapOf("Trending" to listOf(card("a")), "Top 10" to listOf(card("b")), "New" to listOf(card("c")))
        assertEquals(listOf("Trending", "Top 10", "New"), SorynSettings.applyRows("netflix", rows).map { it.first })
    }

    @Test
    fun defaultsWithoutInit() {
        assertTrue(SorynSettings.shortNames)
        assertTrue(SorynSettings.catalogEnabled("netflix"))
        assertTrue(SorynSettings.rowOrder("netflix").isEmpty())
        assertTrue(SorynSettings.hiddenRows("netflix").isEmpty())
    }
}
