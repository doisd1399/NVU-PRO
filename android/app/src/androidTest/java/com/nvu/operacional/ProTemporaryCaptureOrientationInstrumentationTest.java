package com.nvu.operacional;

import android.app.Instrumentation;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.media.Image;
import android.media.ImageReader;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.util.DisplayMetrics;
import android.util.Log;
import android.view.WindowManager;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

/**
 * Isolated Android QA only (emulator, QA package, no GTO, no production data).
 *
 * Reproduces the driver's report of the temporary bubble on the GTO result screen ("A tela de
 * conclusão não foi confirmada"): NVU is left upright in the background, the temporary capture is
 * authorized there (real MediaProjection, real AUTO_MIRROR virtual display of ProOverlayProbeService),
 * then a lying "simulator" in another process shows the driver's real result screen. The receipt is
 * then read through the same service path (beginReceiptCapture / requestFreshFrame /
 * realignRotatedFrame), the same frame decoding, crops, ML Kit recognizer and acceptance rules as
 * SimpleAutomationService.
 */
@RunWith(AndroidJUnit4.class)
public class ProTemporaryCaptureOrientationInstrumentationTest {
    private static final String TAG = "NVU_PRO_QA";
    private static final String KEY = "global-truck";
    private static final long EXPECTED_CENTS = 249600L; // R$ 2.496,00 on the driver's screen
    /** Shell-owned, so the frames outlive the uninstall done by the connected test task. */
    private static final String EVIDENCE_DIR = "/data/local/tmp/nvu-qa";
    /** Frames read per case, one per kick, like the capture's bounded OCR attempts. */
    private static final int FRAMES_PER_CASE = 6;
    private final Instrumentation inst = InstrumentationRegistry.getInstrumentation();
    private Context ctx;

    @Before public void setUp() throws Exception {
        ctx = inst.getTargetContext();
        assertTrue("Only the isolated QA application may run these tests", ctx.getPackageName().endsWith(".qa"));
        shell("cmd appops set " + ctx.getPackageName() + " PROJECT_MEDIA allow");
        shell("cmd appops set " + ctx.getPackageName() + " SYSTEM_ALERT_WINDOW allow");
        // The "Viewing full screen" first-use hint of immersive mode would dim and cover the result.
        shell("settings put secure immersive_mode_confirmations confirmed");
        // A slow emulator can raise "isn't responding" dialogs of system apps over the result.
        shell("settings put global hide_error_dialogs 1");
        shell("mkdir -p " + EVIDENCE_DIR);
        stopSession();
    }

    @After public void tearDown() throws Exception {
        ProOverlayProbeService.useCapturedContentSize = true;
        ProOverlayProbeService.rebindAfterResize = true;
        stopSession();
        shell("cmd appops set " + ctx.getPackageName() + " PROJECT_MEDIA default");
        showHost();
    }

    /**
     * Before the fix: sizing from display metrics alone, every frame used as it comes. Diagnostic: it
     * records what that path reads (frames, letterbox, OCR) without presuming the outcome.
     */
    @Test public void legacySizingIsRecorded() throws Exception {
        ProOverlayProbeService.rebindAfterResize = false;
        Outcome outcome = run("legacy", false, false);
        assertTrue("Frames must be read: " + outcome, outcome.framesSeen.get() > 0 && outcome.frameWidth > 0);
    }

