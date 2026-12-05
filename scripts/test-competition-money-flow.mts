/**
 * Arena com dinheiro — testes do FLUXO no servidor com banco simulado: pagamento, retenção, devolução, liquidação, carteira, saque e livro-razão.
 * Tudo em ambiente de TESTES. A conferência do livro-razão (retido = prêmio + devolução + taxa) roda em todas as competições, inclusive nas aleatórias.
 */
import assert from "node:assert/strict";
import { advanceCompetition, cancelCompetition, confirmPresence, createChallenge, proposeChange, respondToChallenge } from "../functions/src/competitionsCore.ts";
import { applyTripWrite, closeCompetition, contestResult, homologate, moveToReview, resolveContest } from "../functions/src/competitionProgress.ts";
import { requestPayout, settlePayout } from "../functions/src/competitionFinance.ts";
import { cancelOfficialEvent, joinEvent, leaveEvent, publishOfficialEvent, saveCompetitionSettings, saveOfficialEvent } from "../functions/src/competitionEvents.ts";
import {
  cancelCompetitionPayment, confirmCompetitionPaymentSandbox, createCompetitionPayment, getMoneyConfig, refundCompetitionPayment, reviewCompetitionPayment, saveMoneySettings, submitCompetitionPaymentProof,
} from "../functions/src/competitionMoneyOps.ts";
import { ledgerBalance, type LedgerLine } from "../functions/src/competitionMoney.ts";
import { HOUR, NOW, comp, ctx, duel, envAt, putTrip, raises, terms, world } from "./lib/competitionWorld.mts";

type W = ReturnType<typeof world>;
let checks = 0;
const test = async (name: string, run: () => Promise<void>) => { await run(); checks++; console.log("PASS", name); };
const read = (w: W, path: string) => w.db.read(path) as Record<string, any>;
const rows = (w: W, collection: string, field?: string, value?: unknown) => { const col = w.db.collection(collection); return (field ? col.where(field, "==", value) : col).run().docs.map(d => ({ id: d.id, ...(d.data() as Record<string, any>) })); };
const walletOf = (w: W, uid: string, states = ["available"]) => rows(w, "competition_wallet_entries", "userId", uid).filter(e => states.includes(e.state)).reduce((sum, e) => sum + e.amountCents, 0);
const money = (w: W, over: Record<string, unknown> = {}) => { w.db.seed("competition_settings/money", { enabled: true, ...over }); };
const SHORT = (start = NOW + 2 * HOUR, minutes = 40) => terms({ startsAtMs: start, endsAtMs: start + minutes * 60_000 });
let requestCounter = 0;
/** Pagamento já CONFIRMADO (simulado) do valor do nível. */
async function pay(w: W, uid: string, tierId = "eco", at = NOW, method: "pix" | "wallet" = "pix") {
  const created = await createCompetitionPayment(w.db as never, ctx(uid), { requestId: `pay-${++requestCounter}`, purpose: "stake", tierId, method, acceptTerms: true }, envAt(at));
  if (created.state !== "confirmed") await confirmCompetitionPaymentSandbox(w.db as never, ctx(uid), { paymentId: created.paymentId }, envAt(at));
  return created.paymentId as string;
}
const moneyDuel = async (w: W, tierId = "eco", over: Record<string, unknown> = {}, at = NOW) => {
  const paymentId = await pay(w, "u1", tierId, at);
  return createChallenge(w.db as never, ctx("u1"), { requestId: `m-${++requestCounter}`, modality: "duel", opponentIds: ["u2"], terms: SHORT(at + 2 * HOUR), money: { tierId, paymentId }, ...over }, envAt(at));
};
const acceptWithPayment = async (w: W, id: string, uid = "u2", tierId = "eco", at = NOW + 10 * 60_000) => respondToChallenge(w.db as never, ctx(uid), { competitionId: id, decision: "accept", paymentId: await pay(w, uid, tierId, at) }, envAt(at));
async function liveMoneyDuel(w: W, tierId = "eco") {
  const created = await moneyDuel(w, tierId), id = created.competitionId as string;
  await acceptWithPayment(w, id, "u2", tierId);
  await confirmPresence(w.db as never, ctx("u1"), { competitionId: id, vehicleId: "vA1" }, envAt(NOW + 20 * 60_000));
  await confirmPresence(w.db as never, ctx("u2"), { competitionId: id, vehicleId: "vB1" }, envAt(NOW + 30 * 60_000));
  await advanceCompetition(w.db as never, id, envAt(NOW + 2 * HOUR));
  return id;
}
const OWN: Record<string, [string, string]> = { u1: ["A", "vA1"], u3: ["A", "vA2"], u2: ["B", "vB1"], u4: ["B", "vB1"] };
const giveTrip = (w: W, tid: string, uid: string, at: number) => applyTripWrite(w.db as never, envAt(at + 60_000), tid, putTrip(w, tid, { driverId: uid, companyId: OWN[uid][0], vehicleId: OWN[uid][1], completedAt: at }));
const END = NOW + 2 * HOUR + 40 * 60_000;
async function finish(w: W, id: string, at = END + 60_000) {
  assert.equal((await closeCompetition(w.db as never, envAt(at), id)).status, "preliminary");
  const later = at + 25 * HOUR; await moveToReview(w.db as never, envAt(later), id);
  await homologate(w.db as never, ctx("org", true), { competitionId: id }, envAt(later + 1));
  return later + 1;
}
/** Conferência do livro-razão de UMA competição: retido = prêmio + devolução + taxa (quando já encerrada). */
function ledgerOf(w: W, id: string): LedgerLine[] { return rows(w, "competition_ledger", "competitionId", id).map(r => ({ competitionId: id, userId: r.userId, type: r.type, amountCents: r.amountCents })); }
function assertBalanced(w: W, id: string) { const b = ledgerBalance(ledgerOf(w, id)); assert.equal(b.balanced, true, `${id}: ${JSON.stringify(b)}`); return b; }

await test("chave desligada por padrão: ninguém paga nem cria desafio com valor; piloto libera só as pessoas listadas", async () => {
  const w = world();
  await raises(createCompetitionPayment(w.db as never, ctx("u1"), { requestId: "x", purpose: "stake", tierId: "eco", acceptTerms: true }, envAt(NOW)), /ainda não está liberado/);
  money(w, { enabled: false, pilotUids: ["u1"] });
  const created = await createCompetitionPayment(w.db as never, ctx("u1"), { requestId: "x", purpose: "stake", tierId: "eco", acceptTerms: true }, envAt(NOW));
  assert.equal(created.environment, "test"); assert.equal(created.amountCents, 1000);
  await raises(createCompetitionPayment(w.db as never, ctx("u2"), { requestId: "y", purpose: "stake", tierId: "eco", acceptTerms: true }, envAt(NOW)), /ainda não está liberado/);
  const config = await getMoneyConfig(w.db as never, ctx("u2"), {}, envAt(NOW)); assert.equal(config.available, false); assert.equal((config as any).desafio, undefined, "quem não está liberado não recebe os valores");
  assert.equal((await getMoneyConfig(w.db as never, ctx("u1"), {}, envAt(NOW))).available, true);
});

