import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";

// Conquistas no servidor, fluxo real no emulador: gatilho de viagem (idempotente, com correção), parceria, trabalhos concluídos,
// carga do histórico desde o início (com datas antigas, sem anúncio) e prêmios de ranking de períodos fechados. E as regras: perfil público, só o servidor grava.
const projectId = "demo-nvu-v36-4-staging";
assert.equal(process.env.GCLOUD_PROJECT, projectId, "Only the disposable demo project is allowed");
assert.match(process.env.FIRESTORE_EMULATOR_HOST || "", /^127\.0\.0\.1:\d+$/);
const require = createRequire(new URL("../functions/package.json", import.meta.url));
const admin = require(process.cwd() + "/functions/lib/firebaseAdmin.js");
if (!admin.apps.length) admin.initializeApp({ projectId });
const A = require(process.cwd() + "/functions/lib/achievements.js");
const { aggregateDocumentId } = require(process.cwd() + "/functions/lib/rankingAggregates.js");
const environment = await initializeTestEnvironment({ projectId, firestore: { rules: fs.readFileSync("firestore.rules", "utf8") } });
const db = admin.firestore();
const get = async path => await db.doc(path).get();
const snap = data => ({ exists: data !== undefined, data: () => data });
const fireTrip = (tripId, before, after) => A.updateAchievementsOnTripWrite.run({ before: snap(before), after: snap(after) }, { params: { tripId } });
const fireJob = (jobId, before, after) => A.updateAchievementsOnJobWrite.run({ before: snap(before), after: snap(after) }, { params: { jobId } });
const DAY = 86_400_000;
const base = Date.parse("2026-03-02T15:00:00Z"); // segunda-feira
const trip = (driverId, companyId, dayOffset, extra = {}, from = base) => ({
  driverId, companyId, status: "completed", recordStatus: "completed", serverValidatedAt: new Date(from), completedAt: new Date(from + dayOffset * DAY).toISOString(), valor: 100, ...extra,
});
// Cenários "ao vivo" usam datas de agora (o desbloqueio de um fato com mais de 3 dias é marcado como retroativo).
const liveBase = Date.now() - 9 * DAY;
const live = (driverId, companyId, dayOffset, extra = {}) => trip(driverId, companyId, dayOffset, extra, liveBase);
const dayKeyOf = ms => new Date(ms - 3 * 3_600_000).toISOString().slice(0, 10);
const unlockIds = async pid => (await db.collection(`achievement_profiles/${pid}/unlocks`).get()).docs.map(d => d.id).sort();
const reset = async () => environment.clearFirestore();

// ── 1. Viagens ao vivo: 10 viagens em 10 dias ──
await reset();
for (let i = 0; i < 10; i++) await fireTrip(`t${i}`, undefined, live("drv-a", "co-a", i));
let driver = (await get("achievement_profiles/driver_drv-a")).data(), company = (await get("achievement_profiles/company_co-a")).data();
assert.equal(driver.m.trips, 10);
assert.equal(company.m.trips, 10);
assert.equal(driver.unlocked.d_trips.tier, 2, "1ª viagem e 10 viagens");
assert.equal(driver.m.dayStreakBest, 10, "10 dias seguidos");
assert.deepEqual((await unlockIds("driver_drv-a")).filter(id => id.startsWith("d_trips")), ["d_trips_1", "d_trips_2"]);
assert.equal((await get("achievement_trip_ledger/t3")).exists, true, "livro da viagem");
const firstUnlock = (await get("achievement_profiles/driver_drv-a/unlocks/d_trips_1")).data();
assert.equal(firstUnlock.unlockedAtMs, liveBase, "na data da viagem");
assert.equal(firstUnlock.retroactive, true, "fato de 9 dias atrás não é anunciado");
const tenthUnlock = (await get("achievement_profiles/driver_drv-a/unlocks/d_trips_2")).data();
assert.equal(tenthUnlock.retroactive, false, "a 10ª viagem é de agora: pode ser anunciada");
assert.ok(company.m.distinctDrivers === 1 && company.unlocked.c_trips === undefined, "empresa ainda sem conquista de volume");

// ── 2. A plataforma entrega o mesmo evento de novo: nada muda ──
const revision = driver.revision;
await fireTrip("t3", undefined, live("drv-a", "co-a", 3));
await fireTrip("t3", live("drv-a", "co-a", 3), live("drv-a", "co-a", 3));
driver = (await get("achievement_profiles/driver_drv-a")).data();
assert.equal(driver.m.trips, 10, "repetir o evento não soma");
assert.equal(driver.revision, revision, "e nem reescreve o perfil");

