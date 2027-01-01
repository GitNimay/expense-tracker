import groovy.json.JsonSlurper

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
}

// One list of servers for both apps (environments.json).
@Suppress("UNCHECKED_CAST")
val environments = JsonSlurper().parse(rootDir.resolve("../environments.json")) as Map<String, Map<String, String>>

android {
    namespace = "com.personal.expensetracker"
    compileSdk = 37
    defaultConfig {
        applicationId = "com.personal.expensetracker"
        minSdk = 29
        targetSdk = 37
        versionCode = (findProperty("versionCode") as String? ?: "1").toInt()
        versionName = findProperty("versionName") as String? ?: "1.1.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }
    flavorDimensions += "environment"
    productFlavors {
        environments.forEach { (key, env) ->
            create(key) {
                dimension = "environment"
                if (env.getValue("suffix").isNotEmpty()) applicationIdSuffix = env.getValue("suffix")
                resValue("string", "app_name", env.getValue("name"))
                buildConfigField("String", "API_URL", "\"${env.getValue("url")}\"")
                buildConfigField("String", "ENVIRONMENT", "\"$key\"")
            }
        }
    }
    // The key comes from the release workflow. Without it a release build is left unsigned.
    val keystore = System.getenv("ANDROID_KEYSTORE")
    if (keystore != null) signingConfigs.create("release") {
        storeFile = file(keystore)
        storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
        keyAlias = "release"
        keyPassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (keystore != null) signingConfig = signingConfigs.getByName("release")
        }
    }
    buildFeatures { compose = true; buildConfig = true; resValues = true }
}
kotlin { jvmToolchain(17) }

dependencies {
    implementation(project(":core"))
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.foundation)
    implementation(libs.activity.compose)
    implementation(libs.navigation.compose)
    implementation(libs.lifecycle.viewmodel.compose)
    implementation(libs.core.ktx)
    implementation(libs.biometric)
    implementation(libs.serialization.json)
    implementation(libs.coroutines.android)
    implementation(libs.pdfbox.android)
}
