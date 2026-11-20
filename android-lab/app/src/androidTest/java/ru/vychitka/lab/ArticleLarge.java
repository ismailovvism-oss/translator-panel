package ru.vychitka.lab;

import android.app.Activity;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.Choreographer;
import android.view.View;
import java.nio.charset.StandardCharsets;

/**
 * A long article, as large as the real ones (over 1 MB, about 2 800 paragraphs): it is read from
 * GitHub the way a file over 1 MB is (as a blob), opens for reading, scrolls, takes a remark and
 * is saved. Prints how long each step took and the longest frame the screen waited.
 * Offline fake GitHub; disposable emulator only. `-e file /data/local/tmp/статья.md` takes a
 * real article instead of the made-up one (pushed there with adb; it stays on the emulator).
 */
final class ArticleLarge {
    final EditorSmoke t;
    final ArticleSmoke s;
    final StringBuilder times = new StringBuilder();
    ArticleLarge(EditorSmoke test){t=test;s=new ArticleSmoke(test);}

    /** The longest pause between two frames while it runs: what the eye sees as a stall. */
    final class Frames implements Choreographer.FrameCallback {
        long last, worst; int stalls; boolean on;
        void start(){t.runOnMainSync(()->{last=0;worst=0;stalls=0;on=true;Choreographer.getInstance().postFrameCallback(this);});}
        long stop(){t.runOnMainSync(()->on=false);return worst/1000000;}
        @Override public void doFrame(long now){
            if(!on)return;
            if(last!=0){worst=Math.max(worst,now-last);if(now-last>100000000L)stalls++;}
            last=now;Choreographer.getInstance().postFrameCallback(this);
        }
    }
    final Frames frames=new Frames();
    void time(String step,long ms,long frame){
        String line=String.format(java.util.Locale.ROOT,"  %-34s %6d ms, longest frame %5d ms, frames over 100 ms: %d, last drawing %d ms%n",step,ms,frame,frame>0?frames.stalls:0,t.a.books.reader.buildMs);
        times.append(line);android.util.Log.i("ArticleLarge",line);
    }
    int blocks(){int[] n={0};t.runOnMainSync(()->n[0]=t.a.books.reader.blocks.size());return n[0];}

