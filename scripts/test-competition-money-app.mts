// Arena com dinheiro — o ESPELHO do app (src/lib/competitionMoney.ts) tem que dar exatamente as mesmas contas do servidor.
// A tela mostra "você recebe R$ X" antes de pagar: se divergir do que o servidor liquida, o aplicativo estaria mentindo.
import assert from "node:assert/strict";
import * as app from "../src/lib/competitionMoney.ts";
import * as srv from "../functions/src/competitionMoney.ts";
import { splitPrize } from "../functions/src/competitionPolicy.ts";
import { normalizeCompetition } from "../src/lib/competitions.ts";

let passed = 0;
const test = (name: string, fn: () => void) => { try { fn(); passed += 1; console.log(`PASS ${name}`); } catch (error) { console.error(`FAIL ${name}\n`, error); process.exitCode = 1; } };

test("taxa e prévia dos 3 níveis iguais às do servidor (valores do plano)", () => {
  for (const stake of [1000, 1500, 2000]) for (const fee of [0, 1000, 1500, 2000]) for (const participants of [2, 4]) for (const winners of [1, 2]) {
    if (winners > participants) continue;
    assert.deepEqual(app.tierPreview(stake, fee, participants, winners), srv.tierPreview(stake, fee, participants, winners));
  }
  assert.equal(app.feeCents(2000, 1500), 300); assert.equal(app.feeCents(3000, 1500), 450); assert.equal(app.feeCents(4000, 1500), 600);
  assert.equal(app.tierPreview(1000, 1500).winCents, 1700); assert.equal(app.tierPreview(1500, 1500).winCents, 2550); assert.equal(app.tierPreview(2000, 1500).winCents, 3400);
});

test("pote, faixas e tabela de prêmios iguais às do servidor (5 a 20 inscritos, 3 valores de entrada)", () => {
  const brackets = srv.DEFAULT_MONEY_SETTINGS.evento.brackets;
  for (const entry of [1000, 1500, 2000]) for (let count = 0; count <= 22; count += 1) {
    assert.deepEqual(app.eventPot(entry, count, 2500), srv.eventPot(entry, count, 2500));
    assert.deepEqual(app.bracketFor(brackets, count), srv.bracketFor({ evento: { brackets } } as never, count));
    const bracket = app.bracketFor(brackets, count);
    if (!bracket) continue;
    const pot = srv.eventPot(entry, count, 2500).potCents, ours = app.prizeTable(pot, bracket.shares);
    const split = splitPrize({ totalCents: pot, shares: bracket.shares }, ours.map((_, index) => ({ id: `p${index + 1}`, position: index + 1 })));
    assert.deepEqual(ours, ours.map((_, index) => split[`p${index + 1}`]));
    assert.equal(ours.reduce((a, b) => a + b, 0), pot);
    assert.ok(ours.every(value => value > entry), `todo premiado recebe mais do que pagou (${entry} × ${count})`);
  }
});

test("próxima faixa e tabela do evento", () => {
  const brackets = srv.DEFAULT_MONEY_SETTINGS.evento.brackets;
  assert.equal(app.nextBracket(brackets, 5)?.from, 10); assert.equal(app.nextBracket(brackets, 12)?.from, 15); assert.equal(app.nextBracket(brackets, 16), null);
  const table = app.eventTable({ entryCents: 1000, feeBps: 2500, brackets, minParticipants: 5, capacity: 20 }, 3);
  assert.equal(table.missing, 2); assert.equal(table.bracket, null); assert.equal(table.full, false);
  const full = app.eventTable({ entryCents: 2000, feeBps: 2500, brackets, minParticipants: 5, capacity: 20 }, 20);
  assert.equal(full.potCents, 30000); assert.equal(full.prizes.length, 5); assert.equal(full.full, true);
});

test("leitura dos documentos gravados: competição com dinheiro, sem dinheiro e dados estranhos", () => {
  const plain = normalizeCompetition("c1", { kind: "challenge", status: "invited", terms: {} });
  assert.equal(plain.money, null); assert.equal(plain.moneyProjection, null);
  const rich = normalizeCompetition("c2", { kind: "challenge", status: "confirmed", terms: {}, money: { v: 1, kind: "challenge", environment: "live", feeBps: 1500, tierId: "eco", stakeCents: 1000, minDurationMs: 2_400_000, holds: { u1: { paymentId: "pay_x", amountCents: 1000, state: "held", atMs: 5 }, u2: { paymentId: "pay_y", amountCents: 1000, state: "weird" } } }, moneyProjection: { reason: "winner", feeCents: 300, entries: { u1: { kind: "prize", amountCents: 1700 } } } });
  assert.equal(rich.money?.environment, "live"); assert.equal(rich.money?.holds.u2.state, "held"); assert.equal(rich.money?.stakeCents, 1000);
  assert.equal(rich.moneyProjection?.entries.u1.amountCents, 1700);
  const junk = normalizeCompetition("c3", { kind: "event", terms: {}, money: "x", moneyProjection: 5, event: { capacity: 20, mode: "pot", entryCents: "1500" } });
  assert.equal(junk.money, null); assert.equal(junk.event?.entryCents, 0);
  const pot = normalizeCompetition("c4", { kind: "event", terms: {}, event: { capacity: 20, mode: "pot", entryCents: 1500 }, money: { kind: "event", entryCents: 1500, minParticipants: 5, capacity: 20, feeBps: 2500, brackets: [{ from: 5, to: 9, shares: [65, 35] }], holds: {} } });
  assert.equal(pot.event?.entryCents, 1500); assert.deepEqual(pot.money?.brackets[0].shares, [65, 35]);
});

test("pagamento: estados, pix e comprovante lidos com segurança", () => {
  const p = app.normalizePayment("pay_1", { ownerId: "u1", amountCents: 1000, state: "proof_sent", provider: "pix", environment: "live", pix: { code: "000201...", reference: "NVU123", keyMasked: "***.123.456-**" }, proof: { storagePath: "competition_proofs/u1/pay_1.jpg", sha256: "ab", sentAtMs: 9 }, checks: { duplicateHash: true } });
  assert.equal(p.state, "proof_sent"); assert.equal(p.pix?.reference, "NVU123"); assert.equal(p.proof?.sentAtMs, 9); assert.equal(p.checks.duplicateHash, true); assert.equal(p.checks.duplicateTransaction, false);
  assert.equal(app.normalizePayment("x", { state: "lixo" }).state, "awaiting_payment"); assert.equal(app.normalizePayment("x", undefined).provider, "sandbox");
  assert.equal(app.paymentUsable({ state: "confirmed", competitionId: "" }), true); assert.equal(app.paymentUsable({ state: "confirmed", competitionId: "c" }), false); assert.equal(app.paymentUsable({ state: "proof_sent", competitionId: "" }), false);
});

test("textos de valor e duração", () => {
  assert.equal(app.durationText(40), "40 min"); assert.equal(app.durationText(60), "1 h"); assert.equal(app.durationText(90), "1 h 30"); assert.equal(app.percentText(1500), "15%"); assert.equal(app.percentText(2550), "25,5%");
  assert.match(app.reais(1700).replace(/\s/g, " "), /R\$ 17,00/);
});

console.log(`\n${passed} passaram`);
