import * as functions from "firebase-functions/v1";
import * as admin from "./firebaseAdmin";

/**
 * Diário durável de acontecimentos dos trabalhos (para "O que aconteceu desde a minha última consulta?").
 * A regra de cálculo (identidade, horário de ocorrência, quem fez) é IDÊNTICA à do aplicativo (src/lib/assistant/journal.ts);
 * scripts/test-assistant-journal.mts confere a paridade. Cada acontecimento é um documento com id determinística:
 * a mesma entrega repetida grava o mesmo documento (sem duplicar), e uma entrega fora de ordem só acrescenta o fato dela.
 * Não há nada a atualizar depois: o diário só ganha linhas.
 */
type Data = FirebaseFirestore.DocumentData;
export type JournalType = "work_assigned" | "work_started" | "work_completed" | "work_cancelled" | "work_declined" | "work_due_changed";
export type JournalEvent = { id: string; type: JournalType; workId: string; companyId: string; driverId: string; actorId: string; at: number; name: string;
  fromDueMs?: number | null; toDueMs?: number | null; dueMs?: number | null; total?: number | null };

const RUNNING = ["active", "delayed", "awaiting_completion"];
const text = (v: unknown) => typeof v === "string" ? v.trim() : "";
const toMs = (v: any): number | null => {
  if (v == null || v === "") return null;
  try { const n = typeof v?.toMillis === "function" ? v.toMillis() : typeof v?.seconds === "number" ? v.seconds * 1000 : typeof v === "number" ? v : Date.parse(String(v)); return Number.isFinite(n) && n > 0 ? n : null; } catch { return null; }
};
const dueOf = (job: Data) => toMs(job.dueAt) ?? toMs(job.deadlineDate);
const driverOf = (job: Data) => text(job.driverId) || text(job.motoristaId) || text(job.assignedDriverId);
const companyOf = (job: Data) => text(job.companyId) || text(job.empresaId);
const nameOf = (job: Data) => text(job.contractName) || text(job.contractNameSnapshot) || text(job.contractSnapshot?.name) || text(job.name) || "";
const pad = (ms: number) => String(Math.max(0, Math.floor(ms))).padStart(13, "0");
export const eventIdOf = (at: number, workId: string, type: JournalType, suffix?: number | string) => `${pad(at)}_${workId}_${type}${suffix != null && suffix !== "" ? `_${suffix}` : ""}`;

export function eventsOfRow(workId: string, job: Data): JournalEvent[] {
  if (!workId || !job || job.deleted === true) return [];
  const status = text(job.status), driverId = driverOf(job), companyId = companyOf(job), name = nameOf(job), dueMs = dueOf(job);
  const base = { workId, companyId, driverId, name };
  const out: JournalEvent[] = [];
  const assignedAt = toMs(job.assignedAt) ?? toMs(job.createdAt), creator = text(job.assignedBy) || text(job.userId);
  if (assignedAt != null && status !== "") out.push({ ...base, id: eventIdOf(assignedAt, workId, "work_assigned"), type: "work_assigned", at: assignedAt, actorId: creator === driverId ? "" : creator, dueMs });
  const startedAt = toMs(job.startedAt);
  if (startedAt != null && (RUNNING.includes(status) || status === "completed")) out.push({ ...base, id: eventIdOf(startedAt, workId, "work_started"), type: "work_started", at: startedAt, actorId: driverId });
  if (status === "completed") {
    const at = toMs(job.completedAt) ?? toMs(job.finishedAt);
    if (at != null) out.push({ ...base, id: eventIdOf(at, workId, "work_completed"), type: "work_completed", at, actorId: driverId, dueMs, total: Number(job.totalDeliveries ?? job.contractSnapshot?.totalDeliveries) || null });
  }
  if (status === "cancelled") {
    const at = toMs(job.cancelledAt);
    if (at != null) {
      const by = text(job.cancelledBy), declined = by !== "" && by === driverId && startedAt == null, type: JournalType = declined ? "work_declined" : "work_cancelled";
      out.push({ ...base, id: eventIdOf(at, workId, type), type, at, actorId: by });
    }
  }
  return out;
}

export function eventsOfChange(workId: string, before: Data | null | undefined, after: Data | null | undefined, nowMs: number): JournalEvent[] {
  if (!after || after.deleted === true) return [];
  const had = new Set(eventsOfRow(workId, before ?? {}).map(e => e.id));
  const out = eventsOfRow(workId, after).filter(e => !had.has(e.id));
  const d0 = before ? dueOf(before) : null, d1 = dueOf(after), status = text(after.status);
  if (before && d0 != null && d1 != null && Math.abs(d1 - d0) > 60_000 && status !== "completed" && status !== "cancelled")
    out.push({ id: eventIdOf(nowMs, workId, "work_due_changed", d1), type: "work_due_changed", workId, companyId: companyOf(after), driverId: driverOf(after), actorId: "", at: nowMs, name: nameOf(after), fromDueMs: d0, toDueMs: d1, dueMs: d1 });
  return out;
}

export const EVENTS_COLLECTION = "assistantEvents";
export const COVERAGE_COLLECTION = "assistantEventCoverage";

/** Grava os acontecimentos (create: o mesmo id repetido é ignorado) e registra desde quando o diário cobre a empresa. */
export async function recordJournal(db: FirebaseFirestore.Firestore, events: JournalEvent[], nowMs: number): Promise<number> {
  let written = 0;
  for (const event of events) {
    if (!event.companyId) continue;
    try {
      await db.collection(EVENTS_COLLECTION).doc(event.id).create({ v: 1, ...event, recordedAt: admin.firestore.FieldValue.serverTimestamp(), recordedAtMs: nowMs });
      written++;
    } catch (error: any) { if (!(error?.code === 6 || /ALREADY_EXISTS/.test(String(error?.message)))) throw error; }
  }
  const companies = [...new Set(events.map(e => e.companyId).filter(Boolean))];
  for (const companyId of companies) {
    try { await db.collection(COVERAGE_COLLECTION).doc(companyId).create({ v: 1, companyId, sinceMs: nowMs, createdAt: admin.firestore.FieldValue.serverTimestamp() }); }
    catch (error: any) { if (!(error?.code === 6 || /ALREADY_EXISTS/.test(String(error?.message)))) throw error; }
  }
  return written;
}

/**
 * Gatilho: cada gravação de um trabalho gera os acontecimentos novos. Sem leituras extras: usa o antes/depois do próprio evento.
 * Com `failurePolicy`, uma falha temporária é repetida pela plataforma; como as ids são fixas, repetir é inofensivo.
 */
export const recordAssistantJournal = functions.runWith({ failurePolicy: true }).region("us-central1").firestore.document("trabalhos/{jobId}").onWrite(async (change, context) => {
  const jobId = context.params.jobId as string;
  const before = change.before.exists ? change.before.data() : undefined, after = change.after.exists ? change.after.data() : undefined;
  if (!after) return;
  const events = eventsOfChange(jobId, before, after, Date.now());
  if (events.length) await recordJournal(admin.firestore(), events, Date.now());
});
