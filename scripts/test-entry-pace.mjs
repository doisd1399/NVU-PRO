import assert from "node:assert/strict";
import { build } from "esbuild";

// Compasso do ambiente vivo da entrada: o intervalo entre dois desenhos é sempre o mesmo, em qualquer tela, e o tempo que os veículos
// avançam é o da tela. Sem página e sem relógio: os quadros são simulados.
const out = await build({ entryPoints: ["src/components/entry/pace.ts"], bundle: true, format: "esm", write: false });
const { createPace } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
/** `busy(at)`: desenhos presos na placa naquele quadro. */
function play({ hz, cost = 5, every = 1, seconds = 6, busy = () => 0 }) {
  const pace = createPace(), draws = []; pace.set(cost, every); pace.start(0); let eased = 0, moved = 0;
  for (let i = 1; i < hz * seconds; i++) { const at = i * 1000 / hz + (i * 7919 % 13 - 6) * .02, dt = pace.tick(at, busy(at)); if (dt) { draws.push(at); moved += dt; } if (pace.eased()) eased++; }
  const steady = draws.filter(at => at > 1000), gaps = steady.slice(1).map((at, i) => at - steady[i]);
  return { fps: 1000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length), uneven: Math.max(...gaps) - Math.min(...gaps), eased, drift: Math.abs(moved * 1000 - draws.at(-1)) };
}
for (const [hz, cost, fps] of [[60, 5, 60], [120, 5, 60], [120, 9, 60], [90, 5, 90], [90, 9, 45], [144, 5, 72]]) {
  const r = play({ hz, cost }); assert(Math.abs(r.fps - fps) < .5, `${hz} Hz, ${cost} ms: ${r.fps.toFixed(1)} por segundo, esperado ${fps}`);
  assert(r.uneven < .6, `${hz} Hz: intervalo desigual ${r.uneven}`); assert(r.drift < 1, `${hz} Hz: os veículos perdem ${r.drift} ms`); assert.equal(r.eased, 0);
}
const half = play({ hz: 120, cost: 20, every: 2 }); assert(Math.abs(half.fps - 30) < .5 && half.uneven < .6, "metade dos quadros, no mesmo compasso");
// Um tropeço passageiro não muda o compasso; uma placa que falha sempre passa a um mais lento.
assert.equal(play({ hz: 120, busy: at => at > 2000 && at < 2400 ? 2 : 0 }).eased, 0);
assert(play({ hz: 120, seconds: 10, busy: at => Math.floor(at / 8.34) % 5 < 3 ? 2 : 0 }).eased >= 1);

