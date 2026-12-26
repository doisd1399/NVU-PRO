package com.nvu.operacional;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.Context;
import android.os.Build;
import android.os.Debug;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Process;
import android.view.Display;
import android.view.FrameMetrics;
import android.view.Window;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * B167: medição NATIVA dos quadros da janela do app (FrameMetrics do Android) e da memória do processo, para o teste
 * automático de fluidez não depender só do medidor JavaScript.
 *
 * O WebView desenha dentro do pipeline de quadros da janela: cada quadro que chega à tela passa por aqui. Quando a
 * página não produz o quadro a tempo (script, estilo ou layout longos), o quadro simplesmente não acontece: por isso
 * contamos o INTERVALO entre quadros consecutivos (pelo vsync pretendido) e também a duração de cada quadro nativo.
 * Só mede entre start() e stop(); fora disso nenhum ouvinte fica registrado. Nada sai do aparelho.
 */
@CapacitorPlugin(name = "NvuFrameMetrics")
public class NvuFrameMetricsPlugin extends Plugin {
    /** Limites superiores (ms) das faixas; a última é "acima de 500". Iguais aos do medidor JavaScript. */
    private static final double[] BUCKETS = {9, 12, 17, 21, 25, 34, 42, 50, 67, 84, 100, 150, 250, 500, Double.MAX_VALUE};

    private final Object lock = new Object();
    private HandlerThread thread;
    private Window.OnFrameMetricsAvailableListener listener;
    private Window window;
    private long lastVsyncNs = -1;
    private long startedNs;
    private int frames;
    private int intervals;
    private double maxIntervalMs;
    private int over33, over50, over100;
    private double maxFrameMs;
    private int slowFrames;
    private int droppedReported;
    private final int[] hist = new int[BUCKETS.length];
    /** B172: em que etapa o quadro mais longo gastou o tempo (ms), para separar app, página e placa gráfica. */
    private JSObject worstStages;
    private MainThreadWatch watch;

    private float refreshRate() {
        Activity activity = getActivity();
        if (activity == null) return 60f;
        Display display = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R ? activity.getDisplay() : activity.getWindowManager().getDefaultDisplay();
        return display == null ? 60f : display.getRefreshRate();
    }

    private void reset() {
        lastVsyncNs = -1;
        startedNs = System.nanoTime();
        frames = 0; intervals = 0; maxIntervalMs = 0; over33 = 0; over50 = 0; over100 = 0;
        maxFrameMs = 0; slowFrames = 0; droppedReported = 0;
        java.util.Arrays.fill(hist, 0);
        worstStages = null;
    }

