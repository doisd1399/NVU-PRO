import assert from "node:assert/strict";
import { createRequire } from "node:module";

// nudgeDriverAboutWork de ponta a ponta no emulador: só gestor da empresa do trabalho, um aviso a cada 2 h, só ao motorista do trabalho.
const projectId = "demo-nvu-v36-4-staging";
assert.equal(process.env.GCLOUD_PROJECT, projectId);
assert.match(process.env.FIRESTORE_EMULATOR_HOST || "", /^127\.0\.0\.1:\d+$/);
const require = createRequire(new URL("../functions/package.json", import.meta.url));
const admin = require(process.cwd() + "/functions/lib/firebaseAdmin.js");
if (!admin.apps.length) admin.initializeApp({ projectId });
const { nudgeDriverAboutWork, NUDGE_MIN_GAP_MS } = require("./lib/driverNudge.js");
const { refreshCompanyAccess } = require("./lib/companyAccess.js");
const db = admin.firestore();
const call = (data, uid) => nudgeDriverAboutWork.run(data, { auth: uid ? { uid, token: {} } : undefined });
const failsWith = (promise, code) => assert.rejects(promise, error => { assert.ok(String(error.code).includes(code), `esperado ${code}, veio ${error.code}: ${error.message}`); return true; });
const results = [];
async function test(name, fn) { try { await fn(); results.push("PASS"); console.log(`PASS ${name}`); } catch (error) { results.push("FAIL"); console.error(`FAIL ${name}`, error); } }
const notifications = async () => (await db.collection("notifications").get()).docs.map(d => d.data());
try {
  for (const [c, owner] of [["a", "owner-a"], ["b", "owner-b"]]) {
    await db.doc(`frotas/${c}`).set({ ownerId: owner, userId: owner, companyName: c.toUpperCase(), simulatorId: "gto", status: "active" });
    await db.doc(`users/${owner}`).set({ name: `Dono ${c}`, companyId: c, role: "admin", status: "active" });
    await refreshCompanyAccess(db, owner, c);
  }
  await db.doc("users/drv-a").set({ name: "Caio Lima", role: "driver", companyId: "a", status: "active" });
  await db.doc("companyMembers/drv-a_a").set({ userId: "drv-a", companyId: "a", roles: ["driver"], status: "active" });
  await refreshCompanyAccess(db, "drv-a", "a");
  const job = (extra = {}) => ({ companyId: "a", driverId: "drv-a", status: "active", contractName: "BLS - 30", progress: 3, totalDeliveries: 10, ...extra });
  await db.doc("trabalhos/w1").set(job());
  await db.doc("trabalhos/w-done").set(job({ status: "completed" }));
  await db.doc("trabalhos/w-nodriver").set(job({ driverId: "" }));
  await db.doc("trabalhos/w-b").set(job({ companyId: "b" }));
  const before = (await db.doc("trabalhos/w1").get()).data();

  await test("gestor avisa o motorista: uma notificação só para ele; o trabalho não muda", async () => {
    const r = await call({ companyId: "a", workId: "w1" }, "owner-a");
    assert.equal(r.success, true); assert.ok(r.nextAllowedAtMs > Date.now());
    const list = await notifications(); assert.equal(list.length, 1);
    const n = list[0]; assert.equal(n.userId, "drv-a"); assert.equal(n.targetProfile, "driver"); assert.equal(n.type, "JOB_NUDGE"); assert.equal(n.read, false);
    assert.match(n.message, /BLS - 30/); assert.equal(n.metadata.jobId, "w1"); assert.equal(n.actorUserId, "owner-a");
    assert.deepEqual((await db.doc("trabalhos/w1").get()).data(), before, "o trabalho não é alterado");
    const control = (await db.doc("driver_nudges/w1").get()).data(); assert.equal(control.count, 1); assert.equal(control.driverId, "drv-a");
  });
  await test("segundo aviso em menos de 2 h é recusado com o tempo de espera; nada novo é criado", async () => {
    await assert.rejects(call({ companyId: "a", workId: "w1" }, "owner-a"), error => { assert.ok(String(error.code).includes("resource-exhausted")); assert.ok(error.details.retryAfterMs > 0 && error.details.retryAfterMs <= NUDGE_MIN_GAP_MS); assert.match(error.message, /Tente de novo em/); return true; });
    assert.equal((await notifications()).length, 1);
  });
  await test("depois de 2 h o aviso é permitido de novo", async () => {
    await db.doc("driver_nudges/w1").update({ lastAtMs: Date.now() - NUDGE_MIN_GAP_MS - 1000 });
    await call({ companyId: "a", workId: "w1" }, "owner-a");
    assert.equal((await notifications()).length, 2); assert.equal((await db.doc("driver_nudges/w1").get()).get("count"), 2);
  });
  await test("quem não administra a empresa é recusado (motorista, outra empresa, sem login)", async () => {
    await failsWith(call({ companyId: "a", workId: "w1" }, "drv-a"), "permission-denied");
    await failsWith(call({ companyId: "a", workId: "w1" }, "owner-b"), "permission-denied");
    await failsWith(call({ companyId: "b", workId: "w1" }, "owner-b"), "permission-denied"); // gestor de B tentando um trabalho de A
    await failsWith(call({ companyId: "a", workId: "w1" }, null), "unauthenticated");
    assert.equal((await notifications()).length, 2);
  });
  await test("trabalho concluído, sem motorista ou inexistente não gera aviso", async () => {
    await failsWith(call({ companyId: "a", workId: "w-done" }, "owner-a"), "failed-precondition");
    await failsWith(call({ companyId: "a", workId: "w-nodriver" }, "owner-a"), "failed-precondition");
    await failsWith(call({ companyId: "a", workId: "nao-existe" }, "owner-a"), "not-found");
    assert.equal((await notifications()).length, 2);
  });
  await test("entradas inválidas e ping de aquecimento", async () => {
    await failsWith(call({ companyId: "a" }, "owner-a"), "invalid-argument"); await failsWith(call({ workId: "w1" }, "owner-a"), "invalid-argument"); await failsWith(call(null, "owner-a"), "invalid-argument");
    assert.deepEqual(await call({ __warm: true }, null), { success: true, warm: true });
  });
} catch (error) { results.push("FAIL"); console.error(error); }
console.log(`${results.filter(r => r === "PASS").length} passaram, ${results.filter(r => r === "FAIL").length} falharam`);
process.exit(results.includes("FAIL") || results.length === 0 ? 1 : 0);