    /**
     * The driver's own result screen, read straight by the production crops, recognizer and rules:
     * whatever the projection does, these pixels must be confirmed as R$ 2.496,00.
     */
    @Test public void driverResultScreenIsConfirmedByTheProductionReader() throws Exception {
        Bitmap screen;
        try (java.io.InputStream in = inst.getContext().getAssets().open("gto-result-2712x1220.png")) {
            screen = android.graphics.BitmapFactory.decodeStream(in);
        }
        TextRecognizer recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        try {
            Attempt attempt = readLikeTheService(recognizer, screen);
            boolean semantic = SimpleAutomationService.isLikelyResultReceiptText(KEY, attempt.evidence);
            String detail = "semantic=" + semantic + " cents=" + attempt.cents
                + " bonus=" + GtoResultOcrConsensusPolicy.rewardedBonusEvidence(attempt.reads)
                + " ocr=[" + attempt.evidence.replace('\n', '|') + "]";
            Log.i(TAG, "driverResultScreen " + detail);
            assertTrue("CONCLUIDO + VALOR A RECEBER must be read: " + detail, semantic);
            assertEquals("R$ 2.496,00 must be confirmed: " + detail, Long.valueOf(EXPECTED_CENTS), attempt.cents);
            assertNull("No bonus: " + detail, GtoResultOcrConsensusPolicy.rewardedBonusEvidence(attempt.reads));
        } finally {
            recognizer.close();
            screen.recycle();
        }
    }

    /**
     * The driver's payment dialog: GTO shows "Voce recebeu R$ 29.419,00 / OK" after "Receber", and the
     * bubble tapped on it used to end with "A tela de conclusão não foi confirmada" (the driver's own
     * frame, with that very message on top). Read by the production crops, recognizer and rules, it
     * must now be confirmed as R$ 29.419,00, with no bonus and no conflicting value.
     */
    @Test public void driverPaymentDialogIsConfirmedByTheProductionReader() throws Exception {
        Bitmap screen;
        try (java.io.InputStream in = inst.getContext().getAssets().open("gto-payment-2712x1220.png")) {
            screen = android.graphics.BitmapFactory.decodeStream(in);
        }
        TextRecognizer recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        try {
            Attempt attempt = readLikeTheService(recognizer, screen);
            boolean semantic = SimpleAutomationService.isLikelyResultReceiptText(KEY, attempt.evidence);
            String detail = "semantic=" + semantic + " cents=" + attempt.cents
                + " bonus=" + GtoResultOcrConsensusPolicy.rewardedBonusEvidence(attempt.reads)
                + " mismatch=" + GtoResultOcrConsensusPolicy.gtoPaymentMismatch(attempt.evidence)
                + " ocr=[" + attempt.evidence.replace('\n', '|') + "]";
            Log.i(TAG, "driverPaymentDialog " + detail);
            assertTrue("The payment dialog must count as the result screen: " + detail, semantic);
            assertEquals("R$ 29.419,00 must be confirmed: " + detail, Long.valueOf(2941900L), attempt.cents);
            assertNull("No bonus: " + detail, GtoResultOcrConsensusPolicy.rewardedBonusEvidence(attempt.reads));
            assertNull("No conflicting value: " + detail, GtoResultOcrConsensusPolicy.gtoPaymentMismatch(attempt.evidence));
        } finally {
            recognizer.close();
            screen.recycle();
        }
    }

    /** Fix, Android 14+: the reader takes Android's own captured-content size. */
    @Test public void reportedContentSizeReadsTheLyingResultAndConfirmsIt() throws Exception {
        assertTrue("The captured-content size is reported from Android 14 on", Build.VERSION.SDK_INT >= 34);
        Outcome outcome = run("reported", true, false);
        assertResultConfirmed(outcome);
        assertFalse("No letterboxed frame once Android's size is used: " + outcome, outcome.letterboxSeen);
    }

    /** Fix, any Android: with metrics only, a letterboxed frame is detected and the reader realigned. */
    @Test public void letterboxedFrameIsRealignedAndTheResultConfirmed() throws Exception {
        Outcome outcome = run("realigned", false, true);
        if (outcome.letterboxSeen) assertTrue("A letterboxed frame must be realigned: " + outcome, outcome.realigns >= 1);
        assertResultConfirmed(outcome);
    }

    private void assertResultConfirmed(Outcome outcome) {
        assertTrue("Reader must lie down like the simulator: " + outcome, outcome.frameWidth > outcome.frameHeight);
        assertTrue("CONCLUIDO + VALOR A RECEBER must be read: " + outcome, outcome.semanticReady);
        assertEquals("R$ 2.496,00 must be confirmed: " + outcome, Long.valueOf(EXPECTED_CENTS), outcome.amountCents);
        assertNull("The visible 'Dobrar valor (ADS)' button is not a consumed bonus: " + outcome, outcome.bonusEvidence);
    }

