package ru.vychitka.lab;

import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import org.json.JSONArray;
import org.json.JSONObject;

/** Coordinates one native editable paragraph with the core's complete, persistent book. */
final class BookController implements CoreHost.Listener {
    final MainActivity a;
    final CoreHost core;
    boolean active, toolsVisible, ready, busy, loading, navigating, faulted;
    JSONObject state = new JSONObject(), current;
    String base = "";
    final Handler handler = new Handler(Looper.getMainLooper());
    final Runnable flushTask = () -> flush(null);
    Runnable queued;
    ScrollView list;
    LinearLayout nav;
    Button previous, review, next, save;

    BookController(MainActivity activity) {
        a = activity;
        core = new CoreHost(a,this);
        a.body.addView(core.view,a.match()); core.show(false);
        nav = a.row(); nav.setPadding(a.dp(8),0,a.dp(8),0);
        previous = a.button("‹", "Предыдущий абзац", ()->run("move",obj("direction",-1),false));
        review = a.button("Проверено", "Отметить пару проверенной", this::markReviewed);
        next = a.button("›", "Следующий абзац", ()->run("move",obj("direction",1),false));
        save = a.button("Сохранить", "Сохранить все изменения в файлы", ()->run("save",obj(),false));
        nav.addView(previous,new LinearLayout.LayoutParams(a.dp(48),a.dp(48)));
        nav.addView(review,new LinearLayout.LayoutParams(0,a.dp(48),1));
        nav.addView(next,new LinearLayout.LayoutParams(a.dp(48),a.dp(48)));
        nav.addView(save,new LinearLayout.LayoutParams(0,a.dp(48),1));
        nav.setVisibility(View.GONE);
        a.root.addView(nav,a.root.indexOfChild(a.footer));
        core.load();
    }

    static JSONObject obj(Object... pairs) {
        JSONObject out = new JSONObject();
        try { for(int i=0;i<pairs.length;i+=2)out.put((String)pairs[i],pairs[i+1]); }
        catch(Exception e){throw new IllegalArgumentException(e);}
        return out;
    }
    @Override public void ready() {
        busy=true;
        core.call("boot",obj("reopen",a.prefs.getBoolean("bookAutoOpen",false)),(value,error)->{
            busy=false;ready=true;
            if(error!=null){notice(error,true);return;}
            apply(value);
            recoverPending();
        });
    }
    @Override public void notice(String text, boolean warning) {
        Toast.makeText(a,text,warning?Toast.LENGTH_LONG:Toast.LENGTH_SHORT).show();
    }

    void apply(JSONObject value) {
        if(value==null)return;
        boolean wasActive=active;
        state=value;active=value.optBoolean("active");current=value.optJSONObject("current");
        if(active)a.prefs.edit().putBoolean("bookAutoOpen",true).apply();
        if(active && current!=null){
            loading=true;
            String text=current.optString("text");
            if(!a.russian.getText().toString().equals(text)){
                a.russian.setText(text);a.russian.setSelection(0);a.russian.scrollTo(0,0);
            }
            base=text;
            String source=current.optString("source");
            if(!a.sourceEditor.getText().toString().equals(source)){
                a.sourceEditor.setText(source);a.arabicScroll.scrollTo(0,0);
            }
            a.russian.setEnabled(current.optBoolean("editable"));
            a.ruStart=a.russian.getSelectionStart();a.ruEnd=a.russian.getSelectionEnd();
            loading=false;
        }else if(!active && (wasActive||value.optJSONObject("draft")!=null)){
            JSONObject draft=value.optJSONObject("draft");
            loading=true;
            a.russian.setText(draft!=null?draft.optString("text"):a.prefs.getString("russian",MainActivity.SAMPLE_RU));
            a.sourceEditor.setText(draft!=null?draft.optString("source"):a.prefs.getString("arabic",MainActivity.SAMPLE_AR));
            a.russian.setEnabled(true);a.page.setBackgroundColor(MainActivity.PAPER);
            a.prefs.edit().putBoolean("bookAutoOpen",false).apply();
            loading=false;a.save(true);
        }
        a.renderPeek();
    }

