import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import * as functions from "firebase-functions/v1";
import { HttpsError } from "firebase-functions/v1/https";
import { CALLABLE_REGIONS } from "./callableRegions";
import { requireActiveSenior } from "./seniorAccountCommands";
import { accessRef, accountUsable, companyUsable, activeAccessData, memberRoles, readCompanyAccess } from "./companyAccess";
if (!getApps().length) initializeApp();
const db = getFirestore();
const text = (v: unknown) => String(v ?? "").trim();
const validId = (v: unknown) => { const s = text(v); if (!s || s.length > 180 || /[\/\0]/.test(s) || [".", ".."].includes(s)) throw new HttpsError("invalid-argument", "Identificador inválido."); return s; };
const rolesOf = (v: unknown): string[] => Array.isArray(v) ? [...new Set<string>(v.filter((r): r is string => r === "driver" || r === "admin"))] : [];
const eligible = (audit: FirebaseFirestore.DocumentSnapshot, access: FirebaseFirestore.DocumentSnapshot) =>
  audit.get("action") === "remove_from_fleet" && audit.get("result") === "completed" &&
  audit.get("ownerTransfer") !== true && !audit.get("restoredAt") &&
  rolesOf(audit.get("previousMembership.roles")).includes("driver") &&
  audit.get("previousMembership.member")?.userId === audit.get("targetUserId") &&
  audit.get("previousMembership.member")?.companyId === audit.get("companyId") &&
  access.get("status") === "removed" && access.get("removalActionId") === audit.id;

export async function describeSeniorMemberAccess(uid: string) {
  const [members, audits] = await Promise.all([
    db.collection("companyMembers").where("userId", "==", uid).get(),
    db.collection("audit_senior_employee_actions").where("targetUserId", "==", uid).get(),
  ]);
  const membershipMap = new Map<string, Set<string>>();
  for (const row of members.docs) {
    const cid = text(row.get("companyId")); if (!cid) continue;
    const roles = membershipMap.get(cid) || new Set<string>();
    memberRoles(row.data()).forEach(role => roles.add(role)); membershipMap.set(cid, roles);
  }
  const memberships = await Promise.all([...membershipMap].map(async ([companyId, roles]) => {
    const [company, access] = await Promise.all([db.doc(`frotas/${companyId}`).get(), accessRef(db, uid, companyId).get()]);
    return { companyId, companyName: text(company.get("companyName") || company.get("name") || companyId),
      roles: access.get("status") === "removed" || !companyUsable(company.data() || {}) || !company.exists ? [] : [...roles] };
  }));
  const removals = await Promise.all(audits.docs.filter(a => a.get("action") === "remove_from_fleet" && !a.get("restoredAt")).map(async a => {
    const companyId = text(a.get("companyId")); if (!companyId) return null;
    const [company, access] = await Promise.all([db.doc(`frotas/${companyId}`).get(), accessRef(db, uid, companyId).get()]);
    const recoverable = company.exists && companyUsable(company.data() || {}) && eligible(a, access);
    return { auditId: a.id, companyId, companyName: text(company.get("companyName") || company.get("name") || companyId),
      roles: rolesOf(a.get("previousMembership.roles")), recoverable,
      reason: recoverable ? "" : "Histórico insuficiente, vínculo alterado ou transferência de propriedade; exige revisão de backup." };
  }));
  return { memberships, removals: removals.filter(Boolean) };
}

export const restoreSeniorMemberAccess = functions.region(...CALLABLE_REGIONS).https.onCall(async (data, context) => {
  const actor = await requireActiveSenior(context), auditId = validId(data?.auditId), reason = text(data?.reason);
  if (data?.confirmation !== true || reason.length < 5 || reason.length > 500) throw new HttpsError("invalid-argument", "Informe motivo e confirmação.");
  const auditRef = db.doc(`audit_senior_employee_actions/${auditId}`);
  const initial = await auditRef.get();
  const uid = validId(initial.get("targetUserId")), cid = validId(initial.get("companyId"));
  if (uid === actor.uid) throw new HttpsError("failed-precondition", "Não restaure o próprio vínculo.");
  const identity = await getAuth().getUser(uid).catch(error => { if (error.code === "auth/user-not-found") return null; throw error; });
  if (!identity || identity.disabled) throw new HttpsError("failed-precondition", "Recupere a identidade e o acesso da conta antes do vínculo.");
  const restoreAudit = db.collection("audit_senior_employee_actions").doc();
  return db.runTransaction(async tx => {
    const [audit, state, simulator] = await Promise.all([tx.get(auditRef), readCompanyAccess(db, tx, uid, cid),
      tx.get(db.collection("simulator_members").where("userId", "==", uid).where("companyId", "==", cid))]);
    if (audit.get("targetUserId") !== uid || audit.get("companyId") !== cid || !eligible(audit, state.authorizationSnap) ||
        !state.userSnap.exists || !state.companySnap.exists || !accountUsable(state.user) || !companyUsable(state.company) ||
        !state.members.empty || !simulator.empty || state.owner || state.user.memberships?.[cid] || state.user.pendingAccountCommand)
      throw new HttpsError("failed-precondition", "O estado original não está comprovado ou houve alteração posterior.");
    const snapshot = audit.get("previousMembership"), roles = rolesOf(snapshot.roles), role = roles.includes("admin") ? "admin" : "driver";
    const member = snapshot.member || {}, sim = snapshot.simulator || {};
    const now = FieldValue.serverTimestamp();
    tx.set(db.doc(`companyMembers/${uid}_${cid}`), { ...member, userId: uid, companyId: cid, status: "active", roles, role, updatedAt: now });
    tx.set(db.doc(`simulator_members/${uid}_${cid}`), { ...sim, userId: uid, companyId: cid, status: "active", roles, role, simulatorId: state.company.simulatorId || sim.simulatorId || "default", isEligible: true });
    tx.set(accessRef(db, uid, cid), { ...activeAccessData(uid, cid, roles), restoredFromAuditId: auditId });
    const current = text(state.user.companyId || state.user.empresaId);
    tx.update(state.userSnap.ref, { memberships: { ...(state.user.memberships || {}), [cid]: { ...(snapshot.profileMembership || {}), roles, role, status: "active" } },
      ...(!current && snapshot.wasPrimary ? { companyId: cid, status: "active", role, roles } : {}), updatedAt: now });
    tx.update(auditRef, { restoredAt: now, restoredBy: actor.uid, restorationAuditId: restoreAudit.id });
    tx.create(restoreAudit, { action: "restore_from_fleet", actorUid: actor.uid, targetUserId: uid, companyId: cid, reason, originalActionId: auditId, roles, result: "completed", createdAt: now });
    return { success: true, companyId: cid, roles, actionId: restoreAudit.id };
  });
});
