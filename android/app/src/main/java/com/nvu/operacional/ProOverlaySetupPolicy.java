package com.nvu.operacional;

/**
 * Order of the guided Android Settings flow that enables the permanent Pro bubble.
 *
 * Since Android 13 an app installed from an APK (outside an app store) may be treated as a
 * "restricted setting" app. The overlay switch stays blocked until the driver chooses
 * "Permitir configurações restritas" in the app info screen, and that menu entry only appears
 * after the blocked switch was tried once. The order is therefore fixed by Android:
 * try the switch, unlock in app info, switch it on. This policy only decides where the guide
 * starts (resuming what the driver already did) and what follows a return from Settings.
 * The app cannot lift the restriction itself and must not try to.
 */
public final class ProOverlaySetupPolicy {
    public enum Step { OVERLAY_TRY, UNLOCK_RESTRICTED, OVERLAY_ENABLE, DONE }

    /** First Android release with the "restricted settings" protection. */
    static final int RESTRICTED_SETTINGS_API = 33;
    /** Progress older than this is ignored: the device state may have changed since. */
    static final long PROGRESS_TTL_MS = 7L * 24L * 60L * 60L * 1000L;

    private ProOverlaySetupPolicy() {}

    public static boolean hasRestrictedUnlockStep(int sdkInt) {
        return sdkInt >= RESTRICTED_SETTINGS_API;
    }

    /**
     * Where the guide opens. {@code triedAt} is when the driver last came back from the overlay
     * switch without the permission; {@code unlockOpenedAt} is when the app info screen was last
     * opened after that. Zero means "never".
     */
    public static Step startStep(boolean granted, int sdkInt, long triedAt, long unlockOpenedAt, long now) {
        if (granted) return Step.DONE;
        // Before Android 13 there is nothing to unlock: the switch itself is the only step.
        if (!hasRestrictedUnlockStep(sdkInt)) return Step.OVERLAY_ENABLE;
        boolean triedRecently = isRecent(triedAt, now);
        boolean unlockedAfterTry = isRecent(unlockOpenedAt, now) && unlockOpenedAt >= triedAt;
        if (triedRecently && unlockedAfterTry) return Step.OVERLAY_ENABLE;
        if (triedRecently) return Step.UNLOCK_RESTRICTED;
        return Step.OVERLAY_TRY;
    }

    /** What to show after the driver returns from the Android screen opened for {@code from}. */
    public static Step stepAfterReturn(Step from, boolean granted, int sdkInt) {
        if (granted) return Step.DONE;
        switch (from) {
            case OVERLAY_TRY:
                // The blocked switch was tried: that is what makes the unlock entry available.
                return hasRestrictedUnlockStep(sdkInt) ? Step.UNLOCK_RESTRICTED : Step.OVERLAY_ENABLE;
            case UNLOCK_RESTRICTED:
                return Step.OVERLAY_ENABLE;
            case OVERLAY_ENABLE:
                // Still blocked after the last step: the unlock did not take effect, repeat it.
                return hasRestrictedUnlockStep(sdkInt) ? Step.UNLOCK_RESTRICTED : Step.OVERLAY_ENABLE;
            default:
                return from;
        }
    }

    /** True when a return from {@code from} without the permission means the flow is stuck. */
    public static boolean isStillBlockedAfter(Step from) {
        return from == Step.OVERLAY_ENABLE;
    }

    /** Numbered steps shown to the driver for this Android release. */
    public static int totalSteps(int sdkInt) {
        return hasRestrictedUnlockStep(sdkInt) ? 3 : 1;
    }

    /** 1-based position of {@code step} in the list shown for this Android release. */
    public static int positionOf(Step step, int sdkInt) {
        if (!hasRestrictedUnlockStep(sdkInt)) return 1;
        switch (step) {
            case OVERLAY_TRY: return 1;
            case UNLOCK_RESTRICTED: return 2;
            default: return 3;
        }
    }

    private static boolean isRecent(long at, long now) {
        return at > 0L && now >= at && now - at <= PROGRESS_TTL_MS;
    }
}
