package com.nvu.operacional;

/**
 * Bounded retry policy for the manual GTO completion capture.
 *
 * OCR can return only one semantic anchor on an individual frame (for example
 * "Concluído" before the payout line). Such a partial read is progress, not a
 * failed capture, and must not consume the empty-frame retry budget.
 */
final class GtoManualFinishCapturePolicy {
    static final long TIMEOUT_MS = 8_000L;
    static final int MAX_EMPTY_ATTEMPTS = 60;

    private GtoManualFinishCapturePolicy() {}

    static int nextAttemptCount(int attempts, boolean partialSemanticEvidence) {
        return partialSemanticEvidence ? 0 : Math.max(0, attempts) + 1;
    }

    static boolean shouldFail(int attempts, long elapsedMs, boolean partialSemanticEvidence) {
        if (elapsedMs >= TIMEOUT_MS) return true;
        return !partialSemanticEvidence && attempts >= MAX_EMPTY_ATTEMPTS;
    }
}
