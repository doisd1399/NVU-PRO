import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc } from "firebase/firestore";

// Avisos da empresa (RH, pedido de entrada, pedido de trabalho): o servidor grava para os gestores; o cliente do
// candidato/motorista não pode (regra real do Firestore) — era por isso que o RH nunca recebia aviso.
const projectId = "demo-nvu-v36-4-staging";
assert.equal(process.env.GCLOUD_PROJECT, projectId);
assert.match(process.env.FIRESTORE_EMULATOR_HOST || "", /^127\.0\.0\.1:\d+$/);
const require = createRequire(new URL("../functions/package.json", import.meta.url));
const admin = require(process.cwd() + "/functions/lib/firebaseAdmin.js");
if (!admin.apps.length) admin.initializeApp({ projectId });
const { noticeRecruitmentApplication, noticeJoinRequest, noticeJobDemand, managerRecipients, noticeDocumentId } = require("./lib/managerNotices.js");
const environment = await initializeTestEnvironment({ projectId, firestore: { rules: fs.readFileSync("firestore.rules", "utf8") } });
const db = admin.firestore();
const results = [];
async function test(name, fn) { try { await fn(); results.push("PASS"); console.log(`PASS ${name}`); } catch (error) { results.push("FAIL"); console.error(`FAIL ${name}`, error); } }
const seed = async () => {
  await environment.clearFirestore();
  await db.doc("frotas/a").set({ ownerId: "owner-a", userId: "owner-a", companyName: "DC Transportes", status: "active" });
  const user = (id, name, extra = {}) => db.doc(`users/${id}`).set({ name, role: "driver", status: "active", ...extra });
  await user("owner-a", "David Canto", { role: "admin", companyId: "a" }); await user("adm-a", "Segundo Gestor", { role: "admin", companyId: "a" });
  await user("adm-old", "Gestor antigo", { role: "admin", companyId: "a" }); await user("adm-off", "Gestor inativo", { role: "admin", companyId: "a" });
  await user("drv-a1", "Caio Silva", { companyId: "a" }); await user("cand1", "Fulano de Tal");
  const member = (uid, roles, extra = {}) => db.doc(`companyMembers/${uid}_a`).set({ userId: uid, companyId: "a", roles, ...extra });
  await member("adm-a", ["admin"], { status: "active" }); await member("adm-old", ["admin"]); await member("adm-off", ["admin"], { status: "inactive" }); await member("drv-a1", ["driver"], { status: "active" });
  await db.doc("companyMembers/other_b").set({ userId: "outro-b", companyId: "b", roles: ["admin"], status: "active" });
};
const noticesOf = async uid => (await db.collection("notifications").where("userId", "==", uid).get()).docs.map(row => ({ id: row.id, ...row.data() }));
try {
  await test("destinatários: dono + admins ativos (sem status vale ativo), sem inativos, sem motorista, sem outra empresa", async () => {
    await seed();
    assert.deepEqual((await managerRecipients(db, "a")).sort(), ["adm-a", "adm-old", "owner-a"]);
    assert.deepEqual((await managerRecipients(db, "a", "adm-a")).sort(), ["adm-old", "owner-a"], "quem originou não se avisa");
  });
  await test("inscrição no RH: cada gestor recebe um aviso corporativo com o formato que o app lê", async () => {
    await seed();
    const created = await noticeRecruitmentApplication(db, "app1", { companyId: "a", userId: "cand1", fullName: "Fulano de Tal", type: "driver_application", status: "pending" });
    assert.equal(created, 3);
    const [item] = await noticesOf("owner-a");
    assert.equal(item.type, "RH_APPLICATION"); assert.equal(item.targetProfile, "corporate"); assert.equal(item.companyId, "a"); assert.equal(item.read, false);
    assert.equal(item.message, "Fulano de Tal enviou uma inscrição para a empresa."); assert.deepEqual(item.metadata, { applicationId: "app1", applicantUserId: "cand1" });
    assert.equal(item.id, noticeDocumentId("owner-a", "RH_APPLICATION_app1_owner-a"), "mesmo id que o app gerava");
    assert.equal((await noticesOf("drv-a1")).length, 0); assert.equal((await noticesOf("adm-off")).length, 0); assert.equal((await noticesOf("cand1")).length, 0);
  });
  await test("repetir o evento não duplica; cadastro de empresa e inscrição já respondida não avisam", async () => {
    await seed();
    const input = { companyId: "a", userId: "cand1", fullName: "Fulano", type: "driver_application", status: "pending" };
    assert.equal(await noticeRecruitmentApplication(db, "app1", input), 3); assert.equal(await noticeRecruitmentApplication(db, "app1", input), 0);
    assert.equal((await noticesOf("owner-a")).length, 1);
    assert.equal(await noticeRecruitmentApplication(db, "app2", { ...input, type: "company_registration" }), 0);
    assert.equal(await noticeRecruitmentApplication(db, "app3", { ...input, status: "approved" }), 0);
    assert.equal(await noticeRecruitmentApplication(db, "app4", { ...input, companyId: "" }), 0);
  });
  await test("sem nome na inscrição usa o nome do cadastro; candidato que também é gestor não se avisa", async () => {
    await seed();
    await noticeRecruitmentApplication(db, "app5", { companyId: "a", userId: "cand1", status: "pending" });
    assert.equal((await noticesOf("owner-a"))[0].message, "Fulano de Tal enviou uma inscrição para a empresa.");
    assert.equal(await noticeRecruitmentApplication(db, "app6", { companyId: "a", userId: "adm-a", fullName: "Segundo Gestor", status: "pending" }), 2);
    assert.equal((await noticesOf("adm-a")).filter(row => row.metadata?.applicationId === "app6").length, 0, "não avisa a si mesmo");
  });
  await test("pedido de entrada: texto com a empresa, nova tentativa depois de recusada avisa de novo", async () => {
    await seed();
    assert.equal(await noticeJoinRequest(db, "req1", { empresaId: "a", motoristaId: "cand1", status: "pending" }), 3);
    const [item] = await noticesOf("owner-a");
    assert.equal(item.type, "WORK_REQUEST"); assert.ok(item.dedupeKey.startsWith("JOIN_COMPANY_"), "o app abre a aba de motoristas por este prefixo");
    assert.equal(item.message, "Fulano de Tal solicitou entrada na empresa DC Transportes."); assert.equal(item.metadata.driverId, "cand1");
    assert.equal(await noticeJoinRequest(db, "req2", { empresaId: "a", motoristaId: "cand1", status: "pending" }), 3);
    assert.equal((await noticesOf("owner-a")).length, 2);
    assert.equal(await noticeJoinRequest(db, "req3", { empresaId: "a", motoristaId: "cand1", status: "rejected" }), 0);
  });
  await test("pedido de trabalho do motorista chega aos gestores", async () => {
    await seed();
    assert.equal(await noticeJobDemand(db, "dem1", { companyId: "a", driverId: "drv-a1", status: "pending" }), 3);
    const [item] = await noticesOf("adm-a");
    assert.equal(item.message, "Caio Silva solicitou uma nova operação."); assert.deepEqual(item.metadata, { demandId: "dem1", driverId: "drv-a1" });
    assert.equal(item.dedupeKey, "WORK_REQUEST_dem1_adm-a");
  });
  await test("regras reais: o candidato NÃO grava aviso para o gestor (causa do problema); o gestor lê só o próprio", async () => {
    await seed(); await noticeRecruitmentApplication(db, "app1", { companyId: "a", userId: "cand1", fullName: "Fulano", status: "pending" });
    const candidate = environment.authenticatedContext("cand1").firestore();
    await assertFails(setDoc(doc(candidate, "notifications", "forjado"), { userId: "owner-a", companyId: "a", type: "RH_APPLICATION", title: "x", message: "y", targetProfile: "corporate", actorUserId: "cand1" }));
    await assertFails(getDoc(doc(candidate, "notifications", noticeDocumentId("owner-a", "RH_APPLICATION_app1_owner-a"))));
    const owner = environment.authenticatedContext("owner-a").firestore();
    await assertSucceeds(getDoc(doc(owner, "notifications", noticeDocumentId("owner-a", "RH_APPLICATION_app1_owner-a"))));
    await assertFails(getDoc(doc(owner, "notifications", noticeDocumentId("adm-a", "RH_APPLICATION_app1_adm-a"))));
  });
} finally { await environment.cleanup(); }
const failed = results.filter(value => value === "FAIL").length;
if (failed) { console.error(`MANAGER_NOTICES_FAIL: ${failed} de ${results.length}`); process.exit(1); }
console.log(`MANAGER_NOTICES_PASS: ${results.length} cenários (destinatários, formato, idempotência, regras).`);