await test("pagamento: o valor vem do NÍVEL (nunca do app), exige aceite dos termos 18+, repetir o pedido devolve o mesmo, limite diário por pessoa", async () => {
  const w = world(); money(w);
  await raises(createCompetitionPayment(w.db as never, ctx("u1"), { requestId: "t", purpose: "stake", tierId: "eco" }, envAt(NOW)), /TERMS_REQUIRED/);
  await raises(createCompetitionPayment(w.db as never, ctx("u1"), { requestId: "t", purpose: "stake", tierId: "xx", acceptTerms: true }, envAt(NOW)), /nível/);
  const a = await createCompetitionPayment(w.db as never, ctx("u1"), { requestId: "t", purpose: "stake", tierId: "pro", amountCents: 1, acceptTerms: true }, envAt(NOW));
  assert.equal(a.amountCents, 2000, "o valor enviado pelo app é ignorado"); assert.equal(read(w, `competition_payments/${a.paymentId}`).terms.version, 1);
  const b = await createCompetitionPayment(w.db as never, ctx("u1"), { requestId: "t", purpose: "stake", tierId: "pro", acceptTerms: true }, envAt(NOW + 1)); assert.equal(b.replayed, true); assert.equal(b.paymentId, a.paymentId);
  await raises(createCompetitionPayment(w.db as never, ctx("u3"), { requestId: "e", purpose: "event_entry", entryCents: 1234, acceptTerms: true }, envAt(NOW)), /valores de inscrição/);
  // limite de R$ 100,00 por dia: 5 × R$ 20 já usam tudo (o primeiro é este)
  for (let i = 0; i < 4; i++) await createCompetitionPayment(w.db as never, ctx("u1"), { requestId: `d${i}`, purpose: "stake", tierId: "pro", acceptTerms: true }, envAt(NOW + 2 + i));
  await raises(createCompetitionPayment(w.db as never, ctx("u1"), { requestId: "d9", purpose: "stake", tierId: "eco", acceptTerms: true }, envAt(NOW + 10)), /Limite diário/);
  await createCompetitionPayment(w.db as never, ctx("u1"), { requestId: "d9", purpose: "stake", tierId: "eco", acceptTerms: true }, envAt(NOW + 25 * HOUR));
});

await test("desafio com valor: o criador paga e o valor fica RETIDO; não usa passe; duração a partir de 40 min; Faturamento e empresas ficam sem valor", async () => {
  const w = world(); money(w);
  const created = await moneyDuel(w, "mid"); const c = comp(w, created.competitionId);
  assert.deepEqual([c.money.kind, c.money.tierId, c.money.stakeCents, c.money.feeBps, c.money.environment], ["challenge", "mid", 1500, 1500, "test"]);
  assert.deepEqual(Object.keys(c.money.holds), ["u1"]); assert.equal(c.money.holds.u1.state, "held"); assert.deepEqual(c.passes, {}, "valor retido no lugar do passe");
  assert.equal(["p1", "p2"].filter(p => (w.db.read(`competition_passes/${p}`) as any).state !== "available").length, 0, "nenhum passe foi gasto");
  assert.equal(c.terms.endsAtMs - c.terms.startsAtMs, 40 * 60_000);
  const payment = read(w, `competition_payments/${c.money.holds.u1.paymentId}`); assert.equal(payment.competitionId, created.competitionId); assert.equal(payment.state, "confirmed");
  assert.deepEqual(ledgerOf(w, created.competitionId).map(l => [l.type, l.amountCents]), [["hold", 1500]]);
  // todo desafio (com ou sem valor) aceita a duração sugerida de 40 min; menos que isso é recusado, e o passe continua sendo exigido sem valor
  await raises(duel(w, { requestId: "curto", terms: SHORT(NOW + 2 * HOUR, 30) }), /pelo menos 40 minutos/);
  const pid = await pay(w, "u1", "eco");
  await raises(createChallenge(w.db as never, ctx("u1"), { requestId: "rev", modality: "duel", opponentIds: ["u2"], terms: terms({ mode: "revenue" }), money: { tierId: "eco", paymentId: pid } }, envAt(NOW)), /Mais viagens e Corrida/);
  await raises(createChallenge(w.db as never, ctx("mA"), { requestId: "emp", modality: "companies", companyId: "A", companies: [{ companyId: "B", representativeId: "u2" }], terms: terms(), money: { tierId: "eco", paymentId: pid } }, envAt(NOW)), /duelo e dupla/);
  await raises(createChallenge(w.db as never, ctx("u1"), { requestId: "corta", modality: "duel", opponentIds: ["u2"], terms: SHORT(NOW + 2 * HOUR, 30), money: { tierId: "eco", paymentId: pid } }, envAt(NOW)), /pelo menos 40 minutos/);
  assert.equal(comp(w, created.competitionId).status, "invited");
});

await test("o pagamento só serve uma vez, só para o dono, só confirmado e só do valor exato do nível", async () => {
  const w = world(); money(w);
  const created = await moneyDuel(w, "eco"); const used = comp(w, created.competitionId).money.holds.u1.paymentId;
  await raises(createChallenge(w.db as never, ctx("u1"), { requestId: "again", modality: "duel", opponentIds: ["u2"], terms: SHORT(), money: { tierId: "eco", paymentId: used } }, envAt(NOW + 1)), /já foi usado/);
  const mid = await pay(w, "u1", "mid");
  await raises(createChallenge(w.db as never, ctx("u1"), { requestId: "wrong", modality: "duel", opponentIds: ["u2"], terms: SHORT(), money: { tierId: "eco", paymentId: mid } }, envAt(NOW + 1)), /valor do pagamento/);
  const other = await pay(w, "u3", "eco");
  await raises(createChallenge(w.db as never, ctx("u1"), { requestId: "steal", modality: "duel", opponentIds: ["u2"], terms: SHORT(), money: { tierId: "eco", paymentId: other } }, envAt(NOW + 1)), /outra pessoa/);
  const open = await createCompetitionPayment(w.db as never, ctx("u1"), { requestId: "open", purpose: "stake", tierId: "eco", acceptTerms: true }, envAt(NOW));
  await raises(createChallenge(w.db as never, ctx("u1"), { requestId: "unpaid", modality: "duel", opponentIds: ["u2"], terms: SHORT(), money: { tierId: "eco", paymentId: open.paymentId } }, envAt(NOW + 1)), /PAYMENT_REQUIRED/);
  await raises(createChallenge(w.db as never, ctx("u1"), { requestId: "nopay", modality: "duel", opponentIds: ["u2"], terms: SHORT(), money: { tierId: "eco" } }, envAt(NOW + 1)), /Pagamento/);
  // pedido repetido do MESMO desafio devolve o mesmo e não retém duas vezes
  const pid = await pay(w, "u1", "eco");
  const first = await createChallenge(w.db as never, ctx("u1"), { requestId: "same", modality: "duel", opponentIds: ["u3"], terms: SHORT(), money: { tierId: "eco", paymentId: pid } }, envAt(NOW + 2 * 60_000));
  const second = await createChallenge(w.db as never, ctx("u1"), { requestId: "same", modality: "duel", opponentIds: ["u3"], terms: SHORT(), money: { tierId: "eco", paymentId: pid } }, envAt(NOW + 3 * 60_000));
  assert.equal(second.replayed, true); assert.equal(second.competitionId, first.competitionId); assert.equal(ledgerOf(w, first.competitionId).length, 1);
});

await test("aceitar É pagar: sem pagamento não aceita; com pagamento o valor do convidado é retido e o desafio confirma; recusar não pede nada", async () => {
  const w = world(); money(w);
  const id = (await moneyDuel(w, "eco")).competitionId as string;
  await raises(respondToChallenge(w.db as never, ctx("u2"), { competitionId: id, decision: "accept" }, envAt(NOW + 60_000)), /PAYMENT_REQUIRED/);
  const wrong = await pay(w, "u2", "pro");
  await raises(respondToChallenge(w.db as never, ctx("u2"), { competitionId: id, decision: "accept", paymentId: wrong }, envAt(NOW + 60_000)), /valor do pagamento/);
  assert.equal(comp(w, id).members.u2.response, "pending", "nada mudou");
  const proofPending = await createCompetitionPayment(w.db as never, ctx("u2"), { requestId: "pp", purpose: "stake", tierId: "eco", acceptTerms: true }, envAt(NOW));
  await raises(respondToChallenge(w.db as never, ctx("u2"), { competitionId: id, decision: "accept", paymentId: proofPending.paymentId }, envAt(NOW + 60_000)), /PAYMENT_REQUIRED/);
  const result = await acceptWithPayment(w, id, "u2", "eco");
  assert.equal(result.status, "confirmed"); assert.deepEqual(Object.keys(comp(w, id).money.holds).sort(), ["u1", "u2"]);
  assert.deepEqual(ledgerOf(w, id).map(l => l.type), ["hold", "hold"]);
  const again = await respondToChallenge(w.db as never, ctx("u2"), { competitionId: id, decision: "accept", paymentId: await pay(w, "u2", "eco") }, envAt(NOW + 11 * 60_000));
  assert.equal(again.replayed, true, "aceitar de novo não retém outro pagamento"); assert.equal(ledgerOf(w, id).length, 2);
  const w2 = world(); money(w2); const id2 = (await moneyDuel(w2, "eco")).competitionId as string;
  await respondToChallenge(w2.db as never, ctx("u2"), { competitionId: id2, decision: "decline" }, envAt(NOW + 60_000));
  assert.equal(comp(w2, id2).status, "declined");
});

