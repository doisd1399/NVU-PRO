package com.nvu.operacional;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.util.DisplayMetrics;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.view.WindowManager;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;

/** User-authorized projection session that supplies a temporary overlay grant to Pro. */
public final class ProOverlayProbeService extends Service {
    private static final String CHANNEL = "nvu_overlay_probe";
    private final Handler main = new Handler(Looper.getMainLooper());
    private MediaProjection projection;
    private VirtualDisplay display;
    private volatile ImageReader reader;
    private HandlerThread frameThread;
    private Handler frameHandler;
    private int frameWidth;
    private int frameHeight;
    // Size of the captured screen as Android reports it (Android 14+), and the size chosen after a
    // frame proved the reader's orientation wrong. Both beat the process's display metrics.
    private volatile int capturedContentWidth;
    private volatile int capturedContentHeight;
    private volatile int realignedWidth;
    private volatile int realignedHeight;
    /** Isolated Android QA only: false reproduces the sizing from display metrics alone. */
    static volatile boolean useCapturedContentSize = true;
    /** Isolated Android QA only: false reproduces the resize without the surface rebind. */
    static volatile boolean rebindAfterResize = true;
    private volatile ProReceiptFrameSink receiptOwner;
    private volatile boolean finished;
    private volatile boolean ready;
    private static volatile ProOverlayProbeService active;
    public static boolean isActive() { return active != null && active.ready && !active.finished; }
    /**
     * A capture session exists, even if it is still starting. While one does, Settings.canDrawOverlays
     * may be true only because of it, so that reading must not be taken as the driver's own permission.
     */
    public static boolean isSessionLive() { return active != null && !active.finished; }
    /** Consume receipt frames from the existing authorized virtual display. */
    public static boolean beginReceiptCapture(ProReceiptFrameSink owner) {
        ProOverlayProbeService session = active;
        return session != null && session.ready && session.attachReceiptReader(owner);
    }

    /**
     * A MediaProjection display only produces a frame when the screen changes. A static
     * result screen therefore never sends a second frame; re-binding the output surface
     * makes the display compose again so a failed read can be retried on fresh pixels.
     */
    public static void requestFreshFrame(ProReceiptFrameSink owner) {
        ProOverlayProbeService session = active;
        if (session != null) session.rebindSurface(owner);
    }

    /**
     * The display delivered nothing to the current reader. Build a new reader for the current
     * screen size and bind it to the SAME virtual display. A second createVirtualDisplay on one
     * MediaProjection is refused by Android 14+, so the display and the grant are never recreated.
     */
    public static boolean rebuildReceiptReader(ProReceiptFrameSink owner) {
        ProOverlayProbeService session = active;
        return session != null && session.rebuildReader(owner);
    }

    private synchronized boolean rebuildReader(ProReceiptFrameSink owner) {
        if (owner == null || receiptOwner != owner || finished || display == null || projection == null) return false;
        try {
            return installReceiptReader(owner, true);
        } catch (Exception error) {
            android.util.Log.w("NVU-Pro", "Falha ao refazer o leitor de quadros", error);
            return false;
        }
    }

    private synchronized void rebindSurface(ProReceiptFrameSink owner) {
        if (receiptOwner != owner || finished || display == null || reader == null) return;
        try {
            ImageReader expected = reader;
            display.setSurface(null);
            // Separate the two display updates so Android cannot coalesce them
            // into a no-op on a static receipt. Never reattach a retired reader.
            owner.getReceiptCaptureHandler().postDelayed(() -> {
                synchronized (ProOverlayProbeService.this) {
                    if (receiptOwner != owner || finished || display == null || reader != expected) return;
                    try { display.setSurface(expected.getSurface()); }
                    catch (Exception error) { android.util.Log.w("NVU-Pro", "Falha ao religar o leitor", error); }
                }
            }, 60L);
        } catch (Exception error) {
            android.util.Log.w("NVU-Pro", "Falha ao pedir novo quadro", error);
        }
    }

    public static void endReceiptCapture(ProReceiptFrameSink owner) {
        ProOverlayProbeService session = active;
        if (session != null) session.detachReceiptReader(owner);
    }

    private synchronized boolean attachReceiptReader(ProReceiptFrameSink owner) {
        if (owner == null || finished || reader == null || display == null || projection == null) return false;
        if (receiptOwner != null && receiptOwner != owner) return false;
        try {
            return installReceiptReader(owner, true);
        } catch (Exception error) {
            receiptOwner = null;
            if (reader != null) reader.setOnImageAvailableListener(this::discardFrame, frameHandler);
            android.util.Log.w("NVU-Pro", "Falha ao reutilizar projeção", error);
            return false;
        }
    }

