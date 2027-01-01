import type { Light } from "./light";
import type { Place } from "./places";

/**
 * A vida da Serra do Mar: onde está cada barco, golfinho, ave, folha, vaga-lume e luz acesa no instante `t`. Só contas; quem desenha é
 * scene.ts. De dia voam gaivotas, um bando em V e um casal de araras; à noite acendem vaga-lumes, casas, barcos e o farol.
 */
type P3 = number[];
type Day = Light & { day: number };
export type Mesh = { data: Float32Array; /** números por vértice */ step: number; /** vértices em uso */ count: number };
export const BOAT_STEP = 9, LIFE_STEP = 10;
export const boatMesh = (): Mesh => ({ data: new Float32Array(BOAT_STEP * 6 * 40), step: BOAT_STEP, count: 0 }), lifeMesh = (): Mesh => ({ data: new Float32Array(LIFE_STEP * 14000), step: LIFE_STEP, count: 0 });
/** O que cada triângulo é para o sombreador. Abaixo de 10 fica na paisagem; daí em diante, na frente dela, em pontos da placa. */
const FEATHER = 0, GLOW = 1, BEAM = 2, WAKE = 3, SPRAY = 4, NEAR_LEAF = 10, FIREFLY = 11, DUST = 12;

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (a: number, b: number, v: number) => { const k = clamp((v - a) / (b - a)); return k * k * (3 - 2 * k); };
/** Sorteio que não muda: cada bicho tem sempre o mesmo jeito. */
export const seed = (n: number) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };
const cross = (a: P3, b: P3) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a: P3) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, plus = (a: P3, b: P3, k: number) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

