import { createHash } from "node:crypto";

type Row = Record<string, any>;
const hash = (v: string) => createHash("sha256").update(v).digest("hex");
const normalize = (v: unknown) => String(v ?? "").trim().toLowerCase();
export function timingMillis(v: any): number {
  const n = typeof v?.toMillis === "function" ? v.toMillis() : typeof v === "number" ? v : Date.parse(String(v || ""));
  return Number.isSafeInteger(n) && n > 0 && n <= 8.64e15 ? n : 0;
}
export function validProCapture(value: unknown, now: number): number {
  const n = timingMillis(value);
  return n && n <= now + 300000 ? n : 0;
}
// Client-reported route selection is NOT independent evidence of game movement.
export function readProCycle(input: Row, capture: number, now: number) {
  const id = input.proCycleId;
  if (id == null || id === "") return null;
  if (typeof id !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)) throw Error("PRO_CYCLE_INVALID");
  const started = validProCapture(input.proTripStartedAt, now);
  const duration = input.proElapsedMs;
  if (!capture || !started || started > capture || !Number.isSafeInteger(duration) || duration < 0 ||
      Math.abs(capture - started - duration) > 120000) throw Error("PRO_CYCLE_CLOCK_CONFLICT");
  return { id: id.toLowerCase(), started, duration: Number(duration) };
}
export const proCycleKey = (uid: string, id: string) => hash(JSON.stringify(["pro_cycle_v1",uid,id]));
export function sanitizeProCaptureDiagnostic(value: any, now: number) {
  if (!value || typeof value !== "object") return null;
  const time = (v: unknown) => validProCapture(v, now) || null;
  const hex = (v: unknown, size: number) => typeof v === "string" && v.length === size && /^[0-9a-f]+$/i.test(v) ? v.toLowerCase() : null;
  return { requestedAt:time(value.requestedAt), frameAt:time(value.frameAt), ocrAcceptedAt:time(value.ocrAcceptedAt),
    simulatorObservation:["identified","divergent","indeterminate"].includes(value.simulatorObservation) ? String(value.simulatorObservation) : "indeterminate",
    imageHash:hex(value.imageHash,64), perceptualHash:hex(value.perceptualHash,16), ocrEvidenceHash:hex(value.ocrEvidenceHash,64),
    evidenceTrust:"client_reported_diagnostic" };
}
export function perceptualDistance(a: string,b: string): number {
  if (!/^[0-9a-f]{16}$/.test(a) || !/^[0-9a-f]{16}$/.test(b)) return 65;
  let distance=0;
  for(let i=0;i<16;i++){let n=parseInt(a[i],16)^parseInt(b[i],16);while(n){distance+=n&1;n>>=1;}}
  return distance;
}
export function proTimingAudit(input: { capturedAt: number; now: number; cycle: ReturnType<typeof readProCycle>;
  origin: string; destination: string; amountCents: number; receiptHash: string; prior: Row[]; localDate?: unknown; diagnostic?: unknown; legacyIncomplete?: boolean }) {
  const { capturedAt, now, cycle, origin, destination, amountCents, receiptHash, prior } = input;
  const flags = new Set<string>();
  let nearest: number | null = null;
  const diagnostic = sanitizeProCaptureDiagnostic(input.diagnostic,now);
  if (input.legacyIncomplete) flags.add("LEGACY_GUARD_COVERAGE_INCOMPLETE");
  if (!capturedAt) flags.add("CAPTURE_TIME_MISSING");
  if (!cycle) flags.add("START_NOT_RECORDED");
  if (capturedAt && capturedAt > now + 30000) flags.add("DEVICE_CLOCK_AHEAD");
  if (capturedAt && now - capturedAt > 600000) flags.add("DELAYED_SYNC");
  const local = timingMillis(input.localDate);
  if (capturedAt && local && Math.abs(local-capturedAt)>1000) flags.add("LOCAL_TIME_DIFFERS");
  for (const row of prior) {
    const previous = timingMillis(row.proTimingAudit?.capturedAt || row.simpleReceiptCapturedAt);
    if (!capturedAt || !previous) continue;
    const gap = Math.abs(capturedAt - previous);
    nearest = nearest === null ? gap : Math.min(nearest,gap);
    if (gap < 60000) flags.add("CAPTURES_UNDER_ONE_MINUTE");
    if (gap < 600000 && receiptHash && receiptHash === row.simpleReceiptHash &&
        normalize(origin) === normalize(row.origem || row.origin) && normalize(destination) === normalize(row.destino || row.destination) &&
        amountCents === Number(row.valorCents ?? Number(row.valor)*100)) flags.add("REPEATED_OCR_NEARBY");
    const old = row.proTimingAudit?.captureDiagnostic;
    if (gap < 1800000 && diagnostic && old) {
      if (diagnostic.imageHash && diagnostic.imageHash===old.imageHash) flags.add("SAME_CAPTURE_IMAGE");
      if (diagnostic.perceptualHash && old.perceptualHash && perceptualDistance(diagnostic.perceptualHash,old.perceptualHash)<=5) flags.add("VISUALLY_SIMILAR_CAPTURE");
      if (diagnostic.ocrEvidenceHash && diagnostic.ocrEvidenceHash===old.ocrEvidenceHash) flags.add("SAME_FULL_OCR_EVIDENCE");
    }
  }
  const review = [...flags].some(f => !["START_NOT_RECORDED","DELAYED_SYNC"].includes(f));
  // Temporal review is based only on the gap between finalization/capture timestamps.
  // A following trip may legitimately start before the previous trip is finalized;
  // cycle.started and cycle.duration are retained as diagnostics, never as gap evidence.
  return { version:2, evidenceTrust: cycle ? "client_reported_cycle" : "client_reported_capture",
    capturedAt: capturedAt || null, startedAt: cycle?.started ?? null, durationMs: cycle?.duration ?? null,
    cycleId: cycle?.id ?? null, receivedAt: now, nearestCaptureGapMs: nearest,
    captureDiagnostic: diagnostic, flags:[...flags], reviewStatus: review ? "review" : cycle ? "reported" : "unverified" };
}
