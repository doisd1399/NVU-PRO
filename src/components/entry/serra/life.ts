import type { Light } from "./light";
import type { Place } from "./places";

/**
 * A vida da Serra do Mar: onde está cada barco, ave e luz acesa no instante `t`. Só contas; quem desenha é scene.ts. De dia voam
 * gaivotas e um bando em V; à noite acendem as casas, os barcos e o farol.
 */
type P3 = number[];
type Day = Light & { day: number };
export type Mesh = { data: Float32Array; /** números por vértice */ step: number; /** vértices em uso */ count: number };
export const BOAT_STEP = 9, LIFE_STEP = 10;
export const boatMesh = (): Mesh => ({ data: new Float32Array(BOAT_STEP * 6 * 40), step: BOAT_STEP, count: 0 }), lifeMesh = (): Mesh => ({ data: new Float32Array(LIFE_STEP * 9000), step: LIFE_STEP, count: 0 });
/** O que cada triângulo é para o sombreador. */
const FEATHER = 0, GLOW = 1, BEAM = 2, WAKE = 3;

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (a: number, b: number, v: number) => { const k = clamp((v - a) / (b - a)); return k * k * (3 - 2 * k); };
/** Sorteio que não muda: cada bicho tem sempre o mesmo jeito. */
export const seed = (n: number) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };
const cross = (a: P3, b: P3) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a: P3) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, plus = (a: P3, b: P3, k: number) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

/* ---------- barcos ---------- */
/** Recortes em barcos-*.webp (1032×1536): esquerda, alto, largura, altura e tamanho em metros. */
const CUTS = { navio: [0, 0, 1024, 300, 250], veleiro: [0, 304, 384, 512, 15], veleiro2: [388, 304, 384, 512, 15], pesca: [0, 820, 512, 384, 17], lancha: [516, 820, 512, 256, 13] };
type Cut = keyof typeof CUTS;
/** Distância à frente, faixa de x, velocidade (metros por segundo), aumento para ser lido na tela, começo e opacidade. */
const BOATS: [Cut, number, number, number, number, number, number][] = [["navio", 1500, 1150, 7, .78, 0, 1], ["navio", 1750, 1400, -5.5, .72, 900, .9], ["veleiro", 470, 330, 2.6, 1.5, 120, 1], ["veleiro2", 560, 380, -2.1, 1.5, 330, 1], ["veleiro", 760, 520, 2.2, 1.6, 610, 1], ["pesca", 390, 260, 2.4, 1.35, 260, 1], ["pesca", 620, 400, -2, 1.5, 90, 1], ["lancha", 330, 460, -11, 1.3, 200, 1]];
export type Afloat = { name: Cut; x: number; y: number; speed: number; wide: number; seen: number; far: number };
export function boats(mesh: Mesh, road: "v" | "h", place: Place, t: number): Afloat[] {
  mesh.count = 0; const { cam, sea } = place, d = mesh.data, list: Afloat[] = [], v = road === "v", narrow = v ? .62 : 1;
  const put = (name: Cut, P: P3, wide: number, turned: boolean, haze: number, seen: number, lean = 0) => {
    const [x, y, w, h] = CUTS[name], tall = wide * h / w, u0 = (turned ? x + w : x) / 1032, u1 = (turned ? x : x + w) / 1032, v0 = y / 1536, base = (y + h * .965) / 1536, dx = P[0] - cam[0], dy = P[1] - cam[1], q = Math.hypot(dx, dy), X = [dy / q, -dx / q], half = wide / 2, e = tall * .965, c = Math.cos(lean), s = Math.sin(lean);
    const corner = (i: number, z: number, u: number, v: number, mirror: number) => { const side = i * half * c - z * s; let k = mesh.count++ * BOAT_STEP; d[k++] = P[0] + X[0] * side; d[k++] = P[1] + X[1] * side; d[k++] = P[2] + z * c + i * half * s; d[k++] = u; d[k++] = v; d[k++] = haze; d[k++] = seen; d[k++] = mirror; d[k] = w / 1032; };
    for (const r of name === "navio" ? [0] : [1, 0]) { const top = e * (r ? -.8 : 1); corner(-1, 0, u0, base, r); corner(1, 0, u1, base, r); corner(1, top, u1, v0, r); corner(-1, 0, u0, base, r); corner(1, top, u1, v0, r); corner(-1, top, u0, v0, r); }
  };
  BOATS.forEach(([name, y, reach, speed, zoom, from, solid], n) => {
    const f = reach * narrow, L = f * 2, q = (((from + t * speed) % L) + L) % L - f, x = cam[0] - y * (v ? .10 : .22) + q, far = Math.hypot(x - cam[0], y - cam[1]), small = name !== "navio", wide = CUTS[name][4] * zoom, seen = solid * ease(0, .05, (q + f) / L) * ease(1, .95, (q + f) / L);
    put(name, [x, y, sea + (small ? Math.sin(t * 1.1 + n) * .16 : 0)], wide, speed < 0, (1 - Math.exp(-far * .00030)) * .9, seen, small ? Math.sin(t * .9 + n * 2) * .022 : 0); list.push({ name, x, y, speed, wide, seen, far });
  });
  return list;
}

