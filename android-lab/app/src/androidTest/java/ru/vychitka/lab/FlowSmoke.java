package ru.vychitka.lab;

import android.app.Activity;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.Choreographer;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsAnimation;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * Keyboard and paragraph continuity while moving, reviewing and saving through the
 * GitHub adapter. Every frame is sampled during the whole action, not only after it.
 * Offline fake server; disposable emulator only.
 */
final class FlowSmoke {
    final EditorSmoke t;
    final BookSmoke h;
    FlowSmoke(EditorSmoke test){t=test;h=new BookSmoke(test);}

    /** Samples each frame: keyboard height, focus, enabled state, editor geometry and text. */
    final class Watch implements Choreographer.FrameCallback {
        final List<String> problems=java.util.Collections.synchronizedList(new ArrayList<>());
        final Set<String> texts=java.util.Collections.synchronizedSet(new LinkedHashSet<>());
        int frames;int[] geometry;boolean running;
        void start(){t.runOnMainSync(()->{
            geometry=geometry();running=true;frames=0;texts.add(t.a.russian.getText().toString());
            Choreographer.getInstance().postFrameCallback(this);
            t.a.root.setWindowInsetsAnimationCallback(new WindowInsetsAnimation.Callback(WindowInsetsAnimation.Callback.DISPATCH_MODE_CONTINUE_ON_SUBTREE){
                @Override public void onPrepare(WindowInsetsAnimation animation){
                    if((animation.getTypeMask()&WindowInsets.Type.ime())!=0)add("keyboard animation started");
                }
                @Override public WindowInsets onProgress(WindowInsets insets,List<WindowInsetsAnimation> running){return insets;}
            });
        });}
        @Override public void doFrame(long time){
            if(!running)return;
            frames++;sample();
            Choreographer.getInstance().postFrameCallback(this);
        }
        void sample(){
            WindowInsets insets=t.a.root.getRootWindowInsets();
            if(insets==null||!insets.isVisible(WindowInsets.Type.ime())||insets.getInsets(WindowInsets.Type.ime()).bottom<t.a.dp(100))add("keyboard hidden");
            if(!t.a.russian.hasFocus())add("editor lost focus");
            if(!t.a.russian.isEnabled())add("editor disabled");
            // Dimming is intended only while the original is shown (held or pinned).
            if(t.a.russian.getVisibility()!=View.VISIBLE||t.a.russian.getAlpha()<1f&&!t.a.held&&!t.a.locked)add("editor not fully visible");
            int[] now=geometry();if(!Arrays.equals(now,geometry))add("editor moved "+Arrays.toString(geometry)+" -> "+Arrays.toString(now));
            texts.add(t.a.russian.getText().toString());
        }
        void add(String problem){if(problems.size()<12)problems.add("frame "+frames+": "+problem);}
        int[] geometry(){int[] g=new int[4];t.a.russian.getLocationOnScreen(g);g[2]=t.a.russian.getWidth();g[3]=t.a.russian.getHeight();return g;}
        List<String> stop(){
            SystemClock.sleep(450);
            t.runOnMainSync(()->{running=false;t.a.root.setWindowInsetsAnimationCallback(null);});
            return new ArrayList<>(problems);
        }
    }
    interface Step{void run()throws Exception;}
    /** Runs a user action and checks every frame until it has finished and settled. */
    Watch smooth(String what,Step step)throws Exception{
        Watch watch=new Watch();watch.start();
        step.run();h.settle();
        List<String> problems=watch.stop();
        t.check(problems.isEmpty(),what+": keyboard and paragraph stay in place: "+problems);
        t.check(watch.frames>10,what+": frames were sampled ("+watch.frames+")");
        return watch;
    }
    String text(){String[] v={null};t.runOnMainSync(()->v[0]=t.a.russian.getText().toString());return v[0];}
    JSONObject current(){return t.a.books.current;}
    void type(String text){t.main(()->{InputConnection ic=t.a.russian.onCreateInputConnection(new EditorInfo());ic.commitText(text,1);});}
    String paragraph(String key)throws Exception{
        return new JSONObject("{\"v\":"+h.js("(()=>{const u=AndroidCore.units().find(x=>x.key==="+JSONObject.quote(key)+");return alignmentSlot('translation').editor.value.slice(u.from,u.to)})()")+"}").getString("v");
    }
    String core(String expression)throws Exception{return new JSONObject("{\"v\":"+h.js(expression)+"}").optString("v");}

