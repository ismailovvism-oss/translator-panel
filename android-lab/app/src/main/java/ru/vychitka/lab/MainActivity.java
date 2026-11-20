package ru.vychitka.lab;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.TextView;
import android.widget.Toast;
import java.util.Locale;

/** Native paragraph editor; the shared core supplies documents and proofreading tools. */
public class MainActivity extends Activity {
    // Colours of the current theme (see THEMES); views are recoloured by applyTheme().
    static int PAPER, INK, MUTED, LINE, ACCENT, SELECTED, REVIEWED, HOLD;
    static boolean DARK;
    static int[] PALETTE;
    static final String[] THEME_NAMES = {"Светлая", "Сепия", "Сумерки", "Ночная"};
    /** paper, ink, muted, line, accent, selected, reviewed page, hold button, then four text colours. */
    static final int[][] THEMES = {
        {0xfffffdf8, 0xff23211c, 0xff6b665c, 0xffddd6c8, 0xff6b4f2b, 0xffefe7d4, 0xffedf6ed, 0xfff3ecdc,
            0xff23211c, 0xff245774, 0xff684148, 0xff365e4a},
        {0xfff3e9d2, 0xff3a2f22, 0xff74664d, 0xffd6c8a8, 0xff6b4f2b, 0xffe6d7b4, 0xffe2ead0, 0xffeadfc4,
            0xff3a2f22, 0xff1f4d66, 0xff6a3a40, 0xff2f5a43},
        {0xff4b4740, 0xffeee7d8, 0xffc4baa6, 0xff645e54, 0xffe6c88c, 0xff5d584e, 0xff4a5947, 0xff58534a,
            0xffeee7d8, 0xffa8cfea, 0xffefb7bf, 0xffb2dcbf},
        {0xff1d1c1a, 0xffd9d3c6, 0xff9b9487, 0xff35332f, 0xffd4b47a, 0xff2d2b27, 0xff1e2b21, 0xff27251f,
            0xffd9d3c6, 0xff8dbbe0, 0xffe19ba7, 0xff94c8a7},
    };
    static void useTheme(int index) {
        int[] c = THEMES[Math.max(0, Math.min(index, THEMES.length - 1))];
        PAPER = c[0]; INK = c[1]; MUTED = c[2]; LINE = c[3]; ACCENT = c[4]; SELECTED = c[5];
        REVIEWED = c[6]; HOLD = c[7]; PALETTE = new int[]{c[8], c[9], c[10], c[11]};
        DARK = index >= 2;
    }
    static { useTheme(0); }
    static final String SAMPLE_AR = "هٰذَا نَصٌّ تَجْرِيبِيٌّ لِلْقِرَاءَةِ وَالتَّرْجَمَةِ. يُمْكِنُكَ أَنْ تَضَعَ هُنَا فِقْرَةً مِنَ النَّصِّ الَّذِي تَعْمَلُ عَلَيْهِ، ثُمَّ تَكْتُبَ تَرْجَمَتَهَا.";
    static final String SAMPLE_RU = "Это пробный текст для чтения и перевода. Здесь можно разместить абзац из текста, над которым вы работаете, а затем написать его перевод.";

