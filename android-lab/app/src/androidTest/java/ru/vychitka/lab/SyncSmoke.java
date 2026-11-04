package ru.vychitka.lab;

import android.app.Activity;
import android.os.Bundle;
import android.os.SystemClock;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Callable;

/**
 * Saving by itself and pulling the other device's edits: after a pause in typing, on
 * leaving the app and on coming back. Keyboard and field are sampled every frame.
 * Offline fake GitHub; disposable emulator only.
 */
final class SyncSmoke {
    final EditorSmoke t;
    final BookSmoke h;
    final FlowSmoke f;
    SyncSmoke(EditorSmoke test){t=test;h=new BookSmoke(test);f=new FlowSmoke(test);}

    String file()throws Exception{return f.core("testGitHub.files['translation/01.md'].text");}
    /** The computer changed the book: replaces text in the fake GitHub file. */
    void computer(String from,String to,String sha)throws Exception{
        h.js("(()=>{const f=testGitHub.files['translation/01.md'];testGitHub.files['translation/01.md']={text:f.text.replace("
            +JSONObject.quote(from)+","+JSONObject.quote(to)+"),sha:"+JSONObject.quote(sha)+"};})()");
    }
    boolean waitFor(Callable<Boolean> ok,long ms)throws Exception{
        long end=SystemClock.uptimeMillis()+ms;
        while(SystemClock.uptimeMillis()<end){if(ok.call())return true;SystemClock.sleep(100);}
        return false;
    }
    void leave(){t.runOnMainSync(()->t.callActivityOnPause(t.a));}
    void back(){t.runOnMainSync(()->t.callActivityOnResume(t.a));}

