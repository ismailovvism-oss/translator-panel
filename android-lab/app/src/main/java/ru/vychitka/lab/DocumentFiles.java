package ru.vychitka.lab;

import android.content.Context;
import android.content.Intent;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;

/** File operations are confined to the trees/documents explicitly granted by the picker. */
final class DocumentFiles {
    private static final String DIR = DocumentsContract.Document.MIME_TYPE_DIR;
    private static final String ID = DocumentsContract.Document.COLUMN_DOCUMENT_ID;
    private static final String NAME = DocumentsContract.Document.COLUMN_DISPLAY_NAME;
    private static final String MIME = DocumentsContract.Document.COLUMN_MIME_TYPE;
    private static final int LIMIT = 16 * 1024 * 1024;
    private final Context context;
    private final Map<String, byte[]> lastReads = new HashMap<>();

    DocumentFiles(Context context) { this.context = context; }

    JSONObject selected(Uri uri, boolean directory) throws Exception {
        checkGrant(uri.toString(), false);
        Uri doc = directory ? DocumentsContract.buildDocumentUriUsingTree(uri, DocumentsContract.getTreeDocumentId(uri)) : uri;
        return handle(uri.toString(), "", displayName(doc), directory ? "directory" : "file");
    }

    Object execute(JSONObject job) throws Exception {
        String op = job.getString("op");
        JSONObject h = job.getJSONObject("handle");
        String root = h.getString("root"), path = h.getString("path");
        checkGrant(root, op.equals("write") || op.equals("remove") || job.optBoolean("create"));
        Uri uri = resolve(root, path);
        switch (op) {
            case "permission": return "granted";
            case "read": {
                byte[] bytes = read(uri);
                lastReads.put(key(h), bytes);
                return StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString();
            }
            case "list": {
                JSONArray out = new JSONArray();
                for (JSONObject child : children(root, path, uri).values()) out.put(child);
                return out;
            }
            case "child": {
                String name = validName(job.getString("name"));
                String kind = job.getString("kind");
                JSONObject child = children(root, path, uri).get(name);
                if (child == null && job.optBoolean("create")) {
                    Uri made = DocumentsContract.createDocument(context.getContentResolver(), uri,
                        kind.equals("directory") ? DIR : name.toLowerCase(java.util.Locale.ROOT).endsWith(".json") ? "application/json" : "text/plain", name);
                    if (made == null) throw new Exception("Не удалось создать «" + name + "»");
                    child = handle(root, join(path, displayName(made)), displayName(made), kind);
                    if (!child.getString("name").equals(name)) throw new Exception("Хранилище изменило имя файла. Проверьте папку перед продолжением.");
                    if (kind.equals("file")) lastReads.put(key(child), new byte[0]);
                }
                if (child == null) throw new java.io.FileNotFoundException("Нет «" + name + "»");
                if (!child.getString("kind").equals(kind)) throw new Exception("«" + name + "» имеет другой тип");
                return child;
            }
            case "write": {
                byte[] after = job.getString("text").getBytes(StandardCharsets.UTF_8);
                if (after.length > LIMIT) throw new Exception("Файл больше 16 МБ; запись не выполнена");
                byte[] before = read(uri), expected = lastReads.get(key(h));
                if (expected == null || !Arrays.equals(before, expected))
                    throw new Exception("Файл изменился снаружи. Откройте раздел заново и сравните версии в истории.");
                if (Arrays.equals(before, after)) return true;
                // Keep the previous bytes before any provider can truncate the file.
                File backupDir = new File(context.getFilesDir(), "file-backups");
                if (!backupDir.exists() && !backupDir.mkdirs()) throw new Exception("Не удалось создать резервную копию");
                String id = digest(key(h).getBytes(StandardCharsets.UTF_8));
                android.util.AtomicFile backup = new android.util.AtomicFile(new File(backupDir, id + ".before"));
                java.io.FileOutputStream output = backup.startWrite();
                try { output.write(before); backup.finishWrite(output); }
                catch (Exception e) { backup.failWrite(output); throw e; }
                try (java.io.FileOutputStream meta = new java.io.FileOutputStream(new File(backupDir, id + ".json"))) {
                    meta.write(h.toString().getBytes(StandardCharsets.UTF_8));
                }
                try (OutputStream stream = context.getContentResolver().openOutputStream(uri, "rwt")) {
                    if (stream == null) throw new Exception("Хранилище не открыло файл на запись");
                    stream.write(after); stream.flush();
                }
                if (!Arrays.equals(read(uri), after)) throw new Exception("Хранилище записало файл не полностью. Предыдущая версия сохранена в резервной копии приложения.");
                lastReads.put(key(h), after);
                return true;
            }
            case "remove": {
                String name = validName(job.getString("name"));
                Uri child = resolve(root, join(path, name));
                if (!DocumentsContract.deleteDocument(context.getContentResolver(), child)) throw new Exception("Не удалось удалить «" + name + "»");
                return true;
            }
            default: throw new Exception("Неизвестная операция с файлом");
        }
    }

