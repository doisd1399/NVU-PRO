import assert from "node:assert/strict";
import { driverBalances } from "../src/lib/rewardWeeks";
import { normalizeOffer } from "../src/lib/rewards";
import { normalizePayment, pendingBalance } from "../src/lib/rewardPayments";
import { buildPayroll, offerCompleted } from "../functions/src/rewardPolicy";

// Saldo por motorista: semana, acumulado e total pendente, sem contar nada duas vezes nem o que já foi pago.
const NOW = Date.parse("2027-01-01T15:00:00Z"), W1 = Date.parse("2026-12-16T15:00:00Z"), W2 = Date.parse("2026-12-23T15:00:00Z"), W3 = Date.parse("2026-12-30T15:00:00Z");
const offer = (id: string, o: Record<string, unknown>) => normalizeOffer(id, { companyId: "c", driverId: "d1", driverName: "Ana", status: "accepted", name: id, perTripCents: 1000, missionId: "m", ...o });
const pay = (id: string, status: string, items: [string, number][], o: Record<string, unknown> = {}) => normalizePayment(id, { companyId: "c", driverId: "d1", driverName: "Ana", status, payrollAtMs: W2, amountCents: items.reduce((a, [, c]) => a + c, 0), items: items.map(([offerId, cents]) => ({ offerId, cents })), ...o });
const one = (offers: ReturnType<typeof offer>[], payments: ReturnType<typeof pay>[] = []) => driverBalances(offers, payments, NOW)[0];

