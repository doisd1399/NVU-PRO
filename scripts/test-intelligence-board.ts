// Situação das operações, grupos de acompanhamento e decisões do NVU Intelligence: funções puras, sem servidor.
import assert from "node:assert/strict";
import * as B from "../src/lib/intelligenceBoard";

const now = Date.UTC(2026, 11, 28, 12), H = B.HOUR;
const job = (driverId: string, contractId: string, done: number, due: number, moved: number, extra = {}) => ({ id: `${driverId}-${contractId}-${done}`, operationId: `${driverId}-${contractId}-${done}`, companyId: "e", driverId, contractId, contractName: `Truck · ${contractId}`, status: "active", progress: done, totalDeliveries: 12, assignedAt: now - 90 * H, startedAt: now - 90 * H, dueAt: now + due * H, progressUpdatedAt: now - moved * H, ...extra }) as any;
const done = (driverId: string, contractId: string, ago = 10) => job(driverId, contractId, 12, 1, ago, { status: "completed", completionSource: "driver-explicit-confirmation", manualCompletionConfirmedAt: now - ago * H, completedAt: now - ago * H, operationStatusUpdatedByCanonicalGateway: true });
const queue = (over = {}) => ({ id: "f1", folderId: "f1", state: "active", audience: "selected", driverIds: ["a", "b", "c", "d", "e", "f"], orderIds: ["x", "y"], mission: { name: "Missão 01", plan: { repeat: false } }, ...over }) as any;
const catalog = (...queues: any[]) => ({ settings: { queues, plan: {} }, contracts: ["x", "y"].map((id) => ({ id, name: `Truck · ${id}`, isActive: true })), drivers: [], vehicles: [], trailers: [] }) as any;
const team = ["a", "b", "c", "d", "e", "f", "g"].map((id) => ({ id, name: id.toUpperCase() }));
const jobs = [job("a", "x", 3, 40, 2), job("b", "x", 3, -5, 2), job("c", "x", 3, 40, 25), job("d", "x", 3, 10, 2), done("e", "x"), done("e", "y"), done("f", "x")];
const people = B.board({ drivers: team, jobs, catalog: catalog(queue()), now } as any), of = (id: string) => people.find((p) => p.id === id)!;

assert.deepEqual(["a", "b", "c", "d", "e", "f", "g"].map((id) => of(id).state), ["ok", "late", "idle", "soon", "finished", "wait", "free"]);
assert.equal(B.jobState(job("a", "x", 12, 40, 2, { status: "awaiting_completion" }), now), "ready", "fez todas e falta concluir");
const groups = B.groupsOf(people);
assert.deepEqual(Object.entries(groups).map(([k, l]) => [k, l.map((p) => p.id).join("")]), [["late", "b"], ["soon", "d"], ["idle", "c"], ["ok", "a"], ["wait", "egf"]], "cada pessoa aparece em um grupo só, a mais urgente primeiro");
{ const rows = ["x", "y"].map((id) => ({ id, name: id, trips: 12 })), step = (id: string) => B.missionStep(rows, of(id), B.planOf(catalog(queue()), id, jobs).finished);
  assert.deepEqual([step("a"), step("e"), step("f")], [{ done: 0, at: 0, next: -1, percent: 13 }, { done: 2, at: -1, next: -1, percent: 100 }, { done: 1, at: -1, next: 1, percent: 50 }], "andamento de cada motorista na missão"); }
// Vencido vence parado: quem está atrasado e parado conta como atrasado.
assert.equal(B.board({ drivers: team, jobs: [job("a", "x", 3, -5, 60)], catalog: catalog(queue()), now } as any).find((p) => p.id === "a")!.state, "late");
// Missão pausada não libera próxima operação: o motorista fica sem missão ativa.
assert.equal(B.board({ drivers: team, jobs: [done("e", "x")], catalog: catalog(queue({ state: "paused" }), queue({ id: "f2", folderId: "f2", driverIds: ["a"] })), now } as any).find((p) => p.id === "e")!.state, "free");
const options = { planned: true, asked: () => false, hidden: () => false }, kinds = B.decisions(people, options).map((d) => d.key);
assert.deepEqual(kinds, ["late", "finished", "free"], "uma decisão por assunto, na ordem de urgência");
assert.deepEqual(B.decisions(people, { ...options, asked: (p) => p.id === "b" }).map((d) => d.key), ["finished", "free"], "quem já foi cobrado não volta como decisão");
assert.deepEqual(B.decisions(people, { ...options, planned: false }).map((d) => d.key), ["late"], "sem missão ativa não há o que liberar nem onde incluir");
assert.deepEqual(B.decisions(people.filter((p) => p.state === "ok"), options), []);
// Fila criada só na Central (sem dados do Intelligence) conta como qualquer missão: operação, posição e quantas faltam.
{
  const plain = queue({ id: "p", folderId: "p", driverIds: ["h", "i", "j"], orderIds: ["p2", "p1"], mission: undefined }), cat = catalog(queue(), plain) as any;
  cat.folders = [{ id: "f1", name: "Missão 01" }, { id: "p", name: "Rota Norte" }];
  cat.contracts = [...["x", "y"].map((id, i) => ({ id, name: `Truck · ${id}`, sequenceId: "f1", sequenceOrder: i + 1 })), { id: "p1", name: "Entrega", sequenceId: "p", sequenceOrder: 1 }, { id: "p2", name: "Coleta", sequenceId: "p", sequenceOrder: 2 }, { id: "p3", name: "Retorno", sequenceId: "p", sequenceOrder: 3 }];
  const list = B.board({ drivers: ["h", "i", "j", "k"].map((id) => ({ id, name: id })), jobs: [job("h", "p2", 3, 40, 2, { vehicleId: "v1" }), done("i", "p2")], catalog: cat, now } as any), at = (id: string) => list.find((p) => p.id === id)!;
  assert.deepEqual(B.queuesOf(cat).map((q) => q.id), ["f1", "p"], "todas as filas em uso");
  assert.deepEqual(B.ordersOf(cat, plain).map((c) => c.id), ["p2", "p1", "p3"], "operação nova da pasta entra no fim, como no servidor");
  assert.deepEqual([at("h").state, at("i").state, at("j").state, at("k").state], ["ok", "wait", "wait", "free"], "quem está só na fila da Central não aparece sem missão");
  assert.deepEqual([at("h").where?.mission, at("h").where?.n, at("h").where?.total, at("h").where?.left], ["Rota Norte", 1, 3, 2]);
  assert.equal(at("i").nextId, "p1"); assert.deepEqual([at("i").where?.n, at("i").where?.left], [2, 1]);
  assert.equal(at("h").tripMs, now - 2 * H); assert.equal(at("j").tripMs, null, "sem nenhuma viagem"); assert.equal((at("h").last as any)?.vehicleId, "v1");
}
assert.deepEqual([12 * 6e4, 5 * H + 20 * 6e4, 2 * B.DAY + 4 * H, 9 * B.DAY + H].map(B.clock), ["12 min", "5 h 20 min", "2 dias 4 h", "9 dias"]);
console.log("INTELLIGENCE_BOARD_PASS");
