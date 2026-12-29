import assert from "node:assert/strict";
import {
  buildCompanyRankingFromAggregate,
  buildDriverRankingFromAggregate,
  buildInternalDriverRankingFromAggregate,
  type RankingAggregateDocument,
} from "../src/lib/rankingAggregates.ts";
import { buildDriverRankingContext } from "../src/lib/performanceEngine.ts";
import { groupMetricsByCompany, normalizeTrip } from "../src/lib/metricsEngine.ts";
import { rankingProjectionService } from "../src/application/ranking/RankingProjectionService.ts";

// Ranking interno = ranking global filtrado pela empresa. Cobre o relato "Não foi possível carregar o ranking"
// no Interno (leitura direta das viagens da empresa) com a mesma fonte do Global (agregado do servidor).
const stat = (companyId: string, trips: number, brl: number, name: string) => ({
  trips, val: brl, companyId, name,
  currencyTotals: { BRL: brl }, currencyTripCounts: { BRL: trips }, currencyMissingValueTrips: 0, currencyUnresolvedTrips: 0,
});
const aggregate = {
  schemaVersion: 3, simulatorId: "gto", periodType: "monthly", periodKey: "2026-11", periodTimeZone: "UTC", periodPolicy: "utc",
  complete: true, sourceTripCount: 9, companies: {},
  drivers: {
    d1: stat("matecom", 4, 4000, "Ana Souza"), d2: stat("matecom", 3, 9000, "Bruno Lima"),
    d3: stat("outra", 2, 99000, "Carla Dias"), d4: stat("matecom", 1, 500, "Davi Rocha"),
  },
} as unknown as RankingAggregateDocument;
const companies = [
  { id: "matecom", companyName: "Matecom", simulatorId: "gto", status: "active" },
  { id: "outra", companyName: "Outra", simulatorId: "gto", status: "active" },
];
const simulators = [{ id: "gto", name: "GTO", currency: "BRL" }];
const noMembers: Record<string, unknown>[] = [];

const global = buildDriverRankingFromAggregate(aggregate, [], companies, simulators, noMembers);
assert.deepEqual(global.map((row) => row.id), ["d3", "d2", "d1", "d4"], "global ordena todos pela receita");

const internal = buildInternalDriverRankingFromAggregate(aggregate, [], companies, simulators, noMembers, "matecom");
assert.deepEqual(internal.map((row) => row.id), ["d2", "d1", "d4"], "interno só tem motoristas da empresa, na ordem do global");
assert.deepEqual(internal.map((row) => row.val), [9000, 4000, 500]);
assert.ok(internal.every((row) => row.companyId === "matecom" && row.companyName === "Matecom"));
// consistência com o Global: mesmos valores para o mesmo motorista
for (const row of internal) assert.equal(row.val, global.find((g) => g.id === row.id)?.val);

// empresa sem motoristas no período, empresa não informada e empresa desconhecida: lista vazia (nunca erro, nunca outra empresa)
assert.deepEqual(buildInternalDriverRankingFromAggregate(aggregate, [], companies, simulators, noMembers, "inexistente"), []);
assert.deepEqual(buildInternalDriverRankingFromAggregate(aggregate, [], companies, simulators, noMembers, ""), []);
// empresa inativa não aparece
const inactive = [{ ...companies[0], status: "inactive" }, companies[1]];
assert.deepEqual(buildInternalDriverRankingFromAggregate(aggregate, [], inactive, simulators, noMembers, "matecom"), []);

// Relato de 29/12: a lista passou a sair por número de viagens. Uma única viagem sem moeda (ou sem valor) no período bastava.
const december: [string, number, number][] = [
  ["roadcrew", 387, 12094608], ["guara", 309, 3589118], ["lernage", 252, 7218304], ["matecom", 211, 6291094],
  ["tc", 165, 3364983], ["dc", 86, 1793903], ["tijoleira", 64, 2384334], ["rodomacro", 20, 267133], ["cooper", 0, 0],
];
const byEarnings = ["roadcrew", "lernage", "matecom", "guara", "tc", "tijoleira", "dc", "rodomacro", "cooper"];
const fleet = december.map(([id]) => ({ id, companyName: id, simulatorId: "gto", status: "active" }));
for (const problem of ["currencyUnresolvedTrips", "currencyMissingValueTrips"]) {
  const rows = Object.fromEntries(december.map(([id, trips, brl]) => [id, { ...stat(id, trips, brl, id), ...(id === "guara" ? { [problem]: 1 } : {}) }]));
  const doc = { ...aggregate, companies: rows, drivers: rows } as unknown as RankingAggregateDocument;
  const ranked = buildCompanyRankingFromAggregate(doc, fleet, simulators);
  assert.deepEqual(ranked.map((row) => row.id), byEarnings, `empresas por ganhos com ${problem}`);
  assert.ok(ranked.every((row) => row.currency === "BRL"), "todos com a moeda do período, inclusive quem não viajou");
  assert.deepEqual(buildDriverRankingFromAggregate(doc, [], fleet, simulators, noMembers).filter((row) => row.trips).map((row) => row.id), byEarnings.slice(0, -1), `motoristas por ganhos com ${problem}`);
}

// Mesma regra quando o cálculo sai direto das viagens (sem o agregado): 1 viagem cara vence 3 baratas, uma delas sem moeda.
const at = new Date("2026-12-10T15:00:00.000Z");
const trip = (id: string, who: string, cents: number, extra = {}) => ({
  id, tripId: id, canonicalTripId: id, driverId: who, driverName: who, companyId: `co-${who}`, companyName: `co-${who}`, simulatorId: "gto", simulatorCode: "GTO",
  jobId: `job-${who}`, contractId: "c1", status: "concluida", recordStatus: "concluida", valorCents: cents, valor: cents / 100, currency: "BRL", serverValidatedAt: at.toISOString(), syncStatus: "synced", completedAt: at.toISOString(), createdAt: at.toISOString(), ...extra,
});
const trips = [trip("t1", "caro", 900000), trip("t2", "barato", 1000), trip("t3", "barato", 1000), trip("t4", "barato", 1000, { currency: "EUR" })];
const start = new Date("2026-12-01T03:00:00.000Z"), end = new Date("2027-01-01T02:59:59.999Z");
const context = buildDriverRankingContext(trips as never, { scope: "global", driverId: "caro", startDate: start, endDate: end } as never);
assert.deepEqual(context.ranking.map((row) => [row.id, row.trips]), [["caro", 1], ["barato", 3]], "motoristas direto das viagens");
const pair = ["co-caro", "co-barato"].map((id) => ({ id, companyName: id, simulatorId: "gto", status: "active" }));
assert.deepEqual((groupMetricsByCompany as (...args: unknown[]) => { id: string }[])(trips.map((item) => normalizeTrip(item)), start, end, "gto", pair, simulators).map((row) => row.id), ["co-caro", "co-barato"], "empresas direto das viagens");
const projection = rankingProjectionService.project(trips as never, { scope: "company", simulatorId: "gto", periodStart: start.getTime(), periodEnd: end.getTime() });
assert.deepEqual(projection.rows.map((row) => row.id), ["caro", "barato"], "projeção local por ganhos");
console.log("ranking por ganhos (agregado, motoristas e empresas): ok");