    @PluginMethod
    public void start(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) { call.reject("sem atividade"); return; }
        activity.runOnUiThread(() -> {
            synchronized (lock) {
                detach();
                reset();
                thread = new HandlerThread("nvu-frame-metrics", Process.THREAD_PRIORITY_BACKGROUND);
                thread.start();
                window = activity.getWindow();
                final double budgetMs = 1000.0 / Math.max(30f, refreshRate());
                listener = (w, metrics, dropped) -> {
                    synchronized (lock) {
                        frames++;
                        droppedReported += dropped;
                        double total = metrics.getMetric(FrameMetrics.TOTAL_DURATION) / 1e6;
                        if (total > maxFrameMs) { maxFrameMs = total; worstStages = total >= 50 ? stages(metrics) : null; }
                        if (total > budgetMs * 1.5) slowFrames++;
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            long vsync = metrics.getMetric(FrameMetrics.INTENDED_VSYNC_TIMESTAMP);
                            if (lastVsyncNs > 0 && vsync > lastVsyncNs) {
                                double gap = (vsync - lastVsyncNs) / 1e6;
                                intervals++;
                                if (gap > maxIntervalMs) maxIntervalMs = gap;
                                if (gap > 33) over33++;
                                if (gap > 50) over50++;
                                if (gap > 100) over100++;
                                for (int i = 0; i < BUCKETS.length; i++) {
                                    if (gap <= BUCKETS[i]) { hist[i]++; break; }
                                }
                            }
                            lastVsyncNs = vsync;
                        }
                    }
                };
                window.addOnFrameMetricsAvailableListener(listener, new Handler(thread.getLooper()));
                watch = new MainThreadWatch();
                watch.start();
            }
            JSObject result = new JSObject();
            result.put("refreshHz", Math.round(refreshRate()));
            call.resolve(result);
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) { call.reject("sem atividade"); return; }
        activity.runOnUiThread(() -> {
            JSObject result = new JSObject();
            synchronized (lock) {
                JSObject blocked = watch == null ? null : watch.report();
                if (blocked != null) result.put("blocked", blocked);
                if (worstStages != null) result.put("worstStages", worstStages);
                detach();
                result.put("windowMs", Math.round((System.nanoTime() - startedNs) / 1e6));
                result.put("frames", frames);
                result.put("intervals", intervals);
                result.put("maxIntervalMs", Math.round(maxIntervalMs));
                result.put("over33", over33);
                result.put("over50", over50);
                result.put("over100", over100);
                result.put("maxFrameMs", Math.round(maxFrameMs));
                result.put("slowFrames", slowFrames);
                result.put("droppedReported", droppedReported);
                JSArray buckets = new JSArray();
                for (int value : hist) buckets.put(value);
                result.put("hist", buckets);
            }
            result.put("refreshHz", Math.round(refreshRate()));
            result.put("memory", memory());
            call.resolve(result);
        });
    }

    /** Memória do processo do app (o renderizador do WebView roda em outro processo e não entra aqui). */
    @PluginMethod
    public void memory(PluginCall call) {
        call.resolve(memory());
    }

    /** B172: taxas que a tela aceita, a atual e a pedida pelo app (0 = escolha do sistema). */
    @PluginMethod
    public void display(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) { call.reject("sem atividade"); return; }
        activity.runOnUiThread(() -> {
            JSObject out = new JSObject();
            out.put("hz", Math.round(refreshRate()));
            Display display = HighRefreshRate.displayOf(activity);
            JSArray rates = new JSArray();
            int requestedId = activity.getWindow().getAttributes().preferredDisplayModeId;
            int requested = 0;
            if (display != null) {
                for (Display.Mode mode : display.getSupportedModes()) {
                    rates.put(Math.round(mode.getRefreshRate()));
                    if (mode.getModeId() == requestedId) requested = Math.round(mode.getRefreshRate());
                }
            }
            out.put("supported", rates);
            out.put("requested", requested);
            out.put("powerSave", HighRefreshRate.powerSave(activity));
            call.resolve(out);
        });
    }

    private JSObject memory() {
        JSObject out = new JSObject();
        try {
            Context context = getContext();
            ActivityManager manager = (ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
            // B170: getProcessMemoryInfo é limitado pelo Android (a mesma leitura volta por minutos: 136,8 MB parado no
            // aparelho). Debug.getMemoryInfo lê o próprio processo na hora, sem esse limite.
            Debug.MemoryInfo info = new Debug.MemoryInfo();
            Debug.getMemoryInfo(info);
            out.put("pssMb", Math.round(info.getTotalPss() / 102.4) / 10.0);
            out.put("pssSource", "debug");
            Runtime runtime = Runtime.getRuntime();
            out.put("javaHeapMb", Math.round((runtime.totalMemory() - runtime.freeMemory()) / 104857.6) / 10.0);
            out.put("nativeHeapMb", Math.round(Debug.getNativeHeapAllocatedSize() / 104857.6) / 10.0);
            ActivityManager.MemoryInfo system = new ActivityManager.MemoryInfo();
            manager.getMemoryInfo(system);
            out.put("deviceTotalMb", Math.round(system.totalMem / 1048576.0));
            out.put("deviceAvailMb", Math.round(system.availMem / 1048576.0));
            out.put("lowMemory", system.lowMemory);
            out.put("memoryClassMb", manager.getMemoryClass());
            out.put("lowRamDevice", manager.isLowRamDevice());
        } catch (RuntimeException error) {
            out.put("error", String.valueOf(error.getClass().getSimpleName()));
        }
        return out;
    }

    private static JSObject stages(FrameMetrics metrics) {
        JSObject out = new JSObject();
        stage(out, "espera", metrics, FrameMetrics.UNKNOWN_DELAY_DURATION);
        stage(out, "toque", metrics, FrameMetrics.INPUT_HANDLING_DURATION);
        stage(out, "animacao", metrics, FrameMetrics.ANIMATION_DURATION);
        stage(out, "layout", metrics, FrameMetrics.LAYOUT_MEASURE_DURATION);
        stage(out, "desenho", metrics, FrameMetrics.DRAW_DURATION);
        stage(out, "envio", metrics, FrameMetrics.SYNC_DURATION);
        stage(out, "comandos", metrics, FrameMetrics.COMMAND_ISSUE_DURATION);
        stage(out, "troca", metrics, FrameMetrics.SWAP_BUFFERS_DURATION);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) stage(out, "gpu", metrics, FrameMetrics.GPU_DURATION);
        return out;
    }

    private static void stage(JSObject out, String name, FrameMetrics metrics, int id) {
        long ms = Math.round(metrics.getMetric(id) / 1e6);
        if (ms > 0) out.put(name, ms);
    }

    /**
     * B172: durante a medição, anota o que a thread principal do Android fazia quando ficou presa 60 ms ou mais.
     * Guarda só o maior bloqueio, com nomes de classes e métodos. Fora da medição não existe.
     */
    private static final class MainThreadWatch extends Thread {
        private static final long BLOCKED_MS = 60, STEP_MS = 10;
        private final Handler main = new Handler(android.os.Looper.getMainLooper());
        private volatile boolean running = true;
        private volatile long answeredMs;
        private long worstMs;
        private String worstStack = "";

        MainThreadWatch() { super("nvu-main-watch"); setDaemon(true); }

        @Override public void run() {
            while (running) {
                final long askedMs = android.os.SystemClock.uptimeMillis();
                answeredMs = 0;
                main.post(() -> answeredMs = android.os.SystemClock.uptimeMillis());
                String stack = null;
                while (running && answeredMs == 0) {
                    pause();
                    if (stack == null && answeredMs == 0 && android.os.SystemClock.uptimeMillis() - askedMs >= BLOCKED_MS) stack = stackOfMain();
                }
                if (stack != null) {
                    long ms = (answeredMs == 0 ? android.os.SystemClock.uptimeMillis() : answeredMs) - askedMs;
                    synchronized (this) { if (ms > worstMs) { worstMs = ms; worstStack = stack; } }
                }
                pause();
            }
        }

        private void pause() {
            try { Thread.sleep(STEP_MS); } catch (InterruptedException stop) { running = false; }
        }

        private static String stackOfMain() {
            StackTraceElement[] all = android.os.Looper.getMainLooper().getThread().getStackTrace();
            StringBuilder out = new StringBuilder();
            for (int i = 0; i < all.length && i < 12; i++) {
                String type = all[i].getClassName();
                out.append(i == 0 ? "" : " < ").append(type.substring(type.lastIndexOf('.') + 1)).append('.').append(all[i].getMethodName());
            }
            return out.toString();
        }

        synchronized JSObject report() {
            if (worstMs == 0) return null;
            JSObject out = new JSObject();
            out.put("ms", worstMs);
            out.put("stack", worstStack);
            return out;
        }

        void finish() { running = false; interrupt(); }
    }

    private void detach() {
        if (watch != null) { watch.finish(); watch = null; }
        if (window != null && listener != null) {
            try { window.removeOnFrameMetricsAvailableListener(listener); } catch (RuntimeException ignored) { /* já removido */ }
        }
        listener = null;
        window = null;
        if (thread != null) { thread.quitSafely(); thread = null; }
    }

    @Override
    protected void handleOnDestroy() {
        synchronized (lock) { detach(); }
        super.handleOnDestroy();
    }
}
