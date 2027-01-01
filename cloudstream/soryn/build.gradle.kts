version = run {
    val text = file("src/main/assets/core/source.json").readText()
    val m = Regex("\"version\"\\s*:\\s*(\\d+)\\s*[,}]").find(text)
        ?: error("src/main/assets/core/source.json has no top-level integer \"version\": N")
    m.groupValues[1].toInt()
}

cloudstream {
    description = "Netflix, Prime Video, Disney+ Hotstar - personal build"
    authors = listOf("NetMirror Personal")

    status = 1

    tvTypes = listOf("Movie", "TvSeries")
    language = "en"

    iconUrl = "https://__PAGES_BASE__/icons/soryn.png"

    requiresResources = true
}

android {
    namespace = "com.soryn"
}

extra["corePackage"] = "soryn"
extra["coreVariant"] = "soryn"
apply(from = rootProject.file("gradle/shared-core.gradle.kts"))

dependencies {

    compileOnly(libs.rhino)
    testImplementation(libs.rhino)
}

tasks.configureEach {
    if (this is Zip && name == "make") {
        into("assets") {
            from(layout.projectDirectory.dir("src/main/assets"))
            from(rootProject.layout.projectDirectory.dir("shared/src/soryn/main/assets"))
            from(rootProject.layout.projectDirectory.dir("shared/assets"))
        }
    }
}
