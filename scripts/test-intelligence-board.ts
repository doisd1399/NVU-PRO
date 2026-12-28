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
const ops = B.operations(people);
assert.deepEqual([ops.running.length, ops.soon.length, ops.late.length], [2, 1, 1], "parado continua em andamento; cada operação aparece uma vez só");
// Vencido vence parado: quem está atrasado e parado conta como atrasado.
assert.equal(B.board({ drivers: team, jobs: [job("a", "x", 3, -5, 60)], catalog: catalog(queue()), now } as any).find((p) => p.id === "a")!.state, "late");
// Missão pausada não libera próxima operação: o motorista fica sem missão ativa.
assert.equal(B.board({ drivers: team, jobs: [done("e", "x")], catalog: catalog(queue({ state: "paused" }), queue({ id: "f2", folderId: "f2", driverIds: ["a"] })), now } as any).find((p) => p.id === "e")!.state, "free");
const options = { planned: true, asked: () => false, hidden: () => false }, kinds = B.decisions(people, options).map((d) => d.key);
assert.deepEqual(kinds, ["late", "finished", "free"], "uma decisão por assunto, na ordem de urgência");
assert.deepEqual(B.decisions(people, { ...options, asked: (p) => p.id === "b" }).map((d) => d.key), ["finished", "free"], "quem já foi cobrado não volta como decisão");
assert.deepEqual(B.decisions(people, { ...options, planned: false }).map((d) => d.key), ["late"], "sem missão ativa não há o que liberar nem onde incluir");
assert.deepEqual(B.decisions(people.filter((p) => p.state === "ok"), options), []);
console.log("INTELLIGENCE_BOARD_PASS");
