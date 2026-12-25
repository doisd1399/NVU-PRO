// Auditoria B167: um atraso de 120 ms ANTES do primeiro quadro do gesto saía como 16 ms (a referência de tempo era
// zerada ao abrir o momento, então o primeiro intervalo valia 0). Relógio e quadros simulados, a 60 e a 120 Hz.
import assert from "node:assert/strict";

let t = 0;
const timers: Array<{ at: number; fn: () => void }> = [];
const rafs: Array<(at: number) => void> = [];
const store = new Map<string, string>();
Object.defineProperty(globalThis, "performance", { value: { now: () => t }, configurable: true });
Object.assign(globalThis, {
  window: globalThis,
  setTimeout: (fn: () => void, ms = 0) => { timers.push({ at: t + ms, fn }); return timers.length; },
  clearTimeout: () => undefined,
  requestAnimationFrame: (fn: (at: number) => void) => { rafs.push(fn); return rafs.length; },
  localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } },
  document: { visibilityState: "visible", addEventListener: () => undefined },
  PerformanceObserver: class { observe() { /* sem LoAF no Node */ } },
});
/** Quadros a cada `period` ms; `delays[i]` substitui o intervalo do i-ésimo quadro. */
function frames(count: number, period: number, delays: Record<number, number> = {}) {
  for (let i = 0; i < count; i += 1) {
    t += delays[i] ?? period;
    for (const fn of rafs.splice(0)) fn(t);
    for (const timer of timers.filter(item => item.at <= t)) { timers.splice(timers.indexOf(timer), 1); timer.fn(); }
  }
}
function settle() { for (let i = 0; i < 400; i += 1) frames(1, 16); }

const meter = await import("../src/lib/fluidityMeter");
t = 9000;
meter.startFluidityMeter();
meter.fluidityNoteActive("dashboard");
settle();

function swipe(period: number, delays: Record<number, number>, inputAgo = 0) {
  meter.fluiditySwipeStart("dashboard", t - inputAgo);
  frames(12, period, delays);
  meter.fluiditySwipeRelease("activity");
  frames(10, period);
  meter.fluiditySwipeCommit();
  meter.fluidityNoteActive("activity");
  frames(80, period);
  settle();
  meter.fluidityNoteActive("dashboard");
  settle();
  const records = meter.allFluidityRecords().filter(r => r.kind === "swipe");
  return records[records.length - 1];
}

// 1. Atraso de 120 ms antes do PRIMEIRO quadro (o caso da auditoria).
const first = swipe(16, { 0: 120 });
assert.equal(first.phases.drag?.maxMs, 120, "o atraso do primeiro quadro entra no pior quadro do arraste");
assert.equal(first.phases.drag?.over100, 1);
assert.equal(first.touchToFrameMs, 120, "toque até o primeiro quadro");
assert.equal(first.touchToPaintMs, 136, "toque até o quadro que já mostra a resposta");

// 2. O mesmo atraso no segundo quadro continua medido.
const second = swipe(16, { 1: 120 });
assert.equal(second.phases.drag?.maxMs, 120);
assert.equal(second.touchToFrameMs, 16);
assert.equal(second.touchToPaintMs, 136);

// 3. O toque chegou 30 ms antes do reconhecimento do arraste: conta desde o toque.
const third = swipe(16, {}, 30);
assert.equal(third.touchToFrameMs, 46);

// 4. Tela de 120 Hz: quadros de 8 ms; um quadro de 25 ms perde 2 quadros (não é "travada" de 50 ms).
for (let i = 0; i < 3; i += 1) settle();
const hz = swipe(8, { 3: 25 });
assert.equal(hz.hz, 120, "frequência estimada da tela");
assert.equal(hz.phases.drag?.dropped, 2, "quadros perdidos pela duração do quadro da tela");
assert.equal(hz.phases.drag?.over50, 0);
const p = meter.phasePercentiles(hz.phases.drag!);
assert.ok(p.p50 <= 9 && p.p99 >= 25, `percentis do arraste: ${JSON.stringify(p)}`);

// 5. Primeira entrada numa página marcada; a segunda não.
assert.equal(first.firstVisit, true, "primeira entrada em Atividade");
assert.equal(second.firstVisit, undefined);
console.log("fluidity-meter-first-frame: PASS");