await test("recusa, expiração e cancelamento DEVOLVEM tudo para a carteira, sem taxa; o livro-razão fecha", async () => {
  const w = world(); money(w);
  // recusa depois que o criador e o convidado já pagaram (convidado paga, depois outro recusa — dupla)
  const dec = (await moneyDuel(w, "eco")).competitionId as string;
  await respondToChallenge(w.db as never, ctx("u2"), { competitionId: dec, decision: "decline" }, envAt(NOW + 60_000));
  assert.equal(walletOf(w, "u1"), 1000, "criador recebeu o valor de volta"); assert.equal(comp(w, dec).money.holds.u1.state, "refunded"); assert.equal(assertBalanced(w, dec).feeCents, 0);
  assert.equal(read(w, `competition_payments/${comp(w, dec).money.holds.u1.paymentId}`).state, "refunded");
  // expiração: ninguém aceita até o prazo
  const w2 = world(); money(w2); const exp = (await moneyDuel(w2, "mid")).competitionId as string;
  assert.equal(await advanceCompetition(w2.db as never, exp, envAt(NOW + 2 * HOUR + 1)), "expired"); assert.equal(walletOf(w2, "u1"), 1500); assertBalanced(w2, exp);
  // cancelamento do criador depois de os dois pagarem
  const w3 = world(); money(w3); const can = (await moneyDuel(w3, "pro")).competitionId as string; await acceptWithPayment(w3, can, "u2", "pro");
  await cancelCompetition(w3.db as never, ctx("u1"), { competitionId: can }, envAt(NOW + 20 * 60_000));
  assert.equal(walletOf(w3, "u1"), 2000); assert.equal(walletOf(w3, "u2"), 2000); assert.equal(assertBalanced(w3, can).feeCents, 0);
  assert.equal((await cancelCompetition(w3.db as never, ctx("u1"), { competitionId: can }, envAt(NOW + 21 * 60_000))).replayed, true); assert.equal(walletOf(w3, "u1"), 2000, "cancelar de novo não devolve duas vezes");
  // presença não confirmada: cancela e devolve (decisão 2 do plano)
  const w4 = world(); money(w4); const no = (await moneyDuel(w4, "eco")).competitionId as string; await acceptWithPayment(w4, no, "u2", "eco");
  await confirmPresence(w4.db as never, ctx("u1"), { competitionId: no, vehicleId: "vA1" }, envAt(NOW + 20 * 60_000));
  assert.equal(await advanceCompetition(w4.db as never, no, envAt(NOW + 2 * HOUR + 16 * 60_000)), "cancelled"); assert.equal(comp(w4, no).closedReason, "presence_missing");
  assert.equal(walletOf(w4, "u1"), 1000); assert.equal(walletOf(w4, "u2"), 1000);
  // o valor devolvido já pode pagar outro desafio
  const again = await pay(w4, "u1", "eco", NOW + 3 * HOUR, "wallet"); assert.ok(again); assert.equal(walletOf(w4, "u1"), 0);
});

await test("ciclo completo: vencedor leva o total menos a taxa (R$ 17,00 / taxa R$ 3,00), perdedor nada; dinheiro só entra na homologação", async () => {
  const w = world(); money(w); const id = await liveMoneyDuel(w, "eco");
  assert.equal(comp(w, id).status, "live"); assert.equal(walletOf(w, "u1") + walletOf(w, "u2"), 0, "em andamento o valor está retido");
  await giveTrip(w, "a1", "u1", NOW + 2 * HOUR + 5 * 60_000); await giveTrip(w, "a2", "u1", NOW + 2 * HOUR + 10 * 60_000); await giveTrip(w, "b1", "u2", NOW + 2 * HOUR + 20 * 60_000);
  assert.equal((await closeCompetition(w.db as never, envAt(END + 60_000), id)).status, "preliminary");
  assert.deepEqual(comp(w, id).moneyProjection.entries, { u1: { kind: "prize", amountCents: 1700 } }); assert.equal(comp(w, id).moneyProjection.feeCents, 300);
  assert.equal(walletOf(w, "u1", ["available", "pending"]), 0, "preliminar não paga: só mostra o que seria recebido");
  const homologated = await finish(w, id).catch(() => null); void homologated;
  assert.equal(comp(w, id).status, "completed");
  assert.equal(walletOf(w, "u1"), 1700); assert.equal(walletOf(w, "u2"), 0);
  const b = assertBalanced(w, id); assert.deepEqual([b.heldCents, b.prizeCents, b.refundCents, b.feeCents], [2000, 1700, 0, 300]);
  assert.equal(comp(w, id).money.settled.feeCents, 300); assert.deepEqual(Object.values(comp(w, id).money.holds).map((h: any) => h.state), ["settled", "settled"]);
  assert.equal(rows(w, "notifications").filter(n => n.type === "COMPETITION_PRIZE" && n.userId === "u1").length, 1);
  assert.equal((await homologate(w.db as never, ctx("org", true), { competitionId: id }, envAt(END + 40 * HOUR))).replayed, true); assert.equal(walletOf(w, "u1"), 1700, "homologar de novo não paga duas vezes");
});

await test("empate (ou ninguém pontuou) devolve tudo sem taxa; contestação segura o dinheiro até a decisão e o resultado refeito muda quem recebe", async () => {
  const w = world(); money(w); const id = await liveMoneyDuel(w, "mid");
  await giveTrip(w, "e1", "u1", NOW + 2 * HOUR + 5 * 60_000); await giveTrip(w, "e2", "u2", NOW + 2 * HOUR + 10 * 60_000);
  await finish(w, id); assert.equal(walletOf(w, "u1"), 1500); assert.equal(walletOf(w, "u2"), 1500); assert.equal(assertBalanced(w, id).feeCents, 0);
  const w2 = world(); money(w2); const id2 = await liveMoneyDuel(w2, "mid"); await finish(w2, id2);
  assert.deepEqual([walletOf(w2, "u1"), walletOf(w2, "u2")], [1500, 1500], "sem viagens ninguém ganha"); assertBalanced(w2, id2);
  // contestação: u2 contesta, a organização manda refazer a apuração; só depois o dinheiro vai
  const w3 = world(); money(w3); const id3 = await liveMoneyDuel(w3, "eco");
  await giveTrip(w3, "c1", "u1", NOW + 2 * HOUR + 5 * 60_000);
  await closeCompetition(w3.db as never, envAt(END + 60_000), id3); assert.deepEqual(Object.keys(comp(w3, id3).moneyProjection.entries), ["u1"]);
  await contestResult(w3.db as never, ctx("u2"), { competitionId: id3, reason: "Tenho uma viagem que não foi contada" }, envAt(END + 2 * HOUR));
  await giveTrip(w3, "c2", "u2", NOW + 2 * HOUR + 20 * 60_000); await giveTrip(w3, "c3", "u2", NOW + 2 * HOUR + 30 * 60_000);
  const after = END + 60_000 + 25 * HOUR; await moveToReview(w3.db as never, envAt(after), id3);
  assert.equal(walletOf(w3, "u1") + walletOf(w3, "u2"), 0, "contestado: tudo retido");
  const contestId = comp(w3, id3).result.contests[0].id;
  await resolveContest(w3.db as never, ctx("org", true), { competitionId: id3, contestId, decision: "recompute" }, envAt(after + 1));
  assert.deepEqual(Object.keys(comp(w3, id3).moneyProjection.entries), ["u2"], "a prévia acompanha o resultado refeito");
  const final = after + 25 * HOUR; await moveToReview(w3.db as never, envAt(final), id3); await homologate(w3.db as never, ctx("org", true), { competitionId: id3 }, envAt(final + 1));
  assert.deepEqual([walletOf(w3, "u1"), walletOf(w3, "u2")], [0, 1700]); assertBalanced(w3, id3);
});

