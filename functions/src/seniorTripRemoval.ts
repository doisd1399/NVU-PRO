import { getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import * as functions from "firebase-functions/v1";
import { HttpsError } from "firebase-functions/v1/https";
import { CALLABLE_REGIONS, isWarmPing } from "./callableRegions";
import { requireActiveSenior } from "./seniorAccountCommands";
import { isTrustedServerConfirmedTrip } from "./isCanonicalConfirmedTrip";
import { getAuth } from "firebase-admin/auth";
import { describeSeniorMemberAccess } from "./seniorMembershipRecovery";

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
        if (slotHadActive) batch.update(slot.ref, { deleted: true, deletedAt: FieldValue.serverTimestamp(), deletedBy: actor.uid, deletionReason: "SENIOR_REMOVE_ALL_MEMBER_TRIPS", deletionAuditId: auditRef.id });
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

/** Only restore trips with an intact server removal audit and unchanged tombstone.
 * The original identity and financial fields are never edited. The existing trip-write
 * reconciliation triggers own ranking, operation slots and other projections. */
export const SENIOR_TRIP_RESTORE_CONFIRMATION = "RECUPERAR VIAGENS";
const RESTORE_LIMIT = 100;
type RestoreItem = ReturnType<typeof tripSummary> & { slotDeleted?: boolean };
const restoreAudit = async (auditId: string) => {
  const ref = db.doc(`trip_removal_audits/${auditId}`);
  const snap = await ref.get();
  const audit = snap.data();
  if (!audit || audit.action !== "REMOVE_ALL_MEMBER_TRIPS" || !["COMPLETED", "PARTIAL"].includes(audit.state))
    throw new HttpsError("failed-precondition", "Auditoria de exclusão não concluída ou inexistente.");
  const batches = await ref.collection("batches").get();
  const items = new Map<string, RestoreItem>();
  for (const batch of batches.docs) for (const item of (batch.get("items") || []) as RestoreItem[]) {
    if (item.tripId) items.set(item.tripId, item);
  }
  return { ref, audit, items };
};
const restorationPatch = (row: RecordLike, item: RestoreItem, auditId: string, deletionActorUid: string, uid: string) => {
  const restoredRecordStatus = text(row.recordStatus).toUpperCase() === "DELETED" ? item.status : row.recordStatus;
  if (row.deleted !== true || text(row.status) !== "DELETED" || row.deletedBy !== deletionActorUid ||
      row.deletionAuditId !== auditId || row.deletionReason !== "SENIOR_REMOVE_ALL_MEMBER_TRIPS" ||
      Number(row.syncVersion) !== Math.max(1, Number(item.syncVersion || 0) + 1) ||
      tripCompanyId(row) !== (item.companyId || "") || text(row.jobId) !== (item.jobId || "") ||
      !item.status || !isTrustedServerConfirmedTrip({ ...row, deleted: false, status: item.status, ...(restoredRecordStatus ? { recordStatus: restoredRecordStatus } : {}) })) return null;
  return { deleted: false, status: item.status, ...(restoredRecordStatus ? { recordStatus: restoredRecordStatus } : {}),
    deletedAt: FieldValue.delete(), deletedBy: FieldValue.delete(), deletionReason: FieldValue.delete(),
    deletionAuditId: FieldValue.delete(), syncVersion: Number(row.syncVersion) + 1,
    seniorRestoreVersion: Number(row.syncVersion) + 1, seniorRestoredAt: FieldValue.serverTimestamp(),
    seniorRestoredBy: uid, seniorRestoreAuditId: auditId,
    updatedAt: FieldValue.serverTimestamp(), serverUpdatedAt: FieldValue.serverTimestamp(), clientUpdatedAt: new Date().toISOString() };
};
const restorationSlotPatch = (slot: FirebaseFirestore.DocumentSnapshot, item: RestoreItem, auditId: string, deletionActorUid: string, uid: string, targetUid: string) => {
  if (item.slotDeleted !== true) return slot.exists && slot.get("deleted") === true ? null : undefined;
  if (!slot.exists || slot.get("deleted") !== true || text(slot.get("tripId") || slot.id) !== item.tripId) return null;
  const data = slot.data() || {};
  const driver = text(data.driverId || data.motoristaId || data.userId);
  const company = text(data.companyId || data.empresaId);
  const job = text(data.jobId || data.operationId || data.trabalhoId);
  // Never overwrite an identity conflict, even for fully attributed slots.
  if ((driver && driver !== targetUid) || (company && company !== (item.companyId || "")) || (job && job !== (item.jobId || ""))) return null;
  const exact = data.deletedBy === deletionActorUid && data.deletionAuditId === auditId &&
    data.deletionReason === "SENIOR_REMOVE_ALL_MEMBER_TRIPS";
  // Legacy projection rows lost all three redundant markers. The calling
  // preview/transaction must ALSO prove the original trip's exact tombstone,
  // version, server confirmation and removal audit. No contradictory or
  // partially attributed slot is accepted via this compatibility path.
  const legacy = !text(data.deletedBy) && !text(data.deletionAuditId) && !text(data.deletionReason) &&
    driver === targetUid && Boolean(company && job && item.companyId && item.jobId) &&
    company === item.companyId && job === item.jobId &&
    (!text(data.deletedReason) || data.deletedReason === "CONFIRMED_HISTORY_REBUILD");
  if (!exact && !legacy) return null;
  return { deleted: false, deletedAt: FieldValue.delete(), deletedBy: FieldValue.delete(),
    deletionReason: FieldValue.delete(), deletionAuditId: FieldValue.delete(),
    restoredAt: FieldValue.serverTimestamp(), restoredBy: uid, restorationAuditId: auditId,
    restorationEvidence: legacy ? "ORIGINAL_TRIP_AUDIT_AND_SLOT_IDENTITY" : "EXACT_SLOT_AUDIT",
    ...(legacy && data.deletedReason === "CONFIRMED_HISTORY_REBUILD" ? { deletedReason: FieldValue.delete() } : {}),
    updatedAt: FieldValue.serverTimestamp() };
};
export const listSeniorTripRemovalAudits = functions.region(...CALLABLE_REGIONS).https.onCall(async (data, context) => {
  await requireActiveSenior(context);
  const includeCompleted = data?.includeCompleted === true;
  const snapshot = await db.collection("trip_removal_audits").orderBy("createdAt", "desc").limit(100).get();
  const counts = (doc: FirebaseFirestore.QueryDocumentSnapshot) => {
    const totalRemoved = Math.max(0, Number(doc.get("removedCount")) || 0);
    const restored = Math.min(totalRemoved, Math.max(0, Number(doc.get("restoredCount")) || 0));
    return { totalRemoved, restored, remaining: totalRemoved - restored };
  };
  const rows = await Promise.all(snapshot.docs.filter(doc => ["COMPLETED", "PARTIAL"].includes(doc.get("state")))
    .filter(doc => includeCompleted || counts(doc).remaining > 0).map(async doc => {
    const uid = text(doc.get("targetUserId"));
    const user = uid ? (await db.doc(`users/${uid}`).get()).data() || {} : {};
    const { totalRemoved, restored, remaining } = counts(doc);
    // 'removed' is the visible outstanding count for installed APKs. The
    // immutable original total remains in Firestore and in totalRemoved.
    return { auditId: doc.id, targetUserId: uid, name: text(user.name || user.firstName || uid),
      removed: remaining, totalRemoved, restored, remaining, reason: text(doc.get("reason")), createdAt: toIso(doc.get("createdAt")) };
  }));
  return { success: true, audits: rows };
});
export const previewSeniorTripRestore = functions.region(...CALLABLE_REGIONS).https.onCall(async (data, context) => {
  const actor = await requireActiveSenior(context);
  const auditId = safeId(data?.auditId, "auditId", true);
  const { audit, items } = await restoreAudit(auditId);
  const uid = safeId(audit.targetUserId, "targetUserId", true);
  if (actor.uid === uid) throw new HttpsError("failed-precondition", "Não é permitido executar esta ação na própria conta.");
  const [profile, identity, access] = await Promise.all([db.doc(`users/${uid}`).get(), getAuth().getUser(uid).catch(error => { if (error.code === "auth/user-not-found") return null; throw error; }), describeSeniorMemberAccess(uid)]);
  const user = profile.data() || {};
  const account = { uid, name: text(user.name || user.firstName || identity?.displayName || uid), profileExists: profile.exists, identityExists: Boolean(identity), disabled: identity?.disabled === true, deleted: user.deleted === true || user.softDeleted === true || [user.accountStatus, user.status].some(v => text(v).toLowerCase() === "deleted"), blocked: [user.accountStatus, user.status].some(v => ["blocked", "disabled"].includes(text(v).toLowerCase())), status: text(user.accountStatus || user.status) };
  const candidates: RestoreItem[] = [];
  const list = [...items.values()];
  for (let start = 0; start < list.length; start += 100) {
    const chunk = list.slice(start, start + 100);
    const refs = chunk.flatMap(item => [db.doc(`historico_viagens/${safeId(item.tripId, "tripId", true)}`), db.doc(`trip_operation_slots/${safeId(item.tripId, "tripId", true)}`)]);
    const docs = await db.getAll(...refs);
    chunk.forEach((item, index) => {
      const trip = docs[index * 2], slot = docs[index * 2 + 1], row = trip.data();
      const tripPatch = row && tripDriverId(row) === uid && restorationPatch(row, item, auditId, text(audit.actorUserId), actor.uid);
      const slotPatch = restorationSlotPatch(slot, item, auditId, text(audit.actorUserId), actor.uid, uid);
      if (tripPatch && slotPatch !== null) candidates.push(item);
    });
  }
  return { success: true, trips: profile.exists ? candidates.slice(0, RESTORE_LIMIT) : [], available: profile.exists ? candidates.length : 0, checked: items.size, account, ...access };
});
export const restoreSeniorMemberTrips = functions.region(...CALLABLE_REGIONS).https.onCall(async (data, context) => {
  const actor = await requireActiveSenior(context), auditId = safeId(data?.auditId, "auditId", true);
  const reason = text(data?.reason);
  if (reason.length < 5 || reason.length > 500 || text(data?.confirmation) !== SENIOR_TRIP_RESTORE_CONFIRMATION)
    throw new HttpsError("invalid-argument", "Informe motivo e confirmação da recuperação.");
  const ids: string[] = Array.isArray(data?.tripIds) ? [...new Set<string>(data.tripIds.map((id: unknown) => safeId(id, "tripId", true)))] : [];
  if (!ids.length || ids.length > RESTORE_LIMIT) throw new HttpsError("invalid-argument", "Selecione de 1 a 100 viagens.");
  const { ref, audit, items } = await restoreAudit(auditId);
  const uid = safeId(audit.targetUserId, "targetUserId", true);
  await requireTargetUser(actor.uid, uid);
  if (ids.some(id => !items.has(id))) throw new HttpsError("failed-precondition", "Viagem fora da auditoria.");
  const action = ref.collection("restorations").doc();
  await db.runTransaction(async tx => {
    const reads = await Promise.all(ids.map(async id => {
      const tripRef = db.doc(`historico_viagens/${id}`), slotRef = db.doc(`trip_operation_slots/${id}`);
      const [trip, slot] = await Promise.all([tx.get(tripRef), tx.get(slotRef)]);
      return { trip, slot };
    }));
    for (const { trip, slot } of reads) {
      const row = trip.data(), item = items.get(trip.id)!;
      const patch = row && tripDriverId(row) === uid && restorationPatch(row, item, auditId, text(audit.actorUserId), actor.uid);
      const slotPatch = restorationSlotPatch(slot, item, auditId, text(audit.actorUserId), actor.uid, uid);
      if (!patch || slotPatch === null) throw new HttpsError("failed-precondition", "Uma viagem ou seu vínculo operacional mudou após a consulta. Atualize a prévia.");
      tx.update(trip.ref, patch);
      if (slotPatch) tx.update(slot.ref, slotPatch);
    }
    tx.create(action, { actorUid: actor.uid, targetUserId: uid, reason, tripIds: ids,
      action: "RESTORE_MEMBER_TRIPS", createdAt: FieldValue.serverTimestamp() });
    tx.set(ref, { restoredCount: FieldValue.increment(ids.length), lastRestoredAt: FieldValue.serverTimestamp(),
      lastRestoredBy: actor.uid, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });
  return { success: true, restored: ids.length, actionId: action.id };
});
