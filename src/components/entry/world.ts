import starImage from "../../assets/guide-star.webp";
import { preparePhoto } from "../driver/guide/stage";
import { createGuideScene, type GuidePhoto, type GuideScene } from "../driver/guide/scene";
import { createTraffic, type Traffic } from "../traffic/traffic";
import { divider, entryPose, onRoad, type EntryFrame, type EntryPose, type EntrySide, type EntryView } from "./layout";

/**
 * Entrada do NVU: o ambiente vivo do Acesso e de Selecionar perfil.
 *
 * É um só, levado de uma tela para a outra: a estrela percorre a estrada à noite e ilumina a serra; em Selecionar perfil a cena se
 * abre em dois mundos (a estrada da gestão e o veículo do motorista) e o lado escolhido cresce até virar a página. O trânsito em 3D é
 * o mesmo do NVU Intelligence. Nada aqui segura o toque: as telas são HTML e funcionam antes, durante e sem a cena.
 *
 * Sem WebGL2, ou numa placa que não dá conta, ficam as mesmas imagens paradas, com a mesma divisa e a estrela em imagem.
 */
export type EntryVehicle = { key: string; image: GuidePhoto; src: string; aspect: number; center: [number, number] };
type Road = "v" | "h";
type World = {
  root: HTMLElement; canvas: HTMLCanvasElement; plane: HTMLElement; sides: [HTMLElement, HTMLElement]; star: HTMLImageElement;
  /** "espera": preparando; "viva": desenhando; "parada": só as imagens */ mode: "espera" | "viva" | "parada";
  scene: GuideScene | null; traffic: Traffic | null; road: Road | ""; wanted: Road | "";
  vehicle: string; aspect: number; center: [number, number]; lit: boolean; next: EntryVehicle | null; sending: boolean;
};

/** `anyGpu`: a conferência em computador sem placa de vídeo desenha mesmo assim, por mais lento que seja. */
export const entryRules = { anyGpu: false };
const ROADS: Record<Road, string> = { v: "/assets/entry/serra-v.webp", h: "/assets/entry/serra-h.webp" };
const NO_PANELS = [new Float32Array(20), new Float32Array(15)] as const;
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a: number, b: number, t: number) => a + (b - a) * t;
const media = (query: string) => Boolean(window.matchMedia?.(query).matches);

let world: World | null = null, releaseTimer = 0, visit = 0;
let frame: EntryFrame = { format: "v", w: 1, h: 1, z: 1 };
let view: EntryView = { screen: "acesso", options: false, sides: { admin: true, driver: true }, current: "", focus: "", chosen: "" };
let pose: EntryPose | null = null;

/* A estrela e a cena, em movimento. */
const S = { x: 0, y: 0, r: 20, vx: 0, vy: 0, yaw: .4, pit: 0, rol: 0, abre: 0, tor: 0, al: 1, aneis: 0, bolha: 0, arco: 0, luz: .6, alc: 120, glow: 1, carga: 0, turn: 0, spin: 0 };
const M = { road: null as number[] | null, truck: null as number[] | null, axis: 0, lum: [0, 0], wave: [0, 0, 0, 0], rev: [0, 0, 4000, 1], t: 0, jump: true, arrive: 9 };
const trail = Array.from({ length: 14 }, () => [0, 0, 0]);
let touch: [number, number] | null = null;
let raf = 0, last = 0, drawn = 0, quality = 1, pace = .016, counted = 0, still = 0;

const element = <K extends keyof HTMLElementTagNameMap>(tag: K, name: string) => { const e = document.createElement(tag); e.className = name; e.setAttribute("aria-hidden", "true"); return e; };
const roadOf = (f: EntryFrame): Road => f.format === "v" ? "v" : "h";

