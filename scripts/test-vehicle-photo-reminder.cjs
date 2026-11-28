// Operação que começa sem foto do veículo: o motorista recebe um aviso (uma vez), com foto não recebe.
const assert = require("node:assert/strict");
const { initializeApp } = require("../functions/node_modules/firebase-admin/lib/app");
initializeApp({ projectId: process.env.GCLOUD_PROJECT || "demo-vehicle-photo" });
const admin = require("../functions/lib/firebaseAdmin");
const { remindVehiclePhotoOnStart, startedNow, hasVehiclePhoto } = require("../functions/lib/vehiclePhotoReminder");
let checks = 0; const ok = (name, fn) => Promise.resolve().then(fn).then(() => { checks++; console.log("PASS", name); });
(async () => {
  const db = admin.firestore();
  await ok("só conta quando a operação PASSA a ativa", () => {
    assert.equal(startedNow({ status: "pending" }, { status: "active" }), true);
    assert.equal(startedNow(undefined, { status: "active" }), true);
    assert.equal(startedNow({ status: "active" }, { status: "active" }), false);
    assert.equal(startedNow({ status: "active" }, { status: "completed" }), false);
    assert.equal(startedNow({ status: "pending" }, { status: "pending" }), false);
  });
  const job = { companyId: "c1", vehicleId: "v1", vehicleName: "Scania R450" };
  await ok("sem foto: cria UM aviso para o motorista, com id fixo por operação", async () => {
    assert.equal(await remindVehiclePhotoOnStart(db, "job1", job, "drv1"), true);
    const row = await db.doc("notifications/VEHICLE_PHOTO_job1").get();
    assert.equal(row.get("userId"), "drv1"); assert.equal(row.get("type"), "VEHICLE_PHOTO_REQUIRED"); assert.equal(row.get("targetProfile"), "driver");
    assert.equal(row.get("read"), false); assert.match(row.get("message"), /Scania R450/); assert.equal(row.get("metadata").jobId, "job1");
    assert.equal(row.get("pushManaged"), undefined, "sem pushManaged: o gatilho de notificação envia o push");
  });
  await ok("repetir o evento não duplica nem reabre o aviso lido", async () => {
    await db.doc("notifications/VEHICLE_PHOTO_job1").update({ read: true });
    assert.equal(await remindVehiclePhotoOnStart(db, "job1", job, "drv1"), false);
    assert.equal((await db.doc("notifications/VEHICLE_PHOTO_job1").get()).get("read"), true);
  });
  await ok("com foto na projeção do Ranking: nenhum aviso", async () => {
    await db.doc("rankingVehiclePhotos/drv2:gto:v1").set({ userId: "drv2", simulatorId: "gto", vehicleId: "v1", url: "https://exemplo.com/a.jpg" });
    assert.equal(await hasVehiclePhoto(db, "drv2", "v1"), true);
    assert.equal(await remindVehiclePhotoOnStart(db, "job2", job, "drv2"), false);
    assert.equal((await db.doc("notifications/VEHICLE_PHOTO_job2").get()).exists, false);
  });
  await ok("foto antiga no próprio perfil (vehiclePhotos / V2) também conta", async () => {
    await db.doc("users/drv3").set({ vehiclePhotos: { v1: { vehicleId: "v1", url: "https://exemplo.com/b.jpg" } } });
    await db.doc("users/drv4").set({ vehiclePhotosV2: { k: { vehicleId: "v1", url: "https://exemplo.com/c.jpg" } } });
    assert.equal(await hasVehiclePhoto(db, "drv3", "v1"), true); assert.equal(await hasVehiclePhoto(db, "drv4", "v1"), true);
  });
  await ok("foto de OUTRO veículo ou de OUTRO motorista não conta", async () => {
    assert.equal(await hasVehiclePhoto(db, "drv2", "v9"), false);
    assert.equal(await hasVehiclePhoto(db, "drv5", "v1"), false);
  });
  await ok("sem veículo ou sem motorista: não cria aviso e nunca lança erro", async () => {
    assert.equal(await remindVehiclePhotoOnStart(db, "job3", { companyId: "c1" }, "drv1"), false);
    assert.equal(await remindVehiclePhotoOnStart(db, "job4", job, ""), false);
  });
  console.log(`\n${checks} checks passed`);
})().catch(error => { console.error(error); process.exit(1); });
