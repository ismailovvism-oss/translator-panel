package ru.vychitka.lab;

import android.app.Activity;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * An article in the same native field: paragraphs, remarks to a paragraph, to selected words and
 * to the whole article, answers from the computer, «Принять» and «Не то», footnotes. Remarks are
 * written into the article's own text in the format of «База». Keyboard and field are sampled
 * every frame. Offline fake GitHub and a disposable folder; disposable emulator only.
 */
final class ArticleSmoke {
    static final String AR="بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ";
    static final String AR2=AR+" — وَالْحَمْدُ لِلَّهِ";
    final EditorSmoke t;
    final BookSmoke h;
    final FlowSmoke f;
    ArticleSmoke(EditorSmoke test){t=test;h=new BookSmoke(test);f=new FlowSmoke(test);}

    String file()throws Exception{return f.core("testArticles.files['Статья.md'].text");}
    String doc()throws Exception{return f.core("AndroidCore.article.text()");}
    /** The computer changed the article: replaces text in the fake GitHub file. */
    void computer(String from,String to,String sha)throws Exception{
        h.js("(()=>{const f=testArticles.files['Статья.md'];testArticles.files['Статья.md']={text:f.text.replace("
            +JSONObject.quote(from)+","+JSONObject.quote(to)+"),sha:"+JSONObject.quote(sha)+"};})()");
    }
    boolean waitFor(Callable<Boolean> ok,long ms)throws Exception{
        long end=SystemClock.uptimeMillis()+ms;
        while(SystemClock.uptimeMillis()<end){if(ok.call())return true;SystemClock.sleep(100);}
        return false;
    }
    void leave(){t.runOnMainSync(()->t.callActivityOnPause(t.a));}
    void back(){t.runOnMainSync(()->t.callActivityOnResume(t.a));}
    String label(Button b){String[] v={null};t.runOnMainSync(()->v[0]=b.getText().toString());return v[0];}
    String caption(){String[] v={null};t.runOnMainSync(()->v[0]=t.a.caption.getText().toString());return v[0];}
    String title(){String[] v={null};t.runOnMainSync(()->v[0]=t.a.title.getText().toString());return v[0];}
    JSONObject remarks(){return t.a.books.state.optJSONObject("remarks");}
    /** A button of the open list (menu, sections, remark card) by its label. */
    Button find(View view,String text){
        if(view instanceof Button&&((Button)view).getText().toString().trim().equals(text))return (Button)view;
        if(view instanceof ViewGroup)for(int i=0;i<((ViewGroup)view).getChildCount();i++){
            Button found=find(((ViewGroup)view).getChildAt(i),text);if(found!=null)return found;
        }
        return null;
    }
    void press(String text)throws Exception{
        boolean[] done={false};
        t.main(()->{Button b=t.a.books.list!=null?find(t.a.books.list,text):null;if(b!=null){b.performClick();done[0]=true;}});
        t.check(done[0],"List button present: "+text);
        h.settle();
    }

