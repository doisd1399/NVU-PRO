import { preparePhoto } from "../driver/guide/stage";
import { createGuideScene, type GuidePhoto, type GuideScene } from "../driver/guide/scene";
import { byProcessor, createTraffic, loadFleet, refuseTraffic, type Traffic } from "../traffic/traffic";
import { TRAFFIC_STILL, trafficClock } from "../traffic/still";
import { divider, entryPose, type EntryFrame, type EntryPose, type EntrySide, type EntryView } from "./layout";

/**
 * Entrada do NVU: o ambiente vivo do Acesso e de Selecionar perfil.
 *
 * A tela abre completa: serra, estrela e veículos na estrada são imagens na mesma composição da cena. A cena é preparada atrás e só
 * aparece inteira, com o trânsito partindo de onde a imagem o mostra: nada surge depois da abertura.
 *
 * Entre as telas e ao escolher um perfil quem se move é um retrato da cena, só com opacity/transform (compositor): a montagem da
 * página ocupa o aparelho e uma cena desenhada quadro a quadro engasgaria junto.
 *
 * Sem WebGL2, ou numa placa que não dá conta, ficam as imagens.
 */
export type EntryVehicle = { key: string; image: GuidePhoto; src: string; aspect: number; center: [number, number] };
type Road = "v" | "h";
type World = {
  root: HTMLElement; canvas: HTMLCanvasElement; plane: HTMLElement; sides: [HTMLElement, HTMLElement]; star: HTMLImageElement;
  road: HTMLImageElement; cars: HTMLImageElement; truck: HTMLImageElement; seam: HTMLElement;
  /** "espera": preparando atrás das imagens; "viva": desenhando; "parada": só as imagens */ mode: "espera" | "viva" | "parada";
  /** quadros prontos; a cena aparece no terceiro */ frames: number; /** perfil escolhido: o retrato assumiu */ frozen: boolean; /** retrato da tela anterior */ before: HTMLElement | null;
  scene: GuideScene | null; traffic: Traffic | null; sent: Road | ""; wanted: Road | "";
  vehicle: string; aspect: number; center: [number, number]; lit: boolean; next: EntryVehicle | null; sending: boolean;
};

/** `anyGpu`: a conferência em computador sem placa de vídeo desenha mesmo assim, por mais lento que seja. */
export const entryRules = { anyGpu: false };
const ROADS: Record<Road, string> = { v: "/assets/entry/serra-v.webp", h: "/assets/entry/serra-h.webp" };
/** A estrela com o brilho e os anéis da cena parada; a imagem vai até sete raios (scripts/build-entry-star.mjs). */
const STARS: Record<Road, string> = { v: "/assets/entry/estrela-v.webp", h: "/assets/entry/estrela-h.webp" };
const NO_PANELS = [new Float32Array(20), new Float32Array(15)] as const;
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a: number, b: number, t: number) => a + (b - a) * t;
const media = (query: string) => Boolean(window.matchMedia?.(query).matches);

let world: World | null = null, releaseTimer = 0, visit = 0;
let frame: EntryFrame = { format: "v", w: 1, h: 1, z: 1 };
let view: EntryView = { screen: "acesso", options: false, sides: { admin: true, driver: true }, current: "", focus: "" };
let pose: EntryPose | null = null;

/* A estrela e a cena, em movimento. */
const S = { x: 0, y: 0, r: 20, vx: 0, vy: 0, yaw: .4, pit: 0, rol: 0, abre: 0, tor: 0, al: 1, aneis: 0, bolha: 0, arco: 0, luz: .6, alc: 120, glow: 1, carga: 0, turn: 0, spin: 0 };
const M = { road: null as number[] | null, truck: null as number[] | null, axis: 0, lum: [0, 0], wave: [0, 0, 0, 0], t: 0, jump: true, clock: 0 };
const ALL = [0, 0, 4000, 1], clock = trafficClock();
const trail = Array.from({ length: 14 }, () => [0, 0, 0]);
let touch: [number, number] | null = null;
let raf = 0, last = 0, drawn = 0, quality = 1, pace = .016, counted = 0, still = 0;

const element = <K extends keyof HTMLElementTagNameMap>(tag: K, name: string) => { const e = document.createElement(tag); e.className = name; e.setAttribute("aria-hidden", "true"); return e; };
const roadOf = (f: EntryFrame): Road => f.format === "v" ? "v" : "h";

