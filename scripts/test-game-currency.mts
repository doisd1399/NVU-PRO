// Moeda do jogo: ETS2 em euro (€), ATS em dólar (US$), TOE3 em euro e GTO/WTDS/WBDS em real; Pix e acordos sempre em R$.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveSimulatorCurrency } from "../src/lib/simulatorCurrencyRegistry";
import { resolveTripCurrency } from "../src/lib/tripNormalizer";
import { summarizeTripMoney } from "../src/lib/tripMoneySummary";
import { formatHistoryMoney, formatTripHistoryMoney } from "../src/lib/tripMoneyPresentation";
import { formatGameAmount, formatGameCents, gameCurrencyOf, gameCurrencySymbol, PIX_CURRENCY } from "../src/lib/gameCurrency";
import { nativeGoalCurrency, resolveGoalCurrency } from "../src/lib/goalCurrency";
import { formatGameMoney, formatMoney, formatPixMoney, gameCurrencyOfPartnership } from "../src/lib/partnerships";

let checks = 0;
const test = (name: string, fn: () => void) => { fn(); checks += 1; console.log("PASS", name); };
const nbsp = (text: string) => text.replace(/ /g, " ");

test("registro: ETS2 = euro e ATS = dólar, em todos os apelidos; os demais seguem como estavam", () => {
  for (const alias of ["ets2", "ETS2", "ETS 2", "ets-2", "Euro Truck Simulator 2", "euro-truck-simulator-2", "EUROTRUCKSIMULATOR2"]) {
    const result = resolveSimulatorCurrency({ simulatorId: alias });
    assert.deepEqual([result.status, result.currency, result.simulator], ["known", "EUR", "ETS2"], alias);
  }
  for (const alias of ["ats", "ATS", "American Truck Simulator", "american-truck-simulator"]) {
    const result = resolveSimulatorCurrency({ simulatorName: alias });
    assert.deepEqual([result.status, result.currency, result.simulator], ["known", "USD", "ATS"], alias);
  }
  assert.equal(resolveSimulatorCurrency({ simulatorId: "toe3" }).currency, "EUR");
  for (const alias of ["gto", "wtds", "wbds"]) assert.equal(resolveSimulatorCurrency({ simulatorId: alias }).currency, "BRL", alias);
  assert.equal(resolveSimulatorCurrency({ simulatorId: "simulador-desconhecido" }).status, "unknown");
  assert.equal(resolveSimulatorCurrency({ simulatorId: "ets2", simulatorName: "ATS" }).status, "conflict", "dois simuladores diferentes continuam em conflito");
});

test("viagem de ETS2 sem moeda explícita vale euro (antes: 'moeda desconhecida' e o valor sumia do ranking e dos totais)", () => {
  const trip = { simulatorId: "ets2", valor: "10.595,00" };
  const money = resolveTripCurrency(trip);
  assert.deepEqual([money.currencyStatus, money.currency, money.currencySource], ["known", "EUR", "SIMULATOR_REGISTRY"]);
  assert.equal(nbsp(formatTripHistoryMoney(trip)), "€ 10.595,00");
  assert.equal(resolveTripCurrency({ simulatorName: "ATS", valor: "100,00" }).currency, "USD");
  assert.equal(resolveTripCurrency({ simulatorId: "gto", valor: "8,50" }).currency, "BRL");
});

test("moeda explícita que contradiz o simulador continua conflito (nunca soma moedas diferentes)", () => {
  assert.equal(resolveTripCurrency({ simulatorId: "ets2", currency: "EUR" }).currencyStatus, "known");
  assert.equal(resolveTripCurrency({ simulatorId: "ets2", currency: "BRL" }).currencyStatus, "conflict");
  assert.equal(resolveTripCurrency({ simulatorId: "ats", currency: "USD" }).currencyStatus, "known");
});

test("totais do período: viagens do ETS2 somam em euro, sem 'viagens sem moeda'", () => {
  const groups = summarizeTripMoney([
    { simulatorId: "ets2", valorCents: 1059500 }, { simulatorId: "ets2", valor: "1.000,50" }, { simulatorId: "ets2", valor: "0,50" },
  ]);
  assert.equal(groups.length, 1);
  assert.deepEqual([groups[0].currency, groups[0].currencyStatus, groups[0].tripCount], ["EUR", "known", 3]);
  assert.equal(groups[0].value, 11596);
  assert.equal(nbsp(formatHistoryMoney(groups[0].value, groups[0].currency, groups[0].currencyStatus)), "€ 11.596,00");
});

