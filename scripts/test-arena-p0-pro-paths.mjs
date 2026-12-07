/**
 * Arena NVU — P0, etapa 0 (Grupo C): caminhos REAIS de registro do Modo PRO (Windows ETS2/ATS, Android automação, PRO nativo v3 e APK antigo)
 * no EMULADOR LOCAL do Firestore, com as funções compiladas do servidor (functions/lib) e o código real das competições.
 * Confere a ligação entre pro_receipt_events, tripId, driverId, completedAt e serverValidatedAt, e se a viagem conta num desafio ao vivo.
 *   BASE      comportamento que precisa continuar igual depois das correções da P0 (falhar = regressão de compatibilidade).
 * Uso: node scripts/emulators-exec-clean.mjs firestore "node scripts/test-arena-p0-pro-paths.mjs"   (depois de npm --prefix functions run build)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";

const projectId = "demo-nvu-v36-4-staging";
assert.equal(process.env.GCLOUD_PROJECT, projectId, "só roda no projeto de demonstração do emulador");
assert.match(process.env.FIRESTORE_EMULATOR_HOST || "", /^127\.0\.0\.1:\d+$/, "só roda contra o emulador local");
const require = createRequire(new URL("../functions/package.json", import.meta.url));
const admin = require("./lib/firebaseAdmin");
admin.initializeApp({ projectId });
const db = admin.firestore();
const { executeOperationalCommand } = require("./lib/operationalCommands");
const { registerCanonicalSimpleTrip: simple } = require("./lib/registerCanonicalSimpleTrip");
const { registerGtoProReceipt: pro } = require("./lib/registerGtoProReceipt");
const { createChallenge, respondToChallenge, confirmPresence, advanceCompetition } = require("./lib/competitionsCore");
const { applyTripWrite, syncProgress } = require("./lib/competitionProgress");
const { registrationModeOf } = require("./lib/competitionPolicy");
const { productionPorts } = require("./lib/competitions");

const MIN = 60_000, HOUR = 3_600_000, T0 = Date.now();
const actor = uid => ({ auth: { uid, token: {} } });
const envAt = now => ({ now, stamp: now, ports: productionPorts });   // portas de PRODUÇÃO (validação, horário e simulador pelo catálogo)
const ms = v => (v && typeof v.toMillis === "function" ? v.toMillis() : typeof v === "number" ? v : NaN);
const rows = [];
async function check(id, name, run) {
  try { const note = (await run()) || ""; rows.push({ kind: "BASE", id, name, ok: true, note }); console.log(`BASE OK       ${id} ${name}${note ? ` — ${note}` : ""}`); }
  catch (error) { const note = String(error?.message || error).split("\n")[0]; rows.push({ kind: "BASE", id, name, ok: false, note }); console.error(`BASE FALHOU   ${id} ${name}: ${note}`); }
}

// Catálogo de simuladores do emulador (o servidor resolve o simulador da competição por ele).
const CATALOG = { ets2: { key: "ets2", code: "ETS2", name: "Euro Truck Simulator 2" }, ats: { key: "ats", code: "ATS", name: "American Truck Simulator" },
  gto: { key: "gto", code: "GTO", name: "Global Truck Online" }, wtds: { key: "wtds", code: "WTDS", name: "World Truck Driving Simulator" } };
{ const batch = db.batch(); for (const [id, data] of Object.entries(CATALOG)) batch.set(db.doc(`simulators/${id}`), { ...data, active: true }); await batch.commit(); }

/** Empresa, gestor, motorista, contrato e veículo do simulador + adversário de outra empresa; desafio 1x1 AO VIVO (janela T0-1h … T0+23h). */
async function scenario(tag, sim) {
  const s = `${tag}-${randomUUID().slice(0, 8)}`;
  const ids = { owner: `own-${s}`, driver: `drv-${s}`, rivalOwner: `rown-${s}`, rival: `riv-${s}`, company: `co-${s}`, rivalCompany: `rco-${s}`, contract: `ct-${s}`, vehicle: `veh-${s}`, rivalVehicle: `rveh-${s}`, pass: `pass-${s}` };
  const batch = db.batch();
  for (const [company, owner, members] of [[ids.company, ids.owner, [ids.owner, ids.driver]], [ids.rivalCompany, ids.rivalOwner, [ids.rivalOwner, ids.rival]]]) {
    batch.set(db.doc(`frotas/${company}`), { companyName: `Empresa ${company}`, ownerId: owner, userId: owner, status: "active", simulatorId: sim, operationalCommandVersion: 1 });
    batch.set(db.doc(`public_companies/${company}`), { companyName: `Empresa ${company}`, simulatorId: sim });
    for (const uid of members) {
      const roles = uid === owner ? ["owner", "admin", "driver"] : ["driver"];
      batch.set(db.doc(`users/${uid}`), { name: `Pessoa ${uid}`, companyId: company, email: `${uid}@example.test`, status: "active", role: uid === owner ? "admin" : "driver", roles });
      batch.set(db.doc(`public_users/${uid}`), { name: `Pessoa ${uid}`, companyId: company, status: "active" });
      batch.set(db.doc(`companyMembers/${uid}_${company}`), { userId: uid, companyId: company, roles, role: roles[0], status: "active" });
      batch.set(db.doc(`company_access/${company}/members/${uid}`), { userId: uid, companyId: company, roles, status: "active" });
    }
  }
  batch.set(db.doc(`contratos/${ids.contract}`), { companyId: ids.company, name: "Contrato P0", simulatorId: sim, simulator: CATALOG[sim].code, mode: "simple", totalDeliveries: 5, deadlineDays: 3, status: "active" });
  batch.set(db.doc(`veiculos/${ids.vehicle}`), { companyId: ids.company, name: "Caminhão P0", plate: "P0-0001", status: "available" });
  batch.set(db.doc(`veiculos/${ids.rivalVehicle}`), { companyId: ids.rivalCompany, name: "Caminhão rival", plate: "P0-0002", status: "available" });
  batch.set(db.doc(`competition_passes/${ids.pass}`), { ownerId: ids.driver, state: "available", competitionId: null, source: "purchase" });
  batch.set(db.doc(`competition_passes/${ids.pass}_rival`), { ownerId: ids.rival, state: "available", competitionId: null, source: "purchase" });
  await batch.commit();
  // Desafio criado "no passado" (relógio simulado) para estar ao vivo agora; as viagens abaixo usam o relógio REAL do servidor.
  const terms = { tripGoal: 0, mode: "trips", startsAtMs: T0 - HOUR, endsAtMs: T0 + 23 * HOUR, transport: { cargoType: "", notes: "", trailerRule: "any" }, vehicles: { mode: "any", models: [] } };
  const { competitionId } = await createChallenge(db, actor(ids.driver), { requestId: `req-${s}`, modality: "duel", opponentIds: [ids.rival], terms }, envAt(T0 - 3 * HOUR));
  await respondToChallenge(db, actor(ids.rival), { competitionId, decision: "accept" }, envAt(T0 - 3 * HOUR + 10 * MIN));
  await confirmPresence(db, actor(ids.driver), { competitionId, vehicleId: ids.vehicle }, envAt(T0 - 3 * HOUR + 20 * MIN));
  await confirmPresence(db, actor(ids.rival), { competitionId, vehicleId: ids.rivalVehicle }, envAt(T0 - 3 * HOUR + 30 * MIN));
  await advanceCompetition(db, competitionId, envAt(T0 - HOUR + MIN));
  const comp = (await db.doc(`competitions/${competitionId}`).get()).data();
  assert.equal(comp.status, "live", "pré-condição: desafio ao vivo"); assert.equal(comp.terms.simulatorId, sim, "simulador do desafio pelo catálogo");
  const assigned = await executeOperationalCommand(db, { action: "assign", companyId: ids.company, contractId: ids.contract, vehicleId: ids.vehicle, trailerId: null, driverId: ids.driver, requestId: `assign-${s}` }, actor(ids.owner));
  await executeOperationalCommand(db, { action: "start", companyId: ids.company, jobId: assigned.jobId, requestId: `start-${s}` }, actor(ids.driver));
  return { ...ids, competitionId, jobId: assigned.jobId };
}