function build(): World {
  const root = element("div", "en-mundo"), plane = element("div", "en-plano"), canvas = element("canvas", "en-cena"), star = element("img", "en-estrela");
  const seam = element("b", "");
  const sides = [element("i", ""), element("i", "")] as [HTMLElement, HTMLElement], [road, cars, truck] = [0, 1, 2].map(() => element("img", ""));
  // `sync`: a imagem é pintada no mesmo quadro da tela, nunca um instante depois.
  for (const image of [road, cars, truck, star]) { image.alt = ""; image.decoding = "sync"; }
  truck.hidden = true; sides[0].append(road, cars); sides[1].append(truck); plane.append(...sides, seam); root.append(plane, star, canvas);
  const made: World = { root, canvas, plane, sides, star, road, cars, truck, seam, mode: "espera", frames: 0, frozen: false, before: null, scene: null, traffic: null, sent: "", wanted: "", vehicle: "", aspect: 2.124, center: [.5, .55], lit: false, next: null, sending: false };
  canvas.addEventListener("webglcontextlost", () => { made.scene = null; made.traffic = null; made.sent = ""; if (world === made) rest(made); });
  M.jump = true; M.wave = [0, 0, 0, 0]; M.clock = 0; clock.reset(); quality = 1; pace = .016;
  void prepare(made);
  return made;
}
const alive = (w: World) => world === w;
/** Fica com as imagens paradas. */
function rest(w: World) { w.mode = "parada"; w.root.classList.add("parada"); w.canvas.classList.remove("viva"); pin(); }

/** Espera a página ser pintada: a preparação da placa nunca atrasa o primeiro quadro nem o primeiro toque. */
const painted = () => new Promise<void>(done => { const timer = window.setTimeout(done, 200); requestAnimationFrame(() => requestAnimationFrame(() => { window.clearTimeout(timer); window.setTimeout(done, 0); })); });
async function prepare(w: World) {
  // O que vem do disco já vai sendo lido enquanto a tela é pintada.
  void loadFleet().catch(() => null); void roadBitmap(roadOf(frame)).catch(() => null);
  await painted();
  if (!alive(w)) return;
  // A cena e os veículos são preparados juntos, no mesmo contexto da placa de vídeo.
  const making = createGuideScene(w.canvas, { split: true }).catch(() => null), gl = w.canvas.getContext("webgl2");
  const weak = !gl || byProcessor(gl) && !entryRules.anyGpu, fleet = weak ? null : createTraffic(gl).catch(() => null);
  if (weak) refuseTraffic();
  const scene = await making;
  if (!alive(w)) { scene?.destroy(); return; }
  if (!scene || weak || !(scene.warm() || entryRules.anyGpu)) { scene?.destroy(); rest(w); return; }
  w.scene = scene; resize(w);
  const [road, traffic] = await Promise.all([paintRoad(w), fleet, sendVehicle(w)]);
  if (!alive(w) || !w.scene) return;
  if (!traffic || !road && !w.sent) { w.scene.destroy(); w.scene = null; rest(w); return; }
  w.traffic = traffic; w.mode = "viva"; M.jump = true; last = performance.now(); run();
}
const roads: Partial<Record<Road, Promise<HTMLImageElement>>> = {};
const roadBitmap = async (road: Road) => {
  const image = await (roads[road] ||= (async () => { const i = new Image(); i.decoding = "async"; i.src = ROADS[road]; await i.decode(); return i; })().catch(error => { delete roads[road]; throw error; }));
  return createImageBitmap(image);
};
async function paintRoad(w: World): Promise<boolean> {
  const road = roadOf(frame);
  if (w.wanted === road) return w.sent === road;
  w.wanted = road;
  try {
    const bitmap = await roadBitmap(road);
    if (!alive(w) || !w.scene || w.wanted !== road) { bitmap.close(); return false; }
    if (!await w.scene.photo(bitmap)) return false;
    w.sent = road; still = 0; return true;
  } catch { if (w.wanted === road) w.wanted = ""; return false; }
}
async function sendVehicle(w: World) {
  const next = w.next;
  if (!next || !w.scene || w.sending || w.vehicle === next.key) return;
  w.sending = true; w.next = null;
  const ok = await w.scene.second(next.image).catch(() => false);
  w.sending = false;
  if (!alive(w)) return;
  if (ok) { w.vehicle = next.key; w.aspect = next.aspect; w.center = next.center; w.lit = !w.next; aim(); M.truck = [...pose!.truck]; }
  if (w.next) await sendVehicle(w);
}