    private Outcome run(String name, boolean useReportedSize, boolean realign) throws Exception {
        ProOverlayProbeService.useCapturedContentSize = useReportedSize;
        Outcome outcome = new Outcome(name);

        // 1. NVU open and upright.
        showHost();
        waitFor("host upright", 10000, () -> QaPortraitHostActivity.resumed && QaPortraitHostActivity.current != null
            && QaPortraitHostActivity.current.getWindow().getDecorView().getHeight()
                > QaPortraitHostActivity.current.getWindow().getDecorView().getWidth());

        // 2. The driver starts the temporary bubble there (real consent path, granted by appops on the emulator).
        QaPortraitHostActivity host = QaPortraitHostActivity.current;
        inst.runOnMainSync(() -> host.startActivity(new Intent(host, ProOverlayProbeActivity.class)
            .putExtra(ProOverlayProbeActivity.EXTRA_ALLOW_PERSISTENT_OVERLAY, true)));
        waitFor("temporary capture session", 20000, ProOverlayProbeService::isActive);
        waitFor("host back in front", 10000, () -> QaPortraitHostActivity.resumed);

        // 3. The simulator comes to the front, lying down, in another process.
        CountDownLatch drawn = new CountDownLatch(1);
        int[] gameSize = new int[2];
        BroadcastReceiver receiver = new BroadcastReceiver() {
            @Override public void onReceive(Context context, Intent intent) {
                int w = intent.getIntExtra("width", 0), h = intent.getIntExtra("height", 0);
                if (w > h) { gameSize[0] = w; gameSize[1] = h; drawn.countDown(); }
            }
        };
        IntentFilter filter = new IntentFilter(FakeLandscapeGameActivity.ACTION_DRAWN);
        if (Build.VERSION.SDK_INT >= 33) ctx.registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED);
        else ctx.registerReceiver(receiver, filter);
        try {
            Intent game = new Intent().setClassName(inst.getContext().getPackageName(),
                    FakeLandscapeGameActivity.class.getName())
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
            inst.runOnMainSync(() -> host.startActivity(game));
            assertTrue("Lying simulator never drew", drawn.await(20, TimeUnit.SECONDS));
        } finally {
            ctx.unregisterReceiver(receiver);
        }
        SystemClock.sleep(1500); // rotation and the projection's resize report settle
        dismissNotRespondingDialogs();
        outcome.gameWidth = gameSize[0];
        outcome.gameHeight = gameSize[1];

        // What NVU's process believes now (the source of the old reader size).
        DisplayMetrics metrics = new DisplayMetrics();
        ((WindowManager) ctx.getSystemService(Context.WINDOW_SERVICE)).getDefaultDisplay().getRealMetrics(metrics);
        outcome.staleMetricsWidth = metrics.widthPixels;
        outcome.staleMetricsHeight = metrics.heightPixels;

        // 4. Finish pressed: read the receipt from the shared temporary display.
        Sink sink = new Sink(realign, outcome);
        try {
            assertTrue("Receipt reader not attached", ProOverlayProbeService.beginReceiptCapture(sink));
            long deadline = SystemClock.elapsedRealtime() + 20000;
            while (!sink.collected.await(700, TimeUnit.MILLISECONDS)) {
                if (SystemClock.elapsedRealtime() >= deadline) break;
                // Static screens send no new frame on their own: same kick the capture retry uses.
                dismissNotRespondingDialogs();
                ProOverlayProbeService.requestFreshFrame(sink);
            }
        } finally {
            ProOverlayProbeService.endReceiptCapture(sink);
            sink.close();
        }
        // What the screen itself shows at the end, next to what the capture read.
        shell("screencap -p " + EVIDENCE_DIR + "/" + name + "-screen.png");
        List<Bitmap> frames;
        synchronized (sink.frames) { frames = new ArrayList<>(sink.frames); }
        assertFalse("No usable frame within 20 s: " + outcome, frames.isEmpty());

