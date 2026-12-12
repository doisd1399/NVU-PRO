package com.nvu.operacional;

/** Pure policy: resource savings never slow ordered freight frames or critical OCR. */
final class GtoAdaptiveResourcePolicy {
    static final int NORMAL = 0, BALANCED = 1, LIGHT = 2;
    private GtoAdaptiveResourcePolicy() {}

    static int profile(boolean lowRamDevice, long totalBytes, boolean memoryPressure, boolean hot) {
        if (lowRamDevice || memoryPressure || hot || (totalBytes > 0 && totalBytes <= 4L * 1024 * 1024 * 1024)) return LIGHT;
        if (totalBytes > 0 && totalBytes <= 6L * 1024 * 1024 * 1024) return BALANCED;
        return NORMAL;
    }

    static String label(int profile) {
        return profile == LIGHT ? "LIGHT" : profile == BALANCED ? "BALANCED" : "NORMAL";
    }

    static long visualInterval(long original, int profile, boolean nonCritical) {
        if (!nonCritical) return original;
        return profile == LIGHT ? Math.max(original, 64L)
            : profile == BALANCED ? Math.max(original, 48L) : original;
    }

    static long geometryInterval(long original, int profile, boolean stableNonCritical) {
        if (!stableNonCritical) return original;
        return profile == LIGHT ? Math.max(original, 80L)
            : profile == BALANCED ? Math.max(original, 48L) : Math.max(original, 32L);
    }

    static boolean publishDiagnostic(long now, long last, boolean changed) {
        return changed || last <= 0L || now < last || now - last >= 1000L;
    }
}