function resize(w: World) {
  if (!w.scene) return;
  const limit = Math.sqrt((media("(pointer: coarse)") ? 1.6e6 : 3e6) / (frame.w * frame.h)), k = Math.min(Math.min(window.devicePixelRatio || 1, 3) * frame.z, limit) * quality;
  w.scene.size(Math.round(frame.w * k), Math.round(frame.h * k));
}
function aim() { if (world) pose = entryPose(frame, view, world.aspect, world.center); still = 0; if (world?.mode !== "viva") pin(); }

function step(w: World, a: EntryPose, dt: number, t: number, calm: boolean) {
  const u = a.unit, jump = M.jump || calm, go = { ...a.star, m: view.screen === "perfis" ? 7 : 5.4 };
  if (touch) { [go.x, go.y] = touch; go.aneis = 0; go.m = 12; go.luz = 2.2; go.alc = 260 * u; go.r = 30 * u; }
  const q = 1 - Math.exp(-dt * 6), c = 1 - Math.exp(-dt * 6.2);
  if (jump) { S.x = go.x; S.y = go.y; S.vx = S.vy = 0; }
  else { S.vx += ((go.x - S.x) * go.m * go.m - S.vx * go.m * 1.8) * dt; S.vy += ((go.y - S.y) * go.m * go.m - S.vy * go.m * 1.8) * dt; S.x += S.vx * dt; S.y += S.vy * dt; }
  for (const key of ["r", "luz", "alc", "aneis", "abre"] as const) S[key] = jump ? go[key] : mix(S[key], go[key], q);
  S.turn = jump ? S.spin : mix(S.turn, S.spin, 1 - Math.exp(-dt * 2.6)); S.tor = S.abre * 1.6;
  S.yaw = calm ? .38 : .5 * Math.sin(t * .75 + .86) + clamp(S.vx / 1500, -.7, .7); S.pit = calm ? .12 : .13 * Math.sin(t * .53 + 1.18); S.rol = S.turn + clamp(S.vx / 2600, -.35, .35) + S.abre * 3;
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

function draw(w: World, dt = 0) {
  const scene = w.scene!, v = frame.format === "v", d = frame.format === "d", [nx, ny, nd] = divider(frame, M.axis), tall = M.truck![3], k = w.canvas.width / frame.w;
  const t = M.clock, road = roadOf(frame), traffic = clock.now(road, dt, w.canvas.classList.contains("viva"));
  const div = [nx, ny, nd, v ? 58 : d ? 110 : 60], soft = v ? 235 : d ? 110 : 60;
  const roadHere = w.traffic && w.sent === road && !(nd < 0 && view.screen !== "acesso");
  scene.draw({ w: frame.w, h: frame.h, k, t: t % 900, foto: M.road!, foto2: M.truck!, div, lum: M.lum, soft, borda: [80 / tall, 70 / tall], faixa: [0, 1], corre: false, dia: [0, 0], wipe: [0, 0, 0],
    clear: [-3, -2, frame.h + 400, -1], foco: 0, win: [0, 0, 1, 1], winF: [.2, .5], txt: frame.h + 200, lente: 0, pl: NO_PANELS[0], plA: NO_PANELS[1], e: S, onda: M.wave, farol: [0, 0], vel: .55, exp: 0,
    tr: trail.flat(), espelho: 0, veu: 1, rev: ALL, neb: 0,
    middle: roadHere ? () => w.traffic!.draw({ mode: road, w: frame.w, h: frame.h, k, land: M.road!, div, soft, lum: M.lum[0], rev: ALL, t: traffic, star: view.screen === "acesso" ? 1 : .25, show: 1 }) : undefined });
}

function loop(now: number) {
  raf = 0;
  const w = world;
  if (!w || !w.root.isConnected || w.mode !== "viva" || w.frozen || !w.scene || document.hidden) return;
  run();
  // Tela de 120 Hz: um quadro sim, outro não. A cena não ganha nada com mais e o aparelho esquenta menos.
  if (now - drawn < 8.6 || w.scene.behind()) return;
  const calm = media("(prefers-reduced-motion: reduce)"), seen = w.canvas.classList.contains("viva");
  if (calm && still > 40) return;
  const raw = Math.min((now - last) / 1000, .25), dt = Math.min(raw, .05); last = now; drawn = now; still++;
  pose ||= entryPose(frame, view, w.aspect, w.center);
  if (seen && !calm) M.clock += dt;
  step(w, pose, dt, M.clock, calm); draw(w, calm ? 0 : dt);
  // Os primeiros quadros custam mais: ficam atrás da imagem, e a cena só aparece depois deles.
  if (!seen) { if (++w.frames > 2) w.canvas.classList.add("viva"); counted = 0; return; }
  if (w.before) dissolve(w);
  pace += (raw - pace) * .06;
  if (++counted > 50 && pace > .024 && !entryRules.anyGpu) {
    counted = 0;
    if (quality > .55) { quality -= .15; resize(w); draw(w); } else if (pace > .034) rest(w);
  }
}
/** Retrato do quadro atual. Lido no mesmo instante em que é desenhado: a placa não guarda o quadro anterior. */
function portrait(w: World): HTMLCanvasElement | null {
  if (w.mode !== "viva" || !w.scene || !M.road || !w.canvas.classList.contains("viva")) return null;
  draw(w);
  const copy = document.createElement("canvas"); copy.width = w.canvas.width; copy.height = w.canvas.height;
  copy.getContext("2d", { alpha: false })!.drawImage(w.canvas, 0, 0);
  return copy;
}
/** De uma tela para a outra: a cena já vai para o lugar novo e a anterior se desfaz por cima. */
function change(w: World) {
  if (media("(prefers-reduced-motion: reduce)")) { M.jump = true; return; }
  const old = portrait(w); if (!old) return;
  w.before?.remove(); old.className = "en-antes"; w.root.append(old); w.before = old; M.jump = true;
}
function dissolve(w: World) {
  const old = w.before!; w.before = null;
  old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 280, easing: "cubic-bezier(.3,.1,.3,1)", fill: "forwards" }).finished.catch(() => {}).then(() => old.remove());
}
function run() { if (!raf) raf = requestAnimationFrame(loop); }
document.addEventListener("visibilitychange", () => { if (!document.hidden) { last = performance.now(); run(); } });