await test("dupla × dupla: cada pessoa paga o valor do nível; os dois vencedores dividem o total menos a taxa", async () => {
  const w = world(); money(w);
  const pays = { u1: await pay(w, "u1", "pro"), u3: "", u2: "", u4: "" };
  const created = await createChallenge(w.db as never, ctx("u1"), { requestId: "pairs", modality: "pairs", partnerId: "u3", opponentIds: ["u2", "u4"], terms: SHORT(), money: { tierId: "pro", paymentId: pays.u1 } }, envAt(NOW));
  const id = created.competitionId as string;
  for (const uid of ["u3", "u2", "u4"]) await respondToChallenge(w.db as never, ctx(uid), { competitionId: id, decision: "accept", paymentId: await pay(w, uid, "pro") }, envAt(NOW + 5 * 60_000));
  assert.equal(comp(w, id).status, "confirmed"); assert.equal(Object.keys(comp(w, id).money.holds).length, 4);
  const veh: Record<string, string> = { u1: "vA1", u3: "vA2", u2: "vB1", u4: "vB1" };
  for (const uid of ["u1", "u3", "u2", "u4"]) await confirmPresence(w.db as never, ctx(uid), { competitionId: id, vehicleId: veh[uid] }, envAt(NOW + 20 * 60_000));
  await advanceCompetition(w.db as never, id, envAt(NOW + 2 * HOUR)); assert.equal(comp(w, id).status, "live");
  await giveTrip(w, "p1", "u1", NOW + 2 * HOUR + 5 * 60_000); await giveTrip(w, "p2", "u3", NOW + 2 * HOUR + 10 * 60_000); await giveTrip(w, "p3", "u2", NOW + 2 * HOUR + 20 * 60_000);
  await finish(w, id);
  assert.deepEqual([walletOf(w, "u1"), walletOf(w, "u3"), walletOf(w, "u2"), walletOf(w, "u4")], [3400, 3400, 0, 0], "R$ 80 − 15% = R$ 68, dividido em dois");
  const b = assertBalanced(w, id); assert.deepEqual([b.heldCents, b.feeCents], [8000, 1200]);
});

await test("mesmo par: no máximo 3 desafios com valor por dia e 10 minutos entre um e outro (Revanche não burla)", async () => {
  const w = world(); money(w);
  await moneyDuel(w, "eco", { requestId: "k1" }, NOW);
  await raises(moneyDuel(w, "eco", { requestId: "k2" }, NOW + 5 * 60_000), /Aguarde \d+ minutos? para desafiar esta mesma pessoa/);
  await moneyDuel(w, "eco", { requestId: "k2" }, NOW + 11 * 60_000);
  await moneyDuel(w, "eco", { requestId: "k3" }, NOW + 22 * 60_000);
  await raises(moneyDuel(w, "eco", { requestId: "k4" }, NOW + 33 * 60_000), /Limite de 3 desafios com valor por dia/);
  await moneyDuel(w, "eco", { requestId: "k4", opponentIds: ["u3"] }, NOW + 34 * 60_000);
  await moneyDuel(w, "eco", { requestId: "k5" }, NOW + 25 * HOUR);
});

await test("proposta em desafio com valor: pode remarcar, mas não trocar participantes nem virar Faturamento", async () => {
  const w = world(); money(w); const id = (await moneyDuel(w, "eco")).competitionId as string;
  await raises(proposeChange(w.db as never, ctx("u1"), { competitionId: id, replace: [{ from: "u2", to: "u4" }] }, envAt(NOW + 60_000)), /não dá para trocar participantes/);
  await raises(proposeChange(w.db as never, ctx("u1"), { competitionId: id, terms: terms({ mode: "revenue", startsAtMs: NOW + 2 * HOUR, endsAtMs: NOW + 2 * HOUR + 40 * 60_000 }) }, envAt(NOW + 60_000)), /Mais viagens e Corrida/);
  await proposeChange(w.db as never, ctx("u1"), { competitionId: id, terms: terms({ startsAtMs: NOW + 3 * HOUR, endsAtMs: NOW + 3 * HOUR + 50 * 60_000 }) }, envAt(NOW + 60_000));
  assert.equal(comp(w, id).proposal.terms.endsAtMs - comp(w, id).proposal.terms.startsAtMs, 50 * 60_000);
});

await test("carteira: pagar com saldo grava gasto negativo, um pedido só gasta uma vez, e não dá para pagar sem saldo; devolver pagamento não usado volta ao saldo", async () => {
  const w = world(); money(w);
  await raises(createCompetitionPayment(w.db as never, ctx("u1"), { requestId: "w0", purpose: "stake", tierId: "eco", method: "wallet", acceptTerms: true }, envAt(NOW)), /Saldo insuficiente/);
  w.db.seed("competition_wallet_entries/seed1", { userId: "u1", competitionId: "x", kind: "prize", amountCents: 2500, state: "available", payoutId: null });
  const a = await createCompetitionPayment(w.db as never, ctx("u1"), { requestId: "w1", purpose: "stake", tierId: "eco", method: "wallet", acceptTerms: true }, envAt(NOW));
  assert.equal(a.state, "confirmed"); assert.equal(walletOf(w, "u1"), 1500);
  const same = await createCompetitionPayment(w.db as never, ctx("u1"), { requestId: "w1", purpose: "stake", tierId: "eco", method: "wallet", acceptTerms: true }, envAt(NOW + 1)); assert.equal(same.replayed, true); assert.equal(walletOf(w, "u1"), 1500);
  await refundCompetitionPayment(w.db as never, ctx("u1"), { paymentId: a.paymentId }, envAt(NOW + 2)); assert.equal(walletOf(w, "u1"), 2500);
  assert.equal((await refundCompetitionPayment(w.db as never, ctx("u1"), { paymentId: a.paymentId }, envAt(NOW + 3))).replayed, true); assert.equal(walletOf(w, "u1"), 2500);
  await raises(createCompetitionPayment(w.db as never, ctx("u1"), { requestId: "w2", purpose: "stake", tierId: "pro", method: "wallet", acceptTerms: true }, envAt(NOW + 4 * 60_000)).then(r => { assert.equal(r.state, "confirmed"); return createCompetitionPayment(w.db as never, ctx("u1"), { requestId: "w3", purpose: "stake", tierId: "pro", method: "wallet", acceptTerms: true }, envAt(NOW + 5 * 60_000)); }), /Saldo insuficiente/);
});

