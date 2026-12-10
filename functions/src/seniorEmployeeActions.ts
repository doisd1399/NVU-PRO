import { getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, Timestamp, getFirestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import * as functions from "firebase-functions/v1";
import { HttpsError } from "firebase-functions/v1/https";
import { CALLABLE_REGIONS, isWarmPing } from "./callableRegions";
import { requireActiveSenior, submitAccountCommand } from "./seniorAccountCommands";
import { removeFleetMemberCore } from "./fleetMembership";
import { accessRef, companyUsable } from "./companyAccess";

if (getApps().length === 0) initializeApp();
const db = getFirestore();

type RequestData = {
  targetUserId?: unknown;
  companyId?: unknown;
  originalActionId?: unknown;
  reason?: unknown;
  expiresAt?: unknown;
  confirmation?: unknown;
  restoreDeleted?: unknown;
};
type Actor = { uid: string; senior: boolean };
type RecordLike = Record<string, any>;

const asRecord = (value: unknown): RecordLike => value && typeof value === "object" ? value as RecordLike : {};
const text = (value: unknown): string => String(value ?? "").trim();
const asNonEmptyString = (value: unknown, field: string): string => {
  const result = text(value);
  if (!result) throw new HttpsError("invalid-argument", `${field} é obrigatório.`);
  if (["targetUserId", "companyId", "originalActionId"].includes(field) && (result.length > 180 || /[\/\0]/.test(result) || [".", ".."].includes(result))) throw new HttpsError("invalid-argument", `${field} inválido.`);
  return result;
};
const optionalString = (value: unknown, field: string): string | undefined =>
  value === undefined || value === null || value === "" ? undefined : asNonEmptyString(value, field);
const getPayload = (data: unknown): RequestData => {
  if (!data || typeof data !== "object") throw new HttpsError("invalid-argument", "Payload inválido.");
  return data as RequestData;
};
const getActor = requireActiveSenior;
const requireTarget = (actor: Actor, targetUserId: string) => {
  if (actor.uid === targetUserId) throw new HttpsError("failed-precondition", "Não é permitido executar esta ação na própria conta.");
};
const getOwnerId = (company: RecordLike): string => text(company.ownerId || company.userId);
const getRoles = (member: RecordLike): string[] => {
  const values = [member.role, ...(Array.isArray(member.roles) ? member.roles : [])].map(text).filter(Boolean);
  return Array.from(new Set(values));
};

/**
 * A target can be an employee member or the owner of the selected fleet. The
 * owner relationship is verified against the server fleet document rather
 * than trusting the member row sent by the client.
 */
const requireTargetContext = async (targetUserId: string, companyId: string) => {
  const [membershipQuery, companySnap] = await Promise.all([
    db.collection("companyMembers").where("userId", "==", targetUserId).where("companyId", "==", companyId).limit(20).get(),
    db.doc(`frotas/${companyId}`).get(),
  ]);
  if (!companySnap.exists) throw new HttpsError("not-found", "Frota não encontrada.");
  const company = companySnap.data() || {};
  const isOwner = getOwnerId(company) === targetUserId || membershipQuery.docs.some((doc) => getRoles(doc.data() || {}).includes("owner"));
  if (membershipQuery.empty && !isOwner) {
    throw new HttpsError("failed-precondition", "O usuário alvo não pertence à frota selecionada.");
  }
  return { membershipQuery, company, isOwner };
};

const BLOCKED_STATUSES = ["blocked", "disabled"] as const;
const isDeletedAccount = (user: RecordLike): boolean => user.deleted === true || user.softDeleted === true ||
  [user.accountStatus, user.status].some(value => text(value).toLowerCase() === "deleted");
const isBlockedAccount = (user: RecordLike): boolean =>
  !isDeletedAccount(user) && [user.accountStatus, user.status].some((value) => (BLOCKED_STATUSES as readonly string[]).includes(text(value).toLowerCase()));
const hasIndependentRestriction = (user: RecordLike) =>
  [user.status, user.accountStatus].some(v => ["inactive", "suspended"].includes(text(v).toLowerCase())) || user.suspension?.active === true;
async function disabledAuthIdentities() {
  const identities = new Map<string, { uid: string; name: string; email: string }>();
  let pageToken: string | undefined;
  do {
    const page = await getAuth().listUsers(1000, pageToken);
    for (const user of page.users) if (user.disabled) identities.set(user.uid, {
      uid: user.uid, name: user.displayName || "", email: user.email || "",
    });
    pageToken = page.pageToken;
  } while (pageToken);
  return identities;
}

const parseDate = (value: unknown): Date | null => {
  if (!value) return null;
  if (typeof (value as any)?.toDate === "function") return (value as any).toDate();
  if (typeof (value as any)?.seconds === "number") return new Date(Number((value as any).seconds) * 1000);
  const date = new Date(value as any);
  return Number.isNaN(date.getTime()) ? null : date;
};
/** Expiration is owned by the independent command worker, never by a list read. */
const normalizeExpiredSuspension = async (_id: string, user: RecordLike, _actor: string, _company?: string) => user;

export const removeDriverFromFleetSenior = functions.region(...CALLABLE_REGIONS).https.onCall(async (data, context) => {
  if (isWarmPing(data)) return { warm: true } as never;
  await getActor(context);
  const payload = getPayload(data);
  return removeFleetMemberCore(db, context, asNonEmptyString(payload.targetUserId, "targetUserId"),
    asNonEmptyString(payload.companyId, "companyId"), optionalString(payload.reason, "reason") || "removed_from_fleet");
});

export const suspendSeniorAccount = functions.region(...CALLABLE_REGIONS).https.onCall(async (data, context) => {
  if (isWarmPing(data)) return { warm: true } as never;
  const actor = await getActor(context), payload = getPayload(data);
  const targetUserId = asNonEmptyString(payload.targetUserId, "targetUserId"), companyId = asNonEmptyString(payload.companyId, "companyId");
  const reason = asNonEmptyString(payload.reason, "reason"), expiresAt = optionalString(payload.expiresAt, "expiresAt");
  if (expiresAt && (!parseDate(expiresAt) || parseDate(expiresAt)!.getTime() <= Date.now())) throw new HttpsError("invalid-argument", "Prazo da suspensão inválido.");
  requireTarget(actor, targetUserId); await requireTargetContext(targetUserId, companyId);
  return submitAccountCommand({ action: "SUSPEND_ACCOUNT", actorUid: actor.uid, targetUserId, companyId, reason, disabled: true,
    buildPatch: (target, actionId) => {
      if (target.deleted || target.accountStatus === "deleted") throw new HttpsError("failed-precondition", "Perfil excluído.");
      return { accountStatus: "suspended", suspension: { active: true, actionId, actionType: "SUSPEND_ACCOUNT", source: "senior_panel", companyId, reason,
        expiresAt: expiresAt || null, suspendedAt: new Date().toISOString(), suspendedBy: actor.uid } };
    } });
});

export const reactivateSeniorAccount = functions.region(...CALLABLE_REGIONS).https.onCall(async (data, context) => {
  const actor = await getActor(context), payload = getPayload(data), targetUserId = asNonEmptyString(payload.targetUserId, "targetUserId");
  requireTarget(actor, targetUserId);
  // Global Senior account action. A removed fleet membership is never restored.
  return submitAccountCommand({ action: "reactivate_account", actorUid: actor.uid, targetUserId, companyId: text(payload.companyId), disabled: false,
    buildPatch: target => {
      if (target.deleted || target.accountStatus === "deleted") throw new HttpsError("failed-precondition", "Perfil excluído exige restauração explícita.");
      if (["blocked", "disabled", "inactive"].includes(String(target.status || "").toLowerCase())) throw new HttpsError("failed-precondition", "A conta possui outro bloqueio administrativo.");
      return { accountStatus: "active", ...(target.status === "suspended" ? { status: target.companyId ? "active" : "pending" } : {}), suspension: { ...asRecord(target.suspension), active: false, reactivatedAt: new Date().toISOString(), reactivatedBy: actor.uid } };
    } });
});

/** Explicit unblock: never recreates a deleted identity or reattaches a removed fleet. */
export const recoverSeniorBlockedAccount = functions.region(...CALLABLE_REGIONS).https.onCall(async (data, context) => {
  const actor = await getActor(context), payload = getPayload(data);
  const targetUserId = asNonEmptyString(payload.targetUserId, "targetUserId");
  const reason = asNonEmptyString(payload.reason, "reason");
  if (reason.length < 5 || reason.length > 500 || payload.confirmation !== true)
    throw new HttpsError("invalid-argument", "Informe um motivo de 5 a 500 caracteres e confirme a recuperação.");
  requireTarget(actor, targetUserId);
  const identity = await getAuth().getUser(targetUserId).catch(error => {
    if (error.code === "auth/user-not-found") throw new HttpsError("failed-precondition", "Identidade original ausente. Recuperação exige backup verificado.");
    throw error;
  });
  if (payload.restoreDeleted === true) {
    const profile = await db.doc(`users/${targetUserId}`).get();
    if (!profile.exists || !isDeletedAccount(profile.data() || {}) || !identity.disabled)
      throw new HttpsError("failed-precondition", "Perfil excluído ou identidade original indisponível.");
    const candidates = await db.collection("senior_account_commands").where("targetUserId", "==", targetUserId).get();
    const matching = candidates.docs.filter(doc => doc.get("action") === "delete_profile_soft" &&
      doc.get("state") === "COMPLETED" && doc.get("finalPatch.deletedAt") === profile.get("deletedAt") &&
      doc.get("finalPatch.deletedBy") === profile.get("deletedBy"));
    if (matching.length !== 1) throw new HttpsError("failed-precondition", "Exclusão antiga sem auditoria suficiente; não é seguro recriar o perfil.");
    const original = matching[0], audit = await db.doc(`audit_senior_employee_actions/${original.id}`).get();
    const previous = asRecord(audit.get("previousState"));
    if (!audit.exists || audit.get("result") !== "completed" || audit.get("targetUserId") !== targetUserId)
      throw new HttpsError("failed-precondition", "Estado original não comprovado na auditoria.");
    const previousStatus = text(previous.accountStatus).toLowerCase();
    let stagedOwnerRecovery = false;
    if (previousStatus === "deleted") {
      // An old repeated delete recorded the already-deleted state. Do not
      // infer prior active access or restore a role. An existing canonical
      // owner may recover the same profile into a BLOCKED state only.
      const companyId = text(original.get("companyId"));
      if (!companyId || companyId.length > 180 || /[\/\0]/.test(companyId) || [".", ".."].includes(companyId) ||
          text(audit.get("companyId")) !== companyId || original.get("targetUserId") !== targetUserId ||
          original.get("actorUid") !== audit.get("actorUid") || original.get("actorUid") !== profile.get("deletedBy"))
        throw new HttpsError("failed-precondition", "Exclusão repetida sem vínculo auditado suficiente.");
      const [company, access] = await Promise.all([db.doc(`frotas/${companyId}`).get(), accessRef(db, targetUserId, companyId).get()]);
      if (!company.exists || !companyUsable(company.data() || {}) || getOwnerId(company.data() || {}) !== targetUserId ||
          access.get("status") === "removed" || access.get("revokedAt") != null)
        throw new HttpsError("failed-precondition", "Propriedade atual não comprovada ou vínculo revogado. Recuperação exige revisão de backup.");
      stagedOwnerRecovery = true;
    } else if (!["active", "pending", "blocked", "disabled", "suspended", "inactive"].includes(previousStatus)) {
      throw new HttpsError("failed-precondition", "Estado original não comprovado na auditoria.");
    }
    const priorDisabled = stagedOwnerRecovery || ["blocked", "disabled", "suspended", "inactive"].includes(previousStatus) ||
      ["blocked", "disabled", "suspended", "inactive"].includes(text(previous.status || profile.get("status"))) ||
      previous.suspension?.active === true || previous.authDisabled !== false;
    return submitAccountCommand({ action: "RESTORE_DELETED_PROFILE", actorUid: actor.uid, targetUserId, reason, disabled: priorDisabled,
      buildPatch: target => {
        if (!isDeletedAccount(target) || target.deletedAt !== profile.get("deletedAt") || target.deletedBy !== profile.get("deletedBy") ||
            text(target.status) !== text(profile.get("status")) || target.suspension?.active !== profile.get("suspension.active"))
          throw new HttpsError("failed-precondition", "O perfil mudou; atualize a consulta antes de recuperar.");
        // Keep a legacy owner's Authentication disabled. A separate explicit
        // unblock is necessary and still checks independent restrictions.
        const currentStatus = text(target.status).toLowerCase();
        const nextAccountStatus = stagedOwnerRecovery ? "blocked" : previousStatus;
        return { accountStatus: nextAccountStatus, deleted: false, softDeleted: false,
          ...(stagedOwnerRecovery && currentStatus === "deleted" ? { status: "blocked" } : {}),
          ...(stagedOwnerRecovery ? { profileRecoveryMode: "VERIFIED_CURRENT_OWNER_KEEP_BLOCKED" } : {}),
          ...(!stagedOwnerRecovery && previous.suspension ? { suspension: previous.suspension } : {}),
          profileRestoredAt: new Date().toISOString(), profileRestoredBy: actor.uid, profileRestoreReason: reason,
          profileRestoreAuditId: original.id };
      } });
  }
  return submitAccountCommand({ action: "RECOVER_BLOCKED_ACCOUNT", actorUid: actor.uid, targetUserId, reason, disabled: false,
    buildPatch: target => {
      if ((!isBlockedAccount(target) && !identity.disabled) || isDeletedAccount(target) || hasIndependentRestriction(target))
        throw new HttpsError("failed-precondition", "A conta não está bloqueada de forma recuperável ou possui outra restrição ativa.");
      const blocked = (value: unknown) => (BLOCKED_STATUSES as readonly string[]).includes(text(value).toLowerCase());
      return { ...(blocked(target.accountStatus) ? { accountStatus: "active" } : {}),
        ...(blocked(target.status) ? { status: target.companyId ? "active" : "pending" } : {}),
        unblockedAt: new Date().toISOString(), unblockedBy: actor.uid, unblockReason: reason };
    } });
});

export const deleteSeniorProfile = functions.region(...CALLABLE_REGIONS).https.onCall(async (data, context) => {
  const actor = await getActor(context), payload = getPayload(data), targetUserId = asNonEmptyString(payload.targetUserId, "targetUserId"), companyId = asNonEmptyString(payload.companyId, "companyId");
  if (payload.confirmation !== true) throw new HttpsError("failed-precondition", "A confirmação visual da exclusão é obrigatória.");
  const reason = asNonEmptyString(payload.reason, "reason"); requireTarget(actor, targetUserId); await requireTargetContext(targetUserId, companyId);
  return submitAccountCommand({ action: "delete_profile_soft", actorUid: actor.uid, targetUserId, companyId, reason, disabled: true,
    buildPatch: target => {
      if (isDeletedAccount(target)) throw new HttpsError("failed-precondition", "O perfil já está excluído; preserve a auditoria original.");
      return { accountStatus: "deleted", deleted: true, deletedAt: new Date().toISOString(), deletedBy: actor.uid, deletionReason: reason };
    } });
});

export const endSeniorOperationalSuspension = functions.region(...CALLABLE_REGIONS).https.onCall(async (data, context) => {
  const actor = await getActor(context);
  const payload = getPayload(data);
  const targetUserId = asNonEmptyString(payload.targetUserId, "targetUserId");
  const companyId = asNonEmptyString(payload.companyId, "companyId");
  requireTarget(actor, targetUserId);
  await requireTargetContext(targetUserId, companyId);

  const targetRef = db.doc(`users/${targetUserId}`);
  const actionRef = db.collection("audit_senior_employee_actions").doc();
  let previousState: RecordLike = {};

  await db.runTransaction(async (transaction) => {
    const targetSnapshot = await transaction.get(targetRef);
    if (!targetSnapshot.exists) {
      throw new HttpsError("not-found", "Perfil do usuário não encontrado.");
    }

    const target = targetSnapshot.data() || {};
    const operational = asRecord(target.operationalSuspension);
    const operationalCompanyId = text(operational.companyId);
    const endsAt = parseDate(target.operationalSuspendedUntil ?? operational.endsAt);
    const active = Boolean(endsAt && endsAt.getTime() > Date.now());

    if (!active || (operationalCompanyId && operationalCompanyId !== companyId)) {
      throw new HttpsError("failed-precondition", "Não existe suspensão operacional ativa para este usuário nesta frota.");
    }

    previousState = {
      operationalSuspendedAt: target.operationalSuspendedAt ?? null,
      operationalSuspendedUntil: target.operationalSuspendedUntil ?? null,
      operationalSuspensionDurationHours: target.operationalSuspensionDurationHours ?? null,
      operationalSuspensionReasons: target.operationalSuspensionReasons ?? null,
      operationalSuspensionMessage: target.operationalSuspensionMessage ?? null,
      operationalSuspension: operational,
    };

    const endedAt = Timestamp.now();
    transaction.set(targetRef, {
      operationalSuspendedUntil: endedAt,
      operationalSuspension: {
        ...operational,
        active: false,
        endsAt: endedAt,
        endedAt,
        endedBy: actor.uid,
        endActionId: actionRef.id,
      },
      isOnline: false,
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    transaction.create(actionRef, { actionId: actionRef.id, action: "END_OPERATIONAL_SUSPENSION", actionType: "END_OPERATIONAL_SUSPENSION",
      actorUid: actor.uid, targetUserId, companyId, result: "completed", previousState,
      resultingState: { operationalSuspensionActive: false }, createdAt: FieldValue.serverTimestamp() });
  });



  return { success: true, action: "END_OPERATIONAL_SUSPENSION", actionId: actionRef.id };
});

export const reverseSeniorSuspension = functions.region(...CALLABLE_REGIONS).https.onCall(async (data, context) => {
  const actor = await getActor(context), payload = getPayload(data), targetUserId = asNonEmptyString(payload.targetUserId, "targetUserId");
  requireTarget(actor, targetUserId);
  return submitAccountCommand({ action: "REVERSE_SUSPENSION", actorUid: actor.uid, targetUserId, companyId: text(payload.companyId), disabled: false,
    buildPatch: (target, actionId) => {
      const suspension = asRecord(target.suspension), requested = text(payload.originalActionId || suspension.actionId);
      if (target.deleted || target.accountStatus === "deleted" || !suspension.active || suspension.actionType !== "SUSPEND_ACCOUNT" || !requested || requested !== suspension.actionId)
        throw new HttpsError("failed-precondition", "Não existe esta suspensão reversível para o usuário.");
      return { accountStatus: "active", ...(target.status === "suspended" ? { status: target.companyId ? "active" : "pending" } : {}), suspension: { ...suspension, active: false, reversedAt: new Date().toISOString(), reversedBy: actor.uid, reversalActionId: actionId } };
    } });
});

export const listSeniorSuspendedMembers = functions.region(...CALLABLE_REGIONS).runWith({ timeoutSeconds: 540, memory: "512MB" }).https.onCall(async (_data, context) => {
  const actor = await getActor(context);
  const now = Date.now();
  const nowTimestamp = Timestamp.fromMillis(now);

  // There are two distinct suspension schemas in NVU:
  // 1) senior account suspension: accountStatus + suspension.active
  // 2) operational suspension: operationalSuspendedUntil / operationalSuspension.endsAt
  // The previous implementation queried only schema #1, so a driver blocked by
  // the moderation flow (schema #2) was invisible to this management view.
  // 3) blocked/disabled accounts (accountStatus or legacy status): listed in
  //    their own section so the Senior can open the profile and act on them.
  const [accountSnapshot, operationalSnapshot, nestedOperationalSnapshot, blockedByAccountStatus, blockedByStatus, deletedByStatus, deletedFlag, softDeletedFlag, disabledIdentities] = await Promise.all([
    db.collection("users").where("accountStatus", "==", "suspended").limit(500).get(),
    db.collection("users").where("operationalSuspendedUntil", ">", nowTimestamp).limit(500).get(),
    db.collection("users").where("operationalSuspension.endsAt", ">", nowTimestamp).limit(500).get(),
    db.collection("users").where("accountStatus", "in", [...BLOCKED_STATUSES, "deleted"]).get(),
    db.collection("users").where("status", "in", [...BLOCKED_STATUSES]).get(),
    db.collection("users").where("status", "==", "deleted").get(),
    db.collection("users").where("deleted", "==", true).get(),
    db.collection("users").where("softDeleted", "==", true).get(),
    disabledAuthIdentities(),
  ]);

  const userDocs = new Map<string, any>();
  for (const snapshot of [accountSnapshot, operationalSnapshot, nestedOperationalSnapshot, blockedByAccountStatus, blockedByStatus, deletedByStatus, deletedFlag, softDeletedFlag]) {
    snapshot.docs.forEach((doc) => userDocs.set(doc.id, doc));
  }

  const result: RecordLike[] = [];
  const missingDisabled = [...disabledIdentities.values()].filter(identity => !userDocs.has(identity.uid));
  for (let i = 0; i < missingDisabled.length; i += 100) {
    const chunk = missingDisabled.slice(i, i + 100);
    const docs = await db.getAll(...chunk.map(identity => db.doc(`users/${identity.uid}`)));
    docs.forEach((doc, index) => {
      if (doc.exists) userDocs.set(doc.id, doc);
      else {
        const identity = chunk[index];
        result.push({ userId: identity.uid, user: { id: identity.uid, name: identity.name || identity.uid, email: identity.email },
          profileMissing: true, companyId: "", companyName: "Perfil ausente", membership: {}, suspensionType: "blocked",
          suspension: { active: true, type: "blocked", reason: "Identidade desabilitada no Authentication; perfil original não localizado." } });
      }
    });
  }
  for (const userDoc of userDocs.values()) {
    let user: RecordLike = { id: userDoc.id, ...(userDoc.data() || {}) };

    const memberships = await db.collection("companyMembers").where("userId", "==", userDoc.id).limit(50).get();
    const membershipRows: RecordLike[] = memberships.docs.map((doc) => ({ id: doc.id, ...(doc.data() || {}) }));
    const companies = new Map<string, RecordLike>();

    const membershipCompanyIds = Array.from(new Set(
      membershipRows.map((membership) => text(membership.companyId)).filter(Boolean),
    ));
    const membershipCompanySnapshots = await Promise.all(
      membershipCompanyIds.map((companyId) => db.doc(`frotas/${companyId}`).get()),
    );
    membershipCompanySnapshots.forEach((company, index) => {
      if (company.exists) {
        const companyId = membershipCompanyIds[index];
        companies.set(companyId, { id: companyId, ...(company.data() || {}) });
      }
    });

    const ownerCompanies = await db.collection("frotas").where("ownerId", "==", userDoc.id).limit(50).get();
    ownerCompanies.docs.forEach((doc) => companies.set(doc.id, { id: doc.id, ...(doc.data() || {}) }));

    const operational = asRecord(user.operationalSuspension);
    const operationalCompanyId = text(operational.companyId);
    if (operationalCompanyId && !companies.has(operationalCompanyId)) {
      const company = await db.doc(`frotas/${operationalCompanyId}`).get();
      if (company.exists) companies.set(operationalCompanyId, { id: operationalCompanyId, ...(company.data() || {}) });
    }

    user = await normalizeExpiredSuspension(
      userDoc.id,
      user,
      actor.uid,
      Array.from(companies.keys())[0],
    );

    const accountSuspension = asRecord(user.suspension);
    const accountActive = user.accountStatus === "suspended" && accountSuspension.active === true;
    const currentOperational = asRecord(user.operationalSuspension);
    const operationalEndsAt = parseDate(user.operationalSuspendedUntil ?? currentOperational.endsAt);
    const operationalStartsAt = parseDate(user.operationalSuspendedAt ?? currentOperational.startsAt);
    const operationalActive = Boolean(operationalEndsAt && operationalEndsAt.getTime() > now);

    const deletedProfile = isDeletedAccount(user);
    const authDisabled = disabledIdentities.has(userDoc.id);
    const blockedActive = deletedProfile || isBlockedAccount(user) || (authDisabled && !accountActive);
    user = { ...user, authDisabled, ...(deletedProfile ? { deleted: true } : {}) };

    if (!accountActive && !operationalActive && !blockedActive) continue;

    const suspensionType: "account" | "operational" | "blocked" = blockedActive ? "blocked" : accountActive ? "account" : "operational";
    const normalizedSuspension = suspensionType === "blocked"
      ? {
          active: true,
          type: "blocked",
          suspendedAt: (deletedProfile ? user.deletedAt : user.blockedAt) ?? user.statusChangedAt ?? accountSuspension.suspendedAt ?? null,
          expiresAt: null,
          durationHours: null,
          reason: text(deletedProfile ? user.deletionReason : user.blockedReason ?? user.blockReason ?? accountSuspension.reason) ||
            (deletedProfile ? "Perfil excluído" : authDisabled ? "Identidade desabilitada no Firebase Authentication" : ""),
          reasons: [],
          message: "",
          suspendedBy: text(user.blockedBy ?? accountSuspension.suspendedBy),
          actionId: text(accountSuspension.actionId),
          companyId: text(accountSuspension.companyId),
        }
      : suspensionType === "account"
      ? {
          active: true,
          type: "account",
          suspendedAt: accountSuspension.suspendedAt ?? null,
          expiresAt: accountSuspension.expiresAt ?? null,
          durationHours: accountSuspension.expiresAt && accountSuspension.suspendedAt
            ? Math.max(0, (parseDate(accountSuspension.expiresAt)?.getTime() || 0) - (parseDate(accountSuspension.suspendedAt)?.getTime() || 0)) / 3600000
            : null,
          reason: text(accountSuspension.reason),
          reasons: [],
          message: "",
          suspendedBy: text(accountSuspension.suspendedBy),
          actionId: text(accountSuspension.actionId),
          companyId: text(accountSuspension.companyId),
        }
      : {
          active: true,
          type: "operational",
          suspendedAt: operationalStartsAt,
          expiresAt: operationalEndsAt,
          durationHours: Number(currentOperational.durationHours ?? user.operationalSuspensionDurationHours) || null,
          reason: Array.isArray(currentOperational.reasons) ? currentOperational.reasons.join(", ") : text(user.operationalSuspensionReasons),
          reasons: Array.isArray(currentOperational.reasons)
            ? currentOperational.reasons.map((reason) => text(reason)).filter(Boolean)
            : Array.isArray(user.operationalSuspensionReasons)
              ? user.operationalSuspensionReasons.map((reason) => text(reason)).filter(Boolean)
              : [],
          message: text(currentOperational.message ?? user.operationalSuspensionMessage),
          suspendedBy: text(currentOperational.createdBy),
          actionId: text(currentOperational.endActionId),
          companyId: operationalCompanyId,
          tripId: text(currentOperational.tripId),
        };

    const targetCompanies = Array.from(companies.entries());
    if (targetCompanies.length === 0) {
      const fallbackCompanyId = text(normalizedSuspension.companyId);
      if (fallbackCompanyId || suspensionType === "blocked") {
        result.push({
          user,
          userId: userDoc.id,
          companyId: fallbackCompanyId,
          companyName: fallbackCompanyId || "Sem empresa vinculada",
          company: {},
          membership: { userId: userDoc.id, companyId: fallbackCompanyId, role: "driver" },
          suspensionType,
          suspension: normalizedSuspension,
        });
      }
      continue;
    }

    for (const [companyId, company] of targetCompanies) {
      result.push({
        user,
        userId: userDoc.id,
        companyId,
        companyName: text(company.companyName || company.name || company.razaoSocial || companyId),
        company,
        membership: membershipRows.find((row) => text(row.companyId) === companyId) || {
          userId: userDoc.id,
          companyId,
          role: getOwnerId(company) === userDoc.id ? "owner" : "driver",
        },
        suspensionType,
        suspension: normalizedSuspension,
      });
    }
  }

  return { success: true, members: result, checkedAt: new Date(now).toISOString() };
});
