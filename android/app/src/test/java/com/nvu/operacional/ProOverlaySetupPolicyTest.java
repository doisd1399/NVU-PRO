package com.nvu.operacional;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import com.nvu.operacional.ProOverlaySetupPolicy.Step;
import org.junit.Test;

public class ProOverlaySetupPolicyTest {
    private static final int ANDROID_12 = 32;
    private static final int ANDROID_13 = 33;
    private static final int ANDROID_16 = 36;
    private static final long NOW = 1_800_000_000_000L;
    private static final long HOUR = 60L * 60L * 1000L;
    private static final long DAY = 24L * HOUR;

    @Test public void grantedPermissionNeedsNoGuide() {
        assertEquals(Step.DONE, ProOverlaySetupPolicy.startStep(true, ANDROID_16, 0L, 0L, NOW));
        assertEquals(Step.DONE, ProOverlaySetupPolicy.stepAfterReturn(Step.OVERLAY_ENABLE, true, ANDROID_16));
    }

    @Test public void freshInstallStartsByTryingTheBlockedSwitch() {
        assertEquals(Step.OVERLAY_TRY, ProOverlaySetupPolicy.startStep(false, ANDROID_13, 0L, 0L, NOW));
    }

    @Test public void theOrderImposedByAndroidIsTryUnlockEnable() {
        Step second = ProOverlaySetupPolicy.stepAfterReturn(Step.OVERLAY_TRY, false, ANDROID_16);
        assertEquals(Step.UNLOCK_RESTRICTED, second);
        assertEquals(Step.OVERLAY_ENABLE, ProOverlaySetupPolicy.stepAfterReturn(second, false, ANDROID_16));
    }

    @Test public void stillBlockedAfterTheLastStepRepeatsTheUnlock() {
        assertEquals(Step.UNLOCK_RESTRICTED, ProOverlaySetupPolicy.stepAfterReturn(Step.OVERLAY_ENABLE, false, ANDROID_16));
        assertTrue(ProOverlaySetupPolicy.isStillBlockedAfter(Step.OVERLAY_ENABLE));
        assertFalse(ProOverlaySetupPolicy.isStillBlockedAfter(Step.OVERLAY_TRY));
        assertFalse(ProOverlaySetupPolicy.isStillBlockedAfter(Step.UNLOCK_RESTRICTED));
    }

    @Test public void reopeningResumesWhereTheDriverStopped() {
        long tried = NOW - 2 * HOUR;
        assertEquals(Step.UNLOCK_RESTRICTED, ProOverlaySetupPolicy.startStep(false, ANDROID_16, tried, 0L, NOW));
        long unlocked = NOW - HOUR;
        assertEquals(Step.OVERLAY_ENABLE, ProOverlaySetupPolicy.startStep(false, ANDROID_16, tried, unlocked, NOW));
    }

    @Test public void anUnlockOlderThanTheLastTryDoesNotCount() {
        long unlocked = NOW - 3 * HOUR;
        long triedAgain = NOW - HOUR;
        assertEquals(Step.UNLOCK_RESTRICTED, ProOverlaySetupPolicy.startStep(false, ANDROID_16, triedAgain, unlocked, NOW));
    }

    @Test public void staleProgressIsIgnored() {
        long old = NOW - 8 * DAY;
        assertEquals(Step.OVERLAY_TRY, ProOverlaySetupPolicy.startStep(false, ANDROID_16, old, old, NOW));
    }

    @Test public void progressFromTheFutureIsIgnored() {
        assertEquals(Step.OVERLAY_TRY, ProOverlaySetupPolicy.startStep(false, ANDROID_16, NOW + HOUR, 0L, NOW));
    }

    @Test public void beforeAndroid13ThereIsASingleStep() {
        assertFalse(ProOverlaySetupPolicy.hasRestrictedUnlockStep(ANDROID_12));
        assertTrue(ProOverlaySetupPolicy.hasRestrictedUnlockStep(ANDROID_13));
        assertEquals(Step.OVERLAY_ENABLE, ProOverlaySetupPolicy.startStep(false, ANDROID_12, 0L, 0L, NOW));
        assertEquals(Step.OVERLAY_ENABLE, ProOverlaySetupPolicy.stepAfterReturn(Step.OVERLAY_ENABLE, false, ANDROID_12));
        assertEquals(1, ProOverlaySetupPolicy.totalSteps(ANDROID_12));
        assertEquals(1, ProOverlaySetupPolicy.positionOf(Step.OVERLAY_ENABLE, ANDROID_12));
    }

    @Test public void restrictedSettingsListThreeNumberedSteps() {
        assertEquals(3, ProOverlaySetupPolicy.totalSteps(ANDROID_16));
        assertEquals(1, ProOverlaySetupPolicy.positionOf(Step.OVERLAY_TRY, ANDROID_16));
        assertEquals(2, ProOverlaySetupPolicy.positionOf(Step.UNLOCK_RESTRICTED, ANDROID_16));
        assertEquals(3, ProOverlaySetupPolicy.positionOf(Step.OVERLAY_ENABLE, ANDROID_16));
    }
}
