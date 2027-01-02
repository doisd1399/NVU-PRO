import LiveWorker from "./live.worker?worker&inline";
import type { LiveLevel, LiveNews, LiveOrder, LiveScene } from "./live";
import { divider, entryFrame, entryPose, PLATE, wideRoad, type EntryFrame, type EntryPose, type EntrySide, type EntryView, type Rect } from "./layout";
import { clockHour, needsOf, periodAt } from "./serra/light";
import { EXTRA_SKY } from "./serra/size";

/**
 * Entrada do NVU: o ambiente vivo do Acesso, do login e de Selecionar perfil. É um só, atrás das três páginas, e nunca sai do lugar no
 * documento: de uma tela para a outra é a câmera que anda.
 *
 * Tudo o que se move é uma camada da placa de vídeo (transform/opacity): a Serra do Mar com os veículos, na luz da hora do aparelho, o lado do motorista com a foto
 * dele, a linha de luz da divisa e a estrela. O movimento começa no toque e não depende da página que está sendo montada. O que está
 * vivo dentro das camadas, trânsito e estrela, é desenhado numa linha separada (live.ts).
 *
 * A tela só abre quando está inteira: imagens, veículos andando e página aparecem juntos. Sem WebGL2, ou numa placa que não dá
 * conta, ficam as imagens de abertura, que são a mesma composição parada.
 */
type Road = "v" | "h";
export type EntryPhoto = { key: string; src: string; center: [number, number] };
type World = {
  root: HTMLElement; stage: HTMLElement; cut: HTMLElement; cutIn: HTMLElement; scene: HTMLElement; land: HTMLElement; still: HTMLImageElement; beyond: HTMLElement; sea: HTMLCanvasElement; dim: HTMLElement;
  side: HTMLElement; sideIn: HTMLElement; photo: HTMLElement; truck: HTMLImageElement; seam: HTMLElement; edge: HTMLElement; texts: HTMLElement;
  star: HTMLElement; halo: HTMLElement; gem: HTMLElement; stillStar: HTMLImageElement; crystal: HTMLCanvasElement;
  tell: (order: LiveOrder, transfer?: Transferable[]) => void; /** desliga a linha separada */ stop: () => void; /** número da tentativa atual da cena viva */ tries: number; /** tropeços seguidos, sem um bom tempo de cena entre eles */ falls: number; /** quando a cena atual apareceu; 0: ainda não */ since: number; live: "preparando" | "viva" | "parada"; armed: string; /** imagens da cena já enviadas à linha separada */ sent: Set<string>;
  /** imagens da tela prontas */ pictures: boolean; /** a página pode aparecer */ settled: boolean; /** voltando à entrada com as imagens já no aparelho: abre com elas, sem esperar a cena viva */ back: boolean;
  /** "fechada": ainda não apareceu; "dorme": fora da tela, pronta para voltar */ state: "fechada" | "aberta" | "dorme"; late: boolean;
  /** a foto do lado do motorista */ vehicle: string; wanted: string; lit: boolean; aspect: number; center: [number, number];
};

/** `anyGpu`: a conferência em computador sem placa de vídeo desenha mesmo assim, por mais lento que seja. */
export const entryRules = { anyGpu: false, /** o mais tarde (ms) que o app abre, com o que já estiver pronto */ limit: 2600, /** quando (ms) tentar de novo a cena viva que não entrou */ again: [2500, 8000, 20000], /** cena que viveu mais que isto (ms) e caiu: foi o sistema, não a placa; volta logo */ steady: 12000, soon: 260 };
const MAR = "/assets/entry/mar/", FLEET = "/assets/traffic/frota.bin", /** o que o cristal reflete, a mesma coisa a qualquer hora: o brilho dele é sempre o aprovado */ GLINT = `${MAR}reflexo.webp`;
/** Imagens de abertura: a mesma cena parada, em quatro horas do dia (scripts/build-entry-scene.mjs). index.html já as pede. */
export const stillOf = (road: Road) => `${MAR}aberta-${road}-${periodAt(clockHour())}.webp`, starOf = (road: Road) => `${MAR}estrela-${road}.webp`;
/** O canvas da estrela tem oito raios de lado: o brilho dela termina ali. */
const REACH = 8;
const HTML = document.documentElement;

/* Os movimentos: duração e curva. Todos partem rápido e chegam macio. */
type Move = [ms: number, curve: string];
const CAMERA: Move = [760, "cubic-bezier(.24,.62,.14,1)"], ARRIVE: Move = [1150, "cubic-bezier(.42,.02,.12,1)"], NOTICE: Move = [380, "cubic-bezier(.2,.7,.2,1)"];
const OPEN: Move = [520, "cubic-bezier(.3,.3,.12,1)"], SWEEP: Move = [500, "cubic-bezier(.4,.1,.2,1)"];

let world: World | null = null, visit = 0, page: HTMLElement | null = null;
let frame: EntryFrame = { format: "v", w: 1, h: 1, z: 1 };
let view: EntryView = { screen: "acesso", options: false, sides: { admin: true, driver: true }, current: "", focus: "" };
let pose: EntryPose = entryPose(frame, view, 2, [.5, .55]);

/** O que este aparelho deu conta da última vez; depois de alguns dias, mede de novo do zero. */
const PACE = "nvu:entrada-ritmo";
const learned = (): LiveLevel => { try { const [level, at] = JSON.parse(localStorage.getItem(PACE) || "[]"); return level && Date.now() - at < 4 * 864e5 ? 2 : 0; } catch { return 0; } };
const learn = () => { try { localStorage.setItem(PACE, JSON.stringify([2, Date.now()])); } catch { /* sem memória local */ } };