/* ---------- aves e luzes ---------- */
/** Lugar de cada figura no desenho das penas (512×512). */
const box = (x: number, y: number, w: number, h: number) => [x / 512, y / 512, (x + w) / 512, (y + h) / 512];
const WINGS = { gaivota: box(0, 0, 256, 112), fragata: box(0, 224, 256, 112) }, PLAIN = [.968, .968, .968, .968], WHOLE = [-1, -1, 1, 1], WHITE = [1, 1, 1];
export function life(mesh: Mesh, road: "v" | "h", place: Place, t: number, light: Day, afloat: Afloat[]) {
  mesh.count = 0; const { cam, sea, az, houses, lighthouse, lamps } = place, { day } = light, v = road === "v", D = mesh.data;
  const point = (P: P3, u: number, w: number, c: P3, a: number, kind: number) => { if (mesh.count >= 8990) return; let i = mesh.count++ * LIFE_STEP; D[i++] = P[0]; D[i++] = P[1]; D[i++] = P[2] || 0; D[i++] = u; D[i++] = w; D[i++] = c[0]; D[i++] = c[1]; D[i++] = c[2]; D[i++] = a; D[i] = kind; };
  const sheet = (A: P3, B: P3, C: P3, E: P3, [u0, v0, u1, v1]: number[], c: P3, a: number, kind: number) => { point(A, u0, v0, c, a, kind); point(B, u1, v0, c, a, kind); point(C, u1, v1, c, a, kind); point(A, u0, v0, c, a, kind); point(C, u1, v1, c, a, kind); point(E, u0, v1, c, a, kind); };
  const glow = (P: P3, r: number, c: P3, a: number) => { const w = unit(plus(cam, P, -1)), X = unit(cross([0, 0, 1], w)), Y = cross(w, X), k = (i: number, j: number) => plus(plus(P, X, r * i), Y, r * j); sheet(k(-1, -1), k(1, -1), k(1, 1), k(-1, 1), WHOLE, c, a, GLOW); };
  /** Ave inteira: corpo, cauda e duas asas em três partes que dobram no bater. */
  const bird = (P: P3, heading: P3, roll: number, beat: number, size: number, kind: keyof typeof WINGS, color: P3, seen: number) => {
    const f = unit(heading); let s = unit(cross(f, [0, 0, 1])), u = cross(s, f); const cr = Math.cos(roll), sr = Math.sin(roll); [s, u] = [plus(s.map(n => n * cr), u, sr), plus(u.map(n => n * cr), s, -sr)];
    const at = (x: number, y: number, z: number) => [0, 1, 2].map(i => P[i] + (f[i] * x + s[i] * y + u[i] * z) * size), uv = WINGS[kind];
    const shape = [[.46, .01], [.36, .055], [.16, .085], [-.10, .08], [-.34, .035], [-.44, .012]];
    for (let n = 0; n < shape.length - 1; n++) for (let k = 0; k < 6; k++) { const [x0, r0] = shape[n], [x1, r1] = shape[n + 1], a = k * Math.PI / 3, b = a + Math.PI / 3, lit = .62 + .38 * Math.sin(a + .5), c = (n === 0 ? [.85, .55, .12] : color).map(c => c * lit); sheet(at(x0, Math.cos(a) * r0, Math.sin(a) * r0), at(x1, Math.cos(a) * r1, Math.sin(a) * r1), at(x1, Math.cos(b) * r1, Math.sin(b) * r1), at(x0, Math.cos(b) * r0, Math.sin(b) * r0), PLAIN, c, seen, FEATHER); }
    sheet(at(-.34, -.07, 0), at(-.62, -.13, 0), at(-.62, .13, 0), at(-.34, .07, 0), PLAIN, color, seen, FEATHER);
    const a1 = beat * .75 + .10, a2 = a1 - .35 - .45 * beat, deep = kind === "fragata" ? .30 : .27, parts = kind === "fragata" ? [.42, .50, .55] : [.36, .44, .42];
    for (const l of [-1, 1]) {
      let y = .06, z = .03, x = .20, u0 = 0;
      [a1, mix(a1, a2, .6), a2].forEach((g, n) => {
        const y1 = y + Math.cos(g) * parts[n], z1 = z + Math.sin(g) * parts[n], x1 = x + (n === 0 ? .05 : -.09), u1 = (n + 1) / 3, w0 = deep * (n === 0 ? 1 : n === 1 ? 1.04 : .96), w1 = deep * (n === 2 ? .55 : n === 0 ? 1.04 : .96), lit = .70 + .30 * Math.cos(g) * (g > 0 ? 1 : .85), c = [lit, lit, lit];
        const U = (k: number) => mix(uv[0], uv[2], k), A = at(x, y * l, z), B = at(x1, y1 * l, z1), C = at(x1 - w1, y1 * l, z1 - .01), E = at(x - w0, y * l, z - .01);
        point(A, U(u0), uv[1], c, seen, FEATHER); point(B, U(u1), uv[1], c, seen, FEATHER); point(C, U(u1), uv[3], c, seen, FEATHER); point(A, U(u0), uv[1], c, seen, FEATHER); point(C, U(u1), uv[3], c, seen, FEATHER); point(E, U(u0), uv[3], c, seen, FEATHER); x = x1; y = y1; z = z1; u0 = u1;
      });
    }
  };

  // Esteiras dos barcos.
  for (const b of afloat) { const s = Math.sign(b.speed), ship = b.name === "navio", L = b.wide * (b.name === "lancha" ? 5.5 : ship ? 2.2 : 2.4), w = b.wide * (ship ? .22 : .5), x = b.x + s * b.wide * .30, z = sea + .08; sheet([x, b.y - w, z], [x, b.y + w, z], [x - s * L, b.y + w * 1.5, z], [x - s * L, b.y - w * 1.5, z], [-1, 0, 1, 1], WHITE, b.seen * (b.name === "lancha" ? .9 : .5), WAKE); }
  const awake = ease(.12, .5, day), night = ease(.75, .15, day);
  if (awake > .01) {
    // Gaivotas planam em círculos largos sobre a baía e batem asas de vez em quando.
    for (let n = 0; n < 6; n++) { const a = seed(n), b = seed(n + 40), r = 15 + a * 26, w = (.16 + b * .10) * (n % 2 ? 1 : -1), g = t * w + n * 2.4, cx = (v ? -20 : -46) + (seed(n + 9) - .5) * (v ? 34 : 74), cy = 96 + seed(n + 21) * 90, z = 8 + b * 20 + Math.sin(t * .37 + n) * 3; bird([cx + Math.cos(g) * r, cy + Math.sin(g) * r * 1.3, z], [-Math.sin(g) * w, Math.cos(g) * w * 1.3, Math.cos(t * .37 + n) * .03], (w > 0 ? -1 : 1) * .38, mix(.12, Math.sin(t * 7.5 + n * 3), ease(-.1, .5, Math.sin(t * .31 + n * 1.7)) * .85), 2.3, "gaivota", [.92, .94, .95], awake); }
    // Bando em V, alto, cruzando o céu.
    { const k = (t * 5.2) % 620 - 310; for (let n = 0; n < 11; n++) { const l = n === 0 ? 0 : n % 2 ? 1 : -1, r = Math.ceil(n / 2); bird([k - r * 5.4, 330 + l * r * 5.2, (v ? 74 : 62) + Math.sin(t * .5 + r * .6) * 1.1 + r * .3], [1, .05, 0], 0, Math.sin(t * 4.2 - r * .7) * .8, 3.1, "fragata", [.05, .05, .055], awake * ease(0, 40, 310 - Math.abs(k)) * .95); } }
  }
  // Luzes: casas da costa, postes, barcos e o farol, com a lente girando.
  if (light.lamps > .3) {
    const f = ease(.3, .9, light.lamps);
    houses.forEach((c, n) => glow(c, 1.9, [1, .72 + .1 * seed(n), .38], f * (.55 + .25 * seed(n + 7)) * (.92 + .08 * Math.sin(t * 2 + n * 9))));
    for (const p of lamps) glow([p[0], p[1], p[2] + .1], 1.5, [1, .80, .52], f * .42);
    for (const b of afloat) glow([b.x, b.y - 1, sea + b.wide * (b.name === "navio" ? .25 : b.name.startsWith("vel") ? 1.16 : .34)], b.far * .010, [1, .93, .80], f * .7 * b.seen);
    for (const turn of [0, Math.PI]) { const g = t * .62 + turn, dx = Math.cos(g), dy = Math.sin(g), ahead = -(dx * (lighthouse[0] - cam[0]) + dy * (lighthouse[1] - cam[1])) / Math.hypot(lighthouse[0] - cam[0], lighthouse[1] - cam[1]), end = [lighthouse[0] + dx * 330, lighthouse[1] + dy * 330, lighthouse[2] - 6];
      if (ahead > -.9) sheet(plus(lighthouse, [0, 0, 1], -1.2), plus(lighthouse, [0, 0, 1], 1.2), plus(end, [0, 0, 1], 21), plus(end, [0, 0, 1], -21), [-1, 0, 1, 1], [1, .95, .80], f * (.16 + .20 * Math.max(0, ahead)), BEAM);
      const eye = Math.max(0, ahead) ** 26; glow(lighthouse, 7 + eye * 17, [1, .93, .76], f * (.35 + eye * .5)); }
  }
  // Avião alto, à noite: luzes piscando.
  const k = (t % 75) / 75, a = mix(az + .55, az - .75, k), e = (v ? .30 : .235) + k * .035, toward = (a: number, e: number) => plus(cam, [Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e)], 2900), P = toward(a, e), seen = ease(0, .06, k) * ease(1, .94, k);
  if (night > .3) { glow(P, 20, WHITE, (.12 + (t % 1.3 < .09 ? 1 : 0)) * night * seen); glow(plus(P, [9, 0, 0], 1), 12, [1, .15, .1], .6 * night * seen); }
}

