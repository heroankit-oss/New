package com.soryn.core

import java.io.File
import org.junit.Assert.assertTrue
import org.junit.Test
import org.mozilla.javascript.Context

class SorynScriptCompileTest {
    private val assets = File("src/main/assets/core")
    private val shims = File("../shared/src/soryn/main/assets/shim")
    private val commonShims = File("../shared/assets/shim")

    private fun scripts(): List<File> = listOf(
        File(commonShims, "shim-common.js"),
        File(shims, "contract-soryn.js"),
        File(assets, "catalog.js"),
        File(assets, "stream.js"),
    )

    @Suppress("DEPRECATION")
    private fun <T> rhino(block: (Context) -> T): T {
        val cx = Context.enter()
        try {
            cx.optimizationLevel = -1
            cx.languageVersion = Context.VERSION_ES6
            return block(cx)
        } finally {
            Context.exit()
        }
    }

    @Test
    fun scriptFilesExist() {
        scripts().forEach { assertTrue(it.path, it.isFile) }
    }

    @Test
    fun everyScriptCompilesUnderRhino() {
        rhino { cx ->
            scripts().forEach { f ->
                cx.compileString(f.readText(), f.name, 1, null)
            }
        }
    }

    @Test
    fun scriptsAreFreeOfEs6OnlySyntax() {
        val banned = listOf(
            Regex("""\basync\s+function"""),
            Regex("""\bawait\s"""),
            Regex("""\blet\s+[A-Za-z_$]"""),
            Regex("""\bconst\s+[A-Za-z_$]"""),
            Regex("""=>"""),
            Regex("""`"""),
        )
        scripts().filter { it.parentFile == assets }.forEach { f ->
            val text = f.readText()
            banned.forEach { assertTrue(f.name + " " + it.pattern, !it.containsMatchIn(text)) }
        }
    }
}