    void run(){
        Bundle result=new Bundle();
        try{
            t.getTargetContext().getSharedPreferences("editor-v1",0).edit().clear().commit();
            t.launch();t.waitKeyboard();
            for(int i=0;i<100&&!t.a.books.ready;i++)SystemClock.sleep(100);
            t.check(t.a.books.ready,"Shared core ready");
            t.main(()->t.a.books.autoSaveDelay=600000);
            try(java.io.InputStream in=t.getContext().getAssets().open("article-fixture.js")){h.js(new String(in.readAllBytes(),StandardCharsets.UTF_8));}
            h.asyncJs("for(const k of Object.keys(localStorage))if(/^android\\.article/.test(k))localStorage.removeItem(k)");
            t.check(!h.call("boot",new JSONObject()).optBoolean("active"),"Nothing is open before the article");

            // The «what to open» list has the article entries next to the translation ones.
            t.main(()->t.a.books.menu());
            t.main(()->{
                t.check(find(t.a.books.list,"Статьи на вычитку (GitHub)")!=null&&find(t.a.books.list,"Статья из файла на телефоне")!=null,"Article entries in the open list");
                t.check(find(t.a.books.list,"Открыть папку перевода")!=null&&find(t.a.books.list,"Подключить GitHub")!=null,"Translation entries stay");
            });
            t.screenshot("article-01-open-list");
            t.main(()->t.a.showPanel("editor"));
            // The first time the list asks where the articles are; the token is typed by its owner.
            t.main(()->t.a.books.articles());
            t.check(waitFor(()->{boolean[] v={false};t.runOnMainSync(()->v[0]=t.a.books.list!=null&&find(t.a.books.list,"Подключить репозиторий статей…")!=null);return v[0];},8000),"Connect entry offered before a repository is known");
            t.main(()->find(t.a.books.list,"Подключить репозиторий статей…").performClick());
            SystemClock.sleep(700);
            t.screenshot("article-00-connect");
            t.sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_BACK);t.waitForIdleSync();SystemClock.sleep(500);
            if(!t.a.hasWindowFocus()){t.sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_BACK);t.waitForIdleSync();SystemClock.sleep(500);}
            t.check(t.a.hasWindowFocus(),"Connect dialog dismissed");
            t.main(()->t.a.showPanel("editor"));t.waitKeyboard();
            JSONObject connected=h.call("articleConnect",BookController.obj("repo","fixture/articles","token","android-offline-fixture"));
            t.check(connected.getJSONArray("items").length()==2,"Articles of the repository listed: "+connected);
            t.main(()->t.a.books.articles());
            t.check(waitFor(()->{boolean[] v={false};t.runOnMainSync(()->v[0]=t.a.books.list!=null&&find(t.a.books.list,"Статья")!=null);return v[0];},8000),"Article list shown natively");
            t.screenshot("article-02-list");
            press("Статья");t.waitKeyboard();h.settle();
            t.check(t.a.books.article&&t.a.books.active,"Article is open");
            t.check(f.text().equals("# Проба вычитки"),"Opens on the first block: "+f.text());
            t.main(()->{
                t.check(t.a.books.remarks.getVisibility()==View.VISIBLE&&t.a.books.original.getVisibility()==View.GONE,"Remarks list takes the place of the original");
                t.check(t.a.books.review.getText().toString().equals("✎ Замечание"),"Middle button leaves a remark: "+t.a.books.review.getText());
                t.check(t.a.footer.getVisibility()==View.GONE&&t.a.books.progress.getVisibility()==View.GONE,"No bottom row and no review progress in an article");
                t.check(t.a.caption.getText().toString().startsWith("1 / 10"),"Position in the header: "+t.a.caption.getText());
                t.check(t.a.arabicScroll.getVisibility()==View.INVISIBLE&&t.a.russian.getAlpha()==1f,"No original layer over an article");
            });
            t.screenshot("article-03-open");

            // Arrows: the same field, the keyboard stays.
            f.smooth("next paragraph of an article",()->t.tap(t.a.books.next));
            t.check(f.text().equals("Первый абзац о доводе.\nВторая строка абзаца."),"Second block: "+f.text());
            t.check(title().equals("Проба вычитки"),"Section title in the header: "+title());
            f.smooth("on to the Arabic paragraph",()->t.tap(t.a.books.next));
            t.check(f.text().equals(AR),"Arabic paragraph exact in the field");

            // Editing an Arabic paragraph: exact characters reach the article.
            t.main(()->t.a.russian.setSelection(t.a.russian.length()));
            f.smooth("typing in an Arabic paragraph",()->f.type(" — وَالْحَمْدُ لِلَّهِ"));
            t.check(f.text().equals(AR2)&&doc().contains("\n\n"+AR2+"\n\n## Раздел"),"Arabic edit exact in the article: "+doc());

            // A remark to the paragraph: written in the same field, «К абзацу» returns.
            f.smooth("remark written in the same field",()->{
                t.tap(t.a.books.review);h.settle();
                t.check(f.text().isEmpty()&&title().equals("Замечание · абзац 3"),"Field cleared for the remark: "+title());
                t.check(label(t.a.books.review).equals("← К абзацу"),"Middle button returns to the paragraph");
                f.type("Проверь огласовки");h.settle();
                t.tap(t.a.books.review);
            });
            t.check(f.text().equals(AR2),"Back on the paragraph with its text: "+f.text());
            t.check(doc().contains(AR2+"\n\n{>>Проверь огласовки<<}\n\n## Раздел"),"Remark follows its paragraph in the text: "+doc());
            t.check(label(t.a.books.review).equals("✎ У абзаца: 1")&&label(t.a.books.remarks).equals("Все замечания 1")&&caption().contains("✎ 1 · ждут ответа 1"),"Counts on the buttons and in the header: "+caption());
            t.screenshot("article-04-paragraph-with-remark");

            // A remark to selected words.
            f.smooth("back one paragraph",()->t.tap(t.a.books.previous));
            String first=f.text();int word=first.indexOf("доводе");
            t.main(()->t.a.russian.setSelection(word,word+"доводе".length()));
            f.smooth("remark to selected words",()->{
                t.tap(t.a.books.review);h.settle();
                t.check(caption().startsWith("к словам «доводе»"),"Header names the words: "+caption());
                f.type("Какой довод?");h.settle();
            });
            t.screenshot("article-05-remark-to-words");
            f.smooth("return from the remark",()->t.tap(t.a.books.review));
            t.check(f.text().equals(first)&&doc().contains("Вторая строка абзаца.\n\n{>>[к словам: доводе] Какой довод?<<}\n\n"+AR2),"Remark to words in the «База» format: "+doc());

