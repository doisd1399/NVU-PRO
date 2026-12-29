// 1.0.712: situação de prazo nas listas de Carteira e Parcerias (aguardando, dentro do prazo, vencida, concluída no prazo ou fora do prazo).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deadlineStatus } from "../src/lib/deadlineStatus";
import { campaignExecution, campaignGroup, campaignState, normalizeCampaign, normalizeOffer, rewardOfferDeadline } from "../src/lib/rewards";
import { normalizePartnership, partnershipDeadline } from "../src/lib/partnerships";
import { rewardOfferEarnings, rewardOfferOperation, rewardOfferStatus, rewardOperationGroup } from "../src/lib/rewardOperation";

const NOW = Date.parse("2026-10-20T12:00:00Z"), DAY = 86_400_000;
let passed = 0;
const test = (name: string, run: () => void) => { run(); passed++; console.log("PASS", name); };

test("regra base: aguardando, no prazo, vencida, concluída no prazo e fora do prazo", () => {
  assert.equal(deadlineStatus({ waiting: true, done: false, deadlineMs: NOW - DAY }, NOW), "waiting");
  assert.equal(deadlineStatus({ done: false, deadlineMs: NOW + DAY }, NOW), "on_time");
  assert.equal(deadlineStatus({ done: false, deadlineMs: 0 }, NOW), "on_time", "sem prazo não vence");
  assert.equal(deadlineStatus({ done: false, deadlineMs: NOW - 1 }, NOW), "overdue");
  assert.equal(deadlineStatus({ done: true, deadlineMs: NOW, finishedAtMs: NOW - 1 }, NOW), "done_on_time");
  assert.equal(deadlineStatus({ done: true, deadlineMs: NOW, finishedAtMs: NOW + 1 }, NOW + 2), "done_late");
  assert.equal(deadlineStatus({ done: true, deadlineMs: NOW, finishedAtMs: NOW + 1, late: false }, NOW), "done_on_time", "o atraso gravado pelo servidor vale");
});

test("Carteira: cada motorista da operação", () => {
  const base = { campaignId: "c", status: "accepted", maxTripsPerDriver: 10 };
  assert.equal(rewardOfferDeadline(normalizeOffer("a", { ...base, status: "pending" }), NOW), "waiting");
  assert.equal(rewardOfferDeadline(normalizeOffer("b", { ...base, status: "declined" }), NOW), null);
  assert.equal(rewardOfferDeadline(normalizeOffer("c", { ...base, status: "cancelled" }), NOW), null);
  assert.equal(rewardOfferDeadline(normalizeOffer("d", { ...base, trips: 4, deadlineMs: NOW + DAY }), NOW), "on_time");
  assert.equal(rewardOfferDeadline(normalizeOffer("e", { ...base, trips: 4, deadlineMs: NOW - DAY }), NOW), "overdue", "prazo passou e o servidor ainda não recalculou");
  assert.equal(rewardOfferDeadline(normalizeOffer("f", { ...base, trips: 7, expired: true, deadlineMs: NOW - DAY }), NOW), "overdue");
  assert.equal(rewardOfferDeadline(normalizeOffer("g", { ...base, trips: 10, totalCents: 1000, deadlineMs: NOW + DAY, completedAtMs: NOW - DAY }), NOW), "done_on_time");
  assert.equal(rewardOfferDeadline(normalizeOffer("h", { ...base, trips: 10, totalCents: 1000, deadlineMs: NOW - 2 * DAY, completedAtMs: NOW - DAY }), NOW), "done_late");
  assert.equal(rewardOfferDeadline(normalizeOffer("i", { ...base, trips: 10, goalMissed: true, deadlineMs: NOW + DAY, completedAtMs: NOW - DAY }), NOW), "done_on_time", "meta não atingida conta como concluída (o rótulo da meta é mostrado à parte)");
});

test("Carteira: grupos da lista por situação da operação", () => {
  const c = (raw: Record<string, unknown>) => campaignGroup(campaignState(normalizeCampaign("x", raw), NOW));
  assert.equal(c({ status: "active", startMs: NOW - DAY, endMs: NOW + DAY }), "running");
  assert.equal(c({ status: "active", startMs: NOW - DAY, endMs: NOW + DAY, capped: true }), "running", "teto atingido continua em andamento");
  assert.equal(c({ status: "active", startMs: NOW + DAY, endMs: NOW + 2 * DAY }), "waiting");
  assert.equal(c({ status: "active", startMs: NOW - 3 * DAY, endMs: NOW - DAY }), "done");
  assert.equal(c({ status: "cancelled", startMs: NOW - DAY, endMs: NOW + DAY }), "cancelled");
});

