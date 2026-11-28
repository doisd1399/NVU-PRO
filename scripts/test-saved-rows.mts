import assert from "node:assert/strict";
import test from "node:test";

class MemoryStorage {
  private values = new Map<string, string>();
  get length() { return this.values.size; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}
Object.defineProperty(globalThis, "localStorage", { value: new MemoryStorage(), configurable: true });
const { openSavedRows } = await import("../src/lib/savedRows");

type Row = { id: string };
const run = (viewer: string | null, kind = "k", scope = "s") => {
  const seen: Row[][] = [];
  const gate = openSavedRows<Row[]>(viewer, kind, scope, rows => seen.push(rows));
  return { seen, gate };
};

test("a primeira abertura não inventa lista: sem cópia, nada é entregue antes do servidor", () => {
  const { seen } = run("u1", "k1");
  assert.deepEqual(seen, []);
});

test("o servidor vence e é guardado; a próxima abertura já mostra a última lista confirmada", () => {
  const first = run("u1", "k2");
  first.gate.accept([{ id: "a" }, { id: "b" }], false);
  assert.deepEqual(first.seen, [[{ id: "a" }, { id: "b" }]]);
  const second = run("u1", "k2");
  assert.deepEqual(second.seen, [[{ id: "a" }, { id: "b" }]], "abre com a última lista confirmada");
  second.gate.accept([{ id: "a" }, { id: "b" }, { id: "c" }], false);
  assert.equal(second.seen.at(-1)!.length, 3, "e a resposta do servidor substitui");
});

test("sem internet: lista vazia do cache nunca apaga a última lista conhecida", () => {
  run("u1", "k3").gate.accept([{ id: "a" }], false);
  const offline = run("u1", "k3");
  offline.gate.accept([], true);
  assert.deepEqual(offline.seen, [[{ id: "a" }]], "continua mostrando o que já era conhecido");
});

test("servidor confirmou lista vazia: o que sumiu, sumiu (e a cópia é atualizada)", () => {
  run("u1", "k4").gate.accept([{ id: "a" }], false);
  const online = run("u1", "k4");
  online.gate.accept([], false);
  assert.deepEqual(online.seen.at(-1), []);
  assert.deepEqual(run("u1", "k4").seen, [], "a próxima abertura não ressuscita o registro apagado");
});

test("cache com dados (sessão atual) passa; depois que o servidor respondeu, cache velho é ignorado", () => {
  const view = run("u1", "k5");
  view.gate.accept([{ id: "x" }], true);
  assert.deepEqual(view.seen.at(-1), [{ id: "x" }]);
  view.gate.accept([{ id: "y" }], false);
  view.gate.accept([{ id: "x" }], true);
  assert.deepEqual(view.seen.at(-1), [{ id: "y" }], "snapshot de cache depois do servidor não volta atrás");
});

test("cópia é por pessoa e por escopo; sem pessoa conectada não guarda nada", () => {
  run("u1", "k6", "empresa-a").gate.accept([{ id: "a" }], false);
  assert.deepEqual(run("u2", "k6", "empresa-a").seen, [], "outra conta não vê");
  assert.deepEqual(run("u1", "k6", "empresa-b").seen, [], "outra empresa não vê");
  const anon = run(null, "k6", "empresa-a");
  anon.gate.accept([{ id: "z" }], false);
  assert.deepEqual(anon.seen, [[{ id: "z" }]], "sem conta ainda entrega, só não guarda");
  assert.deepEqual(run("u1", "k6", "empresa-a").seen, [[{ id: "a" }]]);
});

test("valores que não são lista (dia de pagamento) também funcionam", () => {
  const seen: (number | null)[] = [];
  const open = () => openSavedRows<number | null>("u1", "payday", "c1", v => seen.push(v));
  open().accept(5, false);
  seen.length = 0;
  const reopened = open();
  reopened.accept(null, true);
  assert.deepEqual(seen, [5], "null do cache offline não apaga o dia salvo");
});