const isAndroid = () => /Android/i.test(navigator.userAgent) || !!document.querySelector('[data-nvu-native-android="true"]');
const calm = () => Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
const roadOf = (f: EntryFrame): Road => f.format === "v" ? "v" : "h";
const wait = (ms: number) => new Promise<void>(done => window.setTimeout(done, ms));
/** Próximo quadro; com a tela escondida, ou ainda atrás da abertura do Android, não há quadros e o relógio resolve. */
const nextFrame = (limit = 100) => new Promise<void>(done => { const timer = window.setTimeout(done, limit); requestAnimationFrame(() => { window.clearTimeout(timer); done(); }); });
const element = <K extends keyof HTMLElementTagNameMap>(tag: K, name: string, ...inside: Node[]) => { const e = document.createElement(tag); e.className = name; e.append(...inside); return e; };
const picture = (name: string) => { const image = element("img", name); image.alt = ""; image.decoding = "async"; return image; };

/* ---------- montagem ---------- */
function build(): World {
  const still = picture("en-serra"), beyond = element("i", "en-alem"), sea = element("canvas", "en-vivo"), dim = element("i", "en-sombra"), land = element("div", "en-estrada", beyond, still, sea, dim);
  const truck = picture(""), photo = element("div", "en-foto", truck), sideIn = element("div", "en-lado-in", photo), side = element("div", "en-lado", sideIn), seam = element("div", "en-fio");
  const stillStar = picture("en-parado"), crystal = element("canvas", "en-vivo"), halo = element("i", "en-halo"), gem = element("div", "en-estrela", stillStar, crystal), star = element("div", "en-astro", halo, gem);
  const scene = element("div", "en-cena", land, side, seam, element("div", "en-alto"), element("div", "en-veu"), element("div", "en-veus")), texts = element("div", "en en-textos");
  const cutIn = element("div", "en-corte-in", scene, texts), cut = element("div", "en-corte", cutIn), edge = element("div", "en-gume");
  const stage = element("div", "en-quadro", cut, edge, star), root = element("div", "en-mundo", stage);
  root.setAttribute("aria-hidden", "true");
  const app = document.getElementById("root"); if (app?.parentElement) app.before(root); else document.body.prepend(root);
  const w: World = { root, stage, cut, cutIn, scene, land, still, beyond, sea, dim, side, sideIn, photo, truck, seam, edge, texts, star, halo, gem, stillStar, crystal,
    tell: () => {}, stop: () => {}, tries: 0, falls: 0, since: 0, live: "preparando", armed: "", sent: new Set(), pictures: false, settled: false, back: false, state: "fechada", late: false, vehicle: "", wanted: "", lit: false, aspect: 2.124, center: [.5, .55] };
  void ignite(w);
  return w;
}
/** Liga a linha separada. Os modelos e as imagens vão daqui, e ela não busca nada; enquanto eles chegam, a placa já vai sendo preparada. */
async function ignite(w: World) {
  w.sent = new Set(); const mine = ++w.tries, failed = () => { if (mine === w.tries) again(w); };
  try {
    const goods = Promise.all([fetch(FLEET).then(answer => { if (!answer.ok) throw new Error("FLEET"); return answer.arrayBuffer(); }), fetch(GLINT).then(answer => { if (!answer.ok) throw new Error("GLINT"); return answer.blob(); }).then(file => createImageBitmap(file))]);
    goods.catch(() => {}); // tratado no fim, quando for a vez dele
    const hear = (news: LiveNews) => { if (mine !== w.tries) return; if (news === "pronta") void wake(w); else if (news === "pesada") learn(); else if (news === "falhou") failed(); else rest(w); }, how = { anyGpu: entryRules.anyGpu, level: learned() };
    if (typeof Worker === "function" && "transferControlToOffscreen" in w.sea && typeof OffscreenCanvas === "function") {
      const worker = new LiveWorker(), sea = w.sea.transferControlToOffscreen(), star = w.crystal.transferControlToOffscreen();
      worker.onmessage = ({ data }) => hear(data); worker.onerror = failed; w.stop = () => worker.terminate();
      w.tell = (order, transfer = []) => worker.postMessage(order, transfer);
      w.tell({ to: "liga", sea, star, ...how }, [sea, star]);
    } else {
      // Navegador sem canvas em outra linha: o mesmo desenho, nesta.
      const { startLive } = await import("./live"), obey = startLive(hear);
      w.tell = order => obey(order);
      w.tell({ to: "liga", sea: w.sea, star: w.crystal, ...how });
    }
    const [fleet, view] = await goods; if (mine !== w.tries) return;
    w.tell({ to: "traz", fleet, view }, [fleet, view]);
    w.armed = ""; if (loan) lend(w); else if (w.state !== "dorme") arm(w);
  } catch { failed(); }
}
/** Manda à linha separada as imagens que a paisagem pede nesta hora e que ela ainda não tem. */
async function supply(w: World, road: Road) {
  const mine = w.tries, names = needsOf(road, clockHour()).filter(name => !w.sent.has(name)); names.forEach(name => w.sent.add(name));
  await Promise.all(names.map(async name => { try { const answer = await fetch(`${MAR}${name}.webp`); if (!answer.ok) throw new Error(name); const file = await answer.blob(); if (mine === w.tries) w.tell({ to: "imagens", files: { [name]: file } }); } catch (error) { if (mine === w.tries) w.sent.delete(name); throw error; } }));
}
/** O relógio anda com a tela aberta: a luz da cena acompanha, sem troca visível. */
function pass(w: World) { if (w.live !== "viva" || !loan && w.state !== "aberta" || document.hidden) return; HTML.dataset.nvuHora = periodAt(clockHour()); supply(w, loan ? loan.scene.road : roadOf(frame)).catch(() => {}); w.tell({ to: "hora", hour: clockHour() }); }
window.setInterval(() => { if (world) pass(world); }, 45000);
/** Sem cena viva: ficam as imagens de abertura. */
function rest(w: World) { w.live = "parada"; w.root.classList.remove("viva"); w.root.classList.add("parada"); loan?.hear(false); check(w); }
/**
 * A placa estava ocupada (um jogo aberto), foi reiniciada pelo sistema ou algo não chegou: as imagens seguram a tela e a cena é
 * tentada de novo, em canvas novos, cada vez mais espaçado. Um tropeço não pode congelar a tela até o app ser fechado.
 *
 * O Android toma a placa de um app que foi para segundo plano. Essa queda não conta como tropeço (a cena vinha bem) e, com o app
 * escondido, nada é refeito: a cena volta assim que a pessoa volta.
 */