/* ---------- desenho das asas (feito uma vez) ---------- */
export function feathers(): OffscreenCanvas | HTMLCanvasElement {
  const c = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(512, 512) : Object.assign(document.createElement("canvas"), { width: 512, height: 512 }), x = c.getContext("2d") as CanvasRenderingContext2D;
  // asa: raiz à esquerda, ponta à direita. penas primárias em leque, coberteiras por cima
  const asa = (y0: number, cores: string[], ponta: string, longa: number) => { x.save(); x.translate(0, y0); x.lineJoin = "round";
    for (let n = 0; n < 15; n++) { const k = n / 14, bx = 8 + k * 178, cx = bx + 14 + k * k * 58, cy = 92 - k * k * 40 + (n < 9 ? 0 : longa), g = x.createLinearGradient(bx, 34, cx, cy); g.addColorStop(0, cores[1]); g.addColorStop(.62, cores[2]); g.addColorStop(1, k > .55 ? ponta : cores[2]);
      x.fillStyle = g; x.beginPath(); x.moveTo(bx - 9, 30); x.quadraticCurveTo(cx - 14, cy - 26, cx - 3, cy); x.quadraticCurveTo(cx + 7, cy - 6, bx + 13, 28); x.fill(); x.strokeStyle = "#00000038"; x.lineWidth = 1; x.stroke(); }
    const g = x.createLinearGradient(0, 14, 0, 62); g.addColorStop(0, cores[0]); g.addColorStop(1, cores[1]); x.fillStyle = g; x.beginPath(); x.moveTo(0, 22); x.quadraticCurveTo(84, 2, 196, 22); x.quadraticCurveTo(236, 34, 250, 52); x.quadraticCurveTo(180, 44, 118, 56); x.quadraticCurveTo(50, 66, 0, 60); x.fill(); x.restore(); };
  asa(0, ["#f3f5f6", "#cfd6da", "#b4bec4"], "#22282c", 8); asa(224, ["#2b2d30", "#1b1d1f", "#141618"], "#0c0d0e", 12);
  x.fillStyle = "#fff"; x.fillRect(480, 480, 32, 32); return c;
}
