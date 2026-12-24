// B152: medidor de fluidez (lib/fluidityMeter). No aparelho, ~90% dos registros saíam como "interrompidos": um novo
// arraste ou toque começava antes de acabar o segundo de cauda do anterior, e o anterior era descartado do resumo mesmo
// com a troca de página já feita. E o tempo do toque na dock contava o dedo apoiado. Relógio, quadros e eventos simulados.
import assert from "node:assert/strict";

let t = 0;
const timers: Array<{ at: number; fn: () => void }> = [];
const rafs: Array<(at: number) => void> = [];
const listeners = new Map<string, Array<(event: unknown) => void>>();
const store = new Map<string, string>();
Object.defineProperty(globalThis, "performance", { value: { now: () => t }, configurable: true });
Object.assign(globalThis, {
  window: globalThis,
  setTimeout: (fn: () => void, ms = 0) => { timers.push({ at: t + ms, fn }); return timers.length; },
  clearTimeout: () => undefined,
  requestAnimationFrame: (fn: (at: number) => void) => { rafs.push(fn); return rafs.length; },
  localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } },
  document: {
    visibilityState: "visible",
    addEventListener: (type: string, fn: (event: unknown) => void, options?: { once?: boolean }) => {
      const wrapped = options?.once ? (event: unknown) => { remove(type, wrapped); fn(event); } : fn;
      listeners.set(type, [...(listeners.get(type) || []), wrapped]);
    },
  },
  PerformanceObserver: class { observe() { /* sem LoAF no Node */ } },
});
function remove(type: string, fn: (event: unknown) => void) { listeners.set(type, (listeners.get(type) || []).filter(item => item !== fn)); }
const fire = (type: string, event: unknown = {}) => { for (const fn of [...(listeners.get(type) || [])]) fn(event); };
/** Avança o relógio em quadros de 16 ms (um quadro longo opcional), rodando quadros e temporizadores. */
function advance(ms: number, longFrame = 0) {
  const end = t + ms;
  let first = true;
  while (t < end) {
    t = Math.min(end, t + (first && longFrame ? longFrame : 16));
    first = false;
    for (const fn of rafs.splice(0)) fn(t);
    for (const timer of timers.filter(item => item.at <= t)) { timers.splice(timers.indexOf(timer), 1); timer.fn(); }
  }
}
const dockItem = { closest: (selector: string) => (selector === ".nvu-driver-dock-item" ? {} : null) };

const meter = await import("../src/lib/fluidityMeter");
t = 9000; // depois dos 8 s da abertura
meter.startFluidityMeter();
meter.fluidityNoteActive("dashboard");
advance(100);

// 1. Arraste A troca de página; o arraste B começa 300 ms depois (antes do fim da cauda de 1 s).
meter.fluiditySwipeStart("dashboard");
advance(200);
meter.fluiditySwipeRelease("history");
advance(250);
meter.fluiditySwipeCommit();
meter.fluidityNoteActive("history");
advance(300, 90); // um quadro de 90 ms logo depois da troca
meter.fluiditySwipeStart("history");
// 2. O arraste B volta para a mesma página: este sim é interrompido.
advance(150);
meter.fluiditySwipeRelease(null);
advance(200);
meter.fluiditySwipeEnd();
advance(100);

// 3. Toque na dock com o dedo apoiado 140 ms; a página nova chega 30 ms depois de soltar.
fire("pointerdown", { target: dockItem });
advance(140);
fire("pointerup");
advance(30);
meter.fluidityNoteActive("news");
advance(1200);

// 4. Toque na dock interrompido por um arraste antes de a página mudar.
fire("pointerdown", { target: dockItem });
advance(50);
meter.fluiditySwipeStart("news");
advance(100);
meter.fluiditySwipeEnd();
advance(3000);

const records = meter.allFluidityRecords();
const swipes = records.filter(record => record.kind === "swipe");
const docks = records.filter(record => record.kind === "dock");
console.log(JSON.stringify(records.map(r => ({ kind: r.kind, from: r.from, to: r.to, cancelled: r.cancelled, cut: r.cut, tap: r.tapToRouteMs, press: r.pressMs, commitMax: r.phases.commit?.maxMs }))));
assert.equal(swipes.length, 3);
assert.equal(swipes[0].to, "history");
assert.equal(swipes[0].cancelled, undefined, "arraste com troca feita não é interrompido só porque outro começou");
assert.equal(swipes[0].cut, true, "fica marcado que a cauda foi mais curta");
assert.equal(swipes[0].phases.commit?.maxMs, 90, "o quadro longo depois da troca continua medido");
assert.equal(swipes[1].cancelled, true, "arraste que voltou para a mesma página é interrompido");
assert.equal(swipes[2].cancelled, true, "arraste sem troca é interrompido");
assert.equal(docks.length, 2);
assert.equal(docks[0].to, "news");
assert.equal(docks[0].cancelled, undefined);
assert.equal(docks[0].pressMs, 140, "tempo com o dedo apoiado separado");
assert.equal(docks[0].tapToRouteMs, 30, "toque medido a partir de soltar o dedo");
assert.equal(docks[1].cancelled, true, "toque interrompido antes da troca");

const summary = meter.summarizeFluidity(records);
const swipeRow = summary.find(row => row.kind === "swipe");
const dockRow = summary.find(row => row.kind === "dock");
assert.equal(swipeRow?.count, 1, "o resumo conta o arraste com troca");
assert.equal(swipeRow?.to, "history");
assert.equal(dockRow?.count, 1);
assert.equal(dockRow?.tapMedianMs, 30);
console.log("fluidity-meter: PASS");