function again(w: World) {
  const mine = w.tries, lived = w.since && performance.now() - w.since > entryRules.steady; rest(w); w.stop(); w.stop = () => {}; w.tell = () => {};
  if (lived) w.falls = 0;
  const wait = lived ? entryRules.soon : entryRules.again[w.falls]; w.since = 0; w.falls++;
  if (wait === undefined) return;
  const retry = () => {
    if (mine !== w.tries) return;
    if (document.hidden) { document.addEventListener("visibilitychange", retry, { once: true }); return; }
    const [sea, crystal] = [w.sea, w.crystal].map(old => { const fresh = old.cloneNode() as HTMLCanvasElement; old.replaceWith(fresh); return fresh; });
    Object.assign(w, { sea, crystal }); w.live = "preparando"; w.root.classList.remove("parada"); void ignite(w);
  };
  window.setTimeout(retry, wait);
}
/** O primeiro quadro vivo está na tela, igual às imagens de abertura: elas saem e o trânsito parte. */
async function wake(w: World) {
  if (loan) { if (w.live === "preparando") { w.live = "viva"; w.since = performance.now(); run(w); loan.hear(true); } return; }
  await nextFrame(); await nextFrame();
  if (w.live !== "preparando" || w.state === "dorme") return;
  w.live = "viva"; w.since = performance.now(); w.root.classList.add("viva"); aimStar(w); run(w); check(w);
}
/** `cover`: o lado que já tomou a tela; o que ele tapa deixa de ser desenhado. Com a página sendo descoberta, a estrela só viaja. */
const run = (w: World, cover: EntrySide | "" = "", star = true) => { if (w.live !== "viva") return; if (loan) w.tell({ to: "anda", on: loan.on && !document.hidden, sea: true, star: false }); else w.tell({ to: "anda", on: w.state === "aberta" && !document.hidden && !calm() && (star || cover !== "driver"), sea: cover !== "driver", star }); };
document.addEventListener("visibilitychange", () => { if (world) { run(world); pass(world); } });
/** Raio da estrela no Acesso: é nesse tamanho que ela é desenhada, e as outras telas só a diminuem. */
const starSize = () => 41 * (frame.format === "v" ? 1 : frame.format === "d" ? 1.5 : .8);
function arm(w: World) {
  if (w.live === "parada") return;
  const r = starSize(), side = r * REACH, /* no monitor comum a estrela é desenhada no dobro e reduzida: as pontas saem lisas */ k = Math.min(Math.max(Math.min(window.devicePixelRatio || 1, 2.6) * frame.z, 2), 880 / side), road = roadOf(frame), [x, y, lw, lh] = wideRoad(frame), at = entryPose(frame, { ...view, screen: "acesso", options: false }, 2, [.5, .5]).star;
  // Tantos pontos quanto a tela mostra, até o que cabe na placa: celular 2 milhões, computador 2,6.
  const sharp = Math.min((window.devicePixelRatio || 1) * frame.z, Math.sqrt((matchMedia("(pointer: coarse)").matches ? 2e6 : 2.6e6) / (frame.w * frame.h)), PLATE[road].w / lw), size: [number, number] = [Math.round(lw * sharp), Math.round(lh * (1 + EXTRA_SKY[road]) * sharp)];
  const key = [road, r, k.toFixed(2), ...size].join();
  if (w.armed === key) return;
  w.armed = key; w.live = "preparando"; w.root.classList.remove("viva"); supply(w, road).catch(() => again(w));
  w.tell({ to: "arma", scene: { road, hour: clockHour(), size, plate: [lw, lh], r, side, k, land: [x - at.x + side / 2, y - lh * EXTRA_SKY[road] - at.y + side / 2, lw, lh * (1 + EXTRA_SKY[road])] } });
}
let turns = 0;
/** O clarão da estrela na mata fica onde ela está, medido na paisagem como o Acesso a mostra. */
const aimStar = (w: World) => { const [x, y, wide] = pose.road, [, , lw] = wideRoad(frame), q = lw / wide, { star } = pose; w.tell({ to: "estrela", rings: star.aneis, open: star.abre, turn: calm() ? 0 : turns, light: [(star.x - x) * q, (star.y - y) * q, star.alc * q, star.luz] }); turns = 0; };
/** O pedaço da paisagem à vista num lugar da câmera, de 0 a 1 do desenho: o que a tela corta e o que o outro lado tapa não se desenha. */
function visible({ road: [x, y, lw, lh], axis }: EntryPose) {
  const extra = EXTRA_SKY[roadOf(frame)], tall = lh * (1 + extra), top = y - lh * extra, v = frame.format === "v", lean = v ? frame.w * .08 : frame.h * .1, right = v ? frame.w : Math.min(frame.w, axis + lean), foot = v ? Math.min(frame.h, axis + lean) : frame.h, part = (n: number) => Math.min(1, Math.max(0, n));
  return [part(-x / lw), part(-top / tall), part((right - x) / lw), part((foot - top) / tall)];
}
let looking = 0;
/** Enquanto a câmera viaja a paisagem é desenhada inteira; parada, só o que está à vista. */
function look(w: World, ms: number) {
  window.clearTimeout(looking);
  w.tell({ to: "olha", see: ms ? [0, 0, 1, 1] : visible(pose) });
  if (ms) looking = window.setTimeout(() => look(w, 0), ms + 80);
}

