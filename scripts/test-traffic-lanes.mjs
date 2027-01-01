import assert from "node:assert/strict";
import { build } from "esbuild";

// Tráfego 3D, na estrada da NVU Intelligence e na da Serra do Mar: em 10 minutos de trânsito nenhum veículo encosta em outro, invade a mão contrária ou sai da pista.
const bundle = await build({ stdin: { contents: `export * from "./src/components/traffic/traffic"; export { QUEUE, lanesOf } from "./src/components/entry/serra/cars"; export { PLACES } from "./src/components/entry/serra/places";`, resolveDir: process.cwd(), loader: "ts" }, bundle: true, write: false, format: "esm", platform: "neutral" });
const { QUEUE, lanesOf, PLACES, lane, vehiclesAt, poseOf, HALF_ROAD, SCALE } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);
const LENGTH = { car: 4.55, suv: 4.55, truck: 8.9, tractor: 6.75, trailer: 13.2, bus: 12.6 }, HALF = { car: 1, suv: 1, truck: 1.42, tractor: 1.42, trailer: 1.32, bus: 1.42 };
const corners = part => { const { o, d, l } = poseOf(part), L = LENGTH[part.mesh], w = HALF[part.mesh]; assert(L, part.mesh); return [[0, -w], [L, -w], [L, w], [0, w]].map(([x, y]) => [0, 1].map(i => o[i] + (d[i] * x + l[i] * y) * SCALE)); };
const gap = (A, B) => { let g = -1e9; for (const [P, Q] of [[A, B], [B, A]]) for (let i = 0; i < 4; i++) { const a = P[i], b = P[(i + 1) % 4], n = [b[1] - a[1], a[0] - b[0]], h = Math.hypot(...n); g = Math.max(g, Math.min(...Q.map(q => ((q[0] - a[0]) * n[0] + (q[1] - a[1]) * n[1]) / h))); } return g; };
for (const [mode, lanes, queue] of [["v", { 1: lane("v", 1), "-1": lane("v", -1) }], ["h", { 1: lane("h", 1), "-1": lane("h", -1) }], ["serra v", lanesOf(PLACES.v), QUEUE], ["serra h", lanesOf(PLACES.h), QUEUE]]) {
  const line = side => Array.from({ length: Math.floor(lanes[side].total / .15) }, (_, i) => lanes[side].at(i * .15));
  const own = { 1: line(1), "-1": line(-1) }, near = (p, L) => { let b = 1e9; for (const q of L) { const d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2; if (d < b) b = d; } return Math.sqrt(b); };
  let same = 1e9, across = 1e9, astray = 0, samples = 0; const kinds = new Set();
  for (let t = 0; t < 600; t += .75) {
    const cars = vehiclesAt(lanes, t, queue).filter(c => c.tail > 0 && c.nose < c.lane.total).map(c => ({ c, boxes: c.parts.map(corners) })); samples += cars.length;
    cars.forEach(({ c, boxes }, i) => {
      kinds.add(c.kind);
      if (Math.round(t / .75) % 8 === 0) for (const b of boxes) for (const p of b) { assert(near(p, own[c.side]) < near(p, own[-c.side]), `${mode} ${t}s: ${c.kind} na mão contrária`); astray = Math.max(astray, near(p, own[c.side])); }
      for (const o of cars.slice(i + 1)) if (Math.abs(c.y - o.c.y) < 30) for (const a of boxes) for (const b of o.boxes) { const g = gap(a, b) / SCALE; if (c.side === o.c.side) same = Math.min(same, g); else across = Math.min(across, g); }
    });
  }
  assert(same > 5, `${mode}: ${same} m na mesma faixa`); assert(across > .3, `${mode}: ${across} m entre as mãos`); assert(astray < HALF_ROAD, `${mode}: ${astray} da faixa`);
  assert.deepEqual([...kinds].sort(), ["bus", "car", "suv", "tractor", "truck"]);
  console.log(`traffic-lanes ${mode}: PASS ${samples} posições, ${same.toFixed(1)} m na mesma faixa, ${across.toFixed(2)} m entre as mãos`);
}
