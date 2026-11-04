package ru.vychitka.lab;

import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.InputFilter;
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
    /** Actions that leave the current section: typing during them has no paragraph to go to. */
    static final java.util.Set<String> LEAVING = new java.util.HashSet<>(java.util.Arrays.asList("chapter", "openFolder", "openBook", "openFile", "reopen"));
    /** A pause in typing before the book is saved to GitHub by itself (each save is a commit there). */
    static final long AUTOSAVE_DELAY = 20000;
    final MainActivity a;
    final CoreHost core;
    boolean active, toolsVisible, ready, busy, loading, navigating, faulted, readOnly, slow, saving;
    int queuedMoves;
    long readOnlyNotice, groupConfirm, autoSaveAt, autoSaveDelay = AUTOSAVE_DELAY;
    JSONObject state = new JSONObject(), current;
    String base = "";
    final Handler handler = new Handler(Looper.getMainLooper());
    final Runnable flushTask = () -> flush(null);
    // Buttons dim only for a long action (GitHub); quick moves never blink.
    final Runnable slowTask = () -> { slow = true; setNavEnabled(false); };
    final Runnable groupReset = () -> { groupConfirm = 0; decorate(); };
    final Runnable autoSaveTask = this::autoSave;
    Runnable queued;
    ScrollView list;
    LinearLayout nav;
    Button previous, review, next, original;

    BookController(MainActivity activity) {
        a = activity;
        core = new CoreHost(a,this);
        a.body.addView(core.view,a.match()); core.show(false);
        nav = a.row(); nav.setPadding(a.dp(8),0,a.dp(8),0);
        previous = a.button("‹", "Предыдущий абзац", ()->run("move",obj("direction",-1),false));
        review = a.button("Проверено", "Отметить пару проверенной", this::markReviewed);
        next = a.button("›", "Следующий абзац", ()->run("move",obj("direction",1),false));
        // The book saves by itself («Сохранить сейчас» is in the menu), so the original
        // takes this place and the separate bottom row is gone.
        original = a.holdButton("Оригинал", "Удерживайте — виден оригинал; короткое нажатие закрепляет");
        nav.addView(previous,new LinearLayout.LayoutParams(a.dp(48),a.dp(48)));
        nav.addView(review,new LinearLayout.LayoutParams(0,a.dp(48),1));
        nav.addView(next,new LinearLayout.LayoutParams(a.dp(48),a.dp(48)));
        nav.addView(original,new LinearLayout.LayoutParams(0,a.dp(48),1));
        // Large system fonts on a narrow phone: the label shrinks instead of wrapping and clipping.
        for(Button b:new Button[]{review,original}){b.setMaxLines(1);b.setAutoSizeTextTypeUniformWithConfiguration(9,13,1,android.util.TypedValue.COMPLEX_UNIT_SP);}
        nav.setVisibility(View.GONE);
        a.root.addView(nav,a.root.indexOfChild(a.footer));
        // Disabling a focused EditText closes the keyboard and changes the layout.
        // A paragraph without Russian text is read-only through this filter instead.
        a.russian.setFilters(new InputFilter[]{(source,start,end,dest,dstart,dend)->{
            // A Markdown footnote is one paragraph: a line break would split it.
            if(!loading&&!readOnly&&current!=null&&current.optBoolean("markdownNote")&&android.text.TextUtils.indexOf(source,'\n',start,end)>=0)
                return source.subSequence(start,end).toString().replace('\n',' ');
            if(!readOnly||loading)return null;
            if(SystemClock.uptimeMillis()-readOnlyNotice>3000){
                readOnlyNotice=SystemClock.uptimeMillis();
                notice(navigating?"Подождите: открывается раздел":"Здесь нет русского абзаца. Добавьте его в полной вычитке.",false);
            }
            return dest.subSequence(dstart,dend);
        }});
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
        String previous=current!=null?current.optString("key"):null;
        state=value;active=value.optBoolean("active");current=value.optJSONObject("current");
        if(active)a.prefs.edit().putBoolean("bookAutoOpen",true).apply();
        if(active && current!=null){
            loading=true;
            String text=current.optString("text");
            boolean same=wasActive&&current.optString("key").equals(previous);
            // The same EditText keeps focus and the keyboard; only its text changes.
            if(!a.russian.getText().toString().equals(text)){
                int caret=same?Math.min(a.russian.getSelectionStart(),text.length()):0;
                a.russian.setText(text);a.russian.setSelection(Math.max(0,caret));
                if(!same){a.russian.scrollTo(0,0);a.ruScroll=0;}
            }
            base=text;
            String source=current.optString("source");
            if(!a.sourceEditor.getText().toString().equals(source)){
                a.sourceEditor.setText(source);a.arabicScroll.scrollTo(0,0);a.arScroll=0;
            }
            a.ruStart=a.russian.getSelectionStart();a.ruEnd=a.russian.getSelectionEnd();
            loading=false;
        }else if(!active && (wasActive||value.optJSONObject("draft")!=null)){
            JSONObject draft=value.optJSONObject("draft");
            loading=true;
            a.russian.setText(draft!=null?draft.optString("text"):a.prefs.getString("russian",MainActivity.SAMPLE_RU));
            a.sourceEditor.setText(draft!=null?draft.optString("source"):a.prefs.getString("arabic",MainActivity.SAMPLE_AR));
            a.page.setBackgroundColor(MainActivity.PAPER);
            a.prefs.edit().putBoolean("bookAutoOpen",false).apply();
            loading=false;a.save(true);
        }
        applyEditable();
        // Unsaved work (a review mark, a tool's edit) goes to the book after a pause.
        if(active&&value.optBoolean("dirty")){if(autoSaveAt==0)scheduleAutoSave(autoSaveDelay);}
        else{autoSaveAt=0;handler.removeCallbacks(autoSaveTask);}
        a.renderPeek();
    }
    private void applyEditable(){
        readOnly=active&&(current==null||!current.optBoolean("editable"));
        a.russian.setEnabled(!faulted);
    }

    void edited() {
        if(loading||!active||current==null)return;
        persistPending(false);
        state = copyWith(state,"dirty",true);
        decorate();handler.removeCallbacks(flushTask);handler.postDelayed(flushTask,180);
        scheduleAutoSave(autoSaveDelay);
    }
    private void scheduleAutoSave(long delay){autoSaveAt=SystemClock.uptimeMillis()+delay;handler.removeCallbacks(autoSaveTask);handler.postDelayed(autoSaveTask,delay);}
    /** Saves the book by itself: after a pause in typing, on leaving the section or the app. */
    void autoSave(){
        handler.removeCallbacks(autoSaveTask);autoSaveAt=0;
        // Also from the full tools panel: leaving the app there must not keep work unsaved.
        if(!ready||!active||faulted)return;
        if(busy||navigating){scheduleAutoSave(1500);return;}
        flush(()->{
            if(!state.optBoolean("dirty")||busy||!active)return;
            saving=true;busy=true;decorate();
            core.call("autosave",obj(),(value,error)->{
                busy=false;saving=false;
                if(error!=null)notice(error,true);
                else{
                    state=value;
                    // A merge with the other device may have moved or changed this paragraph.
                    // The field follows the book only if nothing was typed meanwhile.
                    JSONObject fresh=value.optJSONObject("current");
                    if(fresh!=null&&current!=null&&a.russian.getText().toString().equals(base)){
                        if(!fresh.optString("text").equals(base))apply(value);
                        else current=fresh;
                    }
                }
                decorate();
                Runnable nextJob=queued;queued=null;if(nextJob!=null)nextJob.run();
            });
        });
    }
    /** Back in the app: what was done on another device appears in the same field. */
    void resume(){
        if(!ready||!active||faulted||toolsVisible||busy||navigating)return;
        busy=true;
        core.call("refresh",obj(),(value,error)->{
            busy=false;
            if(error!=null)notice(error,true);
            // Typing during the check goes to its paragraph first; the core refuses it there
            // if the same paragraph was changed on the other device, so nothing is overwritten.
            else if(!a.russian.getText().toString().equals(base))flush(null);
            else apply(value);
            decorate();
            Runnable nextJob=queued;queued=null;if(nextJob!=null)nextJob.run();
        });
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
        sendEdit(value->{
            state=value;current=value.optJSONObject("current");
            decorate();
            Runnable nextJob=queued;queued=null;
            if(nextJob!=null)nextJob.run();else if(after!=null)flush(after);
            else if(!a.russian.getText().toString().equals(base))handler.post(flushTask);
        });
    }
    /** Sends the field to the core for the paragraph it was typed into (the current key). */
    private void sendEdit(java.util.function.Consumer<JSONObject> done){
        JSONObject args=editArgs();persistPending(true);busy=true;
        core.call("edit",args,(value,error)->{
            busy=false;
            if(error!=null){fail(error);return;}
            base=args.optString("text");
            if(a.russian.getText().toString().equals(base)&&value.optBoolean("backupSaved",true))a.prefs.edit().remove("nativePending").apply();
            else persistPending(false);
            done.accept(value);
        });
    }
    /** The core rejected a paragraph edit: stop editing, keep the phone draft for copying. */
    private void fail(String error){faulted=true;applyEditable();finishNavigation();notice(error,true);}

    void run(String action, JSONObject args, boolean web) {
        if(!ready){notice("Вычитка ещё загружается",false);return;}
        if(navigating){
            // Quick arrow taps are kept in order; other actions are not repeated.
            if(!web&&"move".equals(action))queuedMoves+=args.optInt("direction");
            return;
        }
        // The editor stays enabled and focused: the keyboard and field never move.
        navigating=true;handler.postDelayed(slowTask,300);
        String from=current!=null?current.optString("key"):null;
        if(LEAVING.contains(action))readOnly=true;
        flush(()->{
            if(web&&!active){
                busy=true;
                core.call("seedDraft",obj("text",a.russian.getText().toString(),"source",a.sourceEditor.getText().toString()),(v,e)->{
                    busy=false;if(e!=null){notice(e,true);applyEditable();finishNavigation();return;}
                    execute(action,args,true,from);
                });
            }else execute(action,args,web,from);
        });
    }
    private void execute(String action,JSONObject args,boolean web,String from){
            if(web)showTools();
            busy=true;
            core.call(action,args,(value,error)->{
                busy=false;
                if(error!=null){notice(error,true);applyEditable();finishNavigation();return;}
                if(web){state=value;active=value.optBoolean("active");finishNavigation();return;}
                settle(value,from);
                // A finished section goes to GitHub right away, not after the usual pause.
                if(LEAVING.contains(action)&&state.optBoolean("dirty"))scheduleAutoSave(1000);
            });
    }
    // Characters typed while the core worked belong to the paragraph they were typed in.
    // They are written there first; only then the next paragraph replaces the text.
    // A late answer therefore never overwrites newer input.
    private void settle(JSONObject value,String from){
        if(active&&current!=null&&!readOnly&&from!=null&&from.equals(current.optString("key"))
                &&!a.russian.getText().toString().equals(base)){
            sendEdit(fresh->settle(fresh,from));
            return;
        }
        apply(value);
        if(!a.panel.equals("editor"))a.showPanel("editor");
        finishNavigation();
    }
    private void finishNavigation() {
        navigating=false;handler.removeCallbacks(slowTask);slow=false;setNavEnabled(true);
        applyEditable();
        if(!toolsVisible&&a.panel.equals("editor")&&!a.russian.hasFocus())a.keepKeyboard(a.russian);
        decorate();
        if(queuedMoves!=0&&active&&!faulted&&!toolsVisible&&a.panel.equals("editor")){
            int direction=Integer.signum(queuedMoves);queuedMoves-=direction;
            run("move",obj("direction",direction),false);
        }else queuedMoves=0;
    }
    // Peeking at the original never waits for the core: its button stays enabled.
    private void setNavEnabled(boolean enabled){for(int i=0;i<nav.getChildCount();i++)if(nav.getChildAt(i)!=original)nav.getChildAt(i).setEnabled(enabled);}

    void decorate() {
        nav.setVisibility(active&&!toolsVisible&&a.panel.equals("editor")?View.VISIBLE:View.GONE);
        a.sourceMode(active);
        original.setVisibility(a.zone==0?View.VISIBLE:View.GONE);
        a.icon(original,a.locked?R.drawable.ic_lock_closed:0);
        original.setBackground(a.surfaceOf(a.locked?MainActivity.SELECTED:MainActivity.HOLD));
        boolean editor=active&&a.panel.equals("editor")&&!toolsVisible;
        String nextNote=editor&&current!=null?nextNote():null;
        a.noteButton.setVisibility(nextNote!=null?View.VISIBLE:View.GONE);
        if(nextNote!=null){
            JSONArray notes=current.optJSONArray("notes");
            a.noteButton.setText(current.has("note")?"Сноска "+nextNote+" →":notes.length()==1?"Сноска":"Сноски "+notes.length());
        }
        a.serviceText(editor&&current!=null&&current.optJSONArray("service")!=null?join(current.optJSONArray("service")):null);
        if(!editor)return;
        if(current==null){a.caption.setText("В разделе пока нет абзацев · откройте полную вычитку");return;}
        if(current.has("note")){
            // A footnote: its paragraph stays the context; «К абзацу» returns to it.
            String info="Сноска "+current.optString("note")+" · к абзацу "+current.optInt("position")+" / "+state.optInt("total");
            if(saving)info+=" · сохраняю…";
            else if(state.optBoolean("dirty"))info+=" · не сохранено";
            a.caption.setText(info);
            a.title.setText("Сноска "+current.optString("note"));a.title.setTooltipText(null);
            a.page.setBackgroundColor(MainActivity.PAPER);
            review.setText("← К абзацу");review.setEnabled(!slow);
            a.russian.setHint("Текст сноски…");
            return;
        }
        String info=current.optInt("position")+" / "+state.optInt("total");
        if(current.optInt("parts",1)>1)info+=" · часть "+current.optInt("part")+"/"+current.optInt("parts");
        if(current.optBoolean("reviewed"))info+=" · ✓";
        else if(!current.optBoolean("paired"))info+=" · нужна сверка";
        if(current.optInt("questions")>0)info+=" · ? "+current.optInt("questions");
        if(state.optBoolean("onlyPending"))info+=" · непроверенные";
        if(a.locked)info+=" · оригинал закреплён";
        if(saving)info+=" · сохраняю…";
        else if(state.optBoolean("dirty"))info+=" · не сохранено";
        a.caption.setText(info);
        String heading=current.optString("heading").replaceFirst("^#+\\s*","").trim();
        String title=heading.isEmpty()?state.optString("title",state.optString("label","Вычитка")):heading;
        a.title.setText(title);a.title.setTooltipText(title);
        a.page.setBackgroundColor(current.optBoolean("reviewed")?MainActivity.REVIEWED:MainActivity.PAPER);
        review.setText(groupConfirm>SystemClock.uptimeMillis()?"Всю связку?":current.optBoolean("reviewed")?"✓ Проверено":"Проверено");
        review.setEnabled(!slow&&current.optBoolean("paired"));
        a.russian.setHint(current.optBoolean("editable")?"Русский перевод…":"Добавьте перевод в полной вычитке");
    }

    void markReviewed() {
        if(current==null||navigating)return;
        if(current.has("note")){run("select",obj("key",current.optString("parent")),false);return;}
        boolean reviewed=current.optBoolean("reviewed");
        int parts=current.optInt("parts",1);
        // A link of several Russian paragraphs is confirmed by a second tap. A dialog
        // would take the window focus and close the keyboard.
        if(parts>1&&!reviewed&&groupConfirm<SystemClock.uptimeMillis()){
            groupConfirm=SystemClock.uptimeMillis()+4000;
            notice("В связке "+parts+" "+paragraphs(parts)+" с общим оригиналом. Нажмите ещё раз, чтобы отметить всю связку.",false);
            decorate();handler.removeCallbacks(groupReset);handler.postDelayed(groupReset,4000);return;
        }
        groupConfirm=0;handler.removeCallbacks(groupReset);
        run("review",obj("reviewed",!reviewed),false);
    }
    static String paragraphs(int n){
        int last=n%10,tens=n%100;
        return last>=2&&last<=4&&(tens<12||tens>14)?"русских абзаца":"русских абзацев";
    }

    /** The footnote to open next: the paragraph's first one, or the one after the open footnote. */
    String nextNote(){
        JSONArray notes=current!=null?current.optJSONArray("notes"):null;
        if(notes==null||notes.length()==0)return null;
        if(!current.has("note"))return notes.optString(0);
        for(int i=0;i+1<notes.length();i++)if(notes.optString(i).equals(current.optString("note")))return notes.optString(i+1);
        return null;
    }
    /** Opens a footnote of this paragraph in the same field: no scrolling to the end of the section. */
    void openNote(){
        String id=nextNote();
        if(id!=null)run("select",obj("key","fn:"+id),false);
    }
    static String join(JSONArray lines){
        StringBuilder out=new StringBuilder();
        for(int i=0;i<lines.length();i++){if(i>0)out.append("  ");out.append(lines.optString(i));}
        return out.toString();
    }
    void applyTheme(){
        for(Button b:new Button[]{previous,review,next}){b.setBackground(a.surfaceOf(MainActivity.PAPER));b.setTextColor(MainActivity.ACCENT);}
        original.setTextColor(MainActivity.ACCENT);
        if(list!=null)list.setBackgroundColor(MainActivity.PAPER);
        decorate();
    }

    /** Saving is automatic; this is for «right now» (the menu entry). */
    void saveNow(){run("save",obj(),false);}

    void menu() {
        LinearLayout content=panel("Вычитка");
        if(active){
            entry(content,state.optBoolean("dirty")?"Сохранить сейчас":"Сохранить сейчас · всё сохранено",this::saveNow);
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
            entry(content,"Перенести старые отметки проверки",()->run("migrate",obj(),true));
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
                    if(error!=null){fail(error);return;}
                    a.showPanel("editor");apply(value);finishNavigation();
                });
            }).setNegativeButton("Отмена",null).show();
    }
    private void recoverPending() {
        if(!active||!a.prefs.contains("nativePending"))return;
        try {
            JSONObject pending=new JSONObject(a.prefs.getString("nativePending","{}"));
            if(!pending.optString("workspace").equals(state.optString("workspace"))){fail("Есть черновик другой книги — скопируйте или отложите его через меню");return;}
            core.call("chapter",obj("label",pending.optString("label")),(chapter,error)->{
                if(error!=null){notice(error,true);return;}
                core.call("select",obj("key",pending.optString("key")),(value,selectError)->{
                    if(selectError!=null){notice(selectError,true);return;}
                    apply(value);
                    if(base.equals(pending.optString("text"))){if(value.optBoolean("backupSaved",true))a.prefs.edit().remove("nativePending").apply();return;}
                    if(!base.equals(pending.optString("before"))){fail("Черновик телефона отличается от книги. Скопируйте его через меню и сравните в истории.");return;}
                    a.russian.setText(pending.optString("text"));a.russian.setSelection(Math.min(a.russian.length(),pending.optInt("caret")));
                    flush(null);notice("Восстановлена последняя правка телефона",false);
                });
            });
        }catch(Exception e){notice("Черновик телефона сохранён, но не восстановлен автоматически",true);}
    }
    void pause(){persistPending(true);autoSave();}
    void destroy(){handler.removeCallbacksAndMessages(null);core.destroy();}
    private JSONObject copyWith(JSONObject source,String key,Object value){try{return new JSONObject(source.toString()).put(key,value);}catch(Exception e){return source;}}
}