/* ---------- lugares ---------- */
/** A reta da divisa como peça girada: um ponto dela na tela e o ângulo. */
const tilt = () => { const [nx, ny] = divider(frame, 0); return Math.atan2(-nx, ny); };
const spot = (axis: number): [number, number] => frame.format === "v" ? [frame.w / 2, axis] : [axis, frame.h / 2];
const along = (axis: number) => { const [x, y] = spot(axis); return `translate(${x.toFixed(2)}px,${y.toFixed(2)}px) rotate(${tilt()}rad)`; };
const undone = (axis: number) => { const [x, y] = spot(axis); return `rotate(${-tilt()}rad) translate(${(-x).toFixed(2)}px,${(-y).toFixed(2)}px)`; };
/** Meia largura da reta e profundidade de cada lado que cobrem a tela em qualquer posição. */
const spread = () => { const v = frame.format === "v", s = Math.sin(Math.abs(tilt())), c = Math.cos(tilt()); return v ? { half: frame.w * .5 * c + frame.h * s + 40, deep: frame.h * 1.45 } : { half: frame.h * .5 * s + frame.w * c + 40, deep: frame.w * 1.5 }; };
const density = () => Math.max(1, (window.devicePixelRatio || 1) * frame.z);

/** Tamanho das peças no quadro atual. As imagens ficam no tamanho natural delas em pontos da tela; os lugares só as escalam. */
function measure(w: World) {
  const road = roadOf(frame), { w: W, h: H } = PLATE[road], tall = H * (1 + EXTRA_SKY[road]), d = density(), { half, deep } = spread(), v = frame.format === "v";
  w.root.dataset.f = frame.format; HTML.dataset.nvuHora = periodAt(clockHour());
  w.texts.dataset.f = frame.format;
  Object.assign(w.stage.style, { width: `${frame.w}px`, height: `${frame.h}px`, transform: frame.z === 1 ? "" : `scale(${frame.z})` });
  w.stage.style.setProperty("--w", `${frame.w}px`); w.stage.style.setProperty("--h", `${frame.h}px`);
  Object.assign(w.land.style, { width: `${W / d}px`, height: `${tall / d}px` });
  Object.assign(w.side.style, { left: `${-half}px`, width: `${half * 2}px`, height: `${deep}px`, transformOrigin: `${half}px 0` });
  w.sideIn.style.left = `${half}px`;
  const soft = v ? 235 : frame.format === "d" ? 110 : 60, wide = (v ? frame.w * .5 / Math.cos(tilt()) : frame.h * .5 / Math.sin(Math.abs(tilt()))) + soft * .25 + 12;
  Object.assign(w.seam.style, { left: `${-wide}px`, top: `${-soft}px`, width: `${wide * 2}px`, height: `${soft + 70}px`, transformOrigin: `${wide}px ${soft}px` });
  w.seam.style.setProperty("--m", `${soft}px`);
  const r = starSize(); Object.assign(w.gem.style, { width: `${r * REACH}px`, height: `${r * REACH}px`, margin: `${-r * REACH / 2}px` });
  const src = stillOf(road);
  if (w.still.getAttribute("src") !== src) {
    w.pictures = false; w.still.src = src; w.beyond.style.backgroundImage = `url(${src})`; w.stillStar.src = starOf(road);
    // A letra dos títulos também: ela não pode trocar de desenho com a tela à vista.
    void Promise.allSettled([...[w.still, w.stillStar].map(i => i.decode()), document.fonts?.load('italic 800 35px "Saira NVU"')]).then(() => { if (w.still.getAttribute("src") === src) { w.pictures = true; check(w); } });
  }
}
/** `arriving`: a tela vai aparecer pela estrada inteira. `travel`: até quando dura a viagem de uma tela à outra. */
let arriving = false, travel = 0;
/** Leva cada camada ao lugar da tela atual. Sem `move`, sem movimento. */
function place(w: World, move: Move | null) {
  const at = arriving && view.screen === "perfis" ? { ...view, screen: "acesso" as const, options: false } : view, now = performance.now();
  // Um detalhe que muda no meio da viagem não encurta o caminho.
  if (move === NOTICE && travel - now > 160) move = [travel - now, CAMERA[1]]; else if (move && move !== NOTICE) travel = now + move[0];
  pose = entryPose(frame, at, w.aspect, w.center);
  const { root } = w, still = !move || calm() || w.state !== "aberta", d = density(), road = roadOf(frame), { w: W, h: H } = PLATE[road], [rl, rt, rw, rh] = pose.road, [tl, tt, tw] = pose.truck, base = parseFloat(w.photo.style.width) || 1;
  if (still) root.classList.add("salto"); else { root.style.setProperty("--t", `${move[0]}ms`); root.style.setProperty("--e", move[1]); }
  root.dataset.tela = at.screen;
  // Tamanho e lugar caem certos nos pontos da tela: uma fração de ponto já deixaria a paisagem inteira mole.
  const dots = (n: number) => Math.round(n * d), tall = H * (1 + EXTRA_SKY[road]);
  w.land.style.transform = `translate(${dots(rl) / d}px,${dots(rt - rh * EXTRA_SKY[road]) / d}px) scale(${dots(rw) / W},${dots(rh * (1 + EXTRA_SKY[road])) / tall})`;
  w.dim.style.opacity = String(1 - Math.min(1, pose.lum[0]));
  w.side.style.transform = w.seam.style.transform = along(pose.axis); w.sideIn.style.transform = undone(pose.axis);
  w.photo.style.transform = `translate(${tl.toFixed(2)}px,${tt.toFixed(2)}px) scale(${tw / base})`;
  w.truck.style.opacity = w.lit ? String(.86 * Math.min(1, pose.lum[1] + .1)) : "0";
  w.halo.style.transform = `scale(${pose.star.alc / 100})`; w.halo.style.opacity = String(Math.min(1, pose.star.luz / 1.9));
  w.gem.style.transform = `scale(${pose.star.r / starSize()})`; sendStar(w, pose.star.x, pose.star.y);
  aimStar(w); look(w, still ? 0 : move![0]);
  if (still) { void root.offsetWidth; root.classList.remove("salto"); }
}
const sendStar = (w: World, x: number, y: number) => { w.star.style.transform = `translate(${x.toFixed(2)}px,${y.toFixed(2)}px)`; };

