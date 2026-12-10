// Painel Sênior: contas bloqueadas na lista + remoção de todas as viagens de um participante (trapaça).
// Executa as funções reais compiladas contra os emuladores de Auth e Firestore.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const projectId = "demo-nvu-v36-4-staging";
assert.equal(process.env.GCLOUD_PROJECT, projectId);
for (const key of ["FIRESTORE_EMULATOR_HOST", "FIREBASE_AUTH_EMULATOR_HOST"]) assert.match(process.env[key] || "", /^(127\.0\.0\.1|localhost):/);

const build = spawnSync("npm", ["--prefix", "functions", "run", "build"], { stdio: "inherit", env: { ...process.env, HTTP_PROXY: "", HTTPS_PROXY: "", http_proxy: "", https_proxy: "" } });
assert.equal(build.status, 0, "build das functions");

const require = createRequire(new URL("../functions/package.json", import.meta.url));
const admin = require(path.resolve("functions/lib/firebaseAdmin.js"));
if (!admin.apps.length) admin.initializeApp({ projectId });
const db = admin.firestore();
const auth = admin.auth();
const { previewSeniorMemberTripRemoval, removeAllMemberTripsSenior, listSeniorTripRemovalAudits, previewSeniorTripRestore, restoreSeniorMemberTrips } = require(path.resolve("functions/lib/seniorTripRemoval.js"));
const { manageFleetMembership } = require(path.resolve("functions/lib/fleetMembership.js"));
const { listSeniorSuspendedMembers, recoverSeniorBlockedAccount, deleteSeniorProfile, removeDriverFromFleetSenior } = require(path.resolve("functions/lib/seniorEmployeeActions.js"));
const { restoreSeniorMemberAccess } = require(path.resolve("functions/lib/seniorMembershipRecovery.js"));

const CONFIRM = "REMOVER TODAS AS VIAGENS";
const checks = [];
const check = async (name, fn) => { await fn(); checks.push(name); console.log("PASS", name); };
const rejects = async (promise, code) => {
  try { await promise; } catch (error) { assert.equal(error.code, code, `código esperado ${code}, veio ${error.code}: ${error.message}`); return error; }
  assert.fail(`deveria falhar com ${code}`);
};
const senior = (uid) => ({ auth: { uid, token: { senior: true, auth_time: Math.floor(Date.now() / 1000) } } });
const plain = (uid) => ({ auth: { uid, token: { auth_time: Math.floor(Date.now() / 1000) } } });

for (const uid of ["senior-1", "cheater", "honest", "blocked-user", "blocked-legacy", "auth-only-blocked", "auth-only-inactive"]) {
  await auth.createUser({ uid, email: `${uid}@example.test` }).catch(() => undefined);
  await db.doc(`users/${uid}`).set({ name: uid, email: `${uid}@example.test`, status: "active", accountStatus: "active" });
}
await db.doc("users/blocked-user").set({ name: "Bloqueado", status: "blocked", accountStatus: "blocked", companyId: "f1", blockedReason: "Trapaça" });
await db.doc("companyMembers/blocked-user_f1").set({ userId: "blocked-user", companyId: "f1", status: "active", roles: ["driver"] });
await auth.updateUser("blocked-user", { disabled: true });
await db.doc("users/blocked-legacy").set({ name: "Legado", status: "disabled" });
await db.doc("users/auth-only-blocked").set({ name: "Auth legado", status: "active", accountStatus: "active" });
await auth.updateUser("auth-only-blocked", { disabled: true });
await db.doc("users/auth-only-inactive").set({ name: "Inativo independente", status: "inactive" });
await auth.updateUser("auth-only-inactive", { disabled: true });
await db.doc("frotas/f1").set({ companyName: "Frota 1", ownerId: "honest", status: "active" });
await db.doc("frotas/f2").set({ companyName: "Frota 2", ownerId: "honest", status: "active" });

