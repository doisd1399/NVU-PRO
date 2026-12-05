/**
 * Arena com dinheiro — contas PURAS (functions/src/competitionMoney.ts): níveis, taxa, pote, divisão e livro-razão.
 * As tabelas do plano de negócio (docs/PLANO-ARENA-DINHEIRO.md) são reproduzidas linha a linha; depois, propriedades sobre milhares de
 * combinações (a divisão soma o pote, todo premiado recebe mais do que pagou, entradas = saídas + taxa).
 */
import assert from "node:assert/strict";
import {
  DEFAULT_MONEY_SETTINGS, bracketFor, challengeSettlement, eventPot, eventSettlement, feeCents, ledgerBalance, ledgerId, normalizeMoneySettings, tierOf, tierPreview, validateBrackets,
} from "../functions/src/competitionMoney.ts";

let count = 0;
const test = (name: string, fn: () => void) => { fn(); count += 1; console.log(`PASS ${name}`); };
const reais = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
const throws = (fn: () => unknown, pattern: RegExp) => assert.throws(fn, (error: Error) => { assert.match(String(error.message), pattern, `veio: ${error.message}`); return true; });

test("padrões: níveis 10/15/20, taxa 15% nos desafios e 25% nos eventos, saque mínimo R$ 20,00, chave desligada", () => {
  const s = normalizeMoneySettings({});
  assert.equal(s.enabled, false); assert.deepEqual(s.pilotUids, []);
  assert.deepEqual(s.desafio.tiers.map(t => [t.id, t.label, t.stakeCents]), [["eco", "Econômico", 1000], ["mid", "Mediano", 1500], ["pro", "Lucrativo", 2000]]);
  assert.equal(s.desafio.feeBps, 1500); assert.deepEqual(s.desafio.durationsMin, [40, 60, 90]);
  assert.deepEqual(s.evento.entryCents, [1000, 1500, 2000]); assert.equal(s.evento.feeBps, 2500); assert.equal(s.evento.minParticipants, 5); assert.equal(s.evento.capacity, 20);
  assert.equal(s.saque.minCents, 2000); assert.equal(s.limites.pairPerDay, 3); assert.equal(s.limites.pairGapMin, 10);
  assert.deepEqual(s, DEFAULT_MONEY_SETTINGS, "sem nada informado, o resultado é o padrão");
});

test("desafio: R$ 10 / 15 / 20 por lado — total, taxa 15% e quanto o vencedor recebe (tabela do plano)", () => {
  const rows = [["eco", "20,00", "3,00", "17,00", "7,00", 70], ["mid", "30,00", "4,50", "25,50", "10,50", 70], ["pro", "40,00", "6,00", "34,00", "14,00", 70]] as const;
  for (const [id, gross, fee, win, profit, pct] of rows) {
    const tier = tierOf(DEFAULT_MONEY_SETTINGS, id)!, p = tierPreview(tier.stakeCents, DEFAULT_MONEY_SETTINGS.desafio.feeBps);
    assert.deepEqual([reais(p.grossCents), reais(p.feeCents), reais(p.winCents), reais(p.profitCents), p.profitPct], [gross, fee, win, profit, pct], id);
    assert.equal(p.lossCents, -tier.stakeCents);
    assert.ok(p.breakEvenPct >= 58 && p.breakEvenPct <= 59, `ponto de equilíbrio ~59% (veio ${p.breakEvenPct}% no nível ${id})`);
  }
});

test("desafio: vencedor leva o total menos a taxa; perdedor nada; empate devolve cada um sem taxa", () => {
  const win = challengeSettlement({ stakeCents: 1000, feeBps: 1500, holders: ["u2", "u1"], outcomes: { u1: "win", u2: "loss" } });
  assert.deepEqual(win.entries, { u1: { kind: "prize", amountCents: 1700 } }); assert.equal(win.feeCents, 300); assert.equal(win.reason, "winner");
  const draw = challengeSettlement({ stakeCents: 1500, feeBps: 1500, holders: ["u1", "u2"], outcomes: { u1: "draw", u2: "draw" } });
  assert.deepEqual(draw.entries, { u1: { kind: "refund", amountCents: 1500 }, u2: { kind: "refund", amountCents: 1500 } }); assert.equal(draw.feeCents, 0); assert.equal(draw.reason, "draw");
  // Resultado que não é "vencedores × perdedores" (dados incompletos) também devolve tudo.
  const odd = challengeSettlement({ stakeCents: 2000, feeBps: 1500, holders: ["u1", "u2"], outcomes: { u1: "win" } });
  assert.deepEqual([odd.reason, odd.feeCents, Object.values(odd.entries).map(e => e.kind)], ["refund_all", 0, ["refund", "refund"]]);
});