/** A composição em imagens: a que abre a tela e a que fica quando não há cena. */
function pin() {
  const w = world; if (!w) return;
  const a = pose ||= entryPose(frame, view, w.aspect, w.center), [nx, ny, nd] = divider(frame, a.axis), { w: W, h: H } = frame, y = (x: number) => (nd - nx * x) / ny, x = (at: number) => (nd - ny * at) / nx;
  const road = roadOf(frame), { src, box } = TRAFFIC_STILL[road], put = (image: HTMLImageElement, [l, t, wide, high]: number[]) => { const s = image.style; s.width = `${wide}px`; s.height = `${high}px`; s.transform = `translate(${l}px,${t}px)`; };
  if (w.road.getAttribute("src") !== ROADS[road]) { w.road.src = ROADS[road]; w.cars.src = src; }
  // Fora do Acesso a estrela não está sobre a serra: a imagem em pé tem só céu em volta.
  const star = STARS[view.screen === "acesso" ? road : "v"]; if (w.star.getAttribute("src") !== star) w.star.src = star;
  put(w.road, a.road); put(w.cars, [a.road[0] + box[0] * a.road[2], a.road[1] + box[1] * a.road[3], box[2] * a.road[2], box[3] * a.road[3]]); put(w.truck, a.truck);
  w.sides[1].style.clipPath = frame.format === "v" ? `polygon(0 ${y(0)}px,${W}px ${y(W)}px,${W}px ${H + 99}px,0 ${H + 99}px)` : `polygon(${x(0)}px 0,${W + 99}px 0,${W + 99}px ${H}px,${x(H)}px ${H}px)`;
  // Os mesmos brilhos e bordas da cena, e a linha de luz na divisa.
  w.road.style.opacity = String(Math.min(1, .86 * a.lum[0])); w.truck.style.opacity = String(.86 * Math.min(1, a.lum[1] + .1));
  const { angle, at } = along(nx, ny, nd), v = frame.format === "v", soft = v ? 235 : frame.format === "d" ? 110 : 60, dark = (d: number, k: number) => `#000000${Math.round(k * 255).toString(16).padStart(2, "0")} ${(at + d).toFixed(1)}px`;
  w.seam.style.background = `linear-gradient(${angle}deg,transparent ${at - 9}px,#19e3dc30 ${at - 3}px,#8ff7f088 ${at - .6}px,#8ff7f088 ${at + .6}px,#19e3dc30 ${at + 3}px,transparent ${at + 9}px),linear-gradient(${angle}deg,${dark(-soft, 0)},${dark(-soft * .66, .12)},${dark(-soft * .36, .36)},${dark(-soft * .14, .66)},${dark(0, .78)},${dark(0, .4)},${dark(26, .12)},${dark(70, 0)})`;
  w.star.style.transform = `translate(${a.star.x}px,${a.star.y}px) scale(${a.star.r * 14 / 100})`;
}