await test("Pix real: comprovante só do dono, duplicado é marcado, avisa TODOS os gestores Sênior, só a organização confirma e a confirmação libera a retenção", async () => {
  const w = world(); money(w);
  w.db.seed("users/org2", { name: "Organização 2", status: "active", role: "senior", roles: ["senior"] }); w.db.seed("users/org", { name: "Organização", status: "active", role: "senior", roles: ["senior"] });
  await saveCompetitionSettings(w.db as never, ctx("org", true), { passPriceCents: 1500, financeMode: "live" }, envAt(NOW));
  w.db.seed("competition_settings/pix_receiver", { type: "cnpj", key: "12345678000199", holder: "NVU Tecnologia", city: "São Paulo" }); w.db.seed("competition_settings/global", { ...read(w, "competition_settings/global"), pixReady: true, financeMode: "live" });
  const created = await createCompetitionPayment(w.db as never, ctx("u1"), { requestId: "px", purpose: "stake", tierId: "eco", acceptTerms: true }, envAt(NOW));
  assert.equal(created.environment, "live"); assert.equal(created.provider, "pix"); assert.match(String((created.pix as any).code), /^000201.*540510\.00/); assert.match(String((created.pix as any).reference), /^NVU[0-9A-F]{8}$/);
  await raises(confirmCompetitionPaymentSandbox(w.db as never, ctx("u1"), { paymentId: created.paymentId }, envAt(NOW)), /pagamento é real|real/);
  const proof = { paymentId: created.paymentId, storagePath: `competition_proofs/u1/${created.paymentId}.jpg`, sha256: "a".repeat(64) };
  await raises(submitCompetitionPaymentProof(w.db as never, ctx("u2"), proof, envAt(NOW + 1)), /enviado pelo aplicativo/);
  await raises(submitCompetitionPaymentProof(w.db as never, ctx("u2"), { ...proof, storagePath: `competition_proofs/u2/${created.paymentId}.jpg` }, envAt(NOW + 1)), /não foi encontrado/);
  await raises(submitCompetitionPaymentProof(w.db as never, ctx("u1"), { ...proof, storagePath: "competition_proofs/u2/x.jpg" }, envAt(NOW + 1)), /enviado pelo aplicativo/);
  await submitCompetitionPaymentProof(w.db as never, ctx("u1"), proof, envAt(NOW + 2));
  assert.equal(read(w, `competition_payments/${created.paymentId}`).state, "proof_sent");
  assert.deepEqual(rows(w, "notifications").filter(n => n.type === "COMPETITION_PAYMENT_PROOF").map(n => n.userId).sort(), ["org", "org2", "orgB"], "todos os gestores Sênior foram avisados");
  // segunda pessoa manda o MESMO arquivo: marcado como duplicado
  const other = await createCompetitionPayment(w.db as never, ctx("u3"), { requestId: "px2", purpose: "stake", tierId: "eco", acceptTerms: true }, envAt(NOW + 3));
  await submitCompetitionPaymentProof(w.db as never, ctx("u3"), { paymentId: other.paymentId, storagePath: `competition_proofs/u3/${other.paymentId}.jpg`, sha256: "a".repeat(64) }, envAt(NOW + 4));
  assert.equal(read(w, `competition_payments/${other.paymentId}`).checks.duplicateHash, true);
  // enquanto o Pix não é conferido, o pagamento não retém nada
  await raises(createChallenge(w.db as never, ctx("u1"), { requestId: "early", modality: "duel", opponentIds: ["u2"], terms: SHORT(), money: { tierId: "eco", paymentId: created.paymentId } }, envAt(NOW + 5)), /PAYMENT_PENDING/);
  await raises(reviewCompetitionPayment(w.db as never, ctx("u1"), { paymentId: created.paymentId, decision: "confirm" }, envAt(NOW + 6)), /Só a organização/);
  await reviewCompetitionPayment(w.db as never, ctx("org", true), { paymentId: created.paymentId, decision: "confirm" }, envAt(NOW + 7));
  assert.equal(read(w, `competition_payments/${created.paymentId}`).state, "confirmed");
  assert.equal(rows(w, "notifications").filter(n => n.type === "COMPETITION_PAYMENT_CONFIRMED" && n.userId === "u1").length, 1);
  assert.equal((await reviewCompetitionPayment(w.db as never, ctx("org", true), { paymentId: created.paymentId, decision: "confirm" }, envAt(NOW + 8))).replayed, true);
  await raises(reviewCompetitionPayment(w.db as never, ctx("org", true), { paymentId: other.paymentId, decision: "reject" }, envAt(NOW + 9)), /motivo/);
  await reviewCompetitionPayment(w.db as never, ctx("org", true), { paymentId: other.paymentId, decision: "reject", reason: "Comprovante repetido" }, envAt(NOW + 9));
  assert.equal(read(w, `competition_payments/${other.paymentId}`).state, "rejected");
  await createChallenge(w.db as never, ctx("u1"), { requestId: "ok", modality: "duel", opponentIds: ["u2"], terms: SHORT(), money: { tierId: "eco", paymentId: created.paymentId } }, envAt(NOW + 10));
  assert.equal(rows(w, "competition_audit").filter(a => a.type.startsWith("payment_")).length, 2, "cada conferência fica na auditoria");
  const third = await createCompetitionPayment(w.db as never, ctx("u3"), { requestId: "px3", purpose: "stake", tierId: "eco", acceptTerms: true }, envAt(NOW + 11));
  await cancelCompetitionPayment(w.db as never, ctx("u3"), { paymentId: third.paymentId }, envAt(NOW + 12)); assert.equal(read(w, `competition_payments/${third.paymentId}`).state, "canceled");
});

await test("saque: mínimo R$ 20,00, avisa todos os gestores Sênior; pago em Pix real exige o código da transação; falha devolve o saldo e avisa", async () => {
  const w = world(); money(w);
  w.db.seed("users/org2", { name: "Organização 2", status: "active", role: "senior", roles: ["senior"] }); w.db.seed("users/org", { name: "Organização", status: "active", role: "senior", roles: ["senior"] });
  w.db.seed("rewardPayees/u1", { userId: "u1", pixType: "email", pixKey: "ana@exemplo.com" });
  w.db.seed("competition_wallet_entries/q1", { userId: "u1", competitionId: "c", kind: "prize", amountCents: 1999, state: "available", payoutId: null });
  await raises(requestPayout(w.db as never, ctx("u1"), {}, envAt(NOW)), /pelo menos R\$ 20,00/);
  w.db.seed("competition_wallet_entries/q2", { userId: "u1", competitionId: "c", kind: "prize", amountCents: 1, state: "available", payoutId: null });
  const req = await requestPayout(w.db as never, ctx("u1"), {}, envAt(NOW)); assert.equal(req.amountCents, 2000);
  assert.deepEqual(rows(w, "notifications").filter(n => n.type === "COMPETITION_PAYOUT_REQUESTED").map(n => n.userId).sort(), ["org", "org2", "orgB"]);
  await requestPayout(w.db as never, ctx("u1"), {}, envAt(NOW + 1)); assert.equal(rows(w, "notifications").filter(n => n.type === "COMPETITION_PAYOUT_REQUESTED").length, 3, "repetir o pedido não avisa de novo");
  // Pix real manual
  const live = { ...read(w, `competition_payouts/${req.payoutId}`), environment: "live" }; w.db.seed(`competition_payouts/${req.payoutId}`, live);
  await raises(settlePayout(w.db as never, ctx("org", true), { payoutId: req.payoutId, decision: "paid" }, envAt(NOW + 2)), /código da transação/);
  await settlePayout(w.db as never, ctx("org", true), { payoutId: req.payoutId, decision: "paid", reference: "E12345678202612051200abcdef" }, envAt(NOW + 3));
  assert.equal(read(w, `competition_payouts/${req.payoutId}`).reference, "E12345678202612051200abcdef"); assert.equal(walletOf(w, "u1", ["paid"]), 2000);
  assert.equal((await settlePayout(w.db as never, ctx("org2", true), { payoutId: req.payoutId, decision: "paid", reference: "E12345678202612051200abcdef" }, envAt(NOW + 4))).replayed, true, "dois gestores: só um paga");
  assert.equal(rows(w, "notifications").filter(n => n.type === "COMPETITION_PAYOUT_PAID" && n.userId === "u1").length, 1);
  assert.ok(rows(w, "competition_audit").some(a => a.type === "payout_paid"));
});

await test("parâmetros: só a organização salva, tudo é validado e fica na auditoria; mudar o valor do nível não altera disputa em andamento", async () => {
  const w = world();
  await raises(saveMoneySettings(w.db as never, ctx("u1"), { enabled: true }, envAt(NOW)), /Só a organização/);
  await saveMoneySettings(w.db as never, ctx("org", true), { enabled: true, desafio: { tiers: [{ id: "eco", label: "Econômico", stakeCents: 1000 }], feeBps: 1500, durationsMin: [40] } }, envAt(NOW));
  const id = (await moneyDuel(w, "eco")).competitionId as string;
  await saveMoneySettings(w.db as never, ctx("org", true), { enabled: true, desafio: { tiers: [{ id: "eco", label: "Econômico", stakeCents: 5000 }], feeBps: 3000, durationsMin: [40] } }, envAt(NOW + 1));
  assert.deepEqual([comp(w, id).money.stakeCents, comp(w, id).money.feeBps], [1000, 1500], "a disputa guarda os valores de quando nasceu");
  await acceptWithPayment(w, id, "u2", "eco").then(() => assert.fail("o nível mudou para R$ 50: o pagamento de R$ 10 não vale mais"), () => undefined);
  assert.equal(rows(w, "competition_audit").filter(a => a.type === "money_settings").length, 2);
  await raises(saveMoneySettings(w.db as never, ctx("org", true), { evento: { brackets: [{ from: 5, to: 9, shares: [60, 30] }] } }, envAt(NOW + 2)), /somar 100%/);
});

