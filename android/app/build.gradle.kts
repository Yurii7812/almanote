plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}
// 版は package.json の1か所だけ
val v = Regex(""""version"\s*:\s*"(\d+)\.(\d+)\.(\d+)"""").find(rootProject.file("../package.json").readText())!!.groupValues.drop(1).map(String::toInt)
android {
    namespace = "net.yurii.almanote"
    compileSdk = 34
    defaultConfig {
        applicationId = "net.yurii.almanote"
        minSdk = 30
        targetSdk = 34
        versionCode = v[0] * 1_000_000 + v[1] * 1_000 + v[2]
        versionName = v.joinToString(".")
    }
    // 配る APK の鍵。渡されていない時は署名なしになる（debug の鍵では配らない）
    val key = System.getenv("ALMANOTE_KEYSTORE")
    if (key != null) signingConfigs.create("release") {
        storeFile = file(key)
        storePassword = System.getenv("ALMANOTE_KEY_PASSWORD")
        keyAlias = "almanote"
        keyPassword = storePassword
    }
    buildTypes { release { isMinifyEnabled = false; signingConfig = signingConfigs.findByName("release") } }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}
