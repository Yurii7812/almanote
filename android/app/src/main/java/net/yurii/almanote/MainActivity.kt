package net.yurii.almanote

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.os.FileObserver
import android.provider.DocumentsContract
import android.provider.Settings
import android.util.Base64
import android.util.Log
import android.view.WindowInsetsController
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.Executors

private const val HOST = "appassets.androidplatform.net"
private val PRIMARY: File get() = Environment.getExternalStorageDirectory()
private val DEFAULT: File get() = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS), "almanote")
/** 控え。アプリを消しても残る所 */
private val BACKUP: File get() = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS), "almanote-backup")
fun place(c: Context): File = readText(File(c.filesDir, "place"))?.trim()?.takeIf { it.isNotEmpty() }?.let(::File) ?: DEFAULT

/** 画面は PC と同じもの（assets）。ここは、ファイルと OS に頼むことだけ */
class MainActivity : Activity() {
    private lateinit var web: WebView
    private val work = Executors.newSingleThreadExecutor()
    @Volatile private lateinit var vault: Vault
    private var watcher: FileObserver? = null
    private var files: ValueCallback<Array<Uri>>? = null
    private var choosing: Int? = null
    private var pending: File? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        val before = place(this).isDirectory
        open(place(this))
        // 入れ直した時：前に書いたものがあるのに、この許しが無いと見えない
        val seen = File(filesDir, "seen")
        if (!seen.exists()) { if (before && !Environment.isExternalStorageManager()) allow(); seen.createNewFile() }
        web = WebView(this)
        web.setBackgroundColor(getColor(R.color.bg))
        web.settings.javaScriptEnabled = true
        web.settings.allowFileAccess = false
        web.settings.allowContentAccess = false
        web.settings.textZoom = 100
        web.addJavascriptInterface(Bridge(), "Native")
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? = if (r.url.host == HOST) serve(r.url) else null
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean { if (r.url.host != HOST) view(r.url.toString()); return true }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(w: WebView, cb: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean {
                files?.onReceiveValue(null)
                files = cb
                val i = Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                return try { startActivityForResult(i, 1); true } catch (_: Exception) { files = null; false }
            }
        }
        setContentView(web)
        web.loadUrl("https://$HOST/index.html")
    }

    private fun open(dir: File) {
        vault = Vault(dir)
        dir.mkdirs()
        watcher?.stopWatching()
        watcher = object : FileObserver(dir, CLOSE_WRITE or MOVED_TO or DELETE or MOVED_FROM) {
            override fun onEvent(e: Int, path: String?) { if (path != null && path.endsWith(".md") && !path.startsWith(".")) changed() }
        }.also { it.startWatching() }
        backup()
    }
    private fun backup() = work.execute { try { vault.backup(BACKUP) } catch (e: Exception) { Log.e("almanote", "控えを取れませんでした", e) } }
    private fun js(s: String) = runOnUiThread { web.evaluateJavascript(s, null) }
    private var waiting = false
    private fun changed() = runOnUiThread {
        if (waiting) return@runOnUiThread
        waiting = true
        web.postDelayed({ waiting = false; js("window.host?.fire('change')") }, 40)
    }

    private fun serve(u: Uri): WebResourceResponse {
        val none = WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), "".byteInputStream())
        return try {
            val p = u.pathSegments
            if (p.size == 2 && p[0] == "attachments") WebResourceResponse(mime(p[1]), null, vault.attachment(p[1]).inputStream())
            else if (p.size == 1) WebResourceResponse(when (p[0].substringAfterLast('.')) { "html" -> "text/html"; "js" -> "text/javascript"; "css" -> "text/css"; else -> "text/plain" }, "utf-8", assets.open(p[0]))
            else none
        } catch (_: Exception) { none }
    }
    private fun view(url: String) {
        if (!Regex("^(https?|mailto):", RegexOption.IGNORE_CASE).containsMatchIn(url)) return
        try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (e: Exception) { Log.w("almanote", "開けません", e) }
    }
    private fun allow() = runOnUiThread {
        try { startActivityForResult(Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:$packageName")), 3) }
        catch (_: Exception) { startActivityForResult(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION), 3) }
    }

    /** 画面からの頼み。順番に1つずつ */
    private inner class Bridge {
        @JavascriptInterface fun dark(): Boolean = night()
        @JavascriptInterface fun call(id: Int, name: String, args: String) {
            work.execute {
                try {
                    val r = run(id, name, JSONArray(args))
                    if (r !== LATER) reply(id, r)
                } catch (e: Exception) {
                    Log.e("almanote", name, e)
                    if (e is Hidden) allow()
                    js("host.done($id, null, ${JSONObject.quote(e.message ?: e.toString())})")
                }
            }
        }
    }
    private val LATER = Any()
    private fun reply(id: Int, r: Any?) = js("host.done($id, ${when (r) { null, Unit -> "null"; is String -> JSONObject.quote(r); is List<*> -> JSONArray(r).toString(); else -> r.toString() }})")
    private fun own(n: String) = File(filesDir, n)
    /** 壊れていたら、消さずに横へよける */
    private fun json(n: String): JSONObject = readText(own(n)).let { t ->
        try { JSONObject(t ?: "{}") } catch (_: Exception) { own(n).renameTo(own("$n.broken-${System.currentTimeMillis()}")); JSONObject() }
    }
    private fun manual(m: String) = own(if (m == "toc") "toc-manual.md" else "manual.md")
    private fun str(a: JSONArray, i: Int): String? = if (a.isNull(i)) null else a.getString(i)

    private fun run(id: Int, name: String, a: JSONArray): Any? = when (name) {
        "list" -> vault.list()
        "read" -> vault.read(a.getString(0))
        "write" -> vault.write(a.getString(0), a.getString(1), str(a, 2))
        "settings" -> json("settings.json")
        "saveSettings" -> { writeText(own("settings.json"), a.getJSONObject(0).toString(2)); Unit }
        "state" -> json("state.json")
        "saveState" -> { writeText(own("state.json"), a.getJSONObject(0).toString()); Unit }
        // 大きいので、分けて受け取る
        "part" -> { FileOutputStream(File(cacheDir, "part-${a.getInt(0)}"), true).use { it.write(Base64.decode(a.getString(1), Base64.DEFAULT)) } }
        "attach" -> { val t = File(cacheDir, "part-${a.getInt(1)}"); t.createNewFile(); try { vault.attach(a.getString(0), t) } finally { t.delete() } }
        "openAttachment" -> openAttachment(a.getString(0))
        "openUrl" -> view(a.getString(0))
        "copy" -> runOnUiThread { clip().setPrimaryClip(ClipData.newPlainText("almanote", a.getString(0))) }
        "paste" -> { runOnUiThread { reply(id, clip().primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(this)?.toString() ?: "") }; LATER }
        "manual" -> readText(manual(a.getString(0)))
        "saveManual" -> { val t = str(a, 1); if (t == null) manual(a.getString(0)).delete() else writeText(manual(a.getString(0)), t); Unit }
        "place" -> vault.dir.path.removePrefix(PRIMARY.path + "/")
        "choosePlace" -> { runOnUiThread { choose(id) }; LATER }
        "openBackup" -> openBackup()
        "bars" -> bars(a.getBoolean(0))
        else -> throw IllegalArgumentException("使えません")
    }
    private fun clip() = getSystemService(ClipboardManager::class.java)
    private fun openAttachment(f: String) {
        vault.attachment(f)
        val u = Uri.Builder().scheme("content").authority("net.yurii.almanote.attachments").appendPath(f).build()
        startActivity(Intent.createChooser(Intent(Intent.ACTION_VIEW).setDataAndType(u, mime(f)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), null))
    }
    private fun openBackup() {
        BACKUP.mkdirs()
        val u = DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:" + BACKUP.path.removePrefix(PRIMARY.path + "/"))
        startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(u, DocumentsContract.Document.MIME_TYPE_DIR))
    }

    // ---- 置き場所を変える：選ぶ → 許しが無ければもらう → 変える ----
    private fun choose(id: Int) {
        choosing?.let { reply(it, false) }
        choosing = id
        pending = null
        try { startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), 2) } catch (_: Exception) { chosen(null) }
    }
    private fun chosen(d: File?) {
        val id = choosing ?: return
        choosing = null
        pending = null
        if (d == null || d == vault.dir) return reply(id, false)
        // 書き終わっていない頼みを、前の所に入れてから変える
        work.execute {
            if (!d.canWrite()) { js("host.done($id, null, ${JSONObject.quote("${d.name} に書けません")})"); return@execute }
            writeText(own("place"), d.path)
            open(d)
            reply(id, true)
        }
    }
    @Deprecated("Deprecated in Java")
    override fun onActivityResult(code: Int, result: Int, data: Intent?) {
        when (code) {
            1 -> {
                val c = data?.clipData
                val l = if (result != RESULT_OK) emptyList() else if (c != null) (0 until c.itemCount).map { c.getItemAt(it).uri } else listOfNotNull(data?.data)
                files?.onReceiveValue(l.toTypedArray())
                files = null
            }
            2 -> {
                val doc = data?.data?.takeIf { result == RESULT_OK && it.authority == "com.android.externalstorage.documents" }?.let(DocumentsContract::getTreeDocumentId)
                val d = doc?.let { val (v, p) = it.split(":", limit = 2); if (v == "primary") File(PRIMARY, p) else File("/storage/$v", p) }
                if (d == null || d == vault.dir || Environment.isExternalStorageManager()) chosen(d) else { pending = d; allow() }
            }
            3 -> { if (pending != null) chosen(pending.takeIf { Environment.isExternalStorageManager() }); changed() }
        }
    }

    // ---- 端末の明るさ、戻る、裏から戻る ----
    private fun night() = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
    override fun onConfigurationChanged(c: Configuration) { super.onConfigurationChanged(c); js("window.host?.fire('dark')") }
    private fun bars(dark: Boolean) = runOnUiThread {
        val c = Color.parseColor(if (dark) "#111111" else "#ffffff")
        window.statusBarColor = c
        window.navigationBarColor = c
        web.setBackgroundColor(c)
        val m = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
        window.insetsController?.setSystemBarsAppearance(if (dark) 0 else m, m)
    }
    @Deprecated("Deprecated in Java")
    override fun onBackPressed() { web.evaluateJavascript("window.host?.back()") { if (it != "true") moveTaskToBack(true) } }
    override fun onResume() { super.onResume(); backup(); changed() }
    override fun onDestroy() { watcher?.stopWatching(); work.shutdown(); web.destroy(); super.onDestroy() }
}
