package com.eclipsia.core

import android.content.Context
import android.content.Intent
import kotlin.system.exitProcess

object AppRestart {
    fun prompt(ctx: Context, beforeShow: () -> Unit = {}) {
        try {
            beforeShow()
        } catch (_: Exception) {
        }
        val app = ctx.applicationContext
        val found = try {
            app.packageManager.getLaunchIntentForPackage(app.packageName)?.component
        } catch (_: Exception) {
            null
        }
        val component = found ?: return
        try {
            app.startActivity(Intent.makeRestartActivityTask(component))
        } catch (_: Exception) {
            return
        }
        exitProcess(0)
    }
}