    private void checkGrant(String root, boolean write) throws Exception {
        Uri uri = Uri.parse(root);
        if (!"content".equals(uri.getScheme())) throw new SecurityException("Нужна папка, выбранная через Android");
        for (UriPermission permission : context.getContentResolver().getPersistedUriPermissions()) {
            if (permission.getUri().equals(uri) && permission.isReadPermission() && (!write || permission.isWritePermission())) return;
        }
        throw new SecurityException("Доступ к папке потерян. Выберите её заново.");
    }

    private Uri resolve(String root, String path) throws Exception {
        Uri tree = Uri.parse(root);
        if (!DocumentsContract.isTreeUri(tree)) {
            if (!path.isEmpty()) throw new SecurityException("Нельзя выйти за пределы выбранного файла");
            return tree;
        }
        Uri current = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        if (path.isEmpty()) return current;
        for (String part : path.split("/", -1)) {
            validName(part);
            Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getDocumentId(current));
            Uri found = null;
            try (Cursor cursor = context.getContentResolver().query(children, new String[]{ID, NAME}, null, null, null)) {
                if (cursor != null) while (cursor.moveToNext()) if (part.equals(cursor.getString(1))) {
                    if (found != null) throw new Exception("В папке несколько файлов «" + part + "»");
                    found = DocumentsContract.buildDocumentUriUsingTree(tree, cursor.getString(0));
                }
            }
            if (found == null) throw new java.io.FileNotFoundException("Нет «" + part + "»");
            current = found;
        }
        return current;
    }

    private Map<String, JSONObject> children(String root, String path, Uri folder) throws Exception {
        Uri tree = Uri.parse(root);
        if (!DocumentsContract.isTreeUri(tree)) throw new Exception("Выбран файл, а не папка");
        Uri list = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getDocumentId(folder));
        Map<String, JSONObject> result = new java.util.LinkedHashMap<>();
        try (Cursor cursor = context.getContentResolver().query(list, new String[]{ID, NAME, MIME}, null, null, null)) {
            if (cursor == null) throw new Exception("Не удалось прочитать папку");
            while (cursor.moveToNext()) {
                String name = cursor.getString(1); validName(name);
                if (result.containsKey(name)) throw new Exception("Неоднозначное имя файла «" + name + "»");
                result.put(name, handle(root, join(path, name), name, DIR.equals(cursor.getString(2)) ? "directory" : "file"));
            }
        }
        return result;
    }
    private String displayName(Uri uri) throws Exception {
        try (Cursor cursor = context.getContentResolver().query(uri, new String[]{NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) return cursor.getString(0);
        }
        throw new Exception("Не удалось прочитать имя документа");
    }
    private byte[] read(Uri uri) throws Exception {
        try (InputStream in = context.getContentResolver().openInputStream(uri); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            if (in == null) throw new Exception("Не удалось открыть файл");
            byte[] buffer = new byte[8192]; int count;
            while ((count = in.read(buffer)) != -1) {
                if (out.size() + count > LIMIT) throw new Exception("Файл больше 16 МБ");
                out.write(buffer, 0, count);
            }
            return out.toByteArray();
        }
    }
    private static String validName(String name) {
        if (name.isEmpty() || name.equals(".") || name.equals("..") || name.contains("/") || name.contains("\\") || name.indexOf('\0') >= 0)
            throw new SecurityException("Недопустимое имя документа");
        return name;
    }
    private static String join(String path, String name) { return path.isEmpty() ? name : path + "/" + name; }
    private static String key(JSONObject h) throws Exception { return h.getString("root") + "\n" + h.getString("path"); }
    private static JSONObject handle(String root, String path, String name, String kind) throws Exception {
        return new JSONObject().put("androidDocument", true).put("root", root).put("path", path).put("name", name).put("kind", kind);
    }
    private static String digest(byte[] data) throws Exception {
        byte[] sha = MessageDigest.getInstance("SHA-256").digest(data);
        StringBuilder s = new StringBuilder(); for (byte b : sha) s.append(String.format(java.util.Locale.ROOT, "%02x", b)); return s.toString();
    }
}