// ── 3. Viagem não confirmada pelo servidor não conta ──
await fireTrip("pend", undefined, live("drv-a", "co-a", 20, { serverValidatedAt: undefined, status: "pending_sync", recordStatus: "pending" }));
assert.equal((await get("achievement_profiles/driver_drv-a")).data().m.trips, 10);
assert.equal((await get("achievement_trip_ledger/pend")).exists, false);

// ── 4. Correção: mudar o dia move a contagem; excluir recua o total mas não retira a conquista ──
await fireTrip("t9", live("drv-a", "co-a", 9), live("drv-a", "co-a", 15));
driver = (await get("achievement_profiles/driver_drv-a")).data();
assert.equal(driver.m.trips, 10, "mesmo total");
assert.ok(driver.days[dayKeyOf(liveBase + 15 * DAY)] === 1 && driver.days[dayKeyOf(liveBase + 9 * DAY)] === undefined, "o dia foi corrigido");
await fireTrip("t9", live("drv-a", "co-a", 15), undefined);
driver = (await get("achievement_profiles/driver_drv-a")).data();
assert.equal(driver.m.trips, 9, "o total recuou");
assert.equal(driver.unlocked.d_trips.tier, 2, "a conquista já obtida continua");
assert.equal((await get("achievement_trip_ledger/t9")).exists, false);

// ── 5. Parceria: motorista conta; o crédito da empresa vai para a contratante ──
await reset();
await fireTrip("p1", undefined, trip("drv-b", "co-exec", 0, { partnershipId: "pp1", scoreCompanyId: "co-contract" }));
const partnerDriver = (await get("achievement_profiles/driver_drv-b")).data();
assert.equal(partnerDriver.m.partnerTrips, 1);
assert.equal(partnerDriver.unlocked.d_partner.tier, 1, "primeira viagem de parceria");
assert.equal((await get("achievement_profiles/company_co-contract")).data().m.partnerTrips, 1, "a contratante recebe o crédito");
assert.equal((await get("achievement_profiles/company_co-exec")).exists, false, "a executora não pontua");

// ── 6. Trabalhos concluídos: uma vez, com o prazo ──
await reset();
const job = (status, completedAt, dueAt) => ({ status, driverId: "drv-c", companyId: "co-c", completedAt, dueAt });
await fireJob("j1", undefined, job("active", undefined, new Date(base + DAY).toISOString()));
assert.equal((await get("achievement_profiles/driver_drv-c")).exists, false, "em andamento não conta");
await fireJob("j1", undefined, job("completed", new Date(base).toISOString(), new Date(base + DAY).toISOString()));
await fireJob("j1", undefined, job("completed", new Date(base).toISOString(), new Date(base + DAY).toISOString()));
let jobDriver = (await get("achievement_profiles/driver_drv-c")).data();
assert.equal(jobDriver.m.jobs, 1, "entregue duas vezes, contado uma");
assert.equal(jobDriver.m.onTimeJobs, 1, "no prazo");
assert.equal(jobDriver.unlocked.d_jobs.tier, 1);
assert.equal(jobDriver.unlocked.d_ontime.tier, 1);
await fireJob("j2", undefined, job("completed", new Date(base + 5 * DAY).toISOString(), new Date(base + DAY).toISOString()));
jobDriver = (await get("achievement_profiles/driver_drv-c")).data();
assert.equal(jobDriver.m.jobs, 2);
assert.equal(jobDriver.m.onTimeJobs, 1, "atrasado não conta no prazo");
assert.equal(jobDriver.m.onTimeStreak, 0);