/** Confere a viagem gravada pelo servidor, o evento de recibo e a contagem no desafio. */
async function verify(sc, tripId, { before, after, expectEvent = true, expectCounted = true, expectCaptureMs }) {
  const tripSnap = await db.doc(`historico_viagens/${tripId}`).get(); assert.ok(tripSnap.exists, "viagem gravada");
  const trip = tripSnap.data();
  assert.equal(trip.driverId, sc.driver); assert.equal(trip.motoristaId, sc.driver); assert.equal(trip.tripId, tripId);
  assert.equal(ms(trip.completedAt), ms(trip.serverValidatedAt), "completedAt = serverValidatedAt (horário do servidor)");
  assert.ok(ms(trip.serverValidatedAt) >= before - 1000 && ms(trip.serverValidatedAt) <= after + 1000, "serverValidatedAt no momento do registro");
  assert.equal(trip.veiculoId, sc.vehicle, "veículo copiado da operação pelo servidor");
  if (expectEvent) {
    assert.ok(trip.receiptEventKey, "receiptEventKey gravado");
    const event = await db.doc(`pro_receipt_events/${trip.receiptEventKey}`).get();
    assert.ok(event.exists, "pro_receipt_events existe"); assert.equal(event.get("tripId"), tripId, "evento → mesma viagem"); assert.equal(event.get("driverId"), sc.driver, "evento → mesmo motorista");
    assert.equal(event.get("jobId"), sc.jobId); assert.equal(event.get("companyId"), sc.company);
  } else {
    assert.equal(trip.receiptEventKey, undefined, "sem horário de captura não há chave de evento");
    assert.equal((await db.collection("pro_receipt_events").where("tripId", "==", tripId).get()).size, 0, "nenhum evento de recibo");
  }
  const facts = { mode: registrationModeOf(trip, productionPorts.tripIsValid(trip)), valid: productionPorts.tripIsValid(trip), atMs: productionPorts.tripEventMs(trip) };
  if (expectCaptureMs != null) assert.equal(facts.atMs, expectCaptureMs, "vale o horário da captura (até 2 h antes do servidor)");
  for (let n = 0; n < 2; n++) await applyTripWrite(db, envAt(Date.now()), tripId, trip);   // gatilho repetido
  await syncProgress(db, envAt(Date.now()), sc.competitionId);
  const progress = (await db.doc(`competition_progress/${sc.competitionId}`).get()).data() || {};
  const valid = progress.members?.[sc.driver]?.valid ?? 0;
  const ledger = await db.collection("competition_trip_ledger").where("competitionId", "==", sc.competitionId).get();
  if (expectCounted) { assert.equal(valid, 1, "conta 1 viagem no desafio"); assert.equal(ledger.size, 1, "1 entrada no livro"); assert.equal(ledger.docs[0].id, `${sc.competitionId}__${tripId}`); }
  else { assert.equal(valid, 0, "não conta no desafio"); assert.equal(ledger.size, 0, "nada no livro"); }
  return `modo=${facts.mode}, validada=${facts.valid}, contou=${valid}, evento=${expectEvent ? "sim" : "não"}`;
}

