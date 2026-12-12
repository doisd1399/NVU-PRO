const NON_ACTIONABLE_PRO_TIMING_FLAGS = new Set([
  "START_NOT_RECORDED",
  "DELAYED_SYNC",
  "SHORT_REPORTED_DURATION",
  "CAPTURE_DURING_REPORTED_CYCLE",
]);

/** Legacy records may still contain flags from the old start-time heuristic.
 * Only actionable capture/finalization evidence should keep the temporal banner visible. */
export function actionableProTimingFlags(audit: any): string[] {
  if (!Array.isArray(audit?.flags)) return [];
  return audit.flags.filter((flag: unknown): flag is string =>
    typeof flag === "string" && !NON_ACTIONABLE_PRO_TIMING_FLAGS.has(flag));
}

export function hasActionableProTimingReview(audit: any): boolean {
  if (audit?.reviewStatus !== "review") return false;
  // Unknown legacy review records remain visible rather than being silently hidden.
  if (!Array.isArray(audit.flags) || audit.flags.length === 0) return true;
  return actionableProTimingFlags(audit).length > 0;
}
