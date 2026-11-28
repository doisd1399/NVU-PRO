import assert from "node:assert/strict";
import { createRequire } from "node:module";

// getRankingStanding de ponta a ponta no emulador: só lê, só a própria posição, gestor para empresa, agregado velho não vira posição.
const projectId = "demo-nvu-v36-4-staging";
assert.equal(process.env.GCLOUD_PROJECT, projectId);
assert.match(process.env.FIRESTORE_EMULATOR_HOST || "", /^127\.0\.0\.1:\d+$/);
const require = createRequire(new URL("../functions/package.json", import.meta.url));
const admin = require(process.cwd() + "/functions/lib/firebaseAdmin.js");
if (!admin.apps.length) admin.initializeApp({ projectId });
const { getRankingStanding } = require("./lib/rankingStanding.js");
const { refreshCompanyAccess } = require("./lib/companyAccess.js");
const { periodsForDate } = require("./lib/rankingCalendar.js");
const db = admin.firestore();
const call = (data, uid) => getRankingStanding.run(data, { auth: uid ? { uid, token: {} } : undefined });
const failsWith = (promise, code) => assert.rejects(promise, error => { assert.ok(String(error.code).includes(code), `esperado ${code}, veio ${error.code}: ${error.message}`); return true; });
const results = [];
async function test(name, fn) { try { await fn(); results.push("PASS"); console.log(`PASS ${name}`); } catch (error) { results.push("FAIL"); console.error(`FAIL ${name}`, error); } }