const trip = (driverId, companyId, extra = {}) => ({ driverId, companyId, status: "SERVER_CONFIRMED", serverValidatedAt: new Date().toISOString(), value: 100, tripNumber: "1", syncVersion: 3, ...extra });
for (let i = 0; i < 450; i += 1) await db.doc(`historico_viagens/c-${i}`).set(trip("cheater", i % 3 === 0 ? "f2" : "f1", { tripNumber: String(i) }));
await db.doc("historico_viagens/c-already").set(trip("cheater", "f1", { deleted: true, status: "DELETED" }));
await db.doc("historico_viagens/c-legacy").set({ motoristaId: "cheater", empresaId: "f1", status: "SERVER_CONFIRMED" });
for (let i = 0; i < 5; i += 1) await db.doc(`historico_viagens/h-${i}`).set(trip("honest", "f1"));
await db.doc("trip_operation_slots/c-0").set({ tripId: "c-0", driverId: "cheater", deleted: false });
await db.doc("companyMembers/cheater_f1").set({ userId: "cheater", companyId: "f1", status: "active", roles: ["driver"] });
await db.doc("wallets/cheater").set({ balance: 321.5 });
await db.doc("wallets/honest").set({ balance: 10 });

await check("Sênior pode promover motorista a administrador na empresa selecionada", async () => {
  const result = await manageFleetMembership.run({ action: "set-role", companyId: "f1", targetUserId: "cheater", role: "admin" }, senior("senior-1"));
  assert.deepEqual(result.roles, ["admin", "driver"]);
  assert.deepEqual((await db.doc("companyMembers/cheater_f1").get()).get("roles"), ["admin", "driver"]);
  assert.equal((await db.doc("simulator_members/cheater_f1").get()).get("role"), "admin");
});

await check("somente Sênior ativo chama a prévia", async () => {
  await rejects(previewSeniorMemberTripRemoval.run({ targetUserId: "cheater" }, plain("honest")), "permission-denied");
  await rejects(previewSeniorMemberTripRemoval.run({ targetUserId: "cheater" }, {}), "unauthenticated");
});

await check("prévia conta apenas viagens ativas do participante (inclui legado, ignora excluídas e de outros)", async () => {
  const preview = await previewSeniorMemberTripRemoval.run({ targetUserId: "cheater" }, senior("senior-1"));
  assert.equal(preview.activeTrips, 451);
  assert.equal(preview.byCompany.reduce((sum, row) => sum + row.count, 0), 451);
  const scoped = await previewSeniorMemberTripRemoval.run({ targetUserId: "cheater", companyId: "f2" }, senior("senior-1"));
  assert.equal(scoped.activeTrips, 150);
});

await check("prévia não altera nada", async () => {
  assert.equal((await db.doc("historico_viagens/c-0").get()).get("deleted"), undefined);
});

await check("recusa sem confirmação, sem motivo, contagem divergente ou na própria conta", async () => {
  const base = { targetUserId: "cheater", reason: "Trapaça na competição", expectedCount: 451, confirmation: CONFIRM };
  await rejects(removeAllMemberTripsSenior.run({ ...base, confirmation: "remover" }, senior("senior-1")), "failed-precondition");
  await rejects(removeAllMemberTripsSenior.run({ ...base, reason: "x" }, senior("senior-1")), "invalid-argument");
  await rejects(removeAllMemberTripsSenior.run({ ...base, expectedCount: 450 }, senior("senior-1")), "failed-precondition");
  await rejects(removeAllMemberTripsSenior.run({ ...base, expectedCount: undefined }, senior("senior-1")), "invalid-argument");
  await rejects(removeAllMemberTripsSenior.run({ ...base, targetUserId: "senior-1" }, senior("senior-1")), "failed-precondition");
  await rejects(removeAllMemberTripsSenior.run(base, plain("honest")), "permission-denied");
  assert.equal((await db.doc("historico_viagens/c-0").get()).get("deleted"), undefined, "nada foi removido");
});

