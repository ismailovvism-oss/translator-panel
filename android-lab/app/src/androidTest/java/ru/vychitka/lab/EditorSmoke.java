package ru.vychitka.lab;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.graphics.Bitmap;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowInsets;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;
import android.widget.EditText;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/** Runs only against a disposable emulator; never clears a user's real draft. */
public class EditorSmoke extends Instrumentation {
    MainActivity a;
    int assertions;
    long downTime;
    String suite, phase, file;

    @Override public void onCreate(Bundle args) {
        super.onCreate(args);
        suite=args!=null?args.getString("suite"):null; phase=args!=null?args.getString("phase"):null;
        file=args!=null?args.getString("file"):null;
        start();
    }

    @Override public void onStart() {
        if("books".equals(suite)){new BookSmoke(this).run();return;}
        if("flow".equals(suite)){new FlowSmoke(this).run();return;}
        if("upgrade".equals(suite)){new UpgradeSmoke(this).run(phase);return;}
        if("notes".equals(suite)){new NotesSmoke(this).run();return;}
        if("sync".equals(suite)){new SyncSmoke(this).run();return;}
        if("article".equals(suite)){new ArticleSmoke(this).run();return;}
        if("large".equals(suite)){new ArticleLarge(this).run();return;}
        Bundle result = new Bundle();
        try {
            getTargetContext().getSharedPreferences("editor-v1", 0).edit().clear().commit();
            launch();
            waitKeyboard();
            main(() -> {
                check(a.russian.hasFocus(), "Russian focus on launch");
                check(a.arabicScroll.getVisibility() == View.INVISIBLE, "Original initially hidden");
                check(a.russian.getText().toString().equals(MainActivity.SAMPLE_RU), "Sample Russian");
                a.russian.setSelection(10);
            });
            screenshot("01-editor");
            final EditText editor = a.russian;
            final int[] geometry = new int[4];
            main(() -> { a.page.getLocationOnScreen(geometry); geometry[2] = a.page.getWidth(); geometry[3] = a.page.getHeight(); });
            pointer(a.bottomHold, MotionEvent.ACTION_DOWN);
            main(() -> {
                check(a.held, "Hold detected");
                check(a.arabicScroll.getVisibility() == View.VISIBLE, "Original appears while held");
                check(a.russian.hasFocus(), "Hold retains Russian focus");
                check(a.russian.getSelectionStart() == 10, "Hold retains caret");
                check(a.russian.getAlpha() == 0.12f, "Russian dims");
                check(a.russian == editor, "Same native editor");
                int[] now = new int[4]; a.page.getLocationOnScreen(now);
                now[2] = a.page.getWidth(); now[3] = a.page.getHeight();
                check(Arrays.equals(now, geometry), "Showing original does not move workspace");
            });
            checkKeyboard("hold");
            screenshot("02-original");
            pointer(a.bottomHold, MotionEvent.ACTION_UP);
            main(() -> {
                check(!a.held && a.arabicScroll.getVisibility() == View.INVISIBLE, "Release hides original");
                check(a.russian.getSelectionStart() == 10, "Release retains caret");
            });
            pointer(a.bottomHold, MotionEvent.ACTION_DOWN);
            pointer(a.bottomHold, MotionEvent.ACTION_CANCEL);
            main(() -> check(!a.held, "Cancelled gesture never leaves peek stuck"));
            tap(a.lock);
            main(() -> check(a.locked && a.russian.hasFocus(), "Lock keeps input in Russian"));
            checkKeyboard("lock");
            main(() -> {
                InputConnection ic = a.russian.onCreateInputConnection(new EditorInfo());
                ic.setComposingText("тест", 1);
                ic.commitText("ТЕСТ", 1);
                check(a.russian.getText().toString().contains("ТЕСТ"), "IME composition and commit while locked");
                check(a.sourceEditor.getText().toString().equals(MainActivity.SAMPLE_AR), "Typing never changes Arabic");
                a.russian.onTextContextMenuItem(android.R.id.undo);
                check(!a.russian.getText().toString().contains("ТЕСТ"), "Native undo survives peeking");
            });
            tap(a.lock);
            tap(a.settingsButton);
            main(() -> a.showPanel("settings"));
            checkKeyboard("settings");
            main(() -> check(a.russian.hasFocus(), "Settings retain native editor focus"));
            screenshot("03-settings");
            main(() -> { a.ruOpacity = 0; a.arOpacity = 85; a.arFont = 1; a.applyAppearance(); });
            tap(a.done);
            main(() -> {
                check(a.russian == editor, "Settings do not recreate editor");
                check(a.russian.getAlpha() == 1, "Russian fully readable when no peek");
            });
            String original = "  بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ\n\nالنَّصُّ — ١٢٣ (ABC)\n";
            byte[] originalBytes = original.getBytes(StandardCharsets.UTF_8);
            tap(a.sourceButton);
            main(() -> { a.sourceEditor.setText(original); check(a.sourceEditor.hasFocus(), "Source setup editable"); });
            checkKeyboard("source editing");
            tap(a.done);
            main(() -> {
                check(Arrays.equals(a.arabic.getText().toString().getBytes(StandardCharsets.UTF_8), originalBytes),
                    "Arabic, whitespace, diacritics and mixed direction preserved byte for byte");
                a.russian.setSelection(4, 12);
            });
            for (int side = 1; side <= 2; side++) {
                int current = side;
                main(() -> { a.zone = current; a.applyZone(); });
                waitForIdleSync();
                View zone = side == 1 ? a.leftHold : a.rightHold;
                pointer(zone, MotionEvent.ACTION_DOWN);
                main(() -> check(a.held && a.russian.hasFocus(), "Side zone hold with Russian focus"));
                SystemClock.sleep(MainActivity.TAP_MS + 150);
                pointer(zone, MotionEvent.ACTION_UP);
                main(() -> check(!a.locked, "A hold on the strip does not pin"));
                checkKeyboard("side zone");
                tap(zone);
                main(() -> check(a.locked && a.arabicScroll.getVisibility() == View.VISIBLE, "A tap on the strip pins the original"));
                tap(zone);
                main(() -> check(!a.locked, "A second tap unpins it"));
            }
            main(() -> {
                a.zone = 0; a.applyZone();
                a.sourceEditor.setText((MainActivity.SAMPLE_AR + "\n\n").repeat(20));
                a.locked = true; a.renderPeek();
            });
            waitForIdleSync();
            int oldY = a.arabicScroll.getScrollY();
            swipe(a.arabicScroll);
            main(() -> {
                check(a.arabicScroll.getScrollY() > oldY, "Long Arabic can scroll");
                check(a.russian.getSelectionStart() == 4 && a.russian.getSelectionEnd() == 12,
                    "Scrolling Arabic preserves Russian selection");
                check(a.russian.hasFocus(), "Scrolling keeps input focus");
                a.sourceEditor.setText(original);
                a.locked = false; a.ruOpacity = 12; a.arOpacity = 100; a.arFont = 0;
                a.applyAppearance();
                a.russian.setText("Мой пробный перевод.\n\nВторая строка.");
                a.russian.setSelection(4);
                a.save(true);
                a.finish();
            });
            launch();
            waitKeyboard();
            main(() -> {
                check(a.russian.getText().toString().equals("Мой пробный перевод.\n\nВторая строка."), "Draft survives restart");
                check(a.russian.getSelectionStart() == 4, "Caret survives restart");
                check(Arrays.equals(a.sourceEditor.getText().toString().getBytes(StandardCharsets.UTF_8), originalBytes),
                    "Arabic survives restart exactly");
            });
            main(() -> {
                a.ruOpacity = 23; a.arOpacity = 78; a.arFont = 1;
                a.zone = 2; a.zoneSize = 64; a.applyAppearance(); a.applyZone();
                a.held = true; a.renderPeek();
            });
            ActivityMonitor monitor = addMonitor(MainActivity.class.getName(), null, false);
            MainActivity beforeRecreation = a;
            main(() -> a.recreate());
            Activity recreated = waitForMonitorWithTimeout(monitor, 5000);
            removeMonitor(monitor);
            check(recreated instanceof MainActivity, "Activity recreated");
            check(recreated != beforeRecreation, "Recreation produced a new instance");
            a = (MainActivity) recreated;
            waitKeyboard();
            main(() -> {
                check(a.ruOpacity == 23 && a.arOpacity == 78 && a.arFont == 1, "Presentation settings survive recreation");
                check(a.zone == 2 && a.zoneSize == 64, "Touch zone survives recreation");
                check(!a.held, "Temporary hold never survives recreation");
                check(a.russian.getSelectionStart() == 4, "Recreation retains cursor");
                check(Arrays.equals(a.arabic.getText().toString().getBytes(StandardCharsets.UTF_8), originalBytes),
                    "Recreation retains Arabic exactly");
            });
            tap(a.settingsButton);
            sendKeyDownUpSync(KeyEvent.KEYCODE_BACK);
            waitForIdleSync();
            if (!a.panel.equals("editor")) {
                // Some IMEs consume the first system Back to dismiss themselves.
                sendKeyDownUpSync(KeyEvent.KEYCODE_BACK);
                waitForIdleSync();
            }
            main(() -> check(a.panel.equals("editor") && !a.isFinishing(), "System Back returns from settings"));
            waitKeyboard();
            // Leave only demo content on this disposable emulator for a clean preview.
            main(() -> {
                a.ruOpacity = 12; a.arOpacity = 100; a.arFont = 0;
                a.zone = 0; a.zoneSize = 56; a.applyAppearance(); a.applyZone();
                a.russian.setText(MainActivity.SAMPLE_RU); a.russian.setSelection(0);
                a.sourceEditor.setText(MainActivity.SAMPLE_AR); a.save(true);
            });
            result.putString("stream", "\nPASS: " + assertions + " checks; real IME, gestures, geometry, native undo, Arabic, persistence.\n");
            finish(Activity.RESULT_OK, result);
        } catch (Throwable e) {
            result.putString("stream", "\nFAIL after " + assertions + " checks: " + e + "\n" + android.util.Log.getStackTraceString(e));
            finish(Activity.RESULT_CANCELED, result);
        }
    }

