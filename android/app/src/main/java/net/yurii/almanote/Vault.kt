package net.yurii.almanote

import android.system.ErrnoException
import android.system.OsConstants
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.time.LocalDate

/** 見えないファイルがある（入れ直した後、前のアプリが書いたものなど）。許しをもらうまで書かない */
class Hidden : IOException("ファイルを読む許しが要ります")

/** 別の名前に全部書いてから置き換える。check は置き換えるすぐ前に見る */
fun writeText(f: File, text: String, check: () -> Boolean = { true }): Boolean {
    val dir = f.parentFile!!
    if (!dir.isDirectory && !dir.mkdirs() && !dir.isDirectory) throw IOException("${dir.name} を作れません")
    val tmp = File(dir, ".${f.name}.tmp")
    try {
        try { FileOutputStream(tmp).use { it.write(text.toByteArray()); it.fd.sync() } } catch (e: IOException) { if (denied(e)) throw Hidden(); throw e }
        if (!check()) return false
        // 自分に見えないファイルがその名前にあると、置き換えで消してしまう。新しく作れるかで確かめる
        if (!f.exists()) {
            val made = try { f.createNewFile() } catch (_: IOException) { false }
            if (!made) { if (f.exists()) return false; throw Hidden() }
            f.delete()
        }
        if (!tmp.renameTo(f)) throw IOException("${f.name} に書けません")
        return true
    } finally { tmp.delete() }
}
private fun denied(e: IOException) = (e.cause as? ErrnoException)?.errno == OsConstants.EACCES
/** 無ければ null。あるのに読めなければ Hidden */
fun readText(f: File): String? = try { if (f.exists()) f.readText() else null } catch (e: IOException) { if (denied(e)) throw Hidden(); throw e }

class Vault(val dir: File) {
    private fun path(name: String): File {
        require(Regex("""[^/\\:.][^/\\:]*""").matches(name)) { "名前が正しくありません" }
        return File(dir, "$name.md")
    }
    fun list(): List<String> = dir.list().orEmpty().filter { it.endsWith(".md") && !it.startsWith(".") }.map { it.removeSuffix(".md") }
    /** 見るためのもの。許しが無くて読めない時は、無いものとして見せる（書く時は write が Hidden で止める） */
    fun read(name: String): String? = try { readText(path(name)) } catch (_: Hidden) { null }
    fun write(name: String, text: String, was: String?): Boolean { val p = path(name); return writeText(p, text) { readText(p) == was } }

    fun attachment(file: String): File {
        require(Regex("""[^/\\.][^/\\]*""").matches(file)) { "名前が正しくありません" }
        return File(File(dir, "attachments"), file)
    }
    /** 添付に置く。同じ名前があれば -2、-3 */
    fun attach(name: String, from: File): String {
        val n = name.replace('\\', '/').substringAfterLast('/').replace(Regex("""[\s()\[\]<>#?%"'\\:*|]"""), "_").trimStart('.').ifEmpty { "file" }
        val dot = n.lastIndexOf('.')
        val stem = if (dot > 0) n.substring(0, dot) else n
        val ext = if (dot > 0) n.substring(dot) else ""
        val at = File(dir, "attachments")
        if (!at.isDirectory && !at.mkdirs() && !at.isDirectory) throw IOException("attachments を作れません")
        var i = 1
        while (true) {
            val f = File(at, if (i == 1) n else "$stem-$i$ext")
            i++
            val made = try { f.createNewFile() } catch (e: IOException) { if (i > 100) throw e; false }
            if (!made) continue
            try {
                from.inputStream().use { a -> FileOutputStream(f).use { b -> a.copyTo(b); b.fd.sync() } }
            } catch (e: Exception) { f.delete(); throw e }
            return f.name
        }
    }

    /** 1日に1回の控え。30日分 */
    fun backup(root: File) {
        val today = LocalDate.now().toString()
        val to = File(root, today)
        if (to.exists() || !dir.isDirectory) return
        val tmp = File(root, "$today.part")
        tmp.deleteRecursively()
        if (!tmp.mkdirs()) return
        // ギャラリーに、控えの写真を並べない
        File(root, ".nomedia").createNewFile()
        dir.listFiles().orEmpty().filter { it.isFile && it.name.endsWith(".md") }.forEach { it.copyTo(File(tmp, it.name)) }
        // 添付は書き換わらないので、控え全体で1つずつ
        val files = File(dir, "attachments").listFiles().orEmpty().filter { it.isFile }
        if (files.isNotEmpty()) File(root, "attachments").mkdirs()
        for (f in files) {
            val c = File(File(root, "attachments"), f.name)
            if (c.length() == f.length() && c.exists()) continue
            val t = File(c.parentFile, ".${f.name}.part")
            f.copyTo(t, true)
            t.renameTo(c)
        }
        if (!tmp.renameTo(to)) return
        val days = root.list().orEmpty().filter { Regex("""\d{4}-\d\d-\d\d""").matches(it) }.sorted()
        days.dropLast(30).forEach { File(root, it).deleteRecursively() }
    }
}
