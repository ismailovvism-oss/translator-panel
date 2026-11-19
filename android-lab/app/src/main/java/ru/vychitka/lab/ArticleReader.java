package ru.vychitka.lab;

import android.annotation.SuppressLint;
import android.graphics.Typeface;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.BackgroundColorSpan;
import android.text.style.ForegroundColorSpan;
import android.text.style.QuoteSpan;
import android.text.style.RelativeSizeSpan;
import android.text.style.StyleSpan;
import android.text.style.SuperscriptSpan;
import android.text.style.TypefaceSpan;
import android.text.style.UnderlineSpan;
import android.view.ActionMode;
import android.view.GestureDetector;
import android.view.Menu;
import android.view.MenuItem;
import android.view.MotionEvent;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The whole article as one scrolling text: reading without a keyboard. A tap picks a
 * paragraph (the buttons below act on it), a long press selects words for a remark to them.
 * Remarks and their answers stand as cards under their paragraphs. The text shown is the
 * article's own Markdown with the marks taken off; nothing here writes to the article.
 */
final class ArticleReader {
    private static final Pattern HEAD = Pattern.compile("^\\s{0,3}#{1,6}\\s+");
    private static final Pattern FENCE = Pattern.compile("^\\s*(```|~~~)");
    private static final Pattern TABLE = Pattern.compile("^[^\\n]*\\|[^\\n]*\\n\\s*\\|?\\s*:?-+:?\\s*(\\|\\s*:?-+:?\\s*)*\\|?\\s*(\\n|$)");
    private static final Pattern QUOTE = Pattern.compile("(?m)^[ \\t]{0,3}>[ \\t]?");
    private static final Pattern CALLOUT = Pattern.compile("^\\[!([^\\]\\n]+)\\][+-]?[ \\t]*([^\\n]*)");
    private static final Pattern BULLET = Pattern.compile("(?m)^([ \\t]*)[-*+][ \\t]+(\\[[ xX]\\][ \\t]+)?");
    private static final Pattern WIKI = Pattern.compile("\\[\\[(?:[^\\]|\\n]*\\|)?([^\\]\\n]+)\\]\\]");
    private static final Pattern LINK = Pattern.compile("\\[([^\\]\\n]+)\\]\\([^)\\n]+\\)");
    private static final Pattern NOTE = Pattern.compile("\\[\\^([^\\]\\s]+)\\]");
    private static final Pattern BOLD = Pattern.compile("\\*\\*(?!\\s)(.+?)(?<!\\s)\\*\\*|__(?!\\s)(.+?)(?<!\\s)__");
    private static final Pattern ITALIC = Pattern.compile("(?<![*\\w])\\*(?![\\s*])(.+?)(?<![\\s*])\\*(?![*\\w])|(?<![_\\w])_(?![\\s_])(.+?)(?<![\\s_])_(?![_\\w])");
    private static final Pattern MARK = Pattern.compile("==\\??(.+?)==");
    private static final Pattern UNDER = Pattern.compile("<u>(.+?)</u>");
    private static final Pattern CODE = Pattern.compile("`([^`\\n]+)`");

    final MainActivity a;
    final BookController books;
    final ScrollView scroll;
    final LinearLayout column;
    /** Paragraphs by key, in the order of the article. */
    final Map<String, TextView> blocks = new LinkedHashMap<>();
    /** The version of the text shown, and the one being fetched. */
    int rev = -1, loading = -1;
    String selected = "";

    ArticleReader(MainActivity activity, BookController controller) {
        a = activity; books = controller;
        scroll = new ScrollView(a);
        scroll.setFillViewport(true);
        scroll.setFocusable(false);
        column = a.column();
        column.setPadding(0, a.dp(6), 0, 0);
        scroll.addView(column, new ScrollView.LayoutParams(-1, -2));
        scroll.setVisibility(View.GONE);
    }

    /** Draws the article again; the place on screen is kept unless a jump was asked for. */
    void build(JSONObject data, JSONObject remarks, String current, boolean jump) {
        String anchor = top();
        int offset = anchor != null && blocks.get(anchor) != null ? scroll.getScrollY() - blocks.get(anchor).getTop() : 0;
        column.removeAllViews(); blocks.clear();
        scroll.setBackgroundColor(MainActivity.PAPER);
        rev = data.optInt("rev", -1); loading = -1;
        JSONArray units = data.optJSONArray("units"), notes = data.optJSONArray("notes");
        JSONArray list = remarks != null ? remarks.optJSONArray("list") : null;
        for (int i = 0; units != null && i < units.length(); i++) {
            JSONObject unit = units.optJSONObject(i); String key = unit.optString("key");
            TextView view = block(unit);
            column.addView(view, new LinearLayout.LayoutParams(-1, -2)); blocks.put(key, view);
            for (int k = 0; list != null && k < list.length(); k++)
                if (key.equals(list.optJSONObject(k).optString("unit"))) inset(books.card(column, list.optJSONObject(k), key));
        }
        boolean general = false;
        for (int k = 0; list != null && k < list.length(); k++) {
            if (!list.optJSONObject(k).optString("unit").isEmpty()) continue;
            if (!general) { section("Общие замечания"); general = true; }
            inset(books.card(column, list.optJSONObject(k), null));
        }
        if (notes != null && notes.length() > 0) section("Сноски");
        for (int i = 0; notes != null && i < notes.length(); i++) column.addView(footnote(notes.optJSONObject(i)), new LinearLayout.LayoutParams(-1, -2));
        if (blocks.isEmpty()) section("В статье пока нет текста");
        // Room to bring the last paragraphs above the remark field and the keyboard.
        column.addView(new View(a), new LinearLayout.LayoutParams(-1, a.dp(160)));
        selected = ""; select(current);
        final String keep = anchor; final int by = offset;
        scroll.post(() -> {
            if (jump || keep == null || blocks.get(keep) == null) show(current, true);
            else scroll.scrollTo(0, Math.max(0, blocks.get(keep).getTop() + by));
        });
    }

