package ru.vychitka.lab;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Trusted bundled core. No downloaded page is allowed to access either native bridge. */
final class CoreHost {
    interface Callback { void receive(JSONObject value, String error); }
    interface Listener { void ready(); void notice(String text, boolean warning); void changed(); }
    static final int PICK = 4102;
    static final String HOST = "appassets.androidplatform.net";
    final WebView view;
    private final Activity activity;
    private final Listener listener;
    private final DocumentFiles files;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final Map<Integer, Callback> callbacks = new HashMap<>();
    private int sequence, pickerId = -1;
    private boolean pickerDirectory, destroyed;
    private static final Set<String> ASSETS = new java.util.HashSet<>(java.util.Arrays.asList("core.html", "android-files.js", "android-core.js",
        "baza-remarks.js", "android-article.js", "android-core.css", "NotoNaskhArabic-Regular.ttf", "Amiri-Regular.ttf"));

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    CoreHost(Activity activity, Listener listener) {
        this.activity = activity; this.listener = listener; files = new DocumentFiles(activity);
        view = new WebView(activity);
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true); settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false); settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        view.addJavascriptInterface(new FileBridge(), "NativeFiles");
        view.addJavascriptInterface(new CoreBridge(), "NativeCore");
        view.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (HOST.equals(uri.getHost()) && "https".equals(uri.getScheme())) {
                    String name = uri.getPath().substring(1);
                    if (ASSETS.contains(name)) try {
                        String mime = name.endsWith(".html") ? "text/html" : name.endsWith(".js") ? "application/javascript"
                            : name.endsWith(".css") ? "text/css" : "font/ttf";
                        Map<String,String> headers = new HashMap<>();
                        headers.put("Content-Security-Policy", "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: https:; connect-src https://api.github.com https://openrouter.ai; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'");
                        headers.put("X-Content-Type-Options", "nosniff");
                        return new WebResourceResponse(mime, "UTF-8", 200, "OK", headers, activity.getAssets().open(name));
                    } catch (Exception ignored) { }
                    return blocked();
                }
                // Only the two existing API adapters can send requests. Image loading is
                // intentionally local-only to avoid leaking book text through remote URLs.
                if ("https".equals(uri.getScheme()) && ("api.github.com".equals(uri.getHost()) || "openrouter.ai".equals(uri.getHost()))) return null;
                return blocked();
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if ("https".equals(uri.getScheme()) && HOST.equals(uri.getHost()) && "/core.html".equals(uri.getPath())) return false;
                if (request.isForMainFrame() && request.hasGesture() && "https".equals(uri.getScheme())) {
                    try { activity.startActivity(new Intent(Intent.ACTION_VIEW, uri)); }
                    catch (Exception e) { listener.notice("Не удалось открыть ссылку", true); }
                }
                return true;
            }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail detail) {
                listener.notice("Экран вычитки остановился. Закройте и откройте приложение; черновик телефона сохранён.", true);
                destroyed = true;
                java.util.List<Callback> failed=new java.util.ArrayList<>(callbacks.values());callbacks.clear();
                for(Callback callback:failed)callback.receive(null,"Экран вычитки остановился; перезапустите приложение");
                return true;
            }
        });
        view.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onJsAlert(WebView v, String url, String message, JsResult result) {
                new AlertDialog.Builder(activity).setMessage(message).setPositiveButton("Понятно", (d,w)->result.confirm())
                    .setOnCancelListener(d->result.cancel()).show(); return true;
            }
            @Override public boolean onJsConfirm(WebView v, String url, String message, JsResult result) {
                new AlertDialog.Builder(activity).setMessage(message).setPositiveButton("Продолжить", (d,w)->result.confirm())
                    .setNegativeButton("Отмена", (d,w)->result.cancel()).setOnCancelListener(d->result.cancel()).show(); return true;
            }
            @Override public boolean onJsPrompt(WebView v, String url, String message, String value, JsPromptResult result) {
                EditText input = new EditText(activity); input.setText(value);
                new AlertDialog.Builder(activity).setMessage(message).setView(input)
                    .setPositiveButton("Готово", (d,w)->result.confirm(input.getText().toString()))
                    .setNegativeButton("Отмена", (d,w)->result.cancel()).setOnCancelListener(d->result.cancel()).show(); return true;
            }
        });
        view.setFocusable(false); view.setFocusableInTouchMode(false);
    }
    void load() { view.loadUrl("https://" + HOST + "/core.html"); }
    void call(String action, JSONObject args, Callback callback) {
        if (destroyed) { callback.receive(null, "Перезапустите приложение, чтобы восстановить вычитку"); return; }
        int id = ++sequence; callbacks.put(id, callback);
        view.evaluateJavascript("AndroidCore.call(" + id + "," + JSONObject.quote(action) + "," + args + ")", null);
    }
    void show(boolean visible) {
        view.setVisibility(visible ? android.view.View.VISIBLE : android.view.View.INVISIBLE);
        view.setFocusable(visible); view.setFocusableInTouchMode(visible);
        if (visible) view.requestFocus();
    }
    void destroy() { destroyed = true; io.shutdown(); view.removeJavascriptInterface("NativeFiles"); view.removeJavascriptInterface("NativeCore"); view.destroy(); }
    private WebResourceResponse blocked() { return new WebResourceResponse("text/plain", "UTF-8", 403, "Blocked", java.util.Collections.emptyMap(), new ByteArrayInputStream(new byte[0])); }

    final class CoreBridge {
        @JavascriptInterface public void ready() { activity.runOnUiThread(listener::ready); }
        @JavascriptInterface public void changed() { activity.runOnUiThread(()->{if(!destroyed)listener.changed();}); }
        @JavascriptInterface public void notice(String text, boolean warning) { activity.runOnUiThread(()->listener.notice(text,warning)); }
        @JavascriptInterface public void result(int id, String json) {
            activity.runOnUiThread(()->{
                Callback callback = callbacks.remove(id); if (callback == null || destroyed) return;
                try { JSONObject answer = new JSONObject(json); callback.receive(answer.optJSONObject("value"),answer.optString("error",null)); }
                catch (Exception e) { callback.receive(null,"Не удалось прочитать ответ вычитки"); }
            });
        }
    }
    final class FileBridge {
        @JavascriptInterface public void request(int id, String json) {
            if (destroyed) return;
            try {
                JSONObject job = new JSONObject(json);
                if (job.getString("op").equals("pick")) {
                    activity.runOnUiThread(()->pick(id,job.optString("kind").equals("directory")));
                } else io.execute(()->{
                    try { fileResult(id,files.execute(job),null,null); }
                    catch (Exception e) { fileResult(id,null,e.getMessage(), e instanceof java.io.FileNotFoundException ? "NotFoundError" : "OperationError"); }
                });
            } catch (Exception e) { fileResult(id,null,"Не удалось обработать запрос к файлу","OperationError"); }
        }
    }
    private void pick(int id, boolean directory) {
        if (pickerId != -1) { fileResult(id,null,"Выбор папки уже открыт","OperationError"); return; }
        pickerId = id; pickerDirectory = directory;
        Intent intent = new Intent(directory ? Intent.ACTION_OPEN_DOCUMENT_TREE : Intent.ACTION_OPEN_DOCUMENT);
        String previous = activity.getSharedPreferences("documents",0).getString("lastPickerUri",null);
        if (previous != null) intent.putExtra(android.provider.DocumentsContract.EXTRA_INITIAL_URI,Uri.parse(previous));
        if (!directory) { intent.setType("*/*"); intent.addCategory(Intent.CATEGORY_OPENABLE); }
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        try { activity.startActivityForResult(intent, PICK); }
        catch (Exception e) { pickerId=-1;fileResult(id,null,"На устройстве нет выбора документов","OperationError"); }
    }
    @SuppressLint("WrongConstant") // Flags are masked to exactly READ|WRITE, as required by the SAF API.
    void activityResult(int resultCode, Intent data) {
        int id = pickerId; pickerId = -1; if (id == -1) return;
        if (resultCode != Activity.RESULT_OK || data == null || data.getData() == null) {
            fileResult(id,null,"Выбор отменён","AbortError"); return;
        }
        Uri uri = data.getData(); boolean directory = pickerDirectory;
        try {
            int flags = data.getFlags() & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            activity.getContentResolver().takePersistableUriPermission(uri, flags);
            activity.getSharedPreferences("documents",0).edit().putString("lastPickerUri",uri.toString()).apply();
            io.execute(()->{try { fileResult(id,files.selected(uri,directory),null,null); }
                catch(Exception e){fileResult(id,null,e.getMessage(),"OperationError");}});
        } catch(Exception e) { fileResult(id,null,"Не удалось запомнить доступ: "+e.getMessage(),"OperationError"); }
    }
    private void fileResult(int id, Object value, String error, String name) {
        try {
            JSONObject answer = new JSONObject();
            if (error == null) answer.put("value",value); else answer.put("error",error).put("name",name);
            activity.runOnUiThread(()->{if(!destroyed)view.evaluateJavascript("androidFileResult("+id+","+answer+")",null);});
        } catch(Exception e) { activity.runOnUiThread(()->listener.notice("Ошибка доступа к файлам",true)); }
    }
}