let row = one([offer("a", { totalCents: 6000, completedAtMs: W3, weekTrips: { "2026-12-14": 1, "2026-12-21": 2, "2026-12-28": 3 } })]);
assert.deepEqual([row.week, row.carried, row.total, row.ready], [3000, 3000, 6000, 6000]);
assert.deepEqual(row.weeks.map(w => [w.key, w.label, w.earned, w.pending]), [["2026-12-28", "Esta semana", 3000, 3000], ["2026-12-21", "21/12 a 27/12", 2000, 2000], ["2026-12-14", "14/12 a 20/12", 1000, 1000]]);
// Em folha e não pago: continua no total (acumula até o pagamento), uma vez só. Outra folha soma.
const saved = offer("a", { totalCents: 6000, settledCents: 3000, completedAtMs: W3, weekTrips: { "2026-12-14": 1, "2026-12-21": 2, "2026-12-28": 3 } });
row = one([saved], [pay("p1", "pending", [["a", 3000]])]); assert.deepEqual([row.week, row.carried, row.total, row.ready, row.open.length], [3000, 3000, 6000, 3000, 1]);
row = one([{ ...saved, settledCents: 6000 }], [pay("p1", "pending", [["a", 3000]]), pay("p2", "contested", [["a", 3000]])]); assert.deepEqual([row.total, row.ready, row.open.length], [6000, 0, 2]);
// Pago: sai do total, quita as semanas mais antigas e mostra o que falta confirmar. Contestado volta. Cancelado não conta.
row = one([saved], [pay("p1", "paid", [["a", 3000]])]); assert.deepEqual([row.week, row.carried, row.total, row.confirming], [3000, 0, 3000, 3000]); assert.deepEqual(row.weeks.map(w => w.pending), [3000, 0, 0]);
row = one([saved], [pay("p1", "received", [["a", 3000]])]); assert.deepEqual([row.total, row.confirming], [3000, 0]);
row = one([{ ...saved, settledCents: 0 }], [pay("p1", "cancelled", [["a", 3000]])]); assert.deepEqual([row.total, row.ready], [6000, 6000]);
assert.equal(driverBalances([{ ...saved, settledCents: 6000 }], [pay("p1", "received", [["a", 6000]])], NOW)[0].total, 0);
// Viagem removida depois da folha: a folha aberta continua devida, sem saldo negativo; crédito zerado também.
row = one([offer("a", { totalCents: 2000, settledCents: 3000, completedAtMs: W2 })], [pay("p1", "pending", [["a", 3000]])]); assert.deepEqual([row.total, row.ready], [3000, 0]);
row = one([offer("a", { status: "cancelled", totalCents: 0, settledCents: 3000 })], [pay("p1", "pending", [["a", 3000]])]); assert.equal(row.total, 3000);
assert.deepEqual(driverBalances([offer("a", { totalCents: 1000, settledCents: 3000, completedAtMs: W1 })], [pay("p", "received", [["a", 3000]])], NOW), [], "pago a mais nunca vira pendência");
// Mensal ainda não liberado: está no total, separado do que a folha comum inclui. Em andamento e prazo perdido ficam fora.
row = one([offer("m", { totalCents: 4000, completedAtMs: W3, missionReleaseMs: NOW + 1e9, missionFrequency: "Mensal" })]); assert.deepEqual([row.total, row.ready, row.monthly], [4000, 0, 4000]);
row = one([offer("x", { missionId: "", totalCents: 500, trips: 1, maxTripsPerDriver: 4 })]); assert.deepEqual([row.total, row.waiting.length, row.waiting[0].cents], [0, 1, 500]);
assert.deepEqual(driverBalances([offer("x", { totalCents: 500, expired: true })], [], NOW), []);
// Sem a divisão do servidor (ou com uma que não fecha), vale a semana da última viagem e a soma não muda.
for (const weekTrips of [undefined, { "2026-12-14": 9 }]) { row = one([offer("o", { totalCents: 3000, completedAtMs: W1, weekTrips })]); assert.deepEqual(row.weeks.map(w => [w.key, w.pending]), [["2026-12-14", 3000]]); }
// Domingo à noite em Brasília ainda é a semana que termina; segunda é a seguinte.
assert.equal(one([offer("o", { totalCents: 1, completedAtMs: Date.parse("2026-12-28T02:59:00Z") })]).weeks[0].key, "2026-12-21"); assert.equal(one([offer("o", { totalCents: 1, completedAtMs: Date.parse("2026-12-28T03:00:00Z") })]).weeks[0].key, "2026-12-28");
// 400 históricos sorteados: a soma das semanas é o total, e o que falta entrar em folha é o mesmo que o servidor colocaria.
let seed = 7; const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
for (let k = 0; k < 400; k++) {
  const offers = [], payments = []; let owed = 0;
  for (let n = 0; n < 1 + rnd(5); n++) {
    const trips = [rnd(4), rnd(4), rnd(4)], total = trips.reduce((a, b) => a + b) * 1000, cut = Math.min(total, rnd(8) * 1000), status = ["pending", "paid", "received", "contested"][rnd(4)], id = `o${n}`;
    offers.push(offer(id, { totalCents: total, settledCents: cut, completedAtMs: W3, weekTrips: Object.fromEntries(["2026-12-14", "2026-12-21", "2026-12-28"].map((w, i) => [w, trips[i]]).filter(([, t]) => t)) }));
    if (cut) payments.push(pay(`p${n}`, status, [[id, cut]])); owed += total - cut + (status === "pending" || status === "contested" ? cut : 0);
  }
  const got = one(offers, payments), line = buildPayroll(offers.map(o => ({ id: o.id, campaignId: "", campaignName: "", driverId: o.driverId, totalCents: o.totalCents, settledCents: o.settledCents, completed: offerCompleted(o) })))[0];
  assert.equal(got?.total || 0, owed); assert.equal(got?.ready || 0, line?.amountCents || 0); assert.equal(got?.ready || 0, pendingBalance(offers, NOW).totalCents);
  if (got) { assert.equal(got.weeks.reduce((a, w) => a + w.pending, 0), got.total); assert(got.weeks.every(w => w.pending >= 0 && w.pending <= w.earned)); }
}
console.log("reward-weeks: PASS");
