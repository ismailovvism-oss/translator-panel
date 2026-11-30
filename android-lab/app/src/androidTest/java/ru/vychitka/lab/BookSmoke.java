package ru.vychitka.lab;

import android.app.Activity;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.accessibility.AccessibilityNodeInfo;
import org.json.JSONObject;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import android.net.Uri;
import android.provider.DocumentsContract;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/** Whole-book tests use disposable fixtures; no real books or API accounts. */
final class BookSmoke {
    final EditorSmoke t;
    BookSmoke(EditorSmoke test){t=test;}
    void run(){
        Bundle result=new Bundle();
        try{
            t.getTargetContext().getSharedPreferences("editor-v1",0).edit().clear().commit();
            t.launch();t.waitKeyboard();
            for(int i=0;i<100&&!t.a.books.ready;i++)SystemClock.sleep(100);
            t.check(t.a.books.ready,"Shared core ready");
            JSONObject boot=call("boot",new JSONObject());
            t.check(!boot.optBoolean("active"),"Original draft retained before opening a book");
            t.main(()->t.a.books.run("all",new JSONObject(),true));settle();
            t.check(js("alignmentSlot('translation').editor.value").equals(JSONObject.quote(MainActivity.SAMPLE_RU)),"Native draft transferred to full tools");
            t.main(()->t.a.books.closeTools());settle();
            t.check(t.a.russian.getText().toString().equals(MainActivity.SAMPLE_RU),"Native draft returns from full tools");
            t.screenshot("04-core-ready");
            t.getTargetContext().getSharedPreferences("documents",0).edit().putString("lastPickerUri",
                "content://com.android.externalstorage.documents/document/primary%3ADocuments%2FVychitkaPortTest").commit();
            CountDownLatch picked=new CountDownLatch(1);JSONObject[] opened={null};String[] openError={null};
            t.runOnMainSync(()->t.a.books.core.call("openFolder",new JSONObject(),(v,e)->{opened[0]=v;openError[0]=e;picked.countDown();}));
            clickText("USE THIS FOLDER");clickText("ALLOW");
            t.check(picked.await(20,TimeUnit.SECONDS),"System folder picker completed");
            t.check(openError[0]==null,"Folder opened without error: "+openError[0]);
            t.check(opened[0].optBoolean("active"),"Real SAF book active: "+opened[0]);
            t.main(()->t.a.books.apply(opened[0]));t.waitKeyboard();
            t.screenshot("05-book-open");
            JSONObject first=opened[0].getJSONObject("current");
            t.check(first.getString("text").equals("Первый русский абзац."),"Native body excludes headers and service anchors");
            t.check(first.getString("heading").contains("# Русский заголовок"),"Russian heading retained as context");
            t.check(first.getBoolean("paired"),"Saved pair recognized without extra pinning");
            DocumentFiles files=new DocumentFiles(t.getTargetContext());
            String root=t.getTargetContext().getContentResolver().getPersistedUriPermissions().get(0).getUri().toString();
            JSONObject source=handle(root,"source/01.md"),translation=handle(root,"translation/01.md");
            String original=read(files,source),before=read(files,translation);
            t.pointer(t.a.books.original,android.view.MotionEvent.ACTION_DOWN);
            t.checkKeyboard("book original hold");
            t.main(()->t.check(t.a.arabic.getText().toString().equals(first.optString("source")),"Correct paired original in native layer"));
            SystemClock.sleep(MainActivity.TAP_MS+150);
            t.pointer(t.a.books.original,android.view.MotionEvent.ACTION_UP);
            t.main(()->t.check(!t.a.locked,"A hold does not pin the original"));
            String edited="Первый русский абзац. Исправлена фраза — الْحَمْدُ لِلَّهِ.";
            t.main(()->{t.a.russian.setText(edited);t.a.russian.setSelection(edited.length());});
            settle();
            t.check(!t.a.books.faulted,"Native edit accepted by hidden core");
            JSONObject changed=call("capture",new JSONObject());
            t.check(changed.getJSONObject("current").getString("text").equals(edited),"Core text exactly matches native edit");
            t.check(changed.getBoolean("dirty"),"File remains dirty until explicit save");
            apply(call("save",new JSONObject()));
            t.check(!t.a.books.state.getBoolean("dirty"),"Save clears file dirty state");
            String saved=read(files,translation);
            t.check(saved.stripTrailing().equals(before.replace("Первый русский абзац.",edited).stripTrailing()),"Save preserves headers, metadata, anchors and footnotes (core trims final newline)");
            t.check(Arrays.equals(read(files,source).getBytes(StandardCharsets.UTF_8),original.getBytes(StandardCharsets.UTF_8)),"Arabic source bytes untouched by Russian save");
            apply(call("review",BookController.obj("reviewed",true)));
            t.check(t.a.books.current.getBoolean("reviewed"),"Review state reaches native editor");
            apply(call("save",new JSONObject()));
            t.check(read(files,translation).contains("<!-- vychitka-reviewed s001 "),"Review line saved into the folder file");
            t.check(Arrays.equals(read(files,source).getBytes(StandardCharsets.UTF_8),original.getBytes(StandardCharsets.UTF_8)),"Arabic source bytes untouched by review");
            t.screenshot("06-reviewed");
            apply(call("pending",BookController.obj("enabled",true)));
            t.check(!t.a.books.current.getString("key").equals(first.getString("key")),"Pending filter jumps past reviewed pair");
            t.check(t.a.books.current.getInt("parts")==2,"N:M group exposes separate Russian parts");
            String groupSource=t.a.books.current.getString("source");
            apply(call("move",BookController.obj("direction",1)));
            t.check(t.a.books.current.getInt("part")==2&&t.a.books.current.getString("source").equals(groupSource),"N:M parts share full original");
            apply(call("pending",BookController.obj("enabled",false)));
            apply(call("select",BookController.obj("key",first.getString("key"))));
            t.main(()->t.a.books.run("question",new JSONObject(),true));settle();
            t.check(t.a.books.toolsVisible,"Question opens shared tools");
            t.check(js("document.querySelector('#workbench').open").equals("true"),"Question dialog visible");
            t.screenshot("07-question");
            js("(()=>{const ed=document.querySelector('#workbenchContent textarea');ed.value='Уточнить термин';ed.dispatchEvent(new Event('input',{bubbles:true}));return true})()");
            t.check(js("notebook.data.notes.some(n=>JSON.stringify(n).includes('Уточнить термин'))").equals("true"),"Question stored through shared UI");
            t.main(()->t.a.books.closeTools());settle();t.waitKeyboard();
            t.check(t.a.russian.getText().toString().equals(edited),"Return from tools preserves native paragraph");
            apply(call("autosave",new JSONObject()));
            t.check(new JSONObject(read(files,handle(root,"vychitka-notes.json"))).getJSONArray("notes").getJSONObject(0).getString("text").equals("Уточнить термин"),"Notes-only save creates JSON at SAF book root");
            for(String action:new String[]{"history","glossary","aiSettings","ai","compare","autoPairs","check","pairs","search"}){
                call(action,new JSONObject());call("native",new JSONObject());
                t.check(true,"Tool opens without error: "+action);
            }
            apply(call("chapter",BookController.obj("label","02")));
            t.check(t.a.books.state.getString("label").equals("02"),"Native chapter navigation");
            apply(call("chapter",BookController.obj("label","01")));
            apply(call("select",BookController.obj("key",first.getString("key"))));
            t.main(()->{t.a.russian.append(" Восстановлено после закрытия.");t.a.finish();});
            t.launch();
            for(int i=0;i<100&&(!t.a.books.ready||!t.a.books.active);i++)SystemClock.sleep(100);
            settle();t.waitKeyboard();
            t.check(t.a.books.active,"Book and document grant restored after Activity restart");
            t.check(t.a.russian.getText().toString().equals(edited+" Восстановлено после закрытия."),"Last keystrokes recover after immediate close");
            t.main(()->{t.a.russian.append(" Ещё одна правка.");});settle();
            t.check(!t.a.books.current.getBoolean("reviewed"),"Text change invalidates previous review");
            // An unrelated editor writes through SAF, bypassing this adapter's baseline.
            Uri tree=Uri.parse(root);
            Uri file=DocumentsContract.buildDocumentUriUsingTree(tree,DocumentsContract.getTreeDocumentId(tree)+"/translation/01.md");
            // Another paragraph changed outside: merged with the phone's edit, nothing lost.
            String outside=read(files,translation).replace("Последний абзац.","Последний абзац, правка извне.");
            try(java.io.OutputStream out=t.getTargetContext().getContentResolver().openOutputStream(file,"rwt")){out.write(outside.getBytes(StandardCharsets.UTF_8));}
            JSONObject merged=call("save",new JSONObject());
            String both=read(files,translation);
            t.check(!merged.getBoolean("dirty")&&both.contains("Последний абзац, правка извне.")&&both.contains("Ещё одна правка."),"Edit of another paragraph merges on save: "+both);
            // The same paragraph changed outside: the save stops and nothing is overwritten.
            t.main(()->t.a.russian.append(" И ещё."));settle();
            String external=both.replaceFirst("(?m)^Первый русский абзац\\..*$","Внешняя правка первого абзаца.");
            t.check(!external.equals(both),"Conflicting external text prepared");
            try(java.io.OutputStream out=t.getTargetContext().getContentResolver().openOutputStream(file,"rwt")){out.write(external.getBytes(StandardCharsets.UTF_8));}
            JSONObject conflict=call("save",new JSONObject());
            t.check(conflict.getBoolean("dirty"),"External change of the same paragraph blocks save");
            t.check(read(files,translation).equals(external),"External file never overwritten on conflict");
            t.check(js("Object.values(notebook.data.docs).some(d=>d.text.includes('И ещё.'))").equals("true"),"Unsaved text retained in history draft on conflict");
            JSONObject recovery=BookController.obj("workspace",t.a.books.state.optString("workspace"),"label","01","key",first.optString("key"),
                "before","A stale baseline","text","Конфликтный черновик телефона");
            t.getTargetContext().getSharedPreferences("editor-v1",0).edit().putString("nativePending",recovery.toString()).commit();
            t.main(()->t.a.finish());t.launch();
            for(int i=0;i<100&&(!t.a.books.ready||!t.a.books.active);i++)SystemClock.sleep(100);
            settle();
            t.check(t.a.books.faulted&&!t.a.russian.isEnabled(),"Ambiguous recovery disables editing instead of replacing a saved draft: fault="+t.a.books.faulted+", ready="+t.a.books.ready+", pending="+t.a.prefs.getString("nativePending",""));
            t.check(t.a.prefs.getString("nativePending","").contains("Конфликтный черновик телефона"),"Ambiguous native draft stays available for copying");
            t.main(()->{t.a.prefs.edit().remove("nativePending").commit();t.a.books.faulted=false;});
            JSONObject library=BookController.obj("androidDocument",true,"root",root,"path","library","name","library","kind","directory");
            asyncJs("await useBook(androidRevive("+library+"))");
            apply(call("native",new JSONObject()));
            t.check(t.a.books.state.getString("mode").equals("library")&&t.a.russian.getText().toString().equals("Текст книги."),"book.json chapter opens in native editor");
            t.main(()->t.a.russian.append(" Правка книги."));settle();apply(call("save",new JSONObject()));
            t.check(read(files,handle(root,"library/ru/01.md")).contains("Текст книги. Правка книги."),"Library writes to correct language directory");
            call("addNote",new JSONObject());
            js("(()=>{const e=document.querySelector('#pairQuestionText');e.value='Заметка book.json';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
            apply(call("autosave",new JSONObject()));call("native",new JSONObject());
            t.check(new JSONObject(read(files,handle(root,"library/vychitka-notes.json"))).getJSONArray("notes").getJSONObject(0).getString("text").equals("Заметка book.json"),"book.json notes saved relative to nested book root");
            JSONObject paths=new JSONObject(read(files,handle(root,"library/vychitka-notes.json"))).getJSONArray("sections").getJSONObject(0);
            t.check(paths.getString("source").equals("ar/01.md")&&paths.getString("translation").equals("ru/01.md"),"Terminal instructions use book-relative paths, not Android grant-relative paths");
            t.check(read(files,handle(root,"vychitka-notes.json")).contains("Уточнить термин"),"Other book notes untouched");
            JSONObject single=handle(root,"translation/02.md").put("androidDocument",true);
            asyncJs("await useFile(androidRevive("+single+"))");apply(call("native",new JSONObject()));
            t.check(t.a.books.state.getString("mode").equals("file")&&t.a.books.current.getBoolean("editable"),"Standalone Markdown opens without original");
            t.check(!t.a.books.state.getJSONObject("notesStorage").getBoolean("supported"),"Standalone file honestly reports local-only notes");
            try(java.io.InputStream in=t.getContext().getAssets().open("github-fixture.js")){js(new String(in.readAllBytes(),StandardCharsets.UTF_8));}
            asyncJs("await connectGitHub('fixture','book','main','android-offline-fixture')");apply(call("native",new JSONObject()));
            t.check(t.a.russian.getText().toString().equals("Перевод из репозитория."),"GitHub book opens in native editor with offline API fixture");
            t.main(()->t.a.russian.append(" Исправлено на телефоне."));settle();apply(call("save",new JSONObject()));
            t.check(js("testGitHub.files['translation/01.md'].text.includes('Исправлено на телефоне.')").equals("true"),"Native save reaches GitHub adapter with UTF-8 and SHA");
            t.check(js("testGitHub.files['source/01.md'].text==='نَصٌّ مِنْ مَسْتَوْدَعِ التَّجْرِبَةِ.'").equals("true"),"GitHub source unchanged");
            t.main(()->t.a.books.menu());t.screenshot("08-book-menu");t.main(()->t.a.showPanel("editor"));
            js("testGitHub.restore()");
            result.putString("stream","\nPASS book smoke: "+t.assertions+" checks\n");
            t.finish(Activity.RESULT_OK,result);
        }catch(Throwable e){
            result.putString("stream","\nFAIL book smoke: "+e+"\n"+android.util.Log.getStackTraceString(e));
            t.finish(Activity.RESULT_CANCELED,result);
        }
    }
    JSONObject handle(String root,String path){return BookController.obj("root",root,"path",path,"name",path.substring(path.lastIndexOf('/')+1),"kind","file");}
    void asyncJs(String script)throws Exception{
        js("window.__bookTest=null;(async()=>{try{"+script+";window.__bookTest='ok'}catch(e){window.__bookTest=String(e.stack||e)}})()");
        for(int i=0;i<200;i++){String answer=js("window.__bookTest");if(!answer.equals("null")){if(!answer.equals("\"ok\""))throw new AssertionError(answer);return;}SystemClock.sleep(100);}
        throw new AssertionError("Async test timed out");
    }
    String read(DocumentFiles files,JSONObject h)throws Exception{return (String)files.execute(BookController.obj("op","read","handle",h));}
    void apply(JSONObject value){t.main(()->t.a.books.apply(value));}
    void settle()throws Exception{
        SystemClock.sleep(500);
        for(int i=0;i<100;i++){
            final boolean[] busy={true};t.main(()->busy[0]=t.a.books.busy||t.a.books.navigating);
            if(!busy[0])return;SystemClock.sleep(100);
        }
        throw new AssertionError("Native action did not finish");
    }
    JSONObject call(String command,JSONObject args)throws Exception{
        CountDownLatch done=new CountDownLatch(1);JSONObject[] value={null};String[] error={null};
        t.runOnMainSync(()->t.a.books.core.call(command,args,(v,e)->{value[0]=v;error[0]=e;done.countDown();}));
        if(!done.await(20,TimeUnit.SECONDS))throw new AssertionError("Core timed out: "+command);
        if(error[0]!=null)throw new AssertionError(command+": "+error[0]);
        return value[0];
    }
    String js(String script)throws Exception{
        CountDownLatch done=new CountDownLatch(1);String[] answer={null};
        t.runOnMainSync(()->t.a.books.core.view.evaluateJavascript(script,v->{answer[0]=v;done.countDown();}));
        if(!done.await(20,TimeUnit.SECONDS))throw new AssertionError("JS timed out");return answer[0];
    }
    void clickText(String text)throws Exception{
        for(int i=0;i<100;i++){
            AccessibilityNodeInfo root=t.getUiAutomation().getRootInActiveWindow();
            AccessibilityNodeInfo node=find(root,text);
            if(node!=null){
                while(node!=null&&!node.isClickable())node=node.getParent();
                if(node!=null&&node.performAction(AccessibilityNodeInfo.ACTION_CLICK)){SystemClock.sleep(250);return;}
            }
            SystemClock.sleep(100);
        }
        t.screenshot("picker-failure");
        throw new AssertionError("Picker button not found: "+text+"; "+tree(t.getUiAutomation().getRootInActiveWindow()));
    }
    AccessibilityNodeInfo find(AccessibilityNodeInfo node,String text){
        if(node==null)return null;
        if(node.getText()!=null&&node.getText().toString().equalsIgnoreCase(text))return node;
        for(int i=0;i<node.getChildCount();i++){AccessibilityNodeInfo found=find(node.getChild(i),text);if(found!=null)return found;}
        return null;
    }
    String tree(AccessibilityNodeInfo n){if(n==null)return "";String s=" "+n.getText()+" "+n.getContentDescription();for(int i=0;i<n.getChildCount();i++)s+=tree(n.getChild(i));return s;}
}
