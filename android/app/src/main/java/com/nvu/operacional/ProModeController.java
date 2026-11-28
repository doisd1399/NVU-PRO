package com.nvu.operacional;

import android.content.Context;

/**
 * Single entry coordinator for the Android Pro mode.
 *
 * The system overlay permission is queried only at an explicit Pro start click,
 * when the activity resumes after this controller opened Android settings, when an
 * authorized capture session ends, and for the status the Web layer shows while no
 * capture session exists. Services consume the cached decision; they do not call
 * Settings.canDrawOverlays on every lifecycle, overlay or foreground transition.
 *
 * Two grants can make the bubble possible: the persistent one (the driver switched
 * "Sobrepor a outros apps" on) and the temporary one that an authorized capture
 * session lends. They may coexist; the persistent one is tracked separately so the
 * bubble survives the end of a capture session whenever the persistent grant exists.
 *
 * The service start itself is intentionally fire-and-return: Android continues
 * foreground-service preparation in the background while the Web/native UI can
 * render the operation immediately.
 */
public final class ProModeController {
    public enum Mode {
        SIMPLE_AUTOMATION,
        GTO_OBSERVER
    }

    public enum StartResult {
        STARTED,
        OVERLAY_PERMISSION,
        START_FAILED
    }

    private static final Object LOCK = new Object();
    private static volatile Boolean cachedOverlayPermission;
    /**
     * What the driver switched on in Android Settings, as last read while no capture session
     * was alive. Null means "never read without a session". It is what keeps the bubble alive
     * when an authorized capture session ends but the persistent permission exists.
     */
    private static volatile Boolean cachedPersistentGrant;
    private static volatile boolean cachedPermissionIsTemporary;
    private static volatile boolean awaitingOverlaySettingsReturn;
    private static volatile long lastOverlayValidationAt;
    private static volatile String lastOverlayValidationReason = "UNKNOWN";

    private ProModeController() {}

    /**
     * Validates the one permission required at the user's Pro start boundary.
     */
    public static boolean validateOverlayAtEntry(Context context) {
        return refreshOverlayPermission(context, "ENTRY");
    }

    /**
     * Refreshes permission only for the initial activity resume or the return
     * from the Android overlay settings opened by this controller.
     */
    public static boolean onActivityResume(Context context) {
        if (cachedOverlayPermission == null || awaitingOverlaySettingsReturn) {
            return refreshOverlayPermission(context, awaitingOverlaySettingsReturn ? "SETTINGS_RETURN" : "INITIAL_RESUME");
        }
        return hasOverlay(context);
    }

    /**
     * Cached read used by services and status payloads. This method never asks
     * Android Settings again; the controller owns the two allowed query points.
     */
    public static boolean hasOverlay(Context context) {
        // The projection service marks itself active only after Android has
        // actually granted overlay. Its lifetime bounds the temporary grant.
        return ProOverlayAuthorizationPolicy.isAuthorized(cachedOverlayPermission,
            cachedPermissionIsTemporary, ProOverlayProbeService.isActive());
    }

    /**
     * True only when the driver enabled "Sobrepor a outros apps" for NVU in Android Settings.
     * The temporary grant that an authorized capture session lends to the bubble never counts,
     * so the Web layer can offer both bubbles at the same time without mixing them up.
     */
    public static boolean hasPersistentOverlay(Context context) {
        if (context == null) return false;
        if (!ProOverlayProbeService.isSessionLive()) {
            // No session exists, so this reading is reliable. Silent: it must not overwrite the
            // diagnostic reason/time of the explicit validation points.
            boolean granted = queryOverlay(context);
            boolean live = ProOverlayProbeService.isSessionLive();
            synchronized (LOCK) { applyReading(granted, live); }
        }
        return ProOverlayAuthorizationPolicy.isPersistentGrant(cachedPersistentGrant);
    }

    /**
     * The authorized capture session ended: read Android again now that no temporary grant can
     * be mixed in, so a persistent permission keeps the bubble and a temporary one removes it.
     */
    public static boolean onProjectionEnded(Context context) {
        return refreshOverlayPermission(context, "PROJECTION_ENDED");
    }

    public static void onServiceCreate(Context context) {
        // A restarted foreground service has no Activity to seed this cache.
        if (cachedOverlayPermission == null) refreshOverlayPermission(context, "SERVICE_RESTORE");
    }

    /** A rejected window is concrete evidence that the cached grant may be stale. */
    public static boolean onOverlayWindowRejected(Context context) {
        return refreshOverlayPermission(context, "WINDOW_REJECTED");
    }

    public static boolean isOverlayPermissionKnown() {
        return cachedOverlayPermission != null;
    }

    public static long getLastOverlayValidationAt() {
        return lastOverlayValidationAt;
    }

    public static String getLastOverlayValidationReason() {
        return lastOverlayValidationReason;
    }

    public static void openOverlaySettings(Context context) {
        synchronized (LOCK) {
            awaitingOverlaySettingsReturn = true;
        }
        android.content.Intent intent = new android.content.Intent(context, ProOverlayPermissionSetupActivity.class);
        intent.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
        context.startActivity(intent);
    }

    /**
     * Single native start boundary for either Pro implementation.
     */
    public static StartResult start(Context context, Mode mode) {
        if (!validateOverlayAtEntry(context)) return StartResult.OVERLAY_PERMISSION;
        return startAfterValidation(context, mode);
    }

    /**
     * Starts a service after the caller has already performed the one entry
     * validation for this user action.
     */
    public static StartResult startAfterValidation(Context context, Mode mode) {
        if (context == null || !hasOverlay(context)) return StartResult.OVERLAY_PERMISSION;
        try {
            boolean started = mode == Mode.GTO_OBSERVER
                ? GtoObserverService.startIfAllowed(context)
                : SimpleAutomationService.startIfAllowed(context);
            return started ? StartResult.STARTED : StartResult.START_FAILED;
        } catch (Exception error) {
            return StartResult.START_FAILED;
        }
    }

    private static boolean refreshOverlayPermission(Context context, String reason) {
        if (context == null) return false;
        boolean liveBefore = ProOverlayProbeService.isSessionLive();
        boolean granted = queryOverlay(context);
        boolean live = liveBefore || ProOverlayProbeService.isSessionLive();
        synchronized (LOCK) {
            applyReading(granted, live);
            awaitingOverlaySettingsReturn = false;
            lastOverlayValidationAt = System.currentTimeMillis();
            lastOverlayValidationReason = reason == null ? "UNKNOWN" : reason;
        }
        return granted || ProOverlayProbeService.isActive();
    }

    /** The only place that asks Android whether NVU may draw over other apps. */
    private static boolean queryOverlay(Context context) {
        return NvuPermissionManager.hasOverlay(context.getApplicationContext());
    }

    /** Caller holds LOCK. */
    private static void applyReading(boolean granted, boolean captureSessionLive) {
        cachedOverlayPermission = granted;
        cachedPersistentGrant = ProOverlayAuthorizationPolicy.nextPersistentGrant(
            cachedPersistentGrant, granted, captureSessionLive);
        cachedPermissionIsTemporary = ProOverlayAuthorizationPolicy.isTemporaryGrant(
            granted, captureSessionLive, cachedPersistentGrant);
    }
}