/* ---------- barcos ---------- */
/** Recortes em barcos-*.webp (1032×1536): esquerda, alto, largura, altura e tamanho em metros. */
const CUTS = { navio: [0, 0, 1024, 300, 250], veleiro: [0, 304, 384, 512, 15], veleiro2: [388, 304, 384, 512, 15], pesca: [0, 820, 512, 384, 17], lancha: [516, 820, 512, 256, 13], golfinho: [516, 1080, 512, 320, 4.4], cauda: [0, 1208, 384, 320, 7] };
type Cut = keyof typeof CUTS;
/** Distância à frente, faixa de x, velocidade (metros por segundo), aumento para ser lido na tela, começo e opacidade. */
const BOATS: [Cut, number, number, number, number, number, number][] = [["navio", 1500, 1150, 7, .78, 0, 1], ["navio", 1750, 1400, -5.5, .72, 900, .9], ["veleiro", 470, 330, 2.6, 1.5, 120, 1], ["veleiro2", 560, 380, -2.1, 1.5, 330, 1], ["veleiro", 760, 520, 2.2, 1.6, 610, 1], ["pesca", 390, 260, 2.4, 1.35, 260, 1], ["pesca", 620, 400, -2, 1.5, 90, 1], ["lancha", 330, 460, -11, 1.3, 200, 1]];
export type Afloat = { kind: "barco"; name: Cut; x: number; y: number; speed: number; wide: number; seen: number; far: number } | { kind: "salto"; x: number; y: number; at: number; seen: number } | { kind: "baleia"; x: number; y: number; seen: number } | { kind: "sopro"; x: number; y: number; at: number };
export function boats(mesh: Mesh, road: "v" | "h", place: Place, t: number): Afloat[] {
  mesh.count = 0; const { cam, sea } = place, d = mesh.data, list: Afloat[] = [], v = road === "v", narrow = v ? .62 : 1;
  const put = (name: Cut, P: P3, wide: number, turned: boolean, haze: number, seen: number, lean = 0) => {
    const [x, y, w, h] = CUTS[name], tall = wide * h / w, u0 = (turned ? x + w : x) / 1032, u1 = (turned ? x : x + w) / 1032, v0 = y / 1536, base = (y + h * .965) / 1536, dx = P[0] - cam[0], dy = P[1] - cam[1], q = Math.hypot(dx, dy), X = [dy / q, -dx / q], half = wide / 2, e = tall * .965, c = Math.cos(lean), s = Math.sin(lean);
    const corner = (i: number, z: number, u: number, v: number, mirror: number) => { const side = i * half * c - z * s; let k = mesh.count++ * BOAT_STEP; d[k++] = P[0] + X[0] * side; d[k++] = P[1] + X[1] * side; d[k++] = P[2] + z * c + i * half * s; d[k++] = u; d[k++] = v; d[k++] = haze; d[k++] = seen; d[k++] = mirror; d[k] = w / 1032; };
    for (const r of name === "navio" ? [0] : [1, 0]) { const top = e * (r ? -.8 : 1); corner(-1, 0, u0, base, r); corner(1, 0, u1, base, r); corner(1, top, u1, v0, r); corner(-1, 0, u0, base, r); corner(1, top, u1, v0, r); corner(-1, top, u0, v0, r); }
  };
  BOATS.forEach(([name, y, reach, speed, zoom, from, solid], n) => {
    const f = reach * narrow, L = f * 2, q = (((from + t * speed) % L) + L) % L - f, x = cam[0] - y * (v ? .10 : .22) + q, far = Math.hypot(x - cam[0], y - cam[1]), small = name !== "navio", wide = CUTS[name][4] * zoom, seen = solid * ease(0, .05, (q + f) / L) * ease(1, .95, (q + f) / L);
    put(name, [x, y, sea + (small ? Math.sin(t * 1.1 + n) * .16 : 0)], wide, speed < 0, (1 - Math.exp(-far * .00030)) * .9, seen, small ? Math.sin(t * .9 + n * 2) * .022 : 0); list.push({ kind: "barco", name, x, y, speed, wide, seen, far });
  });
  // Golfinhos: três saltos em sequência, depois sossegam.
  const home = v ? [-26, 292] : [-78, 268];
  for (let n = 0; n < 4; n++) {
    const k = ((t + n * .62) % 13) / 1.5, jump = Math.floor(k); if (jump >= 3) continue;
    const at = k - jump, x = home[0] + (jump + at) * 11 + n * 5.5 - 16, h = Math.sin(at * Math.PI) * 5.2 - 2.6;
    if (h > -2.4) put("golfinho", [x, home[1] + n * 4, sea + h], 9.5, false, .08, ease(-2.4, -1.2, h), -Math.cos(at * Math.PI) * .62);
    list.push({ kind: "salto", x, y: home[1] + n * 4 - .5, at, seen: Math.abs(at - .5) > .3 ? 1 : 0 });
  }
  // A cauda da baleia sobe devagar e some na água; depois, o sopro.
  const k = (t % 46) / 9;
  if (k < 1) { const [x, y] = v ? [-64, 620] : [-250, 560]; put("cauda", [x, y, sea + Math.sin(k * Math.PI) * 9 - 9], 19, false, .15, ease(0, .12, k) * ease(1, .88, k), (k - .5) * .25); list.push({ kind: "baleia", x, y: y - 1, seen: Math.sin(k * Math.PI) }); }
  else if (k < 1.7) { const [x, y] = v ? [-50, 640] : [-222, 575]; list.push({ kind: "sopro", x, y, at: (k - 1) / .7 }); }
  return list;
}