let auditId = "";
await check("remove todas as viagens ativas do participante em lotes, com exclusão lógica canônica", async () => {
  const result = await removeAllMemberTripsSenior.run({ targetUserId: "cheater", reason: "Trapaça na competição", expectedCount: 451, confirmation: CONFIRM }, senior("senior-1"));
  assert.equal(result.success, true);
  assert.equal(result.removed, 451);
  assert.equal(result.completed, true);
  auditId = result.auditId;
  const removed = await db.doc("historico_viagens/c-1").get();
  assert.equal(removed.get("deleted"), true);
  assert.equal(removed.get("status"), "DELETED");
  assert.equal(removed.get("deletedBy"), "senior-1");
  assert.equal(removed.get("syncVersion"), 4);
  assert.ok(removed.get("deletedAt") && removed.get("serverUpdatedAt"));
  assert.equal((await db.doc("historico_viagens/c-legacy").get()).get("deleted"), true);
  assert.equal((await db.doc("trip_operation_slots/c-0").get()).get("deleted"), true);
  const remainingActive = (await db.collection("historico_viagens").where("driverId", "==", "cheater").get()).docs.filter((doc) => doc.get("deleted") !== true);
  assert.equal(remainingActive.length, 0);
});

await check("não toca em viagens de outros participantes nem em carteiras", async () => {
  for (let i = 0; i < 5; i += 1) assert.equal((await db.doc(`historico_viagens/h-${i}`).get()).get("deleted"), undefined);
  assert.equal((await db.doc("wallets/cheater").get()).get("balance"), 321.5);
  assert.equal((await db.doc("wallets/honest").get()).get("balance"), 10);
  assert.equal((await db.collection("notifications").where("userId", "==", "cheater").get()).size, 0, "nenhuma notificação enviada");
});

await check("auditoria registra ator, motivo, contagem e o estado anterior de cada viagem", async () => {
  const audit = await db.doc(`trip_removal_audits/${auditId}`).get();
  assert.equal(audit.get("state"), "COMPLETED");
  assert.equal(audit.get("actorUserId"), "senior-1");
  assert.equal(audit.get("targetUserId"), "cheater");
  assert.equal(audit.get("reason"), "Trapaça na competição");
  assert.equal(audit.get("removedCount"), 451);
  assert.equal(audit.get("walletsUntouched"), true);
  const batches = await db.collection(`trip_removal_audits/${auditId}/batches`).get();
  const items = batches.docs.flatMap((doc) => doc.get("items"));
  assert.equal(items.length, 451);
  assert.ok(items.every((item) => item.tripId && "syncVersion" in item));
});

await check("repetir é idempotente: nada a remover", async () => {
  const preview = await previewSeniorMemberTripRemoval.run({ targetUserId: "cheater" }, senior("senior-1"));
  assert.equal(preview.activeTrips, 0);
  await rejects(removeAllMemberTripsSenior.run({ targetUserId: "cheater", reason: "Trapaça na competição", expectedCount: 451, confirmation: CONFIRM }, senior("senior-1")), "failed-precondition");
});

await check("consulta as exclusões auditadas e pré-visualiza apenas viagens com prova de servidor", async () => {
  const rows = await listSeniorTripRemovalAudits.run({}, senior("senior-1"));
  assert.ok(rows.audits.some(row => row.auditId === auditId && row.targetUserId === "cheater"));
  const preview = await previewSeniorTripRestore.run({ auditId }, senior("senior-1"));
  assert.equal(preview.available, 450, "a viagem legada sem prova de servidor não é restaurada automaticamente");
  assert.equal(preview.trips.length, 100, "a prévia é paginada com limite seguro");
});