test("Parcerias: oferta, designação, andamento e conclusão", () => {
  const p = (raw: Record<string, unknown>) => partnershipDeadline(normalizePartnership("p", { contractorCompanyId: "a", executorCompanyId: "b", totalTrips: 10, ...raw }), NOW);
  assert.equal(p({ status: "pending" }), "waiting");
  assert.equal(p({ status: "accepted" }), "waiting", "aceita sem motorista designado");
  assert.equal(p({ status: "declined" }), null);
  assert.equal(p({ status: "cancelled" }), null);
  assert.equal(p({ status: "active", jobId: "j", deadlineMs: NOW + DAY }), "on_time");
  assert.equal(p({ status: "active", jobId: "j", deadlineMs: NOW - DAY }), "overdue");
  assert.equal(p({ status: "completed", jobId: "j", deadlineMs: NOW - DAY, completedAtMs: NOW - 2 * DAY }), "done_on_time");
  assert.equal(p({ status: "completed", jobId: "j", deadlineMs: NOW - 2 * DAY, completedAtMs: NOW - DAY }), "done_late");
  assert.equal(p({ status: "completed", jobId: "j", deadlineMs: NOW - 2 * DAY, completedAtMs: NOW - DAY, agreedAmountCents: 1000,
    settlement: { agreedCents: 1000, late: true, penaltyPercent: 25, discountCents: 250, finalCents: 750, deadlineMs: NOW - 2 * DAY, completedAtMs: NOW - DAY } }), "done_late");
});

test("status da execução da operação (não das viagens) e card de investimento sem status", () => {
  const camp = (extra: any = {}) => ({ status: "active", startMs: NOW - DAY, endMs: NOW + 5 * DAY, capped: false, ...extra }) as any;
  const offer = (extra: any) => ({ status: "accepted", expired: false, goalMissed: false, deadlineMs: NOW + DAY, completedAtMs: 0, trips: 0, maxTripsPerDriver: 3, totalCents: 0, ...extra }) as any;
  assert.equal(campaignExecution(camp({ startMs: NOW + DAY }), [], NOW), "waiting", "operação que ainda não começou");
  assert.equal(campaignExecution(camp(), [offer({ status: "pending" })], NOW), "waiting", "sem motorista executando ainda");
  assert.equal(campaignExecution(camp(), [offer({ trips: 1 }), offer({ trips: 3, completedAtMs: NOW - 1 })], NOW), "on_time");
  assert.equal(campaignExecution(camp(), [offer({ trips: 1 }), offer({ expired: true })], NOW), "overdue", "um motorista perdeu o prazo");
  assert.equal(campaignExecution(camp({ endMs: NOW - 1 }), [offer({ trips: 3, completedAtMs: NOW - DAY, deadlineMs: NOW })], NOW), "done_on_time");
  assert.equal(campaignExecution(camp({ endMs: NOW - 1 }), [offer({ trips: 3, completedAtMs: NOW - DAY, deadlineMs: NOW - 2 * DAY })], NOW), "done_late");
  assert.equal(campaignExecution(camp({ status: "cancelled" }), [offer({ trips: 1 })], NOW), null);
  const rewards = readFileSync("src/pages/admin/Rewards.tsx", "utf8");
  const invest = rewards.slice(rewards.indexOf('className="nvu-central-section b2p-sec b2p-invest"'), rewards.indexOf("</section>", rewards.indexOf("b2p-invest\"")));
  assert.ok(invest.length > 100, "card de investimento encontrado");
  assert.doesNotMatch(invest, /b2p-pill|ExecutionPill|Prazo|status/i, "o card de investimento não mostra status");
  assert.match(rewards, /<ExecutionPill status=\{campaignExecution\(campaign, offers, now\)\} \/>/, "a página da operação mantém a situação da execução");
});