// ── 7. Histórico desde o início ──
await reset();
const history = [];
for (let i = 0; i < 30; i++) history.push([`h${i}`, trip("drv-h", "co-h", i - 400)]); // há mais de um ano
history.push(["h-pending", trip("drv-h", "co-h", -399, { serverValidatedAt: null, status: "pending_sync", recordStatus: "pending" })]);
for (const [id, data] of history) await db.doc(`historico_viagens/${id}`).set(data);
await db.doc("trabalhos/hj1").set({ status: "completed", driverId: "drv-h", companyId: "co-h", completedAt: new Date(base - 300 * DAY).toISOString(), dueAt: new Date(base - 299 * DAY).toISOString() });
const dry = await A.rebuildAchievements({ dryRun: true });
assert.equal(dry.dryRun, true);
assert.equal(dry.counted, 30, "só as confirmadas");
assert.equal((await get("achievement_profiles/driver_drv-h")).exists, false, "a simulação não grava");
const real = await A.rebuildAchievements({});
assert.equal(real.counted, 30);
assert.equal(real.jobs, 1);
let hist = (await get("achievement_profiles/driver_drv-h")).data();
assert.equal(hist.m.trips, 30);
assert.equal(hist.m.jobs, 1);
assert.ok(hist.unlocked.d_trips.tier >= 2);
assert.ok(hist.unlocked.d_trips.at[0] < base - 300 * DAY, "o 1º nível tem a data de um ano atrás, não a de hoje");
const oldUnlock = (await get("achievement_profiles/driver_drv-h/unlocks/d_trips_1")).data();
assert.equal(oldUnlock.retroactive, true, "carga histórica não é anunciada");
assert.equal(hist.m.dayStreakBest, 30, "30 dias seguidos no passado");
assert.equal((await get("achievement_trip_ledger/h5")).exists, true, "livro criado para cada viagem contada");
assert.equal((await get("achievement_trip_ledger/h-pending")).exists, false);
// O tempo real reescrevendo uma viagem antiga NÃO conta de novo (o livro já a conhece).
await fireTrip("h5", undefined, history[5][1]);
assert.equal((await get("achievement_profiles/driver_drv-h")).data().m.trips, 30);
// Repetir a carga dá o mesmo resultado.
const strip = d => { const { updatedAt, revision, ...rest } = d; return rest; };
const before = strip((await get("achievement_profiles/driver_drv-h")).data());
await A.rebuildAchievements({});
assert.deepEqual(strip((await get("achievement_profiles/driver_drv-h")).data()), before, "carga repetida = mesmo resultado");
// Linha de livro de uma viagem que o tempo real contou durante a carga e que sumiu: é refeita sem quebrar.
await db.doc("achievement_trip_ledger/ghost").set({ sig: "x", c: { driverId: "drv-h", creditCompanyId: "co-h", dayKey: "2026-01-01", atMs: 1, driverPartner: false, companyPartner: false }, countedAtMs: Date.now() + 60_000 });
const settled = await A.rebuildAchievements({});
assert.equal(settled.settled, 1, "a linha tardia foi reconciliada");
assert.equal((await get("achievement_trip_ledger/ghost")).exists, false);

// ── 8. Ranking: só períodos FECHADOS e agregado completo; cada perfil premiado uma vez ──
await reset();
const drivers = {};
for (let i = 1; i <= 12; i++) drivers[`rk${String(i).padStart(2, "0")}`] = { trips: 40 - i, val: (40 - i) * 100, name: `Motorista ${i}`, companyId: "co-r", currencyTotals: { BRL: (40 - i) * 100 }, currencyTripCounts: { BRL: 40 - i }, currencyMissingValueTrips: 0, currencyUnresolvedTrips: 0 };
const companies = { "co-r": { trips: 400, val: 40000, name: "Empresa R", currencyTotals: { BRL: 40000 }, currencyTripCounts: { BRL: 400 }, currencyMissingValueTrips: 0, currencyUnresolvedTrips: 0 } };
const periodKey = "semana_2026-02-22";
await db.doc("simulators/sim1").set({ name: "Sim 1", active: true }); await db.doc("simulators/sim2").set({ name: "Sim 2", active: true }); // o catálogo de simuladores fica em cache no processo
await db.doc(`ranking_aggregates/${aggregateDocumentId("sim1", periodKey)}`).set({ schemaVersion: 5, complete: true, periodTimeZone: "America/Sao_Paulo", periodPolicy: "SAO_PAULO_CALENDAR", drivers, companies });
const first = await A.awardPeriod("sim1", periodKey, base);
assert.equal(first.status, "awarded");
const leader = (await get("achievement_profiles/driver_rk01")).data();
assert.equal(leader.m.rankLeader, 1);
assert.equal(leader.unlocked.d_rank_leader.tier, 1);
assert.equal((await get("achievement_profiles/driver_rk03")).data().m.rankTop3, 1);
const tenth = (await get("achievement_profiles/driver_rk10")).data();
assert.equal(tenth.m.rankTop10, 1);
assert.equal(tenth.m.rankTop3, 0, "10º não é top 3");
assert.equal((await get("achievement_profiles/driver_rk11")).exists, false, "11º não recebe nada");
assert.equal((await get("achievement_profiles/company_co-r")).exists, false, "uma única empresa não forma disputa");
const again = await A.awardPeriod("sim1", periodKey, base + 1000);
assert.equal(again.awarded, 0, "premiar de novo é inofensivo");
assert.equal((await get("achievement_profiles/driver_rk01")).data().m.rankLeader, 1);
assert.equal((await A.awardPeriod("sim1", "semana_2026-03-01", base)).status, "missing", "sem agregado, sem prêmio");
// Pelo calendário: só períodos já encerrados entram.
const closed = await A.awardClosedPeriods(Date.parse("2026-02-15T00:00:00Z"), Date.parse("2026-03-10T12:00:00Z"));
assert.ok(closed.periods >= 3, "semanas e mês encerrados na janela");
assert.equal((await get("achievement_profiles/driver_rk01")).data().m.rankLeader, 1, "continua uma vez");