test("dupla × dupla: cada pessoa coloca o valor; os dois vencedores dividem meio a meio e o centavo que sobra vai ao primeiro", () => {
  const pairs = challengeSettlement({ stakeCents: 1000, feeBps: 1500, holders: ["a1", "a2", "b1", "b2"], outcomes: { a1: "win", a2: "win", b1: "loss", b2: "loss" } });
  assert.equal(pairs.grossCents, 4000); assert.equal(pairs.feeCents, 600);
  assert.deepEqual(pairs.entries, { a1: { kind: "prize", amountCents: 1700 }, a2: { kind: "prize", amountCents: 1700 } });
  // Taxa que deixa o líquido ímpar: 2 × 1,05 = 2,10 → 15% = 0,315 → 0,32 (meia unidade para cima); líquido 1,78 divide em 0,89 / 0,89; com 3 centavos sobra 1.
  const odd = challengeSettlement({ stakeCents: 1005, feeBps: 1500, holders: ["a1", "a2", "b1", "b2"], outcomes: { a1: "win", a2: "win", b1: "loss", b2: "loss" } });
  const total = Object.values(odd.entries).reduce((s, e) => s + e.amountCents, 0);
  assert.equal(total + odd.feeCents, odd.grossCents, "nada some nem sobra"); assert.ok(Math.abs(odd.entries.a1.amountCents - odd.entries.a2.amountCents) <= 1);
});

test("taxa: meia unidade para cima", () => {
  assert.equal(feeCents(2000, 1500), 300); assert.equal(feeCents(3000, 1500), 450); assert.equal(feeCents(4000, 1500), 600);
  assert.equal(feeCents(1, 5000), 1, "0,5 sobe"); assert.equal(feeCents(1, 4999), 0, "abaixo de 0,5 desce"); assert.equal(feeCents(0, 1500), 0);
});

test("evento: as 9 linhas do plano (R$ 10/15/20 × 5/10/20 inscritos) — arrecadado, NVU 25%, pote e premiação", () => {
  const table: [number, number, string, string, string, string[]][] = [
    [1000, 5, "50,00", "12,50", "37,50", ["24,38", "13,12"]], [1000, 10, "100,00", "25,00", "75,00", ["37,50", "22,50", "15,00"]], [1000, 20, "200,00", "50,00", "150,00", ["52,50", "37,50", "27,00", "18,00", "15,00"]],
    [1500, 5, "75,00", "18,75", "56,25", ["36,57", "19,68"]], [1500, 10, "150,00", "37,50", "112,50", ["56,25", "33,75", "22,50"]], [1500, 20, "300,00", "75,00", "225,00", ["78,75", "56,25", "40,50", "27,00", "22,50"]],
    [2000, 5, "100,00", "25,00", "75,00", ["48,75", "26,25"]], [2000, 10, "200,00", "50,00", "150,00", ["75,00", "45,00", "30,00"]], [2000, 20, "400,00", "100,00", "300,00", ["105,00", "75,00", "54,00", "36,00", "30,00"]],
  ];
  for (const [entry, n, gross, fee, pot, prizes] of table) {
    const p = eventPot(entry, n, 2500), bracket = bracketFor(DEFAULT_MONEY_SETTINGS, n)!;
    assert.deepEqual([reais(p.grossCents), reais(p.feeCents), reais(p.potCents)], [gross, fee, pot], `${entry}×${n}`);
    const holders = Array.from({ length: n }, (_, i) => `u${String(i + 1).padStart(2, "0")}`);
    const standing = holders.map((id, i) => ({ id, position: i + 1, valid: n - i }));
    const out = eventSettlement({ entryCents: entry, feeBps: 2500, holders, shares: bracket.shares, standing });
    assert.deepEqual(standing.slice(0, prizes.length).map(s => reais(out.entries[s.id]?.amountCents ?? 0)), prizes, `${entry}×${n}`);
    assert.equal(Object.keys(out.entries).length, prizes.length, "só os premiados recebem");
  }
});

test("evento: faixas 5–9 → 2 premiados, 10–14 → 3, 15–20 → 5; fora do intervalo não há faixa", () => {
  const sizes = (n: number) => bracketFor(DEFAULT_MONEY_SETTINGS, n)?.shares.length;
  assert.deepEqual([4, 5, 9, 10, 14, 15, 20, 21].map(sizes), [undefined, 2, 2, 3, 3, 5, 5, undefined]);
});