/* ---------- aves, folhas e luzes ---------- */
/** Lugar de cada figura no desenho das penas (512×512). */
const box = (x: number, y: number, w: number, h: number) => [x / 512, y / 512, (x + w) / 512, (y + h) / 512];
const WINGS = { gaivota: box(0, 0, 256, 112), arara: box(0, 112, 256, 112), fragata: box(0, 224, 256, 112) }, TAIL = box(0, 338, 256, 48), LEAF = box(268, 0, 108, 80), BUTTERFLY = box(270, 92, 118, 146), PLAIN = [.968, .968, .968, .968], WHOLE = [-1, -1, 1, 1], WHITE = [1, 1, 1];
export type LifeView = { /** a paisagem em pontos da tela e o pedaço dela que o Acesso mostra: x, y, largura, altura */ window: number[]; t: number; light: Day };
export function life(mesh: Mesh, road: "v" | "h", place: Place, view: LifeView, afloat: Afloat[]) {
  mesh.count = 0; const { cam, sea, az, houses, lighthouse, lamps } = place, { t, light } = view, { day } = light, v = road === "v", D = mesh.data;
  const point = (P: P3, u: number, w: number, c: P3, a: number, kind: number) => { if (mesh.count >= 13990) return; let i = mesh.count++ * LIFE_STEP; D[i++] = P[0]; D[i++] = P[1]; D[i++] = P[2] || 0; D[i++] = u; D[i++] = w; D[i++] = c[0]; D[i++] = c[1]; D[i++] = c[2]; D[i++] = a; D[i] = kind; };
  const sheet = (A: P3, B: P3, C: P3, E: P3, [u0, v0, u1, v1]: number[], c: P3, a: number, kind: number) => { point(A, u0, v0, c, a, kind); point(B, u1, v0, c, a, kind); point(C, u1, v1, c, a, kind); point(A, u0, v0, c, a, kind); point(C, u1, v1, c, a, kind); point(E, u0, v1, c, a, kind); };
  const glow = (P: P3, r: number, c: P3, a: number) => { const w = unit(plus(cam, P, -1)), X = unit(cross([0, 0, 1], w)), Y = cross(w, X), k = (i: number, j: number) => plus(plus(P, X, r * i), Y, r * j); sheet(k(-1, -1), k(1, -1), k(1, 1), k(-1, 1), WHOLE, c, a, GLOW); };
  /** Ave inteira: corpo, cauda e duas asas em três partes que dobram no bater. */
  const bird = (P: P3, heading: P3, roll: number, beat: number, size: number, kind: keyof typeof WINGS, color: P3, seen: number) => {
    const f = unit(heading); let s = unit(cross(f, [0, 0, 1])), u = cross(s, f); const cr = Math.cos(roll), sr = Math.sin(roll); [s, u] = [plus(s.map(n => n * cr), u, sr), plus(u.map(n => n * cr), s, -sr)];
    const at = (x: number, y: number, z: number) => [0, 1, 2].map(i => P[i] + (f[i] * x + s[i] * y + u[i] * z) * size), uv = WINGS[kind], macaw = kind === "arara";
    const shape = macaw ? [[.50, .015], [.42, .075], [.22, .115], [-.05, .115], [-.32, .05], [-.42, .015]] : [[.46, .01], [.36, .055], [.16, .085], [-.10, .08], [-.34, .035], [-.44, .012]];
    for (let n = 0; n < shape.length - 1; n++) for (let k = 0; k < 6; k++) { const [x0, r0] = shape[n], [x1, r1] = shape[n + 1], a = k * Math.PI / 3, b = a + Math.PI / 3, lit = .62 + .38 * Math.sin(a + .5), c = (n === 0 ? macaw ? [.75, .70, .62] : [.85, .55, .12] : color).map(c => c * lit); sheet(at(x0, Math.cos(a) * r0, Math.sin(a) * r0), at(x1, Math.cos(a) * r1, Math.sin(a) * r1), at(x1, Math.cos(b) * r1, Math.sin(b) * r1), at(x0, Math.cos(b) * r0, Math.sin(b) * r0), PLAIN, c, seen, FEATHER); }
    if (macaw) sheet(at(-.30, -.10, 0), at(-1.15, -.10, -.06), at(-1.15, .10, -.06), at(-.30, .10, 0), TAIL, WHITE, seen, FEATHER); else sheet(at(-.34, -.07, 0), at(-.62, -.13, 0), at(-.62, .13, 0), at(-.34, .07, 0), PLAIN, color, seen, FEATHER);
    const a1 = beat * .75 + .10, a2 = a1 - .35 - .45 * beat, deep = macaw ? .40 : kind === "fragata" ? .30 : .27, parts = macaw ? [.34, .34, .32] : kind === "fragata" ? [.42, .50, .55] : [.36, .44, .42];
    for (const l of [-1, 1]) {
      let y = .06, z = .03, x = .20, u0 = 0;
      [a1, mix(a1, a2, .6), a2].forEach((g, n) => {
        const y1 = y + Math.cos(g) * parts[n], z1 = z + Math.sin(g) * parts[n], x1 = x + (n === 0 ? .05 : -.09), u1 = (n + 1) / 3, w0 = deep * (n === 0 ? 1 : n === 1 ? 1.04 : .96), w1 = deep * (n === 2 ? .55 : n === 0 ? 1.04 : .96), lit = .70 + .30 * Math.cos(g) * (g > 0 ? 1 : .85), c = [lit, lit, lit];
        const U = (k: number) => mix(uv[0], uv[2], k), A = at(x, y * l, z), B = at(x1, y1 * l, z1), C = at(x1 - w1, y1 * l, z1 - .01), E = at(x - w0, y * l, z - .01);
        point(A, U(u0), uv[1], c, seen, FEATHER); point(B, U(u1), uv[1], c, seen, FEATHER); point(C, U(u1), uv[3], c, seen, FEATHER); point(A, U(u0), uv[1], c, seen, FEATHER); point(C, U(u1), uv[3], c, seen, FEATHER); point(E, U(u0), uv[3], c, seen, FEATHER); x = x1; y = y1; z = z1; u0 = u1;
      });
    }
  };

  // Esteiras, respingos e o sopro da baleia.
  for (const b of afloat) {
    if (b.kind === "barco") { const s = Math.sign(b.speed), ship = b.name === "navio", L = b.wide * (b.name === "lancha" ? 5.5 : ship ? 2.2 : 2.4), w = b.wide * (ship ? .22 : .5), x = b.x + s * b.wide * .30, z = sea + .08; sheet([x, b.y - w, z], [x, b.y + w, z], [x - s * L, b.y + w * 1.5, z], [x - s * L, b.y - w * 1.5, z], [-1, 0, 1, 1], WHITE, b.seen * (b.name === "lancha" ? .9 : .5), WAKE); }
    else if (b.kind === "salto") { if (b.seen) { const r = 2.6 + 2 * (b.at > .5 ? (b.at - .8) * 5 : 1 - b.at * 5); sheet([b.x - r, b.y, sea - .5], [b.x + r, b.y, sea - .5], [b.x + r, b.y, sea + r * .9], [b.x - r, b.y, sea + r * .9], WHOLE, WHITE, .75, SPRAY); } }
    else if (b.kind === "baleia") sheet([b.x - 11, b.y - 3, sea + .1], [b.x + 11, b.y - 3, sea + .1], [b.x + 11, b.y, sea + 3], [b.x - 11, b.y, sea + 3], WHOLE, WHITE, b.seen * .7, SPRAY);
    else { const k = b.at, r = 2 + k * 5; sheet([b.x - r + k * 4, b.y, sea], [b.x + r + k * 4, b.y, sea], [b.x + r + k * 4, b.y, sea + 6 + k * 9], [b.x - r + k * 4, b.y, sea + 6 + k * 9], WHOLE, WHITE, (1 - k) * .75, SPRAY); }
  }
  const awake = ease(.12, .5, day), night = ease(.75, .15, day);
  if (awake > .01) {
    // Gaivotas planam em círculos largos sobre a baía e batem asas de vez em quando.
    for (let n = 0; n < 9; n++) { const a = seed(n), b = seed(n + 40), r = 15 + a * 26, w = (.16 + b * .10) * (n % 2 ? 1 : -1), g = t * w + n * 2.4, cx = (v ? -20 : -46) + (seed(n + 9) - .5) * (v ? 34 : 74), cy = 96 + seed(n + 21) * 90, z = 8 + b * 20 + Math.sin(t * .37 + n) * 3; bird([cx + Math.cos(g) * r, cy + Math.sin(g) * r * 1.3, z], [-Math.sin(g) * w, Math.cos(g) * w * 1.3, Math.cos(t * .37 + n) * .03], (w > 0 ? -1 : 1) * .38, mix(.12, Math.sin(t * 7.5 + n * 3), ease(-.1, .5, Math.sin(t * .31 + n * 1.7)) * .85), 2.3, "gaivota", [.92, .94, .95], awake); }
    // Bando em V, alto, cruzando o céu.
    { const k = (t * 5.2) % 620 - 310; for (let n = 0; n < 11; n++) { const l = n === 0 ? 0 : n % 2 ? 1 : -1, r = Math.ceil(n / 2); bird([k - r * 5.4, 330 + l * r * 5.2, (v ? 74 : 62) + Math.sin(t * .5 + r * .6) * 1.1 + r * .3], [1, .05, 0], 0, Math.sin(t * 4.2 - r * .7) * .8, 3.1, "fragata", [.05, .05, .055], awake * ease(0, 40, 310 - Math.abs(k)) * .95); } }
    // Um casal de araras passa perto, sobre a estrada.
    { const k = (t % 34) / 11; if (k < 1) for (let n = 0; n < 2; n++) { const q = k - n * .045; bird([mix(v ? 20 : 44, v ? -20 : -36, q), mix(22, 58, q) + n * 2.2, mix(9, 17, q) + Math.sin(t * 1.3 + n) * .5 + n * .9], [v ? -40 : -80, 36, 8 + Math.cos(t * 1.3 + n) * 3], .12, Math.sin(t * 9.5 + n * 1.9) * .95, v ? 1.25 : 1.6, "arara", [.82, .10, .06], awake); } }
  }
  const [X0, Y0, W, H] = view.window, unitOf = Math.min(W, H) / 430, spot = (x: number, y: number, r: number, c: P3, a: number, kind: number) => sheet([X0 + x - r, Y0 + y - r], [X0 + x + r, Y0 + y - r], [X0 + x + r, Y0 + y + r], [X0 + x - r, Y0 + y + r], WHOLE, c, a, kind);
  const flat = (x: number, y: number, A: number[], B: number[], uv: number[], c: P3, a: number) => sheet([X0 + x - A[0] - B[0], Y0 + y - A[1] - B[1]], [X0 + x + A[0] - B[0], Y0 + y + A[1] - B[1]], [X0 + x + A[0] + B[0], Y0 + y + A[1] + B[1]], [X0 + x - A[0] + B[0], Y0 + y - A[1] + B[1]], uv, c, a, NEAR_LEAF);
  // Borboletas azuis na mata, de dia.
  if (awake > .3 && light.land[0] > .3) for (let n = 0; n < 3; n++) {
    const x = W * (v ? [.80, .16, .62] : [.60, .90, .74])[n] + (Math.sin(t * .23 + n * 2) * 46 + Math.sin(t * 1.1 + n) * 12) * unitOf, y = H * (v ? [.60, .55, .66] : [.86, .62, .78])[n] + (Math.sin(t * .31 + n * 5) * 26 + Math.sin(t * 2.3 + n) * 7) * unitOf, open = Math.abs(Math.cos(t * 9 + n * 2)) * .9 + .1, r = (6.5 + n) * unitOf, g = Math.sin(t * .4 + n) * .5;
    for (const side of [-1, 1]) { const A = [Math.cos(g) * side * open * r / 2, Math.sin(g) * side * open * r / 2]; flat(x + A[0], y + A[1], A, [-Math.sin(g) * r * 1.2, Math.cos(g) * r * 1.2], BUTTERFLY, WHITE, awake); }
  }
  // Folhas soltas no vento.
  if (day > .2) for (let n = 0; n < 7; n++) { const k = ((t + n * 3.7) % (9 + seed(n) * 6)) / (9 + seed(n) * 6), r = (4.5 + seed(n + 8) * 3.5) * unitOf, g = t * (1 + seed(n)) + n, tip = Math.sin(t * 2.1 + n * 2) * .8; flat(W * (1.08 - k * (.7 + seed(n + 3) * .5)), H * (.30 + seed(n + 5) * .45 + k * .28) + Math.sin(t * 1.4 + n) * 16 * unitOf, [Math.cos(g) * r, Math.sin(g) * r], [-Math.sin(g) * r * .7 * tip, Math.cos(g) * r * .7 * tip], LEAF, n % 3 ? WHITE : [1.6, 1.1, .5], day * ease(0, .1, k) * ease(1, .85, k) * .9); }
  // Pólen de dia, poeira dourada no fim da tarde.
  if (day > .1) { const gold = light.land[1]; for (let n = 0; n < 46; n++) { const a = seed(n + 60), close = a > .86; spot((seed(n) * W * 1.2 + t * (5 + a * 9) * unitOf) % (W * 1.2) - W * .1, H * (.28 + .66 * seed(n + 100)) + Math.sin(t * (.3 + a * .4) + n) * 18 * unitOf, (close ? 5 + a * 6 : 1 + a * 1.5) * unitOf, gold > .3 ? [1, .74, .36] : [1, .98, .86], (close ? .10 : .42) * (.5 + .5 * Math.sin(t * (.8 + a) + n * 1.7)) * mix(.45, 1, gold), DUST); } }
  // Vaga-lumes à noite: acendem e apagam entre as árvores.
  if (night > .05) for (let n = 0; n < 34; n++) { const a = seed(n + 200), lit = Math.max(0, Math.sin(t * (.7 + a * .7) + n * 2.4)) ** 3; if (lit > .02) spot(W * seed(n + 220) + Math.sin(t * (.22 + a * .2) + n * 3) * 30 * unitOf, H * mix(v ? .47 : .52, v ? .80 : .98, seed(n + 240)) + Math.sin(t * (.35 + a * .3) + n) * 16 * unitOf, (6 + a * 7) * unitOf, [.72, 1, .34], lit * night * .85, FIREFLY); }
  // Luzes: casas da costa, postes, barcos e o farol, com a lente girando.
  if (light.lamps > .3) {
    const f = ease(.3, .9, light.lamps);
    houses.forEach((c, n) => glow(c, 1.9, [1, .72 + .1 * seed(n), .38], f * (.55 + .25 * seed(n + 7)) * (.92 + .08 * Math.sin(t * 2 + n * 9))));
    for (const p of lamps) glow([p[0], p[1], p[2] + .1], 1.5, [1, .80, .52], f * .42);
    for (const b of afloat) if (b.kind === "barco") glow([b.x, b.y - 1, sea + b.wide * (b.name === "navio" ? .25 : b.name.startsWith("vel") ? 1.16 : .34)], b.far * .010, [1, .93, .80], f * .7 * b.seen);
    for (const turn of [0, Math.PI]) { const g = t * .62 + turn, dx = Math.cos(g), dy = Math.sin(g), ahead = -(dx * (lighthouse[0] - cam[0]) + dy * (lighthouse[1] - cam[1])) / Math.hypot(lighthouse[0] - cam[0], lighthouse[1] - cam[1]), end = [lighthouse[0] + dx * 330, lighthouse[1] + dy * 330, lighthouse[2] - 6];
      if (ahead > -.9) sheet(plus(lighthouse, [0, 0, 1], -1.2), plus(lighthouse, [0, 0, 1], 1.2), plus(end, [0, 0, 1], 21), plus(end, [0, 0, 1], -21), [-1, 0, 1, 1], [1, .95, .80], f * (.16 + .20 * Math.max(0, ahead)), BEAM);
      const eye = Math.max(0, ahead) ** 26; glow(lighthouse, 7 + eye * 17, [1, .93, .76], f * (.35 + eye * .5)); }
  }
  // Avião alto: luzes piscando à noite, rastro branco de dia.
  const k = (t % 75) / 75, a = mix(az + .55, az - .75, k), e = (v ? .30 : .235) + k * .035, toward = (a: number, e: number) => plus(cam, [Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e)], 2900), P = toward(a, e), seen = ease(0, .06, k) * ease(1, .94, k);
  if (night > .3) { glow(P, 20, WHITE, (.12 + (t % 1.3 < .09 ? 1 : 0)) * night * seen); glow(plus(P, [9, 0, 0], 1), 12, [1, .15, .1], .6 * night * seen); }
  if (day > .3) { const Q = toward(a + .16, e - .009); sheet(plus(P, [0, 0, 1.6], 1), plus(P, [0, 0, -1.6], 1), plus(Q, [0, 0, -7], 1), plus(Q, [0, 0, 7], 1), [-1, 0, 1, 1], [1, .97, .93], .75 * day * seen, BEAM); glow(P, 9, WHITE, .8 * day * seen); }
}