    void run(){
        Bundle result=new Bundle();
        try{
            t.getTargetContext().getSharedPreferences("editor-v1",0).edit().clear().commit();
            t.launch();t.waitKeyboard();
            for(int i=0;i<100&&!t.a.books.ready;i++)SystemClock.sleep(100);
            t.check(t.a.books.ready,"Shared core ready");
            // Manual saving is checked here; saving by itself has its own suite (SyncSmoke).
            t.main(()->t.a.books.autoSaveDelay=600000);
            try(java.io.InputStream in=t.getContext().getAssets().open("github-flow.js")){h.js(new String(in.readAllBytes(),StandardCharsets.UTF_8));}
            h.asyncJs("for(const k of Object.keys(localStorage))if(/^(vychitka\\.notebook\\.v1|android\\.focus):github:fixture/.test(k))localStorage.removeItem(k);await connectGitHub('fixture','book','main','android-offline-fixture')");
            h.apply(h.call("native",new JSONObject()));t.waitKeyboard();h.settle();
            t.check(text().equals("Первый абзац."),"GitHub book opens on the first paragraph: "+text());
            // Compact layout: no bottom row in a book; the original is held by the arrows.
            t.main(()->{
                t.check(t.a.footer.getVisibility()==View.GONE,"No bottom row in a book");
                t.check(t.a.books.original.getVisibility()==View.VISIBLE&&t.a.books.original.getParent()==t.a.books.nav,"Original button by the arrows");
                t.check(t.a.caption.getParent()==t.a.heading,"Paragraph line inside the header");
                t.check(t.a.sourceButton.getText().length()==0&&t.a.sourceButton.getWidth()<=t.a.dp(48),"Sections as a compact icon");
            });
            smooth("hold original by the arrows",()->{
                t.pointer(t.a.books.original,android.view.MotionEvent.ACTION_DOWN);
                t.main(()->t.check(t.a.arabicScroll.getVisibility()==View.VISIBLE&&t.a.russian.hasFocus(),"Original shown while held, input stays"));
                SystemClock.sleep(MainActivity.TAP_MS+150);
                t.pointer(t.a.books.original,android.view.MotionEvent.ACTION_UP);
            });
            t.main(()->t.check(!t.a.locked&&t.a.arabicScroll.getVisibility()==View.INVISIBLE,"Release after a hold hides it"));
            smooth("tap pins original",()->t.tap(t.a.books.original));
            t.main(()->t.check(t.a.locked&&t.a.arabicScroll.getVisibility()==View.VISIBLE&&t.a.caption.getText().toString().contains("оригинал закреплён"),"Tap pins the original: "+t.a.caption.getText()));
            t.screenshot("layout-pinned");
            smooth("tap unpins original",()->t.tap(t.a.books.original));
            t.main(()->t.check(!t.a.locked&&t.a.arabicScroll.getVisibility()==View.INVISIBLE,"Second tap unpins"));
            // Header as the hold zone (setting «Заголовок»): hold peeks, double tap pins.
            t.main(()->{t.a.zone=3;t.a.applyZone();});
            t.main(()->t.check(t.a.books.original.getVisibility()==View.GONE&&t.a.footer.getVisibility()==View.GONE,"Header mode: no hold button, no bottom row"));
            smooth("hold header",()->{
                t.pointer(t.a.heading,android.view.MotionEvent.ACTION_DOWN);
                t.main(()->t.check(t.a.arabicScroll.getVisibility()==View.VISIBLE,"Header hold shows the original"));
                SystemClock.sleep(MainActivity.TAP_MS+150);
                t.pointer(t.a.heading,android.view.MotionEvent.ACTION_UP);
            });
            t.main(()->t.check(!t.a.locked&&t.a.arabicScroll.getVisibility()==View.INVISIBLE,"Header release hides it"));
            smooth("single tap on header",()->t.tap(t.a.heading));
            t.main(()->t.check(!t.a.locked,"A single tap on the header does not pin"));
            SystemClock.sleep(800);
            smooth("double tap on header",()->{t.tap(t.a.heading);t.tap(t.a.heading);});
            t.main(()->t.check(t.a.locked&&t.a.arabicScroll.getVisibility()==View.VISIBLE,"Double tap pins"));
            smooth("double tap again",()->{t.tap(t.a.heading);t.tap(t.a.heading);});
            t.main(()->{t.check(!t.a.locked,"Double tap unpins");t.a.zone=0;t.a.applyZone();});
            // Each move changes only the text inside the same editor.
            Watch w=smooth("next",()->t.tap(t.a.books.next));
            t.check(text().equals("Первая часть связки."),"Next paragraph shown");
            t.check(w.texts.equals(new LinkedHashSet<>(Arrays.asList("Первый абзац.","Первая часть связки."))),"No intermediate empty text: "+w.texts);
            smooth("previous",()->t.tap(t.a.books.previous));
            t.check(text().equals("Первый абзац."),"Previous paragraph shown");
            // Review keeps text, caret and scroll; the line goes into the book text.
            t.main(()->t.a.russian.setSelection(6));
            w=smooth("review",()->t.tap(t.a.books.review));
            t.check(current().getBoolean("reviewed"),"Review reaches the native editor");
            t.check(w.texts.size()==1,"Review never replaces the text: "+w.texts);
            t.main(()->t.check(t.a.russian.getSelectionStart()==6,"Caret kept after review"));
            t.check(core("alignmentSlot('translation').editor.value").contains("<!-- vychitka-reviewed s001 "),"Review line stored in the translation");
            // The service line shifts positions, but the next edit lands in this paragraph.
            t.main(()->t.a.russian.setSelection(t.a.russian.length()));
            type(" Правка");h.settle();
            t.check(paragraph("ru:0").equals("Первый абзац. Правка"),"Edit after review lands in the reviewed paragraph: "+paragraph("ru:0"));
            t.check(paragraph("ru:1").equals("Первая часть связки."),"Neighbour untouched");
            t.check(!current().getBoolean("reviewed"),"Text change requires a new review");
            smooth("review again",()->t.tap(t.a.books.review));
            t.check(current().getBoolean("reviewed"),"Reviewed again");
            smooth("unreview",()->t.tap(t.a.books.review));
            t.check(!current().getBoolean("reviewed"),"Unreviewed");
            t.check(!core("alignmentSlot('translation').editor.value").contains("vychitka-reviewed s001"),"Review line removed");
            type(" ещё");h.settle();
            t.check(paragraph("ru:0").equals("Первый абзац. Правка ещё"),"Edit after unreview lands in the same paragraph");
            // Quick taps: every tap is executed in order, the keyboard stays.
            w=smooth("quick taps",()->{t.tap(t.a.books.next);t.tap(t.a.books.next);t.tap(t.a.books.next);});
            t.check(current().getString("key").equals("ru:3"),"Three quick taps move three paragraphs: "+current().optString("key"));
            smooth("queued clicks",()->t.main(()->{t.a.books.next.performClick();t.a.books.next.performClick();t.a.books.previous.performClick();}));
            t.check(current().getString("key").equals("ru:4"),"Queued clicks keep their order: "+current().optString("key"));
            // Pending filter jumps through reviewed paragraphs without closing the keyboard.
            smooth("pending on",()->t.main(()->t.a.books.run("pending",BookController.obj("enabled",true),false)));
            smooth("pending off",()->t.main(()->t.a.books.run("pending",BookController.obj("enabled",false),false)));
            // Typing while the core is slow stays in the paragraph it was typed into.
            h.js("(()=>{if(window.__slow)return;window.__slow={};const real=AndroidCore.call.bind(AndroidCore);AndroidCore.call=async(id,name,args)=>{const d=__slow[name];if(d)await new Promise(r=>setTimeout(r,d));return real(id,name,args);};})()");
            h.js("__slow.move=900");
            String key=current().getString("key"),before=text();
            t.main(()->t.a.russian.setSelection(t.a.russian.length()));
            w=smooth("late typing",()->{t.tap(t.a.books.next);SystemClock.sleep(250);type(" поздно");});
            t.check(paragraph(key).equals(before+" поздно"),"Late characters stay in their paragraph: "+paragraph(key));
            t.check(!text().contains("поздно"),"New paragraph does not receive them: "+text());
            // A word with keyboard suggestions (composing text) is finished in its paragraph.
            key=current().getString("key");before=text();
            t.main(()->{t.a.russian.setSelection(t.a.russian.length());t.a.russian.onCreateInputConnection(new EditorInfo()).setComposingText(" слов",1);});
            InputConnection[] ic={null};
            w=smooth("composing",()->{t.tap(t.a.books.next);SystemClock.sleep(250);t.main(()->{ic[0]=t.a.russian.onCreateInputConnection(new EditorInfo());ic[0].setComposingText(" слово",1);});});
            t.check(paragraph(key).equals(before+" слово"),"Composed word stays in its paragraph: "+paragraph(key));
            String shown=text();t.main(()->ic[0].finishComposingText());
            t.check(text().equals(shown)&&!shown.contains("слово"),"Finishing composition does not touch the new paragraph");
            h.js("__slow.move=0");
            // Two-paragraph link: a second tap confirms; no dialog takes the keyboard.
            h.apply(h.call("select",BookController.obj("key","ru:1")));h.settle();
            smooth("link first tap",()->t.tap(t.a.books.review));
            t.check(!current().getBoolean("reviewed"),"First tap only asks to confirm the whole link");
            t.main(()->t.check(t.a.books.review.getText().toString().equals("Всю связку?"),"Confirmation shown on the button"));
            smooth("link second tap",()->t.tap(t.a.books.review));
            t.check(current().getBoolean("reviewed"),"Whole link reviewed");
            t.check(core("(alignmentSlot('translation').editor.value.match(/vychitka-reviewed s002 /g)||[]).length").equals("1"),"One line for the link");
            // Footnotes open from their paragraph in the same field and return; the keyboard stays.
            h.apply(h.call("select",BookController.obj("key","ru:6")));h.settle();
            t.check(text().equals("Шестой абзац.[^1]"),"Paragraph with a footnote: "+text());
            t.main(()->t.check(t.a.noteButton.getVisibility()==View.VISIBLE&&t.a.noteButton.getText().toString().equals("Сноска"),"Footnote button for a paragraph with a footnote"));
            smooth("open footnote",()->t.tap(t.a.noteButton));
            t.check(current().getString("key").equals("fn:1")&&text().equals("Сноска к шестому абзацу."),"Footnote text in the same field: "+text());
            t.main(()->t.check(t.a.title.getText().toString().equals("Сноска 1")&&t.a.books.review.getText().toString().equals("← К абзацу"),"Footnote title and return button"));
            t.main(()->t.a.russian.setSelection(t.a.russian.length()));
            type(" Уточнено.");h.settle();
            t.check(core("alignmentSlot('translation').editor.value").contains("[^1]: Сноска к шестому абзацу. Уточнено."),"Footnote edit reaches the book");
            type("\n");h.settle();
            t.check(!text().contains("\n"),"No line break inside a Markdown footnote: "+text());
            smooth("back to paragraph",()->t.tap(t.a.books.review));
            t.check(current().getString("key").equals("ru:6")&&text().equals("Шестой абзац.[^1]"),"Back to the paragraph: "+text());
            // Service lines on request: fixed height, so moving between paragraphs never shifts the field.
            t.main(()->{t.a.showService=true;t.a.books.decorate();});
            t.main(()->t.check(t.a.service.getVisibility()==View.VISIBLE&&t.a.service.getText().toString().contains("<!-- s006 -->"),"Service lines shown: "+t.a.service.getText()));
            smooth("move with service lines",()->t.tap(t.a.books.previous));
            t.main(()->t.check(t.a.service.getText().toString().contains("<!-- s005 -->"),"Service lines follow the paragraph: "+t.a.service.getText()));
            t.main(()->{t.a.showService=false;t.a.books.decorate();});
            // Themes recolour the same views: no new editor, keyboard and field stay.
            for(int theme:new int[]{2,3,1,0}){
                smooth("theme "+MainActivity.THEME_NAMES[theme],()->t.main(()->{t.a.theme=theme;MainActivity.useTheme(theme);t.a.applyTheme();}));
                t.main(()->t.check(((android.graphics.drawable.ColorDrawable)t.a.root.getBackground()).getColor()==MainActivity.THEMES[theme][0]&&t.a.russian.getCurrentTextColor()==MainActivity.PALETTE[t.a.ruColor],"Theme colours applied: "+MainActivity.THEME_NAMES[theme]));
                if(android.os.Build.VERSION.SDK_INT>=29)t.main(()->t.check(t.a.russian.getTextCursorDrawable() instanceof android.graphics.drawable.GradientDrawable
                    &&((android.graphics.drawable.GradientDrawable)t.a.russian.getTextCursorDrawable()).getColor().getDefaultColor()==MainActivity.INK,"Cursor follows the theme"));
                if(theme==2)t.screenshot("theme-dusk");
                if(theme==3)t.screenshot("theme-night");
            }
            // Slow GitHub save: typing during the save stays unsaved in the editor.
            h.js("testGitHub.delay=1500");
            t.main(()->t.a.russian.setSelection(t.a.russian.length()));
            type(" До сохранения.");h.settle();
            w=smooth("slow save",()->{t.main(()->t.a.books.saveNow());SystemClock.sleep(400);type(" Во время.");});
            String file=core("testGitHub.files['translation/01.md'].text");
            t.check(file.contains(" До сохранения.\n")&&!file.contains("Во время."),"Save wrote the text present when pressed: "+file);
            t.check(text().endsWith("До сохранения. Во время."),"Typing during save stays in the editor: "+text());
            t.check(current().getBoolean("reviewed")==false,"The edited link needs review again");
            t.check(t.a.books.state.getBoolean("dirty"),"New typing is reported unsaved");
            h.js("testGitHub.delay=0");
            smooth("save",()->t.main(()->t.a.books.saveNow()));
            file=core("testGitHub.files['translation/01.md'].text");
            t.check(file.contains("До сохранения. Во время.")&&file.startsWith("---\ntitle: Поток\nstatus: draft\ncustom: сохранить\n---"),"Second save writes the rest and keeps front matter");
            t.check(core("testGitHub.files['source/01.md'].text===testGitHub.source").equals("true"),"Arabic source untouched");
            t.screenshot("flow-end");
            h.js("testGitHub.restore()");
            result.putString("stream","\nPASS flow smoke: "+t.assertions+" checks; keyboard and editor geometry sampled every frame\n");
            t.finish(Activity.RESULT_OK,result);
        }catch(Throwable e){
            result.putString("stream","\nFAIL flow smoke after "+t.assertions+" checks: "+e+"\n"+android.util.Log.getStackTraceString(e));
            t.finish(Activity.RESULT_CANCELED,result);
        }
    }
}
