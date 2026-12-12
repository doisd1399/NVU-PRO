package com.nvu.operacional;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class GtoManualFinishCapturePolicyTest {
    @Test
    public void partialSemanticEvidenceResetsTheEmptyFrameBudget() {
        assertEquals(0, GtoManualFinishCapturePolicy.nextAttemptCount(3, true));
        assertEquals(0, GtoManualFinishCapturePolicy.nextAttemptCount(60, true));
        assertFalse(GtoManualFinishCapturePolicy.shouldFail(60, 7_999L, true));
    }

    @Test
    public void emptyFramesHaveAHighBoundedRetryBudget() {
        assertEquals(60, GtoManualFinishCapturePolicy.MAX_EMPTY_ATTEMPTS);
        assertEquals(59, GtoManualFinishCapturePolicy.nextAttemptCount(58, false));
        assertFalse(GtoManualFinishCapturePolicy.shouldFail(59, 7_000L, false));
        assertTrue(GtoManualFinishCapturePolicy.shouldFail(60, 7_000L, false));
    }

    @Test
    public void timeoutAlwaysEndsAStalledManualCapture() {
        assertEquals(8_000L, GtoManualFinishCapturePolicy.TIMEOUT_MS);
        assertTrue(GtoManualFinishCapturePolicy.shouldFail(0, 8_000L, false));
        assertTrue(GtoManualFinishCapturePolicy.shouldFail(0, 8_000L, true));
    }

    @Test
    public void ordinaryEmptyReadsIncrementOnlyTheEmptyFrameCounter() {
        assertEquals(1, GtoManualFinishCapturePolicy.nextAttemptCount(0, false));
        assertEquals(2, GtoManualFinishCapturePolicy.nextAttemptCount(1, false));
        assertEquals(0, GtoManualFinishCapturePolicy.nextAttemptCount(2, true));
    }
}
