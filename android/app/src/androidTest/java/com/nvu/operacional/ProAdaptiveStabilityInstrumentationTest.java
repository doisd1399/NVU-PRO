package com.nvu.operacional;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Debug;
import android.os.SystemClock;
import android.view.View;
import android.view.WindowManager;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;
import java.lang.reflect.Field;
import java.lang.reflect.Proxy;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.Assert.*;

/** Isolated Android QA only: exercise real Android views and the native service, never GTO or production data. */
@RunWith(AndroidJUnit4.class)
public class ProAdaptiveStabilityInstrumentationTest {
    private static final android.app.Instrumentation inst = InstrumentationRegistry.getInstrumentation();
    private static Context qaContext() {
        Context ctx = inst.getTargetContext();
        assertTrue("Only the isolated QA application may run these tests", ctx.getPackageName().endsWith(".qa"));
        return ctx;
    }

    @Test public void transientWindowFailureRetriesWithoutChangingAnchorOrTouchability() {
        Context ctx = qaContext();
        inst.runOnMainSync(() -> {
            // Real View/flags, injected WindowManager failure; no duplicate addView call.
            View view = new View(ctx) {
                @Override public boolean isAttachedToWindow() { return true; }
            };
            WindowManager.LayoutParams params = new WindowManager.LayoutParams();
            params.x = 137; params.y = 249;
            AtomicInteger calls = new AtomicInteger();
            WindowManager manager = (WindowManager) Proxy.newProxyInstance(
                WindowManager.class.getClassLoader(), new Class<?>[]{WindowManager.class},
                (proxy, method, args) -> {
                    if ("updateViewLayout".equals(method.getName()) && calls.incrementAndGet() == 1)
                        throw new IllegalArgumentException("simulated OEM transient failure");
                    return null;
                });
            NativeBubbleVisibility visibility = new NativeBubbleVisibility();
            visibility.apply(view, params, manager, false);
            assertEquals(View.INVISIBLE, view.getVisibility());
            assertTrue((params.flags & WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE) != 0);
            visibility.apply(view, params, manager, false);
            assertEquals("Retry without requiring another state change", 2, calls.get());
            visibility.apply(view, params, manager, false);
            assertEquals("No repeated layout update after success", 2, calls.get());
            visibility.apply(view, params, manager, true);
            assertEquals(View.VISIBLE, view.getVisibility());
            assertEquals(0, params.flags & WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE);
            assertEquals(137, params.x); assertEquals(249, params.y);
            assertEquals(3, calls.get());
        });
    }

    private static void awaitCondition(String message, java.util.function.BooleanSupplier condition) {
        long end = SystemClock.elapsedRealtime() + 20000L;
        while (SystemClock.elapsedRealtime() < end) {
            if (condition.getAsBoolean()) return;
            SystemClock.sleep(200L);
        }
        assertTrue(message, condition.getAsBoolean());
    }