function build(): World {
  const root = element("div", "en-mundo"), plane = element("div", "en-plano"), canvas = element("canvas", "en-cena"), star = element("img", "en-estrela");
  const sides = [element("i", ""), element("i", "")] as [HTMLElement, HTMLElement];
  star.src = starImage; star.alt = ""; plane.append(...sides); root.append(plane, canvas, star);
  const made: World = { root, canvas, plane, sides, star, mode: "espera", scene: null, traffic: null, road: "", wanted: "", vehicle: "", aspect: 2.124, center: [.5, .55], lit: false, next: null, sending: false };
  canvas.addEventListener("webglcontextlost", () => { made.scene = null; made.traffic = null; made.road = ""; if (world === made) rest(made); });
  M.jump = true; M.arrive = 9; quality = 1; pace = .016;
  void prepare(made);
  return made;
}
const alive = (w: World) => world === w;
/** Fica com as imagens paradas. */
function rest(w: World) { w.mode = "parada"; w.root.classList.add("parada"); w.canvas.classList.remove("viva"); pin(); }

/** Espera a página ser pintada: a preparação da placa nunca atrasa o primeiro quadro nem o primeiro toque. */
const painted = () => new Promise<void>(done => { const timer = window.setTimeout(done, 200); requestAnimationFrame(() => requestAnimationFrame(() => { window.clearTimeout(timer); window.setTimeout(done, 0); })); });
async function prepare(w: World) {
  await painted();
  const scene = await createGuideScene(w.canvas, { split: true }).catch(() => null);
  if (!alive(w)) { scene?.destroy(); return; }
  if (!scene || !(scene.warm() || entryRules.anyGpu)) { scene?.destroy(); rest(w); return; }
  w.scene = scene; resize(w);
  if (!await paintRoad(w)) { if (alive(w) && !w.road) rest(w); return; }
  if (!alive(w)) return;
  await sendVehicle(w);
  if (!alive(w) || !w.scene) return;
  w.mode = "viva"; w.root.classList.add("viva"); start(); run();
  const gl = w.canvas.getContext("webgl2");
  w.traffic = gl && await createTraffic(gl).catch(() => null);
}
async function paintRoad(w: World): Promise<boolean> {
  const road = roadOf(frame);
  if (w.wanted === road) return w.road === road;
  w.wanted = road;
  const image = new Image(); image.decoding = "async"; image.src = ROADS[road];
  try {
    await image.decode();
    const bitmap = await createImageBitmap(image);
    if (!alive(w) || !w.scene || w.wanted !== road) { bitmap.close(); return false; }
    if (!await w.scene.photo(bitmap)) return false;
    w.road = road; still = 0; return true;
  } catch { if (w.wanted === road) w.wanted = ""; return false; }
}
async function sendVehicle(w: World) {
  const next = w.next;
  if (!next || !w.scene || w.sending || w.vehicle === next.key) return;
  w.sending = true; w.next = null;
  const ok = await w.scene.second(next.image).catch(() => false);
  w.sending = false;
  if (!alive(w)) return;
  if (ok) { w.vehicle = next.key; w.aspect = next.aspect; w.center = next.center; w.lit = !w.next; M.truck = null; aim(); }
  if (w.next) await sendVehicle(w);
}

function resize(w: World) {
  if (!w.scene) return;
  const limit = Math.sqrt((media("(pointer: coarse)") ? 1.6e6 : 3e6) / (frame.w * frame.h)), k = Math.min(Math.min(window.devicePixelRatio || 1, 3) * frame.z, limit) * quality;
  w.scene.size(Math.round(frame.w * k), Math.round(frame.h * k));
}
function aim() { if (world) pose = entryPose(frame, view, world.aspect, world.center); still = 0; if (world?.mode === "parada") pin(); }

/** A primeira abertura: a estrela percorre a pista e sobe ao céu, acendendo a serra. */
function start() {
  M.jump = true; M.wave = [0, 0, 0, 0];
  if (view.screen !== "acesso" || media("(prefers-reduced-motion: reduce)")) { M.arrive = 9; M.rev = [0, 0, 4000, 1]; return; }
  M.arrive = .24; M.rev = [0, 0, 120, .3];
}

