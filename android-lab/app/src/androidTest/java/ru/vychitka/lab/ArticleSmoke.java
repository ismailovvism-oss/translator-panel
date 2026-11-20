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
    /** The open list has a button with this label. */
    boolean listed(String text){boolean[] v={false};t.runOnMainSync(()->v[0]=t.a.books.list!=null&&find(t.a.books.list,text)!=null);return v[0];}
    void press(String text)throws Exception{
        boolean[] done={false};
        t.main(()->{Button b=t.a.books.list!=null?find(t.a.books.list,text):null;if(b!=null){b.performClick();done[0]=true;}});
        t.check(done[0],"List button present: "+text);
        h.settle();
    }

    boolean keyboard(){
        boolean[] v={false};
        t.runOnMainSync(()->v[0]=t.a.root.getRootWindowInsets().isVisible(android.view.WindowInsets.Type.ime()));
        return v[0];
    }
    void noKeyboard(String stage)throws Exception{t.check(waitFor(()->!keyboard(),6000),"No keyboard while reading: "+stage);}
    android.widget.TextView block(String key){return t.a.books.reader.blocks.get(key);}
    String shown(String key){String[] v={null};t.runOnMainSync(()->v[0]=block(key)!=null?block(key).getText().toString():null);return v[0];}
    int screenY(String key){int[] at=new int[2];t.runOnMainSync(()->block(key).getLocationOnScreen(at));return at[1];}
    /** A line of text (not a button) of the reader that contains these words. */
    android.widget.TextView words(View view,String text){
        if(view instanceof android.widget.TextView&&!(view instanceof Button)&&((android.widget.TextView)view).getText().toString().contains(text))return (android.widget.TextView)view;
        if(view instanceof ViewGroup)for(int i=0;i<((ViewGroup)view).getChildCount();i++){
            android.widget.TextView found=words(((ViewGroup)view).getChildAt(i),text);if(found!=null)return found;
        }
        return null;
    }
    boolean reads(String text){boolean[] v={false};t.runOnMainSync(()->v[0]=words(t.a.books.reader.column,text)!=null);return v[0];}
    void pressInReader(String text)throws Exception{
        boolean[] done={false};
        t.main(()->{Button b=find(t.a.books.reader.column,text);if(b!=null){b.performClick();done[0]=true;}});
        t.check(done[0],"Reader button present: "+text);
        h.settle();
    }
    void pick(String key)throws Exception{
        t.main(()->t.a.books.reader.show(key,true));SystemClock.sleep(300);
        t.tap(block(key));
        t.check(waitFor(()->key.equals(t.a.books.current.optString("key")),5000),"Tap picks the paragraph "+key+": "+t.a.books.current.optString("key"));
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
            press("Статья");

            // An article opens for reading: the whole text, no keyboard.
            t.check(t.a.books.article&&t.a.books.active&&t.a.books.reading,"Article opens for reading");
            t.check(waitFor(()->{int[] n={0};t.runOnMainSync(()->n[0]=t.a.books.reader.blocks.size());return n[0]==10;},8000),"The whole article is on one scrolling page");
            noKeyboard("article opened");
            t.main(()->{
                t.check(t.a.books.reader.scroll.getVisibility()==View.VISIBLE&&t.a.workspace.getVisibility()==View.INVISIBLE,"Reader takes the page, the field is away");
                t.check(t.a.books.previous.getVisibility()==View.GONE&&t.a.books.next.getVisibility()==View.GONE,"No paging arrows while reading");
                t.check(t.a.books.edit.getVisibility()==View.VISIBLE&&t.a.books.remarks.getVisibility()==View.VISIBLE&&t.a.books.read.getVisibility()==View.GONE,"Reading buttons: remark, edit, all remarks");
                t.check(t.a.books.review.getText().toString().equals("✎ Замечание")&&t.a.books.original.getVisibility()==View.GONE,"Middle button leaves a remark: "+t.a.books.review.getText());
                t.check(t.a.footer.getVisibility()==View.GONE&&t.a.books.progress.getVisibility()==View.GONE,"No bottom row and no review progress in an article");
                t.check(t.a.caption.getText().toString().startsWith("1 / 10"),"Position in the header: "+t.a.caption.getText());
            });
            t.check(shown("u:0").equals("Проба вычитки")&&shown("u:2").equals(AR)&&shown("u:4").equals("•  пункт один"),"Markdown marks become looks, words stay: "+shown("u:0")+" | "+shown("u:4"));
            t.check(shown("u:7").equals("Выноска\nТекст выноски.")&&shown("u:8").equals("Абзац со сноской.1 И ещё слова."),"Callout and footnote mark rendered: "+shown("u:7")+" | "+shown("u:8"));
            t.check(reads("Сноски")&&reads("1  Текст сноски."),"Footnotes close the article");
            t.screenshot("article-03-reading");

            // A tap picks the paragraph; «✎ Замечание» opens a strip over the keyboard, the text above stays put.
            pick("u:2");
            t.main(()->t.check(t.a.books.reader.selected.equals("u:2")&&t.a.title.getText().toString().equals("Проба вычитки"),"Picked paragraph is marked"));
            noKeyboard("a tap only picks");
            int above=screenY("u:1");
            t.tap(t.a.books.review);h.settle();t.waitKeyboard();
            t.main(()->{
                t.check(t.a.title.getText().toString().equals("Замечание · абзац 3")&&t.a.russian.getText().length()==0,"Remark field opened: "+t.a.title.getText());
                t.check(t.a.books.review.getText().toString().equals("✓ Готово")&&t.a.books.edit.getVisibility()==View.GONE,"«Готово» closes the remark");
                t.check(t.a.workspace.getVisibility()==View.VISIBLE&&t.a.workspace.getHeight()==t.a.dp(112)&&t.a.russian.hasFocus(),"The field is a strip above the keyboard: "+t.a.workspace.getHeight());
                t.check(t.a.books.reader.scroll.getVisibility()==View.VISIBLE,"The article stays on screen while a remark is written");
            });
            t.check(screenY("u:1")==above,"The text does not move when the keyboard comes: "+above+" -> "+screenY("u:1"));
            f.type("Проверь огласовки");h.settle();
            t.screenshot("article-04-remark-strip");
            t.tap(t.a.books.review);h.settle();
            noKeyboard("remark done");
            t.check(screenY("u:1")==above,"The text does not move when the keyboard goes: "+above+" -> "+screenY("u:1"));
            t.check(doc().contains(AR+"\n\n{>>Проверь огласовки<<}\n\n## Раздел"),"Remark follows its paragraph in the text: "+doc());
            t.check(waitFor(()->reads("Проверь огласовки"),6000),"The remark stands as a card under its paragraph");
            t.check(caption().contains("✎ 1 · ждут ответа 1")&&label(t.a.books.remarks).equals("Все замечания 1"),"Counts in the header and on the list button: "+caption());

            // Words selected by a long press: the remark is to them.
            pick("u:1");
            String first=shown("u:1");int word=first.indexOf("доводе");
            t.main(()->android.text.Selection.setSelection((android.text.Spannable)block("u:1").getText(),word,word+"доводе".length()));
            t.tap(t.a.books.review);h.settle();t.waitKeyboard();
            t.check(caption().startsWith("к словам «доводе»"),"Header names the words: "+caption());
            f.type("Какой довод?");h.settle();
            t.tap(t.a.books.review);h.settle();noKeyboard("remark to words done");
            t.check(doc().contains("Вторая строка абзаца.\n\n{>>[к словам: доводе] Какой довод?<<}\n\n"+AR),"Remark to words in the «База» format: "+doc());

            // A general remark to the whole article, from the menu.
            t.main(()->t.a.books.menu());
            t.screenshot("article-05-menu");
            press("Общее замечание ко всей статье");t.waitKeyboard();
            t.check(title().equals("Общее замечание")&&f.text().isEmpty(),"General remark opens in the strip: "+title());
            f.type("Нет вывода в конце");h.settle();
            t.tap(t.a.books.review);h.settle();noKeyboard("general remark done");
            t.check(doc().endsWith("[^1]: Текст сноски.\n\n%%замечания\n1. Нет вывода в конце\n%%\n"),"General block at the end: "+doc());
            t.check(remarks().optInt("total")==3&&remarks().optInt("open")==3,"Three remarks, all wait for an answer: "+remarks());
            t.check(waitFor(()->reads("Общие замечания")&&reads("Нет вывода в конце"),6000),"General remarks close the article");

            // Leaving the app saves; the computer answers; the answers stand under their paragraphs.
            leave();
            t.check(waitFor(()->file().equals(doc()),8000),"Article saved on leaving the app");
            back();h.settle();
            computer("{>>[к словам: доводе] Какой довод?<<}","{>>[к словам: доводе] Какой довод?\n✓ Уточнил довод<<}","pc-1");
            computer("{>>Проверь огласовки<<}","{>>Проверь огласовки\n✓ Проверил<<}","pc-2");
            leave();back();
            t.check(waitFor(()->remarks().optInt("answers")==2,8000),"Two answers pulled on return: "+remarks());
            t.check(waitFor(()->reads("✓ Claude: Уточнил довод")&&reads("✓ Claude: Проверил"),6000),"Answers are shown in the text, under their paragraphs");
            t.check(label(t.a.books.remarks).equals("Ответы: 2"),"List button shows the answers: "+label(t.a.books.remarks));
            noKeyboard("answers pulled");
            t.screenshot("article-06-answers");

            // «Принять» and «Не то» right under the paragraph.
            pressInReader("✓ Принять");
            t.check(!doc().contains("Какой довод?")&&doc().contains("Вторая строка абзаца.\n\n"+AR),"Accepted remark left the text, paragraphs keep one blank line: "+doc());
            t.check(waitFor(()->!reads("Какой довод?"),6000),"…and left the page");
            pressInReader("↩ Не то");t.waitKeyboard();
            t.check(f.text().isEmpty()&&title().startsWith("Ответ на замечание"),"«Не то» is written in the strip: "+title());
            f.type("Не то: проверь ещё раз");h.settle();
            t.tap(t.a.books.review);h.settle();noKeyboard("«не то» done");
            t.check(doc().contains("{>>Проверь огласовки\n✓ Проверил\n↩ Не то: проверь ещё раз<<}"),"Author's note joins the thread: "+doc());
            JSONArray list=remarks().getJSONArray("list");
            t.check(list.length()==2&&list.getJSONObject(1).getString("status").equals("open"),"The remark is open again: "+list);

            // The list of all remarks takes the whole screen in reading; a section jumps to its heading.
            t.tap(t.a.books.remarks);
            t.check(t.a.panel.equals("list"),"Remark list opened by its button");
            t.screenshot("article-07-remarks");
            t.main(()->t.a.showPanel("editor"));SystemClock.sleep(400);
            noKeyboard("back from the list");
            t.main(()->t.a.books.chapters());
            press("Раздел со списком");
            t.check(waitFor(()->"u:3".equals(t.a.books.current.optString("key")),5000),"Section picked");
            t.check(waitFor(()->{int[] v={0,0};t.runOnMainSync(()->{v[0]=block("u:3").getTop();v[1]=t.a.books.reader.scroll.getScrollY();});return Math.abs(v[0]-v[1])<t.a.dp(40)||v[1]==0;},5000),"The reader brings the section to the top");

            // «Править»: the picked paragraph in the field with the keyboard, as in translation.
            pick("u:1");
            t.tap(t.a.books.edit);t.waitKeyboard();h.settle();
            t.main(()->{
                t.check(!t.a.books.reading&&t.a.russian.getText().toString().equals("Первый абзац о доводе.\nВторая строка абзаца."),"The paragraph is in the field: "+t.a.russian.getText());
                t.check(t.a.books.reader.scroll.getVisibility()==View.GONE&&t.a.workspace.getHeight()==t.a.body.getHeight(),"The field takes the whole page again");
                t.check(t.a.books.previous.getVisibility()==View.VISIBLE&&t.a.books.read.getVisibility()==View.VISIBLE&&t.a.books.remarks.getVisibility()==View.GONE&&t.a.books.edit.getVisibility()==View.GONE,"Field buttons: arrows, remark, «К чтению»");
            });
            f.smooth("next paragraph in the field",()->t.tap(t.a.books.next));
            t.check(f.text().equals(AR),"Arabic paragraph exact in the field");
            t.main(()->t.a.russian.setSelection(t.a.russian.length()));
            f.smooth("typing in an Arabic paragraph",()->f.type(" — وَالْحَمْدُ لِلَّهِ"));
            t.check(f.text().equals(AR2)&&doc().contains("\n\n"+AR2+"\n\n{>>Проверь огласовки"),"Arabic edit exact, its remark still follows it: "+doc());
            t.check(label(t.a.books.review).equals("✎ У абзаца: 1"),"A paragraph with remarks shows them first in the field");
            t.tap(t.a.books.review);h.settle();
            t.check(t.a.panel.equals("list"),"Remarks of the paragraph listed");
            press("＋ Ещё замечание к этому абзацу");t.waitKeyboard();
            f.smooth("one more remark written in the same field",()->{f.type("Ещё одно");h.settle();t.tap(t.a.books.review);});
            t.check(f.text().equals(AR2)&&doc().contains("{>>Ещё одно<<}"),"Remark from the field reaches the text: "+doc());
            // A remark still being typed is in the list as soon as the list opens; emptied — it is gone.
            t.main(()->t.a.books.run("articleRemark",BookController.obj("mode","new"),false));h.settle();
            f.type("Набрано и сразу в список");
            t.main(()->t.a.books.remarksPanel(null));h.settle();
            t.check(t.a.panel.equals("list")&&remarks().optInt("total")==4,"Typed remark reaches the list: "+remarks());
            t.main(()->t.a.showPanel("editor"));t.waitKeyboard();
            t.main(()->t.a.russian.setText(""));h.settle();
            t.tap(t.a.books.review);h.settle();
            t.check(remarks().optInt("total")==3&&!doc().contains("Набрано и сразу"),"Emptied remark left no trace: "+doc());

            // «К чтению»: the keyboard goes, the page shows what was done in the field.
            t.tap(t.a.books.read);h.settle();
            noKeyboard("back to reading");
            t.check(t.a.books.reading&&waitFor(()->AR2.equals(shown("u:2"))&&reads("Ещё одно"),6000),"Reading shows the edit and the new remark: "+shown("u:2"));
            t.screenshot("article-08-reading-again");

            // A footnote is edited in the field; from there back to reading.
            t.main(()->words(t.a.books.reader.column,"1  Текст сноски.").performClick());h.settle();t.waitKeyboard();
            t.check(!t.a.books.reading&&f.text().equals("Текст сноски."),"Footnote opens in the field: "+f.text());
            t.main(()->t.a.russian.setSelection(t.a.russian.length()));
            f.smooth("footnote in the field",()->{f.type(" Уточнено.");h.settle();});
            t.tap(t.a.books.read);h.settle();noKeyboard("from a footnote to reading");
            t.check(doc().contains("[^1]: Текст сноски. Уточнено.\n")&&waitFor(()->reads("1  Текст сноски. Уточнено."),6000),"Footnote edited in place: "+doc());

            // Saved; the file is what the phone shows; front matter and Arabic are intact.
            t.main(()->t.a.books.saveNow());
            t.check(waitFor(()->file().equals(doc()),8000),"Saved on request");
            String saved=file();
            t.check(saved.startsWith("---\ntags: [статья]\ntitle: Проба\n---\n# Проба вычитки\n\nПервый абзац о доводе."),"Front matter and order kept");
            t.check(new String(saved.getBytes(StandardCharsets.UTF_8),StandardCharsets.UTF_8).contains(AR2),"Arabic exact after the whole session");
            try(FileOutputStream out=new FileOutputStream(new File(t.getTargetContext().getExternalFilesDir(null),"article-github.md"))){out.write(saved.getBytes(StandardCharsets.UTF_8));}
            t.screenshot("article-09-end");

            // One tap to the articles: the header button. The list known from the last time is there
            // at once (GitHub answers slowly here on purpose); the open article is marked, folders
            // are groups, the book and a phone file are in the same list.
            t.main(()->t.check(t.a.articlesButton.getVisibility()==View.VISIBLE,"Articles button in the header"));
            h.js("testArticles.delay=4000");
            long asked=SystemClock.uptimeMillis();
            t.tap(t.a.articlesButton);
            t.check(waitFor(()->listed("● Статья")&&listed("Вторая"),2000)&&SystemClock.uptimeMillis()-asked<3000,"Articles in one tap, at once, without waiting for GitHub");
            t.main(()->{
                t.check(find(t.a.books.list,"← К переводу книги")!=null&&find(t.a.books.list,"Статья из файла на телефоне")!=null,"The book and a phone file are in the same list");
                t.check(words(t.a.books.list,"Черновики")!=null,"A folder is a group of its own");
            });
            t.screenshot("article-10-one-tap");
            h.js("testArticles.delay=0");
            // The last article of an earlier time comes first; another article is two taps away.
            h.js("localStorage.setItem('android.article.recent',JSON.stringify({kind:'github',entry:{path:'Черновики/Вторая.md'},name:'Черновики/Вторая',path:'Черновики/Вторая.md'}))");
            t.main(()->t.a.showPanel("editor"));SystemClock.sleep(4500);
            t.tap(t.a.articlesButton);
            t.check(waitFor(()->listed("Продолжить: Вторая"),3000),"The last article comes first");
            press("Продолжить: Вторая");
            t.check(waitFor(()->"Черновики/Вторая.md".equals(t.a.books.state.optString("label")),8000)&&t.a.books.reading,"The last article opened for reading: "+t.a.books.state.optString("label"));
            t.check(file().equals(saved),"Leaving an article for another saves it first");
            t.tap(t.a.articlesButton);
            t.check(waitFor(()->listed("● Вторая")&&!listed("Продолжить: Вторая"),3000),"The open article is marked, not offered to continue");
            press("Статья");
            t.check(waitFor(()->"Статья.md".equals(t.a.books.state.optString("label")),8000),"Back to the first article in two taps");

            h.js("testArticles.restore()");
            fileArticle();
            result.putString("stream","\nPASS article smoke: "+t.assertions+" checks; whole-article reading without a keyboard, remarks in a strip, field editing with the keyboard sampled every frame\n");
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
        h.apply(opened[0]);h.settle();
        t.check(t.a.books.reading&&waitFor(()->"Статья из файла".equals(shown("u:0")),8000),"File article opens for reading: "+shown("u:0"));
        noKeyboard("file article opened");
        pick("u:1");
        String paragraph=shown("u:1");
        t.check(paragraph.equals("Абзац из файла телефона, с арабским: "+AR+"."),"File paragraph exact: "+paragraph);
        t.tap(t.a.books.review);h.settle();t.waitKeyboard();
        f.type("Замечание с телефона");h.settle();
        t.tap(t.a.books.review);h.settle();noKeyboard("file remark done");
        t.tap(t.a.books.edit);t.waitKeyboard();h.settle();
        t.check(f.text().equals(paragraph),"File paragraph in the field: "+f.text());
        t.main(()->t.a.russian.setSelection(t.a.russian.length()));
        f.type(" Правка.");h.settle();
        // The app is closed before anything was saved: article, place and typing come back.
        t.main(()->{t.a.russian.append(" Набрано перед закрытием.");t.a.finish();});
        t.launch();
        for(int i=0;i<100&&(!t.a.books.ready||!t.a.books.active);i++)SystemClock.sleep(100);
        h.settle();
        String edited=paragraph+" Правка. Набрано перед закрытием.";
        t.check(t.a.books.article&&f.text().equals(edited),"Article and last keystrokes recover after an immediate close: "+f.text()
            +" | notice: "+t.a.books.lastNotice+" | ready="+t.a.books.ready+" active="+t.a.books.active+" | "+h.js("JSON.stringify([localStorage.getItem('android.article.last'),(localStorage.getItem('android.article.doc')||'').length,(localStorage.getItem('android.article.draft')||'').length])"));
        t.check(!t.a.books.faulted&&doc().contains("{>>Замечание с телефона<<}"),"Remark kept across the restart");
        t.check(t.a.books.reading&&waitFor(()->edited.equals(shown("u:1"))&&reads("Замечание с телефона"),8000),"The reopened article is read with the recovered text: "+shown("u:1"));
        noKeyboard("reopened article");
        t.main(()->t.a.books.saveNow());
        t.check(waitFor(()->!t.a.books.state.optBoolean("dirty"),8000),"File article saved through Android storage");
        t.check(doc().contains(edited+"\n\n{>>Замечание с телефона<<}\n"),"Edit and remark in the file text: "+doc());
        t.screenshot("article-09-file");
    }
}