    void run(){
        Bundle result=new Bundle();
        try{
            t.getTargetContext().getSharedPreferences("editor-v1",0).edit().clear().commit();
            t.launch();t.waitKeyboard();
            for(int i=0;i<100&&!t.a.books.ready;i++)SystemClock.sleep(100);
            t.check(t.a.books.ready,"Shared core ready");
            try(java.io.InputStream in=t.getContext().getAssets().open("github-flow.js")){h.js(new String(in.readAllBytes(),StandardCharsets.UTF_8));}
            h.asyncJs("for(const k of Object.keys(localStorage))if(/^(vychitka\\.notebook\\.v1|android\\.focus):github:fixture/.test(k))localStorage.removeItem(k);await connectGitHub('fixture','book','main','android-offline-fixture')");
            h.apply(h.call("native",new JSONObject()));t.waitKeyboard();h.settle();
            t.check(f.text().equals("Первый абзац."),"GitHub book opens on the first paragraph: "+f.text());
            t.main(()->t.a.books.autoSaveDelay=800);

            // A pause in typing: the paragraph reaches GitHub without «Сохранить»; the keyboard stays.
            t.main(()->t.a.russian.setSelection(t.a.russian.length()));
            f.smooth("save after a pause",()->{f.type(" С телефона.");SystemClock.sleep(3000);});
            t.check(file().contains("Первый абзац. С телефона.\n"),"Saved by itself after a pause: "+file());
            t.check(file().startsWith("---\ntitle: Поток\nstatus: draft\ncustom: сохранить\n---"),"Front matter kept");
            t.check(!t.a.books.state.optBoolean("dirty"),"Nothing left unsaved");
            t.main(()->t.check(!t.a.caption.getText().toString().contains("не сохранено"),"Caption reports no unsaved work: "+t.a.caption.getText()));
            // A review mark travels the same way.
            f.smooth("review saved by itself",()->{t.tap(t.a.books.review);SystemClock.sleep(3000);});
            t.check(file().contains("<!-- vychitka-reviewed s001 "),"Review mark saved by itself: "+file());

            // Leaving the app saves at once, without waiting for the pause.
            t.main(()->t.a.books.autoSaveDelay=600000);
            t.main(()->t.a.russian.setSelection(t.a.russian.length()));
            f.type(" Перед уходом.");h.settle();
            t.check(!file().contains("Перед уходом."),"Not written while typing goes on");
            leave();
            t.check(waitFor(()->file().contains("Первый абзац. С телефона. Перед уходом.\n"),8000),"Saved on leaving the app: "+file());
            back();h.settle();
            t.check(f.text().equals("Первый абзац. С телефона. Перед уходом."),"Same text after coming back: "+f.text());

            // Back in the app: what the computer changed appears in the same field.
            computer("Первый абзац. С телефона. Перед уходом.","Первый абзац, исправлен на компьютере.","computer-1");
            computer("Четвёртый абзац.","Четвёртый, тоже с компьютера.","computer-2");
            leave();
            f.smooth("pull on return",()->{back();waitFor(()->f.text().startsWith("Первый абзац, исправлен"),8000);});
            t.check(f.text().equals("Первый абзац, исправлен на компьютере."),"Computer's text shown on return: "+f.text());
            t.check(f.paragraph("ru:4").equals("Четвёртый, тоже с компьютера."),"Other paragraphs pulled too: "+f.paragraph("ru:4"));
            t.check(!t.a.books.current.getBoolean("reviewed"),"Changed text needs a new review");
            t.check(f.core("testGitHub.files['source/01.md'].text===testGitHub.source").equals("true"),"Arabic source untouched");

            // A paragraph inserted above by the computer while the phone edits further down:
            // the save merges both, and the phone keeps editing its own paragraph.
            t.main(()->t.a.books.autoSaveDelay=600000);
            h.apply(h.call("select",BookController.obj("key","ru:3")));h.settle();
            t.check(f.text().equals("Третий абзац."),"Third paragraph open: "+f.text());
            t.main(()->t.a.russian.setSelection(t.a.russian.length()));
            f.type(" С телефона.");h.settle();
            computer("<!-- s002a -->","Вставка с компьютера.\n\n<!-- s002a -->","computer-insert");
            f.smooth("merge with an insertion above",()->{t.main(()->t.a.books.autoSave());
                waitFor(()->file().contains("Третий абзац. С телефона.")&&file().contains("Вставка с компьютера."),8000);});
            t.check(file().contains("Вставка с компьютера.\n\n<!-- s002a -->")&&file().contains("<!-- s003 -->\nТретий абзац. С телефона."),"Both edits merged on GitHub: "+file());
            t.check(waitFor(()->t.a.books.current.optString("key").equals("ru:4"),5000),"The phone follows its paragraph: "+t.a.books.current.optString("key"));
            t.check(f.text().equals("Третий абзац. С телефона."),"Field unchanged by the merge: "+f.text());
            f.type(" Ещё.");h.settle();
            t.check(f.paragraph("ru:4").equals("Третий абзац. С телефона. Ещё.")&&f.paragraph("ru:1").equals("Вставка с компьютера."),"Typing after the merge lands in the same paragraph: "+f.paragraph("ru:4"));
            t.main(()->t.a.books.autoSave());
            t.check(waitFor(()->file().contains("Третий абзац. С телефона. Ещё."),8000),"Saved after the merge: "+file());
            h.apply(h.call("select",BookController.obj("key","ru:0")));h.settle();
            t.check(f.text().equals("Первый абзац, исправлен на компьютере."),"Back on the first paragraph: "+f.text());

            // Typing right after coming back, while the other device changed the same paragraph:
            // the typing is kept on the phone and nothing in the book is overwritten.
            h.js("testGitHub.delay=1500");
            computer("Первый абзац, исправлен на компьютере.","Первый абзац, ещё раз с компьютера.","computer-3");
            String remote=file();
            leave();h.settle();back();
            SystemClock.sleep(400);t.main(()->t.a.russian.setSelection(t.a.russian.length()));f.type(" Набрано сразу.");
            t.check(waitFor(()->{boolean[] v={false};t.runOnMainSync(()->v[0]=t.a.books.faulted);return v[0];},15000),"Conflicting typing is stopped, not merged silently");
            h.js("testGitHub.delay=0");
            t.check(file().equals(remote),"The book keeps the computer's text");
            t.check(t.a.prefs.getString("nativePending","").contains("Набрано сразу."),"The phone keeps its typing as a draft to copy");
            t.screenshot("sync-end");
            h.js("testGitHub.restore()");
            result.putString("stream","\nPASS sync smoke: "+t.assertions+" checks; saved by itself and pulled on return, keyboard sampled every frame\n");
            t.finish(Activity.RESULT_OK,result);
        }catch(Throwable e){
            result.putString("stream","\nFAIL sync smoke after "+t.assertions+" checks: "+e+"\n"+android.util.Log.getStackTraceString(e));
            t.finish(Activity.RESULT_CANCELED,result);
        }
    }
}