// ───── C1/C2. Windows (SDK do ETS2/ATS) via registerCanonicalSimpleTrip ─────
const scsTrip = (sc, sim, capturedAt) => {
  const eventId = randomUUID(), amountCents = sim === "ets2" ? 412345 : 287650, currency = sim === "ets2" ? "EUR" : "USD", id = `scs_${sc.driver}_${sim}_${eventId}`;
  const scsTelemetry = { version: 1, type: "job.delivered", eventId, simulatorKey: sim, capturedAt, origin: sim === "ets2" ? "Berlin" : "Phoenix", destination: sim === "ets2" ? "Praha" : "Las Vegas", amountCents, currency, distanceKm: 356.4 };
  return { tripId: id, canonicalTripId: id, idempotencyKey: id, source: "PRO_WINDOWS_SCS", automationSource: "SCS_TELEMETRY_SDK", driverId: sc.driver, motoristaId: sc.driver, companyId: sc.company, empresaId: sc.company,
    contractId: sc.contract, contratoId: sc.contract, jobId: sc.jobId, simulatorKey: sim, simulatorCode: sim.toUpperCase(), origem: scsTelemetry.origin, destino: scsTelemetry.destination,
    valor: amountCents / 100, valorCents: amountCents, currency, distanciaPercorrida: 356.4, scsTelemetry, veiculoId: sc.vehicle, completedAtLocal: new Date(capturedAt).toISOString() };
};
for (const [id, sim] of [["C1", "ets2"], ["C2", "ats"]]) {
  await check(id, `Windows ${sim.toUpperCase()}: evento do SDK registrado, ligado à viagem e ao motorista; conta 1 vez no desafio (reenvio idempotente)`, async () => {
    const sc = await scenario(`w${sim}`, sim), captured = Date.now() - 40 * MIN, payload = scsTrip(sc, sim, captured);
    const before = Date.now(), first = await simple.run({ trip: payload }, actor(sc.driver)), after = Date.now();
    assert.equal(first.registered, true); assert.equal(first.tripId, payload.tripId);
    const replay = await simple.run({ trip: payload }, actor(sc.driver)); assert.equal(replay.tripId, payload.tripId); assert.equal(replay.duplicate, true, "reenvio reconhecido");
    const trip = (await db.doc(`historico_viagens/${payload.tripId}`).get()).data();
    assert.equal(trip.telemetryEvidenceVersion, 1); assert.equal(trip.telemetryEvidenceTrust, "client_reported_sdk"); assert.equal(trip.source, "PRO_WINDOWS_SCS");
    return verify(sc, payload.tripId, { before, after, expectCaptureMs: captured });
  });
}