    /** The first paragraph that is still on screen: the reading place. */
    String top() {
        int y = scroll.getScrollY();
        for (Map.Entry<String, TextView> entry : blocks.entrySet()) if (entry.getValue().getBottom() > y) return entry.getKey();
        return null;
    }
    /** Marks the paragraph the buttons below act on. */
    void select(String key) {
        if (key == null || key.equals(selected)) return;
        TextView before = blocks.get(selected), now = blocks.get(key);
        if (before != null) before.setBackgroundColor(0);
        if (now != null) now.setBackgroundColor(MainActivity.SELECTED);
        selected = key;
    }
    /** Brings the paragraph into view: to the top on a jump, otherwise only as far as needed. */
    void show(String key, boolean toTop) {
        TextView view = blocks.get(key);
        if (view == null) return;
        int y = scroll.getScrollY(), height = scroll.getHeight();
        if (toTop) scroll.scrollTo(0, Math.max(0, view.getTop() - a.dp(8)));
        else if (view.getBottom() > y + height) scroll.smoothScrollTo(0, view.getBottom() - height + a.dp(8));
        else if (view.getTop() < y) scroll.smoothScrollTo(0, Math.max(0, view.getTop() - a.dp(8)));
    }
    /** Words selected in the picked paragraph (a long press), or nothing. */
    String selection() {
        TextView view = blocks.get(selected);
        if (view == null) return "";
        int from = view.getSelectionStart(), to = view.getSelectionEnd();
        return from >= 0 && to > from ? view.getText().subSequence(from, to).toString() : "";
    }

