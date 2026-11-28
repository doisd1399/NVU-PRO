// Ranking: agregado calculado antes do ETS2/ATS entrarem no registro de moedas é refeito uma vez, sem custo para quem não tem o problema.
import assert from "node:assert/strict";
import { aggregateNeedsCurrencyRebuild, CURRENCY_REGISTRY_VERSION } from "../functions/src/rankingAggregates";
import { readFileSync } from "node:fs";

const withUnresolved = (extra: Record<string, unknown> = {}) => ({
  companies: { c1: { trips: 4, val: 0, currencyTotals: {}, currencyTripCounts: {}, currencyUnresolvedTrips: 4 } },
  drivers: { d1: { trips: 4, val: 0, currencyUnresolvedTrips: 4 } }, ...extra,
});
let checks = 0;
const test = (name: string, fn: () => void) => { fn(); checks += 1; console.log("PASS", name); };

test("agregado antigo com viagens sem moeda (o do ETS2) precisa ser refeito", () => {
  assert.equal(aggregateNeedsCurrencyRebuild(withUnresolved()), true);
  assert.equal(aggregateNeedsCurrencyRebuild(withUnresolved({ currencyRegistryVersion: 1 })), true);
  assert.equal(aggregateNeedsCurrencyRebuild({ companies: {}, drivers: { d1: { trips: 1, currencyUnresolvedTrips: 1 } } }), true, "basta um participante");
});

test("sem viagens sem moeda, ou já refeito com o registro novo: nada a fazer (sem custo)", () => {
  assert.equal(aggregateNeedsCurrencyRebuild({ companies: { c1: { trips: 3, val: 100, currencyTotals: { BRL: 100 }, currencyUnresolvedTrips: 0 } }, drivers: {} }), false);
  assert.equal(aggregateNeedsCurrencyRebuild(withUnresolved({ currencyRegistryVersion: CURRENCY_REGISTRY_VERSION })), false, "refeito uma vez e carimbado: não repete mesmo que reste moeda realmente desconhecida");
  assert.equal(aggregateNeedsCurrencyRebuild(undefined), false);
  assert.equal(aggregateNeedsCurrencyRebuild({ companies: "x", drivers: [] } as never), false);
});

test("o servidor carimba o agregado refeito e só pula a reconciliação quando o carimbo está em dia", () => {
  const source = readFileSync("functions/src/rankingAggregates.ts", "utf8");
  assert.match(source, /currencyRegistryVersion: CURRENCY_REGISTRY_VERSION,\s*\n\s*sourceTripCount/);
  assert.match(source, /data\.complete === true &&\s*\n\s*!aggregateNeedsCurrencyRebuild\(data\)/);
  assert.equal(CURRENCY_REGISTRY_VERSION, 2);
});

console.log(`RANKING_CURRENCY_REBUILD_PASS ${checks}/${checks}`);
