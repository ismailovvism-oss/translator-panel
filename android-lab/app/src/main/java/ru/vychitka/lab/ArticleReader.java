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
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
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

    /** An HTML comment (`<!-- из: … -->`, a service note of the author): not shown when reading. */
    private static final Pattern COMMENT = Pattern.compile("<!--[\\s\\S]*?-->\\n?");
    /** New paragraphs drawn per slice when a long article opens: the screen never stops for long. */
    private static final int SLICE = 25;

    final MainActivity a;
    final BookController books;
    final ScrollView scroll;
    final LinearLayout column;
    /** Paragraphs by key, in the order of the article. */
    final Map<String, TextView> blocks = new LinkedHashMap<>();
    /** Drawn paragraphs by their text: drawing again takes the unchanged ones as they are. */
    private final Map<String, ArrayDeque<TextView>> drawn = new HashMap<>();
    /** The same for footnotes: the ones on the page, and the ones to take while drawing. */
    private final List<TextView> notesShown = new ArrayList<>();
    private final Map<String, ArrayDeque<TextView>> notesDrawn = new HashMap<>();
    /** The version of the text shown, and the one being fetched. */
    int rev = -1, loading = -1;
    /** Each drawing has its number; a newer one stops the slices of an older one. */
    int pass;
    /** Slices of a long article are still being added below. */
    boolean filling;
    /** Paragraph views made so far: a slice is this many new ones. */
    private int created;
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

    /** Looks have changed (font, size, theme): every paragraph is drawn anew. */
    void forget() { drawn.clear(); notesDrawn.clear(); notesShown.clear(); blocks.clear(); column.removeAllViews(); selected = ""; }

    /**
     * Draws the article again; the place on screen is kept unless a jump was asked for.
     * Unchanged paragraphs keep their views, so after a remark only the changed ones are drawn.
     * A long article seen for the first time goes on the page in slices from the top; the page
     * shows once the place to read is there.
     */
    void build(JSONObject data, JSONObject remarks, String current, boolean jump) {
        long began = android.os.SystemClock.uptimeMillis();
        try { draw(data, remarks, current, jump); }
        finally { buildMs = android.os.SystemClock.uptimeMillis() - began; }
    }
    /** How long the last drawing held the screen (without the layout after it); tests print it. */
    long buildMs;
    private void draw(JSONObject data, JSONObject remarks, String current, boolean jump) {
        // The reading place: the first paragraph on screen and how far it is scrolled past.
        TextView anchor = topView();
        final int offset = anchor != null ? scroll.getScrollY() - anchor.getTop() : 0;
        final String anchorKey = anchor != null ? (String) anchor.getTag() : null;
        drawn.clear();
        for (TextView view : blocks.values()) {
            ArrayDeque<TextView> same = drawn.get(sig(view));
            if (same == null) drawn.put(sig(view), same = new ArrayDeque<>());
            same.add(view);
        }
        TextView picked = blocks.get(selected);
        if (picked != null) picked.setBackground(null);
        blocks.clear();
        // Footnotes are kept the same way, by their text.
        notesDrawn.clear();
        for (TextView view : notesShown) {
            ArrayDeque<TextView> same = notesDrawn.get(sig(view));
            if (same == null) notesDrawn.put(sig(view), same = new ArrayDeque<>());
            same.add(view);
        }
        notesShown.clear();
        scroll.setBackgroundColor(MainActivity.PAPER);
        rev = data.optInt("rev", -1); loading = -1;
        final JSONArray units = data.optJSONArray("units"), notes = data.optJSONArray("notes");
        JSONArray list = remarks != null ? remarks.optJSONArray("list") : null;
        final Map<String, List<JSONObject>> cards = new HashMap<>();
        final List<JSONObject> general = new ArrayList<>();
        for (int k = 0; list != null && k < list.length(); k++) {
            JSONObject item = list.optJSONObject(k); String unit = item.optString("unit");
            if (unit.isEmpty()) { general.add(item); continue; }
            List<JSONObject> mine = cards.get(unit);
            if (mine == null) cards.put(unit, mine = new ArrayList<>());
            mine.add(item);
        }
        final int count = units != null ? units.length() : 0;
        int fresh = 0;
        for (int i = 0; i < count; i++) if (!drawn.containsKey(sig(units.optJSONObject(i)))) fresh++;
        final boolean slices = fresh > SLICE * 3;
        // The paragraph to show: the picked one on a jump, otherwise the one that was on top.
        final String place = jump || anchorKey == null ? current : null;
        final int my = ++pass;
        selected = "";
        if (!slices) {
            // All at once, and in place: views that stay are not taken off the page and put back
            // (for thousands of paragraphs that alone stopped the screen for a second).
            List<View> want = new ArrayList<>();
            for (int i = 0; i < count; i++) {
                JSONObject unit = units.optJSONObject(i);
                want.add(paragraph(unit));
                List<JSONObject> mine = cards.get(unit.optString("key"));
                if (mine != null) for (JSONObject item : mine) want.add(card(item, unit.optString("key")));
            }
            tail(want, general, notes);
            place(want);
            drawn.clear(); notesDrawn.clear(); filling = false;
            select(current);
            column.setVisibility(View.VISIBLE);
            position(place, anchor, anchorKey, offset);
            return;
        }
        column.removeAllViews();
        column.setVisibility(View.INVISIBLE);
        Runnable[] step = new Runnable[1];
        final int[] at = {0};
        step[0] = () -> {
            if (my != pass) return;
            for (int until = created + SLICE; at[0] < count && created < until; ) {
                JSONObject unit = units.optJSONObject(at[0]++); String key = unit.optString("key");
                column.addView(paragraph(unit));
                List<JSONObject> mine = cards.get(key);
                if (mine != null) for (JSONObject item : mine) column.addView(card(item, key));
                if (key.equals(current)) select(current);
            }
            // Once the place to read is on the page, the page shows; the rest goes on below.
            boolean placed = place != null ? blocks.containsKey(place) : anchor != null && anchor.getParent() != null || blocks.containsKey(anchorKey);
            if (at[0] < count) {
                filling = true;
                if (column.getVisibility() != View.VISIBLE && placed) { column.setVisibility(View.VISIBLE); position(place, anchor, anchorKey, offset); }
                scroll.post(step[0]);
                return;
            }
            filling = false;
            List<View> end = new ArrayList<>();
            tail(end, general, notes);
            for (View view : end) column.addView(view);
            drawn.clear(); notesDrawn.clear();
            select(current);
            if (column.getVisibility() != View.VISIBLE) { column.setVisibility(View.VISIBLE); position(place, anchor, anchorKey, offset); }
        };
        step[0].run();
    }
    /** The view of one paragraph: the one already drawn for this text, or a new one. */
    private TextView paragraph(JSONObject unit) {
        String key = unit.optString("key");
        ArrayDeque<TextView> same = drawn.get(sig(unit));
        TextView view = same != null ? same.poll() : null;
        if (view == null) view = block(unit);
        view.setTag(key);
        blocks.put(key, view);
        return view;
    }
    /** A remark card, made apart from the page and put on it by the caller. */
    private View card(JSONObject item, String key) {
        LinearLayout holder = new LinearLayout(a);
        View card = books.card(holder, item, key);
        holder.removeView(card);
        inset(card);
        return card;
    }
    /** What follows the text: general remarks, footnotes, room under the last paragraph. */
    private void tail(List<View> out, List<JSONObject> general, JSONArray notes) {
        if (!general.isEmpty()) out.add(section("Общие замечания"));
        for (JSONObject item : general) out.add(card(item, null));
        if (notes != null && notes.length() > 0) out.add(section("Сноски"));
        for (int i = 0; notes != null && i < notes.length(); i++) out.add(footnote(notes.optJSONObject(i)));
        if (blocks.isEmpty()) out.add(section("В статье пока нет текста"));
        // Room to bring the last paragraphs above the remark field and the keyboard.
        View room = new View(a);
        room.setLayoutParams(new LinearLayout.LayoutParams(-1, a.dp(160)));
        out.add(room);
    }
    /** Makes the page hold exactly these views in this order, touching only what changed. */
    private void place(List<View> want) {
        java.util.Set<View> keep = java.util.Collections.newSetFromMap(new java.util.IdentityHashMap<>());
        keep.addAll(want);
        for (int i = column.getChildCount() - 1; i >= 0; i--) if (!keep.contains(column.getChildAt(i))) column.removeViewAt(i);
        for (int i = 0; i < want.size(); i++) {
            View view = want.get(i);
            if (i < column.getChildCount() && column.getChildAt(i) == view) continue;
            if (view.getParent() != null) ((android.view.ViewGroup) view.getParent()).removeView(view);
            column.addView(view, i);
        }
        while (column.getChildCount() > want.size()) column.removeViewAt(column.getChildCount() - 1);
    }
    /** Brings back the reading place after the page was drawn (after its layout). */
    private void position(String place, TextView anchor, String anchorKey, int offset) {
        scroll.post(() -> {
            if (place != null) { show(place, true); return; }
            TextView view = anchor != null && anchor.getParent() == column ? anchor : blocks.get(anchorKey);
            if (view != null) scroll.scrollTo(0, Math.max(0, view.getTop() + offset));
        });
    }
    // The look of a paragraph follows from its text alone (a heading is a heading by its «#»), so the
    // text itself is the key: no copy of thousands of paragraphs is made on every drawing.
    private static String sig(JSONObject unit) { return unit.optString("text"); }
    private static String sig(TextView view) { return (String) view.getTag(R.id.reader_sig); }

    /** The first paragraph that is still on screen: the reading place. */
    String top() { TextView view = topView(); return view != null ? (String) view.getTag() : null; }
    private TextView topView() {
        int y = scroll.getScrollY();
        for (TextView view : blocks.values()) if (view.getVisibility() == View.VISIBLE && view.getBottom() > y) return view;
        return null;
    }
    /** Marks the paragraph the buttons below act on. */
    void select(String key) {
        if (key == null || key.equals(selected)) return;
        TextView before = blocks.get(selected), now = blocks.get(key);
        if (before != null) before.setBackground(null);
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
        String raw = unit.optString("text");
        int head = unit.optInt("head");
        TextView view = new TextView(a);
        created++;
        view.setLayoutParams(new LinearLayout.LayoutParams(-1, -2));
        view.setTag(R.id.reader_sig, sig(unit));
        boolean plain = FENCE.matcher(raw).find() || TABLE.matcher(raw).find();
        CharSequence text = plain ? raw : render(COMMENT.matcher(raw).replaceAll(""), head, unit.optBoolean("item"));
        // Only a service comment: the paragraph stays in the article (and in editing), not on the page.
        if (!plain && text.toString().trim().isEmpty() && raw.contains("<!--")) view.setVisibility(View.GONE);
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
        // The key is read at the moment of the tap: a kept view may stand at another place now.
        GestureDetector taps = new GestureDetector(a, new GestureDetector.SimpleOnGestureListener() {
            @Override public boolean onSingleTapUp(MotionEvent event) { books.readerTap((String) view.getTag()); return false; }
        });
        view.setOnTouchListener((v, event) -> { taps.onTouchEvent(event); return false; });
        view.setOnClickListener(v -> books.readerTap((String) view.getTag()));
        view.setCustomSelectionActionModeCallback(new ActionMode.Callback() {
            @Override public boolean onCreateActionMode(ActionMode mode, Menu menu) { menu.add(Menu.NONE, R.id.remark_action, 0, "✎ Замечание"); return true; }
            @Override public boolean onPrepareActionMode(ActionMode mode, Menu menu) { return false; }
            @Override public boolean onActionItemClicked(ActionMode mode, MenuItem item) {
                if (item.getItemId() != R.id.remark_action) return false;
                int from = view.getSelectionStart(), to = view.getSelectionEnd();
                String words = from >= 0 && to > from ? view.getText().subSequence(from, to).toString() : "";
                mode.finish();
                books.readerWords((String) view.getTag(), words);
                return true;
            }
            @Override public void onDestroyActionMode(ActionMode mode) { }
        });
        return view;
    }
    private TextView section(String name) {
        TextView label = a.label(name, 13, MainActivity.MUTED);
        label.setPadding(a.dp(18), a.dp(22), a.dp(18), a.dp(6));
        label.setLayoutParams(new LinearLayout.LayoutParams(-1, -2));
        return label;
    }
    private TextView footnote(JSONObject note) {
        String id = note.optString("id"), sig = id + "\n" + note.optString("text");
        ArrayDeque<TextView> same = notesDrawn.get(sig);
        TextView kept = same != null ? same.poll() : null;
        if (kept != null) { notesShown.add(kept); return kept; }
        SpannableStringBuilder text = new SpannableStringBuilder(id + "  " + note.optString("text"));
        text.setSpan(new ForegroundColorSpan(MainActivity.ACCENT), 0, id.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        TextView view = new TextView(a);
        view.setTag(R.id.reader_sig, sig);
        notesShown.add(view);
        view.setLayoutParams(new LinearLayout.LayoutParams(-1, -2));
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
