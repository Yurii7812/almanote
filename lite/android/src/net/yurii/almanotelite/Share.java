package net.yurii.almanotelite;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;
import java.io.File;
import java.io.FileNotFoundException;

/** 添付を他のアプリで開く（a/名前、読むだけ）と、カメラに書いてもらう（c/名前） */
public class Share extends ContentProvider {
    static Uri uri(String kind, String name) {
        return new Uri.Builder().scheme("content").authority("net.yurii.almanotelite.share").appendPath(kind).appendPath(name).build();
    }
    static String mime(String name) {
        String ext = name.substring(name.lastIndexOf('.') + 1).toLowerCase();
        String m = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        return m == null ? "application/octet-stream" : m;
    }
    private File file(Uri u) {
        Context c = getContext();
        String name = u.getLastPathSegment();
        if (name == null || name.startsWith(".") || name.contains("/")) throw new IllegalArgumentException();
        return "c".equals(u.getPathSegments().get(0)) ? new File(c.getCacheDir(), name) : new File(Main.attachments(c), name);
    }
    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri u) { return mime(u.getLastPathSegment()); }
    @Override public ParcelFileDescriptor openFile(Uri u, String mode) throws FileNotFoundException {
        boolean write = mode.contains("w") && "c".equals(u.getPathSegments().get(0));
        return ParcelFileDescriptor.open(file(u), write
            ? ParcelFileDescriptor.MODE_READ_WRITE | ParcelFileDescriptor.MODE_CREATE | ParcelFileDescriptor.MODE_TRUNCATE
            : ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public Cursor query(Uri u, String[] p, String s, String[] a, String o) {
        File f = file(u);
        String[] cols = p != null ? p : new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE };
        MatrixCursor c = new MatrixCursor(cols);
        Object[] row = new Object[cols.length];
        for (int i = 0; i < cols.length; i++)
            row[i] = OpenableColumns.DISPLAY_NAME.equals(cols[i]) ? f.getName() : OpenableColumns.SIZE.equals(cols[i]) ? (Object) f.length() : null;
        c.addRow(row);
        return c;
    }
    @Override public Uri insert(Uri u, ContentValues v) { return null; }
    @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }
    @Override public int delete(Uri u, String s, String[] a) { return 0; }
}
