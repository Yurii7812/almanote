package net.yurii.almanote

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.util.Log
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/** 新しい版。確かめるのは押した時だけ。同じ鍵で署名された APK しか、端末が受け付けない */
object Update {
    private const val BASE = "https://github.com/Yurii7812/almanote/releases/latest/download"
    private const val APK = "almanote.apk"
    private fun <T> get(name: String, f: (HttpURLConnection) -> T): T {
        val c = URL("$BASE/$name").openConnection() as HttpURLConnection
        c.connectTimeout = 15000
        c.readTimeout = 60000
        try { if (c.responseCode != 200) throw IOException("${c.responseCode}"); return f(c) } finally { c.disconnect() }
    }
    private fun text(name: String) = get(name) { c -> c.inputStream.use { it.readBytes().decodeToString() } }

    fun check(now: String): String? {
        val v = text("VERSION").trim()
        require(Regex("""\d+\.\d+\.\d+""").matches(v)) { "VERSION" }
        val (a, b) = listOf(v, now).map { it.split(".").map(String::toInt) }
        for (i in 0..2) if (a[i] != b[i]) return if (a[i] > b[i]) v else null
        return null
    }
    fun install(c: Context) {
        val want = text("SHA256SUMS").lines().firstOrNull { it.endsWith("  $APK") }?.substringBefore(' ') ?: throw IOException(APK)
        val f = File(c.cacheDir, APK)
        val d = MessageDigest.getInstance("SHA-256")
        get(APK) { h -> h.inputStream.use { i -> f.outputStream().use { o -> val b = ByteArray(65536); while (true) { val n = i.read(b); if (n < 0) break; d.update(b, 0, n); o.write(b, 0, n) } } } }
        if (d.digest().joinToString("") { "%02x".format(it) } != want) { f.delete(); throw IOException("sha256") }
        val p = c.packageManager.packageInstaller
        val id = p.createSession(PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply { setAppPackageName(c.packageName) })
        p.openSession(id).use { s ->
            s.openWrite(APK, 0, f.length()).use { o -> f.inputStream().use { it.copyTo(o) }; s.fsync(o) }
            s.commit(PendingIntent.getBroadcast(c, id, Intent(c, Installed::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE).intentSender)
        }
        f.delete()
    }
}
/** 端末の「入れますか」を出す */
class Installed : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        if (i.getIntExtra(PackageInstaller.EXTRA_STATUS, -1) == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            @Suppress("DEPRECATION") val ask = i.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
            c.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } else Log.w("almanote", "更新: ${i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)}")
    }
}
