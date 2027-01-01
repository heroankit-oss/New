val corePackage = extra["corePackage"] as String
val coreVariant = extra["coreVariant"] as String

val commonCore = listOf(
    "AppRestart.kt",
    "Memo.kt",
    "js/AssetReader.kt",
    "js/EventLoop.kt",
    "js/HostExtras.kt",
    "js/RhinoEngine.kt",
    "js/Sandbox.kt",
    "json/Json.kt",
    "map/StreamParser.kt",
    "net/AddressPolicy.kt",
    "net/CookieStore.kt",
    "net/ExtraRoots.kt",
    "net/NetPolicy.kt",
    "net/NetClient.kt",
    "net/SafeHttp.kt",
    "net/TmdbHook.kt",
    "net/RedirectRules.kt",
    "play/PlaybackRules.kt",
    "source/SourceIntegrity.kt",
    "ui/Fonts.kt",
    "ui/SettingsDialog.kt",
    "ui/Ui.kt",
)

val generatedCore = layout.buildDirectory.dir("generated/sharedCore/kotlin")

val generateSharedCore = tasks.register<Sync>("generateSharedCore") {
    duplicatesStrategy = DuplicatesStrategy.EXCLUDE
    from(rootProject.file("shared/src/$coreVariant/main/kotlin"))
    from(rootProject.file("shared/src/eclipsia/main/kotlin/com/eclipsia/core")) {
        include(commonCore)
        filter { it.replace("com.eclipsia", "com.$corePackage") }
        into("com/$corePackage/core")
    }
    into(generatedCore)
}

@Suppress("UNCHECKED_CAST")
val addKotlinSrcDir = rootProject.extra["addKotlinSrcDir"] as (Project, Any) -> Unit
addKotlinSrcDir(project, generatedCore.get().asFile)

tasks.configureEach {
    val n = name
    if (n != "generateSharedCore" &&
        ((n.startsWith("compile") && n.endsWith("Kotlin")) ||
            n.startsWith("ksp") || n.startsWith("kapt") ||
            n.startsWith("lint") || n.endsWith("LintModel") ||
            n.contains("SourcesJar", ignoreCase = true))
    ) {
        dependsOn(generateSharedCore)
    }
}