/* ---------- abrir a tela ---------- */
/** Abre quando está tudo ali: a página, as imagens, os veículos andando e, em Selecionar perfil, a foto do motorista. */
function check(w: World) {
  if (w.state !== "fechada" || !page) return;
  if (w.late || w.settled && w.pictures && (w.back || w.live !== "preparando") && (view.screen !== "perfis" || w.lit)) void appear(w);
}
/** O mais tarde que a tela abre, com o que já estiver pronto. */
let curtain = 0;
function close(w: World, limit: number) {
  w.state = "fechada"; w.late = false; w.root.hidden = false; HTML.dataset.nvuFechada = "";
  window.clearTimeout(curtain); curtain = window.setTimeout(() => { w.late = true; check(w); }, limit);
}
async function appear(w: World) {
  window.clearTimeout(curtain); w.state = "aberta";
  // Selecionar perfil parte da estrada inteira: é ela que vira o lado do administrador.
  arriving = view.screen === "perfis" && !calm(); place(w, null); run(w);
  // Quase invisível por dois quadros: a placa recebe todas as camadas antes de a tela aparecer inteira.
  HTML.dataset.nvuFechada = "quase"; await nextFrame(); await nextFrame();
  if (w.state !== "aberta") return;
  void uncover();
  if (arriving) { arriving = false; if (w.state === "aberta") { turns = 1; place(w, ARRIVE); } }
  // Na volta, a cena viva é montada depois do movimento de chegada: ela não disputa a placa com ele.
  if (w.back) { w.back = false; const due = visit; window.setTimeout(() => { if (visit === due && world === w && w.state === "aberta" && !opening) arm(w); }, Math.max(0, travel - performance.now()) + 40); }
}
/** Chama `go` com a entrada aberta e parada: preparar código no meio do movimento de chegada tirava quadros dele. Devolve o cancelamento. */
export function whenEntryRests(go: () => void): () => void {
  let timer = 0;
  const look = () => { const left = HTML.dataset.nvuFechada !== undefined || arriving ? 90 : travel - performance.now(); if (left > 0) timer = window.setTimeout(look, Math.min(left + 30, 300)); else go(); };
  timer = window.setTimeout(look, 0);
  return () => window.clearTimeout(timer);
}
/** Uma só passagem na abertura a frio. Envie o sinal ao Android somente
 * depois de apresentar o app opaco, inclusive ao restaurar direto no painel. */
async function uncover() {
  const native = isAndroid() && !!(window as Window & { Capacitor?: unknown }).Capacitor;
  if (native) HTML.dataset.nvuSplash = "";
  delete HTML.dataset.nvuFechada;
  if (native) {
    await nextFrame(); await nextFrame();
    delete HTML.dataset.nvuSplash;
  }
  showNative();
}
/** Android: a abertura do sistema fica na tela até aqui. */
const showNative = () => { try { void (window as unknown as { Capacitor?: { nativePromise?: (plugin: string, method: string, options: object) => Promise<unknown> } }).Capacitor?.nativePromise?.("NvuOpening", "ready", {})?.catch(() => {}); } catch { /* sem o app nativo */ } };
/** O app abriu em outra página: nada da entrada aparece. */
export async function skipEntry() {
  if (HTML.dataset.nvuFechada === undefined) return page ? undefined : showNative();
  await pagePainted(performance.now() + 2500);
  if (page) return;
  window.clearTimeout(curtain); if (world) sleep(world); await uncover();
}
function sleep(w: World) {
  if (w.state === "dorme") return;
  w.state = "dorme"; w.back = false; w.armed = ""; if (w.live === "viva") w.live = "preparando";
  w.root.hidden = true; w.root.classList.remove("viva"); w.tell({ to: "dorme" }); w.texts.replaceChildren(); if (loan) lend(w);
}
/** Antes de a página existir: imagens, placa de vídeo e veículos já vão sendo preparados. */
export function startEntry() {
  if (world) return;
  frame = entryFrame(window.innerWidth, window.innerHeight);
  const w = world = build(); close(w, Math.max(600, entryRules.limit - performance.now())); measure(w); place(w, null); supply(w, roadOf(frame)).catch(() => again(w));
}

