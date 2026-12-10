import { createHash } from "node:crypto";
import { normalizeSimulatorKey } from "./operationalWorkModePolicy";
import { isTrustedServerConfirmedTrip } from "./isCanonicalConfirmedTrip";
import { timingMillis } from "./proTimingAudit";

type Row = FirebaseFirestore.DocumentData;
type Entry = { id: string; at: number; cents: number };
const hash = (v: string) => createHash("sha256").update(v).digest("hex");
const WINDOW = 256, LEGACY_LIMIT = 1001;
const knownCurrency = (v: unknown) => ["BRL","EUR","USD"].includes(String(v || "").toUpperCase()) ? String(v).toUpperCase() : "";
const sim = (d: Row) => normalizeSimulatorKey(d.simulatorKey || d.simulatorId || d.simulatorCode || d.simuladorCodigo || d.simuladorNome || d.simulatorName);
const currencyOf = (d: Row) => d.currencyEvidenceStatus === "unknown" || d.currencyEvidenceStatus === "conflict" ? "" : knownCurrency(d.currency || d.simpleReceiptCurrency);
const atOf = (d: Row) => timingMillis(d.proTimingAudit?.capturedAt) || timingMillis(d.simpleReceiptCapturedAt) || timingMillis(d.completedAtLocal) || timingMillis(d.createdAtLocal) || timingMillis(d.serverValidatedAt) || timingMillis(d.completedAt) || timingMillis(d.createdAt);
const order = (a:Entry,b:Entry) => a.at-b.at || a.id.localeCompare(b.id);
export function consecutiveNeighbors(entries: Entry[], current: Entry) {
  const sorted = entries.filter(e => e.id !== current.id).sort(order);
  let prev: Entry | undefined, next: Entry | undefined;
  for (const e of sorted) {
    if (order(e,current)<0) prev=e;
    else { next=e; break; }
  }
  const match = [prev,next].find(e=>e?.cents===current.cents);
  return {prev,next,match};
}
// Single server-owned document serializes both callables across companies and regions.
// Recent chronological window bounds ordinary reads; old offline captures and first use
// bootstrap from confirmed history. If the bounded legacy scan is incomplete, do not
// infer a match from a partial history. New accepted entries are still guarded.
export async function checkProConsecutiveValue(db: FirebaseFirestore.Firestore, tx: FirebaseFirestore.Transaction, input: {
  uid:string; companyId:string; jobId:string; contractId:string; simulator:string; currency:string;
  tripId:string; attemptKey:string; capturedAt:number; receivedAt:number; cents:number; origin:string; destination:string;
}) {
  const simulator = normalizeSimulatorKey(input.simulator);
  if (!simulator) return null;
  const currency = knownCurrency(input.currency);
  const scope = hash(JSON.stringify(["pro_consecutive_v1",input.uid,simulator,currency]));
  const ref = db.collection("pro_consecutive_guards").doc(scope);
  const reviewRef = db.collection("pro_integrity_reviews").doc(hash(JSON.stringify([scope,input.attemptKey])));
  const [snapshot,review] = await Promise.all([tx.get(ref),tx.get(reviewRef)]);
  const current:Entry={id:input.tripId,at:input.capturedAt || input.receivedAt,cents:input.cents};
  const saved = snapshot.data() || {};
  const entries:Entry[] = Array.isArray(saved.entries) ? saved.entries.filter((e:any)=>typeof e?.id==="string" && Number.isSafeInteger(e.at) && Number.isSafeInteger(e.cents)).sort(order) : [];
  let incomplete = saved.legacyIncomplete === true;
  let coverageStart = typeof saved.coverageStart === "number" ? saved.coverageStart : 0;
  let comparison = entries;
  if (!snapshot.exists || (coverageStart > 0 && current.at < coverageStart)) {
    const history = db.collection("historico_viagens");
    const scans = await Promise.all([tx.get(history.where("driverId","==",input.uid).limit(LEGACY_LIMIT)),
      tx.get(history.where("motoristaId","==",input.uid).limit(LEGACY_LIMIT))]);
    incomplete = scans.some(q=>q.docs.length>=LEGACY_LIMIT);
    if (!incomplete) {
      const byId = new Map(entries.map(e=>[e.id,e]));
      for(const doc of scans.flatMap(q=>q.docs)) {
        const d=doc.data();
        if (d.simpleAutomation !== true || !isTrustedServerConfirmedTrip(d) ||
          String(d.driverId || d.motoristaId || "")!==input.uid || sim(d)!==simulator || currencyOf(d)!==currency) continue;
        const at=atOf(d), cents=Number(d.valorCents ?? Number(d.valor)*100);
        if (at && Number.isSafeInteger(cents) && cents>0 && !byId.has(doc.id)) byId.set(doc.id,{id:doc.id,at,cents});
      }
      comparison=[...byId.values()].sort(order);
      coverageStart=0;
    } else if (!snapshot.exists) { comparison=[]; coverageStart=current.at; }
  }
  const outside = incomplete && coverageStart>0 && current.at<coverageStart;
  const match = outside ? undefined : consecutiveNeighbors(comparison,current).match;
  if (review.exists || match) {
    if (!review.exists && match) tx.create(reviewRef,{version:1,status:"pending_review",reason:"PRO_CONSECUTIVE_VALUE",
      driverId:input.uid,companyId:input.companyId,jobId:input.jobId,contractId:input.contractId,simulator,currency:currency || null,
      amountCents:input.cents,origin:input.origin,destination:input.destination,capturedAt:input.capturedAt || null,
      receivedAt:input.receivedAt,adjacentTripId:match.id,adjacentCapturedAt:match.at,
      chronologicalBasis:input.capturedAt?"capture":"server_received_fallback"});
    return {blocked:true as const};
  }
  const all=[...new Map([...comparison,...entries,current].map(e=>[e.id,e])).values()].sort(order);
  const next=all.slice(-WINDOW);
  if (all.length>WINDOW) coverageStart=Math.max(coverageStart,next[0].at);
  const patch={version:1,entries:next,coverageStart,legacyIncomplete:incomplete,updatedAt:input.receivedAt};
  if(snapshot.exists) tx.update(ref,patch); else tx.create(ref,patch);
  return {blocked:false as const,legacyIncomplete:incomplete || outside};
}
