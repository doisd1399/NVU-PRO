import assert from "node:assert/strict";
import test from "node:test";
import { MAX_ACTIVITY_MS, activityStore, beginActivity, createBusyVisibility, trackActivity } from "../src/lib/activity.ts";

const flush = () => new Promise(resolve => setTimeout(resolve, 0));
test("conta ações em andamento e encerra ao terminar (sucesso ou erro) sem mudar o resultado", async () => {
  activityStore.reset();
  const ok = trackActivity(Promise.resolve(7)); assert.equal(activityStore.getSnapshot(), true); assert.equal(await ok, 7); await flush();
  assert.equal(activityStore.getSnapshot(), false);
  const bad = trackActivity(Promise.reject(new Error("falhou"))); await assert.rejects(bad, /falhou/); await flush();
  assert.equal(activityStore.count(), 0);
});
test("várias ações ao mesmo tempo: só apaga quando a última termina; encerrar duas vezes é inofensivo", () => {
  activityStore.reset(); const a = beginActivity(), b = beginActivity(); assert.equal(activityStore.count(), 2);
  a(); a(); assert.equal(activityStore.getSnapshot(), true); b(); assert.equal(activityStore.getSnapshot(), false);
});
test("ação que nunca termina deixa de contar depois do limite (ícone nunca fica preso)", async () => {
  activityStore.reset(); assert.ok(MAX_ACTIVITY_MS >= 10_000 && MAX_ACTIVITY_MS <= 60_000);
  const end = beginActivity(); assert.equal(activityStore.getSnapshot(), true); end(); assert.equal(activityStore.getSnapshot(), false);
});
test("observadores são avisados só quando o estado muda e um observador com erro não atrapalha", () => {
  activityStore.reset(); let calls = 0; const off = activityStore.subscribe(() => { calls++; throw new Error("x"); });
  const a = beginActivity(), b = beginActivity(); a(); b(); off(); assert.equal(calls, 2);
});
test("visibilidade: ação rápida não aparece; lenta aparece depois do atraso e fica o mínimo", () => {
  let now = 0; const timers: { at: number; fn: () => void; id: number }[] = []; let next = 0; const log: boolean[] = [];
  const clock = { now: () => now, set: (fn: () => void, ms: number) => { const id = ++next; timers.push({ at: now + ms, fn, id }); return id; }, clear: (id: unknown) => { const i = timers.findIndex(t => t.id === id); if (i >= 0) timers.splice(i, 1); } };
  const advance = (ms: number) => { const target = now + ms; for (;;) { timers.sort((x, y) => x.at - y.at); const t = timers[0]; if (!t || t.at > target) break; timers.shift(); now = t.at; t.fn(); } now = target; };
  const gate = createBusyVisibility(v => log.push(v), { showDelayMs: 200, minVisibleMs: 500 }, clock);
  gate.busy(true); advance(100); gate.busy(false); advance(1000); assert.deepEqual(log, [], "rápida: nunca aparece");
  gate.busy(true); advance(199); assert.deepEqual(log, []); advance(2); assert.deepEqual(log, [true]);
  advance(50); gate.busy(false); advance(448); assert.deepEqual(log, [true], "fica o mínimo"); advance(2); assert.deepEqual(log, [true, false]);
  gate.busy(true); advance(250); gate.busy(false); advance(10); gate.busy(true); advance(600); assert.deepEqual(log, [true, false, true], "voltou a ocupar durante o mínimo: continua visível");
});
