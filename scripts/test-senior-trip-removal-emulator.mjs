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
const { previewSeniorMemberTripRemoval, removeAllMemberTripsSenior } = require(path.resolve("functions/lib/seniorTripRemoval.js"));
const { listSeniorSuspendedMembers } = require(path.resolve("functions/lib/seniorEmployeeActions.js"));

const CONFIRM = "REMOVER TODAS AS VIAGENS";
const checks = [];
const check = async (name, fn) => { await fn(); checks.push(name); console.log("PASS", name); };
const rejects = async (promise, code) => {
  try { await promise; } catch (error) { assert.equal(error.code, code, `código esperado ${code}, veio ${error.code}: ${error.message}`); return error; }
  assert.fail(`deveria falhar com ${code}`);
};
const senior = (uid) => ({ auth: { uid, token: { senior: true, auth_time: Math.floor(Date.now() / 1000) } } });
const plain = (uid) => ({ auth: { uid, token: { auth_time: Math.floor(Date.now() / 1000) } } });

for (const uid of ["senior-1", "cheater", "honest", "blocked-user", "blocked-legacy"]) {
  await auth.createUser({ uid, email: `${uid}@example.test` }).catch(() => undefined);
  await db.doc(`users/${uid}`).set({ name: uid, email: `${uid}@example.test`, status: "active", accountStatus: "active" });
}
await db.doc("users/blocked-user").set({ name: "Bloqueado", status: "blocked", accountStatus: "blocked", blockedReason: "Trapaça" });
await db.doc("users/blocked-legacy").set({ name: "Legado", status: "disabled" });
await db.doc("frotas/f1").set({ companyName: "Frota 1", ownerId: "honest", status: "active" });
await db.doc("frotas/f2").set({ companyName: "Frota 2", ownerId: "honest", status: "active" });

const trip = (driverId, companyId, extra = {}) => ({ driverId, companyId, status: "SERVER_CONFIRMED", value: 100, tripNumber: "1", syncVersion: 3, ...extra });
for (let i = 0; i < 450; i += 1) await db.doc(`historico_viagens/c-${i}`).set(trip("cheater", i % 3 === 0 ? "f2" : "f1", { tripNumber: String(i) }));
await db.doc("historico_viagens/c-already").set(trip("cheater", "f1", { deleted: true, status: "DELETED" }));
await db.doc("historico_viagens/c-legacy").set({ motoristaId: "cheater", empresaId: "f1", status: "SERVER_CONFIRMED" });
for (let i = 0; i < 5; i += 1) await db.doc(`historico_viagens/h-${i}`).set(trip("honest", "f1"));
await db.doc("trip_operation_slots/c-0").set({ tripId: "c-0", driverId: "cheater", deleted: false });
await db.doc("wallets/cheater").set({ balance: 321.5 });
await db.doc("wallets/honest").set({ balance: 10 });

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

await check("lista do Painel Sênior inclui contas bloqueadas (accountStatus e status legado) com tipo 'blocked'", async () => {
  const result = await listSeniorSuspendedMembers.run({}, senior("senior-1"));
  const blocked = result.members.filter((member) => member.suspensionType === "blocked");
  const ids = blocked.map((member) => member.userId).sort();
  assert.deepEqual(ids, ["blocked-legacy", "blocked-user"]);
  const sample = blocked.find((member) => member.userId === "blocked-user");
  assert.equal(sample.suspension.reason, "Trapaça");
  assert.ok(!result.members.some((member) => member.userId === "honest"));
});

console.log(`PASS: ${checks.length} verificações do Painel Sênior (bloqueados + remoção de viagens)`);
process.exit(0);
