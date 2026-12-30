package net.yurii.almanotelite;

import android.app.Activity;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/** 画面は assets の ui.js。ここは、ファイルと写真と「開く」だけ */
public class Main extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private WebView web;
    private File shot;

    /** USB で PC が読み書きする所 */
    static File vault(Context c) { return new File(c.getExternalFilesDir(null), "vault"); }
    static File attachments(Context c) { return new File(vault(c), "attachments"); }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        attachments(this).mkdirs();
        if (b != null && b.getString("shot") != null) shot = new File(b.getString("shot"));
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setTextZoom(100);
        web.addJavascriptInterface(new Bridge(), "Native");
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return HOST.equals(r.getUrl().getHost()) ? serve(r.getUrl()) : null;
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
        });
        setContentView(web);
        web.loadUrl("https://" + HOST + "/index.html");
    }
    @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); if (shot != null) b.putString("shot", shot.getPath()); }
    @Override public void onBackPressed() {
        web.evaluateJavascript("!!(window.lite && window.lite.back())", r -> { if (!"true".equals(r)) moveTaskToBack(true); });
    }

    private WebResourceResponse serve(Uri u) {
        try {
            if (u.getPathSegments().size() == 2 && "attachments".equals(u.getPathSegments().get(0))) {
                String n = u.getLastPathSegment();
                return new WebResourceResponse(Share.mime(n), null, new FileInputStream(file(n)));
            }
            String n = u.getLastPathSegment();
            String type = n.endsWith(".html") ? "text/html" : n.endsWith(".js") ? "text/javascript" : "text/plain";
            return new WebResourceResponse(type, "utf-8", getAssets().open(n));
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
        }
    }
    private File file(String n) {
        if (n.startsWith(".") || n.contains("/") || n.contains("\\")) throw new IllegalArgumentException(n);
        return new File(attachments(this), n);
    }
    private File md(String n) {
        if (n.startsWith(".") || n.contains("/") || n.contains("\\") || n.contains(":")) throw new IllegalArgumentException(n);
        return new File(vault(this), n + ".md");
    }
    private static String text(File f) throws IOException { return f.exists() ? new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8) : null; }

    private class Bridge {
        @JavascriptInterface public String list() {
            JSONArray a = new JSONArray();
            String[] l = vault(Main.this).list();
            if (l != null) for (String n : l) if (n.endsWith(".md") && !n.startsWith(".")) a.put(n.substring(0, n.length() - 3));
            return a.toString();
        }
        @JavascriptInterface public String read(String name) throws IOException { return text(md(name)); }
        @JavascriptInterface public synchronized boolean write(String name, String body, String was) throws IOException {
            File f = md(name), tmp = new File(vault(Main.this), "." + name + ".tmp");
            String now = text(f);
            if (now == null ? was != null : !now.equals(was)) return false;
            try (FileOutputStream o = new FileOutputStream(tmp)) { o.write(body.getBytes(StandardCharsets.UTF_8)); o.getFD().sync(); }
            Files.move(tmp.toPath(), f.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            return true;
        }
        @JavascriptInterface public synchronized boolean rename(String from, String to) {
            File a = md(from), b = md(to);
            return a.exists() && !b.exists() && a.renameTo(b);
        }
        @JavascriptInterface public void attach(String kind) { runOnUiThread(() -> pick("camera".equals(kind))); }
        @JavascriptInterface public void open(String what) {
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(Intent.ACTION_VIEW);
                    if (what.startsWith("http://") || what.startsWith("https://")) i.setData(Uri.parse(what));
                    else i.setDataAndType(Share.uri("a", file(what).getName()), Share.mime(what)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(i);
                } catch (Exception e) { Log.w("almanote", "開けません", e); }
            });
        }
    }

    /** photo なら、撮るか画像を選ぶ。違えば、何でも選ぶ */
    private void pick(boolean photo) {
        try {
            Intent get = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(photo ? "image/*" : "*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            Intent start = get;
            shot = null;
            if (photo) {
                shot = new File(getCacheDir(), "photo-" + new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(new Date()) + ".jpg");
                Uri u = Share.uri("c", shot.getName());
                Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, u)
                    .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                cam.setClipData(ClipData.newRawUri("", u));
                start = Intent.createChooser(get, "写真").putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[] { cam });
            }
            startActivityForResult(start, 1);
        } catch (Exception e) { Log.w("almanote", "選べません", e); }
    }
    @Override protected void onActivityResult(int code, int result, Intent data) {
        if (result != RESULT_OK) return;
        java.util.List<Uri> from = new java.util.ArrayList<>();
        if (data != null && data.getClipData() != null)
            for (int i = 0; i < data.getClipData().getItemCount(); i++) { Uri u = data.getClipData().getItemAt(i).getUri(); if (u != null && !"net.yurii.almanotelite.share".equals(u.getAuthority())) from.add(u); }
        if (from.isEmpty() && data != null && data.getData() != null) from.add(data.getData());
        File taken = from.isEmpty() && shot != null && shot.length() > 0 ? shot : null;
        new Thread(() -> {
            try {
                if (taken != null) { try (InputStream in = new FileInputStream(taken)) { put(taken.getName(), in); } taken.delete(); }
                for (Uri u : from) try (InputStream in = getContentResolver().openInputStream(u)) { put(name(u), in); }
            } catch (Exception e) { Log.e("almanote", "添付できません", e); }
        }).start();
    }
    private String name(Uri u) {
        try (Cursor c = getContentResolver().query(u, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) return c.getString(0);
        } catch (Exception ignored) { }
        return "file";
    }
    /** 添付に置く。同じ名前があれば -2、-3 */
    private void put(String raw, InputStream in) throws IOException {
        String n = raw.substring(raw.replace('\\', '/').lastIndexOf('/') + 1).replaceAll("[\\s()\\[\\]<>#?%\"'\\\\:*|]", "_").replaceAll("^\\.+", "");
        if (n.isEmpty()) n = "file";
        int dot = n.lastIndexOf('.');
        String stem = dot > 0 ? n.substring(0, dot) : n, ext = dot > 0 ? n.substring(dot) : "";
        File to = new File(attachments(this), n);
        for (int i = 2; to.exists(); i++) to = new File(attachments(this), stem + "-" + i + ext);
        File tmp = new File(attachments(this), "." + to.getName() + ".part");
        try (OutputStream o = new FileOutputStream(tmp)) { byte[] b = new byte[65536]; for (int k; (k = in.read(b)) > 0;) o.write(b, 0, k); }
        if (!tmp.renameTo(to)) throw new IOException(to.getName());
        String js = "window.lite && window.lite.attached(" + JSONObject.quote(to.getName()) + ")";
        runOnUiThread(() -> web.evaluateJavascript(js, null));
    }
}