/* ---------- perfil escolhido ---------- */
let opening: { side: EntrySide; began: number; view: EntryView; moves: Animation[]; timer: number } | null = null;
const fade = (part: Element, ms: number) => part.animate([{ opacity: getComputedStyle(part).opacity }, { opacity: 0 }], { duration: ms, easing: "ease-out", fill: "forwards" });
/** Cópia do texto da página, que ela mesma está para desmontar. */
function keepText(w: World) {
  const text = page?.querySelector<HTMLElement>(".en-tela"); if (!text) return null;
  const copy = text.cloneNode(true) as HTMLElement; copy.inert = true;
  copy.style.opacity = getComputedStyle(text).opacity; copy.querySelectorAll("dialog").forEach(e => e.remove());
  for (const side of ["--st", "--sb", "--sl", "--sr"]) w.texts.style.setProperty(side, text.parentElement!.style.getPropertyValue(side));
  w.texts.classList.toggle("dia", page!.classList.contains("dia")); w.texts.replaceChildren(copy); return copy;
}
/**
 * O perfil escolhido abre em um gesto só, sempre no mesmo sentido (para baixo no Administrador, para cima no Motorista; de lado com
 * a tela deitada): a linha de luz leva o outro mundo embora e o escolhido, vivo, toma a tela; com ele inteiro, uma segunda linha de
 * luz passa atrás da primeira e descobre a página, nítida, empurrando a estrela para fora.
 *
 * Uma coisa por vez para a placa de vídeo: a página é montada durante o primeiro movimento, mas só é pintada no fim dele, atrás da
 * cena parada; o segundo começa com ela já pintada.
 * Devolve quando o movimento já está com a placa de vídeo: a montagem da página não o segura. `false`: já há um perfil abrindo.
 */
export async function openEntrySide(side: EntrySide): Promise<boolean> {
  const w = world; if (opening) return false;
  if (!w || !page || w.state !== "aberta" || calm() || document.hidden) return true;
  const copy = keepText(w), mine = opening = { side, began: performance.now(), view, moves: [] as Animation[], timer: 0 };
  copy?.querySelectorAll(`.en-cb,.en-ro2,.en-zn:not(.en-${side === "admin" ? "admin" : "motorista"})`).forEach(part => fade(part, 170));
  w.root.classList.add("saindo"); HTML.dataset.nvuSaida = "oculta";
  view = { ...view, screen: "abrindo", chosen: side }; turns = 1; place(w, OPEN);
  // A página não abriu (acesso recusado): a escolha volta ao lugar.
  mine.timer = window.setTimeout(() => { if (opening === mine && page) undo(w); }, 4000);
  await nextFrame(50); await nextFrame(50);
  return true;
}
/** Volta tudo como estava antes da escolha. */
function undo(w: World) {
  const mine = opening; if (!mine) return;
  opening = null; window.clearTimeout(mine.timer); mine.moves.forEach(m => m.cancel());
  w.root.classList.remove("saindo", "revelando", "cortada", "so-admin", "so-driver"); run(w); w.cut.removeAttribute("style"); w.cutIn.removeAttribute("style"); w.texts.replaceChildren(); delete HTML.dataset.nvuSaida;
  if (page) { view = mine.view; place(w, CAMERA); }
}
/** A borda que vai descobrir a página: a cena inteira passa a caber numa peça girada, que começa maior que a tela. */
const cutAxis = (side: EntrySide, end: boolean) => { const v = frame.format === "v", size = v ? frame.h : frame.w, slant = (v ? frame.w * .08 : frame.h * .1) + 30; return (side === "admin") === end ? size + slant : -slant; };
function readyCut(w: World, side: EntrySide) {
  const { half, deep } = spread(), up = side === "driver", at = cutAxis(side, false);
  Object.assign(w.cut.style, { left: `${-half}px`, top: up ? `${-deep}px` : "0", width: `${half * 2}px`, height: `${deep}px`, transformOrigin: `${half}px ${up ? deep : 0}px`, transform: along(at) });
  Object.assign(w.cutIn.style, { left: `${half}px`, top: up ? `${deep}px` : "0", transform: undone(at) });
  Object.assign(w.edge.style, { left: `${-half}px`, width: `${half * 2}px`, transformOrigin: `${half}px 0`, transform: `${along(at)} scaleY(${up ? -1 : 1})` });
  w.root.classList.add("cortada");
}
/** Espera a página estar pintada, com as fotos à vista e sem a tela de carregamento. */
async function pagePainted(until: number) {
  while (performance.now() < until && document.querySelector("[data-nvu-route-loading]")) await nextFrame();
  await nextFrame(); await nextFrame();
  // complete também é verdadeiro antes da decodificação. Espere as fotos
  // visíveis uma vez, sem forçar layout a cada quadro nem esperar a rede indefinidamente.
  const visible = [...document.querySelectorAll<HTMLImageElement>("#root img")].filter(image => {
    if (!image.src || !image.decode) return false;
    const b = image.getBoundingClientRect();
    return b.width > 0 && b.height > 0 && b.bottom > 0 && b.top < innerHeight && b.right > 0 && b.left < innerWidth;
  });
  if (visible.length) await Promise.race([
    Promise.allSettled(visible.map(i => i.decode())),
    wait(Math.max(0, Math.min(400, until - performance.now()))),
  ]);
  await nextFrame();
}
async function reveal(w: World) {
  const mine = opening!; window.clearTimeout(mine.timer);
  // O escolhido termina de tomar a tela; daí o que ele tapou sai da conta e a página é pintada atrás dele.
  // A primeira montagem pode ocupar a linha principal antes mesmo do início
  // da transição CSS. Use o relógio da divisória, não o instante do toque.
  const slide = w.side.getAnimations().find(a => a instanceof CSSTransition && a.transitionProperty === "transform");
  if (slide) await slide.finished.catch(() => {});
  else {
    const early = mine.began + OPEN[0] - performance.now();
    if (early > 0) await wait(early);
  }
  if (opening !== mine) return;
  w.root.classList.add(`so-${mine.side}`);
  const android = isAndroid();
  // No WebView, conserve o último quadro sem disputar a GPU com a primeira pintura do painel.
  if (android && !loan) w.tell({ to: "anda", on: false, sea: false, star: false });
  else run(w, mine.side);
  // Uma camada totalmente opaca pode dispensar a rasterização do painel
  // oculto. Prepare-o atrás da cena antes de iniciar a composição final.
  if (android) w.root.classList.add("revelando");
  HTML.dataset.nvuSaida = "";
  await pagePainted(mine.began + 3000); if (opening !== mine) return;
  if (android) {
    // O painel já está atrás da cena. A foto continua no sentido da
    // escolha e a ampliação cobre as bordas. Não desloque a dock nem o cabeçalho.
    const axis = frame.format === "v" ? "Y" : "X", shift = mine.side === "driver" ? -3 : 3;
    const timing = { duration: 480, easing: "cubic-bezier(.32,0,.22,1)", fill: "both" } as const;
    const exit = w.root.animate([
      { opacity: .996, transform: "none" },
      { opacity: 0, transform: `translate${axis}(${shift}%) scale(1.065)` },
    ], timing);
    mine.moves.push(exit);
    const panel = document.getElementById("root");
    if (panel) mine.moves.push(panel.animate([{ opacity: .82 }, { opacity: 1 }], timing));
    // Um temporizador podia vencer antes de o compositor exibir a animação.
    await Promise.allSettled(mine.moves.map(move => move.finished));
    if (opening === mine) { sleep(w); delete HTML.dataset.nvuAcesso; undo(w); }
    return;
  }
  readyCut(w, mine.side); await nextFrame(50); await nextFrame(50); if (opening !== mine) return;
  const from = cutAxis(mine.side, false), to = cutAxis(mine.side, true), up = mine.side === "driver", v = frame.format === "v", timing = { duration: SWEEP[0], easing: SWEEP[1], fill: "forwards" } as const, push = (to - from) * .07;
  const go = (part: HTMLElement, a: string, b: string) => mine.moves.push(part.animate([{ transform: a }, { transform: b }], timing));
  go(w.cut, along(from), along(to)); go(w.cutIn, undone(from), undone(to));
  const flip = ` scaleY(${up ? -1 : 1})`; go(w.edge, along(from) + flip, along(to) + flip);
  go(w.scene, "none", v ? `translateY(${push}px)` : `translateX(${push}px)`);
  run(w, mine.side, false);
  // A estrela é alcançada pela luz e sai com ela.
  const reach = pose.star.r * 2.2, [x, y] = v ? [pose.star.x - frame.w * .06, up ? -reach : frame.h + reach] : [up ? -reach : frame.w + reach, pose.star.y + frame.h * .06];
  w.root.style.setProperty("--ts", `${SWEEP[0]}ms`); w.root.style.setProperty("--es", SWEEP[1]); sendStar(w, x, y); w.halo.style.opacity = "0";
  if (!up) delete HTML.dataset.nvuAcesso; // no Administrador o alto da página é descoberto primeiro
  await Promise.allSettled(mine.moves.map(move => move.finished));
  if (opening !== mine) return;
  sleep(w); delete HTML.dataset.nvuAcesso; undo(w); w.root.style.removeProperty("--ts"); w.root.style.removeProperty("--es");
}

