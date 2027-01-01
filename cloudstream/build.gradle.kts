import com.android.build.api.dsl.LibraryExtension
import com.lagradost.cloudstream3.gradle.CloudstreamExtension
import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import org.jetbrains.kotlin.gradle.tasks.KotlinJvmCompile

buildscript {
    repositories {
        google()
        mavenCentral()

        maven("https://jitpack.io") {
            content { includeGroupByRegex("com\\.github\\..*|com\\.lagradost.*") }
        }
    }

    dependencies {
        classpath("com.android.tools.build:gradle:9.1.1")

        classpath("com.github.recloudstream.gradle:com.lagradost.cloudstream3.gradle.gradle.plugin:${property("cloudstreamGradlePluginVersion")}")
        classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:2.4.21")
    }
}

allprojects {
    repositories {
        google()
        mavenCentral()
        maven("https://jitpack.io") {
            content { includeGroupByRegex("com\\.github\\..*|com\\.lagradost.*") }
        }
    }
}

fun Project.cloudstream(configuration: CloudstreamExtension.() -> Unit) = extensions.getByName<CloudstreamExtension>("cloudstream").configuration()

fun Project.android(configuration: LibraryExtension.() -> Unit) = extensions.getByName<LibraryExtension>("android").configuration()

extra["addKotlinSrcDir"] = { project: Project, dir: Any ->
    project.android { sourceSets.getByName("main").kotlin.directories.add(dir.toString()) }
}

extra["addAssetsSrcDir"] = { project: Project, dir: Any ->
    project.android { sourceSets.getByName("main").assets.directories.add(dir.toString()) }
}

val tmdbDefaultToken: String = providers.gradleProperty("tmdbReadToken")
    .orElse(providers.environmentVariable("TMDB_READ_TOKEN"))
    .orElse("")
    .get()
    .trim()
    .replace("\\", "\\\\")
    .replace("\"", "\\\"")

fun lockSha256(dir: File): String {
    val lock = File(dir, "src/main/assets/sources.lock.json")
    if (!lock.isFile) throw GradleException("missing ${lock.path}")
    return java.security.MessageDigest.getInstance("SHA-256").digest(lock.readBytes())
        .joinToString("") { "%02x".format(it) }
}

val rootLibs = libs

subprojects {
    apply(plugin = "com.android.library")
    apply(plugin = "com.lagradost.cloudstream3.gradle")

    cloudstream {
        setRepo(System.getenv("GITHUB_REPOSITORY") ?: "user/repo")
    }

    android {
        defaultConfig {
            minSdk = 21
            buildConfigField("String", "TMDB_DEFAULT_TOKEN", "\"$tmdbDefaultToken\"")
            buildConfigField("String", "SOURCES_LOCK_SHA256", "\"${lockSha256(projectDir)}\"")
        }
        buildFeatures {
            buildConfig = true
        }
        compileSdk = 35

        testOptions {
            unitTests.isReturnDefaultValues = true
        }

        compileOptions {
            sourceCompatibility = JavaVersion.VERSION_11
            targetCompatibility = JavaVersion.VERSION_11
        }

        tasks.withType<KotlinJvmCompile>().configureEach {
            compilerOptions {
                jvmTarget.set(JvmTarget.JVM_11)
            }
        }
    }

    dependencies {

        add("cloudstream", "com.lagradost:cloudstream3:${property("cloudstreamLibraryVersion")}")

        add("implementation", kotlin("stdlib"))
        add("implementation", rootLibs.kotlinx.coroutines.android)
        add("implementation", rootLibs.nicehttp)
        add("implementation", rootLibs.jsoup)

        add("testImplementation", rootLibs.junit)
        add("testImplementation", rootLibs.json)
        add("testImplementation", rootLibs.okhttp.client)
        add("testImplementation", rootLibs.okhttp.mockwebserver)
        add("testImplementation", rootLibs.okhttp.tls)
        add("testImplementation", rootLibs.kotlinx.coroutines.core)
    }
}

tasks.register<Delete>("clean") {
    delete(rootProject.layout.buildDirectory)
}
