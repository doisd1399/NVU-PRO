import { borrowTraffic, loadFleet, type BorrowedTraffic } from "../../traffic/traffic";
import { SCENE_MAP, type LanePoint } from "./sceneMap";

/**
 * Cena do NVU Intelligence, em camadas. O relevo, a neblina e a sombra são elementos próprios, movidos pela placa de vídeo. O tráfego
 * é 3D (carros, caminhões e ônibus, com a câmera da paisagem), num canvas próprio entre o relevo e a neblina; sem WebGL, um trânsito de
 * luzes toma o lugar dele. Os outros dois canvas desenham o aviso de quem está parado, as faíscas e a estrela de cristal com as órbitas.
 * Tudo para quando a página sai da frente, e o acabamento diminui sozinho em aparelho que não acompanha.
 */
export type StarState = "ok" | "think" | "talk" | "run" | "warn" | "done";
export type Camera = "home" | "missions" | "follow" | "activity" | "detail";
export type Light = { id: string; stopped?: boolean };
type Cam = [number, number, number, number];
type Box = { x: number; y: number; w: number; h: number };
type Car = { id: string; lane: number; v: number; y: number; stopped?: boolean; sx?: number; sy?: number };
export type SceneNodes = { land: HTMLElement; dark: HTMLElement; road: HTMLCanvasElement; star: HTMLCanvasElement };

const BASE = "/assets/intelligence/";
type Tint = "ciano" | "ambar";
/**
 * Arte da estrela, guardada entre uma visita e outra. O primeiro quadro é um arquivo pequeno e aparece na hora; a folha com o giro inteiro
 * é aberta fora da linha principal e entra depois. A folha é liberada um tempo depois de a página sair.
 */
const art = new Map<string, Promise<ImageBitmap | undefined>>(); let scenes = 0, release = 0;
function bitmap(name: string) {
  let task = art.get(name);
  if (!task) {
    task = fetch(BASE + name).then((r) => { if (!r.ok) throw new Error("ART"); return r.blob(); }).then((blob) => createImageBitmap(blob))
      .catch(() => new Promise<ImageBitmap | undefined>((ok) => { const image = new Image(); image.onload = () => createImageBitmap(image).then(ok, () => ok(undefined)); image.onerror = () => ok(undefined); image.src = BASE + name; }));
    art.set(name, task); void task.then((b) => { if (!b) art.delete(name); });
  }
  return task;
}
const first = (tint: Tint) => bitmap(`estrela-${tint}-1.webp`), sheet = (tint: Tint) => bitmap(`estrela-${tint}.webp`);
/** Antes da primeira abertura: o primeiro quadro da estrela e o cenário já ficam prontos. */
export async function warmScene() {
  if (typeof createImageBitmap !== "function") return;
  const mode = innerWidth > innerHeight ? "h" : "v"; void loadFleet().catch(() => undefined);
  await Promise.all([first("ciano"), first("ambar"), ...["luz", "base"].map((n) => { const image = new Image(); image.src = `${BASE}bg-${mode}-${n}.webp`; return image.decode().catch(() => undefined); })]);
}
const RATIO = { v: 900 / 1900, h: 1700 / 980 };
const CAMS: Record<"v" | "h", Record<Camera, Cam>> = {
  v: { home: [1, .5, .3, 0], missions: [1.42, .3, .5, .5], follow: [1.75, .45, .44, .52], activity: [1.28, .5, .1, .42], detail: [1.95, .62, .4, .55] },
  h: { home: [1, .5, .5, 0], missions: [1.3, .62, .62, .5], follow: [1.45, .75, .55, .52], activity: [1.22, .35, .2, .42], detail: [1.55, .8, .5, .55] },
};
const MOOD: Record<StarState, { spin: number; r: number; light: number }> = {
  ok: { spin: .16, r: 1, light: .8 }, think: { spin: 1.25, r: .84, light: .92 }, talk: { spin: .3, r: 1.02, light: .9 },
  run: { spin: .6, r: 1.05, light: 1 }, warn: { spin: .24, r: 1, light: .92 }, done: { spin: .4, r: 1.12, light: 1 },
};
const FRAMES = 49, FRAME = 360, COLUMNS = 7, TAU = Math.PI * 2, MAX_LIGHTS = 12;
const ORBITS = [{ t: -.42, k: .3, R: .6 }, { t: .62, k: .24, R: .67 }, { t: .08, k: .15, R: .78 }];
/** Distância de cada marco do trajeto: mais juntos perto de quem olha. */
const MARKS = (() => { const a: number[] = []; let y = -10; while (y < 285) { a.push(y); y += 1 + Math.max(0, y) * .012; } return a; })();
/** Lado do canvas da estrela, em raios: cabe o brilho em volta. */
const STAR_SIDE = 4.4;
/** Estrela do cabeçalho: raio e alcance do brilho dentro da faixa de 52 px. */
const DOCKED = 24, BAR = 26;

