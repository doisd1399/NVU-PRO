import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";

// Trabalho designado por CAMPANHA de recompensa: quando a empresa o cancela na Central, a oferta ligada a ele e a campanha (sem outras
// ofertas abertas) são encerradas. Fluxo real no emulador: comando operacional de cancelamento + o gatilho do servidor.
const projectId = "demo-nvu-v36-4-staging";
assert.equal(process.env.GCLOUD_PROJECT, projectId, "Only the disposable demo project is allowed");
assert.match(process.env.FIRESTORE_EMULATOR_HOST || "", /^127\.0\.0\.1:\d+$/);
const require = createRequire(new URL("../functions/package.json", import.meta.url));
const admin = require(process.cwd() + "/functions/lib/firebaseAdmin.js");
if (!admin.apps.length) admin.initializeApp({ projectId });
const { executeOperationalCommand } = require("./lib/operationalCommands.js");
const { closeRewardOffersOfJob, closeRewardOnJobCancel, jobJustCancelled } = require("./lib/rewardJobCancel.js");
const { refreshCompanyAccess } = require("./lib/companyAccess.js");
const environment = await initializeTestEnvironment({ projectId, firestore: { rules: fs.readFileSync("firestore.rules", "utf8") } });
const db = admin.firestore();
const ctx = uid => ({ auth: { uid, token: {} } });
const get = async path => await db.doc(path).get();
const snap = data => ({ exists: data !== undefined, data: () => data });
// O que a plataforma faz ao gravar o trabalho: chama o gatilho com o antes e o depois.
const fire = (jobId, before, after) => closeRewardOnJobCancel.run({ before: snap(before), after: snap(after) }, { params: { jobId } });
let seq = 0;
const cancelInCentral = async (jobId, by = "owner-a") => {
  const before = (await get(`trabalhos/${jobId}`)).data();
  await executeOperationalCommand(db, { action: "cancel", companyId: "a", requestId: `central-cancel-${++seq}-${Date.now()}`, jobId }, ctx(by));
  const after = (await get(`trabalhos/${jobId}`)).data();
  assert.equal(after.status, "cancelled", "o comando cancelou o trabalho");
  await fire(jobId, before, after);
};
const job = (id, driver, status = "pending") => [`trabalhos/${id}`, { companyId: "a", driverId: driver, motoristaId: driver, contractId: "contract-a", vehicleId: "vehicle-a", trailerId: null, status, operationalCommandVersion: 1, operationalRevision: 1, totalDeliveries: 12, contractName: "BLS - 160" }];
const seed = async () => {
  await environment.clearFirestore();
  const rows = [
    ["frotas/a", { ownerId: "owner-a", userId: "owner-a", companyName: "DC Transportes", simulatorId: "GTO", status: "active", operationalCommandVersion: 1 }],
    ["users/owner-a", { name: "Dono", companyId: "a", role: "admin", status: "active" }],
    ["users/driver-a", { name: "Motorista A", role: "driver", roles: ["driver"], companyId: "a", status: "active" }],
    ["users/driver-b", { name: "Motorista B", role: "driver", roles: ["driver"], companyId: "a", status: "active" }],
    ["companyMembers/driver-a_a", { userId: "driver-a", companyId: "a", roles: ["driver"], status: "active" }],
    ["companyMembers/driver-b_a", { userId: "driver-b", companyId: "a", roles: ["driver"], status: "active" }],
    ["contratos/contract-a", { companyId: "a", name: "BLS - 160", simulator: "GTO", mode: "simple", totalDeliveries: 12, deadlineDays: 7, status: "active" }],
    ["veiculos/vehicle-a", { companyId: "a", name: "Iveco", plate: "ABC", status: "available" }],
    // Campanha de um motorista só (a do relato) e campanha compartilhada por dois motoristas.
    ["rewardCampaigns/camp-solo", { companyId: "a", status: "active", acceptedCount: 1, driversCount: 1, name: "BLS - 160" }],
    ["rewardOffers/camp-solo_driver-a", { campaignId: "camp-solo", companyId: "a", driverId: "driver-a", status: "accepted", jobId: "job-solo", contractName: "BLS - 160", trips: 3, totalCents: 4500 }],
    ["rewardCampaigns/camp-shared", { companyId: "a", status: "active", acceptedCount: 2, driversCount: 2, name: "BLS - 50" }],
    ["rewardOffers/camp-shared_driver-a", { campaignId: "camp-shared", companyId: "a", driverId: "driver-a", status: "pending", jobId: "job-shared-a", contractName: "BLS - 50" }],
    ["rewardOffers/camp-shared_driver-b", { campaignId: "camp-shared", companyId: "a", driverId: "driver-b", status: "accepted", jobId: "job-shared-b", contractName: "BLS - 50" }],
    ["rewardPayments/pay-1", { campaignId: "camp-solo", companyId: "a", driverId: "driver-a", status: "pending", amountCents: 5000 }],
    job("job-solo", "driver-a", "active"), job("job-shared-a", "driver-a"), job("job-shared-b", "driver-b", "active"), job("job-plain", "driver-b"),
  ];
  const batch = db.batch(); rows.forEach(([path, data]) => batch.set(db.doc(path), data)); await batch.commit();
  await refreshCompanyAccess(db, "owner-a", "a");
};
const results = [];
async function test(name, fn) { try { await seed(); await fn(); results.push("PASS"); console.log(`PASS ${name}`); } catch (error) { results.push("FAIL"); console.error(`FAIL ${name}`, error); } }