/** Um degradê em CSS que atravessa a divisa: ângulo e a posição dela nele. */
const along = (nx: number, ny: number, nd: number) => ({ angle: Math.atan2(nx, -ny) * 180 / Math.PI, at: nd - (frame.w / 2 * nx + frame.h / 2 * ny) + (Math.abs(frame.w * nx) + Math.abs(frame.h * ny)) / 2 });

/* ---------- perfil escolhido ---------- */
let cover: { copy: HTMLElement; began: number; done: () => void } | null = null;
const SCREEN = document.documentElement;
/**
 * Um retrato da tela, texto incluído, avança devagar para o lado escolhido enquanto a página é montada embaixo, e se desfaz sobre
 * ela já pintada. A navegação acontece no próprio toque; tudo aqui corre no compositor, então a montagem não o faz engasgar.
 */
export function openEntrySide(side: EntrySide) {
  const w = world, page = w?.root.closest<HTMLElement>(".en"), mine = visit;
  if (!w || !page || cover) return;
  if (media("(prefers-reduced-motion: reduce)")) return;
  const shot = portrait(w), copy = page.cloneNode(true) as HTMLElement; w.frozen = true;
  copy.classList.add("saindo"); copy.setAttribute("aria-hidden", "true"); copy.inert = true;
  const canvas = copy.querySelector("canvas.en-cena"); if (shot) { shot.className = "en-cena viva"; canvas?.replaceWith(shot); } else canvas?.remove();
  const q = divider(frame, pose!.axis), away = side === "driver", v = frame.format === "v", scenery = copy.querySelector<HTMLElement>(".en-fundo")!, shade = element("div", "en-sombra");
  // O outro lado escurece, com a borda macia sobre a divisa.
  const both = view.sides.admin && view.sides.driver, { angle, at } = along(...q);
  if (both) shade.style.background = away ? `linear-gradient(${angle}deg,#0d1011c8 ${at - 70}px,#0d101100 ${at + 30}px)` : `linear-gradient(${angle}deg,#0d101100 ${at - 30}px,#0d1011c8 ${at + 70}px)`;
  scenery.append(shade); document.body.append(copy);
  const side2 = both ? away ? .74 : .26 : .5;
  scenery.style.transformOrigin = v ? `50% ${side2 * 100}%` : `${side2 * 100}% 55%`;
  const ease = "cubic-bezier(.2,.65,.3,1)", keep = { fill: "forwards", easing: ease } as const;
  scenery.animate([{ transform: "scale(1)" }, { transform: "scale(1.07)" }], { ...keep, duration: 1500 });
  shade.animate([{ opacity: 0 }, { opacity: 1 }], { ...keep, duration: 280 });
  copy.querySelectorAll(`.en-cb,.en-ro2,.en-folha,.en-zn:not(.en-${away ? "motorista" : "admin"})`).forEach(part => part.animate([{ opacity: 1 }, { opacity: 0 }], { ...keep, duration: 180 }));
  SCREEN.dataset.nvuSaida = "";
  let over = false;
  const mineCover = cover = { copy, began: performance.now(), done() {
    if (over) return; over = true;
    copy.style.pointerEvents = "none";
    copy.animate([{ opacity: 1 }, { opacity: 0 }], { ...keep, duration: 260 }).finished.catch(() => {}).then(() => { copy.remove(); if (cover === mineCover) { cover = null; delete SCREEN.dataset.nvuSaida; } });
  } };
  // A página não abriu (acesso recusado): a escolha volta ao lugar.
  window.setTimeout(() => { if (visit === mine && world === w && w.root.isConnected) { w.frozen = false; last = performance.now(); run(); } mineCover.done(); }, 4000);
}
/** A página abriu: espera ela ser pintada, com as fotos à vista, e desfaz o retrato. */
async function reveal() {
  const mine = cover; if (!mine) return;
  const next = () => new Promise<void>(done => { const timer = window.setTimeout(done, 400); requestAnimationFrame(() => { window.clearTimeout(timer); done(); }); });
  await next(); await next();
  const until = performance.now() + 350, waiting = () => [...document.querySelectorAll<HTMLImageElement>("#root img")].some(i => { if (i.complete || !i.src) return false; const b = i.getBoundingClientRect(); return b.width > 0 && b.bottom > 0 && b.top < innerHeight && b.right > 0 && b.left < innerWidth; });
  while (performance.now() < until && waiting()) await next();
  mine.done();
}

