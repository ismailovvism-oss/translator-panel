package ru.vychitka.lab;

import android.app.Activity;
import android.os.Bundle;
import android.os.SystemClock;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;

/**
 * Update over the previous version on a disposable emulator: phase "before" runs on 0.2
 * and stores a review the old way (app memory only); phase "after" runs on the new
 * version installed over it and moves that review into the book file.
 */
final class UpgradeSmoke {
    final EditorSmoke t;
    final BookSmoke h;
    UpgradeSmoke(EditorSmoke test){t=test;h=new BookSmoke(test);}
    void open()throws Exception{
        t.launch();
        for(int i=0;i<100&&!t.a.books.ready;i++)SystemClock.sleep(100);
        t.check(t.a.books.ready,"Shared core ready");
        try(java.io.InputStream in=t.getContext().getAssets().open("github-flow.js")){h.js(new String(in.readAllBytes(),StandardCharsets.UTF_8));}
        h.asyncJs("await connectGitHub('fixture','book','main','android-offline-fixture')");
        h.apply(h.call("native",new JSONObject()));h.settle();
        h.apply(h.call("select",BookController.obj("key","ru:0")));
    }
    void run(String phase){
        Bundle result=new Bundle();
        try{
            open();
            if("before".equals(phase)){
                h.apply(h.call("review",BookController.obj("reviewed",true)));
                t.check(t.a.books.current.getBoolean("reviewed"),"Old version shows its own review");
                t.check(h.js("testGitHub.files['translation/01.md'].text.includes('vychitka-reviewed')").equals("false"),"Old version keeps the review out of the book");
                // Let WebView commit its storage to disk before the test process ends.
                SystemClock.sleep(3000);
            }else{
                t.check(!t.a.books.current.getBoolean("reviewed"),"After the update only the book counts");
                String kept=h.js("Object.values(notebook.data.reviews).filter(v=>typeof v==='string').length");
                t.check(kept.equals("1"),"Old review survived the update in app storage: "+kept+" "+h.js("JSON.stringify([notebook.id,Object.keys(localStorage)])"));
                h.call("migrate",new JSONObject());
                for(int i=0;i<100&&!h.js("!!document.querySelector('#reviewMigrationRun')").equals("true");i++)SystemClock.sleep(100);
                h.js("document.querySelector('#reviewMigrationRun').click()");
                for(int i=0;i<100&&!h.js("/Перенесено отметок: 1/.test($('reviewMigrationStatus').textContent)").equals("true");i++)SystemClock.sleep(100);
                t.check(h.js("testGitHub.files['translation/01.md'].text.includes('<!-- vychitka-reviewed s001 ')").equals("true"),"Migration wrote the review into the GitHub file");
                h.apply(h.call("native",new JSONObject()));h.settle();
                h.apply(h.call("select",BookController.obj("key","ru:0")));
                t.check(t.a.books.current.getBoolean("reviewed"),"Migrated review shown on the phone");
            }
            result.putString("stream","\nPASS upgrade "+phase+": "+t.assertions+" checks\n");
            t.finish(Activity.RESULT_OK,result);
        }catch(Throwable e){
            result.putString("stream","\nFAIL upgrade "+phase+" after "+t.assertions+" checks: "+e+"\n"+android.util.Log.getStackTraceString(e));
            t.finish(Activity.RESULT_CANCELED,result);
        }
    }
}