    /**
     * The frame just read holds the screen turned the other way (see {@link ProCaptureGeometry}): the
     * reader was sized from a stale orientation. Rebuild it once with the two sides swapped, on the
     * same display and grant. The caller must drop that frame and stop polling the previous reader.
     */
    public static boolean realignRotatedFrame(ProReceiptFrameSink owner, int frameWidth, int frameHeight) {
        ProOverlayProbeService session = active;
        return session != null && session.realign(owner, frameWidth, frameHeight);
    }

    private synchronized boolean realign(ProReceiptFrameSink owner, int width, int height) {
        if (owner == null || receiptOwner != owner || finished || display == null || projection == null) return false;
        if (width != frameWidth || height != frameHeight) return false; // already replaced
        try {
            realignedWidth = height;
            realignedHeight = width;
            return installReceiptReader(owner, true);
        } catch (Exception error) {
            realignedWidth = 0;
            realignedHeight = 0;
            android.util.Log.w("NVU-Pro", "Falha ao alinhar a captura à tela", error);
            return false;
        }
    }

    /** Points the shared display at a reader of the current screen size, optionally forcing a new reader. */
    private boolean installReceiptReader(ProReceiptFrameSink owner, boolean forceNewReader) {
        DisplayMetrics metrics = new DisplayMetrics();
        WindowManager windows = (WindowManager) getSystemService(WINDOW_SERVICE);
        if (windows == null) return false;
        // Metrics alone can keep the orientation NVU was left in (see ProCaptureGeometry).
        windows.getDefaultDisplay().getRealMetrics(metrics);
        boolean reported = useCapturedContentSize;
        int[] size = ProCaptureGeometry.receiptFrameSize(
            reported ? capturedContentWidth : 0, reported ? capturedContentHeight : 0,
            realignedWidth, realignedHeight, metrics.widthPixels, metrics.heightPixels);
        int width = size[0];
        int height = size[1];
        if (!forceNewReader && width == frameWidth && height == frameHeight) return true;
        // A static result may be composed exactly once. Subscribe before binding the
        // surface, and never reuse the idle reader (it may still have discard callbacks).
        ImageReader next = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2);
        ImageReader previous = reader;
        ProReceiptFrameSink previousOwner = receiptOwner;
        boolean resized = false;
        try {
            next.setOnImageAvailableListener(source -> {
                if (reader == source && receiptOwner == owner && !finished) {
                    owner.consumeTemporaryCaptureFrame(source, width, height);
                } else discardFrame(source);
            }, owner.getReceiptCaptureHandler());
            if (width != frameWidth || height != frameHeight) {
                display.resize(width, height, Math.max(1, metrics.densityDpi));
                resized = true;
            }
            receiptOwner = owner;
            reader = next;
            display.setSurface(next.getSurface());
        } catch (RuntimeException error) {
            reader = previous;
            receiptOwner = previousOwner;
            next.close();
            throw error;
        }
        frameWidth = width;
        frameHeight = height;
        previous.setOnImageAvailableListener(null, null);
        previous.close();
        // Android fits the mirrored screen into the display's surface when the display changes, and
        // the resize above happens while the previous reader (of the old size) is still attached. The
        // mirror then keeps the old scale and offset: the screen arrives shrunk into a corner of a
        // mostly black frame (ContentRecorder.updateMirroredSurface). Detaching and reattaching the
        // new surface restarts the mirror with the new surface's size.
        if (resized && rebindAfterResize) rebindSurface(owner);
        return true;
    }

    private synchronized void resizeReceiptReader(ProReceiptFrameSink owner) {
        if (finished || receiptOwner != owner || display == null) return;
        try { installReceiptReader(owner, false); }
        catch (RuntimeException error) { android.util.Log.w("NVU-Pro", "Falha ao redimensionar captura", error); }
    }

    private synchronized void detachReceiptReader(ProReceiptFrameSink owner) {
        if (receiptOwner != owner) return;
        receiptOwner = null;
        // A realignment belongs to one receipt; the next one starts from Android's report again.
        realignedWidth = 0;
        realignedHeight = 0;
        if (!finished && reader != null) reader.setOnImageAvailableListener(this::discardFrame, frameHandler);
    }

    private void discardFrame(ImageReader source) {
        Image frame = null;
        try { frame = source.acquireLatestImage(); }
        catch (Exception ignored) {}
        finally { if (frame != null) frame.close(); }
    }

    public static void stopSession(android.content.Context context) {
        if (context != null) context.getApplicationContext().stopService(
            new Intent(context.getApplicationContext(), ProOverlayProbeService.class));
    }

    @Nullable @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        active = this;
        frameThread = new HandlerThread("nvu-pro-projection-frames");
        frameThread.start();
        frameHandler = new Handler(frameThread.getLooper());
        record("STARTING", "Iniciando captura autorizada");
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.createNotificationChannel(new NotificationChannel(
                CHANNEL, "Bolha temporária NVU", NotificationManager.IMPORTANCE_LOW));
        }
        Notification notification = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_menu_view)
            .setContentTitle("NVU: Modo Pro com captura autorizada")
            .setContentText("A captura única fica ativa enquanto o Modo Pro está em uso")
            .setOngoing(true)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Encerrar Modo Pro",
                PendingIntent.getService(this, 3939,
                    new Intent(this, SimpleAutomationService.class).setAction(SimpleAutomationService.ACTION_STOP),
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
            .build();
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(3939, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
            } else startForeground(3939, notification);
            Intent data = intent == null ? null : intent.getParcelableExtra("resultData");
            if (data == null) throw new IllegalStateException("Autorização ausente");
            MediaProjectionManager manager = (MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE);
            if (manager == null) throw new IllegalStateException("MediaProjection indisponível");
            projection = manager.getMediaProjection(intent.getIntExtra("resultCode", 0), data);
            if (projection == null) throw new IllegalStateException("Captura não iniciada");
            projection.registerCallback(new MediaProjection.Callback() {
                @Override public void onCapturedContentResize(int width, int height) {
                    // Android's own size of the captured screen, in its current orientation. Kept
                    // even with no receipt running: the simulator usually turns the screen long
                    // before the driver finishes the trip.
                    if (width > 0 && height > 0) {
                        capturedContentWidth = width;
                        capturedContentHeight = height;
                    }
                    ProReceiptFrameSink owner = receiptOwner;
                    if (owner != null && width > 0 && height > 0) {
                        owner.getReceiptCaptureHandler().post(() -> resizeReceiptReader(owner));
                    }
                }
                @Override public void onStop() {
                    ready = false;
                    main.post(() -> finish("STOPPED", "Captura encerrada pelo Android"));
                }
            }, main);
            DisplayMetrics metrics = new DisplayMetrics();
            WindowManager windows = (WindowManager) getSystemService(WINDOW_SERVICE);
            if (windows == null) throw new IllegalStateException("Tela indisponível");
            windows.getDefaultDisplay().getRealMetrics(metrics);
            int width = Math.max(1, metrics.widthPixels);
            int height = Math.max(1, metrics.heightPixels);
            frameWidth = width;
            frameHeight = height;
            reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2);
            reader.setOnImageAvailableListener(this::discardFrame, frameHandler);
            display = projection.createVirtualDisplay("NVU Pro temporary overlay",
                width, height, Math.max(1, metrics.densityDpi),
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, reader.getSurface(), null, main);
            if (display == null) throw new IllegalStateException("Tela virtual indisponível");
            boolean granted = Settings.canDrawOverlays(this);
            if (!granted) {
                finish("NOT_GRANTED", "O Android não concedeu sobreposição temporária nesta instalação");
            } else {
                ready = true;
                // The session is already live here, so only the value read before it started
                // (kept by the controller) says whether the driver also holds the persistent grant.
                record("OVERLAY_OK", ProModeController.hasPersistentOverlay(this)
                    ? "Captura ativa; a bolha permanente também está autorizada"
                    : "Captura ativa; autorização temporária de sobreposição disponível");
            }

        } catch (Exception error) {
            finish("CAPTURE_FAILED", error.getClass().getSimpleName());
        }
        return START_NOT_STICKY;
    }

    private void record(String stage, String detail) {
        getSharedPreferences("nvu_overlay_probe", MODE_PRIVATE).edit()
            .putString("stage", stage).putString("detail", detail)
            .putLong("checkedAt", System.currentTimeMillis()).apply();
    }

    private void finish(String stage, String detail) {
        if (finished) return;
        finished = true;
        ready = false;
        if (stage != null) record(stage, detail);
        stopSelf();
    }

    @Override public synchronized void onDestroy() {
        if (active == this) active = null;
        finished = true;
        ready = false;
        receiptOwner = null;
        main.removeCallbacksAndMessages(null);
        if (display != null) display.release();
        if (reader != null) { reader.setOnImageAvailableListener(null, null); reader.close(); }
        if (projection != null) projection.stop();
        if (frameThread != null) frameThread.quitSafely();
        if (getSharedPreferences("nvu_overlay_probe", MODE_PRIVATE).getString("stage", "").equals("OVERLAY_OK"))
            record("STOPPED", "Captura temporária encerrada");
        SimpleAutomationService.onTemporaryOverlayEnded();
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
}