await check("recupera viagens selecionadas e o slot operacional, com nova auditoria", async () => {
  const result = await restoreSeniorMemberTrips.run({ auditId, tripIds: ["c-0", "c-1"], reason: "Correção administrativa", confirmation: "RECUPERAR VIAGENS" }, senior("senior-1"));
  assert.equal(result.success, true); assert.equal(result.restored, 2);
  const restored = await db.doc("historico_viagens/c-0").get();
  assert.equal(restored.get("deleted"), false); assert.equal(restored.get("status"), "SERVER_CONFIRMED");
  assert.equal(restored.get("syncVersion"), 5); assert.equal(restored.get("seniorRestoreAuditId"), auditId);
  const slot = await db.doc("trip_operation_slots/c-0").get();
  assert.equal(slot.get("deleted"), false); assert.equal(slot.get("deletedAt"), undefined);
  assert.equal(slot.get("restorationAuditId"), auditId);
  const audit = await db.doc(`trip_removal_audits/${auditId}`).get(); assert.equal(audit.get("restoredCount"), 2);
  const listed = (await listSeniorTripRemovalAudits.run({}, senior("senior-1"))).audits.find(row => row.auditId === auditId);
  assert.equal(listed.totalRemoved, 451);
  assert.equal(listed.restored, 2);
  assert.equal(listed.remaining, 449);
  assert.equal(listed.removed, 449, "APK instalado recebe somente o saldo pendente");
  const completed = db.doc("trip_removal_audits/completed-list-fixture");
  await completed.set({ state: "COMPLETED", targetUserId: "cheater", removedCount: 2, restoredCount: 2, createdAt: admin.firestore.FieldValue.serverTimestamp() });
  try {
    const pending = await listSeniorTripRemovalAudits.run({}, senior("senior-1"));
    assert.ok(!pending.audits.some(row => row.auditId === completed.id));
    const history = await listSeniorTripRemovalAudits.run({ includeCompleted: true }, senior("senior-1"));
    const archived = history.audits.find(row => row.auditId === completed.id);
    assert.equal(archived.remaining, 0); assert.equal(archived.totalRemoved, 2);
    assert.equal((await completed.get()).exists, true, "auditoria concluída não é apagada");
  } finally { await completed.delete(); }
});

await check("lista do Painel Sênior inclui contas bloqueadas (accountStatus e status legado) com tipo 'blocked'", async () => {
  const result = await listSeniorSuspendedMembers.run({}, senior("senior-1"));
  const blocked = result.members.filter((member) => member.suspensionType === "blocked");
  const ids = blocked.map((member) => member.userId).sort();
  assert.deepEqual(ids, ["auth-only-blocked", "auth-only-inactive", "blocked-legacy", "blocked-user"]);
  const sample = blocked.find((member) => member.userId === "blocked-user");
  assert.equal(sample.suspension.reason, "Trapaça");
  assert.ok(!result.members.some((member) => member.userId === "honest"));
});

await check("recupera conta bloqueada no Authentication e no perfil, sem reativar contas inativas", async () => {
  await rejects(recoverSeniorBlockedAccount.run({ targetUserId: "blocked-user", reason: "Revisão administrativa", confirmation: false }, senior("senior-1")), "invalid-argument");
  await rejects(recoverSeniorBlockedAccount.run({ targetUserId: "honest", reason: "Revisão administrativa", confirmation: true }, senior("senior-1")), "failed-precondition");
  const result = await recoverSeniorBlockedAccount.run({ targetUserId: "blocked-user", reason: "Revisão administrativa", confirmation: true }, senior("senior-1"));
  assert.equal(result.success, true); assert.equal((await auth.getUser("blocked-user")).disabled, false);
  const profile = await db.doc("users/blocked-user").get();
  assert.equal(profile.get("status"), "active"); assert.equal(profile.get("accountStatus"), "active");
  assert.equal(profile.get("accountActionState"), "COMPLETED"); assert.equal(profile.get("unblockReason"), "Revisão administrativa");
});

