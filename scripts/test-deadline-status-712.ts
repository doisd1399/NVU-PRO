// 1.0.712: situação de prazo nas listas de Carteira e Parcerias (aguardando, dentro do prazo, vencida, concluída no prazo ou fora do prazo).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { countDeadlines, deadlineStatus, deadlineSummary } from "../src/lib/deadlineStatus";
import { campaignGroup, campaignState, normalizeCampaign, normalizeOffer, rewardOfferDeadline } from "../src/lib/rewards";
import { normalizePartnership, partnershipDeadline } from "../src/lib/partnerships";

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

test("contadores compactos na ordem de urgência", () => {
  const counts = countDeadlines(["on_time", "overdue", "overdue", null, "done_late", "waiting", undefined]);
  assert.deepEqual(deadlineSummary(counts).map(item => item.text), ["2 vencidas", "1 no prazo", "1 aguardando", "1 fora do prazo"]);
  assert.deepEqual(deadlineSummary({}), []);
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