// ── 8b. Datas dos prêmios: o desbloqueio leva a data do FIM do período; período antigo é retroativo (sem aviso), recém-fechado não ──
{
  const renamed = prefix => Object.fromEntries(Object.entries(drivers).map(([k, v]) => [k.replace("rk", prefix), v]));
  const nowFix = Date.parse("2026-03-16T12:00:00Z");
  const oldEnd = Date.parse("2026-03-08T03:00:00Z"), freshEnd = Date.parse("2026-03-15T03:00:00Z");
  const aggregate = (periodKeyOf, drv) => db.doc(`ranking_aggregates/${aggregateDocumentId("sim1", periodKeyOf)}`).set({ schemaVersion: 5, complete: true, periodTimeZone: "America/Sao_Paulo", periodPolicy: "SAO_PAULO_CALENDAR", drivers: drv, companies });
  await aggregate("semana_2026-03-01", renamed("ol")); await aggregate("semana_2026-03-08", renamed("nw"));
  await A.awardPeriod("sim1", "semana_2026-03-01", nowFix, oldEnd); await A.awardPeriod("sim1", "semana_2026-03-08", nowFix, freshEnd);
  const old = (await get("achievement_profiles/driver_ol01/unlocks/d_rank_leader_1")).data();
  assert.equal(old.unlockedAtMs, oldEnd, "data = fim do período, não o dia do processamento"); assert.equal(old.retroactive, true, "período fechado há 8 dias: sem aviso");
  assert.equal((await get("achievement_profiles/driver_ol01")).data().unlocked.d_rank_leader.at[0], oldEnd, "o perfil mostra a data do período");
  const fresh = (await get("achievement_profiles/driver_nw01/unlocks/d_rank_leader_1")).data();
  assert.equal(fresh.unlockedAtMs, freshEnd); assert.equal(fresh.retroactive, false, "período fechado há 33 h: conta como novo (o assistente avisa)");
  assert.equal((await get(`achievement_awards/${`sim1__semana_2026-03-01__driver_ol01`}`)).data().periodEndMs, oldEnd, "o livro guarda o fim do período");
  // Pelo calendário (outro simulador): a data do prêmio é o fim da semana, não "agora".
  await db.doc(`ranking_aggregates/${aggregateDocumentId("sim2", "semana_2026-03-01")}`).set({ schemaVersion: 5, complete: true, periodTimeZone: "America/Sao_Paulo", periodPolicy: "SAO_PAULO_CALENDAR", drivers: renamed("cl"), companies });
  const calendarNow = Date.parse("2026-03-20T12:00:00Z");
  await A.awardClosedPeriods(Date.parse("2026-02-25T00:00:00Z"), calendarNow);
  const viaCalendar = (await get("achievement_profiles/driver_cl01/unlocks/d_rank_leader_1")).data();
  const weekEnd = (await get("achievement_awards/sim2__semana_2026-03-01__driver_cl01")).data().periodEndMs;
  assert.equal(viaCalendar.unlockedAtMs, weekEnd); assert.ok(weekEnd > Date.parse("2026-03-07T00:00:00Z") && weekEnd <= Date.parse("2026-03-08T04:00:00Z"), "fim da semana de 1 a 7/03");
  assert.equal(viaCalendar.retroactive, true);
}

// ── 9. Regras: perfil público para quem está logado; só o servidor grava ──
await db.doc("achievement_profiles/driver_x").set({ m: { trips: 1 } });
await db.doc("achievement_profiles/driver_x/unlocks/d_trips_1").set({ tier: 1 });
await db.doc("achievement_trip_ledger/secret").set({ sig: "x" });
const asUser = environment.authenticatedContext("someone-else").firestore();
const anonymous = environment.unauthenticatedContext().firestore();
await assertSucceeds(asUser.doc("achievement_profiles/driver_x").get());
await assertSucceeds(asUser.doc("achievement_profiles/driver_x/unlocks/d_trips_1").get());
await assertSucceeds(asUser.collection("achievement_profiles/driver_x/unlocks").get());
await assertFails(anonymous.doc("achievement_profiles/driver_x").get());
await assertFails(asUser.doc("achievement_profiles/driver_x").set({ m: { trips: 99999 } }));
await assertFails(asUser.doc("achievement_profiles/driver_someone-else").set({ m: { trips: 99999 } }));
await assertFails(asUser.doc("achievement_profiles/driver_x/unlocks/d_trips_8").set({ tier: 8 }));
await assertFails(asUser.doc("achievement_trip_ledger/secret").get());
await assertFails(asUser.doc("achievement_awards/any").get());
await assertFails(asUser.doc("achievement_job_ledger/any").set({ a: 1 }));

await environment.cleanup();
console.log("PASS conquistas no servidor: viagens ao vivo (repetir não soma, correção recua sem retirar), parceria, trabalhos no prazo, histórico desde o início (datas antigas, sem anúncio, repetível), ranking de períodos fechados e regras públicas só-leitura.");
