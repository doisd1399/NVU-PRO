// Competições — fluxo ponta a ponta no EMULADOR do Firestore (Admin SDK real): transações reais, concorrência e valores gravados de verdade.
// O que o banco simulado não prova: `undefined` recusado pelo Firestore, disputa entre transações, carimbo de servidor e consultas reais.
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const projectId = "demo-nvu-v36-4-staging";
assert.equal(process.env.GCLOUD_PROJECT, projectId);
assert.match(process.env.FIRESTORE_EMULATOR_HOST || "", /^127\.0\.0\.1:\d+$/);
const require = createRequire(new URL("../functions/package.json", import.meta.url));
const admin = require(process.cwd() + "/functions/lib/firebaseAdmin.js");
if (!admin.apps.length) admin.initializeApp({ projectId });
const core = require("./lib/competitionsCore.js"), progress = require("./lib/competitionProgress.js"), events = require("./lib/competitionEvents.js"), finance = require("./lib/competitionFinance.js");
const db = admin.firestore();
const HOUR = 3_600_000, NOW = Date.now();
const ports = { tripIsValid: t => t.status === "completed" && t.serverValidatedAt != null, tripEventMs: t => typeof t.completedAt === "number" ? t.completedAt : null, tripAwaiting: t => t.status === "server_received",
  simulatorOfCompany: async c => String(c.simulatorId || ""), simulatorOfTrip: async (t, c) => String(t.simulatorId || c?.simulatorId || "") };
const envAt = now => ({ now, stamp: admin.firestore.FieldValue.serverTimestamp(), ports });
const ctx = (uid, senior = false) => ({ auth: { uid, token: senior ? { senior: true } : {} } });
const results = [];
async function test(name, fn) { try { await fn(); results.push("PASS"); console.log(`PASS ${name}`); } catch (error) { results.push("FAIL"); console.error(`FAIL ${name}`, error); } }
const get = path => db.doc(path).get();
const terms = (extra = {}) => ({ tripGoal: 10, startsAtMs: NOW + 2 * HOUR, endsAtMs: NOW + 26 * HOUR, transport: { cargoType: "", notes: "", trailerRule: "any" }, vehicles: { mode: "any", models: [] }, ...extra });

async function seed() {
  const c = (id, owner, sim = "sim1") => db.doc(`frotas/${id}`).set({ ownerId: owner, userId: owner, companyName: `Empresa ${id}`, simulatorId: sim, status: "active" });
  await c("A", "mA"); await c("B", "mB");
  const user = async (uid, name, companyId) => { await db.doc(`users/${uid}`).set({ name, status: "active", role: "driver", companyId }); await db.doc(`companyMembers/${uid}_${companyId}`).set({ userId: uid, companyId, roles: ["driver"], role: "driver", status: "active" }); await db.doc(`public_users/${uid}`).set({ name, companyId, status: "active" }); };
  await user("u1", "Ana Souza", "A"); await user("u2", "Bia Reis", "B"); await user("u3", "Caio Lima", "A");
  await db.doc("users/mA").set({ name: "Gestor A", status: "active", role: "admin", companyId: "A" }); await db.doc("users/org").set({ name: "Organização", status: "active", role: "senior" });
  for (const [id, co] of [["vA1", "A"], ["vB1", "B"]]) await db.doc(`veiculos/${id}`).set({ companyId: co, name: `Caminhão ${id}`, plate: `PL-${id}`, status: "available" });
  for (const id of ["p1", "p2"]) await db.doc(`competition_passes/${id}`).set({ ownerId: "u1", state: "available", competitionId: null, source: "purchase" });
  await db.doc("competition_passes/p3").set({ ownerId: "u2", state: "available", competitionId: null, source: "purchase" });
  // Quem aceita um desafio sem valor também usa um passe (1.0.678): u2 aceita com o p3b e deixa o p3 para o desafio que ele cria.
  await db.doc("competition_passes/p3b").set({ ownerId: "u2", state: "available", competitionId: null, source: "purchase" });
}
await seed();