await test("fuzz do livro-razão: 300 desafios aleatórios (aceite, recusa, cancelamento, expiração, empate, vitória, contestação) — retido = prêmio + devolução + taxa em TODOS", async () => {
  let seed = 20261205; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  let paidTotal = 0, feeTotal = 0, refundedTotal = 0, heldTotal = 0;
  for (let n = 0; n < 300; n++) {
    const w = world(); money(w); const tier = ["eco", "mid", "pro"][Math.floor(rnd() * 3)]; const stake = { eco: 1000, mid: 1500, pro: 2000 }[tier]!;
    const id = (await moneyDuel(w, tier)).competitionId as string; const path = rnd();
    if (path < 0.15) await respondToChallenge(w.db as never, ctx("u2"), { competitionId: id, decision: "decline" }, envAt(NOW + 60_000));
    else if (path < 0.25) await advanceCompetition(w.db as never, id, envAt(NOW + 2 * HOUR + 1));
    else {
      await acceptWithPayment(w, id, "u2", tier);
      if (path < 0.35) await cancelCompetition(w.db as never, ctx("u1"), { competitionId: id }, envAt(NOW + 20 * 60_000));
      else if (path < 0.45) { await confirmPresence(w.db as never, ctx("u1"), { competitionId: id, vehicleId: "vA1" }, envAt(NOW + 20 * 60_000)); await advanceCompetition(w.db as never, id, envAt(NOW + 2 * HOUR + 16 * 60_000)); }
      else {
        await confirmPresence(w.db as never, ctx("u1"), { competitionId: id, vehicleId: "vA1" }, envAt(NOW + 20 * 60_000)); await confirmPresence(w.db as never, ctx("u2"), { competitionId: id, vehicleId: "vB1" }, envAt(NOW + 30 * 60_000));
        await advanceCompetition(w.db as never, id, envAt(NOW + 2 * HOUR));
        const a = Math.floor(rnd() * 4), b = Math.floor(rnd() * 4);
        for (let i = 0; i < a; i++) await giveTrip(w, `fa${i}`, "u1", NOW + 2 * HOUR + 2 * 60_000 + i * 60_000); for (let i = 0; i < b; i++) await giveTrip(w, `fb${i}`, "u2", NOW + 2 * HOUR + 25 * 60_000 + i * 60_000);
        await closeCompetition(w.db as never, envAt(END + 60_000), id);
        if (rnd() < 0.3) { await contestResult(w.db as never, ctx("u2"), { competitionId: id, reason: "Contestando o resultado final" }, envAt(END + 2 * HOUR)); const after = END + 26 * HOUR; await moveToReview(w.db as never, envAt(after), id); await resolveContest(w.db as never, ctx("org", true), { competitionId: id, contestId: comp(w, id).result.contests[0].id, decision: "dismiss" }, envAt(after + 1)); await homologate(w.db as never, ctx("org", true), { competitionId: id }, envAt(after + 2)); }
        else { const after = END + 60_000 + 25 * HOUR; await moveToReview(w.db as never, envAt(after), id); await homologate(w.db as never, ctx("org", true), { competitionId: id }, envAt(after + 1)); }
        assert.equal(comp(w, id).status, "completed");
      }
    }
    const b = ledgerBalance(ledgerOf(w, id)); assert.equal(b.balanced, true, `desafio ${n} (${tier}, caminho ${path.toFixed(2)}): ${JSON.stringify(b)}`);
    const status = comp(w, id).status;
    if (["declined", "expired", "cancelled"].includes(status)) assert.equal(b.feeCents, 0, "sem disputa, sem taxa");
    if (status === "completed") { assert.equal(b.heldCents, stake * 2); assert.ok(b.feeCents === 0 || b.feeCents === Math.round(stake * 2 * 0.15)); }
    const wallet = rows(w, "competition_wallet_entries").filter(e => e.competitionId === id).reduce((s, e) => s + e.amountCents, 0); assert.equal(wallet, b.prizeCents + b.refundCents, "a carteira recebeu exatamente prêmio + devolução");
    for (const e of rows(w, "competition_wallet_entries")) assert.ok(e.amountCents > 0 && e.state === "available");
    paidTotal += b.prizeCents; feeTotal += b.feeCents; refundedTotal += b.refundCents; heldTotal += b.heldCents;
  }
  assert.equal(heldTotal, paidTotal + feeTotal + refundedTotal, "somando as 300 competições a conta fecha");
  assert.ok(paidTotal > 0 && refundedTotal > 0 && feeTotal > 0, "os caminhos de prêmio, devolução e taxa foram todos exercitados");
});

// ───────────────────────── Eventos com pote ─────────────────────────
const EV_START = NOW + 3 * HOUR, EV_END = NOW + 5 * HOUR;
/** `n` motoristas extras (d1…dn) da empresa A, cada um com seu veículo — para encher um evento de até 20 inscritos. */
function seedDrivers(w: W, n: number) {
  for (let i = 1; i <= n; i++) {
    w.db.seed(`users/d${i}`, { name: `Motorista ${i}`, status: "active", role: "driver", companyId: "A" }); w.db.seed(`companyMembers/d${i}_A`, { userId: `d${i}`, companyId: "A", roles: ["driver"], role: "driver", status: "active" });
    w.db.seed(`public_users/d${i}`, { name: `Motorista ${i}`, profilePhotoURL: `https://x/d${i}.jpg`, companyId: "A", status: "active" });
    w.db.seed(`veiculos/vd${i}`, { companyId: "A", name: `Caminhão d${i}`, plate: `PD-${i}`, paintCode: "P1", status: "available" });
  }
}
const org = ctx("org", true);
async function potEvent(w: W, over: Record<string, unknown> = {}, publish = true) {
  const saved = await saveOfficialEvent(w.db as never, org, { requestId: `ev-${++requestCounter}`, mode: "pot", title: "Arena do Pote", simulatorId: "sim1", entryCents: 1000, terms: terms({ startsAtMs: EV_START, endsAtMs: EV_END }), ...over }, envAt(NOW));
  if (publish) await publishOfficialEvent(w.db as never, org, { eventId: saved.eventId }, envAt(NOW + 1));
  return saved.eventId as string;
}
async function payEntry(w: W, uid: string, entryCents = 1000, at = NOW + 60_000) {
  const created = await createCompetitionPayment(w.db as never, ctx(uid), { requestId: `en-${++requestCounter}`, purpose: "event_entry", entryCents, method: "pix", acceptTerms: true }, envAt(at));
  await confirmCompetitionPaymentSandbox(w.db as never, ctx(uid), { paymentId: created.paymentId }, envAt(at)); return created.paymentId as string;
}
const join = async (w: W, id: string, uid: string, entryCents = 1000, at = NOW + 60_000) => joinEvent(w.db as never, ctx(uid), { competitionId: id, paymentId: await payEntry(w, uid, entryCents, at) }, envAt(at));
/** Evento com `n` inscritos pagos (d1…dn). */
async function filledEvent(w: W, n: number, entryCents = 1000) {
  seedDrivers(w, Math.max(n, 20)); money(w, { limites: { dailyCents: 1_000_000 } });
  const id = await potEvent(w, { entryCents });
  for (let i = 1; i <= n; i++) await join(w, id, `d${i}`, entryCents, NOW + 60_000 + i * 1000);
  return id;
}
const present = async (w: W, id: string, uids: string[], at = NOW + 2 * HOUR) => { for (const uid of uids) await confirmPresence(w.db as never, ctx(uid), { competitionId: id, vehicleId: `v${uid}` }, envAt(at)); };
const tripAt = (w: W, tid: string, uid: string, at: number) => applyTripWrite(w.db as never, envAt(at + 60_000), tid, putTrip(w, tid, { driverId: uid, companyId: "A", vehicleId: `v${uid}`, completedAt: at }));
/** Encerra, espera a janela de contestação e homologa. */
async function closeEvent(w: W, id: string) {
  assert.equal((await closeCompetition(w.db as never, envAt(EV_END + 60_000), id)).status, "preliminary");
  const later = EV_END + 60_000 + 25 * HOUR; await moveToReview(w.db as never, envAt(later), id); await homologate(w.db as never, org, { competitionId: id }, envAt(later + 1));
}