        // One OCR attempt per frame, evidence merged across attempts, exactly like handleOcrEvidence.
        TextRecognizer recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        try {
            String merged = "";
            for (int i = 0; i < frames.size(); i++) {
                Bitmap frame = frames.get(i);
                boolean letterbox = SimpleAutomationService.isRotatedLetterbox(frame);
                saveEvidence(name + "-" + i, frame);
                Attempt attempt = readLikeTheService(recognizer, frame);
                merged = GtoResultOcrConsensusPolicy.mergeEvidence(merged, attempt.evidence);
                outcome.reads.addAll(attempt.reads);
                boolean semantic = SimpleAutomationService.isLikelyResultReceiptText(KEY, merged);
                Log.i(TAG, "temporaryCaptureFrame case=" + name + " i=" + i + " size=" + frame.getWidth() + "x"
                    + frame.getHeight() + " letterbox=" + letterbox + " black=" + blackFraction(frame) + " cents=" + attempt.cents
                    + " semanticSoFar=" + semantic + " ocr=[" + attempt.evidence.replace('\n', '|') + "]");
                outcome.frameWidth = frame.getWidth();
                outcome.frameHeight = frame.getHeight();
                if (attempt.cents != null && semantic && outcome.amountCents == null) {
                    outcome.amountCents = attempt.cents;
                    outcome.confirmedAt = i;
                }
                frame.recycle();
            }
            outcome.semanticReady = SimpleAutomationService.isLikelyResultReceiptText(KEY, merged);
            outcome.bonusEvidence = GtoResultOcrConsensusPolicy.rewardedBonusEvidence(outcome.reads);
            outcome.evidence = merged.replace('\n', '|');
        } finally {
            recognizer.close();
        }
        Log.i(TAG, "temporaryCaptureOrientation " + outcome);
        return outcome;
    }

    /** Share of near-black pixels (sampled): a mirror left at the old scale fills most of the frame with black. */
    private static String blackFraction(Bitmap frame) {
        int step = Math.max(1, Math.min(frame.getWidth(), frame.getHeight()) / 120), black = 0, total = 0;
        for (int y = 0; y < frame.getHeight(); y += step) for (int x = 0; x < frame.getWidth(); x += step) {
            int c = frame.getPixel(x, y);
            if (Math.max(Math.max((c >> 16) & 255, (c >> 8) & 255), c & 255) <= 16) black++;
            total++;
        }
        return String.format(java.util.Locale.ROOT, "%.2f", total == 0 ? 0f : black / (float) total);
    }

    private static final class Attempt {
        String evidence = "";
        Long cents;
        final List<String> reads = new ArrayList<>();
    }

    /** Same stages, crops, recognizer and acceptance as SimpleAutomationService.captureLatestFrame / handleOcrEvidence. */
    private Attempt readLikeTheService(TextRecognizer recognizer, Bitmap frame) throws Exception {
        int w = frame.getWidth(), h = frame.getHeight();
        Attempt result = new Attempt();
        {
            Bitmap modalCrop = SimpleAutomationService.createResultModalCrop(frame, w, h);
            Bitmap amountCrop = SimpleAutomationService.createResultAmountCrop(frame, w, h, 2.0f,
                GtoResultOcrConsensusPolicy.amountRegion(KEY, w, h));
            Bitmap amountAlt = SimpleAutomationService.createResultAmountCrop(frame, w, h, 3.0f,
                GtoResultOcrConsensusPolicy.amountAltRegion(KEY, w, h));
            String modal = read(recognizer, modalCrop);
            String amount = read(recognizer, amountCrop);
            List<String> reads = new ArrayList<>();
            reads.add(modal); reads.add(amount);
            String evidence = GtoResultOcrConsensusPolicy.mergeEvidence(modal, amount);
            Long cents = GtoResultOcrConsensusPolicy.findConsensusAmount(KEY, modal, amount);
            if (cents == null || !SimpleAutomationService.isLikelyResultReceiptText(KEY, evidence)) {
                String alternate = read(recognizer, amountAlt);
                reads.add(alternate);
                evidence = GtoResultOcrConsensusPolicy.mergeEvidence(evidence, alternate);
                cents = GtoResultOcrConsensusPolicy.findFastPathAmountPair(KEY, amount, alternate, modal);
                if (cents == null || !SimpleAutomationService.isLikelyResultReceiptText(KEY, evidence)) {
                    String full = read(recognizer, frame);
                    reads.add(full);
                    evidence = GtoResultOcrConsensusPolicy.mergeEvidence(evidence, full);
                    cents = GtoResultOcrConsensusPolicy.findFastPathAmountPair(KEY, amount, alternate, modal, full);
                }
            }
            result.evidence = evidence;
            result.cents = cents;
            result.reads.addAll(reads);
            if (modalCrop != frame) modalCrop.recycle();
            if (amountCrop != frame) amountCrop.recycle();
            if (amountAlt != frame) amountAlt.recycle();
        }
        return result;
    }

    private static String read(TextRecognizer recognizer, Bitmap bitmap) throws Exception {
        return Tasks.await(recognizer.process(InputImage.fromBitmap(bitmap, 0)), 30, TimeUnit.SECONDS).getText();
    }

    /** Frame reader standing in for SimpleAutomationService during the receipt (same decoding and realignment). */
    private static final class Sink implements ProReceiptFrameSink {
        private final HandlerThread thread = new HandlerThread("nvu-qa-receipt");
        private final Handler handler;
        private final boolean realign;
        private final Outcome outcome;
        final CountDownLatch collected = new CountDownLatch(1);
        final List<Bitmap> frames = new ArrayList<>();

        Sink(boolean realign, Outcome outcome) {
            this.realign = realign;
            this.outcome = outcome;
            thread.start();
            handler = new Handler(thread.getLooper());
        }

        @Override public Handler getReceiptCaptureHandler() { return handler; }

        @Override public void consumeTemporaryCaptureFrame(ImageReader reader, int width, int height) {
            if (collected.getCount() == 0) { discard(reader); return; }
            Image image = null;
            try {
                image = reader.acquireLatestImage();
                if (image == null) return;
                outcome.framesSeen.incrementAndGet();
                Bitmap bitmap = SimpleAutomationService.frameBitmap(image, width, height);
                image.close();
                image = null;
                if (bitmap == null) return;
                boolean letterbox = SimpleAutomationService.isRotatedLetterbox(bitmap);
                if (letterbox) outcome.letterboxSeen = true;
                if (letterbox && realign && outcome.realigns < 2) {
                    outcome.realigns++;
                    bitmap.recycle();
                    outcome.realignResult = ProOverlayProbeService.realignRotatedFrame(this, width, height);
                    return;
                }
                synchronized (frames) {
                    frames.add(bitmap);
                    if (frames.size() >= FRAMES_PER_CASE) collected.countDown();
                }
            } catch (Exception error) {
                Log.w(TAG, "frame failed", error);
            } finally {
                if (image != null) image.close();
            }
        }

        private static void discard(ImageReader reader) {
            Image image = null;
            try { image = reader.acquireLatestImage(); } catch (Exception ignored) {}
            finally { if (image != null) image.close(); }
        }

        void close() { thread.quitSafely(); }
    }

    private static final class Outcome {
        final String name;
        int gameWidth, gameHeight, staleMetricsWidth, staleMetricsHeight, frameWidth, frameHeight, realigns;
        int confirmedAt = -1;
        final List<String> reads = new ArrayList<>();
        final AtomicInteger framesSeen = new AtomicInteger();
        volatile boolean letterboxSeen;
        volatile boolean realignResult;
        boolean semanticReady;
        Long amountCents;
        String bonusEvidence;
        String evidence = "";
        Outcome(String name) { this.name = name; }
        @Override public String toString() {
            return "case=" + name + " sdk=" + Build.VERSION.SDK_INT
                + " game=" + gameWidth + "x" + gameHeight
                + " nvuMetrics=" + staleMetricsWidth + "x" + staleMetricsHeight
                + " frame=" + frameWidth + "x" + frameHeight
                + " framesSeen=" + framesSeen.get() + " letterbox=" + letterboxSeen
                + " realigns=" + realigns + " realignOk=" + realignResult
                + " semanticReady=" + semanticReady + " amountCents=" + amountCents + " confirmedAt=" + confirmedAt
                + " bonus=" + bonusEvidence + " ocr=[" + evidence + "]";
        }
    }

    /** PNG of a frame into the shell-owned evidence directory (written by the shell, read back by the script). */
    private void saveEvidence(String name, Bitmap frame) {
        try {
            ParcelFileDescriptor[] io = inst.getUiAutomation().executeShellCommandRw("dd of=" + EVIDENCE_DIR + "/" + name + ".png");
            try (FileOutputStream in = new ParcelFileDescriptor.AutoCloseOutputStream(io[1])) {
                frame.compress(Bitmap.CompressFormat.PNG, 100, in);
            }
            try (FileInputStream out = new ParcelFileDescriptor.AutoCloseInputStream(io[0])) {
                byte[] buffer = new byte[4096];
                //noinspection StatementWithEmptyBody
                while (out.read(buffer) >= 0) {}
            }
        } catch (Exception error) {
            Log.w(TAG, "evidence not saved", error);
        }
    }

    private void showHost() {
        Intent intent = new Intent(ctx, QaPortraitHostActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        ctx.startActivity(intent);
        SystemClock.sleep(800);
    }

    /**
     * Emulator noise only: a system app that stalls under software rendering ("Quickstep isn't
     * responding") covers the result. Answer "Wait" like a driver would; never touches the simulator.
     */
    private void dismissNotRespondingDialogs() {
        try {
            android.app.UiAutomation automation = inst.getUiAutomation();
            android.accessibilityservice.AccessibilityServiceInfo info = automation.getServiceInfo();
            if ((info.flags & android.accessibilityservice.AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS) == 0) {
                info.flags |= android.accessibilityservice.AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS;
                automation.setServiceInfo(info);
            }
            for (int round = 0; round < 3; round++) {
                boolean clicked = false;
                for (android.view.accessibility.AccessibilityWindowInfo window : automation.getWindows()) {
                    android.view.accessibility.AccessibilityNodeInfo root = window.getRoot();
                    if (root == null) continue;
                    for (android.view.accessibility.AccessibilityNodeInfo node
                            : root.findAccessibilityNodeInfosByViewId("android:id/aerr_wait")) {
                        android.view.accessibility.AccessibilityNodeInfo target = node;
                        while (target != null && !target.isClickable()) target = target.getParent();
                        if (target != null && target.performAction(android.view.accessibility.AccessibilityNodeInfo.ACTION_CLICK)) {
                            clicked = true;
                            Log.i(TAG, "dismissed a not-responding dialog");
                        }
                    }
                }
                if (!clicked) return;
                SystemClock.sleep(700);
            }
        } catch (Exception error) {
            Log.w(TAG, "dialog check failed", error);
        }
    }

    private void stopSession() {
        ProOverlayProbeService.stopSession(ctx);
        long deadline = SystemClock.elapsedRealtime() + 5000;
        while (ProOverlayProbeService.isSessionLive() && SystemClock.elapsedRealtime() < deadline) SystemClock.sleep(100);
        SystemClock.sleep(300);
    }

    private interface Condition { boolean holds(); }

    private static void waitFor(String what, long timeoutMs, Condition condition) {
        long deadline = SystemClock.elapsedRealtime() + timeoutMs;
        while (!condition.holds()) {
            assertTrue("Timed out waiting for " + what, SystemClock.elapsedRealtime() < deadline);
            SystemClock.sleep(100);
        }
    }

    private void shell(String command) throws Exception {
        ParcelFileDescriptor pfd = inst.getUiAutomation().executeShellCommand(command);
        try (FileInputStream in = new ParcelFileDescriptor.AutoCloseInputStream(pfd)) {
            byte[] buffer = new byte[4096];
            //noinspection StatementWithEmptyBody
            while (in.read(buffer) >= 0) {}
        }
    }
}