const period = periodsForDate(new Date()).find(p => p.type === "semana");
const stat = (trips, total, name) => ({ trips, val: total, name, currencyTotals: { BRL: total }, currencyTripCounts: { BRL: trips }, currencySourceCounts: {}, currencyMissingValueTrips: 0, currencyUnresolvedTrips: 0 });
const aggregate = (extra = {}) => ({
  schemaVersion: 5, simulatorId: "gto", periodType: "semana", periodKey: period.key, periodTimeZone: "America/Sao_Paulo", periodPolicy: "SAO_PAULO_CALENDAR",
  complete: true, sourceTripCount: 6, companies: { a: stat(5, 500, "DC"), b: stat(0, 0, "CTS") },
  drivers: { d1: stat(3, 300, "Ana"), d2: stat(2, 200, "Bia"), d3: stat(1, 100, "Caio") },
  lastReconciledAt: admin.firestore.Timestamp.now(), updatedAt: admin.firestore.Timestamp.now(), generatedAt: admin.firestore.Timestamp.now(), ...extra,
});
const docRef = () => db.collection("ranking_aggregates").doc(`v5__gto__${period.key}`);
try {
  await db.doc("simulators/gto").set({ id: "gto", name: "GTO", active: true });
  await db.doc("simulators/ets2").set({ id: "ets2", name: "ETS2", active: true }); // antes da 1ª leitura: o catálogo fica em cache no servidor
  await db.doc("frotas/a").set({ ownerId: "owner-a", userId: "owner-a", companyName: "DC", simulatorId: "gto", status: "active" });
  await db.doc("users/owner-a").set({ name: "Dono A", companyId: "a", role: "admin", status: "active" });
  await db.doc("users/d2").set({ name: "Bia", role: "driver", status: "active" });
  await refreshCompanyAccess(db, "owner-a", "a");
  await docRef().set(aggregate());
  const before = (await docRef().get()).data();

  await test("motorista recebe a própria posição, sem nomes nem lista", async () => {
    const r = await call({ simulatorId: "gto", subject: "driver" }, "d2");
    assert.deepEqual({ s: r.status, p: r.position, t: r.total, k: r.ranked, kind: r.subject, per: r.periodKey }, { s: "ready", p: 2, t: 3, k: true, kind: "driver", per: period.key });
    assert.deepEqual(Object.keys(r).sort(), ["ageMs", "periodKey", "periodType", "position", "ranked", "simulatorId", "status", "subject", "success", "total"]);
  });
  await test("motorista sem viagens no período: pronto, sem posição", async () => {
    const r = await call({ simulatorId: "gto", subject: "driver" }, "novato");
    assert.equal(r.status, "ready"); assert.equal(r.position, null); assert.equal(r.ranked, false); assert.equal(r.total, 3);
  });
  await test("empresa: gestor recebe; estranho e motorista são recusados", async () => {
    const r = await call({ simulatorId: "gto", subject: "company", companyId: "a" }, "owner-a");
    assert.deepEqual({ s: r.status, p: r.position, t: r.total }, { s: "ready", p: 1, t: 2 });
    await failsWith(call({ simulatorId: "gto", subject: "company", companyId: "a" }, "d2"), "permission-denied");
    await failsWith(call({ simulatorId: "gto", subject: "company", companyId: "a" }, "estranho"), "permission-denied");
  });
  await test("sem login e entradas inválidas são recusados", async () => {
    await failsWith(call({ simulatorId: "gto", subject: "driver" }, null), "unauthenticated");
    await failsWith(call({ subject: "driver" }, "d2"), "invalid-argument");
    await failsWith(call({ simulatorId: "gto", subject: "outro" }, "d2"), "invalid-argument");
    await failsWith(call({ simulatorId: "gto", subject: "driver", periodType: "ano" }, "d2"), "invalid-argument");
    await failsWith(call({ simulatorId: "gto", subject: "company" }, "owner-a"), "invalid-argument");
  });
  await test("simulador desconhecido: sem suporte; sem agregado: ausente (e nada é criado)", async () => {
    assert.equal((await call({ simulatorId: "inexistente", subject: "driver" }, "d2")).status, "unsupported");
    assert.equal((await call({ simulatorId: "ets2", subject: "driver" }, "d2")).status, "missing");
    assert.equal((await db.collection("ranking_aggregates").get()).size, 1, "nenhum agregado é criado pela leitura");
  });
  await test("agregado velho (7 h) ou sem carimbo vira stale, sem posição", async () => {
    const old = admin.firestore.Timestamp.fromMillis(Date.now() - 7 * 3_600_000);
    await docRef().set(aggregate({ lastReconciledAt: old, updatedAt: old, generatedAt: old }));
    let r = await call({ simulatorId: "gto", subject: "driver" }, "d2");
    assert.equal(r.status, "stale"); assert.equal(r.position, null);
    { const bare = aggregate(); delete bare.lastReconciledAt; delete bare.updatedAt; delete bare.generatedAt; await docRef().set(bare); }
    r = await call({ simulatorId: "gto", subject: "driver" }, "d2");
    assert.equal(r.status, "stale");
  });
  await test("agregado de outro período, de schema antigo ou incompleto não é usado", async () => {
    await docRef().set(aggregate({ periodKey: "semana_2000-01-02" }));
    assert.equal((await call({ simulatorId: "gto", subject: "driver" }, "d2")).status, "missing");
    await docRef().set(aggregate({ schemaVersion: 4 }));
    assert.equal((await call({ simulatorId: "gto", subject: "driver" }, "d2")).status, "unsupported");
    await docRef().set(aggregate({ complete: false }));
    assert.equal((await call({ simulatorId: "gto", subject: "driver" }, "d2")).status, "unsupported");
  });
  await test("ping de aquecimento responde antes de qualquer leitura", async () => {
    assert.deepEqual(await call({ __warm: true }, null), { success: true, warm: true });
  });
  await docRef().set(aggregate()); const after = (await docRef().get()).data();
  assert.deepEqual(Object.keys(after).sort(), Object.keys(before).sort());
} catch (error) { results.push("FAIL"); console.error(error); }
console.log(`${results.filter(r => r === "PASS").length} passaram, ${results.filter(r => r === "FAIL").length} falharam`);
process.exit(results.includes("FAIL") || results.length === 0 ? 1 : 0);