function step(w: World, a: EntryPose, dt: number, t: number, calm: boolean) {
  const u = a.unit, jump = M.jump || calm, go = { ...a.star, m: view.screen === "abrindo" ? 8 : view.screen === "perfis" ? 7 : 5.4 };
  if (M.arrive < 1.15 && view.screen === "acesso") {
    M.arrive += dt;
    const k = clamp(M.arrive / 1.05), v = k * k * (3 - 2 * k); [go.x, go.y] = onRoad(frame, v);
    go.r = mix(17, 6, v) * u; go.aneis = 0; go.luz = 1.5; go.alc = mix(170, 90, v) * u; go.m = 20;
    M.rev = [S.x, S.y, 150 * u, M.rev[3]];
    if (M.arrive >= 1.15) { M.wave = [S.x, S.y, 0, .45]; S.spin += Math.PI * 2; }
  } else { M.rev[2] = Math.min(4000, M.rev[2] + dt * 1300 * u); if (view.screen !== "acesso") M.arrive = 9; }
  if (touch) { [go.x, go.y] = touch; go.aneis = 0; go.m = 12; go.luz = 2.2; go.alc = 260 * u; go.r = 30 * u; }
  const q = 1 - Math.exp(-dt * 6), c = 1 - Math.exp(-dt * (view.screen === "abrindo" ? 8.5 : 6.2));
  if (jump) { S.x = go.x; S.y = go.y; S.vx = S.vy = 0; }
  else { S.vx += ((go.x - S.x) * go.m * go.m - S.vx * go.m * 1.8) * dt; S.vy += ((go.y - S.y) * go.m * go.m - S.vy * go.m * 1.8) * dt; S.x += S.vx * dt; S.y += S.vy * dt; }
  for (const key of ["r", "luz", "alc", "aneis", "abre"] as const) S[key] = jump ? go[key] : mix(S[key], go[key], q);
  S.turn = jump ? S.spin : mix(S.turn, S.spin, 1 - Math.exp(-dt * 2.6)); S.tor = S.abre * 1.6;
  S.yaw = calm ? .38 : .5 * Math.sin(t * .75) + clamp(S.vx / 1500, -.7, .7); S.pit = calm ? .12 : .13 * Math.sin(t * .53 + 1); S.rol = S.turn + clamp(S.vx / 2600, -.35, .35) + S.abre * 3;
  const near = (x: number, y: number) => { const v = mix(x, y, c); return Math.abs(v - y) < .15 ? y : v; };
  M.road = !M.road || jump ? [...a.road] : M.road.map((v, n) => near(v, a.road[n]));
  M.truck = !M.truck || jump ? [...a.truck] : M.truck.map((v, n) => near(v, a.truck[n]));
  M.axis = jump ? a.axis : near(M.axis, a.axis);
  // O lado do motorista só acende com a imagem dele pronta: nenhuma foto troca de lugar com outra diante da pessoa.
  const lum = [a.lum[0], w.lit ? a.lum[1] : 0];
  M.lum = M.lum.map((v, n) => jump && w.lit ? lum[n] : Math.abs(v - lum[n]) < .004 ? lum[n] : mix(v, lum[n], q));
  if (M.wave[3] > .002) { M.wave[2] += dt * 900 * u; M.wave[3] *= Math.exp(-dt * 1.9); } else M.wave[3] = 0;
  M.t += dt;
  if (jump) trail.forEach(p => { p[0] = S.x; p[1] = S.y; p[2] = 0; });
  else if (M.t > .028) { M.t = 0; const p = trail.pop()!; p[0] = S.x; p[1] = S.y; p[2] = clamp((Math.hypot(S.vx, S.vy) - 60) / 420) * .8; trail.unshift(p); }
  M.jump = false;
}