    void run(){
        Bundle result=new Bundle();
        try{
            t.getTargetContext().getSharedPreferences("editor-v1",0).edit().clear().commit();
            t.launch();t.waitKeyboard();
            for(int i=0;i<100&&!t.a.books.ready;i++)SystemClock.sleep(100);
            t.check(t.a.books.ready,"Shared core ready");
            t.main(()->t.a.books.autoSaveDelay=600000);
            try(java.io.InputStream in=t.getContext().getAssets().open("article-fixture.js")){s.h.js(new String(in.readAllBytes(),StandardCharsets.UTF_8));}
            s.h.asyncJs("for(const k of Object.keys(localStorage))if(/^android\\.article/.test(k))localStorage.removeItem(k)");
            boolean own=t.file!=null;
            if(own){
                String text=new String(java.nio.file.Files.readAllBytes(new java.io.File(t.file).toPath()),StandardCharsets.UTF_8);
                s.h.js("testArticles.files['Большие/Большая.md']={text:"+org.json.JSONObject.quote(text)+",sha:'big-1'}");
            }else s.h.js("testArticles.files['Большие/Большая.md']={text:testArticles.big(240),sha:'big-1'}");
            int bytes=Integer.parseInt(s.h.js("new TextEncoder().encode(testArticles.files['Большие/Большая.md'].text).length"));
            t.check(own||bytes>1048576,"The article is over 1 MB: "+bytes);
            s.h.call("articleConnect",BookController.obj("repo","fixture/articles","token","android-offline-fixture"));

            // Open: read as a blob, parsed, drawn.
            long start=SystemClock.uptimeMillis();frames.start();
            t.main(()->t.a.books.run("articleOpen",BookController.obj("path","Большие/Большая.md"),false));
            t.check(s.waitFor(()->{boolean[] v={false};t.runOnMainSync(()->v[0]=t.a.books.reader.column.getVisibility()==View.VISIBLE&&t.a.books.reader.blocks.size()>0);return v[0];},60000),"The beginning of the long article is on screen");
            time("open → first screen",SystemClock.uptimeMillis()-start,0);
            t.check(s.waitFor(()->{boolean[] v={false};t.runOnMainSync(()->v[0]=!t.a.books.reader.filling&&t.a.books.reader.blocks.size()>(own?0:2500)&&t.a.books.reader.blocks.size()==t.a.books.state.optInt("total"));return v[0];},60000),"The whole long article is drawn: "+blocks());
            time("open → all drawn ("+blocks()+" paragraphs)",SystemClock.uptimeMillis()-start,frames.stop());
            t.check(bytes<=1048576||Integer.parseInt(s.h.js("testArticles.blobs"))>0,"A file over 1 MB is read as a blob");
            t.check(!s.shown("u:0").startsWith("---")&&!s.shown("u:0").contains("источник:"),"Front matter is not shown: "+s.shown("u:0"));
            if(!own){
            String comment=s.shown("u:2");boolean[] gone={false};t.runOnMainSync(()->gone[0]=s.block("u:2").getVisibility()==View.GONE);
            t.check(gone[0]&&comment.trim().isEmpty(),"A service comment is not on the page: "+comment);
            }
            int hidden=0;
            for(String key:new java.util.ArrayList<>(t.a.books.reader.blocks.keySet())){
                boolean[] g={false};t.runOnMainSync(()->g[0]=s.block(key).getVisibility()==View.GONE);
                if(g[0])hidden++;
            }
            times.append("  service comments hidden: "+hidden+"\n");
            s.noKeyboard("long article opened");
            // What the core spends per answer on a text this long (it runs beside the screen, not on it).
            start=SystemClock.uptimeMillis();s.h.call("status",new org.json.JSONObject());
            time("core: snapshot of the article",SystemClock.uptimeMillis()-start,0);
            start=SystemClock.uptimeMillis();s.h.call("articleRead",new org.json.JSONObject());
            time("core: whole text for reading",SystemClock.uptimeMillis()-start,0);

            // Scroll through all of it.
            int[] height={0};t.runOnMainSync(()->height[0]=t.a.books.reader.column.getHeight());
            start=SystemClock.uptimeMillis();frames.start();
            for(int y=0;y<height[0];y+=height[0]/30){final int to=y;t.main(()->t.a.books.reader.scroll.smoothScrollTo(0,to));SystemClock.sleep(120);}
            time("scroll top to bottom (30 steps)",SystemClock.uptimeMillis()-start,frames.stop());
            for(int i=0;i<6;i++)t.swipe(t.a.books.reader.scroll);

            // A remark in the middle: the page is drawn again with its card.
            // A shown paragraph in the middle (a service comment has no place on the page to tap).
            String[] found={"u:1400"};
            if(own)t.runOnMainSync(()->{
                for(int i=t.a.books.state.optInt("total")/2;i<t.a.books.state.optInt("total");i++){
                    android.widget.TextView b=s.block("u:"+i);
                    if(b!=null&&b.getVisibility()==View.VISIBLE&&b.getText().length()>40){found[0]="u:"+i;break;}
                }
            });
            String middle=found[0];
            s.pick(middle);
            t.tap(t.a.books.review);s.h.settle();t.waitKeyboard();
            s.f.type("Длинная статья: проверь");s.h.settle();
            start=SystemClock.uptimeMillis();frames.start();
            t.tap(t.a.books.review);
            t.check(s.waitFor(()->s.reads("Длинная статья: проверь"),30000),"The remark card stands in the long article");
            time("remark done → card on the page",SystemClock.uptimeMillis()-start,frames.stop());
            s.noKeyboard("remark done");
            t.check(s.doc().contains("{>>Длинная статья: проверь<<}"),"Remark in the text");

            // Typing in the field of one paragraph of the long article.
            t.main(()->t.a.books.enterEdit());t.waitKeyboard();
            start=SystemClock.uptimeMillis();frames.start();
            for(int i=0;i<20;i++){s.f.type(i%5==4?" ":"ж");SystemClock.sleep(60);}
            s.h.settle();
            time("typing 20 letters in the field",SystemClock.uptimeMillis()-start,frames.stop());
            start=SystemClock.uptimeMillis();frames.start();
            t.main(()->t.a.books.enterReading());
            t.check(s.waitFor(()->{boolean[] v={false};t.runOnMainSync(()->v[0]=t.a.books.reader.scroll.getVisibility()==View.VISIBLE&&t.a.books.reader.rev==t.a.books.state.optInt("rev",-2));return v[0];},30000),"Back to reading");
            time("back to reading",SystemClock.uptimeMillis()-start,frames.stop());

            // Saved to the fake GitHub; still over 1 MB, still the same text.
            start=SystemClock.uptimeMillis();
            t.main(()->t.a.books.saveNow());
            t.check(s.waitFor(()->s.f.core("testArticles.files['Большие/Большая.md'].text").equals(s.doc()),30000),"The long article is saved");
            time("save",SystemClock.uptimeMillis()-start,0);
            t.screenshot("article-large");
            result.putString("stream","\nPASS long article: "+t.assertions+" checks, "+bytes+" bytes\n"+times);
            t.finish(Activity.RESULT_OK,result);
        }catch(Throwable e){
            result.putString("stream","\nFAIL long article after "+t.assertions+" checks: "+e+"\n"+times+android.util.Log.getStackTraceString(e));
            t.finish(Activity.RESULT_CANCELED,result);
        }
    }
}
