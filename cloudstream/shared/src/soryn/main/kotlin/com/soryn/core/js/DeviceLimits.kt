package com.soryn.core.js

import android.app.ActivityManager
import android.app.UiModeManager
import android.content.Context
import android.content.res.Configuration

object DeviceLimits {
    private const val TV_IN_FLIGHT = 9
    private const val MOBILE_IN_FLIGHT = 18

    @Volatile
    private var appContext: Context? = null

    @Volatile
    private var cached: Int? = null

    fun init(context: Context) {
        appContext = context.applicationContext ?: context
        cached = null
    }

    fun maxInFlight(): Int {
        cached?.let { return it }
        val c = appContext ?: return MOBILE_IN_FLIGHT
        val tv = runCatching {
            (c.getSystemService(Context.UI_MODE_SERVICE) as UiModeManager).currentModeType ==
                Configuration.UI_MODE_TYPE_TELEVISION
        }.getOrDefault(false)
        val lowRam = runCatching {
            (c.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).isLowRamDevice
        }.getOrDefault(false)
        val value = if (tv || lowRam) TV_IN_FLIGHT else MOBILE_IN_FLIGHT
        cached = value
        return value
    }
}
