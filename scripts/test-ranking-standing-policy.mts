import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { aggregateAgeMs, computeStanding, RANKING_STANDING_MAX_AGE_MS } from "../functions/src/rankingStandingPolicy.ts";

const brl = (trips: number, total: number, name = "", extra = {}) => ({ trips, val: total, name, currencyTotals: { BRL: total }, currencyTripCounts: { BRL: trips }, currencyMissingValueTrips: 0, currencyUnresolvedTrips: 0, ...extra });
const doc = (drivers: Record<string, unknown>, companies: Record<string, unknown> = {}) => ({ schemaVersion: 5, complete: true, drivers, companies });
const FRESH = 60_000;

test("posição por valor, depois viagens, nome e id (mesma ordem da tela)", () => {
  const d = doc({ a: brl(5, 100, "Ana"), b: brl(9, 300, "Bia"), c: brl(2, 100, "Caio"), d: brl(5, 100, "Abel"), e: brl(5, 100, "Abel") });
  assert.deepEqual(computeStanding(d, "driver", "b", FRESH), { status: "ready", position: 1, total: 5, ranked: true });
  // a, c, d, e empatam em valor 100: mais viagens primeiro (a, d, e com 5; c com 2); entre iguais, nome (Abel < Ana) e depois id
  assert.equal(computeStanding(d, "driver", "d", FRESH).position, 2);
  assert.equal(computeStanding(d, "driver", "e", FRESH).position, 3);
  assert.equal(computeStanding(d, "driver", "a", FRESH).position, 4);
  assert.equal(computeStanding(d, "driver", "c", FRESH).position, 5);
});
test("empresas usam o mapa de empresas, motoristas o de motoristas", () => {
  const d = doc({ u1: brl(1, 10) }, { k: brl(0, 0, "Zero"), j: brl(3, 50, "Jota") });
  assert.equal(computeStanding(d, "company", "j", FRESH).position, 1);
  assert.equal(computeStanding(d, "company", "k", FRESH).position, 2);
  assert.equal(computeStanding(d, "driver", "j", FRESH).ranked, false);
});
test("participante fora do agregado completo: pronto, sem posição (nunca inventada)", () => {
  const r = computeStanding(doc({ a: brl(1, 10) }), "driver", "ninguem", FRESH);
  assert.deepEqual(r, { status: "ready", position: null, total: 1, ranked: false });
});
test("viagem sem moeda ou sem valor nunca troca a ordem de ganhos por viagens", () => {
  for (const problem of [{ currencyUnresolvedTrips: 1 }, { currencyMissingValueTrips: 1 }]) {
    const d = doc({ a: brl(1, 999, "A"), b: brl(4, 1, "B", problem) });
    assert.equal(computeStanding(d, "driver", "a", FRESH).position, 1);
    assert.equal(computeStanding(d, "driver", "b", FRESH).position, 2);
  }
});
test("moedas diferentes não são somadas: ordena pela moeda principal do período", () => {
  const stat = (name: string, currency: string, trips: number, total: number) => ({ trips, name, currencyTotals: { [currency]: total }, currencyTripCounts: { [currency]: trips } });
  const d = doc({ a: stat("A", "BRL", 2, 500), b: stat("B", "BRL", 9, 100), c: stat("C", "EUR", 4, 9000) });
  assert.deepEqual(["a", "b", "c"].map(id => computeStanding(d, "driver", id, FRESH).position), [1, 2, 3]);
});
test("agregado velho, sem carimbo, de outra versão, incompleto ou ausente nunca vira posição", () => {
  const d = doc({ a: brl(1, 10) });
  assert.equal(computeStanding(d, "driver", "a", RANKING_STANDING_MAX_AGE_MS + 1).status, "stale");
  assert.equal(computeStanding(d, "driver", "a", null).status, "stale");
  assert.equal(computeStanding(d, "driver", "a", RANKING_STANDING_MAX_AGE_MS).status, "ready");
  assert.equal(computeStanding({ ...d, schemaVersion: 4 }, "driver", "a", FRESH).status, "unsupported");
  assert.equal(computeStanding({ ...d, complete: false }, "driver", "a", FRESH).status, "unsupported");
  assert.equal(computeStanding(null, "driver", "a", FRESH).status, "missing");
  assert.equal(computeStanding(doc({}), "driver", "a", FRESH).status, "missing");
  for (const status of ["stale", "unsupported", "missing"]) assert.equal(computeStanding(null, "driver", "a", 0).position, null, status);
});
test("idade vem do carimbo mais novo; sem carimbo é desconhecida", () => {
  assert.equal(aggregateAgeMs(1_000, 0, 400, 100), 600);
  assert.equal(aggregateAgeMs(1_000, 0, NaN), null);
  assert.equal(aggregateAgeMs(1_000, 5_000), 0);
});
test("contrato do callable: só leitura, só a própria posição, gestor para empresa, nas duas regiões", () => {
  const src = readFileSync("functions/src/rankingStanding.ts", "utf8");
  assert.doesNotMatch(src, /\.(set|update|delete|create)\(|runTransaction\([^)]*tx\.(set|update)/);
  assert.match(src, /requireCompanyManager/);
  assert.match(src, /kind === "company" \? companyId : uid/);
  assert.match(src, /functions\.region\(\.\.\.CALLABLE_REGIONS\)/);
  assert.match(readFileSync("functions/src/index.ts", "utf8"), /getRankingStanding[^;]*rankingStanding/);
  assert.match(readFileSync("src/lib/callableRegions.ts", "utf8"), /"getRankingStanding"/);
  const agg = readFileSync("functions/src/rankingAggregates.ts", "utf8");
  const reader = agg.slice(agg.indexOf("export async function readCurrentRankingAggregate"));
  assert.doesNotMatch(reader, /\.set\(|\.update\(|\.delete\(|batch|runTransaction/);
});