function draw(w: World, t: number, calm: boolean) {
  const scene = w.scene!, v = frame.format === "v", d = frame.format === "d", [nx, ny, nd] = divider(frame, M.axis), tall = M.truck![3], k = w.canvas.width / frame.w;
  const div = [nx, ny, nd, v ? 58 : d ? 110 : 60], soft = v ? 235 : d ? 110 : 60;
  const roadHere = w.traffic && w.road === roadOf(frame) && !(nd < 0 && view.screen !== "acesso");
  scene.draw({ w: frame.w, h: frame.h, k, t: t % 900, foto: M.road!, foto2: M.truck!, div, lum: M.lum, soft, borda: [80 / tall, 70 / tall], faixa: [0, 1], corre: false, dia: [0, 0], wipe: [0, 0, 0],
    clear: [-3, -2, frame.h + 400, -1], foco: 0, win: [0, 0, 1, 1], winF: [.2, .5], txt: frame.h + 200, lente: 0, pl: NO_PANELS[0], plA: NO_PANELS[1], e: S, onda: M.wave, farol: [0, 0], vel: .55, exp: 0,
    tr: trail.flat(), espelho: 0, veu: 1, rev: M.rev, neb: 0,
    middle: roadHere ? () => w.traffic!.draw({ mode: roadOf(frame), w: frame.w, h: frame.h, k, land: M.road!, div, soft, lum: M.lum[0], rev: M.rev, t: calm ? 20 : t, star: view.screen === "acesso" && M.arrive > 1.1 ? 1 : .25, show: 1 }) : undefined });
}

function loop(now: number) {
  raf = 0;
  const w = world;
  if (!w || !w.root.isConnected || w.mode !== "viva" || !w.scene || document.hidden) return;
  run();
  // Tela de 120 Hz: um quadro sim, outro não. A cena não ganha nada com mais e o aparelho esquenta menos.
  if (now - drawn < 8.6 || w.scene.behind()) return;
  const calm = media("(prefers-reduced-motion: reduce)");
  if (calm && still > 40) return;
  const raw = Math.min((now - last) / 1000, .25), dt = Math.min(raw, .05); last = now; drawn = now; still++;
  pose ||= entryPose(frame, view, w.aspect, w.center);
  step(w, pose, dt, now / 1000, calm); draw(w, now / 1000, calm);
  w.canvas.classList.add("viva");
  pace += (raw - pace) * .06;
  if (++counted > 50 && pace > .024 && !entryRules.anyGpu) {
    counted = 0;
    if (quality > .55) { quality -= .15; resize(w); } else if (pace > .034) w.traffic = null;
  }
}
function run() { if (!raf) raf = requestAnimationFrame(loop); }
document.addEventListener("visibilitychange", () => { if (!document.hidden) { last = performance.now(); run(); } });

/** As imagens paradas: a mesma composição, sem quadros. */
function pin() {
  const w = world; if (!w) return;
  const a = pose ||= entryPose(frame, view, w.aspect, w.center), [nx, ny, nd] = divider(frame, w.mode === "parada" ? a.axis : 1e5), { w: W, h: H } = frame, y = (x: number) => (nd - nx * x) / ny, x = (at: number) => (nd - ny * at) / nx;
  [a.road, a.truck].forEach((r, n) => { const s = w.sides[n].style; s.backgroundSize = `${r[2]}px ${r[3]}px`; s.backgroundPosition = `${r[0]}px ${r[1]}px`; });
  w.sides[0].style.backgroundImage = `url("${ROADS[roadOf(frame)]}")`;
  w.sides[1].style.clipPath = frame.format === "v" ? `polygon(0 ${y(0)}px,${W}px ${y(W)}px,${W}px ${H}px,0 ${H}px)` : `polygon(${x(0)}px 0,${W}px 0,${W}px ${H}px,${x(H)}px ${H}px)`;
  w.star.style.transform = `translate(${a.star.x}px,${a.star.y}px) scale(${a.star.r * 2.9 / 100})`;
}

