import { test } from "node:test";
import assert from "node:assert/strict";
import {
  projectMissionCredits,
  releaseTime,
} from "../functions/src/missionRewards";
import { validatedReward } from "../functions/src/intelligenceMission";
import { ordered, emptyReward } from "../functions/src/intelligenceModel";
import { buildPayroll, payrollBatch } from "../functions/src/rewardPolicy";
import { normalizeOffer } from "../src/lib/rewards";
import { pendingBalance } from "../src/lib/rewardPayments";

const pay = { ...emptyReward, on: true, cents: 50, floor: 15000 };
const scope = { companyId: "demo", driverId: "d", contractId: "c", jobId: "j" };
const job = {
  ...scope,
  operationSource: "operational-queue-v1",
  operationalCommandVersion: 1,
  queueId: "q",
  intelligenceKind: "truck",
  contractSnapshot: { totalDeliveries: 4 },
  missionReward: pay,
};
const row = (id: string, time: number, extra = {}) => ({
  id,
  time,
  data: {
    ...scope,
    status: "completed",
    serverValidatedAt: time,
    canonicalTripId: id,
    ...extra,
  },
});
const trip = row("a", 100, { operationSlot: 1 });
const project = (
  rows: ReturnType<typeof row>[],
  versions: { time: number; pay: typeof pay }[] = [],
) => projectMissionCredits("j", job, rows, versions);

test("BRL exige centavos inteiros e o frete sugerido é independente", () => {
  for (const cents of [0, -1, 0.5, "50", NaN, Infinity, 1_000_001])
    assert.throws(() => validatedReward({ ...pay, cents }));
  for (const extra of [
    { freq: "Diária" },
    { floor: -1 },
    { floor: 0.1 },
    { on: 1 },
  ])
    assert.throws(() => validatedReward({ ...pay, ...extra }));
  assert.equal(validatedReward({ ...pay, on: false }).cents, 0);
  assert.equal(validatedReward(undefined).on, false);
  assert.equal(validatedReward({ ...pay, cents: 1 }).cents, 1);
});
test("Operações alternadas mantêm a tarifa de cada repetição", () => {
  const target = {
    kind: "truck" as const,
    item: "Baú",
    days: 1,
    trips: 2,
    count: 2,
    rules: [pay, { ...pay, cents: 25 }],
  };
  assert.deepEqual(
    ordered(
      [
        target,
        { ...target, kind: "carreta", item: "s", rules: [emptyReward, pay] },
      ],
      true,
    ).map((r) => r.pay?.cents),
    [50, 0, 25, 50],
  );
});
test("Sem prova, fora do escopo, excluída e pendente não entram na folha", () => {
  for (const extra of [
    { serverValidatedAt: null },
    { companyId: "b" },
    { driverId: "e" },
    { jobId: "k" },
    { contractId: "z" },
    { deleted: true },
    { softDeleted: true },
    { status: "pending" },
    { syncStatus: "failed" },
  ])
    assert.equal(project([row("bad", 99, extra)]).size, 0);
  assert.equal(
    projectMissionCredits(
      "j",
      { ...job, operationSource: "manual" },
      [trip],
      [],
    ).size,
    0,
  );
});
test("Reenvio, duplicata de documento e mesmo slot só contam uma vez", () => {
  assert.deepEqual(
    project([
      trip,
      trip,
      { ...trip, id: "replay" },
      row("b", 101, { operationSlot: 1 }),
    ]),
    project([trip]),
  );
  assert.equal(
    [...project([1, 2, 3, 4, 5].map((i) => row(String(i), i))).values()][0]
      .trips,
    4,
  );
});
test("Mudança e pausa não reprecificam o passado, mesmo fora de ordem", () => {
  const history = [row("z", 300), row("x", 210), trip, row("y", 260)];
  const edits = [
    { time: 250, pay: emptyReward },
    { time: 200, pay: { ...pay, cents: 125 } },
    { time: 290, pay },
  ];
  const credits = project(history, edits);
  assert.deepEqual(
    [...credits.values()].map((c) => [c.cents, c.trips]),
    [
      [50, 2],
      [125, 1],
    ],
  );
  assert.deepEqual(credits, project(history.reverse(), edits.reverse()));
  assert.equal([...credits.keys()][0], [...project([trip]).keys()][0]);
});
test("Crédito mensal vira no primeiro dia às 00h de Brasília", () => {
  const boundary = Date.parse("2027-01-01T03:00Z");
  assert.equal(releaseTime(boundary - 1, "Mensal"), boundary);
  assert.equal(
    releaseTime(boundary, "Mensal"),
    Date.parse("2027-02-01T03:00Z"),
  );
  assert.equal(releaseTime(boundary - 1, "Semanal"), 0);
  const offer = normalizeOffer("i", {
    ...scope,
    status: "accepted",
    missionId: "q",
    missionFrequency: "Mensal",
    missionReleaseMs: boundary,
    totalCents: 150,
    settledCents: 50,
  });
  const campaign = normalizeOffer("a", {
    ...scope,
    status: "accepted",
    totalCents: 123,
  });
  assert.equal(pendingBalance([offer, campaign], boundary - 1).totalCents, 123);
  assert.equal(pendingBalance([offer, campaign], boundary).totalCents, 223);
});
test("Folhas grandes avançam sem reservar o mesmo crédito duas vezes", () => {
  const offers = Array.from({ length: 450 }, (_, i) => ({
    id: String(i),
    campaignId: "q",
    campaignName: "Missão",
    driverId: "d",
    totalCents: 50,
    settledCents: 0,
    completed: true,
  }));
  let total = 0;
  for (const count of [449, 1, 0]) {
    const { chosen, partial } = payrollBatch(buildPayroll(offers), 450);
    assert.equal(chosen[0]?.items.length || 0, count);
    assert.equal(partial, count === 449);
    for (const line of chosen) {
      total += line.amountCents;
      for (const item of line.items)
        offers[Number(item.offerId)].settledCents += item.cents;
    }
  }
  assert.equal(total, 22500);
});
