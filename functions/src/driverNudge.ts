import * as functions from "firebase-functions/v1";
import * as admin from "./firebaseAdmin";
import { CALLABLE_REGIONS, isWarmPing } from "./callableRegions";
import { requireCompanyManager } from "./companyAccess";
import { fail, id, text } from "./operationalCommandPolicy";

/** Intervalo mínimo entre dois avisos do mesmo trabalho: evita insistência e abuso. */
export const NUDGE_MIN_GAP_MS = 2 * 60 * 60 * 1000;
const NUDGEABLE = new Set(["active", "delayed"]);

const span = (ms: number) => { const m = Math.max(1, Math.ceil(ms / 60_000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`; };

/**
 * "Cobrar motorista": o gestor da empresa avisa o motorista de um trabalho em andamento (parado, atrasado ou com risco).
 * - Só quem administra a empresa do trabalho; só trabalho `active`/`delayed` com motorista; um aviso a cada 2 h por trabalho.
 * - Cria UMA notificação para o motorista (nunca para outra pessoa) e um controle do último aviso. Não altera o trabalho.
 */
export const nudgeDriverAboutWork = functions.region(...CALLABLE_REGIONS).https.onCall(async (raw, context) => {
  if (isWarmPing(raw)) return { success: true, warm: true };
  if (!context.auth?.uid) fail("unauthenticated", "Faça login para continuar.");
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const companyId = id(input.companyId, "Empresa"), workId = id(input.workId, "Trabalho");
  const db = admin.firestore();
  return db.runTransaction(async tx => {
    await requireCompanyManager(db, tx, context, companyId);
    const jobRef = db.collection("trabalhos").doc(workId), controlRef = db.collection("driver_nudges").doc(workId);
    const [jobSnap, controlSnap] = await Promise.all([tx.get(jobRef), tx.get(controlRef)]);
    if (!jobSnap.exists) fail("not-found", "O trabalho não foi encontrado.");
    const job = jobSnap.data() || {};
    if (text(job.companyId) !== companyId && text(job.empresaId) !== companyId) fail("permission-denied", "Este trabalho não pertence à sua empresa.");
    if (!NUDGEABLE.has(text(job.status))) fail("failed-precondition", "O trabalho não está mais em andamento.");
    const driverId = text(job.driverId);
    if (!driverId) fail("failed-precondition", "Este trabalho não tem motorista.");
    const now = Date.now(), last = Number(controlSnap.get("lastAtMs")) || 0;
    if (last > 0 && now - last < NUDGE_MIN_GAP_MS) {
      const wait = NUDGE_MIN_GAP_MS - (now - last);
      fail("resource-exhausted", `Este motorista já foi avisado sobre este trabalho há pouco. Tente de novo em ${span(wait)}.`, { retryAfterMs: wait });
    }
    const name = text(job.contractSnapshot?.name) || text(job.contractName) || text(job.contractNameSnapshot) || "seu trabalho";
    const title = "Atualize seu trabalho", message = `A empresa pediu uma atualização do trabalho ${name}. Confira o andamento.`;
    tx.create(db.collection("notifications").doc(`JOB_NUDGE_${workId}_${now}`), {
      userId: driverId, companyId, actorUserId: context.auth!.uid, targetProfile: "driver", type: "JOB_NUDGE", title, message, titulo: title, mensagem: message, tipo: "JOB_NUDGE",
      metadata: { jobId: workId }, dedupeKey: `JOB_NUDGE_${workId}_${now}`, schemaVersion: 3, read: false, lida: false, createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    tx.set(controlRef, { jobId: workId, companyId, driverId, lastAtMs: now, lastBy: context.auth!.uid, count: admin.firestore.FieldValue.increment(1), updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
    return { success: true, nextAllowedAtMs: now + NUDGE_MIN_GAP_MS };
  });
});