/** Perfil escolhido: o lado dele cresce enquanto a página é preparada. A navegação já aconteceu; isto só acompanha. */
export function openEntrySide(side: EntrySide) {
  const w = world, before = view, mine = visit;
  if (!w?.root.isConnected) return;
  view = { ...view, screen: "abrindo", chosen: side }; aim(); run();
  // A página não abriu (acesso recusado): a escolha volta ao lugar.
  window.setTimeout(() => { if (visit === mine && world === w && view.screen === "abrindo" && w.root.closest(".en")) { view = before; aim(); run(); } }, 2000);
}
/** A imagem já está na cena: não precisa ser lida de novo. */
export const hasEntryVehicle = (key: string) => world?.vehicle === key;
/** Entrega o veículo do motorista. `null`: ainda não se sabe qual é; o lado dele continua apagado até a imagem estar pronta. */
export function entryVehicle(next: EntryVehicle | null) {
  const w = world; if (!w) return;
  if (!next) { w.lit = false; still = 0; return; }
  if (w.vehicle === next.key && !w.sending) { w.next = null; if ("close" in next.image) next.image.close(); w.lit = true; still = 0; return; }
  w.sides[1].style.backgroundImage = `url("${next.src}")`;
  if (w.mode === "parada") { w.vehicle = next.key; w.aspect = next.aspect; w.center = next.center; w.lit = true; aim(); return; }
  w.next = next; void sendVehicle(w);
}
/** Foto do veículo pronta para a cena, ou a estrada da serra quando ainda não há foto. */
export async function readEntryVehicle(photo: { key: string; src: string; center: [number, number] } | null): Promise<EntryVehicle> {
  if (photo) try { const ready = await preparePhoto(photo.src); return { key: photo.key, src: photo.src, image: ready.image, aspect: ready.aspect, center: photo.center }; } catch { /* foto ilegível: a estrada */ }
  const image = new Image(); image.src = ROADS.h; await image.decode();
  return { key: "serra", src: ROADS.h, image: await createImageBitmap(image), aspect: image.naturalWidth / image.naturalHeight, center: [.5, .5] };
}

/** Leva o ambiente para uma tela. A mesma cena continua de onde estava; a página só diz o que está à vista. */
export function enterWorld(host: HTMLElement, at: EntryFrame, first: EntryView) {
  window.clearTimeout(releaseTimer);
  const mine = ++visit;
  frame = at; view = first; touch = null;
  const w = world ||= build();
  w.root.getAnimations().forEach(a => a.cancel()); w.root.classList.remove("saindo"); w.root.removeAttribute("style");
  host.appendChild(w.root);
  if (!w.lit) w.lit = Boolean(w.vehicle) && !w.next;
  aim(); pin(); resize(w); last = performance.now(); counted = 0; run();
  const here = () => visit === mine && world === w;
  return {
    show(next: EntryView) { if (here()) { if (next.screen !== view.screen) { touch = null; } view = next; aim(); run(); } },
    resize(next: EntryFrame) { if (!here()) return; const turned = roadOf(next) !== roadOf(frame) || next.format !== frame.format; frame = next; if (turned) M.jump = true; aim(); pin(); resize(w); if (w.scene) void paintRoad(w); run(); },
    /** Dedo na paisagem: a estrela vai até ele. */
    touch(point: [number, number] | null) { if (here() && w.mode === "viva" && M.arrive > 1.1) touch = point; },
    spin(turns: number) { S.spin += Math.PI * 2 * turns; },
    /** Sai da tela. Com um perfil escolhido, a última imagem se desfaz por cima da página que abriu, sem segurar nada. */
    leave() {
      if (!here()) return;
      const opened = view.screen === "abrindo" && w.mode === "viva" && !media("(prefers-reduced-motion: reduce)");
      touch = null;
      if (opened) {
        w.root.classList.add("saindo"); w.root.style.cssText = `width:${frame.w}px;height:${frame.h}px;--z:${frame.z}`;
        document.body.appendChild(w.root);
        const gone = w.root.animate([{ opacity: 1, transform: `scale(${frame.z})` }, { opacity: 0, transform: `scale(${frame.z * 1.05})` }], { duration: 280, easing: "cubic-bezier(.3,.6,.3,1)", fill: "forwards" });
        gone.onfinish = () => { if (visit === mine) w.root.remove(); };
      } else w.root.remove();
      // Depois de escolher o perfil a memória da placa vai para a página aberta.
      releaseTimer = window.setTimeout(() => { if (world !== w) return; world = null; pose = null; w.root.remove(); w.scene?.destroy(); }, opened ? 2500 : 30_000);
    },
  };
}
export type EntryWorld = ReturnType<typeof enterWorld>;
