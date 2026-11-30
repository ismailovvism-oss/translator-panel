package ru.vychitka.lab;

import android.app.Activity;
import android.os.Bundle;
import android.os.SystemClock;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;

/** Native scheduling and display of shared notes; disposable offline GitHub only. */
final class NotesSmoke {
    final EditorSmoke t;
    final BookSmoke h;
    final FlowSmoke f;
    final SyncSmoke s;
    NotesSmoke(EditorSmoke test){t=test;h=new BookSmoke(test);f=new FlowSmoke(test);s=new SyncSmoke(test);}
    String disk()throws Exception{return f.core("testGitHub.files['vychitka-notes.json']?.text||''");}
    void change(String script)throws Exception{h.js("(()=>{"+script+";reviewStateChanged();notebookPersist()})()");}
    void computer(String script)throws Exception{
        h.js("(()=>{const d=JSON.parse(testGitHub.files['vychitka-notes.json'].text);"+script+";testGitHub.files['vychitka-notes.json']={text:JSON.stringify(d),sha:'pc-'+Date.now()};})()");
    }
    void run(){
        Bundle result=new Bundle();
        try{
            t.getTargetContext().getSharedPreferences("editor-v1",0).edit().clear().commit();
            t.launch();t.waitKeyboard();
            for(int i=0;i<100&&!t.a.books.ready;i++)SystemClock.sleep(100);
            t.check(t.a.books.ready,"Core ready");
            try(java.io.InputStream in=t.getContext().getAssets().open("github-flow.js")){h.js(new String(in.readAllBytes(),StandardCharsets.UTF_8));}
            h.asyncJs("for(const k of Object.keys(localStorage))if(/^(vychitka\\.notebook\\.v1|android\\.focus):github:fixture/.test(k))localStorage.removeItem(k);localStorage.setItem(AUTOSYNC_KEY,'on');await connectGitHub('fixture','book','main','android-offline-fixture')");
            h.apply(h.call("native",new JSONObject()));t.waitKeyboard();h.settle();
            t.main(()->t.a.books.autoSaveDelay=900);
            t.check(t.a.books.state.getInt("total")==7&&t.a.books.state.getJSONObject("progress").getInt("total")==6,"N:M counts as one pair, seven editable parts");
            final String before=f.text();
            t.main(()->t.a.russian.setSelection(4));
            f.smooth("notes-only save behind native editor",()->{
                change("notebook.data.notes.push({id:'native-note',pair:workPair(reviewCatalogue().entries[0]),text:'Заметка телефона',requiresResolution:false,resolved:false})");
                t.check(s.waitFor(()->disk().contains("Заметка телефона"),9000),"Bridge wakes native notes-only autosave");
            });
            t.check(f.text().equals(before),"Notes save does not replace native text");
            t.main(()->t.check(t.a.russian.getSelectionStart()==4,"Notes save preserves caret"));
            t.check(t.a.books.state.getJSONObject("current").getInt("annotations")==1,"Native note count refreshed");
            t.main(()->t.check(t.a.caption.getText().toString().contains("✎ 1"),"Visible annotation mark"));
            t.check(t.a.books.state.getJSONObject("progress").getInt("questions")==0,"Ordinary note is not an unresolved task");
            f.smooth("review with notes and progress",()->t.tap(t.a.books.review));
            t.check(t.a.books.state.getJSONObject("progress").getInt("reviewed")==1,"Progress follows review");
            f.smooth("first pending",()->t.main(()->t.a.books.run("firstPending",new JSONObject(),false)));
            t.check(t.a.books.current.getString("key").equals("ru:1"),"First pending opens the group");
            f.smooth("review N:M",()->{t.tap(t.a.books.review);t.tap(t.a.books.review);});
            t.check(t.a.books.state.getJSONObject("progress").getInt("reviewed")==2,"N:M adds one reviewed pair");
            t.main(()->t.a.books.run("pending",BookController.obj("enabled",true),false));h.settle();
            t.check(t.a.books.state.getJSONObject("progress").getInt("total")==6,"Pending filter preserves denominator");
            h.apply(h.call("pending",BookController.obj("enabled",false)));h.apply(h.call("select",BookController.obj("key","ru:0")));
            t.main(()->t.a.books.run("addNote",new JSONObject(),true));h.settle();
            h.js("(()=>{const ed=document.querySelector('#pairQuestionText');ed.value='Из открытой заметки';ed.dispatchEvent(new Event('input',{bubbles:true}));})()");
            t.check(s.waitFor(()->disk().contains("Из открытой заметки"),9000),"Autosaves while notes editor stays open");
            t.check(t.a.books.toolsVisible,"Save leaves tools open");
            h.js("window.noteInput=document.querySelector('#pairQuestionText');noteInput.focus();noteInput.setSelectionRange(3,3)");
            computer("d.notes[0].reply.text='Ответ Claude: التَّوْحِيدُ';");
            s.back();h.settle();
            t.check(s.waitFor(()->f.core("notebook.data.notes[0].reply?.text").contains("Ответ Claude"),8000),"Return pulls external answer with tools open");
            t.check(f.core("document.activeElement===noteInput&&noteInput.selectionStart===3").equals("true"),"Return preserves note focus and caret");
            t.main(()->t.a.books.closeTools());h.settle();t.waitKeyboard();
            t.screenshot("notes-editor-progress");
            // An ordinary text field edit and an incoming reply are independent.
            t.main(()->t.a.books.autoSaveDelay=600000);
            change("notebook.data.notes[0].text='Правка с телефона'");
            computer("d.notes[0].reply.text='Ответ обновлён';");
            f.smooth("independent note merge",()->{t.main(()->t.a.books.autoSave());t.check(s.waitFor(()->disk().contains("Правка с телефона"),8000),"Phone note saved");});
            t.check(disk().contains("Ответ обновлён"),"Independent remote answer retained");
            change("notebook.data.notes[0].text='Моя версия'");computer("d.notes[0].text='Версия компьютера';");
            t.main(()->t.a.books.autoSave());h.settle();
            t.check(t.a.books.state.getJSONObject("notesStorage").getInt("conflicts")>0,"Conflict reaches native state");
            t.check(disk().contains("Версия компьютера"),"Conflict does not overwrite remote note");
            t.main(()->t.a.books.autoSaveDelay=900);
            f.smooth("text still saves during a note conflict",()->{
                f.type("Правка при конфликте. ");
                t.check(s.waitFor(()->s.file().contains("Правка при конфликте."),9000),"Notes conflict does not starve translation autosave");
            });
            t.main(()->{t.check(t.a.caption.getText().toString().contains("Заметки не сохранены"),"Error persists in native header");t.a.books.menu();});
            t.screenshot("notes-conflict-menu");
            t.main(()->t.a.books.run("notesConflict",new JSONObject(),true));h.settle();
            t.check(f.core("!!document.querySelector('#notesConflictApply')").equals("true"),"Native menu opens field-level conflict resolver");
            t.check(f.core("testGitHub.files['source/01.md'].text===testGitHub.source").equals("true"),"Arabic source byte-for-byte intact");
            result.putString("stream","\nPASS notes smoke: "+t.assertions+" checks\n");t.finish(Activity.RESULT_OK,result);
        }catch(Throwable e){result.putString("stream","\nFAIL notes smoke after "+t.assertions+" checks: "+e+"\n"+android.util.Log.getStackTraceString(e));t.finish(Activity.RESULT_CANCELED,result);}
    }
}