/* ---------- desenho das penas, folhas e asas (feito uma vez) ---------- */
export function feathers(): OffscreenCanvas | HTMLCanvasElement {
  const c = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(512, 512) : Object.assign(document.createElement("canvas"), { width: 512, height: 512 }), x = c.getContext("2d") as CanvasRenderingContext2D;
  // asa: raiz à esquerda, ponta à direita. penas primárias em leque, coberteiras por cima
  const asa = (y0: number, cores: string[], ponta: string, longa: number) => { x.save(); x.translate(0, y0); x.lineJoin = "round";
    for (let n = 0; n < 15; n++) { const k = n / 14, bx = 8 + k * 178, cx = bx + 14 + k * k * 58, cy = 92 - k * k * 40 + (n < 9 ? 0 : longa), g = x.createLinearGradient(bx, 34, cx, cy); g.addColorStop(0, cores[1]); g.addColorStop(.62, cores[2]); g.addColorStop(1, k > .55 ? ponta : cores[2]);
      x.fillStyle = g; x.beginPath(); x.moveTo(bx - 9, 30); x.quadraticCurveTo(cx - 14, cy - 26, cx - 3, cy); x.quadraticCurveTo(cx + 7, cy - 6, bx + 13, 28); x.fill(); x.strokeStyle = "#00000038"; x.lineWidth = 1; x.stroke(); }
    const g = x.createLinearGradient(0, 14, 0, 62); g.addColorStop(0, cores[0]); g.addColorStop(1, cores[1]); x.fillStyle = g; x.beginPath(); x.moveTo(0, 22); x.quadraticCurveTo(84, 2, 196, 22); x.quadraticCurveTo(236, 34, 250, 52); x.quadraticCurveTo(180, 44, 118, 56); x.quadraticCurveTo(50, 66, 0, 60); x.fill(); x.restore(); };
  asa(0, ["#f3f5f6", "#cfd6da", "#b4bec4"], "#22282c", 8); asa(112, ["#e0261c", "#f2b51c", "#1d62c8"], "#123a8e", 14); asa(224, ["#2b2d30", "#1b1d1f", "#141618"], "#0c0d0e", 12);
  // cauda longa da arara
  for (let n = 0; n < 5; n++) { const g = x.createLinearGradient(0, 0, 230, 0); g.addColorStop(0, "#d8231b"); g.addColorStop(.6, "#c41f1b"); g.addColorStop(1, "#1c4fae"); x.fillStyle = g; x.beginPath(); x.moveTo(2, 352 + n * 5); x.quadraticCurveTo(150, 340 + n * 11, 250 - Math.abs(n - 2) * 34, 356 + (n - 2) * 9); x.quadraticCurveTo(150, 372 + n * 3, 2, 366 + n * 3); x.fill(); }
  // folha e asa de borboleta
  x.fillStyle = "#7ba23c"; x.beginPath(); x.moveTo(270, 40); x.quadraticCurveTo(320, 0, 374, 40); x.quadraticCurveTo(320, 78, 270, 40); x.fill(); x.strokeStyle = "#d6e39a"; x.lineWidth = 2; x.beginPath(); x.moveTo(270, 40); x.lineTo(368, 40); x.stroke();
  { const g = x.createRadialGradient(284, 170, 4, 310, 160, 86); g.addColorStop(0, "#9fe4ff"); g.addColorStop(.55, "#2f8dff"); g.addColorStop(.86, "#173c9c"); g.addColorStop(1, "#07090f"); x.fillStyle = g; x.beginPath(); x.moveTo(272, 172); x.bezierCurveTo(290, 104, 372, 92, 384, 116); x.bezierCurveTo(390, 150, 350, 172, 330, 176); x.bezierCurveTo(356, 190, 350, 236, 322, 236); x.bezierCurveTo(296, 236, 276, 206, 272, 172); x.fill(); x.fillStyle = "#ffffffc0"; for (const [a, b] of [[368, 116], [374, 132], [340, 222]]) { x.beginPath(); x.arc(a, b, 3, 0, 7); x.fill(); } }
  x.fillStyle = "#fff"; x.fillRect(480, 480, 32, 32); return c;
}
