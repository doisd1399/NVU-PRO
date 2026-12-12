package com.nvu.operacional;

import org.junit.Test;
import static org.junit.Assert.*;

public class GtoAdaptiveResourcePolicyTest {
    private static final long GB = 1024L * 1024 * 1024;

    @Test public void choosesConservativeProfileOnPressureOrHeat() {
        assertEquals(GtoAdaptiveResourcePolicy.LIGHT, GtoAdaptiveResourcePolicy.profile(false, 8 * GB, true, false));
        assertEquals(GtoAdaptiveResourcePolicy.LIGHT, GtoAdaptiveResourcePolicy.profile(false, 8 * GB, false, true));
        assertEquals(GtoAdaptiveResourcePolicy.LIGHT, GtoAdaptiveResourcePolicy.profile(true, 8 * GB, false, false));
        assertEquals(GtoAdaptiveResourcePolicy.LIGHT, GtoAdaptiveResourcePolicy.profile(false, 4 * GB, false, false));
        assertEquals(GtoAdaptiveResourcePolicy.BALANCED, GtoAdaptiveResourcePolicy.profile(false, 6 * GB, false, false));
        assertEquals(GtoAdaptiveResourcePolicy.NORMAL, GtoAdaptiveResourcePolicy.profile(false, 8 * GB, false, false));
    }

    @Test public void criticalCadenceRemainsIdenticalInEveryProfile() {
        for (int profile = 0; profile <= 2; profile++) {
            assertEquals(32L, GtoAdaptiveResourcePolicy.visualInterval(32L, profile, false));
            assertEquals(16L, GtoAdaptiveResourcePolicy.geometryInterval(16L, profile, false));
        }
        assertEquals(64L, GtoAdaptiveResourcePolicy.visualInterval(32L, GtoAdaptiveResourcePolicy.LIGHT, true));
        assertEquals(80L, GtoAdaptiveResourcePolicy.geometryInterval(16L, GtoAdaptiveResourcePolicy.LIGHT, true));
    }

    @Test public void stateChangesArePublishedImmediately() {
        assertTrue(GtoAdaptiveResourcePolicy.publishDiagnostic(101L, 100L, true));
        assertFalse(GtoAdaptiveResourcePolicy.publishDiagnostic(101L, 100L, false));
        assertTrue(GtoAdaptiveResourcePolicy.publishDiagnostic(1100L, 100L, false));
        assertTrue(GtoAdaptiveResourcePolicy.publishDiagnostic(90L, 100L, false));
        assertTrue(GtoAdaptiveResourcePolicy.publishDiagnostic(100L, 0L, false));
    }
}