await test("evento com pote: só a organização cria; vagas e inscrição vêm dos Parâmetros; publicar grava taxa/faixas/mínimo e depois não edita", async () => {
  const w = world(); money(w);
  const base = { requestId: "e1", mode: "pot", title: "Arena do Pote", simulatorId: "sim1", entryCents: 1000, terms: terms({ startsAtMs: EV_START, endsAtMs: EV_END }) };
  await raises(saveOfficialEvent(w.db as never, ctx("u1"), base, envAt(NOW)), /Só a organização/);
  await raises(saveOfficialEvent(w.db as never, org, { ...base, entryCents: 1234 }, envAt(NOW)), /valores de inscrição permitidos/);
  await raises(saveOfficialEvent(w.db as never, org, { ...base, capacity: 21 }, envAt(NOW)), /de 5 a 20 vagas/);
  await raises(saveOfficialEvent(w.db as never, org, { ...base, capacity: 4 }, envAt(NOW)), /de 5 a 20 vagas/);
  await raises(saveOfficialEvent(w.db as never, org, { ...base, terms: terms({ mode: "revenue", startsAtMs: EV_START, endsAtMs: EV_END }) }, envAt(NOW)), /Mais viagens e Corrida/);
  const draft = await saveOfficialEvent(w.db as never, org, base, envAt(NOW)); assert.equal(comp(w, draft.eventId).event.capacity, 20); assert.equal(comp(w, draft.eventId).money, undefined, "rascunho ainda não tem valores gravados");
  const off = world(); await raises(publishOfficialEvent(off.db as never, org, { eventId: (await saveOfficialEvent(off.db as never, org, base, envAt(NOW))).eventId }, envAt(NOW + 1)), /Ligue o dinheiro/);
  await publishOfficialEvent(w.db as never, org, { eventId: draft.eventId }, envAt(NOW + 1));
  const c = comp(w, draft.eventId); assert.equal(c.status, "invited"); assert.deepEqual([c.money.kind, c.money.entryCents, c.money.feeBps, c.money.minParticipants, c.money.capacity], ["event", 1000, 2500, 5, 20]); assert.equal(c.money.brackets.length, 3);
  await raises(saveOfficialEvent(w.db as never, org, { ...base, eventId: draft.eventId, title: "Outro" }, envAt(NOW + 2)), /já foi publicado/);
  await saveMoneySettings(w.db as never, org, { enabled: true, evento: { feeBps: 4000 } }, envAt(NOW + 3)); assert.equal(comp(w, draft.eventId).money.feeBps, 2500, "o evento publicado guarda a taxa de quando nasceu");
});

await test("inscrição paga: exige o pagamento exato da inscrição, retém o valor, confirma no 5º inscrito, aceita até 20 e recusa o 21º; sair devolve", async () => {
  const w = world(); seedDrivers(w, 22); money(w, { limites: { dailyCents: 1_000_000 } }); const id = await potEvent(w);
  await raises(joinEvent(w.db as never, ctx("d1"), { competitionId: id }, envAt(NOW + 60_000)), /PAYMENT_REQUIRED/);
  const wrong = await payEntry(w, "d1", 1500); await raises(joinEvent(w.db as never, ctx("d1"), { competitionId: id, paymentId: wrong }, envAt(NOW + 60_000)), /valor do pagamento/);
  const stake = await pay(w, "d1", "eco"); await raises(joinEvent(w.db as never, ctx("d1"), { competitionId: id, paymentId: stake }, envAt(NOW + 60_000)), /não é para este tipo/);
  for (let i = 1; i <= 4; i++) await join(w, id, `d${i}`);
  assert.equal(comp(w, id).status, "invited"); assert.deepEqual(comp(w, id).passes, {}, "sem passe");
  assert.equal((await join(w, id, "d5")).status, "confirmed"); assert.equal(rows(w, "notifications").filter(n => n.type === "COMPETITION_CONFIRMED" && n.userId === "d1").length, 1);
  for (let i = 6; i <= 20; i++) await join(w, id, `d${i}`);
  assert.equal(comp(w, id).participantIds.length, 20); await raises(join(w, id, "d21"), /todas as vagas/);
  assert.equal(ledgerOf(w, id).filter(l => l.type === "hold").length, 20);
  assert.equal((await join(w, id, "d1")).replayed, true, "inscrever de novo não retém outro pagamento"); assert.equal(ledgerOf(w, id).length, 20);
  await leaveEvent(w.db as never, ctx("d20"), { competitionId: id }, envAt(NOW + 2 * HOUR)); assert.equal(walletOf(w, "d20"), 1000); assert.equal(comp(w, id).participantIds.length, 19); assert.equal(comp(w, id).status, "confirmed");
  for (let i = 19; i >= 15; i--) await leaveEvent(w.db as never, ctx(`d${i}`), { competitionId: id }, envAt(NOW + 2 * HOUR));
  for (let i = 14; i >= 5; i--) await leaveEvent(w.db as never, ctx(`d${i}`), { competitionId: id }, envAt(NOW + 2 * HOUR)); assert.equal(comp(w, id).status, "invited", "abaixo do mínimo volta a abrir");
  await leaveEvent(w.db as never, ctx("d1"), { competitionId: id }, envAt(NOW + 2 * HOUR));
  assert.equal((await leaveEvent(w.db as never, ctx("d1"), { competitionId: id }, envAt(NOW + 2 * HOUR))).replayed, true); assert.equal(walletOf(w, "d1"), 1000, "sair de novo não devolve duas vezes");
  await join(w, id, "d1", 1000, NOW + 2 * HOUR); assert.equal(comp(w, id).money.holds.d1.state, "held", "quem saiu pode voltar com um novo pagamento");
  await raises(join(w, id, "d21", 1000, EV_START + 1), /encerraram/);
});

await test("evento abaixo do mínimo no horário: cancela e devolve 100% a todos, sem taxa", async () => {
  const w = world(); const id = await filledEvent(w, 4, 1500);
  assert.equal(await advanceCompetition(w.db as never, id, envAt(EV_START + 1)), "cancelled"); assert.equal(comp(w, id).closedReason, "below_minimum");
  for (let i = 1; i <= 4; i++) assert.equal(walletOf(w, `d${i}`), 1500);
  const b = assertBalanced(w, id); assert.deepEqual([b.heldCents, b.refundCents, b.feeCents], [6000, 6000, 0]);
  assert.equal(rows(w, "notifications").filter(n => n.type === "COMPETITION_CANCELLED" && n.userId === "d1").length, 1);
});

await test("a organização cancela o evento com pote antes do início: todas as inscrições voltam", async () => {
  const w = world(); const id = await filledEvent(w, 6, 2000);
  await cancelOfficialEvent(w.db as never, org, { competitionId: id }, envAt(NOW + HOUR)); assert.equal(comp(w, id).status, "cancelled");
  for (let i = 1; i <= 6; i++) assert.equal(walletOf(w, `d${i}`), 2000); assert.equal(assertBalanced(w, id).feeCents, 0);
});

