/** B172: a moeda e o dia guardados são iguais aos calculados do zero. */
import assert from "node:assert/strict";
import { resolveTripCurrency, resolveTripCurrencyOnce } from "../src/lib/tripNormalizer";
import { getRankingCalendarDateParts } from "../src/lib/rankingPeriods";

let seed = 172; const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const choose = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)];
const fields = ["currency", "moeda", "simpleReceiptCurrency", "moneyCurrency", "receiptCurrency", "simulatorId", "simulatorCode", "simulatorKey", "simulatorName", "simulator", "simuladorId", "simuladorCodigo", "simuladorKey", "simuladorNome", "simulador", "gameId", "gameCode", "gameName", "packageId"];
const texts = ["GTO", "gto", "ETS 2", "TOE3", "BRL", "R$", "€", "$", "USD", "CAD", "xyz", "", " ", null, undefined, 0, 1, "world truck driving simulator"];
const receipts = ["VALOR A RECEBER R$ 1.200,00", "RENDA TOTAL 300 EUR", "GANHOS $ 20", ""];
let statuses = new Set<string>();
for (let i = 0; i < 40_000; i++) {
  const trip: Record<string, unknown> = { id: `t${i}`, valor: i };
  for (let n = Math.floor(random() * 4); n >= 0; n--) trip[choose(fields)] = choose(texts);
  if (random() < 0.15) trip[choose(["gtoRawText", "receiptText", "simpleReceiptText", "ocrText", "receiptOcrText"])] = choose(receipts);
  if (random() < 0.4) Object.assign(trip, { currencyEvidenceVersion: choose([1, "1", 2, undefined]), serverValidatedAt: choose([1, "x", null]), currencyEvidenceStatus: choose(["known", "unknown", "conflict", "missing", undefined]), currencyEvidenceSource: choose(["server_ocr", "client", undefined, 5]) });
  const expected = resolveTripCurrency(trip);
  const got = resolveTripCurrencyOnce(trip);
  assert.deepEqual(got, expected, JSON.stringify(trip));
  got.currencySources.push("alterado por quem recebeu");
  statuses.add(expected.currencyStatus);
}
assert.ok(statuses.size >= 3);

const format = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
const day = (at: number) => { const parts = Object.fromEntries(format.formatToParts(new Date(at)).map(part => [part.type, part.value])); return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day) }; };
// Toda hora de 1970 a 2040, no começo e no fim dela (inclui todas as trocas de horário de verão).
for (let hour = 0; hour < 70 * 8766; hour += 1) {
  if (hour % 24 > 5 && hour % 97) continue; // o dia de São Paulo vira entre 02:00 e 04:00 UTC
  const start = hour * 3_600_000, first = getRankingCalendarDateParts(new Date(start)), last = getRankingCalendarDateParts(start + 3_599_999);
  assert.deepEqual(last, first);
  if (hour % 5 === 0) { assert.deepEqual(first, day(start)); assert.deepEqual(last, day(start + 3_599_999)); }
  first.day = 99;
}
assert.deepEqual(getRankingCalendarDateParts(-5_000), day(-5_000));
console.log("trip-money-memo: PASS");