    @Test public void nativeServiceRespondsToPressureAndSurvivesBackgroundReturn() throws Exception {
        Context ctx = qaContext();
        SharedPreferences prefs = ctx.getSharedPreferences(GtoObserverService.PREFS_NAME, Context.MODE_PRIVATE);
        Intent launch = new Intent(ctx, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        Activity activity = inst.startActivitySync(launch);
        long started = System.currentTimeMillis();
        try {
            inst.runOnMainSync(() -> assertTrue(GtoObserverService.startIfAllowed(ctx)));
            awaitCondition("Native service and first resource sample", () ->
                GtoObserverService.isRunning() && prefs.getLong("proResourceSampleAt", 0L) >= started);
            String initial = prefs.getString("proResourceProfile", "");
            assertTrue("Known resource profile", java.util.Arrays.asList("NORMAL","BALANCED","LIGHT").contains(initial));
            long pssStart = Debug.getPss();
            long cpuStart = android.os.Process.getElapsedCpuTime();
            long sampleStart = SystemClock.elapsedRealtime();
            Field instance = GtoObserverService.class.getDeclaredField("instance");
            instance.setAccessible(true);
            GtoObserverService service = (GtoObserverService) instance.get(null);
            assertNotNull(service);
            inst.runOnMainSync(() -> service.onTrimMemory(android.content.ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW));
            awaitCondition("Actual pressure callback switches profile", () ->
                "LIGHT".equals(prefs.getString("proResourceProfile", "")) &&
                prefs.getBoolean("proMemoryPressure", false));
            long heartbeat = prefs.getLong("serviceHeartbeatAt", 0L);
            // Move to the real Android home, keep the service alive, then return.
            inst.runOnMainSync(() -> activity.startActivity(new Intent(Intent.ACTION_MAIN)
                .addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)));
            awaitCondition("Background heartbeat continues", () ->
                GtoObserverService.isRunning() && prefs.getLong("serviceHeartbeatAt", 0L) > heartbeat);
            SystemClock.sleep(10000L);
            inst.runOnMainSync(() -> ctx.startActivity(launch));
            assertTrue("Service survives background/return", GtoObserverService.isRunning());
            assertEquals("LIGHT", prefs.getString("proResourceProfile", ""));
            android.util.Log.i("NVU_PRO_QA", "serviceSample initial=" + initial +
                " pssStartKb=" + pssStart + " pssEndKb=" + Debug.getPss() +
                " elapsedMs=" + (SystemClock.elapsedRealtime() - sampleStart) +
                " processCpuDeltaMs=" + (android.os.Process.getElapsedCpuTime() - cpuStart));
        } finally {
            inst.runOnMainSync(() -> ctx.stopService(new Intent(ctx, GtoObserverService.class)));
            awaitCondition("Service stopped after test", () -> !GtoObserverService.isRunning());
            inst.runOnMainSync(activity::finish);
        }
    }

    private static long[] detectorWork(android.media.Image frame, int profile, boolean critical) {
        GtoFastVisualDetector detector = new GtoFastVisualDetector();
        long last = -1000L, count = 0L;
        long cpuBefore = Debug.threadCpuTimeNanos();
        long pssBefore = Debug.getPss();
        for (long time = 0L; time < 16000L; time += 16L) {
            if (time - last >= GtoAdaptiveResourcePolicy.visualInterval(32L, profile, !critical)) {
                detector.analyze(frame, frame.getWidth(), frame.getHeight(), time);
                count++; last = time;
            }
        }
        return new long[]{count, Debug.threadCpuTimeNanos() - cpuBefore, pssBefore, Debug.getPss()};
    }

    @Test public void compareActualDetectorWorkUnderAdaptiveCadence() {
        qaContext();
        // A repeatable Android ImageReader frame (synthetic scene, not gameplay).
        // Compare the original 32-ms cadence (NORMAL) with LIGHT, on identical input.
        try (android.media.ImageReader reader = android.media.ImageReader.newInstance(
                1280, 720, android.graphics.PixelFormat.RGBA_8888, 2)) {
            android.view.Surface surface = reader.getSurface();
            android.graphics.Canvas canvas = surface.lockCanvas(null);
            try {
                canvas.drawColor(android.graphics.Color.DKGRAY);
                android.graphics.Paint paint = new android.graphics.Paint();
                paint.setColor(0xffff8800);
                for (int y = 110; y < 630; y += 130) canvas.drawRect(900,y,1100,y+60,paint);
            } finally { surface.unlockCanvasAndPost(canvas); }
            android.media.Image image = null;
            for (int i = 0; i < 50 && image == null; i++) {
                image = reader.acquireLatestImage();
                if (image == null) SystemClock.sleep(100);
            }
            assertNotNull("Actual Android image frame required", image);
            try {
                detectorWork(image, GtoAdaptiveResourcePolicy.NORMAL, false); // warm-up
                long[] normal = detectorWork(image, GtoAdaptiveResourcePolicy.NORMAL, false);
                long[] light = detectorWork(image, GtoAdaptiveResourcePolicy.LIGHT, false);
                long[] critical = detectorWork(image, GtoAdaptiveResourcePolicy.LIGHT, true);
                assertEquals(500L, normal[0]);
                assertEquals(250L, light[0]);
                assertEquals(normal[0], critical[0]);
                android.util.Log.i("NVU_PRO_QA", "detectorSample normal=" + java.util.Arrays.toString(normal)
                    + " light=" + java.util.Arrays.toString(light)
                    + " critical=" + java.util.Arrays.toString(critical)
                    + " fields=count,threadCpuNs,pssBeforeKb,pssAfterKb");
            } finally { image.close(); }
        }
    }
}