    void edited() {
        if(loading||!active||current==null)return;
        persistPending(false);
        state = copyWith(state,"dirty",true);
        decorate();handler.removeCallbacks(flushTask);handler.postDelayed(flushTask,180);
    }
    private JSONObject editArgs() {
        return obj("workspace",state.optString("workspace"),"label",state.optString("label"),
            "key",current.optString("key"),"before",base,"text",a.russian.getText().toString(),
            "caret",Math.max(0,a.russian.getSelectionStart()));
    }
    private void persistPending(boolean flush) {
        if(!active||current==null||loading)return;
        if(a.russian.getText().toString().equals(base))return;
        android.content.SharedPreferences.Editor pref=a.prefs.edit().putString("nativePending",editArgs().toString());
        if(flush)pref.commit();else pref.apply();
    }

    private void flush(Runnable after) {
        handler.removeCallbacks(flushTask);
        if(busy){if(after!=null)queued=()->flush(after);else handler.postDelayed(flushTask,120);return;}
        if(!active||current==null||a.russian.getText().toString().equals(base)){
            if(after!=null)after.run();return;
        }
        if(faulted){finishNavigation();notice("Скопируйте черновик или вернитесь к версии книги через меню",true);return;}
        JSONObject args=editArgs();persistPending(true);busy=true;
        core.call("edit",args,(value,error)->{
            busy=false;
            if(error!=null){faulted=true;finishNavigation();notice(error,true);return;}
            base=args.optString("text");state=value;current=value.optJSONObject("current");
            if(a.russian.getText().toString().equals(base)&&value.optBoolean("backupSaved",true))a.prefs.edit().remove("nativePending").apply();
            else persistPending(false);
            decorate();
            Runnable nextJob=queued;queued=null;
            if(nextJob!=null)nextJob.run();else if(after!=null)flush(after);
            else if(!a.russian.getText().toString().equals(base))handler.post(flushTask);
        });
    }

    void run(String action, JSONObject args, boolean web) {
        if(!ready){notice("Вычитка ещё загружается",false);return;}
        if(navigating)return;
        navigating=true;a.russian.setEnabled(false);setNavEnabled(false);
        flush(()->{
            if(web&&!active){
                busy=true;
                core.call("seedDraft",obj("text",a.russian.getText().toString(),"source",a.sourceEditor.getText().toString()),(v,e)->{
                    busy=false;if(e!=null){notice(e,true);finishNavigation();return;}
                    execute(action,args,true);
                });
            }else execute(action,args,web);
        });
    }
    private void execute(String action,JSONObject args,boolean web){
            if(web)showTools();
            busy=true;
            core.call(action,args,(value,error)->{
                busy=false;
                if(error!=null){notice(error,true);finishNavigation();return;}
                if(!web){a.showPanel("editor");apply(value);}
                else {state=value;active=value.optBoolean("active");}
                finishNavigation();
            });
    }
    private void finishNavigation() {
        navigating=false;setNavEnabled(true);
        a.russian.setEnabled(!faulted&&(!active||current!=null&&current.optBoolean("editable")));
        if(!toolsVisible&&a.panel.equals("editor"))a.keepKeyboard(a.russian);
        decorate();
    }
    private void setNavEnabled(boolean enabled){for(int i=0;i<nav.getChildCount();i++)nav.getChildAt(i).setEnabled(enabled);}

    void decorate() {
        nav.setVisibility(active&&!toolsVisible&&a.panel.equals("editor")?View.VISIBLE:View.GONE);
        a.sourceButton.setText(active?"Разделы":"Оригинал");
        if(!active||!a.panel.equals("editor")||toolsVisible)return;
        if(current==null){a.caption.setText("В разделе пока нет абзацев · откройте полную вычитку");return;}
        String info=current.optInt("position")+" / "+state.optInt("total");
        if(current.optInt("parts",1)>1)info+=" · часть "+current.optInt("part")+"/"+current.optInt("parts");
        if(current.optBoolean("reviewed"))info+=" · ✓";
        else if(!current.optBoolean("paired"))info+=" · нужна сверка";
        if(current.optInt("questions")>0)info+=" · ? "+current.optInt("questions");
        if(state.optBoolean("onlyPending"))info+=" · непроверенные";
        if(state.optBoolean("dirty"))info+=" · не сохранено в файлы";
        a.caption.setText(info);
        String heading=current.optString("heading").replaceFirst("^#+\\s*","").trim();
        String title=heading.isEmpty()?state.optString("title",state.optString("label","Вычитка")):heading;
        a.title.setText(title);a.title.setTooltipText(title);
        a.page.setBackgroundColor(current.optBoolean("reviewed")?0xffedf6ed:MainActivity.PAPER);
        review.setText(current.optBoolean("reviewed")?"✓ Проверено":"Проверено");
        review.setEnabled(!navigating&&current.optBoolean("paired"));
        a.russian.setHint(current.optBoolean("editable")?"Русский перевод…":"Добавьте перевод в полной вычитке");
    }