const smooth = (n: number) => n * n * (3 - 2 * n);
const clamp = (n: number, a = 0, b = 1) => Math.min(b, Math.max(a, n));
function glow(color: string, middle: string) {
  const canvas = document.createElement("canvas"); canvas.width = canvas.height = 64;
  const g = canvas.getContext("2d")!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32), at = (a: string) => `rgba(${color},${a})`;
  r.addColorStop(0, middle); r.addColorStop(.16, at(".75")); r.addColorStop(.42, at(".16")); r.addColorStop(1, at("0"));
  g.fillStyle = r; g.fillRect(0, 0, 64, 64); return canvas;
}
function pointAt(points: LanePoint[], y: number): LanePoint {
  let lo = 0, hi = MARKS.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (MARKS[m] <= y) lo = m; else hi = m; }
  const f = clamp((y - MARKS[lo]) / (MARKS[hi] - MARKS[lo])), a = points[lo], b = points[hi];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] && b[3]];
}

export function createScene(nodes: SceneNodes, options: { calm: boolean; coarse: boolean; onPin: (at: [number, number] | null) => void }) {
  const { land, dark } = nodes, { calm, coarse } = options;
  const road = nodes.road.getContext("2d")!, crystal = nodes.star.getContext("2d")!;
  const plates = [...land.children] as HTMLImageElement[];
  const sprites: { cyan?: ImageBitmap; amber?: ImageBitmap; cyan1?: ImageBitmap; amber1?: ImageBitmap } = {};
  window.clearTimeout(release); scenes++;
  const G = { cy: glow("60,240,226", "#fff"), wa: glow("255,160,50", "#fff6e2"), wh: glow("214,240,255", "#fff"), re: glow("255,52,30", "#ffd2c4") };
  const dust = Array.from({ length: coarse ? 96 : 150 }, (_, i) => ({ o: i % 3, a: Math.random() * TAU, r: 1 + (Math.random() ** 2 - .3) * .09, s: .4 + Math.random() ** 3 * 1.7, v: .8 + Math.random() * .5, b: .25 + Math.random() * .75 }));

  let mode: "v" | "h" = "v", W = 0, H = 0, state: StarState = "ok", since = 0, warm = 0, light = .5, spin = 0, camera: Camera = "home", scroll = 0;
  let dock = 0, veil = 1, lookX = 0, lookY = 0, px = 0, py = 0, cam: number[] | null = null, cars: Car[] = [], last = 0, raf = 0, alive = true, paused = true, shown = "";
  let sparks: { p: number; q: LanePoint; b: number }[] = [];
  /** Onde a estrela mora: no início da página e, encolhida, ao lado do título. */
  let swing = 0, born = 0, placed = false, faded = "";
  let nest: Box | null = null, slot: [number, number] | null = null, edge = 1e5;
  /** 0 = acabamento completo; sobe quando os quadros atrasam. */
  let rung = coarse ? 1 : 0, late = 0, seen = 0, idleLane = 40, starBacking = 0;
  /** Rolagem em curso: o que já está pintado só acompanha a página; o redesenho vem em um a cada três quadros. */
  let rolledAt = -1e9, turn = 0, paintedY = 0;
  /** Tráfego 3D: preparado depois que a página abriu; devolvido quando ela sai da frente. */
  let fleet: BorrowedTraffic | null = null, fleetFrom = 0, fleetY = 0;
  const pixels = coarse ? 1.05e6 : 2.6e6;
  const density = () => Math.min(devicePixelRatio || 1, [2, 1.5, 1, 1][rung]);

  let amberAsked = false;
  const askAmber = () => {
    if (amberAsked) return; amberAsked = true;
    void first("ambar").then((b) => { if (alive) { sprites.amber1 = b; paintOnce(); } return sheet("ambar"); }).then((b) => { if (alive) { sprites.amber = b; paintOnce(); } });
    plates[1].src = `${BASE}bg-${mode}-ambar.webp`;
  };
  /** O relevo é uma camada só: mudar a opacidade de uma das fotos redesenha a camada inteira. Por isso a luz anda em degraus, e não a cada
   *  quadro: o redesenho contínuo do fundo tomava a vez (e a memória gráfica) dos cartões, que apareciam pela metade. A respiração da luz
   *  fica no brilho da estrela, que tem canvas próprio. */
  const fade = (n: 1 | 2, value: number) => { const step = (Math.round(clamp(value) * 20) / 20).toFixed(2); if (plates[n].style.opacity !== step) plates[n].style.opacity = step; };
  /** Com o cenário aberto, o rascunho de baixo sai: seria mais uma tela inteira guardada sem aparecer. */
  const opened = () => { land.parentElement!.toggleAttribute("data-lit", plates[0].complete && plates[0].naturalWidth > 0); };
  plates[0].addEventListener("load", opened);
  const dress = () => { land.parentElement!.removeAttribute("data-lit"); plates[0].src = `${BASE}bg-${mode}-luz.webp`; plates[2].src = `${BASE}bg-${mode}-base.webp`; if (amberAsked) plates[1].src = `${BASE}bg-${mode}-ambar.webp`; };

  function lay(c: number[], z = c[0], down = 0) {
    const ratio = RATIO[mode], bw = Math.max(W, H * ratio) * 1.035, bh = bw / ratio;
    return { x: Math.min(0, Math.max(W - bw * z, W / 2 - bw * z * (.5 + ((c[1] - .5) * (z - 1)) / z))), y: Math.min(0, -(bh * z - H) * (z > 1.05 ? c[2] : .32) - down), w: bw * z, h: bh * z, z };
  }
  type View = ReturnType<typeof lay>;
  const starOf = (V: View): [number, number] => { const s = SCENE_MAP[mode].star; return [V.x + s[0] * V.w, V.y + (1 - s[1]) * V.h]; };
  /** O clarão da serra acompanha a estrela: a cena desce (ou sobe) até ele ficar atrás dela. */
  const align = (V: View) => { if (!nest || camera !== "home") return 0; return clamp(nest.y + nest.h / 2 - starOf(V)[1], -(V.h + V.y - H), Math.min(-V.y, mode === "v" ? 150 : 90)); };

  function resize() {
    W = nodes.road.clientWidth; H = nodes.road.clientHeight; if (!W || !H) return;
    const L = lay([1, .5, .5, 0]), d = density();
    land.style.width = L.w + "px"; land.style.height = L.h + "px";
    nodes.road.width = Math.round(W * d); nodes.road.height = Math.round(H * d); starBacking = 0;
    findShoulder();
  }
  /** Ponto do acostamento à vista entre a estrela e o texto: é onde pisca quem está parado. */
  function findShoulder() {
    const V = lay(CAMS[mode].home); V.y += align(V); const ok: number[] = [], end = nest ? nest.y + nest.h : H * .45;
    for (let y = 8; y < 120; y += .5) {
      const p = pointAt(SCENE_MAP[mode].paths[0], y); if (!p[3]) continue;
      const X = V.x + p[0] * V.w, Y = V.y + p[1] * V.h;
      if (mode === "v" ? Y > end - 28 && Y < end + 4 && X > 20 && X < W * .72 : nest && X > nest.x + nest.w + 24 && X < Math.min(nest.x + nest.w + 190, edge - 170) && Y > 230 && Y < H - 120) ok.push(y);
    }
    idleLane = ok.length ? ok[Math.floor(ok.length * .3)] : -1;
  }
  const dot = (g: CanvasRenderingContext2D, sprite: HTMLCanvasElement, x: number, y: number, r: number, a: number) => { if (a <= .004 || r < .2) return; g.globalAlpha = Math.min(1, a); g.drawImage(sprite, x - r, y - r, r * 2, r * 2); };

  function drawStar(x: CanvasRenderingContext2D, C: number, R: number, t: number, orbit: boolean) {
    /** No cabeçalho nada passa da faixa do título: o brilho acaba antes da borda. */ const reach = orbit ? 9 : BAR / R;
    const A = warm > .5 ? G.wa : G.cy, talk = state === "talk", age = t - since;
    const beat = talk ? .5 + .5 * Math.sin(t * 9) * Math.sin(t * 3.7 + 1) * Math.cos(t * 1.9) : 0, breath = 1 + Math.sin(t * 1.5) * .022 + beat * .06 + (state === "done" ? .22 * Math.exp(-age * 3) : 0);
    const ring = (front: boolean) => {
      for (const q of dust) {
        const o = ORBITS[q.o], an = q.a + spin * q.v * (q.o === 1 ? -1 : 1), s = Math.sin(an), c = Math.cos(an); if (s > 0 !== front) continue;
        const rr = R * o.R * q.r * MOOD[state].r, ex = c * rr, ey = s * rr * o.k, depth = .55 + .45 * s;
        dot(x, q.s > 1.5 ? G.wh : A, C + ex * Math.cos(o.t) - ey * Math.sin(o.t), C + ex * Math.sin(o.t) + ey * Math.cos(o.t), R * .012 * q.s * (1 + depth * .7) + .5, q.b * (.18 + depth * .62) * (state === "think" || state === "run" ? 1.25 : .9));
      }
      for (const o of ORBITS) { x.save(); x.translate(C, C); x.rotate(o.t); x.scale(1, o.k); x.globalAlpha = front ? .34 : .13; x.strokeStyle = warm > .5 ? "#ffbe78" : "#8ffaf0"; x.lineWidth = R * .006; x.beginPath(); x.arc(0, 0, R * o.R * MOOD[state].r, front ? 0 : Math.PI, front ? Math.PI : TAU); x.stroke(); x.restore(); }
    };
    x.globalCompositeOperation = "lighter"; if (orbit) ring(false);
    dot(x, A, C, C, R * Math.min(reach, 1.95 + beat * .25), .3 + .05 * Math.sin(t * 1.5) + beat * .12);
    const u = calm ? 24 : ((Math.sin((t - swing) * .62) + 1) / 2) * (FRAMES - 1), i = Math.floor(u), f = u - i, D = R * 2 * breath, next = Math.min(FRAMES - 1, i + 1);
    const put = (sheet: ImageBitmap | undefined, n: number, a: number, still?: ImageBitmap) => { if (a <= .01 || !(sheet || still)) return; x.globalAlpha = a; if (!sheet) { x.drawImage(still!, C - D / 2, C - D / 2, D, D); return; } x.drawImage(sheet, (n % COLUMNS) * FRAME, Math.floor(n / COLUMNS) * FRAME, FRAME, FRAME, C - D / 2, C - D / 2, D, D); };
    x.globalCompositeOperation = "source-over";
    const amber = !!(sprites.amber || sprites.amber1);
    if (warm < .96 || !amber) { put(sprites.cyan, i, 1, sprites.cyan1); put(sprites.cyan, next, f); }
    if (warm > .01) { const k = warm > .96 ? 1 : warm; put(sprites.amber, i, k, sprites.amber1); put(sprites.amber, next, k * f); }
    x.globalCompositeOperation = "lighter";
    // Falando: ondas de voz finas, com a altura da fala correndo em volta.
    if (talk) for (let n = 0; n < 3; n++) {
      const rr = R * (.6 + n * .13), am = R * (.075 - n * .018) * (.25 + beat), steps = coarse ? 200 : 320;
      x.globalAlpha = .75 - n * .23; x.strokeStyle = n ? "#58efe2" : "#dffffb"; x.lineWidth = Math.max(.6, R * (.013 - n * .003)); x.beginPath();
      for (let k = 0; k <= steps; k++) { const an = (k / steps) * TAU, w = Math.sin(an * 24 + t * 5 * (n % 2 ? -1 : 1)) * Math.pow(Math.abs(Math.sin(an * 2 - t * (1.6 + n * .5))), 3); x.lineTo(C + Math.cos(an) * (rr + w * am), C + Math.sin(an) * (rr + w * am)); }
      x.stroke();
    }
    if (state === "done" && age < 1.6) for (let n = 0; n < 2; n++) { const p = clamp((age - n * .16) / 1.1); x.globalAlpha = (1 - p) ** 2; x.strokeStyle = "#dffffb"; x.lineWidth = R * .05 * (1 - p) + .3; x.beginPath(); x.arc(C, C, R * Math.min(reach, .3 + p * 1.5), 0, TAU); x.stroke(); }
    if (orbit) ring(true); x.globalAlpha = 1; x.globalCompositeOperation = "source-over";
  }

  function traffic(V: View, t: number, dt: number) {
    const g = road, F = mode === "v" ? (31 / 36) * V.h : (30 / 36) * V.w, S = (p: LanePoint) => [V.x + p[0] * V.w, V.y + p[1] * V.h, p[2] * F];
    const lane = (n: number, y: number) => pointAt(SCENE_MAP[mode].paths[n], y);
    g.globalCompositeOperation = "lighter"; g.lineCap = "round"; let pin: [number, number] | null = null;
    for (const c of cars) {
      if (c.stopped) { if (idleLane < 0) continue; c.y = idleLane; }
      else if (fleet?.state !== "off") continue;
      else if (!calm) { c.y += (c.lane ? -1 : 1) * c.v * dt; if (c.y > 128) c.y = -8; if (c.y < -8) c.y = 128; }
      const p = lane(c.lane, c.y).slice() as LanePoint; if (!p[3]) continue;
      // Quem parou está no acostamento: a faixa fica livre para o tráfego.
      if (c.stopped) { const q = lane(1, c.y); p[0] += (p[0] - q[0]) * .45; p[1] += (p[1] - q[1]) * .45; }
      const [X, Y, m] = S(p), edge = Math.min(1, (128 - c.y) / 14, (c.y + 8) / 6) * veil * (mode === "v" ? 1 - .62 * clamp((Y / H - .4) / .2) : .9);
      if (c.stopped) { const b = calm || Math.sin(t * 5) > -.15 ? 1 : .22; for (const s of [-.8, .8]) dot(g, G.wa, X + s * m, Y, Math.max(3.4, m), b * veil); dot(g, G.wa, X, Y, Math.max(16, m * 5), (.34 * b + .1) * veil); pin = [X, Y]; continue; }
      const dir = c.lane ? -1 : 1;
      if (rung < 3) for (let k = 0; k < 9 && m > 1.1; k += 2) { const a = lane(c.lane, c.y + dir * (1.2 + k * 1.5)), b = lane(c.lane, c.y + dir * (4.4 + k * 1.5)); if (!a[3] || !b[3]) break; const A = S(a), B = S(b); g.globalAlpha = .2 * (1 - k / 9) ** 1.4 * edge; g.strokeStyle = "#e6f7ff"; g.lineWidth = A[2] * (1.1 + k * .16); g.beginPath(); g.moveTo(A[0], A[1] + A[2] * .5); g.lineTo(B[0], B[1] + B[2] * .5); g.stroke(); }
      for (let k = 0; k < 6; k += 2) { const A = S(lane(c.lane, c.y - dir * k * .9)), B = S(lane(c.lane, c.y - dir * (k + 2) * .9)); g.globalAlpha = .5 * (1 - k / 7) ** 2 * edge; g.strokeStyle = c.lane ? "#cfeaff" : "#ff4a2c"; g.lineWidth = Math.max(.7, A[2] * .2); for (const s of [-.75, .75]) { g.beginPath(); g.moveTo(A[0] + s * A[2], A[1]); g.lineTo(B[0] + s * B[2], B[1]); g.stroke(); } }
      const k = c.lane ? G.wh : G.re; for (const s of [-.75, .75]) dot(g, k, X + s * m, Y, Math.max(2.2, m * (c.lane ? 1.05 : .62)), edge); if (c.lane) dot(g, G.wh, X, Y, m * 3.6, .28 * edge);
    }
    g.globalCompositeOperation = "source-over"; g.globalAlpha = 1; return pin;
  }

  function draw(t: number, dt: number) {
    const ease = calm ? 1 : .065, goalCam = CAMS[mode][camera]; if (!cam) cam = goalCam.slice();
    for (let i = 0; i < 4; i++) cam[i] += (goalCam[i] - cam[i]) * ease;
    warm += ((state === "warn" ? 1 : 0) - warm) * (calm ? 1 : .2); light += (MOOD[state].light - light) * (calm ? 1 : .08); spin += calm ? 0 : MOOD[state].spin * dt * 2.2;
    px += (lookX - px) * .06; py += (lookY - py) * .06;
    const V = lay(cam, cam[0] * (1 + (calm ? 0 : Math.sin(t * .11) * .006))), down = Math.min(scroll, 700) * .3;
    V.y += align(V) - down; V.x = Math.min(0, Math.max(W - V.w, V.x + px * 7)); V.y = Math.max(H - V.h, V.y + py * 5);
    const flick = light + (state === "done" ? .3 * Math.exp(-(t - since) * 2.5) : 0);
    land.style.transform = `translate3d(${V.x.toFixed(2)}px,${V.y.toFixed(2)}px,0) scale(${V.z.toFixed(4)})`;
    fade(1, sprites.amber || sprites.amber1 || calm ? warm : 0); fade(2, 1 - flick);
    const shade = Math.min(.72, cam[3] + clamp(scroll / 260) * .42); dark.style.opacity = (shade * .9).toFixed(3); veil = 1 - shade * .75;

    const rolling = !calm && performance.now() - rolledAt < 140, paint = !rolling || ++turn % 3 === 0 || sparks.length > 0 || state === "run";
    let pin: [number, number] | null = null;
    if (fleet && t * 1000 >= fleetFrom) {
      const k = Math.min(density(), Math.sqrt(pixels / (W * H))) * [1, 1, .8, .62][rung];
      if (paint && fleet.draw(land, { mode, w: W, h: H, k, land: [V.x, V.y, V.w, V.h], lum: .72 + .28 * clamp(flick), t, star: .5 * light * (1 - warm) }, calm)) fleetY = V.y;
      else fleet.slide(V.y - fleetY);
    }
    if (paint) {
      const d = nodes.road.width / W; road.setTransform(d, 0, 0, d, 0, 0); road.clearRect(0, 0, W, H);
      pin = traffic(V, t, rolling ? dt * 3 : dt); paintedY = V.y;
    }
    nodes.road.style.transform = paint ? "" : `translate3d(0,${(V.y - paintedY).toFixed(2)}px,0)`;

    // Duas moradas: sobre a serra, no início, e ao lado do título. Ela apaga em uma e acende na outra, sem viajar pela tela nem flutuar.
    const goal = camera !== "home" || !nest ? 1 : clamp((scroll - 14) / (mode === "v" ? 90 : 60)); if (!placed) { placed = true; dock = goal; } dock += (goal - dock) * (calm ? 1 : .16); if (Math.abs(goal - dock) < .002) dock = goal;
    const small = dock >= .5, at = small ? slot : nest && [nest.x + nest.w / 2, nest.y + nest.h / 2], part = smooth(small ? dock * 2 - 1 : 1 - dock * 2);
    if (!born && (sprites.cyan1 || sprites.cyan) && at) born = t; const wake = calm ? 1 : born ? 1 - (1 - clamp((t - born) / .7)) ** 3 : 0;
    const big = nest ? Math.min(nest.w * .32, nest.h * .52, mode === "v" ? 128 : 142) : DOCKED, base = small ? DOCKED : big, R = base * (.72 + .28 * Math.min(part, wake));
    const X = (at ? at[0] : 0) - (small ? 0 : px * 5), Y = (at ? at[1] : 0) - (small ? 0 : py * 4), alpha = at ? part.toFixed(3) : "0"; if (alpha !== faded) { faded = alpha; nodes.star.parentElement!.style.opacity = alpha; }
    if (state === "run" && !calm && camera === "home" && sparks.length < (coarse ? 30 : 60) && Math.random() < .75) { const q = pointAt(SCENE_MAP[mode].paths[Math.random() < .5 ? 0 : 1], 6 + Math.random() * 70); if (q[3]) sparks.push({ p: 0, q, b: (Math.random() - .5) * 90 }); }
    if (sparks.length) {
      road.globalCompositeOperation = "lighter";
      sparks = sparks.filter((k) => { k.p += dt * 1.05; const u = smooth(Math.min(1, k.p)), Ex = V.x + k.q[0] * V.w, Ey = V.y + k.q[1] * V.h; for (let n = 0; n < 5; n++) { const v = Math.max(0, u - n * .022); dot(road, G.cy, X + (Ex - X) * v + Math.sin(v * 3.14) * k.b, Y + (Ey - Y) * v, 4.2 - n * .6, (1 - n / 5) * .8); } if (k.p >= 1) dot(road, G.cy, Ex, Ey, 20, .7); return k.p < 1; });
      road.globalCompositeOperation = "source-over"; road.globalAlpha = 1;
    }
    // O canvas da estrela só tem o tamanho dela e anda por transformação: não se redesenha a tela inteira.
    const side = base * STAR_SIDE, backing = Math.round(side * (small ? Math.min(devicePixelRatio || 1, 2) : density()));
    const resized = backing !== starBacking;
    if (resized) { nodes.star.width = nodes.star.height = starBacking = backing; nodes.star.style.width = nodes.star.style.height = side + "px"; }
    nodes.star.style.transform = `translate3d(${(X - side / 2).toFixed(2)}px,${(Y - side / 2).toFixed(2)}px,0) scale(${(R / base).toFixed(4)})`;
    const layer = small ? "top" : "back"; if (layer !== shown) { shown = layer; nodes.star.parentElement!.dataset.layer = layer; }
    if (!paint && !resized) return;
    const k = backing / side; crystal.setTransform(k, 0, 0, k, 0, 0); crystal.clearRect(0, 0, side, side); drawStar(crystal, side / 2, base, t, !small);
    options.onPin(pin && camera === "home" && scroll < 40 ? pin : null);
  }

  /** Aparelho que não acompanha: menos pontos por tela, depois menos quadros. Nunca volta a subir sozinho na mesma visita. */
  function measure(gap: number) {
    seen++; if (gap > 27) late++;
    if (seen < 90) return;
    if (late > 45 && rung < 3) { rung++; const d = density(); nodes.road.width = Math.round(W * d); nodes.road.height = Math.round(H * d); starBacking = 0; }
    seen = late = 0;
  }
  let lastFrame = 0;
  function frame(ms: number) {
    raf = requestAnimationFrame(frame);
    if (lastFrame && ms - lastFrame < 200) measure(ms - lastFrame); lastFrame = ms;
    const rolling = ms - rolledAt < 140, every = calm ? 240 : rolling ? 12 : rung === 3 ? 60 : dock > .97 && !sparks.length ? 46 : 30;
    if (ms - last < every || !W) return;
    const dt = Math.min(.08, (ms - last) / 1000 || .03); last = ms; draw(calm ? 3 : ms / 1000, dt);
  }
  const paintOnce = () => { if (alive && !raf && W) draw(calm ? 3 : performance.now() / 1000, .03); };
  const sync = () => {
    const run = alive && !paused && !document.hidden;
    if (run && !fleet) { fleet = borrowTraffic(); fleetFrom = calm ? 0 : performance.now() + (fleet.state === "on" ? 0 : 420); } else if (!run && fleet) { fleet.giveBack(); fleet = null; }
    if (run && !raf) { last = lastFrame = 0; raf = requestAnimationFrame(frame); } else if (!run && raf) { cancelAnimationFrame(raf); raf = 0; }
  };
  document.addEventListener("visibilitychange", sync);
  const lit = () => { if (nodes.star.parentElement!.dataset.ready === undefined) { nodes.star.parentElement!.dataset.ready = ""; } paintOnce(); };
  void first("ciano").then((b) => { if (alive && b) { sprites.cyan1 = b; lit(); } return sheet("ciano"); }).then((b) => { if (alive && b) { sprites.cyan = b; swing = calm ? 0 : performance.now() / 1000; lit(); } });

  return {
    place(next: { mode: "v" | "h"; nest: Box | null; slot: [number, number] | null; edge?: number }) {
      const turned = next.mode !== mode || !plates[0].src; mode = next.mode; nest = next.nest && next.nest.w > 0 && next.nest.h > 0 ? next.nest : null; slot = next.slot; edge = next.edge ?? 1e5;
      if (turned) { cam = null; dress(); }
      resize(); paintOnce();
    },
    state(next: StarState) { if (next === "warn") askAmber(); if (next !== state) { state = next; since = calm ? -9 : performance.now() / 1000; } },
    camera(next: Camera) { camera = next; },
    scroll(y: number) { if (y !== scroll) rolledAt = performance.now(); scroll = y; },
    look(x: number, y: number) { lookX = x; lookY = y; },
    pause(on: boolean) { paused = on; sync(); },
    lights(list: Light[]) {
      const moving = list.filter((p) => !p.stopped).slice(0, MAX_LIGHTS), stopped = list.find((p) => p.stopped);
      cars = moving.map((p, i) => cars.find((c) => c.id === p.id && !c.stopped) || { id: p.id, lane: i % 2, v: i % 2 ? 6.4 : 7.2, y: (i * 13.3 + (i % 2) * 5) % 124 });
      if (stopped) cars.push({ id: stopped.id, stopped: true, lane: 0, v: 0, y: 0 });
    },
    destroy() { alive = false; sync(); plates[0].removeEventListener("load", opened); document.removeEventListener("visibilitychange", sync); if (!--scenes) release = window.setTimeout(() => { for (const tint of ["ciano", "ambar"]) { const name = `estrela-${tint}.webp`; void art.get(name)?.then((b) => b?.close()); art.delete(name); } }, 60_000); nodes.road.width = nodes.star.width = 0; },
  };
}
export type Scene = ReturnType<typeof createScene>;