test("moeda do jogo: helper, símbolos e formato único pt-BR", () => {
  assert.equal(gameCurrencyOf("ets2"), "EUR");
  assert.equal(gameCurrencyOf("", null, "American Truck Simulator"), "USD", "usa a primeira identificação reconhecida");
  assert.equal(gameCurrencyOf("gto"), "BRL");
  assert.equal(gameCurrencyOf(undefined, "qualquer coisa"), "BRL", "desconhecido cai em real");
  assert.deepEqual(["EUR", "USD", "BRL"].map(code => gameCurrencySymbol(code as "EUR")), ["€", "US$", "R$"]);
  assert.equal(nbsp(formatGameCents(1059500, "EUR")), "€ 10.595,00");
  assert.equal(nbsp(formatGameAmount(8.5, "BRL")), "R$ 8,50");
  assert.equal(nbsp(formatMoney(1059500, "EUR")), "€ 10.595,00", "partnerships.formatMoney agora usa o mesmo formato (antes: 10.595,00 €)");
});

test("meta do período: o zero e a meta de um período sem viagens ficam na moeda do simulador", () => {
  assert.equal(nativeGoalCurrency("ets2"), "EUR");
  assert.equal(nativeGoalCurrency("ets-2"), "EUR");
  assert.equal(nativeGoalCurrency("ats"), "USD");
  assert.equal(nativeGoalCurrency("toe3"), "EUR");
  assert.equal(nativeGoalCurrency("gto"), "BRL");
  assert.equal(resolveGoalCurrency("qualquer-id", [], "EUR"), "EUR", "o simulador do catálogo pode definir a moeda quando o id não diz");
  const central = readFileSync("src/pages/admin/fleet/OperationsTab.tsx", "utf8");
  assert.match(central, /formatHistoryMoney\(0, nativeCurrency, "known"\)/);
  assert.doesNotMatch(central, /formatHistoryMoney\(0, "BRL"/);
});

test("parcerias: ganhos e meta em moeda do jogo; valor do acordo e pagamentos em R$ (Pix)", () => {
  const ets2 = { simulatorId: "ets2", currency: "BRL" }; // documentos antigos guardavam BRL por padrão
  assert.equal(gameCurrencyOfPartnership(ets2), "EUR");
  assert.equal(gameCurrencyOfPartnership({ simulatorId: "ets2", currency: "EUR" }), "EUR");
  assert.equal(gameCurrencyOfPartnership({ simulatorId: "gto", currency: "BRL" }), "BRL");
  assert.equal(gameCurrencyOfPartnership({ simulatorId: "desconhecido", currency: "EUR" }), "EUR", "sem registro, vale o campo do documento");
  assert.equal(nbsp(formatGameMoney(2500000, ets2)), "€ 25.000,00");
  assert.equal(nbsp(formatPixMoney(2500000)), "R$ 25.000,00");
  assert.equal(PIX_CURRENCY, "BRL");
  for (const file of ["DetailScreens", "PanelParts", "PartnershipInfoSheet", "DesignateScreen"]) {
    assert.doesNotMatch(readFileSync(`src/components/partnerships/${file}.tsx`, "utf8"), /\.currency\)/, `${file}: nada de p.currency / e.currency para valores de acordo`);
  }
});

test("telas: lançar viagem, metas das recompensas e da parceria mostram o símbolo do simulador", () => {
  const record = readFileSync("src/pages/driver/RecordTrip.tsx", "utf8");
  assert.match(record, /Valor ganho \(\{earningsSymbol\}\)\*/);
  assert.match(record, /Valor identificado: \$\{earningsSymbol\}/);
  assert.doesNotMatch(record, /Valor ganho \(R\$\)/);
  const rewards = readFileSync("src/pages/admin/Rewards.tsx", "utf8");
  assert.match(rewards, /Meta de ganhos[^\n]*\{game\.symbol\}/);
  assert.match(rewards, /Valor por viagem[^\n]*<span className="b2p-pre">R\$<\/span>/, "valor por viagem é pagamento por Pix: continua em R$");
  assert.match(readFileSync("src/components/partnerships/NewOfferScreen.tsx", "utf8"), /goalSymbol/);
  for (const file of ["src/pages/driver/RewardOfferDetail.tsx", "src/components/driver/RewardStartSheet.tsx", "src/components/driver/RewardCompletionPrompt.tsx", "src/pages/driver/RewardInfo.tsx"]) {
    assert.match(readFileSync(file, "utf8"), /game\.cents\(/, `${file}: meta em moeda do jogo`);
  }
});

console.log(`GAME_CURRENCY_PASS ${checks}/${checks}`);
