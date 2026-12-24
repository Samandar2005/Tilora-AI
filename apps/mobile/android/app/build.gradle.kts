import java.util.Properties

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// The upload key is described in android/key.properties, which is never committed (see README.md).
val signingFile = rootProject.file("key.properties")
val signing = Properties().apply {
    if (signingFile.exists()) signingFile.inputStream().use { load(it) }
}
val missingSigning =
    listOf("storeFile", "storePassword", "keyAlias", "keyPassword").filter {
        signing.getProperty(it).isNullOrBlank()
    }

android {
    namespace = "uz.tilora.tilora_mobile"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        applicationId = "uz.tilora.tilora_mobile"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        if (missingSigning.isEmpty()) {
            create("release") {
                storeFile = rootProject.file(signing.getProperty("storeFile"))
                storePassword = signing.getProperty("storePassword")
                keyAlias = signing.getProperty("keyAlias")
                keyPassword = signing.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.findByName("release")
        }
    }
}

// Without this a release build would quietly produce an unsigned app that no store accepts.
gradle.taskGraph.whenReady {
    val buildsRelease = allTasks.any { it.project == project && it.name == "preReleaseBuild" }
    if (buildsRelease && missingSigning.isNotEmpty()) {
        throw GradleException(
            "Release builds must be signed with the Tilora upload key.\n" +
                "Create ${signingFile.path} with these lines (missing now: ${missingSigning.joinToString()}):\n" +
                "  storeFile=C:/path/to/upload-keystore.jks\n" +
                "  storePassword=...\n" +
                "  keyAlias=upload\n" +
                "  keyPassword=...\n" +
                "How to create the key: apps/mobile/README.md. Never commit either file.",
        )
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}