/** Mostra logo a foto do veículo, antes de a cena a receber. */
export async function previewEntryVehicle(photo: { src: string; center: [number, number] } | null) {
  const w = world, src = photo?.src || ROADS.h; if (!w || w.mode === "viva" || w.truck.getAttribute("src") === src) return;
  w.truck.src = src;
  await w.truck.decode().catch(() => {});
  if (!alive(w) || w.truck.getAttribute("src") !== src || !w.truck.naturalWidth) return;
  w.truck.hidden = false; w.aspect = w.truck.naturalWidth / w.truck.naturalHeight; w.center = photo?.center || [.5, .5]; aim();
}
/** A imagem já está na cena: não precisa ser lida de novo. */
export const hasEntryVehicle = (key: string) => world?.vehicle === key;
/** Entrega o veículo do motorista. `null`: ainda não se sabe qual é; o lado dele continua apagado até a imagem estar pronta. */
export function entryVehicle(next: EntryVehicle | null) {
  const w = world; if (!w) return;
  if (!next) { w.lit = false; still = 0; return; }
  if (w.vehicle === next.key && !w.sending) { w.next = null; if ("close" in next.image) next.image.close(); w.lit = true; still = 0; return; }
  w.truck.src = next.src; w.truck.hidden = false;
  if (w.mode !== "viva") { w.aspect = next.aspect; w.center = next.center; aim(); }
  if (w.mode === "parada") { w.vehicle = next.key; w.lit = true; return; }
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
  // A mesma cena, em outra tela: a anterior se desfaz sobre a nova.
  if (world && first.screen !== view.screen) change(world);
  frame = at; view = first; touch = null;
  const w = world ||= build();
  w.frozen = false; host.appendChild(w.root);
  if (!w.lit) w.lit = Boolean(w.vehicle) && !w.next;
  aim(); pin(); resize(w); if (w.scene) void paintRoad(w); last = performance.now(); counted = 0; run();
  const here = () => visit === mine && world === w;
  return {
    show(next: EntryView) { if (here()) { if (next.screen !== view.screen) { touch = null; change(w); } view = next; aim(); run(); } },
    resize(next: EntryFrame) { if (!here()) return; const turned = roadOf(next) !== roadOf(frame) || next.format !== frame.format; frame = next; if (turned) M.jump = true; aim(); pin(); resize(w); if (w.scene) { void paintRoad(w); if (w.mode === "viva" && M.road && !turned) draw(w); } run(); },
    /** Dedo na paisagem: a estrela vai até ele. */
    touch(point: [number, number] | null) { if (here() && w.mode === "viva") touch = point; },
    spin(turns: number) { S.spin += Math.PI * 2 * turns; },
    /** Sai da tela. Com um perfil escolhido, o retrato já está por cima e se desfaz quando a página estiver pintada. */
    leave() {
      if (!here()) return;
      const opened = w.frozen; touch = null; w.root.remove();
      if (opened) void reveal();
      // Depois de escolher o perfil a memória da placa vai para a página aberta.
      releaseTimer = window.setTimeout(() => { if (world !== w) return; world = null; pose = null; w.root.remove(); w.scene?.destroy(); }, opened ? 2500 : 30_000);
    },
  };
}
export type EntryWorld = ReturnType<typeof enterWorld>;