// ───── C3. Android automação (SimpleAutomationService) via registerCanonicalSimpleTrip ─────
const androidTrip = (sc, sim, capturedAt, extra = {}) => {
  const id = `simple_${sc.driver}_${randomUUID().slice(0, 12)}`;
  return { tripId: id, idempotencyKey: id, driverId: sc.driver, companyId: sc.company, contractId: sc.contract, jobId: sc.jobId, origem: "Cidade A", destino: "Cidade B", valor: 1234, valorCents: 123400,
    source: "simple_auto", simpleAutomation: true, simpleAutomationVersion: "android-automation", simulatorKey: sim, simulatorCode: sim.toUpperCase(), simpleReceiptResultScreenConfirmed: true,
    simpleReceiptBonusEvidence: "NONE", simpleReceiptCaptureAttemptId: `att-${randomUUID().slice(0, 8)}`, simpleReceiptCaptureContextEpoch: `${sim}:p0:${randomUUID().slice(0, 6)}`,
    veiculoId: sc.vehicle, ...(capturedAt != null ? { simpleReceiptCapturedAt: capturedAt } : {}), ...extra };
};
await check("C3", "Android automação (WTDS): captura com horário cria o evento de recibo na mesma transação e conta no desafio", async () => {
  const sc = await scenario("awtds", "wtds"), captured = Date.now() - 5 * MIN, payload = androidTrip(sc, "wtds", captured);
  const before = Date.now(), result = await simple.run({ trip: payload }, actor(sc.driver)), after = Date.now();
  assert.equal(result.registered, true);
  return verify(sc, payload.tripId, { before, after, expectCaptureMs: captured });
});