    @SuppressLint("ClickableViewAccessibility") // The tap is also the accessible click below; selection needs the touches.
    private TextView block(JSONObject unit) {
        String key = unit.optString("key"), raw = unit.optString("text");
        int head = unit.optInt("head");
        TextView view = new TextView(a);
        boolean plain = FENCE.matcher(raw).find() || TABLE.matcher(raw).find();
        CharSequence text = plain ? raw : render(raw, head, unit.optBoolean("item"));
        boolean arabic = arabicFirst(text);
        view.setText(text);
        view.setTextIsSelectable(true);
        view.setTextSize((arabic ? a.arSize : a.ruSize) * (head == 1 ? 1.35f : head == 2 ? 1.2f : head > 2 ? 1.08f : plain ? 0.8f : 1f));
        view.setTypeface(plain ? Typeface.MONOSPACE : arabic ? (a.arFont == 0 ? a.naskh : a.amiri) : a.ruFont == 0 ? Typeface.SERIF : Typeface.SANS_SERIF,
            head > 0 ? Typeface.BOLD : Typeface.NORMAL);
        view.setTextColor(MainActivity.PALETTE[arabic ? a.arColor : a.ruColor]);
        view.setLineSpacing(0, arabic ? 1.5f : 1.4f);
        view.setTextDirection(View.TEXT_DIRECTION_FIRST_STRONG_LTR);
        view.setHighlightColor((MainActivity.ACCENT & 0x00ffffff) | 0x55000000);
        view.setPadding(a.dp(18), a.dp(head > 0 ? 14 : 5), a.dp(18), a.dp(5));
        view.setContentDescription(null);
        GestureDetector taps = new GestureDetector(a, new GestureDetector.SimpleOnGestureListener() {
            @Override public boolean onSingleTapUp(MotionEvent event) { books.readerTap(key); return false; }
        });
        view.setOnTouchListener((v, event) -> { taps.onTouchEvent(event); return false; });
        view.setOnClickListener(v -> books.readerTap(key));
        view.setCustomSelectionActionModeCallback(new ActionMode.Callback() {
            @Override public boolean onCreateActionMode(ActionMode mode, Menu menu) { menu.add(Menu.NONE, R.id.remark_action, 0, "✎ Замечание"); return true; }
            @Override public boolean onPrepareActionMode(ActionMode mode, Menu menu) { return false; }
            @Override public boolean onActionItemClicked(ActionMode mode, MenuItem item) {
                if (item.getItemId() != R.id.remark_action) return false;
                int from = view.getSelectionStart(), to = view.getSelectionEnd();
                String words = from >= 0 && to > from ? view.getText().subSequence(from, to).toString() : "";
                mode.finish();
                books.readerWords(key, words);
                return true;
            }
            @Override public void onDestroyActionMode(ActionMode mode) { }
        });
        return view;
    }
    private void section(String name) {
        TextView label = a.label(name, 13, MainActivity.MUTED);
        label.setPadding(a.dp(18), a.dp(22), a.dp(18), a.dp(6));
        column.addView(label, new LinearLayout.LayoutParams(-1, -2));
    }
    private TextView footnote(JSONObject note) {
        String id = note.optString("id");
        SpannableStringBuilder text = new SpannableStringBuilder(id + "  " + note.optString("text"));
        text.setSpan(new ForegroundColorSpan(MainActivity.ACCENT), 0, id.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        TextView view = new TextView(a);
        view.setText(text);
        view.setTextSize(a.ruSize * 0.85f);
        view.setTextColor(MainActivity.PALETTE[a.ruColor]);
        view.setLineSpacing(0, 1.35f);
        view.setTextDirection(View.TEXT_DIRECTION_FIRST_STRONG_LTR);
        view.setPadding(a.dp(18), a.dp(6), a.dp(18), a.dp(6));
        view.setMinHeight(a.dp(48));
        view.setContentDescription("Сноска " + id + ": " + note.optString("text") + ". Нажмите, чтобы править");
        view.setOnClickListener(v -> books.readerFootnote(id));
        return view;
    }
    private void inset(View card) {
        LinearLayout.LayoutParams params = (LinearLayout.LayoutParams) card.getLayoutParams();
        params.leftMargin = a.dp(14); params.rightMargin = a.dp(14); params.topMargin = a.dp(2);
        card.setLayoutParams(params);
    }

    /** Markdown of one paragraph as readable text: marks become looks, words stay the same. */
    private CharSequence render(String raw, int head, boolean item) {
        String text = raw;
        boolean quote = QUOTE.matcher(text).lookingAt();
        String title = null;
        if (head > 0) text = HEAD.matcher(text).replaceFirst("");
        if (quote) {
            text = QUOTE.matcher(text).replaceAll("");
            Matcher callout = CALLOUT.matcher(text);
            if (callout.find()) { title = callout.group(2).isEmpty() ? callout.group(1) : callout.group(2); text = title + text.substring(callout.end()); }
        }
        text = BULLET.matcher(text).replaceAll("$1•  ");
        SpannableStringBuilder out = new SpannableStringBuilder(text);
        if (title != null) out.setSpan(new StyleSpan(Typeface.BOLD), 0, title.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        swap(out, WIKI); swap(out, LINK, new UnderlineSpan());
        for (Matcher m = NOTE.matcher(out); m.find(); m = NOTE.matcher(out)) {
            String id = m.group(1); int at = m.start();
            out.replace(at, m.end(), id);
            out.setSpan(new SuperscriptSpan(), at, at + id.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            out.setSpan(new RelativeSizeSpan(0.7f), at, at + id.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            out.setSpan(new ForegroundColorSpan(MainActivity.ACCENT), at, at + id.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        }
        swap(out, CODE, new TypefaceSpan("monospace"));
        swap(out, BOLD, new StyleSpan(Typeface.BOLD));
        swap(out, ITALIC, new StyleSpan(Typeface.ITALIC));
        swap(out, MARK, new BackgroundColorSpan(MainActivity.SELECTED));
        swap(out, UNDER, new UnderlineSpan());
        if (quote) out.setSpan(new QuoteSpan(MainActivity.ACCENT), 0, out.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        return out;
    }
    /** Replaces every match by its inner text and gives that text a copy of the look. */
    private static void swap(SpannableStringBuilder out, Pattern pattern, Object... looks) {
        int from = 0;
        for (Matcher m = pattern.matcher(out); from <= out.length() && m.find(from); m = pattern.matcher(out)) {
            String inner = m.group(1) != null ? m.group(1) : m.groupCount() > 1 && m.group(2) != null ? m.group(2) : "";
            int at = m.start();
            out.replace(at, m.end(), inner);
            for (Object look : looks) out.setSpan(copy(look), at, at + inner.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            from = at + inner.length();
        }
    }
    private static Object copy(Object look) {
        if (look instanceof StyleSpan) return new StyleSpan(((StyleSpan) look).getStyle());
        if (look instanceof BackgroundColorSpan) return new BackgroundColorSpan(((BackgroundColorSpan) look).getBackgroundColor());
        if (look instanceof TypefaceSpan) return new TypefaceSpan("monospace");
        return new UnderlineSpan();
    }
    private static boolean arabicFirst(CharSequence text) {
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (Character.isLetter(c)) return c >= 0x0600 && c <= 0x08ff || c >= 0xfb50 && c <= 0xfeff;
        }
        return false;
    }
}
