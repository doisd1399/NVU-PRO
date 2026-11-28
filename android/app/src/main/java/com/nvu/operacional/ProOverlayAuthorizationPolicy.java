package com.nvu.operacional;

/**
 * Overlay authorization rules for the Pro bubble.
 *
 * Android can report {@code Settings.canDrawOverlays == true} for two different reasons:
 * the driver switched "Sobrepor a outros apps" on (persistent), or an authorized screen
 * capture session is alive and the system lends the overlay to it (temporary). A reading
 * taken while a capture session is alive cannot tell them apart, so the persistent value
 * is only ever updated by readings taken while no session exists.
 */
public final class ProOverlayAuthorizationPolicy {
    private ProOverlayAuthorizationPolicy() {}

    /** A temporary overlay grant ends with its authorized projection. */
    public static boolean isAuthorized(Boolean cachedGrant, boolean temporaryGrant, boolean projectionActive) {
        return projectionActive || (Boolean.TRUE.equals(cachedGrant) && !temporaryGrant);
    }

    /**
     * Value to keep as "the driver enabled the overlay in Android Settings" after a reading.
     * While a capture session is alive the reading is ambiguous, so the previous value stays
     * (null means unknown).
     */
    public static Boolean nextPersistentGrant(Boolean previousPersistent, boolean granted, boolean captureSessionLive) {
        return captureSessionLive ? previousPersistent : Boolean.valueOf(granted);
    }

    /**
     * A granted reading belongs to the capture session only when the session is alive and the
     * driver is not already known to hold the persistent permission. Unknown counts as temporary
     * so a bubble can never outlive its session by mistake.
     */
    public static boolean isTemporaryGrant(boolean granted, boolean captureSessionLive, Boolean persistentGrant) {
        return granted && captureSessionLive && !Boolean.TRUE.equals(persistentGrant);
    }

    /** Status reported to the Web layer: only the grant the driver gave in Android Settings. */
    public static boolean isPersistentGrant(Boolean persistentGrant) {
        return Boolean.TRUE.equals(persistentGrant);
    }
}