            // A general remark to the whole article, from the menu.
            t.main(()->t.a.books.menu());
            t.screenshot("article-06-menu");
            press("Общее замечание ко всей статье");t.waitKeyboard();
            t.check(title().equals("Общее замечание")&&f.text().isEmpty(),"General remark opens in the field: "+title());
            f.smooth("general remark",()->{f.type("Нет вывода в конце");h.settle();t.tap(t.a.books.review);});
            t.check(doc().endsWith("[^1]: Текст сноски.\n\n%%замечания\n1. Нет вывода в конце\n%%\n"),"General block at the end: "+doc());
            t.check(remarks().optInt("total")==3&&remarks().optInt("open")==3,"Three remarks, all wait for an answer: "+remarks());
            // A remark still being typed is in the list as soon as the list opens.
            t.tap(t.a.books.review);h.settle();
            t.check(t.a.panel.equals("list"),"A paragraph with remarks shows them first");
            press("＋ Ещё замечание к этому абзацу");t.waitKeyboard();
            t.check(f.text().isEmpty()&&title().startsWith("Замечание"),"One more remark to the same paragraph: "+title());
            f.type("Набрано и сразу в список");
            t.tap(t.a.books.remarks);h.settle();
            t.check(t.a.panel.equals("list")&&remarks().optInt("total")==4,"Typed remark reaches the list: "+remarks());
            t.main(()->t.a.showPanel("editor"));t.waitKeyboard();
            t.check(f.text().equals("Набрано и сразу в список")&&title().startsWith("Замечание"),"Back in the same remark: "+f.text());
            // Emptying a new remark takes it out of the text again.
            t.main(()->t.a.russian.setText(""));h.settle();
            t.tap(t.a.books.review);h.settle();
            t.check(remarks().optInt("total")==3&&!doc().contains("Набрано и сразу"),"Emptied remark left no trace: "+doc());

            // Leaving the app saves; the computer answers; the answers appear on return.
            leave();
            t.check(waitFor(()->file().equals(doc()),8000),"Article saved on leaving the app");
            back();h.settle();
            computer("{>>[к словам: доводе] Какой довод?<<}","{>>[к словам: доводе] Какой довод?\n✓ Уточнил довод<<}","pc-1");
            computer("{>>Проверь огласовки<<}","{>>Проверь огласовки\n✓ Проверил<<}","pc-2");
            leave();
            f.smooth("answers pulled on return",()->{back();waitFor(()->remarks().optInt("answers")==2,8000);});
            t.check(remarks().optInt("answers")==2&&remarks().optInt("open")==1,"Two answers, one still waits: "+remarks());
            t.check(label(t.a.books.remarks).equals("Ответы: 2"),"List button shows the answers: "+label(t.a.books.remarks));

            // The list: «Принять» removes the remark, «Не то» reopens it with a note.
            t.tap(t.a.books.remarks);
            t.check(t.a.panel.equals("list"),"Remark list opened by its button");
            t.screenshot("article-07-remarks");
            press("✓ Принять");
            t.check(t.a.panel.equals("list")&&!doc().contains("Какой довод?"),"Accepted remark left the text, the list stays: "+doc());
            t.check(doc().contains("Вторая строка абзаца.\n\n"+AR2),"Paragraphs keep one blank line after removal");
            press("↩ Не то");t.waitKeyboard();
            t.check(t.a.panel.equals("editor")&&f.text().isEmpty()&&title().startsWith("Ответ на замечание"),"«Не то» is written in the same field: "+title());
            f.smooth("«не то» typed and returned",()->{f.type("Не то: проверь ещё раз");h.settle();t.tap(t.a.books.review);});
            t.check(doc().contains("{>>Проверь огласовки\n✓ Проверил\n↩ Не то: проверь ещё раз<<}"),"Author's note joins the thread: "+doc());
            JSONArray list=remarks().getJSONArray("list");
            t.check(list.length()==2&&list.getJSONObject(1).getString("status").equals("open"),"The remark is open again: "+list);

            // Sections are the article's headings; a footnote opens in the same field.
            t.main(()->t.a.books.chapters());
            press("Раздел со списком");
            t.check(f.text().equals("## Раздел со списком"),"Section jump: "+f.text());
            h.apply(h.call("select",BookController.obj("key","u:8")));h.settle();
            t.check(f.text().equals("Абзац со сноской.[^1] И ещё слова."),"Paragraph with a footnote: "+f.text());
            t.main(()->t.check(t.a.noteButton.getVisibility()==View.VISIBLE,"Footnote button offered"));
            f.smooth("footnote in the same field",()->{t.tap(t.a.noteButton);h.settle();
                t.check(f.text().equals("Текст сноски."),"Footnote text: "+f.text());
                t.main(()->t.a.russian.setSelection(t.a.russian.length()));f.type(" Уточнено.");h.settle();t.tap(t.a.books.review);});
            t.check(doc().contains("[^1]: Текст сноски. Уточнено.\n"),"Footnote edited in place: "+doc());

