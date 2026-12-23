/**
 * The one date policy that decides in which day, week and month a trip counts. The app (src/lib/tripMetricPolicy.ts)
 * and the server use this same code, so the server can store the result on the trip (`metricAt`) and the app can ask
 * Firestore for a period instead of downloading the whole history.
 *
 * Shared code, no Firebase imports: it runs in the browser and in Cloud Functions.
 */
export interface TripMetricDateResult {
  date: Date;
  source: string | null;
  valid: boolean;
}

/** Bump when the policy below changes: trips stamped with an older version are re-stamped by the trigger. */
export const TRIP_METRIC_AT_VERSION = 1;

/**
 * Local date strings without a time zone are read in the device's zone by the app and in UTC by the server, so the
 * stored `metricAt` can differ from the app's date by up to 14 h. A period query widens its window by this margin and
 * the app then filters the rows with the exact policy, so no trip of the period is left out.
 */
export const TRIP_METRIC_AT_QUERY_MARGIN_MS = 3 * 24 * 60 * 60 * 1000;

function parseLocalDate(candidate: any): Date | null {
  if (!candidate) return null;
  const parsed = candidate instanceof Date ? candidate : new Date(candidate);
  return !Number.isNaN(parsed.getTime()) && parsed.getTime() > 0 ? parsed : null;
}

function parseSelectedDate(rawDate: any): Date | null {
  if (!rawDate) return null;
  if (rawDate instanceof Date) return rawDate.getTime() > 0 ? rawDate : null;
  if (typeof rawDate?.toDate === "function") {
    const parsed = rawDate.toDate();
    return parsed instanceof Date && parsed.getTime() > 0 ? parsed : null;
  }
  if (rawDate?.seconds) {
    const parsed = new Date(Number(rawDate.seconds) * 1000);
    return parsed.getTime() > 0 ? parsed : null;
  }
  const parsed = new Date(rawDate);
  return !Number.isNaN(parsed.getTime()) && parsed.getTime() > 0 ? parsed : null;
}

/** The one date policy used by historical metrics and the read-only diagnostic. */
export function getTripMetricDateResult(trip: any): TripMetricDateResult {
  if (trip?.simpleAutomation === true && trip?.proTimingAudit?.version === 1) {
    const captured = parseSelectedDate(trip.proTimingAudit.capturedAt);
    if (captured) return {date:captured,source:"proTimingAudit.capturedAt",valid:true};
  }
  const localDateCandidates: [string, any][] = [
    ["createdAtLocal", trip?.createdAtLocal],
    ["localCreatedAt", trip?.localCreatedAt],
    ["offlineCreatedAt", trip?.offlineCreatedAt],
    ["completedAtLocal", trip?.completedAtLocal],
  ];
  for (const [source, candidate] of localDateCandidates) {
    const parsed = parseLocalDate(candidate);
    if (parsed) return { date: parsed, source, valid: true };
  }

  const completedAtDate = trip?.completedAt?.toDate?.();
  const fallbackCandidates: [string, any][] = [
    ["completedAt", completedAtDate || trip?.completedAt],
    ["serverValidatedAt", trip?.serverValidatedAt],
    ["dataFechamento", trip?.dataFechamento],
    ["date", trip?.date],
    ["dataLancamento", trip?.dataLancamento],
    ["createdAt", trip?.createdAt],
  ];
  const selected = fallbackCandidates.find(([, value]) => Boolean(value));
  if (!selected) return { date: new Date(0), source: null, valid: false };
  const [source, rawDate] = selected;
  const parsed = parseSelectedDate(rawDate);
  return parsed
    ? { date: parsed, source, valid: true }
    : { date: new Date(0), source, valid: false };
}

/** Fields the server stamps on every trip; a write that changes only these is the stamp itself. */
export const TRIP_METRIC_STAMP_FIELDS = ["metricAt", "metricAtVersion", "metricAtSource"] as const;

/**
 * The stamp for one trip: milliseconds of the policy date (0 when the trip has no valid date, so every trip carries
 * the field and "all trips are stamped" can be proven with two counts), its source and the policy version.
 */
export function tripMetricStamp(trip: any): { metricAtMs: number; metricAtSource: string | null; metricAtVersion: number } {
  const result = getTripMetricDateResult(trip);
  const ms = result.valid ? result.date.getTime() : 0;
  return {
    metricAtMs: Number.isFinite(ms) && ms > 0 ? ms : 0,
    metricAtSource: result.valid ? result.source : null,
    metricAtVersion: TRIP_METRIC_AT_VERSION,
  };
}

function stampValueMs(value: any): number | null {
  if (value == null) return null;
  if (typeof value?.toMillis === "function") return value.toMillis();
  if (value instanceof Date) return value.getTime();
  if (typeof value?.seconds === "number") return value.seconds * 1000 + Math.floor(Number(value.nanoseconds || 0) / 1e6);
  return null;
}

/** True when the stored stamp already matches the trip: no write is needed. */
export function tripMetricStampIsCurrent(trip: any): boolean {
  if (!trip) return true;
  const expected = tripMetricStamp(trip);
  return trip.metricAtVersion === expected.metricAtVersion &&
    stampValueMs(trip.metricAt) === expected.metricAtMs &&
    (trip.metricAtSource ?? null) === expected.metricAtSource;
}

/**
 * True when a write changed nothing but the stamp. Every trigger on historico_viagens returns early on these writes,
 * so stamping (and the one-time backfill) never repeats rankings, news, rewards, competitions or achievements.
 */
export function isTripMetricStampOnlyChange(before: any, after: any): boolean {
  if (!before || !after) return false;
  const stamp = new Set<string>(TRIP_METRIC_STAMP_FIELDS);
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  let stampChanged = false;
  for (const key of keys) {
    if (sameValue(before[key], after[key])) continue;
    if (!stamp.has(key)) return false;
    stampChanged = true;
  }
  return stampChanged;
}

function sameValue(a: any, b: any): boolean {
  if (a === b) return true;
  if (a == null || b == null) return false;
  if (typeof a?.isEqual === "function") {
    try { return a.isEqual(b); } catch { return false; }
  }
  if (typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ak = Object.keys(a), bk = Object.keys(b);
  if (ak.length !== bk.length) return false;
  return ak.every((key) => Object.prototype.hasOwnProperty.call(b, key) && sameValue(a[key], b[key]));
}
