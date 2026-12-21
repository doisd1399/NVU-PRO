import assert from "node:assert/strict";
import { createRequire } from "node:module";
const projectId = "demo-nvu-v36-4-staging";
assert.equal(process.env.GCLOUD_PROJECT, projectId);
assert.match(process.env.FIRESTORE_EMULATOR_HOST || "", /^127\.0\.0\.1:\d+$/);
const require = createRequire(new URL("../functions/package.json", import.meta.url));
const admin = require(process.cwd() + "/functions/lib/firebaseAdmin.js");
if (!admin.apps.length) admin.initializeApp({ projectId });
const db = admin.firestore();
const { notifySeniorsOnCompanyCreated, notifySeniorsOfCompany } = require(process.cwd() + "/functions/lib/companyRegistrationNotice.js");

// 1.0.712: só quem tem acesso ao Painel Sênior (papel senior ativo) recebe o aviso de nova empresa.
const batch = db.batch();
batch.set(db.doc("users/senior-a"), { name: "Sênior A", role: "senior", status: "active" });
batch.set(db.doc("users/senior-b"), { name: "Sênior B", roles: ["admin", "senior"], status: "active" });
batch.set(db.doc("users/senior-suspended"), { name: "Sênior Suspenso", role: "senior", status: "suspended" });
batch.set(db.doc("users/company-admin"), { name: "Gestor", roles: ["admin", "driver"], status: "active", companyId: "x" });
batch.set(db.doc("users/driver"), { name: "Motorista", role: "driver", status: "active", companyId: "x" });
batch.set(db.doc("simulators/AbCdEfGhIjKlMnOpQrSt"), { name: "American Truck Simulator" });
await batch.commit();

const companyData = { companyName: "Transportes Horizonte", simulatorId: "AbCdEfGhIjKlMnOpQrSt", ownerId: "company-admin", status: "active" };
await db.doc("frotas/new-co").set(companyData);
const snap = await db.doc("frotas/new-co").get();

// Gatilho real (onCreate) executado duas vezes: simula a reentrega do evento.
await notifySeniorsOnCompanyCreated.run(snap, { params: { companyId: "new-co" } });
await notifySeniorsOnCompanyCreated.run(snap, { params: { companyId: "new-co" } });

const all = await db.collection("notifications").where("type", "==", "COMPANY_REGISTERED").get();
const recipients = all.docs.map(d => d.get("userId")).sort();
assert.deepEqual(recipients, ["senior-a", "senior-b"], "somente usuários do Painel Sênior ativos, um aviso por pessoa");
for (const doc of all.docs) {
  assert.equal(doc.get("title"), "Nova empresa cadastrada");
  assert.match(doc.get("message"), /Transportes Horizonte/);
  assert.match(doc.get("message"), /American Truck Simulator/);
  assert.equal(doc.get("targetProfile"), "corporate");
  assert.equal(doc.get("companyId"), "", "aviso da organização, visível em qualquer empresa ativa");
  assert.equal(doc.get("metadata.companyId"), "new-co");
}

// Um aviso já lido não volta a "não lido" quando o evento é reprocessado.
await db.doc(`notifications/COMPANY_REGISTERED_new-co_senior-a`).update({ read: true, lida: true });
const created = await notifySeniorsOfCompany(db, "new-co", companyData, Date.now());
assert.equal(created, 0, "reprocessamento não cria avisos duplicados");
assert.equal((await db.doc("notifications/COMPANY_REGISTERED_new-co_senior-a").get()).get("read"), true);

// Simulador gravado por nome e empresa sem simulador.
await notifySeniorsOfCompany(db, "co-ets", { companyName: "Rodovia Sul", simulatorName: "Euro Truck Simulator 2" }, Date.now());
assert.match((await db.doc("notifications/COMPANY_REGISTERED_co-ets_senior-b").get()).get("message"), /Rodovia Sul .*Euro Truck Simulator 2/);
await notifySeniorsOfCompany(db, "co-none", { companyName: "Sem Sim" }, Date.now());
assert.match((await db.doc("notifications/COMPANY_REGISTERED_co-none_senior-a").get()).get("message"), /Simulador não informado/);
console.log("company-registration-notice-emulator: PASS");