            // Saved; the file is what the phone shows; front matter and Arabic are intact.
            t.main(()->t.a.books.saveNow());
            t.check(waitFor(()->file().equals(doc()),8000),"Saved on request");
            String saved=file();
            t.check(saved.startsWith("---\ntags: [статья]\ntitle: Проба\n---\n# Проба вычитки\n\nПервый абзац о доводе."),"Front matter and order kept");
            t.check(new String(saved.getBytes(StandardCharsets.UTF_8),StandardCharsets.UTF_8).contains(AR2),"Arabic exact after the whole session");
            try(FileOutputStream out=new FileOutputStream(new File(t.getTargetContext().getExternalFilesDir(null),"article-github.md"))){out.write(saved.getBytes(StandardCharsets.UTF_8));}
            t.screenshot("article-08-end");

            // Back to translation: any book entry closes the article.
            h.js("testArticles.restore()");
            fileArticle();
            result.putString("stream","\nPASS article smoke: "+t.assertions+" checks; remarks in the same field, keyboard sampled every frame\n");
            t.finish(Activity.RESULT_OK,result);
        }catch(Throwable e){
            result.putString("stream","\nFAIL article smoke after "+t.assertions+" checks: "+e+"\n"+android.util.Log.getStackTraceString(e));
            t.finish(Activity.RESULT_CANCELED,result);
        }
    }

    /** A real file through Android's own picker and storage: Documents/VychitkaArticleTest/article.md. */
    void fileArticle()throws Exception{
        t.getTargetContext().getSharedPreferences("documents",0).edit().putString("lastPickerUri",
            "content://com.android.externalstorage.documents/document/primary%3ADocuments%2FVychitkaArticleTest").commit();
        CountDownLatch picked=new CountDownLatch(1);JSONObject[] opened={null};String[] error={null};
        t.runOnMainSync(()->t.a.books.core.call("articlePick",new JSONObject(),(v,e)->{opened[0]=v;error[0]=e;picked.countDown();}));
        h.clickText("article.md");
        t.check(picked.await(20,TimeUnit.SECONDS),"System file picker completed");
        t.check(error[0]==null&&opened[0]!=null&&opened[0].optBoolean("article"),"File article opened: "+error[0]);
        h.apply(opened[0]);t.waitKeyboard();h.settle();
        t.check(f.text().equals("# Статья из файла"),"File article in the field: "+f.text());
        f.smooth("move in a file article",()->t.tap(t.a.books.next));
        String paragraph=f.text();
        t.check(paragraph.equals("Абзац из файла телефона, с арабским: "+AR+"."),"File paragraph exact: "+paragraph);
        f.smooth("remark in a file article",()->{t.tap(t.a.books.review);h.settle();f.type("Замечание с телефона");h.settle();t.tap(t.a.books.review);});
        t.main(()->t.a.russian.setSelection(t.a.russian.length()));
        f.type(" Правка.");h.settle();
        // The app is closed before anything was saved: article, place and typing come back.
        t.main(()->{t.a.russian.append(" Набрано перед закрытием.");t.a.finish();});
        t.launch();
        for(int i=0;i<100&&(!t.a.books.ready||!t.a.books.active);i++)SystemClock.sleep(100);
        h.settle();t.waitKeyboard();
        String edited=paragraph+" Правка. Набрано перед закрытием.";
        t.check(t.a.books.article&&f.text().equals(edited),"Article and last keystrokes recover after an immediate close: "+f.text()
            +" | notice: "+t.a.books.lastNotice+" | ready="+t.a.books.ready+" active="+t.a.books.active+" | "+h.js("JSON.stringify([localStorage.getItem('android.article.last'),(localStorage.getItem('android.article.doc')||'').length,(localStorage.getItem('android.article.draft')||'').length])"));
        t.check(!t.a.books.faulted&&doc().contains("{>>Замечание с телефона<<}"),"Remark kept across the restart");
        t.main(()->t.a.books.saveNow());
        t.check(waitFor(()->!t.a.books.state.optBoolean("dirty"),8000),"File article saved through Android storage");
        t.check(doc().contains(edited+"\n\n{>>Замечание с телефона<<}\n"),"Edit and remark in the file text: "+doc());
        t.screenshot("article-09-file");
    }
}