// O ambiente inteiro com uma placa simulada: cada desenho custa `sea + star`, conforme os pontos de cada um, em ms, e o relógio é o da simulação.
const fake = { name: "placa", setup(b) {
  b.onResolve({ filter: /driver\/guide\/scene$|serra\/scene$|traffic\/traffic$/ }, a => ({ path: a.path, namespace: "placa" }));
  b.onLoad({ filter: /.*/, namespace: "placa" }, a => ({ contents: a.path.endsWith("serra/scene") ? "export const createSea=async gl=>({prepare:async()=>true,draw:o=>globalThis.__sea(o,gl),rest(){}})" : a.path.endsWith("scene") ? "export const createLoneStar=async()=>o=>globalThis.__star(o)" : "export const byProcessor=()=>false", loader: "js" }));
} };
const whole = await build({ entryPoints: ["src/components/entry/live.ts"], bundle: true, format: "esm", write: false, plugins: [fake] });
const { startLive } = await import(`data:text/javascript;base64,${Buffer.from(whole.outputFiles[0].text).toString("base64")}`);
async function device({ hz, sea, star, level = 0, later = 1, warm = 0 }) {
  let now = 1000, free = 0, tasks = [], drew = [], sharp = 0, seen = []; const news = [], real = globalThis.performance, turn = () => new Promise(r => setImmediate(r));
  Object.defineProperty(globalThis, "performance", { value: { now: () => now }, configurable: true });
  const oldTimer = globalThis.setTimeout, oldClear = globalThis.clearTimeout; let id = 0;
  globalThis.requestAnimationFrame = f => { tasks.push({ at: (Math.floor(now * hz / 1000 + 1e-6) + 1) * 1000 / hz, f }); };
  globalThis.setTimeout = (f, ms = 0) => { tasks.push({ at: now + ms, f: () => f(), id: ++id }); return id; }; globalThis.clearTimeout = n => { tasks = tasks.filter(t => t.id !== n); };
  let cold = warm; const work = ms => { free = Math.max(free, now) + ms * (news.length ? later : 1) + cold; cold = 0; };
  globalThis.__sea = (o, gl) => { work(sea * gl.canvas.width * gl.canvas.height / 1e6); if (news.length) { drew.push(now); seen.push(o.t); } }; globalThis.__star = o => { sharp ||= o.k; if (news.length) assert.equal(o.k, sharp, "a nitidez não muda com a tela à vista"); else sharp = o.k; work(star * o.k ** 2); };
  const gl = () => ({ canvas: { width: 1, height: 1 }, SIGNALED: 1, isContextLost: () => false, viewport() {}, clearColor() {}, clear() {}, flush() {}, readPixels: () => { now = Math.max(now, free); }, fenceSync: () => ({ at: free }), getSyncParameter: s => s.at <= now ? 1 : 0, deleteSync() {} }), canvas = () => { const g = gl(); return { getContext: () => g }; };
  const order = startLive(n => news.push(n)); order({ to: "liga", sea: canvas(), star: canvas(), anyGpu: false, level }); order({ to: "traz", fleet: null, view: null });
  order({ to: "arma", scene: { road: "v", hour: 12, size: [1000, 1000], plate: [1, 1], window: [0, 0, 1, 1], r: 41, side: 328, k: 1, land: [0, 0, 1, 1] } }); for (let i = 0; i < 20; i++) await turn();
  const until = async end => { while (tasks.length) { tasks.sort((a, b) => a.at - b.at); if (tasks[0].at > end) break; const t = tasks.shift(); now = Math.max(now, t.at); t.f(now); } now = end; };
  const from = now; await until(now + 1500); const opened = news[0], ready = now; order({ to: "anda", on: true, sea: true, star: true }); await until(ready + 5000);
  globalThis.setTimeout = oldTimer; globalThis.clearTimeout = oldClear; Object.defineProperty(globalThis, "performance", { value: real, configurable: true });
  const tail = drew.filter(t => t > ready + 3000), gaps = tail.slice(1).map((t, i) => t - tail[i]);
  return { opened, news, prepared: from - 1000, sharp, fps: gaps.length ? 1000 / (gaps.reduce((a, b) => a + b) / gaps.length) : 0, uneven: Math.max(...gaps) - Math.min(...gaps) };
}
for (const [name, set, want] of [
  ["rápido, 120 Hz", { hz: 120, sea: 3, star: 3 }, { opened: "pronta", sharp: 1, fps: 60 }],
  ["rápido, 60 Hz", { hz: 60, sea: 3, star: 4 }, { opened: "pronta", sharp: 1, fps: 60 }],
  ["médio: estrela com menos pontos", { hz: 120, sea: 4, star: 9 }, { opened: "pronta", sharp: .7, fps: 60 }],
  ["simples: metade dos quadros", { hz: 60, sea: 12, star: 12 }, { opened: "pronta", sharp: .7, fps: 30 }],
  ["já sabido simples", { hz: 120, sea: 3, star: 3, level: 2 }, { opened: "pronta", sharp: .7, fps: 30 }],
  ["muito simples: um terço dos quadros", { hz: 60, sea: 24, star: 24 }, { opened: "pronta", sharp: .5, fps: 20 }],
  // Windows: preparar os programas da placa leva muito mais do que um quadro, até na mais rápida. Não é sinal de placa fraca.
  ["rápido, preparo de 0,4 s", { hz: 60, sea: 3, star: 3, warm: 400 }, { opened: "pronta", sharp: 1, fps: 60 }],
  ["rápido, preparo de 1,2 s", { hz: 144, sea: 3, star: 3, warm: 1200 }, { opened: "pronta", sharp: 1, fps: 72 }],
  ["médio, preparo de 1,2 s", { hz: 60, sea: 4, star: 9, warm: 1200 }, { opened: "pronta", sharp: .7, fps: 60 }],
  ["não dá conta: imagens", { hz: 60, sea: 90, star: 90 }, { opened: "falhou", fps: 0 }],
]) {
  const r = await device(set); assert.equal(r.opened, want.opened, `${name}: ${JSON.stringify(r)}`); assert(Math.abs(r.fps - want.fps) < 1, `${name}: ${JSON.stringify(r)}`); assert(r.prepared < 1100 + (set.warm || 0), `${name}: preparo de ${r.prepared} ms`);
  if (want.sharp) { assert.equal(r.sharp, want.sharp, name); assert(r.uneven < .6, `${name}: ${JSON.stringify(r)}`); assert.equal(r.news.length, 1, name); }
}
// Esquentou com a tela aberta: passa a menos quadros, regular, e fica anotado para a próxima abertura.
const hot = await device({ hz: 60, sea: 4, star: 4, later: 3.4 }); assert(hot.news.includes("pesada") && hot.fps > 25 && hot.fps < 35 && hot.uneven < .6, JSON.stringify(hot));
console.log("entry-pace: PASS aparelhos rápido, médio, simples, fraco, aquecido e com preparo demorado");
console.log("entry-pace: PASS 60, 90, 120 e 144 Hz com intervalos iguais");
