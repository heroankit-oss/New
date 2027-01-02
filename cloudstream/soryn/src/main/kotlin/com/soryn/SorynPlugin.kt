package com.soryn

import android.content.Context
import com.lagradost.cloudstream3.plugins.CloudstreamPlugin
import com.lagradost.cloudstream3.plugins.Plugin
import com.soryn.core.ui.Fonts

@CloudstreamPlugin
class SorynPlugin : Plugin() {
    override fun load(context: Context) {
        SorynEngine.plugin = this
        com.soryn.core.net.NetClient.init()
        com.soryn.core.js.DeviceLimits.init(context)
        SorynStore.init(context)
        SorynTitles.init(context)
        SorynSettings.init(context)
        Fonts.source = { resources?.assets }

        val all = SorynEngine.variants()
        val enabled = all.filter { SorynSettings.catalogEnabled(it.id) }.ifEmpty { all }
        enabled.forEach { registerMainAPI(SorynProvider(it)) }

        openSettings = { ctx -> openOnMain(ctx) }
    }

    private fun openOnMain(ctx: Context) {
        val main = android.os.Handler(android.os.Looper.getMainLooper())
        val run = Runnable {
            try {
                SorynSettingsUi.show(ctx)
            } catch (t: Throwable) {
                try {
                    android.widget.Toast.makeText(
                        ctx.applicationContext,
                        "Settings error: " + (t.message ?: t.javaClass.simpleName),
                        android.widget.Toast.LENGTH_LONG
                    ).show()
                } catch (_: Throwable) {
                }
            }
        }
        if (android.os.Looper.myLooper() == main.looper) run.run() else main.post(run)
    }
}