try {
  await test("a empresa cancela na Central o trabalho da campanha: a oferta e a campanha (sem outras ofertas) são encerradas; pagamentos e ganhos ficam", async () => {
    await cancelInCentral("job-solo");
    const offer = (await get("rewardOffers/camp-solo_driver-a")).data();
    assert.equal(offer.status, "cancelled"); assert.equal(offer.cancelledReason, "job_cancelled");
    assert.equal(offer.trips, 3, "viagens já registradas ficam"); assert.equal(offer.totalCents, 4500, "ganhos já registrados ficam");
    const campaign = (await get("rewardCampaigns/camp-solo")).data();
    assert.equal(campaign.status, "cancelled"); assert.equal(campaign.cancelReason, "work_cancelled"); assert.equal(campaign.acceptedCount, 0);
    assert.equal((await get("rewardPayments/pay-1")).get("status"), "pending", "pagamentos já gerados não são tocados"); assert.equal((await get("rewardPayments/pay-1")).get("amountCents"), 5000);
    const notice = await get("notifications/REWARD_JOB_CANCELLED_job-solo_driver-a"); assert.equal(notice.exists, true); assert.equal(notice.get("targetProfile"), "driver"); assert.match(notice.get("message"), /campanha .* encerrada/);
  });
  await test("campanha com outro motorista continua para ele: só a oferta do trabalho cancelado termina", async () => {
    await cancelInCentral("job-shared-a");
    assert.equal((await get("rewardOffers/camp-shared_driver-a")).get("status"), "cancelled");
    assert.equal((await get("rewardOffers/camp-shared_driver-b")).get("status"), "accepted", "o outro motorista continua");
    assert.equal((await get("rewardCampaigns/camp-shared")).get("status"), "active", "a campanha segue ativa para quem restou");
    assert.equal((await get("trabalhos/job-shared-b")).get("status"), "active", "o trabalho do outro motorista não muda");
    await cancelInCentral("job-shared-b");   // quando o último trabalho também é cancelado, a campanha encerra
    assert.equal((await get("rewardCampaigns/camp-shared")).get("status"), "cancelled"); assert.equal((await get("rewardCampaigns/camp-shared")).get("cancelReason"), "work_cancelled");
  });
  await test("trabalho comum (sem campanha) e outra empresa não são afetados; repetir o gatilho é inofensivo", async () => {
    await cancelInCentral("job-plain");
    assert.equal((await get("rewardCampaigns/camp-solo")).get("status"), "active"); assert.equal((await get("rewardOffers/camp-solo_driver-a")).get("status"), "accepted");
    const result = await closeRewardOffersOfJob(db, "job-plain", "a"); assert.equal(result.offers, 0);
    await cancelInCentral("job-solo"); const first = JSON.stringify((await get("rewardOffers/camp-solo_driver-a")).data());
    const again = await closeRewardOffersOfJob(db, "job-solo", "a"); assert.equal(again.offers, 0, "oferta já encerrada não é reescrita"); assert.equal(JSON.stringify((await get("rewardOffers/camp-solo_driver-a")).data()), first);
    assert.equal((await closeRewardOffersOfJob(db, "job-solo", "outra-empresa")).offers, 0, "outra empresa não encerra a oferta");
  });
  await test("oferta já recusada pelo motorista não é reescrita ao cancelar o trabalho (caminho que já cancela o trabalho)", async () => {
    await db.doc("rewardOffers/camp-solo_driver-a").update({ status: "declined" });
    await cancelInCentral("job-solo");
    assert.equal((await get("rewardOffers/camp-solo_driver-a")).get("status"), "declined"); assert.equal((await get("rewardCampaigns/camp-solo")).get("status"), "active", "a campanha não é tocada por uma oferta que já não estava aberta");
  });
  await test("só a transição para cancelado conta (gravações posteriores e outros estados não disparam)", async () => {
    assert.equal(jobJustCancelled({ status: "active" }, { status: "cancelled" }), true); assert.equal(jobJustCancelled({ status: "cancelled" }, { status: "cancelled", progress: 1 }), false);
    assert.equal(jobJustCancelled({ status: "active" }, { status: "completed" }), false); assert.equal(jobJustCancelled(undefined, { status: "cancelled" }), false);
    assert.equal(jobJustCancelled({ status: "pending" }, { status: "pending", deleted: true }), true, "trabalho retirado da lista também encerra"); assert.equal(jobJustCancelled({ status: "pending" }, undefined), true);
    await fire("job-solo", { status: "active", companyId: "a" }, { status: "active", companyId: "a", progress: 4 });
    assert.equal((await get("rewardCampaigns/camp-solo")).get("status"), "active", "andamento normal não encerra nada");
  });
} catch (error) { results.push("FAIL"); console.error(error); }
await environment.cleanup();
console.log(`${results.filter(r => r === "PASS").length} passaram, ${results.filter(r => r === "FAIL").length} falharam`);
process.exit(results.includes("FAIL") || results.length === 0 ? 1 : 0);
