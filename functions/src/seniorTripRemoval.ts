import { getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import * as functions from "firebase-functions/v1";
import { HttpsError } from "firebase-functions/v1/https";
import { CALLABLE_REGIONS, isWarmPing } from "./callableRegions";
import { requireActiveSenior } from "./seniorAccountCommands";

if (getApps().length === 0) initializeApp();
const db = getFirestore();

type RecordLike = Record<string, any>;

/** Frase que o Sênior precisa digitar; o servidor confere de novo. */
export const TRIP_REMOVAL_CONFIRMATION = "REMOVER TODAS AS VIAGENS";
/** Cada viagem usa até 2 escritas (viagem + slot); o limite do lote é 500. */
const BATCH_SIZE = 200;
/** Limite de segurança por chamada; acima disso a chamada pode ser repetida. */
const MAX_TRIPS_PER_CALL = 5000;
const MIN_REASON_LENGTH = 5;

const text = (value: unknown): string => String(value ?? "").trim();
const safeId = (value: unknown, field: string, required: boolean): string => {
  const result = text(value);
  if (!result) {
    if (required) throw new HttpsError("invalid-argument", `${field} é obrigatório.`);
    return "";
  }
  if (result.length > 180 || /[\/\0]/.test(result) || [".", ".."].includes(result)) {
    throw new HttpsError("invalid-argument", `${field} inválido.`);
  }
  return result;
};

const tripDriverId = (data: RecordLike) => text(data.driverId || data.motoristaId || data.criadoPor);
const tripCompanyId = (data: RecordLike) => text(data.companyId || data.empresaId);
const isActiveTrip = (data: RecordLike) => data.deleted !== true && text(data.status).toUpperCase() !== "DELETED";

const toIso = (value: any): string | null => {
  if (!value) return null;
  const date = typeof value.toDate === "function" ? value.toDate()
    : typeof value.seconds === "number" ? new Date(value.seconds * 1000) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const tripSummary = (id: string, data: RecordLike) => ({
  tripId: id,
  companyId: tripCompanyId(data) || null,
  tripNumber: text(data.tripNumber ?? data.numero ?? data.numeroViagem) || null,
  status: text(data.status) || null,
  value: Number.isFinite(Number(data.value ?? data.valor)) ? Number(data.value ?? data.valor) : null,
  currency: text(data.currency ?? data.moeda) || null,
  jobId: text(data.jobId) || null,
  createdAt: toIso(data.createdAt ?? data.date ?? data.data),
  syncVersion: Number(data.syncVersion || 0),
});

/** Viagens ativas do membro. Consultas de igualdade simples (sem índice composto);
 * o filtro por empresa é feito em memória. */
export async function listActiveTripsOfMember(targetUserId: string, companyId = "") {
  const snapshots = await Promise.all([
    db.collection("historico_viagens").where("driverId", "==", targetUserId).limit(MAX_TRIPS_PER_CALL + 1).get(),
    db.collection("historico_viagens").where("motoristaId", "==", targetUserId).limit(MAX_TRIPS_PER_CALL + 1).get(),
  ]);
  const byId = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
  for (const snapshot of snapshots) snapshot.docs.forEach((doc) => byId.set(doc.id, doc));
  const trips = [...byId.values()].filter((doc) => {
    const data = doc.data() || {};
    if (!isActiveTrip(data)) return false;
    if (tripDriverId(data) !== targetUserId) return false;
    return !companyId || tripCompanyId(data) === companyId;
  });
  trips.sort((a, b) => a.id.localeCompare(b.id));
  return trips;
}

const breakdownByCompany = (trips: FirebaseFirestore.QueryDocumentSnapshot[]) => {
  const counts = new Map<string, number>();
  for (const doc of trips) {
    const company = tripCompanyId(doc.data() || {}) || "sem-empresa";
    counts.set(company, (counts.get(company) || 0) + 1);
  }
  return [...counts.entries()].map(([companyId, count]) => ({ companyId, count })).sort((a, b) => b.count - a.count);
};

const requireTargetUser = async (actorUid: string, targetUserId: string) => {
  if (actorUid === targetUserId) throw new HttpsError("failed-precondition", "Não é permitido executar esta ação na própria conta.");
  const target = await db.doc(`users/${targetUserId}`).get();
  if (!target.exists) throw new HttpsError("not-found", "Usuário não encontrado.");
  return target;
};

/** Somente leitura: quantas viagens ativas seriam removidas. */
export const previewSeniorMemberTripRemoval = functions.region(...CALLABLE_REGIONS).https.onCall(async (data, context) => {
  if (isWarmPing(data)) return { warm: true };
  const actor = await requireActiveSenior(context);
  const targetUserId = safeId(data?.targetUserId, "targetUserId", true);
  const companyId = safeId(data?.companyId, "companyId", false);
  await requireTargetUser(actor.uid, targetUserId);
  const trips = await listActiveTripsOfMember(targetUserId, companyId);
  return {
    success: true,
    targetUserId,
    companyId: companyId || null,
    activeTrips: Math.min(trips.length, MAX_TRIPS_PER_CALL),
    exceedsCallLimit: trips.length > MAX_TRIPS_PER_CALL,
    byCompany: breakdownByCompany(trips),
    checkedAt: new Date().toISOString(),
  };
});

/**
 * Remove (exclusão lógica, recuperável) todas as viagens ativas de um membro.
 * Não toca em saldos, carteiras, prêmios já liberados nem envia notificações.
 * É idempotente: repetir a chamada continua de onde parou.
 */
export const removeAllMemberTripsSenior = functions.region(...CALLABLE_REGIONS)
  .runWith({ timeoutSeconds: 540, memory: "512MB" })
  .https.onCall(async (data, context) => {
    if (isWarmPing(data)) return { warm: true };
    const actor = await requireActiveSenior(context);
    const targetUserId = safeId(data?.targetUserId, "targetUserId", true);
    const companyId = safeId(data?.companyId, "companyId", false);
    const reason = text(data?.reason);
    if (reason.length < MIN_REASON_LENGTH) throw new HttpsError("invalid-argument", "Informe o motivo (mínimo de 5 caracteres).");
    if (reason.length > 500) throw new HttpsError("invalid-argument", "O motivo pode ter no máximo 500 caracteres.");
    if (text(data?.confirmation) !== TRIP_REMOVAL_CONFIRMATION) {
      throw new HttpsError("failed-precondition", `Confirmação inválida. Digite exatamente: ${TRIP_REMOVAL_CONFIRMATION}.`);
    }
    const expectedCount = Number(data?.expectedCount);
    if (!Number.isInteger(expectedCount) || expectedCount < 1) {
      throw new HttpsError("invalid-argument", "Informe a quantidade de viagens exibida na prévia.");
    }
    const resumeAuditId = safeId(data?.resumeAuditId, "resumeAuditId", false);
    const target = await requireTargetUser(actor.uid, targetUserId);

    const trips = await listActiveTripsOfMember(targetUserId, companyId);
    const auditRef = resumeAuditId
      ? db.doc(`trip_removal_audits/${resumeAuditId}`)
      : db.collection("trip_removal_audits").doc();
    if (resumeAuditId) {
      const previous = await auditRef.get();
      if (!previous.exists || previous.get("targetUserId") !== targetUserId || previous.get("actorUserId") !== actor.uid) {
        throw new HttpsError("failed-precondition", "Auditoria de retomada inválida para este membro.");
      }
    } else if (trips.length !== expectedCount) {
      // A contagem mudou desde a prévia: o Sênior precisa revisar antes de confirmar.
      throw new HttpsError("failed-precondition",
        `A quantidade de viagens ativas mudou (prévia: ${expectedCount}, agora: ${trips.length}). Atualize a prévia e confirme novamente.`);
    }

    const toRemove = trips.slice(0, MAX_TRIPS_PER_CALL);
    if (!resumeAuditId) {
      await auditRef.set({
        action: "REMOVE_ALL_MEMBER_TRIPS",
        state: "IN_PROGRESS",
        targetUserId,
        companyId: companyId || null,
        actorUserId: actor.uid,
        reason,
        expectedCount,
        plannedCount: toRemove.length,
        removedCount: 0,
        targetAccountStatus: text(target.get("accountStatus") || target.get("status")) || null,
        walletsUntouched: true,
        notificationsSent: false,
        schemaVersion: 1,
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    let removed = 0;
    let batchNumber = 0;
    for (let offset = 0; offset < toRemove.length; offset += BATCH_SIZE) {
      const chunk = toRemove.slice(offset, offset + BATCH_SIZE);
      batchNumber += 1;
      const slotRefs = chunk.map((doc) => db.collection("trip_operation_slots").doc(doc.id));
      const slotSnapshots = await db.getAll(...slotRefs);
      const batch = db.batch();
      const items: RecordLike[] = [];
      chunk.forEach((doc, index) => {
        const previous = doc.data() || {};
        batch.update(doc.ref, {
          deleted: true,
          status: "DELETED",
          deletedAt: FieldValue.serverTimestamp(),
          deletedBy: actor.uid,
          deletionReason: "SENIOR_REMOVE_ALL_MEMBER_TRIPS",
          deletionAuditId: auditRef.id,
          updatedAt: FieldValue.serverTimestamp(),
          serverUpdatedAt: FieldValue.serverTimestamp(),
          clientUpdatedAt: new Date().toISOString(),
          syncVersion: Math.max(1, Number(previous.syncVersion || 0) + 1),
        });
        const slot = slotSnapshots[index];
        const slotHadActive = slot.exists && slot.get("deleted") !== true;
        if (slotHadActive) batch.update(slot.ref, { deleted: true, deletedAt: FieldValue.serverTimestamp() });
        items.push({ ...tripSummary(doc.id, previous), slotDeleted: slotHadActive });
      });
      batch.set(auditRef.collection("batches").doc(String(Date.now()).padStart(15, "0") + `-${batchNumber}`), {
        items,
        createdAt: FieldValue.serverTimestamp(),
      });
      await batch.commit();
      removed += chunk.length;
      await auditRef.set({ removedCount: FieldValue.increment(chunk.length), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    }

    const remaining = Math.max(0, trips.length - toRemove.length);
    await auditRef.set({
      state: remaining > 0 ? "PARTIAL" : "COMPLETED",
      remainingCount: remaining,
      completedAt: remaining > 0 ? null : FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });

    return { success: true, auditId: auditRef.id, removed, remaining, completed: remaining === 0 };
  });