await check("bloqueio apenas no Authentication pode ser recuperado, sem remover uma restrição independente", async () => {
  await rejects(recoverSeniorBlockedAccount.run({ targetUserId: "auth-only-inactive", reason: "Revisão administrativa", confirmation: true }, senior("senior-1")), "failed-precondition");
  const result = await recoverSeniorBlockedAccount.run({ targetUserId: "auth-only-blocked", reason: "Revisão administrativa", confirmation: true }, senior("senior-1"));
  assert.equal(result.success, true);
  assert.equal((await auth.getUser("auth-only-blocked")).disabled, false);
  assert.equal((await db.doc("users/auth-only-blocked").get()).get("status"), "active");
});
await check("exclusão lógica de perfil preserva o UID, vínculos e papel administrativo ao restaurar", async () => {
  const deleted = await deleteSeniorProfile.run({ targetUserId: "cheater", companyId: "f1", reason: "Teste de reversão de perfil", confirmation: true }, senior("senior-1"));
  assert.equal(deleted.success, true);
  assert.equal((await auth.getUser("cheater")).disabled, true);
  const records = await listSeniorSuspendedMembers.run({}, senior("senior-1"));
  assert.ok(records.members.some(m => m.userId === "cheater" && m.user.deleted === true));
  const restored = await recoverSeniorBlockedAccount.run({ targetUserId: "cheater", reason: "Reversão autorizada do perfil", confirmation: true, restoreDeleted: true }, senior("senior-1"));
  assert.equal(restored.success, true);
  assert.equal((await auth.getUser("cheater")).disabled, false);
  assert.equal((await db.doc("users/cheater").get()).get("deleted"), false);
  assert.deepEqual((await db.doc("companyMembers/cheater_f1").get()).get("roles"), ["admin", "driver"]);
});
await check("reverte remoção de vínculo auditado sem inventar papéis ou sobrescrever outra empresa", async () => {
  await db.doc("users/cheater").update({ companyId: "f1", status: "active", roles: ["admin", "driver"], role: "admin" });
  const removed = await removeDriverFromFleetSenior.run({ targetUserId: "cheater", companyId: "f1", reason: "Teste de recuperação de vínculo" }, senior("senior-1"));
  assert.equal(removed.success, true);
  assert.equal((await db.doc("companyMembers/cheater_f1").get()).exists, false);
  const audit = await db.doc("company_access/f1/members/cheater").get();
  const removalId = audit.get("removalActionId");
  assert.ok(removalId);
  await db.doc("users/cheater").update({ companyId: "f2", status: "active", role: "driver", roles: ["driver"] });
  await rejects(restoreSeniorMemberAccess.run({ auditId: removalId, reason: "Reversão do vínculo", confirmation: true }, plain("honest")), "permission-denied");
  const preview = await previewSeniorTripRestore.run({ auditId }, senior("senior-1"));
  assert.ok(preview.removals.some(m => m.auditId === removalId && m.recoverable));
  const result = await restoreSeniorMemberAccess.run({ auditId: removalId, reason: "Reversão do vínculo", confirmation: true }, senior("senior-1"));
  assert.equal(result.success, true);
  assert.ok(result.roles.includes("admin"));
  assert.equal((await db.doc("users/cheater").get()).get("companyId"), "f2");
  assert.equal((await db.doc("users/cheater").get()).get("role"), "driver");
  assert.equal((await db.doc("company_access/f1/members/cheater").get()).get("status"), "active");
  await rejects(restoreSeniorMemberAccess.run({ auditId: removalId, reason: "Reversão duplicada", confirmation: true }, senior("senior-1")), "failed-precondition");
});
await check("restaura slot legado sem os três marcadores somente quando toda a identidade e auditoria coincidem", async () => {
  const id = "c-2";
  const trip = (await db.doc(`historico_viagens/${id}`).get()).data();
  // Add an audit-equivalent legacy slot fixture to a separate test removal.
  await db.doc("historico_viagens/legacy-slot-recovery").set({ ...trip, deleted: false, status: "SERVER_CONFIRMED",
    driverId: "honest", companyId: "f1", jobId: "legacy-job", syncVersion: 3 });
  await db.doc("trip_operation_slots/legacy-slot-recovery").set({ tripId: "legacy-slot-recovery", driverId: "honest", companyId: "f1", jobId: "legacy-job", deleted: false });
  const count = (await previewSeniorMemberTripRemoval.run({ targetUserId: "honest" }, senior("senior-1"))).activeTrips;
  const removed = await removeAllMemberTripsSenior.run({ targetUserId: "honest", reason: "Teste compatibilidade de auditoria", expectedCount: count, confirmation: CONFIRM }, senior("senior-1"));
  const slot = db.doc("trip_operation_slots/legacy-slot-recovery");
  const del = admin.firestore.FieldValue.delete();
  await slot.update({ deletedBy: del, deletionAuditId: del, deletionReason: del, deletedReason: "CONFIRMED_HISTORY_REBUILD" });
  const request = { auditId: removed.auditId, tripIds: ["legacy-slot-recovery"], reason: "Reversão verificada", confirmation: "RECUPERAR VIAGENS" };
  await slot.update({ driverId: "cheater" });
  await rejects(restoreSeniorMemberTrips.run(request, senior("senior-1")), "failed-precondition");
  await slot.update({ driverId: "honest", deletionAuditId: "another-audit" });
  await rejects(restoreSeniorMemberTrips.run(request, senior("senior-1")), "failed-precondition");
  await slot.update({ deletionAuditId: del });
  const restored = await restoreSeniorMemberTrips.run(request, senior("senior-1"));
  assert.equal(restored.restored, 1);
  assert.equal((await slot.get()).get("restorationEvidence"), "ORIGINAL_TRIP_AUDIT_AND_SLOT_IDENTITY");
});
await check("proprietário com exclusão repetida recupera o perfil sem ativar Authentication automaticamente", async () => {
  const uid = "legacy-owner";
  await auth.createUser({ uid, email: uid + "@example.test" });
  await db.doc(`users/${uid}`).set({ name: uid, status: "active", accountStatus: "active", companyId: "legacy-owner-fleet", role: "admin" });
  await db.doc("frotas/legacy-owner-fleet").set({ ownerId: uid, status: "active" });
  const removed = await deleteSeniorProfile.run({ targetUserId: uid, companyId: "legacy-owner-fleet", reason: "Exclusão anterior", confirmation: true }, senior("senior-1"));
  await db.doc(`audit_senior_employee_actions/${removed.actionId}`).update({ "previousState.accountStatus": "deleted" });
  const request = { targetUserId: uid, reason: "Revisão de exclusão repetida", confirmation: true, restoreDeleted: true };
  await db.doc("frotas/legacy-owner-fleet").update({ ownerId: "honest" });
  await rejects(recoverSeniorBlockedAccount.run(request, senior("senior-1")), "failed-precondition");
  await db.doc("frotas/legacy-owner-fleet").update({ ownerId: uid });
  const result = await recoverSeniorBlockedAccount.run(request, senior("senior-1"));
  assert.equal(result.success, true);
  assert.equal((await auth.getUser(uid)).disabled, true);
  const restored = await db.doc(`users/${uid}`).get();
  assert.equal(restored.get("deleted"), false);
  assert.equal(restored.get("accountStatus"), "blocked");
  assert.equal((await db.doc("frotas/legacy-owner-fleet").get()).get("ownerId"), uid);
  await recoverSeniorBlockedAccount.run({ targetUserId: uid, reason: "Desbloqueio separado autorizado", confirmation: true }, senior("senior-1"));
  assert.equal((await auth.getUser(uid)).disabled, false);
});
console.log(`PASS: ${checks.length} verificações do Painel Sênior (promoção, bloqueados e recuperação de viagens)`);
process.exit(0);