test("Carteira: um card de Trabalhos ativos por motorista, com dados e ganhos individuais", () => {
  const C = (extra: any = {}) => normalizeCampaign("c1", { name: "BLS - 140", contractName: "BLS - 140", status: "active", startMs: NOW - DAY, endMs: NOW + 5 * DAY, maxTripsPerDriver: 10, perTripCents: 1500, budgetCents: 60000, accruedCents: 21000, ...extra });
  const O = (id: string, extra: any) => normalizeOffer(id, { campaignId: "c1", driverId: id, driverName: "Motorista " + id, status: "accepted", maxTripsPerDriver: 10, perTripCents: 1500, deadlineMs: NOW + 2 * DAY, ...extra });
  const ctx = { companyId: "dc", companyName: "DC", simulatorId: "ets2", simulatorLabel: "ETS2", now: NOW, driverPhoto: (id: string) => "foto-" + id };
  const a = O("a", { trips: 6, totalCents: 9000 }), b = O("b", { trips: 4, totalCents: 6000, expired: true, lostCents: 6000, deadlineMs: NOW - DAY });
  const opA = rewardOfferOperation(C(), a, ctx), opB = rewardOfferOperation(C(), b, ctx);
  // Nada é somado entre motoristas: cada card tem o seu motorista, as suas entregas, o seu prazo e a sua situação.
  assert.equal(opA.driverId, "a"); assert.equal(opA.driverPhoto, "foto-a"); assert.equal(opA.completed, 6); assert.equal(opA.required, 10); assert.equal(opA.progress, 60);
  assert.equal(opA.state, "active"); assert.equal(opA.statusLabel, "Dentro do prazo"); assert.equal(opA.timeRemaining, "2d · 0h · 0min");
  assert.equal(opB.driverId, "b"); assert.equal(opB.completed, 4); assert.equal(opB.state, "overdue"); assert.equal(opB.timeRemaining, "Prazo vencido", "vencida nunca mostra tempo restante");
  assert.notEqual(opA.id, opB.id);
  // Ganhos do motorista: por viagem, atual, total ao concluir; quem perdeu o prazo não tem ganho atual.
  const ea = rewardOfferEarnings(C(), a, opA.required), eb = rewardOfferEarnings(C(), b, opB.required);
  assert.equal(ea.perTrip, 1500); assert.equal(ea.current, 9000); assert.equal(ea.tripCents, 9000); assert.equal(ea.total, 15000);
  assert.equal(eb.current, 0); assert.equal(eb.lostCents, 6000); assert.equal(eb.lost, true);
  // Situações individuais e grupos.
  const done = rewardOfferOperation(C({ endMs: NOW - DAY }), O("c", { trips: 10, completedAtMs: NOW - 3 * DAY, deadlineMs: NOW - 2 * DAY }), ctx);
  assert.equal(done.state, "done"); assert.equal(done.timeLabel, "Situação:"); assert.equal(done.timeRemaining, "Concluída no prazo");
  assert.equal(rewardOfferStatus(C({ startMs: NOW + DAY }), O("d", { status: "pending" }), NOW).label, "Aguardando início");
  assert.equal(rewardOfferStatus(C(), O("e", { status: "pending", jobId: "j" }), NOW).label, "Na fila do motorista");
  assert.equal(rewardOfferStatus(C(), O("f", { status: "declined" }), NOW).label, "Recusada");
  assert.equal(rewardOfferStatus(C({ status: "cancelled" }), a, NOW).label, "Cancelada");
  assert.equal(rewardOperationGroup(rewardOfferStatus(C(), b, NOW)), "running"); assert.equal(rewardOperationGroup({ state: "done" }), "done");
  const late = rewardOfferStatus(C({ endMs: NOW - DAY }), O("g", { trips: 10, completedAtMs: NOW - DAY, deadlineMs: NOW - 2 * DAY }), NOW);
  assert.equal(late.label, "Concluída fora do prazo"); assert.equal(late.state, "overdue", "pílula de alerta"); assert.equal(rewardOperationGroup(late), "done", "mas no grupo das concluídas");
  const missed = rewardOfferStatus(C(), O("h", { trips: 10, goalMissed: true }), NOW);
  assert.equal(missed.state, "overdue"); assert.equal(rewardOperationGroup(missed), "done");
  const rewards = readFileSync("src/pages/admin/Rewards.tsx", "utf8"), sheet = readFileSync("src/components/rewards/RewardOperationInfoSheet.tsx", "utf8");
  assert.match(rewards, /<ManagementOperationCard key=\{offer\.id\} operation=\{operation\}/, "um card por motorista (oferta)");
  assert.doesNotMatch(rewards + sheet, /motoristas`|Ganhos por motorista/, "nenhum card ou folha junta motoristas");
  for (const label of ["Por viagem", "Ganho atual", "Total da operação", "Ganhos por viagem"]) assert.ok(sheet.includes(label), "informações mostram " + label);
  assert.match(sheet, /offer: RewardOffer;/, "a folha recebe um único motorista"); assert.match(sheet, /<OperationSheet /, "a mesma folha de operação do resto do app");
});

test("textos: Carteira fala em Operações (não Campanhas) e as duas páginas usam o visual da gestão", () => {
  const rewards = readFileSync("src/pages/admin/Rewards.tsx", "utf8"), partnerships = readFileSync("src/pages/admin/Partnerships.tsx", "utf8");
  const visible = rewards.split("\n").filter(line => !/^\s*(\/\/|\/?\*)/.test(line)).join("\n").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
  assert.doesNotMatch(visible, /["'`>][^"'`<]*[Cc]ampanha/, "nenhum texto visível com 'campanha'");
  assert.match(rewards, /label: "Operações"/); assert.match(rewards, /\+ Nova operação/);
  assert.match(rewards, /data-gx-page="rewards"><GestaoThemeMarker \/>/); assert.match(partnerships, /data-gx-page=\{view\.name === "results" \? "results" : "partnerships"\}><GestaoThemeMarker \/>/);
  assert.match(readFileSync("src/components/rewards/PaymentParts.tsx", "utf8"), /label="Operações"/);
});

console.log(`deadline-status-712: ${passed} PASS`);