    void launch() {
        Intent intent = new Intent(getTargetContext(), MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        a = (MainActivity) startActivitySync(intent);
        waitForIdleSync();
    }
    void main(Runnable r) { runOnMainSync(r); waitForIdleSync(); }
    void check(boolean ok, String what) { if (!ok) throw new AssertionError(what); assertions++; }
    void checkKeyboard(String stage) {
        main(() -> check(a.root.getRootWindowInsets().isVisible(WindowInsets.Type.ime())
            && a.root.getRootWindowInsets().getInsets(WindowInsets.Type.ime()).bottom > a.dp(100),
            "Keyboard visible with actual height: " + stage));
    }
    void waitKeyboard() {
        for (int i = 0; i < 50; i++) {
            final boolean[] visible = {false};
            main(() -> visible[0] = a.root.getRootWindowInsets().isVisible(WindowInsets.Type.ime())
                && a.root.getRootWindowInsets().getInsets(WindowInsets.Type.ime()).bottom > a.dp(100));
            if (visible[0]) { SystemClock.sleep(300); waitForIdleSync(); return; }
            SystemClock.sleep(100);
        }
        throw new AssertionError("Keyboard did not open: windowFocus=" + a.hasWindowFocus()
            + ", editorFocus=" + a.russian.hasFocus() + ", destroyed=" + a.isDestroyed());
    }
    void pointer(View view, int action) {
        int[] p = new int[2];
        main(() -> { view.getLocationOnScreen(p); p[0] += view.getWidth()/2; p[1] += view.getHeight()/2; });
        if (action == MotionEvent.ACTION_DOWN) downTime = SystemClock.uptimeMillis();
        MotionEvent event = MotionEvent.obtain(downTime, SystemClock.uptimeMillis(), action, p[0], p[1], 0);
        sendPointerSync(event); event.recycle(); waitForIdleSync();
    }
    void tap(View view) { pointer(view, MotionEvent.ACTION_DOWN); pointer(view, MotionEvent.ACTION_UP); }
    void swipe(View view) {
        int[] p = new int[2]; main(() -> view.getLocationOnScreen(p));
        float x = p[0] + view.getWidth()/2f, y = p[1] + view.getHeight()*0.8f;
        long start = SystemClock.uptimeMillis();
        for (int i = 0; i <= 12; i++) {
            int action = i == 0 ? MotionEvent.ACTION_DOWN : i == 12 ? MotionEvent.ACTION_UP : MotionEvent.ACTION_MOVE;
            MotionEvent e = MotionEvent.obtain(start, SystemClock.uptimeMillis(), action, x, y - i*view.getHeight()*0.05f, 0);
            sendPointerSync(e); e.recycle(); SystemClock.sleep(20);
        }
        waitForIdleSync(); SystemClock.sleep(350);
    }
    void screenshot(String name) throws Exception {
        SystemClock.sleep(200);
        Bitmap bitmap = getUiAutomation().takeScreenshot();
        File f = new File(getTargetContext().getExternalFilesDir(null), name + ".png");
        try (FileOutputStream out = new FileOutputStream(f)) { bitmap.compress(Bitmap.CompressFormat.PNG, 100, out); }
        bitmap.recycle();
    }
}
