import { createHash } from "node:crypto";
import { normalizeSimulatorKey } from "./operationalWorkModePolicy";
import { isTrustedServerConfirmedTrip } from "./isCanonicalConfirmedTrip";
import { timingMillis, sanitizeProCaptureDiagnostic, type readProCycle } from "./proTimingAudit";

type Row = FirebaseFirestore.DocumentData;
type Evidence = { origin?:string; destination?:string; receiptHash?:string; imageHash?:string; cycleId?:string; cycleStarted?:number; contextEpoch?:string };
type Entry = { id: string; at: number; cents: number } & Evidence;
const routePart = (v:unknown) => String(v ?? "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ");
const validHash = (v:unknown) => typeof v==="string" && /^[0-9a-f]{64}$/i.test(v) ? v.toLowerCase() : "";
function evidenceFromRow(d:Row):Evidence {
  return {origin:routePart(d.origem || d.origin),destination:routePart(d.destino || d.destination),
    receiptHash:validHash(d.simpleReceiptHash),imageHash:validHash(d.proTimingAudit?.captureDiagnostic?.imageHash),
    cycleId:String(d.proTimingAudit?.cycleId || ""),cycleStarted:timingMillis(d.proTimingAudit?.startedAt),
    contextEpoch:String(d.simpleReceiptCaptureContextEpoch || "")};
}
/** Exact image/cycle evidence is a stronger conflict than price. */
export function strongCaptureConflict(a:Entry,b:Entry) {
  return Boolean((a.imageHash && a.imageHash===b.imageHash) || (a.cycleId && a.cycleId===b.cycleId));
}
/** Two receipts captured less than this apart cannot be two drives. Production
 * history (Dec/2026) showed legitimate repeated GTO deliveries on the same route,
 * with the same value and often the same OCR text, 1 to 10 minutes apart; only
 * the sub-minute pairs were re-captures of one result screen. */
export const MIN_SEPARATE_TRIP_MS = 60_000;
/** Kept with its code prefix: older apps classify the rejection by it. */
export const PRO_CONSECUTIVE_MESSAGE = "PRO_CONSECUTIVE_VALUE: Esta captura repete a viagem anterior " +
  "(mesmo valor em menos de 1 minuto ou a mesma imagem). O comprovante foi preservado para revisão do Sênior.";
const sameRoute = (a:Entry,b:Entry) => Boolean(a.origin && a.destination && a.origin===b.origin && a.destination===b.destination);
export function separatedInTime(a:Entry,b:Entry) {
  return Number.isSafeInteger(a.at) && Number.isSafeInteger(b.at) && a.at>0 && b.at>0 &&
    Math.abs(a.at-b.at)>=MIN_SEPARATE_TRIP_MS;
}
export function distinctCaptureEvidence(a:Entry,b:Entry) {
  if (strongCaptureConflict(a,b)) return false;
  // A repeated route pays the same value and usually renders the same receipt
  // text, so equal value alone is never evidence of a duplicate once the
  // captures are far enough apart to be separate deliveries.
  if (separatedInTime(a,b)) return true;
  const differentRoute=Boolean(a.origin && a.destination && b.origin && b.destination &&
    (a.origin!==b.origin || a.destination!==b.destination));
  const differentReceipt=Boolean(a.receiptHash && b.receiptHash && a.receiptHash!==b.receiptHash);
  // A new PRO cycle may begin seconds before the preceding receipt is finalized.
  // Distinctness therefore relies on separate cycle IDs, separate captured images,
  // and a changed route or receipt—not on cycle-start ordering versus prior capture.
  return Boolean(a.cycleId && b.cycleId && a.cycleId!==b.cycleId &&
    a.imageHash && b.imageHash && a.imageHash!==b.imageHash &&
    (differentRoute || differentReceipt));
}
/** The same delivery captured twice: same route and value, and either the exact
 * same capture/cycle or less than a minute apart. Such an attempt is a replay of
 * the confirmed trip, never a second trip and never a user-facing error. */