await test("presença: com todos presentes começa; quem não confirma sai com devolução depois da tolerância; abaixo do mínimo presente cancela", async () => {
  const w = world(); const id = await filledEvent(w, 7);
  await present(w, id, ["d1", "d2", "d3", "d4", "d5", "d6"]);
  await advanceCompetition(w.db as never, id, envAt(EV_START + 60_000)); assert.equal(comp(w, id).status, "confirmed", "espera a tolerância");
  assert.equal(await advanceCompetition(w.db as never, id, envAt(EV_START + 16 * 60_000)), "live");
  assert.deepEqual(comp(w, id).participantIds.sort(), ["d1", "d2", "d3", "d4", "d5", "d6"]); assert.equal(walletOf(w, "d7"), 1000, "quem faltou foi devolvido"); assert.equal(comp(w, id).money.holds.d7.state, "refunded");
  assert.deepEqual(rows(w, "competition_ledger", "competitionId", id).filter(l => l.type === "refund").map(l => l.userId), ["d7"]);
  const w2 = world(); const id2 = await filledEvent(w2, 6); await present(w2, id2, ["d1", "d2", "d3", "d4", "d5", "d6"]);
  assert.equal(await advanceCompetition(w2.db as never, id2, envAt(EV_START + 1)), "live", "todos presentes: começa na hora");
  const w3 = world(); const id3 = await filledEvent(w3, 6); await present(w3, id3, ["d1", "d2", "d3", "d4"]);
  assert.equal(await advanceCompetition(w3.db as never, id3, envAt(EV_START + 16 * 60_000)), "cancelled"); assert.equal(comp(w3, id3).closedReason, "presence_missing");
  for (let i = 1; i <= 6; i++) assert.equal(walletOf(w3, `d${i}`), 1000); assertBalanced(w3, id3);
});

await test("as 9 linhas do plano de negócio de ponta a ponta: 5, 10 e 15+ inscritos × R$ 10/15/20 — prêmios, taxa de 25% e todo premiado recebe mais do que pagou", async () => {
  const table: Record<string, number[]> = { "5:1000": [2438, 1312], "5:1500": [3657, 1968], "5:2000": [4875, 2625], "10:1000": [3750, 2250, 1500], "10:1500": [5625, 3375, 2250], "10:2000": [7500, 4500, 3000] };
  for (const [key, expected] of Object.entries(table)) {
    const [n, entry] = key.split(":").map(Number); const w = world(); const id = await filledEvent(w, n, entry);
    const ids = Array.from({ length: n }, (_, i) => `d${i + 1}`); await present(w, id, ids); await advanceCompetition(w.db as never, id, envAt(EV_START + 1)); assert.equal(comp(w, id).status, "live");
    for (let i = 0; i < n; i++) for (let t = 0; t < n - i; t++) await tripAt(w, `t${i}_${t}`, ids[i], EV_START + 5 * 60_000 + (i * 10 + t) * 1000);
    await closeEvent(w, id);
    const got = ids.map(uid => walletOf(w, uid)).filter(x => x > 0).sort((a, b) => b - a);
    assert.deepEqual(got, expected, `${n} inscritos × ${entry}`);
    for (const uid of ids) { const won = walletOf(w, uid); if (won > 0) assert.ok(won > entry, `${uid} recebeu ${won} pagando ${entry}`); }
    const b = assertBalanced(w, id); assert.equal(b.heldCents, entry * n); assert.equal(b.prizeCents + b.feeCents, entry * n);
    assert.equal(b.feeCents, Math.floor((entry * n * 2500 + 5000) / 10_000), "taxa de 25%");
  }
});

await test("20 inscritos: 5 premiados 35/25/18/12/10; empate dividido; evento sem nenhuma viagem válida devolve tudo", async () => {
  const w = world(); const id = await filledEvent(w, 20, 2000); const ids = Array.from({ length: 20 }, (_, i) => `d${i + 1}`); await present(w, id, ids); await advanceCompetition(w.db as never, id, envAt(EV_START + 1));
  // d1 e d2 empatam em 1º (3 viagens); d3 3º…; o resto com menos viagens e sem premiação
  const plan: Record<string, number> = { d1: 3, d2: 3, d3: 2, d4: 2, d5: 1 };
  for (const [uid, count] of Object.entries(plan)) for (let t = 0; t < count; t++) await tripAt(w, `z${uid}${t}`, uid, EV_START + 5 * 60_000 + t * 60_000 + Number(uid.slice(1)));
  await closeEvent(w, id);
  const pot = 40_000 - 10_000;   // 20 × R$ 20 = R$ 400,00; taxa R$ 100,00; pote R$ 300,00
  assert.equal(assertBalanced(w, id).feeCents, 10_000);
  const total = ids.reduce((s, uid) => s + walletOf(w, uid), 0); assert.equal(total, pot, "todo o pote foi distribuído, sem sobra nem falta");
  assert.equal(walletOf(w, "d1") + walletOf(w, "d2"), Math.floor(pot * 0.35) + Math.floor(pot * 0.25) + (pot - [0.35, 0.25, 0.18, 0.12, 0.10].reduce((s, x) => s + Math.floor(pot * x), 0)), "empate em 1º divide as cotas de 1º e 2º (e a sobra vai ao 1º)");
  assert.ok(walletOf(w, "d6") === 0 && walletOf(w, "d20") === 0);
  const w2 = world(); const id2 = await filledEvent(w2, 5, 1000); const ids2 = ["d1", "d2", "d3", "d4", "d5"]; await present(w2, id2, ids2); await advanceCompetition(w2.db as never, id2, envAt(EV_START + 1)); await closeEvent(w2, id2);
  for (const uid of ids2) assert.equal(walletOf(w2, uid), 1000, "ninguém pontuou: devolve a inscrição"); assert.equal(assertBalanced(w2, id2).feeCents, 0);
});

await test("fuzz de eventos: 120 eventos aleatórios (inscritos, saídas, faltas, empates, cancelamento) — retido = prêmio + devolução + taxa em todos e prêmio sempre maior que a inscrição", async () => {
  let seed = 77031205; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  let held = 0, out = 0, fees = 0;
  for (let n = 0; n < 120; n++) {
    const w = world(); seedDrivers(w, 20); money(w, { limites: { dailyCents: 1_000_000 } });
    const entry = [1000, 1500, 2000][Math.floor(rnd() * 3)], count = 2 + Math.floor(rnd() * 19), id = await potEvent(w, { entryCents: entry });
    for (let i = 1; i <= count; i++) await join(w, id, `d${i}`, entry, NOW + 60_000 + i * 1000);
    let ids = Array.from({ length: count }, (_, i) => `d${i + 1}`);
    if (rnd() < 0.3 && ids.length > 1) { const leaver = ids.pop()!; await leaveEvent(w.db as never, ctx(leaver), { competitionId: id }, envAt(NOW + 2 * HOUR)); }
    if (rnd() < 0.1) { await cancelOfficialEvent(w.db as never, org, { competitionId: id }, envAt(NOW + 2 * HOUR)); }
    else {
      const showing = ids.filter(() => rnd() > 0.15); if (comp(w, id).status === "confirmed") await present(w, id, showing, NOW + 2 * HOUR);
      await advanceCompetition(w.db as never, id, envAt(EV_START + 16 * 60_000));
      if (comp(w, id).status === "live") {
        const live = comp(w, id).participantIds as string[];
        for (const uid of live) { const k = Math.floor(rnd() * 4); for (let t = 0; t < k; t++) await tripAt(w, `f${uid}${t}`, uid, EV_START + 20 * 60_000 + t * 60_000 + Number(uid.slice(1))); }
        await closeEvent(w, id); assert.equal(comp(w, id).status, "completed");
        for (const uid of live) { const won = walletOf(w, uid); if (won > 0 && won !== entry) assert.ok(won > entry, `${uid}: recebeu ${won} pagando ${entry} (${live.length} inscritos)`); }
      }
    }
    const b = ledgerBalance(ledgerOf(w, id)); assert.equal(b.balanced, true, `evento ${n}: ${JSON.stringify(b)}`); assert.equal(b.custodyCents, 0, `evento ${n} terminou com custódia ${b.custodyCents}`);
    const wallet = rows(w, "competition_wallet_entries").filter(e => e.competitionId === id).reduce((s, e) => s + e.amountCents, 0); assert.equal(wallet, b.prizeCents + b.refundCents);
    held += b.heldCents; out += b.prizeCents + b.refundCents; fees += b.feeCents;
  }
  assert.equal(held, out + fees); assert.ok(fees > 0, "houve eventos com taxa");
});

console.log(`\n${checks} verificações do fluxo de dinheiro da Arena passaram (banco simulado; emulador do Firestore não executado).`);
