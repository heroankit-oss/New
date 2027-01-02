package com.eclipsia.core.json

import org.json.JSONObject

internal fun JSONObject.text(key: String): String? =
    optString(key, "").takeIf { it.isNotBlank() && it != "null" }