    void markReviewed() {
        if(current==null)return;
        Runnable mark=()->run("review",obj("reviewed",!current.optBoolean("reviewed")),false);
        if(current.optInt("parts",1)>1&&!current.optBoolean("reviewed")){
            new AlertDialog.Builder(a).setMessage("В этой связке "+current.optInt("parts")+" русских абзаца. Отметить всю связку проверенной?")
                .setPositiveButton("Проверено",(d,w)->mark.run()).setNegativeButton("Отмена",null).show();
        }else mark.run();
    }

    void menu() {
        LinearLayout content=panel("Вычитка");
        if(active){
            entry(content,"Абзацы раздела",this::paragraphs);
            entry(content,state.optBoolean("onlyPending")?"Показать все абзацы":"Только непроверенные",()->run("pending",obj("enabled",!state.optBoolean("onlyPending")),false));
            entry(content,"Вопрос к этой паре",()->run("question",obj(),true));
            entry(content,"Все вопросы",()->run("questions",obj(),true));
            entry(content,"Инструменты вычитки…",this::toolsMenu);
            entry(content,"Открыть другую книгу…",this::openMenu);
        }else{
            openEntries(content);
            entry(content,"Инструменты вычитки…",this::toolsMenu);
        }
        entry(content,"Оформление и зона удержания",()->a.showPanel("settings"));
        if(a.prefs.contains("nativePending"))entry(content,"Черновик телефона · копировать",this::pendingCopy);
        else if(a.prefs.contains("nativeSavedCopy"))entry(content,"Отложенный черновик · копировать",this::pendingCopy);
        if(faulted)entry(content,"Продолжить с версией из книги…",this::resumeCore);
    }
    private void openMenu(){openEntries(panel("Открыть"));}
    private void openEntries(LinearLayout content){
        entry(content,"Открыть папку перевода",()->run("openFolder",obj(),false));
        entry(content,"Открыть книгу с book.json",()->run("openBook",obj(),false));
        entry(content,"Открыть отдельный Markdown",()->run("openFile",obj(),false));
        entry(content,"Подключить GitHub",()->run("github",obj(),true));
    }
    private void toolsMenu(){
        LinearLayout content=panel("Инструменты");
        if(active){
            entry(content,"Проверить пару с ИИ",()->run("ai",obj(),true));
            entry(content,"Сравнить два перевода ИИ",()->run("compare",obj(),true));
            entry(content,"Сопоставление абзацев",()->run("pairing",obj(),true));
            entry(content,"Пары строками",()->run("pairs",obj(),true));
            entry(content,"Предложить пары с ИИ",()->run("autoPairs",obj(),true));
            entry(content,"Глоссарий",()->run("glossary",obj(),true));
            entry(content,"Черновики и история",()->run("history",obj(),true));
            entry(content,"Найти и заменить",()->run("search",obj(),true));
            entry(content,"Проверить раздел",()->run("check",obj(),true));
        }
        entry(content,"Настройки ИИ и ключа",()->run("aiSettings",obj(),true));
        entry(content,"Полная вычитка · все инструменты",()->run("all",obj(),true));
    }
    void chapters() {
        if(!active){menu();return;}
        LinearLayout content=panel("Разделы");
        JSONArray chapters=state.optJSONArray("chapters");
        if(chapters==null)return;
        for(int i=0;i<chapters.length();i++){
            JSONObject chapter=chapters.optJSONObject(i);String label=chapter.optString("label");
            entry(content,label+" · "+chapter.optString("title"),()->run("chapter",obj("label",label),false));
        }
    }
    void paragraphs() {
        LinearLayout content=panel("Абзацы");JSONArray units=state.optJSONArray("units");
        if(units==null)return;
        for(int i=0;i<units.length();i++){
            JSONObject unit=units.optJSONObject(i);
            if(state.optBoolean("onlyPending")&&unit.optBoolean("reviewed"))continue;
            String label=(i+1)+". "+(unit.optBoolean("reviewed")?"✓ ":"")+unit.optString("heading")+" "+unit.optString("preview");
            entry(content,label,()->run("select",obj("key",unit.optString("key")),false));
        }
    }
    private LinearLayout panel(String title) {
        a.showPanel("list");a.title.setText(title);a.caption.setText("Выберите действие");
        list=new ScrollView(a);list.setBackgroundColor(MainActivity.PAPER);list.setFocusable(false);
        LinearLayout content=a.column();content.setPadding(a.dp(10),a.dp(4),a.dp(10),a.dp(12));
        list.addView(content);a.body.addView(list,a.match());return content;
    }
    private void entry(LinearLayout content,String label,Runnable action) {
        Button button=a.button(label,label,action);button.setGravity(android.view.Gravity.START|android.view.Gravity.CENTER_VERTICAL);
        button.setMaxLines(3);button.setEllipsize(android.text.TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams params=new LinearLayout.LayoutParams(-1,-2);params.bottomMargin=a.dp(6);
        content.addView(button,params);
    }
    void clearList(){if(list!=null){a.body.removeView(list);list=null;}}

    private void showTools() {
        toolsVisible=true;a.showPanel("tools");core.show(true);
        a.title.setText("Инструменты");a.caption.setText("Полная вычитка · «К переводу» вернёт в редактор");nav.setVisibility(View.GONE);
    }
    void closeTools() {
        if(busy)return;
        busy=true;
        core.call("native",obj(),(value,error)->{
            busy=false;if(error!=null){notice(error,true);return;}
            toolsVisible=false;core.show(false);a.showPanel("editor");apply(value);a.keepKeyboard(a.russian);
        });
    }
    private void pendingCopy() {
        try {
            JSONObject pending=new JSONObject(a.prefs.getString("nativePending",a.prefs.getString("nativeSavedCopy","{}")));
            ((ClipboardManager)a.getSystemService(android.content.Context.CLIPBOARD_SERVICE)).setPrimaryClip(
                ClipData.newPlainText("Черновик телефона",pending.optString("text")));
            notice("Черновик скопирован. Его сохранённая копия остаётся в приложении.",false);
        }catch(Exception e){notice("Не удалось прочитать черновик",true);}
    }
    private void resumeCore(){
        new AlertDialog.Builder(a).setMessage("Отложить правку телефона и вернуться к тексту книги? Правка останется в меню как отложенный черновик; её можно будет скопировать.")
            .setPositiveButton("К версии книги",(d,w)->{
                String pending=a.prefs.getString("nativePending",null);
                if(pending!=null)a.prefs.edit().putString("nativeSavedCopy",pending).remove("nativePending").commit();
                faulted=false;queued=null;
                core.call("native",obj(),(value,error)->{
                    if(error!=null){faulted=true;notice(error,true);return;}
                    a.showPanel("editor");apply(value);finishNavigation();
                });
            }).setNegativeButton("Отмена",null).show();
    }
    private void recoverPending() {
        if(!active||!a.prefs.contains("nativePending"))return;
        try {
            JSONObject pending=new JSONObject(a.prefs.getString("nativePending","{}"));
            if(!pending.optString("workspace").equals(state.optString("workspace"))){faulted=true;a.russian.setEnabled(false);notice("Есть черновик другой книги — скопируйте или отложите его через меню",true);return;}
            core.call("chapter",obj("label",pending.optString("label")),(chapter,error)->{
                if(error!=null){notice(error,true);return;}
                core.call("select",obj("key",pending.optString("key")),(value,selectError)->{
                    if(selectError!=null){notice(selectError,true);return;}
                    apply(value);
                    if(base.equals(pending.optString("text"))){if(value.optBoolean("backupSaved",true))a.prefs.edit().remove("nativePending").apply();return;}
                    if(!base.equals(pending.optString("before"))){faulted=true;finishNavigation();notice("Черновик телефона отличается от книги. Скопируйте его через меню и сравните в истории.",true);return;}
                    a.russian.setText(pending.optString("text"));a.russian.setSelection(Math.min(a.russian.length(),pending.optInt("caret")));
                    flush(null);notice("Восстановлена последняя правка телефона",false);
                });
            });
        }catch(Exception e){notice("Черновик телефона сохранён, но не восстановлен автоматически",true);}
    }
    void pause(){persistPending(true);if(ready&&!busy&&!toolsVisible)flush(null);}
    void destroy(){handler.removeCallbacksAndMessages(null);core.destroy();}
    private JSONObject copyWith(JSONObject source,String key,Object value){try{return new JSONObject(source.toString()).put(key,value);}catch(Exception e){return source;}}
}