/* ---------- a foto do motorista ---------- */
/** O veículo da pessoa; `null`: não há foto, fica a Serra do Mar. Só acende com a imagem inteira. */
export async function entryVehicle(photo: EntryPhoto | null) {
  const w = world; if (!w) return;
  const key = photo?.key || "serra";
  if (key === w.wanted) return;
  w.wanted = key; if (w.lit) { w.lit = false; place(w, NOTICE); }
  if (w.vehicle !== key) {
    let next: EntryPhoto = photo || { key: "serra", src: stillOf("h"), center: [.5, .6] };
    const load = async () => { const i = new Image(); i.src = next.src; await i.decode(); return i; };
    const [image] = await Promise.all([load().catch(() => { next = { key, src: stillOf("h"), center: [.5, .6] }; return load().catch(() => null); }), w.vehicle ? wait(240) : null]);
    if (w.wanted !== key || !image) return;
    w.truck.src = next.src; await w.truck.decode().catch(() => {});
    if (w.wanted !== key) return;
    w.vehicle = key; w.aspect = image.naturalWidth / image.naturalHeight; w.center = next.center;
    const wide = Math.min(image.naturalWidth, 1700) / density(); Object.assign(w.photo.style, { width: `${wide}px`, height: `${wide / w.aspect}px` });
    // A foto nova já nasce no lugar dela, apagada, e então acende.
    w.photo.classList.add("salto"); place(w, NOTICE); void w.photo.offsetWidth; w.photo.classList.remove("salto");
  }
  w.lit = true; place(w, NOTICE); check(w);
}

