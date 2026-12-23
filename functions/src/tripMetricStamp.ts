import * as functions from "firebase-functions/v1";
import * as admin from "./firebaseAdmin";
import { CALLABLE_REGIONS, isWarmPing } from "./callableRegions";
import { requireActiveSenior } from "./seniorAccountCommands";
import { tripMetricStamp, tripMetricStampIsCurrent } from "./tripMetricDate";

const HISTORY = "historico_viagens";
const BACKFILL_MAX_PAGE = 400;

/** The Firestore fields written for one trip. */
export function tripMetricStampFields(trip: FirebaseFirestore.DocumentData) {
  const stamp = tripMetricStamp(trip);
  return {
    metricAt: admin.firestore.Timestamp.fromMillis(stamp.metricAtMs),
    metricAtSource: stamp.metricAtSource,
    metricAtVersion: stamp.metricAtVersion,
  };
}

/**
 * Keeps `metricAt` (the date that decides the trip's day, week and month) on every trip, whoever wrote it: the
 * callables, a senior edit or a future writer. It writes only when the stored value differs, and only if the trip
 * did not change again meanwhile (the later write has its own event), so it converges and never loops.
 * The other triggers on historico_viagens ignore a write that changed only the stamp.
 */
export const stampTripMetricAtOnWrite = functions.firestore
  .document(`${HISTORY}/{tripId}`)
  .onWrite(async (change) => {
    if (!change.after.exists) return;
    const data = change.after.data() || {};
    if (tripMetricStampIsCurrent(data)) return;
    try {
      await change.after.ref.update(tripMetricStampFields(data), { lastUpdateTime: change.after.updateTime });
    } catch (error) {
      const code = (error as { code?: unknown })?.code;
      // 9 = FAILED_PRECONDITION (changed again: its own event stamps it), 5 = NOT_FOUND (deleted meanwhile).
      if (code === 9 || code === 5 || code === "failed-precondition" || code === "not-found") return;
      throw error;
    }
  });

/**
 * One-time stamp of the trips written before `metricAt` existed. Senior only, one page per call, resumable with the
 * returned cursor. `dryRun` only counts. A stamped trip changes nothing else, and every trigger on the collection
 * ignores that write, so rankings, news, rewards, competitions and achievements are not recomputed.
 */
export const backfillTripMetricAt = functions.region(...CALLABLE_REGIONS)
  .runWith({ timeoutSeconds: 540, memory: "512MB" })
  .https.onCall(async (data, context) => {
    if (isWarmPing(data)) return { warm: true };
    await requireActiveSenior(context);
    const dryRun = data?.dryRun !== false;
    const pageSize = Math.max(1, Math.min(BACKFILL_MAX_PAGE, Math.trunc(Number(data?.pageSize) || BACKFILL_MAX_PAGE)));
    const cursor = typeof data?.cursor === "string" && data.cursor.trim() ? data.cursor.trim() : "";
    return runTripMetricBackfillPage(admin.firestore(), { dryRun, pageSize, cursor });
  });

export async function runTripMetricBackfillPage(
  db: FirebaseFirestore.Firestore,
  { dryRun, pageSize, cursor }: { dryRun: boolean; pageSize: number; cursor: string },
) {
  let query = db.collection(HISTORY).orderBy(admin.firestore.FieldPath.documentId()).limit(pageSize);
  if (cursor) query = query.startAfter(cursor);
  const page = await query.get();
  const pending = page.docs.filter((row) => !tripMetricStampIsCurrent(row.data()));
  if (!dryRun && pending.length) {
    const batch = db.batch();
    pending.forEach((row) => batch.update(row.ref, tripMetricStampFields(row.data())));
    await batch.commit();
  }
  const last = page.docs[page.docs.length - 1];
  return {
    success: true,
    dryRun,
    scanned: page.size,
    needingStamp: pending.length,
    stamped: dryRun ? 0 : pending.length,
    nextCursor: page.size === pageSize && last ? last.id : null,
  };
}