try {
  await test("desafio completo com o Admin SDK real: criar → aceitar → presença → começar (passe usado) → viagens → resultado → homologação → estatísticas", async () => {
    const created = await core.createChallenge(db, ctx("u1"), { requestId: "e1", modality: "duel", opponentIds: ["u2"], terms: terms() }, envAt(NOW));
    const id = created.competitionId; let comp = (await get(`competitions/${id}`)).data(); const pass = comp.passes.u1;
    assert.equal((await get(`competition_passes/${pass}`)).get("state"), "reserved");
    await core.respondToChallenge(db, ctx("u2"), { competitionId: id, decision: "accept", passId: "p3b" }, envAt(NOW + 60_000));
    assert.equal((await get("competition_passes/p3b")).get("state"), "reserved", "o convidado também reserva o passe ao aceitar");
    await core.confirmPresence(db, ctx("u1"), { competitionId: id, vehicleId: "vA1" }, envAt(NOW + 70_000)); await core.confirmPresence(db, ctx("u2"), { competitionId: id, vehicleId: "vB1" }, envAt(NOW + 80_000));
    assert.equal(await core.advanceCompetition(db, id, envAt(NOW + 2 * HOUR)), "live"); assert.equal((await get(`competition_passes/${pass}`)).get("state"), "used"); assert.equal((await get("competition_passes/p3b")).get("state"), "used");
    // Chave de recibo ÚNICA por viagem e o recibo pro_receipt_events, como o servidor grava na mesma transação do registro.
    const trip = (driverId, companyId, vehicleId, tid = "") => ({ driverId, companyId, status: "completed", serverValidatedAt: 1, completedAt: NOW + 3 * HOUR, simulatorId: "sim1", vehicleId, source: "gto_auto", simpleAutomation: true, receiptEventKey: `ev_${tid || driverId}`, origem: "Hamburgo", destino: "Berlim", distanciaPercorrida: 289.4 });
    for (const [tid, d, co, v] of [["t1", "u1", "A", "vA1"], ["t2", "u1", "A", "vA1"], ["t3", "u2", "B", "vB1"]]) { const data = trip(d, co, v, tid); await db.doc(`historico_viagens/${tid}`).set(data); await db.doc(`pro_receipt_events/ev_${tid}`).set({ tripId: tid, driverId: d, companyId: co }); await progress.applyTripWrite(db, envAt(NOW + 4 * HOUR), tid, data); await progress.applyTripWrite(db, envAt(NOW + 4 * HOUR), tid, data); }
    assert.equal((await get(`competition_progress/${id}`)).get("members.u1.valid"), 2);
    // Modo PRO obrigatório: uma viagem por Print do u2 (validada) NÃO conta, e o detalhe das viagens contadas é gravado sem `undefined`
    const printTrip = { ...trip("u2", "B", "vB1"), gtoEntryMode: "print", imageHash: "h1", simpleAutomation: undefined, receiptEventKey: undefined }; delete printTrip.simpleAutomation; delete printTrip.receiptEventKey;
    await db.doc("historico_viagens/t-print").set(printTrip); await progress.applyTripWrite(db, envAt(NOW + 4 * HOUR), "t-print", printTrip);
    assert.equal((await get(`competition_progress/${id}`)).get("members.u2.valid"), 1, "Print não somou");
    const saved = (await get(`competition_progress/${id}`)).get("members.u1.trips"); assert.deepEqual(saved.map(t => [t.tripId, t.origin, t.destination, t.km]), [["t1", "Hamburgo", "Berlim", 289.4], ["t2", "Hamburgo", "Berlim", 289.4]]);
    await progress.closeCompetition(db, envAt(NOW + 26 * HOUR + 1), id);
    comp = (await get(`competitions/${id}`)).data(); assert.equal(comp.status, "preliminary"); assert.deepEqual(comp.result.standing.map(s => [s.id, s.valid, s.outcome]), [["u1", 2, "win"], ["u2", 1, "loss"]]);
    await progress.homologate(db, ctx("org", true), { competitionId: id }, envAt(NOW + 51 * HOUR));
    assert.equal((await get(`competitions/${id}`)).get("status"), "completed"); assert.equal((await get("competition_profiles/driver_u1")).get("stats.wins"), 1);
    await progress.homologate(db, ctx("org", true), { competitionId: id }, envAt(NOW + 52 * HOUR)); assert.equal((await get("competition_profiles/driver_u1")).get("stats.completed"), 1, "homologar de novo não conta duas vezes");
  });
  await test("concorrência real: dois pedidos iguais criam UM desafio; dois desafios disputando o MESMO passe reservam só em um", async () => {
    const same = await Promise.all([1, 2, 3].map(() => core.createChallenge(db, ctx("u3"), { requestId: "dup", modality: "duel", opponentIds: ["u2"], terms: terms() }, envAt(NOW)).catch(e => ({ error: e.message }))));
    // u3 não tem passe: os três pedidos falham do mesmo jeito (sem criar nada)
    assert.ok(same.every(r => r.error && /PASS_REQUIRED/.test(r.error)));
    await db.doc("competition_passes/p9").set({ ownerId: "u3", state: "available", competitionId: null, source: "purchase" });
    const dup = await Promise.all([1, 2, 3].map(() => core.createChallenge(db, ctx("u3"), { requestId: "dup", modality: "duel", opponentIds: ["u2"], terms: terms() }, envAt(NOW)).catch(e => ({ error: e.message }))));
    assert.equal(new Set(dup.filter(r => r.competitionId).map(r => r.competitionId)).size, 1, "um único desafio");
    assert.equal((await db.collection("competitions").where("createdBy", "==", "u3").get()).size, 1);
    assert.equal((await get("competition_passes/p9")).get("state"), "reserved");
    // disputa pelo mesmo passe entre dois pedidos DIFERENTES
    const race = await Promise.all(["r-a", "r-b"].map((requestId, i) => core.createChallenge(db, ctx("u1"), { requestId, modality: "duel", opponentIds: [i ? "u3" : "u2"], passId: "p2", terms: terms() }, envAt(NOW)).catch(e => ({ error: e.message }))));
    assert.equal(race.filter(r => r.competitionId).length, 1, "só um vence o passe"); assert.equal(race.filter(r => r.error).length, 1);
    assert.equal((await get("competition_passes/p2")).get("state"), "reserved");
  });
  await test("começar duas vezes ao mesmo tempo consome o passe uma vez", async () => {
    const created = await core.createChallenge(db, ctx("u2"), { requestId: "c2", modality: "duel", opponentIds: ["u3"], terms: terms(), passId: "p3" }, envAt(NOW)); const id = created.competitionId;
    await db.doc("competition_passes/pi3").set({ ownerId: "u3", state: "available", competitionId: null, source: "purchase" });
    await core.respondToChallenge(db, ctx("u3"), { competitionId: id, decision: "accept" }, envAt(NOW + 60_000));
    await core.confirmPresence(db, ctx("u2"), { competitionId: id, vehicleId: "vB1" }, envAt(NOW + 70_000)); await core.confirmPresence(db, ctx("u3"), { competitionId: id, vehicleId: "vA1" }, envAt(NOW + 80_000));
    await Promise.all([1, 2, 3].map(() => core.advanceCompetition(db, id, envAt(NOW + 2 * HOUR))));
    const pass = (await get("competition_passes/p3")).data(); assert.equal(pass.state, "used"); assert.equal((await get(`competitions/${id}`)).get("status"), "live");
  });
  await test("evento patrocinado de 5: inscrição simultânea respeita a capacidade; prêmio vai para a carteira e a solicitação semanal é única", async () => {
    await db.doc("users/u4").set({ name: "Davi", status: "active", role: "driver", companyId: "A" }); await db.doc("companyMembers/u4_A").set({ userId: "u4", companyId: "A", roles: ["driver"], role: "driver", status: "active" });
    await db.doc("users/u5").set({ name: "Eva", status: "active", role: "driver", companyId: "B" }); await db.doc("companyMembers/u5_B").set({ userId: "u5", companyId: "B", roles: ["driver"], role: "driver", status: "active" });
    await db.doc("users/u6").set({ name: "Fabio", status: "active", role: "driver", companyId: "B" }); await db.doc("companyMembers/u6_B").set({ userId: "u6", companyId: "B", roles: ["driver"], role: "driver", status: "active" });
    const saved = await events.saveOfficialEvent(db, ctx("org", true), { requestId: "ev", title: "Copa", capacity: 5, mode: "sponsored", simulatorId: "sim1", terms: terms({ startsAtMs: NOW + 3 * HOUR }), prize: { totalCents: 100000, shares: [100], sponsorName: "X", funded: true, fundingRef: "REF" } }, envAt(NOW));
    await events.publishOfficialEvent(db, ctx("org", true), { eventId: saved.eventId }, envAt(NOW));
    const joined = await Promise.all(["u1", "u2", "u3", "u4", "u5", "u6"].map(uid => events.joinEvent(db, ctx(uid), { competitionId: saved.eventId }, envAt(NOW + 60_000)).catch(e => ({ error: e.message }))));
    assert.equal(joined.filter(r => r.success).length, 5, "cinco vagas, uma recusa"); assert.equal(joined.filter(r => r.error).length, 1); assert.equal((await get(`competitions/${saved.eventId}`)).get("participantIds").length, 5);
    await db.doc("competition_wallet_entries/w1").set({ userId: "u4", competitionId: "x", amountCents: 3000, state: "available", payoutId: null }); await db.doc("rewardPayees/u4").set({ userId: "u4", pixType: "email", pixKey: "davi@exemplo.com" });
    const calls = await Promise.all([1, 2, 3].map(() => finance.requestPayout(db, ctx("u4"), {}, envAt(NOW))));
    assert.equal(new Set(calls.map(r => r.payoutId)).size, 1); assert.equal(calls.filter(r => !r.replayed).length, 1, "uma solicitação por semana, mesmo com chamadas simultâneas");
    assert.equal((await get("competition_wallet_entries/w1")).get("state"), "in_payment");
  });
  console.log(`${results.filter(r => r === "PASS").length} passaram, ${results.filter(r => r === "FAIL").length} falharam`);
} catch (error) { results.push("FAIL"); console.error(error); }
process.exit(results.includes("FAIL") || results.length === 0 ? 1 : 0);