test("PROPRIEDADE: em todo evento (5–20 inscritos × 3 valores) a divisão soma o pote, só premiados recebem e TODO premiado recebe mais do que pagou", () => {
  let cases = 0;
  for (const entry of DEFAULT_MONEY_SETTINGS.evento.entryCents) for (let n = 5; n <= 20; n += 1) {
    const holders = Array.from({ length: n }, (_, i) => `u${String(i + 1).padStart(2, "0")}`), bracket = bracketFor(DEFAULT_MONEY_SETTINGS, n)!;
    const standing = holders.map((id, i) => ({ id, position: i + 1, valid: n - i }));
    const out = eventSettlement({ entryCents: entry, feeBps: 2500, holders, shares: bracket.shares, standing });
    const paid = Object.values(out.entries).reduce((s, e) => s + e.amountCents, 0), pot = eventPot(entry, n, 2500);
    assert.equal(paid, pot.potCents, `soma = pote (${entry}×${n})`); assert.equal(paid + out.feeCents, entry * n, `entradas = saídas + taxa (${entry}×${n})`);
    for (const [uid, line] of Object.entries(out.entries)) assert.ok(line.amountCents > entry, `${uid} pagou ${entry} e recebeu ${line.amountCents} (${entry}×${n})`);
    cases += 1;
  }
  assert.equal(cases, 48);
});

test("PROPRIEDADE: empates no evento — a soma continua fechando com o pote em qualquer combinação de posições", () => {
  let cases = 0;
  for (let n = 5; n <= 20; n += 1) for (let tied = 1; tied <= n; tied += 1) {
    const holders = Array.from({ length: n }, (_, i) => `u${String(i + 1).padStart(2, "0")}`), bracket = bracketFor(DEFAULT_MONEY_SETTINGS, n)!;
    // Os `tied` primeiros empatam em 1º; os demais seguem em ordem.
    const standing = holders.map((id, i) => ({ id, position: i < tied ? 1 : i + 1, valid: 3 }));
    const out = eventSettlement({ entryCents: 1500, feeBps: 2500, holders, shares: bracket.shares, standing });
    const paid = Object.values(out.entries).reduce((s, e) => s + e.amountCents, 0);
    assert.equal(paid + out.feeCents, 1500 * n, `n=${n} empatados=${tied}`); cases += 1;
  }
  assert.ok(cases > 100);
});

test("evento em que ninguém fez uma viagem válida não aconteceu: devolve cada inscrição, sem taxa", () => {
  const holders = ["u1", "u2", "u3", "u4", "u5"];
  const out = eventSettlement({ entryCents: 1000, feeBps: 2500, holders, shares: [65, 35], standing: holders.map(id => ({ id, position: 1, valid: 0 })) });
  assert.equal(out.reason, "refund_all"); assert.equal(out.feeCents, 0); assert.deepEqual(Object.values(out.entries).map(e => [e.kind, e.amountCents]), Array(5).fill(["refund", 1000]));
});

test("PROPRIEDADE: desafios — milhares de combinações de nível, resultado e tamanho fecham com entradas = saídas + taxa", () => {
  let cases = 0;
  const outcomesFor = (holders: string[], winnerCount: number, mode: "win" | "draw" | "partial") => Object.fromEntries(holders.map((uid, i) => [uid, mode === "draw" ? "draw" : mode === "partial" && i === 0 ? "" : i < winnerCount ? "win" : "loss"]));
  for (const tier of DEFAULT_MONEY_SETTINGS.desafio.tiers) for (const feeBps of [0, 500, 1500, 2500, 5000]) for (const size of [2, 4]) for (const winners of size === 2 ? [1] : [2]) for (const mode of ["win", "draw", "partial"] as const) {
    const holders = Array.from({ length: size }, (_, i) => `u${i + 1}`), out = settleCheck(tier.stakeCents, feeBps, holders, outcomesFor(holders, winners, mode));
    assert.equal(out, tier.stakeCents * size); cases += 1;
  }
  assert.ok(cases >= 90);
  // Valores quebrados (centavos ímpares) e taxas estranhas: nunca some nem sobra um centavo.
  for (let stake = 100; stake <= 4000; stake += 7) for (const feeBps of [1, 333, 1500, 2499, 4999]) {
    const holders = ["a", "b", "c", "d"], out = settleCheck(stake, feeBps, holders, { a: "win", b: "win", c: "loss", d: "loss" });
    assert.equal(out, stake * 4); cases += 1;
  }
  assert.ok(cases > 2000, `rodou ${cases} combinações`);
});
function settleCheck(stake: number, feeBps: number, holders: string[], outcomes: Record<string, string>): number {
  const s = challengeSettlement({ stakeCents: stake, feeBps, holders, outcomes });
  const paid = Object.values(s.entries).reduce((sum, e) => sum + e.amountCents, 0);
  assert.equal(paid + s.feeCents, s.grossCents, `entradas = saídas + taxa (stake ${stake}, taxa ${feeBps}, ${JSON.stringify(outcomes)})`);
  for (const line of Object.values(s.entries)) assert.ok(line.amountCents >= 0);
  return s.grossCents;
}

