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
import android.widget.ProgressBar;
import android.widget.Toast;
import org.json.JSONArray;
import org.json.JSONObject;

/** Coordinates one native editable paragraph with the core's complete, persistent book. */
final class BookController implements CoreHost.Listener {
    /** Actions that leave the current section: typing during them has no paragraph to go to. */
    static final java.util.Set<String> LEAVING = new java.util.HashSet<>(java.util.Arrays.asList("chapter", "openFolder", "openBook", "openFile", "reopen", "articleOpen", "articlePick"));
    /** After a save that did not go through (no network), an article tries again by itself. */
    static final long RETRY_DELAY = 60000;
    /** A pause in typing before the book is saved to GitHub by itself (each save is a commit there). */
    static final long AUTOSAVE_DELAY = 20000;
    final MainActivity a;
    final CoreHost core;
    boolean active, toolsVisible, ready, busy, loading, navigating, faulted, readOnly, slow, saving;
    /** An article is open: one Markdown file without an original, remarks live in its text. */
    boolean article;
    /** The article is shown as one scrolling text without a keyboard (the way an article opens). */
    boolean reading;
    /** The reader should bring the current paragraph into view (it was chosen from a list). */
    boolean jump;
    int layout;
    ArticleReader reader;
    long removeConfirm;
    String removeKey = "";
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
    final Runnable statusTask = this::readStatus;
    final Runnable resumeTask = this::resume;
    Runnable queued;
    ScrollView list;
    LinearLayout nav;
    Button previous, review, next, original, remarks, edit, read;
    ProgressBar progress;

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
        // An article has no original: its place is taken by the list of remarks.
        remarks = a.button("Замечания", "Список замечаний к статье", ()->remarksPanel(null));
        remarks.setVisibility(View.GONE);
        nav.addView(remarks,new LinearLayout.LayoutParams(0,a.dp(48),1));
        // Large system fonts on a narrow phone: the label shrinks instead of wrapping and clipping.
        // Reading: «Править» opens the picked paragraph in the field; there «К чтению» returns.
        edit = a.button("Править", "Править этот абзац: откроется поле с клавиатурой", this::enterEdit);
        read = a.button("К чтению", "Читать статью сплошным текстом", this::enterReading);
        edit.setVisibility(View.GONE);read.setVisibility(View.GONE);
        nav.addView(edit,nav.indexOfChild(remarks),new LinearLayout.LayoutParams(0,a.dp(48),1));
        nav.addView(read,new LinearLayout.LayoutParams(0,a.dp(48),1));
        reader = new ArticleReader(a,this);
        a.body.addView(reader.scroll,a.body.indexOfChild(core.view),a.match());
        for(Button b:new Button[]{review,original,remarks,edit,read}){b.setMaxLines(1);b.setAutoSizeTextTypeUniformWithConfiguration(9,13,1,android.util.TypedValue.COMPLEX_UNIT_SP);}
        nav.setVisibility(View.GONE);
        a.root.addView(nav,a.root.indexOfChild(a.footer));
        // Fits inside the existing 56dp heading; never changes the editor's height.
        progress=new ProgressBar(a,null,android.R.attr.progressBarStyleHorizontal);
        progress.setProgressTintList(android.content.res.ColorStateList.valueOf(MainActivity.ACCENT));
        progress.setProgressBackgroundTintList(android.content.res.ColorStateList.valueOf(MainActivity.LINE));
        progress.setVisibility(View.GONE);
        a.heading.addView(progress,new LinearLayout.LayoutParams(-1,a.dp(3)));
        // Disabling a focused EditText closes the keyboard and changes the layout.
        // A paragraph without Russian text is read-only through this filter instead.
        a.russian.setFilters(new InputFilter[]{(source,start,end,dest,dstart,dend)->{
            // A Markdown footnote is one paragraph: a line break would split it.
            if(!loading&&!readOnly&&current!=null&&current.optBoolean("markdownNote")&&android.text.TextUtils.indexOf(source,'\n',start,end)>=0)
                return source.subSequence(start,end).toString().replace('\n',' ');
            if(!readOnly||loading)return null;
            if(SystemClock.uptimeMillis()-readOnlyNotice>3000){
                readOnlyNotice=SystemClock.uptimeMillis();
                notice(navigating?"Подождите: открывается раздел":article?"В статье пока нет текста":"Здесь нет русского абзаца. Добавьте его в полной вычитке.",false);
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
    /** The last message shown to the user; tests read it, a toast cannot be read back. */
    String lastNotice = "";
    @Override public void notice(String text, boolean warning) {
        lastNotice=(lastNotice.length()>600?lastNotice.substring(lastNotice.length()-600):lastNotice)+" ¶ "+text;
        Toast.makeText(a,text,warning?Toast.LENGTH_LONG:Toast.LENGTH_SHORT).show();
    }
    @Override public void changed(){
        handler.removeCallbacks(statusTask);handler.postDelayed(statusTask,200);
    }
    /** Notes in the WebView can change without touching the native paragraph. */
    private void readStatus(){
        if(!ready||busy||navigating){handler.postDelayed(statusTask,300);return;}
        busy=true;
        core.call("status",obj(),(value,error)->{
            busy=false;
            if(error==null&&value!=null){
                state=active&&!toolsVisible&&current!=null&&!a.russian.getText().toString().equals(base) ? copyWith(value,"dirty",true) : value;
                // Keep the native text, base and caret: pending typing still belongs
                // to that exact version. Metadata alone is safe to refresh here.
                scheduleDirty(state);
                decorate();refreshReader();
            }
            Runnable nextJob=queued;queued=null;if(nextJob!=null)nextJob.run();
        });
    }
    private String notesError(){JSONObject n=state.optJSONObject("notesStorage");return n==null?"":n.optString("error");}
    private void scheduleDirty(JSONObject value){
        if(active&&value.optBoolean("dirty")&&value.optBoolean("autosaveEnabled",true)&&(notesError().isEmpty()||value.optBoolean("textDirty"))){
            if(autoSaveAt==0||toolsVisible)scheduleAutoSave(autoSaveDelay);
        }else{autoSaveAt=0;handler.removeCallbacks(autoSaveTask);}
    }

    void apply(JSONObject value) {
        if(value==null)return;
        boolean wasActive=active,wasArticle=article;
        String previous=current!=null?current.optString("key"):null,document=state.optString("workspace")+"\n"+state.optString("label");
        state=value;active=value.optBoolean("active");current=value.optJSONObject("current");
        article=active&&value.optBoolean("article");
        // An article opens for reading; «Править» is a step from there.
        if(article&&(!wasArticle||!document.equals(value.optString("workspace")+"\n"+value.optString("label")))){reading=true;jump=true;reader.rev=-1;}
        if(!article)reading=false;
        a.articleMode(article);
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
        scheduleDirty(value);
        a.renderPeek();
        refreshReader();
    }
    /** Reading, and no remark is being written: nothing on screen takes the keyboard. */
    boolean quietReading(){return article&&reading&&!(current!=null&&current.has("remark"));}
    private String paragraph(){return current==null?"":current.has("parent")?current.optString("parent"):current.optString("key");}
    /** Draws the article again when its text has changed; a remark being typed waits till it is done. */
    void refreshReader(){
        if(!article||!reading)return;
        reader.select(paragraph());
        int rev=state.optInt("rev",-1);
        if(current!=null&&(current.has("remark")||current.has("note")))return;
        if(rev==reader.rev){if(jump){jump=false;reader.show(paragraph(),true);}return;}
        if(rev==reader.loading)return;
        reader.loading=rev;
        core.call("articleRead",obj(),(value,error)->{
            if(error!=null||value==null||!article){reader.loading=-1;return;}
            boolean go=jump;jump=false;
            reader.build(value,state.optJSONObject("remarks"),paragraph(),go);
        });
    }
    void readerTap(String key){
        if(!article||!reading||navigating||current!=null&&key.equals(paragraph())&&!current.has("remark"))return;
        reader.select(key);
        run("select",obj("key",key),false);
    }
    void readerWords(String key,String words){
        if(!article||!reading||navigating)return;
        reader.select(key);
        run("articleRemark",obj("mode","new","key",key,"selected",words),false);
    }
    void readerFootnote(String id){
        if(!article||navigating)return;
        reading=false;
        run("select",obj("key","fn:"+id),false);
    }
    /** From reading to the field with the keyboard, on the picked paragraph. */
    void enterEdit(){
        if(!article||current==null||navigating)return;
        reading=false;decorate();
    }
    /** Back to reading; what was typed in the field reaches the article first. */
    void enterReading(){
        if(!article||navigating)return;
        reading=true;jump=true;
        if(current!=null&&(current.has("note")||current.has("remark")))run("select",obj("key",current.optString("parent")),false);
        else flush(()->{decorate();refreshReader();});
    }
    void restyle(){if(reader!=null){reader.forget();reader.rev=-1;refreshReader();}}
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
    private void scheduleAutoSave(long delay){
        if(!state.optBoolean("autosaveEnabled",true))return;
        autoSaveAt=SystemClock.uptimeMillis()+delay;handler.removeCallbacks(autoSaveTask);handler.postDelayed(autoSaveTask,delay);
    }
    /** Saves the book by itself: after a pause in typing, on leaving the section or the app. */
    void autoSave(){
        handler.removeCallbacks(autoSaveTask);autoSaveAt=0;
        // Also from the full tools panel: leaving the app there must not keep work unsaved.
        if(!ready||!active||faulted||!state.optBoolean("autosaveEnabled",true))return;
        if(busy||navigating){scheduleAutoSave(1500);return;}
        flush(()->{
            // On pause the WebView change notification may still be in flight.
            // Let the core check dirty notes, even when Java's snapshot is older.
            if(busy||!active)return;
            saving=true;busy=true;decorate();
            core.call("autosave",obj(),(value,error)->{
                busy=false;saving=false;
                if(error!=null)notice(error,true);
                else{
                    state=value;
                    // A merge with the other device may have moved or changed this paragraph.
                    // The field follows the book only if nothing was typed meanwhile.
                    JSONObject fresh=value.optJSONObject("current");
                    if(!toolsVisible&&fresh!=null&&current!=null&&a.russian.getText().toString().equals(base)){
                        if(!fresh.optString("text").equals(base))apply(value);
                        else current=fresh;
                    }
                    if(article&&value.optBoolean("dirty")&&!value.optBoolean("clash"))scheduleAutoSave(RETRY_DELAY);
                }
                decorate();refreshReader();
                Runnable nextJob=queued;queued=null;if(nextJob!=null)nextJob.run();
            });
        });
    }
    /** Back in the app: what was done on another device appears in the same field. */
    void resume(){
        handler.removeCallbacks(resumeTask);
        if(!ready||!active||faulted)return;
        // Back in the app while the save on leaving is still running: check right after it.
        if(busy||navigating){handler.postDelayed(resumeTask,400);return;}
        busy=true;
        core.call("refresh",obj("tools",toolsVisible),(value,error)->{
            busy=false;
            if(error!=null)notice(error,true);
            // Typing during the check goes to its paragraph first; the core refuses it there
            // if the same paragraph was changed on the other device, so nothing is overwritten.
            else if(toolsVisible){state=value;scheduleDirty(value);}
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
        // A remark is written into the article as it is typed; it has no paragraph to recover into.
        if(current.optString("key").startsWith("r:"))return;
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
            decorate();refreshReader();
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
        if("select".equals(action)&&a.panel.equals("list"))jump=true;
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
        if(!toolsVisible&&a.panel.equals("editor")&&!a.russian.hasFocus()&&a.wantsKeyboard())a.keepKeyboard(a.russian);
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
        original.setVisibility(!article&&a.zone==0?View.VISIBLE:View.GONE);
        boolean quiet=article&&reading,composing=quiet&&current!=null&&current.has("remark");
        // 0 — the field with the keyboard, 1 — reading, 2 — reading with a remark being written.
        int mode=!quiet?0:composing?2:1;
        if(mode!=layout){
            layout=mode;a.readingLayout(mode,reader.scroll);
            if(mode==2)reader.scroll.postDelayed(()->reader.show(paragraph(),false),350);
        }
        a.editBack(article&&!reading&&a.panel.equals("editor"));
        previous.setVisibility(quiet?View.GONE:View.VISIBLE);next.setVisibility(quiet?View.GONE:View.VISIBLE);
        remarks.setVisibility(quiet?View.VISIBLE:View.GONE);
        edit.setVisibility(quiet&&!composing?View.VISIBLE:View.GONE);edit.setEnabled(!slow&&current!=null);
        read.setVisibility(article&&!reading?View.VISIBLE:View.GONE);read.setEnabled(!slow);
        a.icon(original,a.locked?R.drawable.ic_lock_closed:0);
        original.setBackground(a.surfaceOf(a.locked?MainActivity.SELECTED:MainActivity.HOLD));
        boolean editor=active&&a.panel.equals("editor")&&!toolsVisible;
        progress.setVisibility(editor&&!article?View.VISIBLE:View.GONE);
        JSONObject counts=state.optJSONObject("progress");
        if(counts!=null){
            progress.setMax(Math.max(1,counts.optInt("total")));progress.setProgress(counts.optInt("reviewed"));
            progress.setContentDescription(progressText());
        }
        String nextNote=editor&&current!=null?nextNote():null;
        a.noteButton.setVisibility(nextNote!=null?View.VISIBLE:View.GONE);
        if(nextNote!=null){
            JSONArray notes=current.optJSONArray("notes");
            a.noteButton.setText(current.has("note")?"Сноска "+nextNote+" →":notes.length()==1?"Сноска":"Сноски "+notes.length());
        }
        a.serviceText(editor&&!quiet&&current!=null&&current.optJSONArray("service")!=null?join(current.optJSONArray("service")):null);
        if(!editor)return;
        if(article)decorateRemarks();
        if(current==null){a.caption.setText(article?"В статье пока нет текста":"В разделе пока нет абзацев · откройте полную вычитку");return;}
        if(current.has("note")){
            // A footnote: its paragraph stays the context; «К абзацу» returns to it.
            String info="Сноска "+current.optString("note")+" · к абзацу "+current.optInt("position")+" / "+state.optInt("total");
            saveCaption(info);
            a.title.setText("Сноска "+current.optString("note"));a.title.setTooltipText(null);
            a.page.setBackgroundColor(MainActivity.PAPER);
            review.setText("← К абзацу");review.setEnabled(!slow);
            a.russian.setHint("Текст сноски…");
            return;
        }
        if(article){decorateArticle();return;}
        String info=current.optInt("position")+" / "+state.optInt("total");
        if(current.optInt("parts",1)>1)info+=" · часть "+current.optInt("part")+"/"+current.optInt("parts");
        if(!current.optBoolean("paired"))info+=" · нужна сверка";
        JSONObject fresh=state.optJSONObject("current");
        if(fresh==null||!fresh.optString("key").equals(current.optString("key")))fresh=current;
        if(fresh.optInt("annotations")>0)info+=" · ✎ "+fresh.optInt("annotations");
        if(fresh.optInt("questions")>0)info+=" · ! "+fresh.optInt("questions");
        if(counts!=null)info+=" · ✓ "+counts.optInt("reviewed")+"/"+counts.optInt("total");
        if(state.optBoolean("onlyPending"))info+=" · непроверенные";
        if(a.locked)info+=" · оригинал закреплён";
        saveCaption(info);
        String heading=current.optString("heading").replaceFirst("^#+\\s*","").trim();
        String title=heading.isEmpty()?state.optString("title",state.optString("label","Вычитка")):heading;
        a.title.setText(title);a.title.setTooltipText(title);
        a.page.setBackgroundColor(current.optBoolean("reviewed")?MainActivity.REVIEWED:MainActivity.PAPER);
        review.setText(groupConfirm>SystemClock.uptimeMillis()?"Всю связку?":current.optBoolean("reviewed")?"✓ Проверено":"Проверено");
        review.setEnabled(!slow&&current.optBoolean("paired"));
        a.russian.setHint(current.optBoolean("editable")?"Русский перевод…":"Добавьте перевод в полной вычитке");
    }
    /** The list button of an article: how many remarks, or how many answers wait for the author. */
    private void decorateRemarks(){
        JSONObject r=state.optJSONObject("remarks");
        int total=r!=null?r.optInt("total"):0,answers=r!=null?r.optInt("answers"):0;
        String all=answers>0?"Ответы: "+answers:total>0?"Все замечания "+total:"Все замечания";
        remarks.setText(all);
        remarks.setContentDescription(remarksText());
        remarks.setEnabled(!slow);
    }
    /** One paragraph of an article, or a remark being written in the same field. */
    private void decorateArticle(){
        JSONObject r=state.optJSONObject("remarks"),remark=current.optJSONObject("remark");
        int total=r!=null?r.optInt("total"):0,open=r!=null?r.optInt("open"):0,mine=current.optInt("remarks");
        a.page.setBackgroundColor(remark==null&&mine>0?MainActivity.HOLD:MainActivity.PAPER);
        if(remark!=null){
            // Like a footnote: the paragraph stays the context; «К абзацу» returns to it.
            saveCaption(remark.optString("about"));
            a.title.setText(remark.optString("title"));a.title.setTooltipText(null);
            review.setText(reading?"✓ Готово":"← К абзацу");review.setEnabled(!slow);
            a.russian.setHint("reply".equals(remark.optString("mode"))?"Что не так, или ответ на вопрос…":"Текст замечания…");
            return;
        }
        String info=current.optInt("position")+" / "+state.optInt("total");
        if(total>0)info+=" · ✎ "+total+(open>0?" · ждут ответа "+open:"");
        saveCaption(info);
        String title=current.optString("heading",state.optString("title","Статья"));
        a.title.setText(title);a.title.setTooltipText(title);
        // In the field a paragraph with remarks shows them first (and offers one more);
        // in reading they stand under the paragraph, so the button always writes a new one.
        review.setText(mine>0&&!reading?"✎ У абзаца: "+mine:"✎ Замечание");
        review.setEnabled(!slow);
        a.russian.setHint("Текст абзаца…");
    }
    String remarksText(){
        JSONObject r=state.optJSONObject("remarks");
        if(r==null||r.optInt("total")==0)return "Замечаний нет";
        return "Замечаний "+r.optInt("total")+" · ждут ответа "+r.optInt("open")+(r.optInt("answers")>0?" · с ответом "+r.optInt("answers"):"");
    }
    private void saveCaption(String info){
        if(!notesError().isEmpty())info="! Заметки не сохранены · меню";
        else if(article&&state.optBoolean("clash"))info="! Не отправлено: это место изменили на компьютере";
        else if(saving)info+=" · сохраняю…";
        else if(article&&state.optBoolean("dirty")&&state.optBoolean("offline"))info+=" · нет связи";
        else if(state.optBoolean("dirty"))info+=" · не сохранено";
        a.caption.setText(info);
        a.caption.setContentDescription(info+". "+progressText());
        a.caption.setTooltipText(info+". "+progressText());
    }

    void markReviewed() {
        if(current==null||navigating)return;
        if(current.has("note")||current.has("remark")){run("select",obj("key",current.optString("parent")),false);return;}
        if(article){remarkTap();return;}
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
    /** «✎ Замечание»: to the selected words, to the paragraph, or — if it already has some — their list. */
    void remarkTap(){
        if(!article||current==null||navigating||current.has("remark")||current.has("note"))return;
        if(reading){run("articleRemark",obj("mode","new","selected",reader.selection()),false);return;}
        int from=a.russian.getSelectionStart(),to=a.russian.getSelectionEnd();
        String selected=from>=0&&to>from?a.russian.getText().subSequence(from,to).toString():"";
        if(selected.trim().isEmpty()&&current.optInt("remarks")>0){remarksPanel(current.optString("key"));return;}
        run("articleRemark",obj("mode","new","selected",selected),false);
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
        for(Button b:new Button[]{previous,review,next,remarks,edit,read}){b.setBackground(a.surfaceOf(MainActivity.PAPER));b.setTextColor(MainActivity.ACCENT);}
        restyle();
        original.setTextColor(MainActivity.ACCENT);
        progress.setProgressTintList(android.content.res.ColorStateList.valueOf(MainActivity.ACCENT));
        progress.setProgressBackgroundTintList(android.content.res.ColorStateList.valueOf(MainActivity.LINE));
        if(list!=null)list.setBackgroundColor(MainActivity.PAPER);
        decorate();
    }

    /** Saving is automatic; this is for «right now» (the menu entry). */
    void saveNow(){run("save",obj(),false);}

    void menu() {
        LinearLayout content=panel(article?"Статья":"Вычитка");
        if(article){
            if(reading)entry(content,"Править по абзацам (поле и клавиатура)",()->{a.showPanel("editor");enterEdit();});
            else entry(content,"Читать сплошным текстом",()->{a.showPanel("editor");enterReading();});
            entry(content,state.optBoolean("dirty")?"Сохранить сейчас":"Сохранить сейчас · всё сохранено",this::saveNow);
            entry(content,remarksText(),()->remarksPanel(null));
            entry(content,"Общее замечание ко всей статье",()->run("articleRemark",obj("mode","gen"),false));
            if(current!=null&&!current.has("remark")&&!current.has("note"))
                entry(content,"Добавить сноску в месте курсора",()->run("articleFootnote",obj("caret",Math.max(0,a.ruStart)),false));
            entry(content,"Абзацы статьи",this::paragraphs);
            entry(content,"Обновить с компьютера",()->{a.showPanel("editor");resume();});
            entry(content,"Другая статья…",this::articles);
            entry(content,"Открыть другое…",this::openMenu);
        }else if(active){
            entry(content,state.optBoolean("dirty")||!notesError().isEmpty()?"Сохранить сейчас":"Сохранить сейчас · всё сохранено",this::saveNow);
            JSONObject storage=state.optJSONObject("notesStorage");
            if(storage!=null&&!notesError().isEmpty()){
                if(storage.optInt("conflicts")>0)entry(content,"Разобрать конфликт заметок…",()->run("notesConflict",obj(),true));
                notesStatus(content,storage);
            }
            entry(content,progressText()+" · к первой непроверенной",()->run("firstPending",obj(),false));
            entry(content,"Абзацы раздела",this::paragraphs);
            entry(content,state.optBoolean("onlyPending")?"Показать все абзацы":"Только непроверенные",()->run("pending",obj("enabled",!state.optBoolean("onlyPending")),false));
            entry(content,"Заметки этой пары",()->run("pairNotes",obj(),true));
            entry(content,"Заметки и ответы…",this::notesMenu);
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
    private void notesMenu(){
        LinearLayout content=panel("Заметки и ответы");
        entry(content,"Добавить заметку к паре",()->run("addNote",obj(),true));
        entry(content,"Заметки этой пары",()->run("pairNotes",obj(),true));
        entry(content,"Заметки раздела",()->run("sectionNotes",obj(),true));
        entry(content,"Все заметки книги",()->run("questions",obj(),true));
        JSONObject storage=state.optJSONObject("notesStorage");
        if(storage!=null)notesStatus(content,storage);
    }
    private void notesStatus(LinearLayout content,JSONObject storage){
        TextView status=a.label(storage.optString("status"),12,MainActivity.MUTED);
        status.setPadding(a.dp(12),a.dp(8),a.dp(12),a.dp(8));content.addView(status);
    }
    String progressText(){
        JSONObject p=state.optJSONObject("progress");if(p==null)return "Прогресс раздела";
        return "Проверено "+p.optInt("reviewed")+" из "+p.optInt("total")+" · осталось "+p.optInt("pending")
            +(p.optInt("questions")>0?" · требуют решения "+p.optInt("questions"):"");
    }
    private void openMenu(){openEntries(panel("Открыть"));}
    /** What to open, by kind of work. A new kind (notes) is one more group here. */
    private void openEntries(LinearLayout content){
        group(content,"Перевод книг");
        if(article)entry(content,"Вернуться к последней книге",()->run("reopen",obj(),false));
        entry(content,"Открыть папку перевода",()->run("openFolder",obj(),false));
        entry(content,"Открыть книгу с book.json",()->run("openBook",obj(),false));
        entry(content,"Открыть отдельный Markdown",()->run("openFile",obj(),false));
        entry(content,"Подключить GitHub",()->run("github",obj(),true));
        group(content,"Вычитка статей");
        entry(content,"Статьи на вычитку (GitHub)",this::articles);
        entry(content,"Статья из файла на телефоне",()->run("articlePick",obj(),false));
    }
    private void group(LinearLayout content,String name){
        TextView label=a.label(name,13,MainActivity.MUTED);
        label.setPadding(a.dp(4),a.dp(12),a.dp(4),a.dp(6));content.addView(label);
    }
    private TextView note(LinearLayout content,String text){
        TextView label=a.label(text,14,MainActivity.MUTED);
        label.setPadding(a.dp(4),a.dp(8),a.dp(4),a.dp(8));content.addView(label);return label;
    }

    /**
     * Articles on proofreading — the header button opens this in one tap. The last article comes
     * first, then the list by folders; from an article the book is the first line. The list known
     * from the last time shows at once, the fresh one from GitHub replaces it when it comes.
     */
    void articles(){
        if(!ready){notice("Вычитка ещё загружается",false);return;}
        LinearLayout content=panel("Статьи на вычитку");a.caption.setText("Читаю список…");
        core.call("articleInfo",obj(),(info,error)->{
            if(content.getParent()==null||list==null)return;
            if(error!=null||info==null){note(content,error!=null?error:"Список не прочитан");return;}
            String repo=info.optString("github");
            if(repo.isEmpty()){
                a.caption.setText("Репозиторий не подключён");
                articleEntries(content,info,null,"");connectEntry(content,"");return;
            }
            JSONArray cached=info.optJSONArray("cached");
            a.caption.setText(repo);
            articleEntries(content,info,cached,cached==null?"Читаю список…":"");
            core.call("articleList",obj(),(value,listError)->{
                if(content.getParent()==null||list==null)return;
                JSONArray items=value!=null?value.optJSONArray("items"):null;
                if(items!=null&&cached!=null&&items.toString().equals(cached.toString()))return;
                content.removeAllViews();
                if(items!=null)articleEntries(content,info,items,"");
                else articleEntries(content,info,cached,cached!=null?"Нет связи с GitHub — список с прошлого раза":"Список не прочитан: "+listError);
            });
        });
    }
    private void articleEntries(LinearLayout content,JSONObject info,JSONArray items,String status){
        String current="github".equals(info.optString("kind"))?info.optString("current"):"";
        if(info.optBoolean("open"))entry(content,"← К переводу книги",()->run("reopen",obj(),false));
        JSONObject recent=info.optJSONObject("recent");
        if(recent!=null&&!recent.optString("path").equals(current)){
            String path=recent.optString("path");
            entry(content,"Продолжить: "+shortName(recent.optString("name")),()->run("articleOpen",obj("path",path),false));
        }
        if(!status.isEmpty())note(content,status);
        if(items!=null&&items.length()==0)note(content,"В репозитории пока нет статей (.md). Положите статью в папку «На вычитку» на компьютере.");
        // Folders as groups: the root first, then each folder under its name.
        String folder=null;
        for(int i=0;items!=null&&i<items.length();i++){
            JSONObject item=items.optJSONObject(i);String path=item.optString("path"),name=item.optString("name");
            int cut=name.lastIndexOf('/');String here=cut<0?"":name.substring(0,cut);
            if(!here.equals(folder)){if(!here.isEmpty()||folder!=null)group(content,here.isEmpty()?"На вычитку":here);folder=here;}
            entry(content,(path.equals(current)?"● ":"")+name.substring(cut+1),()->run("articleOpen",obj("path",path),false));
        }
        group(content,"Ещё");
        entry(content,"Статья из файла на телефоне",()->run("articlePick",obj(),false));
        if(!info.optString("github").isEmpty())connectEntry(content,info.optString("github"));
    }
    private static String shortName(String name){return name.substring(name.lastIndexOf('/')+1);}
    private void connectEntry(LinearLayout content,String repo){
        entry(content,repo.isEmpty()?"Подключить репозиторий статей…":"Другой репозиторий…",()->connectDialog(repo));
    }
    /** Shown once: where the articles are. The token is typed here by its owner and kept on this phone only. */
    private void connectDialog(String repo){
        LinearLayout form=a.column();form.setPadding(a.dp(20),a.dp(8),a.dp(20),0);
        android.widget.EditText name=new android.widget.EditText(a);name.setHint("владелец/название");name.setText(repo);name.setSingleLine(true);
        name.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_URI);
        android.widget.EditText token=new android.widget.EditText(a);token.setHint("Токен GitHub");token.setSingleLine(true);
        token.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);
        form.addView(name);form.addView(token);
        new AlertDialog.Builder(a).setTitle("Репозиторий статей на вычитку")
            .setMessage("Напишите репозиторий так: владелец/название. Токен впишите сами; если он тот же, что у книги, оставьте его поле пустым.")
            .setView(form)
            .setPositiveButton("Подключить",(d,w)->{
                LinearLayout content=panel("Статьи на вычитку");a.caption.setText("Подключаю…");
                core.call("articleConnect",obj("repo",name.getText().toString(),"token",token.getText().toString()),(value,error)->{
                    if(content.getParent()==null||list==null){if(error!=null)notice(error,true);return;}
                    if(error!=null||value==null){a.caption.setText("Не подключено");note(content,error!=null?error:"Не удалось подключить");connectEntry(content,name.getText().toString());return;}
                    // Connected: the same list as from the header button (the list just read is already kept).
                    articles();
                });
            }).setNegativeButton("Отмена",null).show();
    }

    /** Remarks as cards: the author's words, the answers, the state, and what can be done with it. */
    void remarksPanel(String unit){
        if(!article)return;
        // What was just typed (a remark, a paragraph) reaches the article first: the list shows it.
        flush(()->showRemarks(unit));
    }
    private void showRemarks(String unit){
        JSONObject r=state.optJSONObject("remarks");JSONArray all=r!=null?r.optJSONArray("list"):null;
        LinearLayout content=panel(unit==null?"Замечания":"Замечания к абзацу");
        a.caption.setText(remarksText());
        if(unit!=null)entry(content,"＋ Ещё замечание к этому абзацу",()->run("articleRemark",obj("mode","new"),false));
        else{
            entry(content,"＋ Общее замечание ко всей статье",()->run("articleRemark",obj("mode","gen"),false));
            if(r!=null&&r.optInt("done")>1)entry(content,"✓ Принять все учтённые ("+r.optInt("done")+")",()->remarkAct(obj("act","acceptDone"),unit));
        }
        int shown=0;
        for(int i=0;all!=null&&i<all.length();i++){
            JSONObject item=all.optJSONObject(i);
            if(unit!=null&&!unit.equals(item.optString("unit")))continue;
            card(content,item,unit);shown++;
        }
        if(shown==0)note(content,unit==null?"Замечаний пока нет. Кнопка «✎ Замечание» под текстом — к абзацу; выделите слова — к словам.":"К этому абзацу замечаний больше нет.");
    }
    /** One remark with its thread and actions; the same card in the list and under a paragraph. */
    View card(LinearLayout content,JSONObject item,String unit){
        LinearLayout box=a.column();box.setBackground(a.surfaceOf(MainActivity.PAPER));box.setPadding(a.dp(12),a.dp(10),a.dp(12),a.dp(8));
        String status=item.optString("status"),gone=item.optString("gone"),phrase=item.optString("phrase"),anchor=item.optString("anchor");
        String where="gen".equals(item.optString("kind"))?(gone.isEmpty()?"ко всей статье":"к удалённому абзацу"):item.optInt("position")>0?"абзац "+item.optInt("position"):"начало текста";
        box.addView(line("№ "+item.optInt("n")+" · "+item.optString("state")+" · "+where,12,MainActivity.MUTED));
        String about=!gone.isEmpty()?"«"+gone+"»":!phrase.isEmpty()?"к словам «"+phrase+"»":!anchor.isEmpty()?"«"+anchor+"»":"";
        if(!about.isEmpty()){TextView t=line(about,13,MainActivity.MUTED);t.setMaxLines(2);t.setEllipsize(android.text.TextUtils.TruncateAt.END);box.addView(t);}
        box.addView(line(item.optString("text"),15,MainActivity.INK));
        JSONArray thread=item.optJSONArray("thread");
        for(int i=0;thread!=null&&i<thread.length();i++){
            JSONObject m=thread.optJSONObject(i);boolean mine="author".equals(m.optString("by"));
            box.addView(line(m.optString("mark")+" "+(mine?"вы":"Claude")+": "+m.optString("text"),14,mine?MainActivity.MUTED:MainActivity.ACCENT));
        }
        LinearLayout actions=a.row();actions.setPadding(0,a.dp(6),0,0);
        int n=item.optInt("n");String raw=item.optString("raw"),key=n+"\n"+raw;
        Runnable accept=()->remarkAct(obj("act","accept","n",n,"raw",raw),unit);
        Runnable reply=()->run("articleRemark",obj("mode","reply","n",n,"raw",raw),false);
        // Removing one's own remark is confirmed by a second tap: a dialog would take the keyboard.
        Runnable remove=()->{
            if(removeKey.equals(key)&&removeConfirm>SystemClock.uptimeMillis()){removeKey="";remarkAct(obj("act","remove","n",n,"raw",raw),unit);}
            else{removeKey=key;removeConfirm=SystemClock.uptimeMillis()+4000;notice("Нажмите «Убрать» ещё раз — замечание исчезнет из текста",false);}
        };
        if("done".equals(status)){action(actions,"✓ Принять",accept);action(actions,"↩ Не то",reply);}
        else if("ask".equals(status)){action(actions,"Ответить",reply);action(actions,"Убрать",remove);}
        else if("no".equals(status)){action(actions,"Согласен — снять",accept);action(actions,"↩ Настаиваю",reply);}
        else{action(actions,"Изменить",()->run("articleRemark",obj("mode","edit","n",n,"raw",raw),false));action(actions,"Убрать",remove);}
        String at=item.optString("unit");
        if(unit==null&&!at.isEmpty())action(actions,"К абзацу",()->run("select",obj("key",at),false));
        box.addView(actions);
        LinearLayout.LayoutParams params=new LinearLayout.LayoutParams(-1,-2);params.bottomMargin=a.dp(8);
        content.addView(box,params);
        return box;
    }
    private TextView line(String text,int size,int color){
        TextView t=a.label(text,size,color);t.setGravity(android.view.Gravity.START);t.setPadding(0,a.dp(2),0,a.dp(2));
        // An article mixes Russian and Arabic: each line takes its own direction.
        t.setTextDirection(View.TEXT_DIRECTION_FIRST_STRONG_LTR);return t;
    }
    private void action(LinearLayout row,String label,Runnable run){
        Button b=a.button(label,label,run);b.setMaxLines(1);b.setAutoSizeTextTypeUniformWithConfiguration(9,13,1,android.util.TypedValue.COMPLEX_UNIT_SP);
        LinearLayout.LayoutParams params=new LinearLayout.LayoutParams(0,a.dp(48),1);params.rightMargin=a.dp(6);
        row.addView(b,params);
    }
    /** An action from the list (accept, remove): the list stays open and shows the result. */
    private void remarkAct(JSONObject args,String unit){
        if(!ready||busy||navigating)return;
        int scroll=list!=null?list.getScrollY():0;
        flush(()->{
            busy=true;
            core.call("articleRemarkAct",args,(value,error)->{
                busy=false;
                if(error!=null)notice(error,true);else apply(value);
                if(a.panel.equals("list")&&article){showRemarks(unit);ScrollView shown=list;if(shown!=null)shown.post(()->shown.scrollTo(0,scroll));}
                Runnable nextJob=queued;queued=null;if(nextJob!=null)nextJob.run();
            });
        });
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
        if(article){
            LinearLayout heads=panel("Разделы статьи");JSONArray titles=state.optJSONArray("chapters");
            if(titles==null||titles.length()==0)note(heads,"В статье нет заголовков. Все абзацы — в «Меню → Абзацы статьи».");
            for(int i=0;titles!=null&&i<titles.length();i++){
                JSONObject head=titles.optJSONObject(i);String key=head.optString("label");
                StringBuilder name=new StringBuilder();
                for(int level=1;level<head.optInt("level",1);level++)name.append("   ");
                entry(heads,name.append(head.optString("title")).toString(),()->run("select",obj("key",key),false));
            }
            return;
        }
        LinearLayout content=panel("Разделы");
        JSONArray chapters=state.optJSONArray("chapters");
        if(chapters==null)return;
        for(int i=0;i<chapters.length();i++){
            JSONObject chapter=chapters.optJSONObject(i);String label=chapter.optString("label");
            entry(content,label+" · "+chapter.optString("title"),()->run("chapter",obj("label",label),false));
        }
    }
    void paragraphs() {
        if(article){
            // An article's paragraphs come only for this list: thousands of them would weigh on every edit.
            LinearLayout content=panel("Абзацы");a.caption.setText("Читаю абзацы…");
            core.call("articleUnits",obj(),(value,error)->{
                if(content.getParent()==null||list==null)return;
                if(error!=null||value==null){note(content,error!=null?error:"Абзацы не прочитаны");return;}
                a.caption.setText("Выберите абзац");
                paragraphEntries(content,value.optJSONArray("units"));
            });
            return;
        }
        paragraphEntries(panel("Абзацы"),state.optJSONArray("units"));
    }
    private void paragraphEntries(LinearLayout content,JSONArray units) {
        if(units==null)return;
        for(int i=0;i<units.length();i++){
            JSONObject unit=units.optJSONObject(i);
            if(state.optBoolean("onlyPending")&&unit.optBoolean("reviewed"))continue;
            String label=(i+1)+". "+(unit.optBoolean("reviewed")?"✓ ":"")+unit.optString("heading")+" "+unit.optString("preview");
            if(unit.optInt("remarks")>0)label+=" · ✎ "+unit.optInt("remarks")+(unit.optInt("answers")>0?" · с ответом "+unit.optInt("answers"):"");
            if(unit.optInt("annotations")>0)label+=" · ✎ "+unit.optInt("annotations");
            if(unit.optInt("questions")>0)label+=" · требуют решения "+unit.optInt("questions");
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
            // Restoring a chapter may now also read shared notes through SAF. Keep
            // status/refresh/autosave and user navigation out of this transaction.
            busy=true;
            core.call("chapter",obj("label",pending.optString("label")),(chapter,error)->{
                if(error!=null){busy=false;notice(error,true);drainRecovery();return;}
                core.call("select",obj("key",pending.optString("key")),(value,selectError)->{
                    busy=false;
                    if(selectError!=null){notice(selectError,true);drainRecovery();return;}
                    apply(value);
                    if(base.equals(pending.optString("text"))){if(value.optBoolean("backupSaved",true))a.prefs.edit().remove("nativePending").apply();drainRecovery();return;}
                    if(!base.equals(pending.optString("before"))){fail("Черновик телефона отличается от книги. Скопируйте его через меню и сравните в истории.");queued=null;return;}
                    a.russian.setText(pending.optString("text"));a.russian.setSelection(Math.min(a.russian.length(),pending.optInt("caret")));
                    flush(null);notice("Восстановлена последняя правка телефона",false);
                });
            });
        }catch(Exception e){notice("Черновик телефона сохранён, но не восстановлен автоматически",true);}
    }
    private void drainRecovery(){Runnable nextJob=queued;queued=null;if(nextJob!=null)nextJob.run();}
    void pause(){persistPending(true);autoSave();}
    void destroy(){handler.removeCallbacksAndMessages(null);core.destroy();}
    private JSONObject copyWith(JSONObject source,String key,Object value){try{return new JSONObject(source.toString()).put(key,value);}catch(Exception e){return source;}}
}
