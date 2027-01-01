import assert from "node:assert/strict";
import { incomingFrom } from "../src/lib/incomingOperation";
import type { DriverQueueView } from "../functions/src/operationalQueueModel";

// A próxima operação na tela da operação finalizada: só aparece autorizada pelo servidor e já sem a que terminou.
const now = { finishedJobId: "old", fresh: true, offline: false, offlineAvailable: false, failed: false, pending: false };
const item = (id: string, state: string, position: number) => ({ id, entryId: `e-${id}`, name: `Truck · BLS - ${id}`, kind: "detailed", mode: "detailed", status: "active", trailerId: null, bodyTypes: [], totalDeliveries: 5, deadlineDays: 3, state, position, queueId: "q", folderName: "Missão Ferrovia", missionReward: { on: true, cents: 24000, freq: "week" } });
const view = (o: Record<string, unknown> = {}) => ({ schemaVersion: 1, companyId: "c", driverId: "d", simulatorId: "s", configRevision: 1, queues: [{ id: "q", contractId: "210", order: 0, type: "orderly", repeat: false, state: "active", done: 1, count: 2, queueId: "q" }],
  vehicles: [{ id: "v1", name: "Volvo 113" }, { id: "v2", name: "Scania" }], items: [item("170", "done", 0), item("210", "pending", 1)], currentJob: null, next: { contractId: "210", queueId: "q", position: 1, previewToken: "t", configRevision: 1 }, reason: "ready", nextEligibleAt: null, viewToken: "x", lastVehicleId: "v2", ...o }) as unknown as DriverQueueView;
const got = incomingFrom(view(), now);
assert(got && got !== "checking"); assert.equal(got.name, "BLS - 210"); assert.equal(got.kind, "truck"); assert.equal(got.position, 2); assert.equal(got.pay, 24000); assert.equal(got.vehicleId, "v2", "o mesmo veículo de antes"); assert.equal(got.mission, "Missão Ferrovia");
assert.equal(incomingFrom(null, now), undefined, "sem fila, continua o pedido manual");
assert.equal(incomingFrom(view({ queues: [] }), now), undefined);
assert.equal(incomingFrom(view({ next: null, reason: "completed" }), now), undefined, "fila terminada não promete nada");
assert.equal(incomingFrom(view({ vehicles: [] }), now), undefined, "sem veículo liberado não há como assumir");
assert.equal(incomingFrom(view(), { ...now, fresh: false }), "checking", "resposta antiga nunca é anunciada");
assert.equal(incomingFrom(view({ currentJob: { id: "old" }, next: null, reason: "running" }), now), "checking", "o servidor ainda vê a operação que acabou");
assert.equal(incomingFrom(view({ currentJob: { id: "other" }, next: null, reason: "running" }), now), undefined, "já há outra operação em andamento");
assert.equal(incomingFrom(view(), { ...now, fresh: false, failed: true }), undefined, "servidor não respondeu: pedido manual");
assert.equal(incomingFrom(view(), { ...now, fresh: false, offline: true }), undefined);
assert(incomingFrom(view(), { ...now, fresh: false, offline: true, offlineAvailable: true }), "sem internet, a autorização guardada vale como na fila");
console.log("incoming-operation: PASS");