test("livro-razão: ledgerId é fixo por movimento e a conferência fecha com hold = prize + refund + fee", () => {
  assert.equal(ledgerId("ch_1", "hold", "u1"), "ch_1__hold__u1"); assert.equal(ledgerId("ch_1", "hold", "u1"), ledgerId("ch_1", "hold", "u1"));
  assert.notEqual(ledgerId("ch_1", "hold", "u1"), ledgerId("ch_1", "refund", "u1"));
  const open = ledgerBalance([{ competitionId: "c", userId: "u1", type: "hold", amountCents: 1000 }, { competitionId: "c", userId: "u2", type: "hold", amountCents: 1000 }]);
  assert.deepEqual([open.heldCents, open.custodyCents, open.balanced], [2000, 2000, true], "em andamento: só custódia, sem divergência");
  const closed = ledgerBalance([
    { competitionId: "c", userId: "u1", type: "hold", amountCents: 1000 }, { competitionId: "c", userId: "u2", type: "hold", amountCents: 1000 },
    { competitionId: "c", userId: "u1", type: "prize", amountCents: 1700 }, { competitionId: "c", userId: "nvu", type: "fee", amountCents: 300 },
  ]);
  assert.deepEqual([closed.custodyCents, closed.balanced], [0, true]);
  const broken = ledgerBalance([{ competitionId: "c", userId: "u1", type: "hold", amountCents: 1000 }, { competitionId: "c", userId: "u1", type: "prize", amountCents: 1700 }]);
  assert.equal(broken.balanced, false, "sair mais do que entrou é divergência");
});

test("parâmetros: valores, taxas, vagas e faixas são validados; mudar o mínimo ou as vagas ajusta as faixas", () => {
  throws(() => normalizeMoneySettings({ desafio: { feeBps: 6000 } }), /taxa dos desafios/);
  throws(() => normalizeMoneySettings({ desafio: { tiers: [{ id: "a", label: "A", stakeCents: 50 }] } }), /entre R\$ 1,00 e R\$ 1\.000,00/);
  throws(() => normalizeMoneySettings({ desafio: { tiers: [{ id: "a", label: "A", stakeCents: 1000 }, { id: "a", label: "B", stakeCents: 2000 }] } }), /código único/);
  throws(() => normalizeMoneySettings({ desafio: { tiers: [] } }), /1 a 5 níveis/);
  throws(() => normalizeMoneySettings({ evento: { feeBps: -1 } }), /taxa dos eventos/);
  throws(() => normalizeMoneySettings({ evento: { minParticipants: 10, capacity: 5 } }), /vagas precisam ser pelo menos/);
  throws(() => normalizeMoneySettings({ evento: { brackets: [{ from: 5, to: 9, shares: [60, 30] }, { from: 10, to: 20, shares: [50, 30, 20] }] } }), /somar 100%/);
  throws(() => normalizeMoneySettings({ evento: { brackets: [{ from: 5, to: 9, shares: [65, 35] }, { from: 11, to: 20, shares: [50, 30, 20] }] } }), /contínuas/);
  throws(() => normalizeMoneySettings({ evento: { brackets: [{ from: 5, to: 9, shares: [65, 35] }, { from: 10, to: 19, shares: [50, 30, 20] }] } }), /terminar nas 20 vagas/);
  throws(() => validateBrackets([{ from: 2, to: 20, shares: [30, 30, 40] }], 2, 20), /premiar mais pessoas/);
  throws(() => normalizeMoneySettings({ saque: { minCents: 5 } }), /saque mínimo/);
  const custom = normalizeMoneySettings({ enabled: true, evento: { minParticipants: 6, capacity: 12 }, saque: { minCents: 3000 }, pilotUids: ["a", "a", "b"] });
  assert.deepEqual([custom.enabled, custom.saque.minCents, custom.pilotUids], [true, 3000, ["a", "b"]]);
  assert.deepEqual([custom.evento.brackets[0].from, custom.evento.brackets.at(-1)!.to], [6, 12], "as faixas continuam cobrindo todos os números de inscritos");
  assert.equal(normalizeMoneySettings({ enabled: "true" }).enabled, false, "só o valor booleano verdadeiro liga a chave");
});

console.log(`\n${count} verificações das contas do dinheiro da Arena passaram.`);