/* ---------- as páginas ---------- */
/** O toque já leva a câmera para a outra tela; a página vem em seguida. Devolve quando o movimento está com a placa de vídeo. */
export async function leadEntry(next: EntryView) {
  const w = world; if (!w || !page || opening || w.state !== "aberta" || calm() || document.hidden) return;
  page.classList.add("indo"); turns = 1; view = next; place(w, CAMERA); await nextFrame(50); await nextFrame(50);
}
/** Uma página da entrada foi montada: o ambiente já está atrás dela e vai para o lugar que ela pede. */
export function enterWorld(host: HTMLElement, at: EntryFrame, first: EntryView, settled: boolean) {
  loan?.end(); const mine = ++visit, w = world ||= build(), resting = w.state === "dorme" || w.state === "fechada" && !w.still.getAttribute("src");
  if (opening) { page = null; undo(w); }
  page = host; w.settled = settled; HTML.dataset.nvuEntrada = "";
  const turned = resting || at.format !== frame.format || at.w !== frame.w || at.h !== frame.h, moved = first.screen !== view.screen; frame = at; view = first;
  if (resting) { w.back = w.state === "dorme" && w.pictures && !w.root.classList.contains("parada"); close(w, 900); }
  if (turned) measure(w);
  if (moved && !resting) turns = 1;
  place(w, turned ? null : moved ? CAMERA : NOTICE); if (!w.back) arm(w); check(w);
  const here = () => visit === mine && world === w, mark = () => { HTML.dataset.nvuAcesso = roadOf(frame); }; mark();
  return {
    show(next: EntryView) { if (!here() || opening) return; const moved = next.screen !== view.screen; if (moved) turns = 1; view = next; place(w, moved ? CAMERA : NOTICE); check(w); },
    settle(ready: boolean) { if (here()) { w.settled = ready; check(w); } },
    resize(next: EntryFrame) { if (!here()) return; frame = next; measure(w); place(w, null); arm(w); mark(); },
    /** Dedo na paisagem: a estrela vai até ele. */
    touch(point: [number, number] | null) { if (!here() || w.state !== "aberta" || opening) return; const [x, y] = point || [pose.star.x, pose.star.y]; w.root.style.setProperty("--ts", point ? "240ms" : "620ms"); sendStar(w, x, y); window.setTimeout(() => { if (!point) w.root.style.removeProperty("--ts"); }, 640); },
    spin() { if (here()) { turns = 1; aimStar(w); } },
    leave() {
      if (!here()) return;
      const copy = opening ? null : keepText(w); page = null; delete HTML.dataset.nvuEntrada;
      if (opening) { void reveal(w); return; }
      if (copy) fade(copy, 220).finished.then(() => copy.remove(), () => {});
      // A próxima página da entrada é montada neste mesmo instante; se não for ela, o ambiente sai junto.
      queueMicrotask(() => { if (page || visit !== mine) return; delete HTML.dataset.nvuAcesso; if (w.state === "fechada") void skipEntry(); else sleep(w); });
    },
  };
}
export type EntryWorld = ReturnType<typeof enterWorld>;

/* ---------- a mesma paisagem atrás do NVU Intelligence ---------- */
type Loan = { host: HTMLElement; scene: LiveScene; on: boolean; hear: (live: boolean) => void; end: () => void };
let loan: Loan | null = null;
/** O ambiente da entrada existe e está fora da tela: só a linha separada, pronta para desenhar. */
const asleep = () => { if (world) return world; const w = world = build(); w.state = "dorme"; w.root.hidden = true; return w; };
function lend(w: World) {
  if (!loan || w.state !== "dorme") return; // a entrada ainda está saindo da tela: começa quando ela dormir
  if (w.sea.parentElement !== loan.host) loan.host.append(w.sea);
  if (w.live === "parada") return loan.hear(false);
  w.live = "preparando"; supply(w, loan.scene.road).catch(() => again(w)); w.tell({ to: "arma", scene: loan.scene });
}
/** Antes do primeiro toque: programas da placa, modelos e imagens da hora já ficam no aparelho. */
export const warmSea = (road: Road) => supply(asleep(), road).catch(() => {});
/**
 * A Serra do Mar viva emprestada a outra página, com o mesmo canvas e a mesma linha separada: só existe uma. Ela entra em `host` por cima
 * da imagem parada da mesma hora e avisa (`hear`) quando está à vista ou quando não vai estar. Entrar de novo no Acesso a toma de volta.
 */
export function borrowSea(host: HTMLElement, hear: (live: boolean) => void) {
  loan?.end();
  const mine: Loan = { host, scene: { road: "v", hour: 0, size: [1, 1], plate: [1, 1], r: 1, side: 8, k: 1, land: [0, 0, 1, 1] }, on: true, hear, end() {
    if (loan !== mine) return; loan = null; const w = world!; hear(false);
    w.dim.before(w.sea); if (w.state !== "dorme") return;
    if (w.live === "viva") w.live = "preparando"; w.tell({ to: "dorme" });
  } }; loan = mine;
  const ours = () => loan === mine && world;
  let key = "";
  return {
    /** Tamanho da paisagem na página, em pontos da tela, e quantos pontos da placa ela pode gastar. */
    fit(road: Road, wide: number, tall: number, points: number, every: number) {
      const w = loan === mine ? asleep() : null, extra = EXTRA_SKY[road], sharp = Math.min(window.devicePixelRatio || 1, Math.sqrt(points / (wide * tall)), PLATE[road].w / wide), size: [number, number] = [Math.round(wide * sharp), Math.round(tall * sharp)];
      if (!w || key === [road, ...size].join()) return;
      key = [road, ...size].join(); mine.scene = { ...mine.scene, road, hour: clockHour(), size, plate: [wide, tall / (1 + extra)], behind: every }; hear(false); lend(w);
    },
    look(see: number[]) { const w = ours(); if (w) w.tell({ to: "olha", see }); },
    /** Clarão da estrela: lugar na paisagem, alcance e força. */
    star(light: number[], amber: number) { const w = ours(); if (w) w.tell({ to: "estrela", rings: 0, open: 0, turn: 0, light, amber }); },
    run(on: boolean) { if (mine.on !== on) { mine.on = on; const w = ours(); if (w) run(w); } },
    giveBack: mine.end,
  };
}
export type BorrowedSea = ReturnType<typeof borrowSea>;