// ───── C4. PRO nativo v3 (GTO) via registerGtoProReceipt ─────
const nativeCapture = (sc, capturedAt) => ({ driverId: sc.driver, companyId: sc.company, contractId: sc.contract, jobId: sc.jobId, attemptId: `attempt-${randomUUID().slice(0, 8)}`,
  ...(capturedAt != null ? { capturedAt } : {}), contextEpoch: `global-truck:p0:${randomUUID().slice(0, 6)}`, origin: "Cidade A", destination: "Cidade B", amountCents: 123400, currency: "BRL",
  bonusEvidence: "OFFER_ONLY", receiptText: "Concluído\nValor a receber: R$ 1.234,00\nDobrar valor (ADS)", simulatorKey: "global-truck", simulatorCode: "GTO", packageId: "com.stargamesapps.gto" });
await check("C4", "PRO nativo v3 (GTO): evento de recibo ligado à viagem e ao motorista; simulador 'global-truck' resolvido para o da empresa; conta no desafio", async () => {
  const sc = await scenario("ngto", "gto"), captured = Date.now() - 3 * MIN, c = nativeCapture(sc, captured);
  const before = Date.now(), result = await pro.run(c, actor(sc.driver)), after = Date.now();
  assert.equal(result.registered, true);
  const trip = (await db.doc(`historico_viagens/${result.tripId}`).get()).data();
  assert.equal(trip.nativeSubmissionVersion, 3); assert.equal(trip.simpleAutomationVersion, "v3-native-immediate"); assert.equal(trip.simulatorId, "global-truck");
  return verify(sc, result.tripId, { before, after, expectCaptureMs: captured });
});

// ───── C5. APK antigo sem horário de captura ─────
await check("C5.1", "APK antigo (nativo, sem capturedAt): a viagem continua sendo REGISTRADA normalmente, mas sem evento de recibo NÃO conta no desafio (regra atual 'Modo PRO obrigatório')", async () => {
  const sc = await scenario("oldn", "gto"), c = nativeCapture(sc, null);
  const before = Date.now(), result = await pro.run(c, actor(sc.driver)), after = Date.now();
  assert.equal(result.registered, true, "registro da viagem preservado");
  return verify(sc, result.tripId, { before, after, expectEvent: false, expectCounted: false });
});
await check("C5.2", "APK antigo (automação, sem simpleReceiptCapturedAt): registrada normalmente; sem evento NÃO conta no desafio", async () => {
  const sc = await scenario("olda", "wtds"), payload = androidTrip(sc, "wtds", null);
  const before = Date.now(), result = await simple.run({ trip: payload }, actor(sc.driver)), after = Date.now();
  assert.equal(result.registered, true, "registro da viagem preservado");
  return verify(sc, payload.tripId, { before, after, expectEvent: false, expectCounted: false });
});

// ───── C6. Horário de captura além de 2 h: vale o horário do servidor (ninguém volta no tempo) ─────
await check("C6", "Windows ETS2 enviado 3 h depois da entrega: a viagem conta pelo horário do servidor, não pelo da captura", async () => {
  const sc = await scenario("late", "ets2"), captured = Date.now() - 3 * HOUR, payload = scsTrip(sc, "ets2", captured);
  const before = Date.now(); await simple.run({ trip: payload }, actor(sc.driver)); const after = Date.now();
  const trip = (await db.doc(`historico_viagens/${payload.tripId}`).get()).data();
  assert.equal(productionPorts.tripEventMs(trip), ms(trip.serverValidatedAt), "horário do evento = servidor");
  return verify(sc, payload.tripId, { before, after });
});

console.log(`\nResumo Grupo C: BASE ${rows.filter(r => r.ok).length}/${rows.length} ok (emulador local ${process.env.FIRESTORE_EMULATOR_HOST}, projeto ${projectId})`);
if (process.env.P0_REPORT_DIR) fs.writeFileSync(`${process.env.P0_REPORT_DIR}/grupo-c.json`, JSON.stringify({ geradoEm: new Date().toISOString(), ambiente: `emulador local do Firestore (${projectId}); funções compiladas de functions/lib`, resultados: rows }, null, 2));
process.exit(rows.some(r => !r.ok) ? 1 : 0);
