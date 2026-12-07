plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Firma estable para que las actualizaciones se instalen encima de la versión anterior.
// En GitHub Actions viene de los secretos ANDROID_KEYSTORE_BASE64 / ANDROID_KEYSTORE_PASSWORD
// (ver android/README.md). Sin ellos, el APK se firma con la llave de depuración.
val llaveArchivo = System.getenv("PILAS_KEYSTORE_FILE")
val llaveClave = System.getenv("PILAS_KEYSTORE_PASSWORD")

android {
    namespace = "co.pilas.lector"
    compileSdk = 35

    defaultConfig {
        applicationId = "co.pilas.lector"
        minSdk = 26
        targetSdk = 34
        versionCode = (System.getenv("PILAS_VERSION_CODE") ?: "1").toInt()
        versionName = System.getenv("PILAS_VERSION_NAME") ?: "1.0"
    }

    signingConfigs {
        if (!llaveArchivo.isNullOrBlank() && !llaveClave.isNullOrBlank()) {
            create("pilas") {
                storeFile = file(llaveArchivo)
                storePassword = llaveClave
                keyAlias = "pilas"
                keyPassword = llaveClave
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("pilas") ?: signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}
