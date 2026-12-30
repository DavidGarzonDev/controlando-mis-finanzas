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

    // "Pilas prueba": se instala al lado de la Pilas de siempre, sin tocarla
    val prueba = System.getenv("PILAS_PRUEBA") == "1"

    defaultConfig {
        applicationId = if (prueba) "co.pilas.lector.prueba" else "co.pilas.lector"
        manifestPlaceholders["nombreApp"] = if (prueba) "Pilas prueba" else "Pilas"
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

    // La página de Pilas (npm run movil) ya viene comprimida: la base se lee tal cual
    androidResources { noCompress += listOf("bin", "woff2") }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}