    SharedPreferences prefs;
    EditText russian, sourceEditor;
    TextView arabic, caption, title;
    ScrollView arabicScroll, settings;
    FrameLayout body, page, footer;
    LinearLayout root, workspace, controls, heading;
    Button bottomHold, leftHold, rightHold, lock, sourceButton, settingsButton, noteButton, done, articlesButton;
    TextView service;
    View headerRule;
    int theme;
    boolean showService;
    /** Hold shorter than this is a tap: it pins (or unpins) the original. */
    static final int TAP_MS = 300;
    /** Where the original is held: 0 — button by the arrows, 1/2 — left/right strip, 3 — the header. */
    static final int[] ZONE_ORDER = {0, 3, 1, 2};
    Boolean sourceInBook;
    boolean held, locked, starting = true;
    /** An article is open: no original to hold, paragraphs may be Arabic or Russian. */
    boolean articleOn;
    String panel = "editor";
    int ruOpacity, arOpacity, ruSize, arSize, zone, zoneSize, arFont, ruFont, arColor, ruColor;
    int ruStart, ruEnd, ruScroll, arScroll;
    Typeface naskh, amiri;
    boolean saveFailed;
    android.window.OnBackInvokedCallback panelBack, editBackCallback;
    BookController books;

    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        prefs = getSharedPreferences("editor-v1", MODE_PRIVATE);
        ruOpacity = prefs.getInt("ruOpacity", 12);
        arOpacity = prefs.getInt("arOpacity", 100);
        ruSize = prefs.getInt("ruSize", 20);
        arSize = prefs.getInt("arSize", 27);
        zone = prefs.getInt("zone", 0);
        zoneSize = prefs.getInt("zoneSize", 56);
        arFont = prefs.getInt("arFont", 0);
        ruFont = prefs.getInt("ruFont", 0);
        arColor = prefs.getInt("arColor", 1);
        ruColor = prefs.getInt("ruColor", 0);
        locked = prefs.getBoolean("locked", false);
        theme = prefs.getInt("theme", 0);
        showService = prefs.getBoolean("showService", false);
        useTheme(theme);
        naskh = Typeface.createFromAsset(getAssets(), "NotoNaskhArabic-Regular.ttf");
        amiri = Typeface.createFromAsset(getAssets(), "Amiri-Regular.ttf");
        buildScreen();
        russian.setText(prefs.getString("russian", SAMPLE_RU));
        sourceEditor.setText(prefs.getString("arabic", SAMPLE_AR));
        arabic.setText(sourceEditor.getText().toString());
        ruStart = clamp(prefs.getInt("ruStart", 0), russian.length());
        ruEnd = clamp(prefs.getInt("ruEnd", ruStart), russian.length());
        russian.setSelection(Math.min(ruStart, ruEnd), Math.max(ruStart, ruEnd));
        ruScroll = prefs.getInt("ruScroll", 0);
        arScroll = prefs.getInt("arScroll", 0);
        russian.addTextChangedListener(watcher(() -> {
            if (books != null && books.active) books.edited(); else save(false);
        }));
        sourceEditor.addTextChangedListener(watcher(() -> {
            arabic.setText(sourceEditor.getText().toString());
            save(false);
        }));
        applyAppearance();
        applyZone();
        applyTheme();
        starting = false;
        russian.requestFocus();
        russian.post(() -> {
            russian.scrollTo(0, ruScroll);
            arabicScroll.scrollTo(0, arScroll);
        });
        books = new BookController(this);
    }

    private int clamp(int value, int length) { return Math.max(0, Math.min(value, length)); }
    int dp(float n) { return Math.round(n * getResources().getDisplayMetrics().density); }

    @SuppressLint("ClickableViewAccessibility") // Read-only overlay consumes touches; it has no click action.
    private void buildScreen() {
        root = column();
        root.setBackgroundColor(PAPER);
        root.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets bars = insets.getInsets(
                    WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                int keyboard = insets.getInsets(WindowInsets.Type.ime()).bottom;
                root.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, keyboard));
                return insets;
            });
        }
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().getInsetsController().setSystemBarsAppearance(
                WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS,
                WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
        }

        LinearLayout header = row();
        header.setPadding(dp(2), 0, dp(6), 0);
        // Articles on proofreading in one tap, from anywhere: the list, the last one first, the book.
        articlesButton = button("", "Статьи на вычитку", () -> { if (books != null) books.articles(); });
        icon(articlesButton, R.drawable.ic_articles);
        LinearLayout.LayoutParams articlesParams = new LinearLayout.LayoutParams(dp(48), dp(48));
        articlesParams.rightMargin = dp(4);
        header.addView(articlesButton, articlesParams);
        // Title and the paragraph line under it share one header row.
        heading = new LinearLayout(this) {
            // In the «Заголовок» mode the whole title block holds the original, even over
            // the title's tooltip, which would otherwise take the touch.
            @Override public boolean onInterceptTouchEvent(MotionEvent event) { return zone == 3 && panel.equals("editor") && !articleOn; }
        };
        heading.setOrientation(LinearLayout.VERTICAL);
        heading.setGravity(Gravity.CENTER_VERTICAL);
        title = label("Вычитка", 18, INK);
        title.setSingleLine(true);
        title.setEllipsize(android.text.TextUtils.TruncateAt.END);
        title.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        heading.addView(title, new LinearLayout.LayoutParams(-1, -2));
        caption = label("", 12, MUTED);
        // An Arabic quote in the line (a remark's paragraph) must not turn the whole line right to left.
        caption.setTextDirection(View.TEXT_DIRECTION_LTR);
        caption.setSingleLine(true);
        caption.setEllipsize(android.text.TextUtils.TruncateAt.END);
        heading.addView(caption, new LinearLayout.LayoutParams(-1, -2));
        heading.setOnTouchListener(headerHold());
        heading.setOnClickListener(v -> { if (zone == 3) toggleLock(); });  // TalkBack: no sustained pointer
        header.addView(heading, new LinearLayout.LayoutParams(0, dp(56), 1));
        sourceButton = button("Оригинал", "Оригинал или разделы книги", () -> {
            if (books != null && books.active) books.chapters(); else showPanel("source");
        });
        settingsButton = button("", "Меню вычитки", () -> {
            if (books != null) books.menu(); else showPanel("settings");
        });
        icon(settingsButton, R.drawable.ic_more);
        // Shown when the paragraph has footnotes: opens them in the same field.
        noteButton = button("Сноска", "Открыть сноску этого абзаца", () -> { if (books != null) books.openNote(); });
        noteButton.setVisibility(View.GONE);
        LinearLayout.LayoutParams noteParams = new LinearLayout.LayoutParams(-2, dp(48));
        noteParams.leftMargin = dp(4);
        header.addView(noteButton, noteParams);
        LinearLayout.LayoutParams small = new LinearLayout.LayoutParams(-2, dp(48));
        small.leftMargin = dp(4);
        header.addView(sourceButton, small);
        LinearLayout.LayoutParams menuParams = new LinearLayout.LayoutParams(dp(48), dp(48));
        menuParams.leftMargin = dp(4);
        header.addView(settingsButton, menuParams);
        root.addView(header);
        headerRule = rule();
        root.addView(headerRule, new LinearLayout.LayoutParams(-1, dp(1)));
        sourceMode(false);
        body = new FrameLayout(this);
        root.addView(body, new LinearLayout.LayoutParams(-1, 0, 1));
        workspace = row();
        body.addView(workspace, match());
        leftHold = holdButton("А\nР", "Удерживайте для показа оригинала слева");
        rightHold = holdButton("А\nР", "Удерживайте для показа оригинала справа");
        workspace.addView(leftHold, new LinearLayout.LayoutParams(dp(48), -1));
        page = new FrameLayout(this);
        workspace.addView(page, new LinearLayout.LayoutParams(0, -1, 1));
        workspace.addView(rightHold, new LinearLayout.LayoutParams(dp(48), -1));

        russian = editor(false);
        russian.setId(View.generateViewId());
        russian.setHint("Пишите русский перевод…");
        russian.setContentDescription("Русский перевод");
        // In an article the selection menu offers a remark to the selected words.
        russian.setCustomSelectionActionModeCallback(new android.view.ActionMode.Callback() {
            @Override public boolean onCreateActionMode(android.view.ActionMode mode, android.view.Menu menu) {
                if (books != null && books.article && books.current != null && !books.current.has("remark") && !books.current.has("note"))
                    menu.add(android.view.Menu.NONE, R.id.remark_action, 0, "✎ Замечание");
                return true;
            }
            @Override public boolean onPrepareActionMode(android.view.ActionMode mode, android.view.Menu menu) { return false; }
            @Override public boolean onActionItemClicked(android.view.ActionMode mode, android.view.MenuItem item) {
                if (item.getItemId() != R.id.remark_action || books == null) return false;
                books.remarkTap();
                mode.finish();
                return true;
            }
            @Override public void onDestroyActionMode(android.view.ActionMode mode) { }
        });
        // Service lines (anchors, review marks, headings, a footnote's marker): read-only,
        // on request, always two lines high so moving between paragraphs never shifts the field.
        LinearLayout writing = column();
        service = label("", 12, MUTED);
        service.setTypeface(Typeface.MONOSPACE);
        service.setGravity(Gravity.TOP | Gravity.START);
        service.setLines(2);
        service.setEllipsize(android.text.TextUtils.TruncateAt.END);
        service.setPadding(dp(18), dp(6), dp(18), 0);
        service.setVisibility(View.GONE);
        service.setContentDescription("Служебные строки абзаца");
        service.setOnClickListener(v -> Toast.makeText(this, service.getTag() != null ? service.getTag().toString() : "", Toast.LENGTH_LONG).show());
        writing.addView(service, new LinearLayout.LayoutParams(-1, -2));
        writing.addView(russian, new LinearLayout.LayoutParams(-1, 0, 1));
        page.addView(writing, match());

        arabicScroll = new ScrollView(this);
        arabicScroll.setFocusable(false);
        arabicScroll.setFillViewport(true);
        arabicScroll.setClipToPadding(false);
        arabicScroll.setVisibility(View.INVISIBLE);
        arabic = label("", 27, PALETTE[1]);
        arabic.setGravity(Gravity.TOP | Gravity.START);
        arabic.setTextDirection(View.TEXT_DIRECTION_RTL);
        arabic.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        arabic.setPadding(dp(18), dp(8), dp(18), dp(24));
        arabic.setIncludeFontPadding(true);
        arabic.setLetterSpacing(0);
        arabic.setFocusable(false);
        // Consume touches above the editor: a hidden Russian caret must not jump.
        arabic.setOnTouchListener((v, event) -> true);
        arabicScroll.addView(arabic, new ScrollView.LayoutParams(-1, -2));
        page.addView(arabicScroll, match());

        sourceEditor = editor(true);
        sourceEditor.setId(View.generateViewId());
        sourceEditor.setHint("Вставьте арабский оригинал…");
        sourceEditor.setContentDescription("Редактор арабского оригинала");
        sourceEditor.setBackgroundColor(PAPER);
        sourceEditor.setVisibility(View.GONE);
        body.addView(sourceEditor, match());

        footer = new FrameLayout(this);
        footer.setPadding(dp(8), dp(4), dp(8), dp(4));
        root.addView(footer, new LinearLayout.LayoutParams(-1, dp(64)));
        controls = row();
        footer.addView(controls, match());
        bottomHold = holdButton("Удерживай: оригинал", "Удерживайте для показа оригинала");
        controls.addView(bottomHold, new LinearLayout.LayoutParams(0, -1, 1));
        lock = button("", "Закрепить оригинал", () -> {
            locked = !locked;
            renderPeek();
            save(false);
        });
        LinearLayout.LayoutParams lockParams = new LinearLayout.LayoutParams(dp(56), -1);
        lockParams.leftMargin = dp(6);
        controls.addView(lock, lockParams);
        done = button("К переводу", "Вернуться к переводу", () -> {
            if (books != null && books.toolsVisible) books.closeTools(); else showPanel("editor");
        });
        done.setVisibility(View.GONE);
        footer.addView(done, match());
    }

    private EditText editor(boolean rtl) {
        EditText edit = new EditText(this);
        edit.setGravity(Gravity.TOP | Gravity.START);
        edit.setTextDirection(rtl ? View.TEXT_DIRECTION_RTL : View.TEXT_DIRECTION_LTR);
        edit.setLayoutDirection(rtl ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
        edit.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE
            | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        edit.setImeOptions(EditorInfo.IME_FLAG_NO_EXTRACT_UI | EditorInfo.IME_FLAG_NO_FULLSCREEN);
        edit.setTextLocales(new android.os.LocaleList(new Locale(rtl ? "ar" : "ru")));
        edit.setPadding(dp(18), dp(8), dp(18), dp(24));
        edit.setBackgroundColor(Color.TRANSPARENT);
        edit.setIncludeFontPadding(true);
        edit.setLetterSpacing(0);
        edit.setHorizontallyScrolling(false);
        edit.setVerticalScrollBarEnabled(true);
        edit.setSaveEnabled(false); // Exact strings and cursor are restored from our local draft.
        return edit;
    }

    /** Holding shows the original while the finger stays; a short tap pins or unpins it. */
    @SuppressLint("ClickableViewAccessibility") // Accessible click toggles lock; pointer release ends the hold.
    Button holdButton(String text, String description) {
        Button b = button(text, description, this::toggleLock);  // TalkBack/keyboard: no sustained pointer
        b.setBackground(surface(SELECTED));
        b.setOnTouchListener(new View.OnTouchListener() {
            int activePointer = -1;
            @Override public boolean onTouch(View v, MotionEvent event) {
                switch (event.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        activePointer = event.getPointerId(0);
                        v.getParent().requestDisallowInterceptTouchEvent(true);
                        held = true;
                        v.setPressed(true);
                        renderPeek();
                        return true;
                    case MotionEvent.ACTION_POINTER_UP:
                        if (event.getPointerId(event.getActionIndex()) != activePointer) return true;
                        // The finger that started the peek has been released.
                    case MotionEvent.ACTION_UP:
                    case MotionEvent.ACTION_CANCEL:
                        activePointer = -1;
                        held = false;
                        v.setPressed(false);
                        if (event.getActionMasked() == MotionEvent.ACTION_UP
                            && event.getEventTime() - event.getDownTime() < TAP_MS) toggleLock();
                        else renderPeek();
                        return true;
                    default:
                        return true;
                }
            }
        });
        return b;
    }

    void toggleLock() {
        locked = !locked;
        renderPeek();
        save(false);
    }

    /** Header as the hold zone (setting «Заголовок»): hold to peek, double tap to pin. */
    private View.OnTouchListener headerHold() {
        return new View.OnTouchListener() {
            long lastTap;
            @SuppressLint("ClickableViewAccessibility")
            @Override public boolean onTouch(View v, MotionEvent event) {
                if (zone != 3 || !panel.equals("editor") || articleOn) return false;
                switch (event.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        held = true;
                        renderPeek();
                        return true;
                    case MotionEvent.ACTION_UP:
                        held = false;
                        if (event.getEventTime() - event.getDownTime() < TAP_MS) {
                            if (event.getEventTime() - lastTap < android.view.ViewConfiguration.getDoubleTapTimeout() + TAP_MS) {
                                lastTap = 0;
                                toggleLock();
                                return true;
                            }
                            lastTap = event.getEventTime();
                        }
                        renderPeek();
                        return true;
                    case MotionEvent.ACTION_CANCEL:
                        held = false;
                        renderPeek();
                        return true;
                    default:
                        return true;
                }
            }
        };
    }

    void icon(Button b, int drawable) {
        if (drawable == 0) {
            b.setCompoundDrawables(null, null, null, null);
            b.setPadding(dp(12), dp(6), dp(12), dp(6));
            return;
        }
        android.graphics.drawable.Drawable d = getDrawable(drawable).mutate();
        d.setTint(ACCENT);
        d.setBounds(0, 0, dp(24), dp(24));
        b.setCompoundDrawables(d, null, null, null);
        b.setPadding(dp(12), dp(12), dp(12), dp(12));
    }

    /** In a book the header button lists sections (icon); in the scratch editor it edits the original. */
    void sourceMode(boolean book) {
        if (sourceInBook != null && sourceInBook == book) return;
        sourceInBook = book;
        sourceButton.setText(book ? "" : "Оригинал");
        icon(sourceButton, book ? R.drawable.ic_sections : 0);
        sourceButton.setContentDescription(book ? "Разделы книги" : "Оригинал");
        sourceButton.getLayoutParams().width = book ? dp(48) : -2;
        sourceButton.requestLayout();
    }

    /** In a book the hold control is by the arrows or elsewhere: the bottom row is for the scratch editor and panels. */
    void applyFooter() {
        boolean book = books != null && books.active;
        int visibility = panel.equals("editor") && book ? View.GONE : View.VISIBLE;
        if (footer.getVisibility() != visibility) footer.setVisibility(visibility);
    }

    /** Entering or leaving an article: nothing to hold there, and each paragraph takes its own direction. */
    void articleMode(boolean on) {
        if (articleOn == on) return;
        articleOn = on;
        russian.setTextDirection(on ? View.TEXT_DIRECTION_FIRST_STRONG_LTR : View.TEXT_DIRECTION_LTR);
        applyZone();
    }

    /** Reading an article takes no keyboard; the field (and a remark being written) does. */
    boolean wantsKeyboard() { return books == null || !books.quietReading(); }
    void hideKeyboard() {
        if (Build.VERSION.SDK_INT >= 30 && root.getWindowInsetsController() != null) root.getWindowInsetsController().hide(WindowInsets.Type.ime());
        else ((InputMethodManager) getSystemService(INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(root.getWindowToken(), 0);
    }
    /**
     * 0 — the field takes the whole page (translation, «Править»); 1 — the reader takes it and the
     * keyboard is away; 2 — a remark is being written: the field is a strip under the reader, and
     * the text above stays where it was.
     */
    void readingLayout(int mode, View reader) {
        FrameLayout.LayoutParams field = (FrameLayout.LayoutParams) workspace.getLayoutParams();
        FrameLayout.LayoutParams text = (FrameLayout.LayoutParams) reader.getLayoutParams();
        int strip = dp(112);
        reader.setVisibility(mode == 0 ? View.GONE : View.VISIBLE);
        text.bottomMargin = mode == 2 ? strip : 0;
        reader.setLayoutParams(text);
        field.height = mode == 2 ? strip : -1;
        field.gravity = mode == 2 ? Gravity.BOTTOM : FrameLayout.LayoutParams.UNSPECIFIED_GRAVITY;
        workspace.setLayoutParams(field);
        workspace.setPadding(0, mode == 2 ? dp(1) : 0, 0, 0);
        workspace.setBackgroundColor(mode == 2 ? LINE : Color.TRANSPARENT);
        workspace.setVisibility(mode == 1 ? View.INVISIBLE : View.VISIBLE);
        if (!panel.equals("editor")) return;
        if (mode == 1) hideKeyboard(); else keepKeyboard(russian);
    }
    /** «Назад» from the field of an article returns to reading instead of leaving the app. */
    void editBack(boolean on) {
        if (Build.VERSION.SDK_INT < 33 || on == (editBackCallback != null)) return;
        if (on) {
            editBackCallback = () -> { if (books != null) books.enterReading(); };
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, editBackCallback);
        } else {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(editBackCallback);
            editBackCallback = null;
        }
    }

    void renderPeek() {
        boolean visible = (held || locked) && panel.equals("editor") && !articleOn;
        arabicScroll.setVisibility(visible ? View.VISIBLE : View.INVISIBLE);
        arabic.setAlpha(arOpacity / 100f);
        russian.setAlpha(visible ? ruOpacity / 100f : 1f);
        android.graphics.drawable.Drawable lockIcon = getDrawable(locked ? R.drawable.ic_lock_closed : R.drawable.ic_lock_open).mutate();
        lockIcon.setTint(ACCENT);
        lockIcon.setBounds(0, 0, dp(24), dp(24));
        lock.setCompoundDrawables(lockIcon, null, null, null);
        lock.setPadding(dp(16), dp(6), dp(16), dp(6));
        lock.setContentDescription(locked ? "Открепить оригинал" : "Закрепить оригинал");
        lock.setBackground(surface(locked ? SELECTED : PAPER));
        if (panel.equals("source")) caption.setText("Вставьте свой арабский текст");
        else if (panel.equals("settings")) caption.setText("Видимость, шрифты и зона удержания");
        // A list keeps the line its own panel wrote (a lost window focus must not replace it).
        else if (!panel.equals("list")) caption.setText(saveFailed ? "Не удалось сохранить · скопируйте текст"
            : visible ? "Оригинал виден · пишем перевод"
            : "Перевод · автосохранение на телефоне");
        applyFooter();
        if (books != null) books.decorate();
    }

    /** Recolours what stays on screen; panels and lists take the colours when they are built. */
    void applyTheme() {
        root.setBackgroundColor(PAPER);
        getWindow().getDecorView().setBackgroundColor(PAPER);
        title.setTextColor(INK);
        caption.setTextColor(MUTED);
        service.setTextColor(MUTED);
        headerRule.setBackgroundColor(LINE);
        sourceEditor.setBackgroundColor(PAPER);
        russian.setHintTextColor(MUTED);
        sourceEditor.setHintTextColor(MUTED);
        russian.setHighlightColor((ACCENT & 0x00ffffff) | 0x55000000);
        if (Build.VERSION.SDK_INT >= 29) {
            // An editor keeps the cursor drawable it first drew with: recolour that same one.
            for (EditText e : new EditText[]{russian, sourceEditor}) {
                if (!(e.getTextCursorDrawable() instanceof GradientDrawable) || e.getTag(R.id.cursor_tag) == null) {
                    GradientDrawable cursor = new GradientDrawable();
                    cursor.setSize(dp(2), 0);
                    e.setTextCursorDrawable(cursor);
                    e.setTag(R.id.cursor_tag, cursor);
                }
                ((GradientDrawable) e.getTag(R.id.cursor_tag)).setColor(INK);
                e.invalidate();
            }
        }
        for (Button b : new Button[]{sourceButton, settingsButton, noteButton, done, lock, articlesButton}) {
            b.setBackground(surface(PAPER));
            b.setTextColor(ACCENT);
        }
        for (Button b : new Button[]{bottomHold, leftHold, rightHold}) {
            b.setBackground(surface(SELECTED));
            b.setTextColor(ACCENT);
        }
        icon(settingsButton, R.drawable.ic_more);
        icon(articlesButton, R.drawable.ic_articles);
        if (sourceInBook != null && sourceInBook) icon(sourceButton, R.drawable.ic_sections);
        if (Build.VERSION.SDK_INT >= 30) {
            int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            getWindow().getInsetsController().setSystemBarsAppearance(DARK ? 0 : light, light);
        }
        if (books != null) books.applyTheme();
        applyAppearance();
    }

    /** Service lines of the current paragraph, or null to hide the strip. Long review hashes are shortened. */
    void serviceText(String text) {
        boolean visible = text != null && showService && panel.equals("editor");
        if (visible) {
            String shown = text.replaceAll("(vychitka-reviewed(?: s\\d+)? [a-f0-9]{8})[a-f0-9]+", "$1…");
            if (!shown.equals(service.getText().toString())) service.setText(shown);
            service.setTag(text);
        }
        int visibility = visible ? View.VISIBLE : View.GONE;
        if (service.getVisibility() != visibility) service.setVisibility(visibility);
    }

    void applyAppearance() {
        russian.setTextSize(ruSize);
        russian.setTypeface(ruFont == 0 ? Typeface.SERIF : Typeface.SANS_SERIF);
        russian.setTextColor(PALETTE[ruColor]);
        russian.setLineSpacing(0, 1.4f);
        for (TextView v : new TextView[]{arabic, sourceEditor}) {
            v.setTypeface(arFont == 0 ? naskh : amiri);
            v.setTextSize(arSize);
            v.setTextColor(PALETTE[arColor]);
            v.setLineSpacing(0, 1.5f);
        }
        if (books != null) books.restyle();
        renderPeek();
    }

    void applyZone() {
        held = false;
        leftHold.setVisibility(zone == 1 && !articleOn ? View.VISIBLE : View.GONE);
        rightHold.setVisibility(zone == 2 && !articleOn ? View.VISIBLE : View.GONE);
        leftHold.getLayoutParams().width = dp(zoneSize);
        rightHold.getLayoutParams().width = dp(zoneSize);
        // Footer keeps its geometry even when the hold zone moves to a side.
        bottomHold.setVisibility(zone == 0 ? View.VISIBLE : View.INVISIBLE);
        footer.getLayoutParams().height = dp(zone == 0 ? zoneSize + 8 : 64);
        heading.setClickable(zone == 3 && !articleOn);
        heading.setContentDescription(zone == 3 && !articleOn ? "Заголовок: удерживайте — виден оригинал, двойное касание закрепляет" : null);
        workspace.requestLayout();
        footer.requestLayout();
        renderPeek();
    }

    void showPanel(String next) {
        if (books != null) books.clearList();
        // Already in the editor: no new focus, selection or keyboard request.
        if (next.equals("editor") && panel.equals("editor")) { renderPeek(); return; }
        held = false;
        if (panel.equals("editor")) {
            ruStart = russian.getSelectionStart();
            ruEnd = russian.getSelectionEnd();
            ruScroll = russian.getScrollY();
            arScroll = arabicScroll.getScrollY();
        }
        panel = next;
        if (Build.VERSION.SDK_INT >= 33) {
            if (panelBack != null) getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(panelBack);
            panelBack = null;
            if (!next.equals("editor")) {
                panelBack = () -> { if (books != null && books.toolsVisible) books.closeTools(); else showPanel("editor"); };
                getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, panelBack);
            }
        }
        if (settings != null) { body.removeView(settings); settings = null; }
        sourceEditor.setVisibility(next.equals("source") ? View.VISIBLE : View.GONE);
        controls.setVisibility(next.equals("editor") ? View.VISIBLE : View.GONE);
        done.setVisibility(next.equals("editor") ? View.GONE : View.VISIBLE);
        done.setText(articleOn ? "К статье" : "К переводу");
        title.setText(next.equals("settings") ? "Настройки" : next.equals("source") ? "Оригинал" : "Вычитка");
        sourceButton.setVisibility(next.equals("editor") ? View.VISIBLE : View.GONE);
        settingsButton.setVisibility(next.equals("editor") ? View.VISIBLE : View.GONE);
        articlesButton.setVisibility(next.equals("editor") ? View.VISIBLE : View.GONE);
        // Without the button on the left the title keeps its usual margin.
        ((View) heading.getParent()).setPadding(dp(next.equals("editor") ? 2 : 14), 0, dp(6), 0);
        if (next.equals("settings")) buildSettings();
        else if (next.equals("source")) keepKeyboard(sourceEditor);
        else if (!wantsKeyboard()) hideKeyboard();
        else {
            russian.requestFocus();
            russian.setSelection(clamp(Math.min(ruStart, ruEnd), russian.length()),
                clamp(Math.max(ruStart, ruEnd), russian.length()));
            keepKeyboard(russian);
            russian.post(() -> russian.scrollTo(0, ruScroll));
            arabicScroll.post(() -> arabicScroll.scrollTo(0, arScroll));
        }
        renderPeek();
        save(false);
    }

    private interface Change { void set(int value); }

    private void buildSettings() {
        settings = new ScrollView(this);
        settings.setBackgroundColor(PAPER);
        settings.setFocusable(false);
        LinearLayout list = column();
        list.setPadding(dp(16), dp(4), dp(16), dp(16));
        settings.addView(list);
        body.addView(settings, match());
        section(list, "Тема");
        choices(list, THEME_NAMES, theme, v -> {
            theme = v; useTheme(v); applyTheme();
            // The open settings take the new colours too.
            body.removeView(settings); buildSettings();
        });
        section(list, "Служебные строки");
        choices(list, new String[]{"Скрыть", "Показать"}, showService ? 1 : 0, v -> {
            showService = v == 1;
            if (books != null) books.decorate();
        });
        section(list, "Когда виден оригинал");
        slider(list, "Видимость русского", ruOpacity, 0, 100, "%", v -> { ruOpacity = v; renderPeek(); });
        slider(list, "Видимость арабского", arOpacity, 0, 100, "%", v -> { arOpacity = v; renderPeek(); });
        section(list, "Где удерживать оригинал");
        int selected = 0;
        for (int i = 0; i < ZONE_ORDER.length; i++) if (ZONE_ORDER[i] == zone) selected = i;
        choices(list, new String[]{"Кнопка у стрелок", "Заголовок", "Полоса слева", "Полоса справа"}, selected,
            v -> { zone = ZONE_ORDER[v]; applyZone(); });
        TextView how = label("Пока держите — виден оригинал. Короткое нажатие на кнопку или полосу закрепляет его, "
            + "на заголовке — двойное касание. Без открытой книги кнопка — в нижнем ряду.", 13, MUTED);
        how.setPadding(0, dp(4), 0, dp(4));
        list.addView(how);
        slider(list, "Ширина полосы", zoneSize, 48, 88, "", v -> { zoneSize = v; applyZone(); });
        section(list, "Арабский текст");
        slider(list, "Размер арабского", arSize, 20, 40, "", v -> { arSize = v; applyAppearance(); });
        choices(list, new String[]{"Насх", "Амири"}, arFont, v -> { arFont = v; applyAppearance(); });
        choices(list, new String[]{"Чёрный", "Синий", "Вишня", "Зелёный"}, arColor,
            v -> { arColor = v; applyAppearance(); });
        section(list, "Русский текст");
        slider(list, "Размер русского", ruSize, 16, 32, "", v -> { ruSize = v; applyAppearance(); });
        choices(list, new String[]{"Книжный", "Простой"}, ruFont, v -> { ruFont = v; applyAppearance(); });
        choices(list, new String[]{"Чёрный", "Синий", "Вишня", "Зелёный"}, ruColor,
            v -> { ruColor = v; applyAppearance(); });
        section(list, "Текст для опыта");
        Button copy = button("Скопировать перевод", "Скопировать весь русский перевод", () -> {
            ClipboardManager cb = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
            cb.setPrimaryClip(ClipData.newPlainText("Перевод", russian.getText().toString()));
            Toast.makeText(this, "Перевод скопирован", Toast.LENGTH_SHORT).show();
        });
        list.addView(copy, new LinearLayout.LayoutParams(-1, dp(48)));
        TextView note = label("Без открытой книги здесь черновик одной пары абзацев: он хранится только в этом приложении. "
            + "Книги открываются через «Меню».", 13, MUTED);
        note.setPadding(0, dp(14), 0, dp(8));
        list.addView(note);
    }

    private void section(LinearLayout list, String text) {
        TextView heading = label(text, 16, INK);
        heading.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        heading.setPadding(0, dp(14), 0, dp(8));
        list.addView(heading);
    }

    private void slider(LinearLayout list, String name, int value, int min, int max, String unit, Change change) {
        TextView valueLabel = label(name + " · " + value + unit, 14, MUTED);
        list.addView(valueLabel);
        SeekBar seek = new SeekBar(this);
        seek.setMax(max - min);
        seek.setProgress(value - min);
        seek.setContentDescription(name);
        seek.setFocusableInTouchMode(false);
        list.addView(seek, new LinearLayout.LayoutParams(-1, dp(48)));
        seek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            public void onProgressChanged(SeekBar bar, int progress, boolean fromUser) {
                if (!fromUser) return;
                int n = progress + min;
                valueLabel.setText(String.format(new Locale("ru"), "%s · %d%s", name, n, unit));
                change.set(n);
                save(false);
            }
            public void onStartTrackingTouch(SeekBar bar) { }
            public void onStopTrackingTouch(SeekBar bar) { }
        });
    }

    private void choices(LinearLayout list, String[] names, int selected, Change change) {
        // Two columns keep Russian labels legible on small phones and at large font scales.
        Button[] buttons = new Button[names.length];
        LinearLayout line = null;
        for (int i = 0; i < names.length; i++) {
            if (i % 2 == 0) {
                line = row();
                list.addView(line, new LinearLayout.LayoutParams(-1, -2));
            }
            final int index = i;
            Button b = button(names[i], names[i], () -> {
                change.set(index);
                for (int j = 0; j < buttons.length; j++) {
                    buttons[j].setBackground(surface(j == index ? SELECTED : PAPER));
                    buttons[j].setSelected(j == index);
                }
                save(false);
            });
            b.setBackground(surface(i == selected ? SELECTED : PAPER));
            b.setSelected(i == selected);
            buttons[i] = b;
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, -2, 1);
            p.setMargins(0, dp(3), dp(6), dp(3));
            line.addView(b, p);
        }
    }

    void keepKeyboard(EditText target) {
        target.requestFocus();
        target.post(() -> {
            if (!hasWindowFocus()) return;
            if (Build.VERSION.SDK_INT >= 30 && target.getWindowInsetsController() != null)
                target.getWindowInsetsController().show(WindowInsets.Type.ime());
            else ((InputMethodManager) getSystemService(INPUT_METHOD_SERVICE))
                .showSoftInput(target, InputMethodManager.SHOW_IMPLICIT);
        });
    }

    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && russian != null && (books == null || !books.toolsVisible) && wantsKeyboard()) keepKeyboard(panel.equals("source") ? sourceEditor : russian);
        if (!hasFocus && russian != null) { held = false; renderPeek(); }
    }

    @Override protected void onResume() {
        super.onResume();
        // A recreated Activity can reuse an already focused window and receive no new
        // window-focus transition. Request input on entry as well as on focus changes.
        if (russian != null && (books == null || !books.toolsVisible) && wantsKeyboard()) root.post(() -> keepKeyboard(panel.equals("source") ? sourceEditor : russian));
        if (books != null) books.resume();
    }

    @SuppressLint("GestureBackNavigation") // Legacy API 26–32 only; API 33+ uses panelBack above.
    @Override public void onBackPressed() {
        if (books != null && books.toolsVisible) books.closeTools();
        else if (!panel.equals("editor")) showPanel("editor");
        else if (books != null && books.article && !books.reading) books.enterReading();
        else super.onBackPressed();
    }

    @Override protected void onPause() {
        held = false;
        renderPeek();
        save(true);
        if (books != null) books.pause();
        super.onPause();
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, android.content.Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == CoreHost.PICK && books != null) books.core.activityResult(resultCode,data);
    }

    @Override protected void onDestroy() {
        if (books != null) books.destroy();
        super.onDestroy();
    }

    @Override protected void onSaveInstanceState(Bundle outState) {
        save(true);
        super.onSaveInstanceState(outState);
    }

    void save(boolean flush) {
        if (starting) return;
        SharedPreferences.Editor e = prefs.edit();
        if (books == null || !books.active) e.putString("russian", russian.getText().toString())
            .putString("arabic", sourceEditor.getText().toString())
            .putInt("ruStart", russian.getSelectionStart()).putInt("ruEnd", russian.getSelectionEnd())
            .putInt("ruScroll", russian.getScrollY()).putInt("arScroll", arabicScroll.getScrollY());
        e.putInt("ruOpacity", ruOpacity).putInt("arOpacity", arOpacity)
            .putInt("ruSize", ruSize).putInt("arSize", arSize)
            .putInt("zone", zone).putInt("zoneSize", zoneSize)
            .putInt("arFont", arFont).putInt("ruFont", ruFont)
            .putInt("arColor", arColor).putInt("ruColor", ruColor).putBoolean("locked", locked)
            .putInt("theme", theme).putBoolean("showService", showService);
        if (flush) { saveFailed = !e.commit(); if (saveFailed) renderPeek(); }
        else e.apply();
    }

    private TextWatcher watcher(Runnable changed) {
        return new TextWatcher() {
            public void beforeTextChanged(CharSequence s, int start, int count, int after) { }
            public void onTextChanged(CharSequence s, int start, int before, int count) { }
            public void afterTextChanged(Editable e) { changed.run(); }
        };
    }

    LinearLayout column() {
        LinearLayout v = new LinearLayout(this); v.setOrientation(LinearLayout.VERTICAL); return v;
    }
    LinearLayout row() {
        LinearLayout v = new LinearLayout(this); v.setOrientation(LinearLayout.HORIZONTAL);
        v.setGravity(Gravity.CENTER_VERTICAL); return v;
    }
    FrameLayout.LayoutParams match() { return new FrameLayout.LayoutParams(-1, -1); }
    private View rule() { View v = new View(this); v.setBackgroundColor(LINE); return v; }
    TextView label(String text, int size, int color) {
        TextView t = new TextView(this); t.setText(text); t.setTextSize(size); t.setTextColor(color);
        t.setGravity(Gravity.CENTER_VERTICAL); return t;
    }
    GradientDrawable surfaceOf(int color) { return surface(color); }
    private GradientDrawable surface(int color) {
        GradientDrawable d = new GradientDrawable(); d.setColor(color);
        d.setCornerRadius(dp(8)); d.setStroke(dp(1), LINE); return d;
    }
    Button button(String text, String description, Runnable action) {
        Button b = new Button(this); b.setText(text); b.setContentDescription(description);
        b.setTextSize(13); b.setTextColor(ACCENT); b.setAllCaps(false);
        b.setMinHeight(dp(48)); b.setMinimumHeight(dp(48)); b.setMinWidth(0); b.setMinimumWidth(0);
        b.setPadding(dp(12), dp(6), dp(12), dp(6));
        b.setBackgroundTintList(null); b.setBackground(surface(PAPER)); b.setStateListAnimator(null);
        b.setFocusableInTouchMode(false);
        b.setOnClickListener(v -> action.run());
        return b;
    }
}