export function sameDeliveryCapture(a:Entry,b:Entry) {
  return a.cents===b.cents && sameRoute(a,b) && (strongCaptureConflict(a,b) || !separatedInTime(a,b));
}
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
  receiptHash?:string; contextEpoch?:string; cycle?:ReturnType<typeof readProCycle>; diagnostic?:unknown;
  /** Caller-owned: true only for a confirmed trip of this same operation whose
   * acknowledgement can be replayed for this attempt. */
  isMergeableDuplicate?:(tripId:string)=>boolean;
}):Promise<null | {blocked:true} | {blocked:false; legacyIncomplete:boolean; duplicateOf?:string}> {
  const simulator = normalizeSimulatorKey(input.simulator);
  if (!simulator) return null;
  const currency = knownCurrency(input.currency);
  const scope = hash(JSON.stringify(["pro_consecutive_v1",input.uid,simulator,currency]));
  const ref = db.collection("pro_consecutive_guards").doc(scope);
  const reviewRef = db.collection("pro_integrity_reviews").doc(hash(JSON.stringify([scope,input.attemptKey])));
  const [snapshot,review] = await Promise.all([tx.get(ref),tx.get(reviewRef)]);
  const diagnostic=sanitizeProCaptureDiagnostic(input.diagnostic,input.receivedAt);
  const current:Entry={id:input.tripId,at:input.capturedAt || input.receivedAt,cents:input.cents,
    origin:routePart(input.origin),destination:routePart(input.destination),receiptHash:validHash(input.receiptHash),
    imageHash:diagnostic?.imageHash || "",cycleId:input.cycle?.id || "",cycleStarted:input.cycle?.started || 0,
    contextEpoch:input.contextEpoch || ""};
  // Exclude server-assigned slot/trip ID and receive time: a legitimate replay
  // may allocate a different slot, but cannot alter the sealed capture.
  const fingerprint=hash(JSON.stringify([scope,input.attemptKey,input.companyId,input.jobId,input.contractId,
    input.capturedAt || 0,input.cents,input.origin.trim(),input.destination.trim(),current.receiptHash,current.imageHash,
    current.cycleId,current.cycleStarted,current.contextEpoch]));
  const oldReview=review.data() || {};
  const reviewMatches=!review.exists || (oldReview.driverId===input.uid && oldReview.companyId===input.companyId &&
    oldReview.jobId===input.jobId && oldReview.contractId===input.contractId && oldReview.simulator===simulator &&
    (oldReview.currency || "")===currency && oldReview.amountCents===input.cents &&
    String(oldReview.origin || "").trim()===input.origin.trim() && String(oldReview.destination || "").trim()===input.destination.trim() &&
    Number(oldReview.capturedAt || 0)===(input.capturedAt || 0) &&
    (!oldReview.fingerprint || oldReview.fingerprint===fingerprint));
  if(!reviewMatches) return {blocked:true as const};
  const saved = snapshot.data() || {};
  const entries:Entry[] = Array.isArray(saved.entries) ? saved.entries.filter((e:any)=>typeof e?.id==="string" && Number.isSafeInteger(e.at) && Number.isSafeInteger(e.cents)).sort(order) : [];
  let incomplete = saved.legacyIncomplete === true;
  let coverageStart = typeof saved.coverageStart === "number" ? saved.coverageStart : 0;
  let comparison = entries;
  if (!snapshot.exists || saved.version !== 2 || (coverageStart > 0 && current.at < coverageStart)) {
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
        if (at && Number.isSafeInteger(cents) && cents>0) byId.set(doc.id,{id:doc.id,at,cents,...evidenceFromRow(d)});
      }
      comparison=[...byId.values()].sort(order);
      coverageStart=0;
    } else if (!snapshot.exists) { comparison=[]; coverageStart=current.at; }
  }
  const outside = incomplete && coverageStart>0 && current.at<coverageStart;
  const neighbors=outside ? {prev:undefined,next:undefined} : consecutiveNeighbors(comparison,current);
  const conflicts=[neighbors.prev,neighbors.next].filter((e):e is Entry=>Boolean(e && e.cents===current.cents));
  // Check the whole retained window for reused exact capture evidence, including
  // a retry separated by another confirmed trip. This cannot be overridden.
  const strong=comparison.find(e=>e.id!==current.id && strongCaptureConflict(e,current));
  const match=strong || conflicts.find(e=>!distinctCaptureEvidence(e,current));
  const approved=review.exists && oldReview.status==="approved" && oldReview.fingerprint===fingerprint;
  const terminalReview=review.exists && ["rejected","registered"].includes(oldReview.status);
  const duplicateOf=!terminalReview && match && (!approved || strong) && sameDeliveryCapture(match,current) &&
    input.isMergeableDuplicate?.(match.id) ? match : undefined;
  if (duplicateOf) {
    // Nothing new is counted: the window and history keep only the original.
    if(review.exists) tx.update(reviewRef,{status:"registered",registeredTripId:duplicateOf.id,
      registeredAt:input.receivedAt,resolution:"duplicate_capture_merged"});
    return {blocked:false as const,legacyIncomplete:incomplete || outside,duplicateOf:duplicateOf.id};
  }
  // A pending review whose conflict no longer holds (the neighbours changed or the
  // rule now recognizes separate deliveries) is resolved by the same attempt.
  if (terminalReview || strong || (match && !approved)) {
    if (!review.exists && match) tx.create(reviewRef,{version:2,status:"pending_review",reason:"PRO_CONSECUTIVE_VALUE",
      fingerprint,strongConflict:Boolean(strong),captureEvidence:current,adjacentEvidence:match,
      driverId:input.uid,companyId:input.companyId,jobId:input.jobId,contractId:input.contractId,simulator,currency:currency || null,
      amountCents:input.cents,origin:input.origin,destination:input.destination,capturedAt:input.capturedAt || null,
      receivedAt:input.receivedAt,adjacentTripId:match.id,adjacentCapturedAt:match.at,
      chronologicalBasis:input.capturedAt?"capture":"server_received_fallback"});
    else if(review.exists && oldReview.status==="pending_review" && !oldReview.fingerprint)
      tx.update(reviewRef,{version:2,fingerprint,strongConflict:Boolean(strong),captureEvidence:current,
        adjacentEvidence:match || comparison.find(e=>e.id===oldReview.adjacentTripId) || null});
    else if(strong && review.exists && ["pending_review","approved"].includes(oldReview.status))
      tx.update(reviewRef,{status:"pending_review",strongConflict:true,adjacentTripId:strong.id,adjacentCapturedAt:strong.at,
        adjacentEvidence:strong, ...(approved?{approvalInvalidatedAt:input.receivedAt,approvalInvalidatedReason:"EXACT_CAPTURE_CONFLICT"}:{})});
    return {blocked:true as const};
  }
  if(review.exists) tx.update(reviewRef,{status:"registered",registeredTripId:input.tripId,
    registeredAt:input.receivedAt,resolution:approved?"senior_approved":"distinct_capture_evidence"});
  const all=[...new Map([...entries,...comparison,current].map(e=>[e.id,e])).values()].sort(order);
  const next=all.slice(-WINDOW);
  if (all.length>WINDOW) coverageStart=Math.max(coverageStart,next[0].at);
  const patch={version:2,entries:next,coverageStart,legacyIncomplete:incomplete,updatedAt:input.receivedAt};
  if(snapshot.exists) tx.update(ref,patch); else tx.create(ref,patch);
  return {blocked:false as const,legacyIncomplete:incomplete || outside};
}
