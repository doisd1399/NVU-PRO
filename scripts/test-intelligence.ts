import assert from "node:assert/strict";
import {
  ordered,
  chooseModels,
  planCycle,
} from "../functions/src/intelligenceModel";
import { createMission, editMission } from "../functions/src/intelligenceMission";
import {
  emptyQueueSettings,
  queueApplies,
  type QueueCatalog,
} from "../functions/src/operationalQueueModel";
const catalog: QueueCatalog = {
  companyId: "demo",
  settings: emptyQueueSettings("demo"),
  drivers: [{ id: "d1", name: "D1" }],
  vehicles: [
    { id: "v", name: "Modelo" },
    { id: "x", name: "Outro" },
  ],
  trailers: [
    { id: "s", name: "Sider" },
    { id: "r", name: "Rodotrem" },
  ],
  contracts: [],
  folders: [],
  configRevision: 0,
  viewToken: "",
};
const rows = ordered(
  [
    { kind: "truck", item: "Baú", trips: 6, days: 2, count: 2 },
    { kind: "truck", item: "Carga aberta", trips: 8, days: 3, count: 1 },
    { kind: "carreta", item: "s", trips: 12, days: 4, count: 3 },
    { kind: "carreta", item: "r", trips: 16, days: 6, count: 18 },
  ],
  true,
);
const fleet = {
  truck: { vehicles: ["x"], minimum: 5 },
  carreta: { vehicles: ["v", "x"], minimum: 3 },
};
let n = 0;
const db = {
  collection: (collection: string) => ({
    doc: () => ({ id: String(++n), collection }),
  }),
} as any;
const input = {
  name: "Missão 01",
  audience: "selected",
  driverIds: [],
  newcomers: true,
  operations: rows,
  fleet,
};
const writes = createMission(db, catalog, input, "manager", "gto");
assert.equal(writes.length, 25);
assert.equal(catalog.settings.queues.length, 1);
assert.equal(new Set(writes.slice(1).map((w) => w.data.sequenceId)).size, 1);
assert.equal(writes[2].data.name, "Carreta · Sider");
assert.equal(writes[3].data.deadlineDays, 3);
assert.equal(writes[4].data.totalDeliveries, 16);
assert.equal(writes.filter((w) => w.data.trailerId === "r").length, 18);
const q = catalog.settings.queues[0];
assert.equal(queueApplies(q, "d1"), false);
assert.equal(queueApplies(q, "new-driver"), true);
assert.equal(q.mission?.fleet.truck?.minimum, 0);
assert.throws(() =>
  createMission(
    db,
    catalog,
    { ...input, fleet: { truck: { vehicles: ["foreign"] } } },
    "manager",
    "gto",
  ),
);
assert.throws(() =>
  createMission(
    db,
    catalog,
    { ...input, operations: [{ ...rows[0], days: 0 }] },
    "manager",
    "gto",
  ),
);
// Editar a missão criada: cada campo muda sozinho; quem ficou de fora não volta como "novo aprovado".
{
  const base = structuredClone(catalog), mission = () => base.settings.queues[0];
  base.drivers = [{ id: "d1", name: "D1" }, { id: "d2", name: "D2" }];
  editMission(base, { queueId: q.id, audience: "selected", driverIds: ["d2"], newcomers: true });
  assert.deepEqual([mission().driverIds, mission().mission?.excluded, mission().mission?.newcomers], [["d2"], ["d1", "d2"], true]);
  assert.deepEqual(["d1", "d2", "d3"].map((d) => queueApplies(mission(), d)), [false, true, true]);
  const { repeat } = base.settings.plan!;
  editMission(base, { queueId: q.id, audience: "all" }); assert.deepEqual([mission().driverIds, mission().mission?.newcomers, base.settings.plan?.repeat], [[], false, repeat]); assert(queueApplies(mission(), "d1"));
  editMission(base, { queueId: q.id, repeat: !repeat }); assert.equal(base.settings.plan?.repeat, !repeat); assert.equal(mission().audience, "all");
  editMission(base, { queueId: q.id, fleet: { truck: { vehicles: ["v"], minimum: 0 } } }); assert.deepEqual(mission().mission?.fleet.truck?.vehicles, ["v"]); assert.deepEqual(mission().mission?.fleet.carreta, q.mission?.fleet.carreta);
  // Nenhum motorista marcado é uma escolha válida: a missão fica guardada e ninguém a recebe.
  editMission(base, { queueId: q.id, audience: "selected", driverIds: [], newcomers: false });
  assert.deepEqual([mission().driverIds, mission().audience, mission().state], [[], "selected", "active"]); assert.deepEqual(["d1", "d2", "d3"].map((d) => queueApplies(mission(), d)), [false, false, false]);
  for (const bad of [{ audience: "selected", driverIds: ["x9"] }, { audience: "todos" }, { repeat: "sim" }, { fleet: { truck: { vehicles: ["foreign"], minimum: 0 } } }]) assert.throws(() => editMission(base, { queueId: q.id, ...bad }));
  assert.throws(() => editMission(base, { queueId: "outra", repeat: true }));
}
const job = (id: string, kind = "carreta", vehicleId = "v") => ({
  id,
  startedAt: id,
  intelligenceKind: kind,
  intelligenceCycle: 1,
  contractId: id,
  vehicleId,
  status: "completed",
  manualCompletionConfirmedAt: true,
  operationStatusUpdatedByCanonicalGateway: true,
  completionSource: "driver-explicit-confirmation",
});
const history = [
  job("1"),
  job("2", "truck"),
  job("3"),
  { ...job("4"), status: "cancelled" },
];
const choose = (unlock?: string) =>
  chooseModels(fleet.carreta, "carreta", history, ["v", "x"], unlock);
assert.deepEqual(choose().ids, ["v"]);
assert.equal(choose().count, 2);
assert.deepEqual(choose("3").ids, ["v", "x"]);
assert.deepEqual(chooseModels(fleet.carreta, "carreta", [], ["v", "x"]).ids, [
  "v",
  "x",
]);
assert.deepEqual(chooseModels(fleet.carreta, "carreta", history, ["x"]).ids, [
  "x",
]);
history.push(job("5"));
assert.equal(choose().locked, false);
history.push(job("6", "carreta", "x"));
assert.deepEqual(choose().ids, ["x"]);
assert.equal(choose().count, 1);
const completed = new Set(["1", "2", "3"]);
assert.equal(planCycle(["1", "2"], history, completed, false).cycle, 1);
assert.equal(planCycle(["1", "2"], history, completed, true).cycle, 2);
assert.equal(planCycle(["1", "2", "4"], history, completed, true).cycle, 1);
assert.equal(
  planCycle(["1", "2"], history, completed, false, { driverId: "d", cycle: 2 })
    .finished.size,
  0,
);
console.log(
  "PASS Intelligence • missão única, metas, escopo, frota, permanência e ciclos",
);
