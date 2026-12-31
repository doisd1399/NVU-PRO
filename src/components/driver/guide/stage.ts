import { isPagerActive } from "../../../lib/pagerState";
import { cacheDisplayImage, displayImageViewer } from "../../../services/displayImageStore";
import { autoBox, boxFrame, frameBox, minZoom, shownPart, zoomBox, holdBox, MAX_ZOOM, type Box } from "./framing";
import type { PhotoFrame } from "../../../lib/vehiclePhotoFrame";
import { createGuideScene, type GuidePhoto, type GuideScene } from "./scene";

/**
 * Luz-guia: movimento da estrela e do ambiente do Trabalho atual.
 *
 * A foto do veículo na tela inicial é sempre a imagem comum da página: a cena só acende a estrela por cima dela, então nada
 * na imagem muda depois que a página abre. A cena desenha a foto apenas nas telas em que a câmera se move (modo, explorar, partida).
 *
 * A página é HTML comum; a cena fica atrás e segue a posição real dos elementos marcados com `data-lg` (nome da operação,
 * barra de entregas, cartões do modo…). Nada aqui decide regra de negócio: só lê a tela e desenha.
 *
 * Custo: resolução limitada no celular e reduzida sozinha se os quadros atrasarem; 30 quadros por segundo quando nada
 * acontece; parada total durante o arraste entre páginas, com o app em segundo plano, com uma folha aberta ou fora da tela.
 */
export type GuideFormat = "v" | "h" | "d";
export type GuideScreen = "casa" | "modo" | "bolha" | "explorar" | "partida";
type Target = { x: number; y: number; r: number; abre: number; aneis: number; bolha: number; arco: number; alc: number; luz: number; glow: number; esp: number; carga: number; tor: number; gir: number; mola?: number; mr?: number; ma?: number; vel?: number; zoom?: number };
type Script = (target: Target, dt: number) => void;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (t: number) => t * t * (3 - 2 * t);
/** A partida inteira, em segundos: carga, abertura do cristal, anel e faróis até apagarem. */
const DEPARTURE = 2.7;
const calm = () => Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
const coarse = () => Boolean(window.matchMedia?.("(pointer: coarse)").matches);

/* Uma só cena por app: preparar os sombreadores custa caro, então ela sobrevive à troca de página e só é liberada depois de um
   tempo sem uso. O Painel do motorista já a deixa pronta com a foto da operação (`warmGuide`): a página abre com ela desenhada. */
type Shared = { canvas: HTMLCanvasElement; scene: Promise<GuideScene | null>; ready: GuideScene | null; photo: string; aspect: number; fast: boolean };
let shared: Shared | null = null;
let releaseTimer = 0, users = 0;
/** Proporção de cada foto já lida, como ela é: a foto comum e a da cena usam o mesmo enquadramento desde o primeiro quadro. */
const aspects = new Map<string, number>();
/** A moldura do desenho nunca fica estreita nem comprida demais; uma foto fora disso passa dela e é cortada, sem distorcer. */
export const cropAspect = (ratio: number) => clamp(ratio, 1.3, 2.4);
const rememberAspect = (url: string, aspect: number) => { aspects.delete(url); aspects.set(url, aspect); if (aspects.size > 24) aspects.delete(aspects.keys().next().value!); };
/** Espera a página ser pintada: a preparação da placa de vídeo nunca atrasa o primeiro quadro com a foto. */
const painted = () => new Promise<void>(done => { const timer = window.setTimeout(done, 160); requestAnimationFrame(() => requestAnimationFrame(() => { window.clearTimeout(timer); window.setTimeout(done, 0); })); });
function make(): Shared {
  const canvas = document.createElement("canvas");
  canvas.className = "lg-cena"; canvas.setAttribute("aria-hidden", "true");
  const mine: Shared = { canvas, scene: painted().then(() => createGuideScene(canvas)).catch(() => null), ready: null, photo: "", aspect: 2.124, fast: false };
  void mine.scene.then(scene => { mine.ready = scene; });
  canvas.addEventListener("webglcontextlost", () => { mine.ready = null; if (shared === mine) shared = null; });
  return mine;
}
function acquire() {
  window.clearTimeout(releaseTimer); users++;
  return shared ||= make();
}
/**
 * Empresta a cena para uma tela por cima da página (a Chegada). Se ninguém a está mostrando, é a mesma, já preparada; se está,
 * é outra. Enquanto emprestada, uma página que abra embaixo prepara a dela: as duas nunca disputam o mesmo desenho.
 */
export function borrowScene() {
  const idle = shared && !shared.canvas.parentElement ? shared : null;
  if (idle) { shared = null; window.clearTimeout(releaseTimer); }
  const mine = idle || make();
  return { holder: mine, giveBack() {
    mine.canvas.remove();
    if (mine.ready && !shared) { shared = mine; if (!users) { users = 1; release(); } } else void mine.scene.then(scene => scene?.destroy());
  } };
}
function release() {
  users = Math.max(0, users - 1);
  window.clearTimeout(releaseTimer);
  if (users) return;
  releaseTimer = window.setTimeout(() => { const old = shared; shared = null; void old?.scene.then(scene => scene?.destroy()); }, 90_000);
}
/** Abre a foto em segundo plano e guarda a proporção dela: a página já nasce com a foto no lugar certo. */
export function knowPhoto(source: string) {
  if (!source || aspects.has(source)) return;
  void cacheDisplayImage(displayImageViewer(), source).catch(() => "").then(cached => {
    const image = new Image(); image.decoding = "async"; image.src = cached || source;
    return image.decode().then(() => { if (!aspects.has(source)) rememberAspect(source, image.naturalWidth / image.naturalHeight); });
  }).catch(() => { /* sem leitura: a página mede quando a imagem abrir */ });
}
/** Prepara a cena e a foto antes de a página abrir. Devolve a função que solta a reserva. */
export function warmGuide(url: string) {
  const holder = acquire();
  let mine = true;
  void holder.scene.then(async scene => {
    if (!scene || !url || holder.photo === url) return;
    const ready = await preparePhoto(url).catch(() => null);
    // Uma página aberta nesse meio-tempo já escolheu a própria foto.
    if (!mine || !ready || holder.ready !== scene || holder.canvas.parentElement) return;
    if (!await scene.photo(ready.image)) return;
    holder.photo = url; holder.aspect = ready.aspect; holder.fast = scene.warm();
  });
  return () => { if (mine) { mine = false; release(); } };
}

type Prepared = { image: GuidePhoto; aspect: number };
/** Tamanho da foto para a cena, sempre inteira: o que aparece é escolhido na hora de desenhar. A mesma conta roda na linha separada e, sem ela, aqui. */
const fitPhoto = (width: number, height: number, limit: number) => {
  const scale = Math.min(1, limit / Math.max(width, height));
  return { aspect: width / height, w: Math.max(2, Math.round(width * scale)), h: Math.max(2, Math.round(height * scale)) };
};
/* Abrir e reduzir uma foto grande leva tempo: acontece fora da linha que desenha a tela e responde ao toque. */
const WORKER = `const fit=__FIT__;onmessage=async e=>{const{id,blob,url,limit}=e.data;try{
let b=blob;if(!b){const n=url.indexOf(","),raw=atob(url.slice(n+1)),a=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)a[i]=raw.charCodeAt(i);b=new Blob([a],{type:url.slice(5,url.indexOf(";"))});}
const full=await createImageBitmap(b),c=fit(full.width,full.height,limit);
const image=await createImageBitmap(full,{resizeWidth:c.w,resizeHeight:c.h,resizeQuality:"high",premultiplyAlpha:"none"});full.close();
postMessage({id,image,aspect:c.aspect},[image]);}catch{postMessage({id});}}`;
let reader: Worker | null | undefined, readId = 0;
const reads = new Map<number, (ready: Prepared | null) => void>();
async function readAside(url: string, limit: number): Promise<Prepared | null> {
  const blob = /^blob:/.test(url) ? await fetch(url).then(answer => answer.blob()).catch(() => undefined) : undefined;
  if (!blob && !/^data:image\/[\w.+-]+;base64,/.test(url)) return null;
  if (reader === undefined) {
    try {
      const address = URL.createObjectURL(new Blob([WORKER.replace("__FIT__", fitPhoto.toString())], { type: "text/javascript" }));
      reader = new Worker(address);
      reader.onmessage = ({ data }) => { reads.get(data.id)?.(data.image ? { image: data.image, aspect: data.aspect } : null); reads.delete(data.id); };
      reader.onerror = () => { reader = null; reads.forEach(done => done(null)); reads.clear(); };
    } catch { reader = null; }
  }
  if (!reader) return null;
  return new Promise(done => {
    const id = ++readId, timer = window.setTimeout(() => { reads.delete(id); done(null); }, 4000);
    reads.set(id, ready => { window.clearTimeout(timer); done(ready); });
    reader!.postMessage({ id, blob, url: blob ? "" : url, limit });
  });
}
export async function preparePhoto(source: string): Promise<Prepared> {
  // Os mesmos bytes guardados que o resto do app usa; sem cópia local, tenta a foto direto.
  const url = await cacheDisplayImage(displayImageViewer(), source).catch(() => "") || source, limit = coarse() ? 2048 : 2560;
  const aside = await readAside(url, limit);
  if (aside) { rememberAspect(source, aside.aspect); return aside; }
  const image = new Image();
  if (/^https?:/i.test(url)) image.crossOrigin = "anonymous";
  image.decoding = "async"; image.src = url;
  await image.decode();
  const c = fitPhoto(image.naturalWidth, image.naturalHeight, limit), canvas = document.createElement("canvas");
  rememberAspect(source, c.aspect);
  canvas.width = c.w; canvas.height = c.h;
  canvas.getContext("2d")!.drawImage(image, 0, 0, c.w, c.h);
  return { image: canvas, aspect: c.aspect };
}

/** Veículo sem foto: um céu neutro no lugar dela. */
export function emptySky() {
  const empty = document.createElement("canvas"); empty.width = 64; empty.height = 30;
  const c = empty.getContext("2d")!, sky = c.createLinearGradient(0, 0, 0, 30);
  sky.addColorStop(0, "#8fa3a9"); sky.addColorStop(.6, "#cfd8d9"); sky.addColorStop(.74, "#b6c0c1"); sky.addColorStop(1, "#9aa5a7");
  c.fillStyle = sky; c.fillRect(0, 0, 64, 30);
  return empty;
}

export type GuideState = { format: GuideFormat; screen: GuideScreen; day: boolean; total: number; done: number; busy: boolean; paused: boolean };
export type GuideStage = ReturnType<typeof createGuideStage>;
export type GuideEdit = ReturnType<GuideStage["edit"]>;

export function createGuideStage(root: HTMLElement, inner: HTMLElement, initial: GuideState, firstPhoto = "", firstFrame: PhotoFrame | null = null) {
  let S: GuideState = { ...initial };
  let W = 1, H = 1, Z = 1, K = 1;
  let alive = true, scene: GuideScene | null = null, hasPhoto = false, live = false;
  let frame = 0, last = 0, tick = 0, beat = .016, resize = false, T = 0, jump = true, dirty = true, need = 3, acted = 0;
  let focus = "", demo = 0, patrol = 0, nextPatrol = 3.5, script: Script | null = null, departed: (() => void) | null = null;
  const holder = acquire();
  let aspect = aspects.get(firstPhoto) || 0;
  const R: Record<string, Box | null> = {};
  let via: Box[] = [], photo: Box = [0, 0, 1, 1], view: Box = [0, 0, 1, 1], frameView: Box = [0, 0, 1, 1], explorePhoto: Box = [0, 0, 1, 1], win: Box = [0, 0, 1, 1], clear = [-2, -1, 1, 1], text = 1, headerH = 44, titleKey = "";
  const E = { x: -60, y: 200, r: 20, vx: 0, vy: 0, yaw: 0, pit: 0, rol: 0, abre: 0, tor: 0, al: 1, aneis: 0, bolha: 0, arco: 0, luz: 1, alc: 120, glow: 1, carga: 0, gir: 0 };
  const G = { foco: 0, exp: 0, lente: 0, dia: [+S.day, +S.day], wipe: [0, 0, 0], wt: 1, onda: [0, 0, 0, 0], ov: 900, farol: [0, 0], espelho: 0, vel: .55, veu: 0, foto: null as number[] | null, faixa: [0, 1], pl: new Float32Array(20), plA: new Float32Array(15), ho: [0, 0, 0, 0, 0], tp: 0 };
  /* Enquadramento: o salvo (`framed`) ou, enquanto a pessoa ajusta, o que está na tela agora (`editing`). */
  let placed: Box = [0, 0, 1, 1], framed = firstFrame, editing: { aspect: number; frame: PhotoFrame | null; moved: () => void } | null = null;
  const aim = { x: .5, y: .4, on: false };
  const trail = Array.from({ length: 14 }, () => [0, 0, 0]);
  const glow = { x: 0, y: 0 };
  const find = (name: string) => inner.querySelector<HTMLElement>(`[data-lg="${name}"]`);

  /* ---------- medidas ---------- */
  function layout() {
    const w = root.clientWidth, h = root.clientHeight;
    if (!w || !h) return;
    const f = S.format;
    Z = f === "v" ? (w > 560 ? Math.min(w / 460, h / 900) : Math.min(1, w / 340, h / 730))
      : f === "h" ? Math.min(w / 915, h / 412)
      : clamp(Math.min(w / 1600, h / 900), .8, 1.4);
    W = w / Z; H = h / Z;
    const origin = root.getBoundingClientRect(), rect = (q: string) => { const e = document.querySelector<HTMLElement>(q), b = e?.getBoundingClientRect(); return b && b.width ? b : null; };
    const header = rect(".nvu-workspace-shell .nvu-native-header"), dock = rect(".nvu-workspace-dock-region .nvu-driver-dock"), back = root.closest(".nvu-work-guide")?.querySelector(".nvu-current-back")?.getBoundingClientRect();
    headerH = (header ? header.bottom - Math.min(0, header.top) : 44) / Z;
    const top = f === "v" && back?.height ? (back.bottom - origin.top) / Z : headerH;
    const bottom = f === "v" && dock ? (origin.top + h - dock.top) / Z : 0;
    const left = f !== "v" && dock ? (dock.right - origin.left) / Z : 0;
    const right = f === "h" ? parseFloat(getComputedStyle(root).getPropertyValue("--lg-right")) / Z || 0 : 0;
    inner.style.cssText = `width:${W}px;height:${H}px;transform:scale(${Z});--pt:${Math.max(top, headerH)}px;--pb:${Math.max(0, bottom)}px;--pl:${left}px;--pr:${right}px`;
    resolution();
    dirty = true; jump = true;
  }
  /* No celular a cena só mostra a foto nítida em Explorar. Nas outras telas ela desenha a estrela, os vidros e um fundo desfocado
     ou em movimento: menos pontos, a mesma imagem e quadros bem mais leves. */
  function resolution() {
    resize = false;
    const dpr = Math.min(window.devicePixelRatio || 1, 3) * Z;
    // No PRO o fundo está desfocado. Reserve o detalhe máximo para a foto em Explorar.
    const pixels = !coarse() ? 3.8e6 : S.screen === "explorar" ? 2.3e6 : showing() ? 1.05e6 : 1.5e6;
    K = Math.min(dpr, Math.sqrt(pixels / (W * H))) * rate().quality;
    if (scene) scene.size(Math.round(W * K), Math.round(H * K));
  }
  function box(e: Element | null): Box | null {
    if (!e) return null;
    const a = inner.getBoundingClientRect(), b = e.getBoundingClientRect(), z = a.width / W || 1;
    return b.width ? [(b.left - a.left) / z, (b.top - a.top) / z, b.width / z, b.height / z] : null;
  }
  /** O nome da operação ocupa a largura disponível sem quebrar nem vazar. */
  function fitTitle() {
    const title = find("title");
    if (!title) return;
    const room = title.parentElement!.clientWidth, key = `${title.textContent}|${room}|${S.format}`;
    if (key === titleKey || !room) return;
    titleKey = key;
    title.style.fontSize = "";
    title.classList.remove("is-2l");
    const natural = title.scrollWidth, size = parseFloat(getComputedStyle(title).fontSize), ratio = room / natural;
    // Nome comprido: diminui até a metade; além disso quebra em duas linhas, para o final (o número) não sumir.
    if (ratio >= 1) return;
    if (ratio < .5) title.classList.add("is-2l");
    title.style.fontSize = `${Math.floor(size * (ratio < .5 ? Math.min(.56, ratio * 1.7) : ratio))}px`;
  }
  function measure() {
    dirty = false;
    fitTitle();
    for (const name of ["p0", "p1", "p2", "p3", "p4", "title", "op", "pg", "rod", "vao"]) R[name] = box(find(name));
    const bar = Array.from(inner.querySelectorAll('[data-lg="via"] i'), box).filter(Boolean) as Box[];
    if (bar.length) via = bar;
    const v = S.format === "v", asp = editing?.aspect || aspect || holder.aspect, mold = cropAspect(asp);
    win = [0, 0, 1, 1];
    if (S.format === "h" && R.p0 && R.rod) {
      const b = R.p0;
      win = [b[0], b[1], b[2] * .605, R.rod[1] - b[1]];
      const fh = Math.max(win[3], win[2] / mold) * 1.02, fw = fh * mold;
      frameView = win; view = [win[0] + (win[2] - fw) * .5, win[1] + (win[3] - fh) * .5, fw, fh];
      clear = [-2, -1, H * 1.02, 50];
    } else if (v) {
      const end = Math.max(210, (R.op ? R.op[1] : H * .44) + 16), top = headerH + 12, fh = end - top, fw = Math.max(Math.min(fh * mold, W * 2.1), W);
      frameView = [0, top, W, fh]; view = [W / 2 - fw * .485, end - fw / mold, fw, fw / mold]; clear = [-2, -1, end + 150, -Math.max(150, headerH + 95)];
    } else {
      const fw = W * .84, fh = fw / mold, base = (R.pg ? R.pg[1] : H * .7) + 78;
      frameView = view = [W - fw * .92, base - fh, fw, fh]; clear = [W * .25, W * .46, base + 200, 150];
    }
    const frame = editing ? editing.frame : framed;
    if (frame) { photo = frameBox(frameView, asp, frame, v); view = shownPart(frameView, photo); } else photo = autoBox(view, asp);
    text = (v ? R.op?.[1] : S.format === "h" ? H * 2 : (R.pg?.[1] ?? H * .6) + 6) ?? H * .5;
    const eh = v ? H * .56 : Math.max(H, W / asp) * 1.10, ew = Math.max(eh * asp, W * 1.06);
    explorePhoto = [0, v ? H * .17 : (H - ew / asp) / 2, ew, ew / asp];
    need = Math.max(need, 2);
    place();
  }
  /** Altura das faixas em que o alto e o pé da foto se dissolvem no ambiente. */
  const melt = () => S.format === "d" ? [96, 84] : [92, 70];
  /** A foto da página no mesmo lugar e recorte da foto da cena: ao sair da tela inicial, a câmera parte exatamente dela. */
  function place() {
    const host = root.style, h = S.format === "h", px = (v: number) => `${(v * Z).toFixed(1)}px`;
    if (editing?.aspect || aspect) root.dataset.foto = ""; else delete root.dataset.foto;
    view.forEach((v, n) => host.setProperty(["--fx", "--fy", "--fw", "--fh"][n], px(v)));
    // A foto inteira atrás da parte que aparece, e o quanto dela fica escondido em cima e embaixo.
    [photo[0] - view[0], photo[1] - view[1], photo[2], photo[3], view[1] - photo[1], photo[1] + photo[3] - view[1] - view[3]].forEach((v, n) => host.setProperty(["--ix", "--iy", "--iw", "--ih", "--ia", "--ib"][n], px(v)));
    // O arraste em andamento foi incorporado às medidas.
    if (editing) root.querySelectorAll<HTMLElement>(".lg-jan > img").forEach(image => { image.style.transform = ""; });
    placed = photo; editing?.moved();
    const edge = win[0] + win[2] - view[0];
    // Janela do Painel, com o canto do vidro, nas medidas da própria foto.
    const [jx, jy, jr, jb] = [win[0] - view[0], win[1] - view[1], win[0] + win[2] - view[0], win[1] + win[3] - view[1]];
    host.setProperty("--corte", h ? `polygon(${px(jx + 20)} ${px(jy)}, ${px(jr)} ${px(jy)}, ${px(jr)} ${px(jb)}, ${px(jx)} ${px(jb)}, ${px(jx)} ${px(jy + 20)})` : "none");
    melt().forEach((v, n) => host.setProperty(["--dsa", "--dsp"][n], px(v)));
    host.setProperty("--ti", px(Math.max(0, view[1] - 45)));
    host.setProperty("--topo", px(Math.abs(clear[3]) * 1.75));
    host.setProperty("--tl", px(text));
    // Painel deitado: o vidro que segura a foto e os dados.
    if (h && R.p0) R.p0.forEach((v, n) => host.setProperty(["--gx", "--gy", "--gw", "--gh"][n], px(v)));
    // A estrela em imagem fica no fim da barra, onde a da cena vai aparecer.
    if (!live && S.screen === "casa" && via.length) { const a = target(); host.setProperty("--ex", px(a.x)); host.setProperty("--ey", px(a.y)); host.setProperty("--er", px(a.r * 2.9)); root.dataset.estrela = ""; }
    host.setProperty("--lz", String(Z)); host.setProperty("--ca", px(clear[0])); host.setProperty("--cb", px(clear[1]));
    host.setProperty("--fa", px(h ? edge - win[2] * .2 : Math.max(0, clear[0] - view[0]))); host.setProperty("--fb", px(h ? edge : clear[1] - view[0]));
  }

  /* ---------- onde a estrela quer estar ---------- */
  function target(): Target {
    const u = S.format === "d" ? 1.45 : S.format === "h" ? .82 : 1;
    const a: Target = { x: 0, y: 0, r: 20 * u, abre: 0, aneis: 0, bolha: 0, arco: 0, alc: 150 * u, luz: 1.05, glow: 1, esp: 0, carga: 0, tor: 0, gir: 0 };
    const last = via.length - 1, at = Math.min(Math.floor(S.total ? S.done / S.total * via.length + .001 : 0), last), tip: Box = via[at] || [W * .8, H * .6, 40, 10];
    a.x = S.done >= S.total && via.length ? tip[0] + tip[2] - 6 : tip[0] + 1; a.y = tip[1] + tip[3] / 2;
    if (S.screen === "casa") {
      a.glow = .72;
      if (S.busy) { a.gir = 7; a.carga = .8; a.luz = 1.5; }
      if (patrol > 0) { const F = view, k = Math.sin(patrol * Math.PI), m = Math.min(1, k * 1.7); a.x = lerp(a.x, F[0] + F[2] * lerp(.24, .66, .5 - .5 * Math.cos(patrol * Math.PI * 2)), m); a.y = lerp(a.y, F[1] + F[3] * .34, m); a.alc *= 1 + k * .9; a.luz = 1.05 + k * .75; }
    } else if (S.screen === "modo" && R.p1) {
      const b = R.p1, v = S.format === "v";
      a.r = v ? Math.min(b[2] * .25, b[3] * .185) : b[3] * .285; a.x = b[0] + b[2] * (v ? .5 : .745); a.y = b[1] + b[3] * (v ? .295 : .37);
      a.mola = 8; a.mr = 8; a.abre = .05; a.aneis = 1; a.alc = a.r * 3.1; a.luz = 1.35; a.esp = 1;
      if (focus === "1") { a.abre = .16; a.luz = 1.7; a.r *= 1.05; a.vel = 1.5; }
      if (focus === "2" && R.p2) { const c = R.p2; a.x = lerp(a.x, c[0] + c[2] / 2, .10); a.y = lerp(a.y, c[1] + c[3] / 2, .05); a.alc *= 1.35; }
      if (S.busy) { a.gir = 9; a.carga = 1; a.luz = 1.8; a.vel = 2.4; }
    } else if (S.screen === "bolha" && R.vao) {
      const b = R.vao, m = focus || (demo % 9 < 4.5 ? "3" : "4"), L = Math.min(b[2], b[3]);
      G.ho[3] = lerp(G.ho[3], +(m === "3"), .1); G.ho[4] = lerp(G.ho[4], +(m === "4"), .1);
      a.r = clamp(L * .24, 22, 74 * u); a.bolha = 1; a.y = b[1] + b[3] * .5; a.luz = 1.5; a.alc = a.r * 3.4;
      if (m === "3") { a.x = b[0] + b[2] * .5; a.arco = focus ? 1 : clamp(1 - (demo % 9) / 4.5); }
      else { a.x = b[0] + b[2] - a.r * 1.7; a.r *= .8; a.y = b[1] + b[3] * (.5 + .22 * Math.sin(demo * .9)); }
      if (S.busy) { a.x = b[0] + b[2] * .5; a.gir = 7; a.carga = .9; a.arco = demo % 1.6 / 1.6; }
    } else if (S.screen === "explorar") {
      a.x = aim.x * W; a.y = aim.y * H; a.r = 25 * u; a.alc = S.format === "v" ? 150 : S.format === "h" ? 130 : 270; a.luz = 2.6;
    }
    return a;
  }

  /* ---------- um passo do tempo ---------- */
  function step(dt: number, t: number) {
    if (dirty) measure();
    T = t;
    const quiet = calm(), still = quiet || jump;
    if (S.screen === "bolha") demo += dt; else demo = 0;
    if (S.screen === "casa" && !script && !quiet && !S.busy) { if (patrol > 0) { patrol += dt / 6.5; if (patrol >= 1) { patrol = 0; nextPatrol = 11; } } else if ((nextPatrol -= dt) < 0) patrol = .001; } else patrol = 0;
    const a = target();
    script?.(a, dt);
    /* mola com deriva lateral: chega em curva, nunca sobe e desce parada no lugar */
    const w = a.mola || (S.screen === "explorar" ? 15 : 5.2), ax = (a.x - E.x) * w * w - E.vx * w * 1.72, ay = (a.y - E.y) * w * w - E.vy * w * 1.72;
    if (still) { E.x = a.x; E.y = a.y; E.vx = E.vy = 0; }
    else { E.vx += ax * dt; E.vy += (ay - E.vx * .55 * Math.min(1, Math.abs(a.x - E.x) / 160)) * dt; E.x += E.vx * dt; E.y += E.vy * dt; }
    const q = (k: "r" | "abre" | "aneis" | "bolha" | "arco" | "alc" | "luz" | "glow" | "carga" | "tor", v: number, s: number) => { E[k] = still ? v : lerp(E[k], v, 1 - Math.exp(-dt * s)); };
    q("r", a.r, a.mr || 5); q("abre", a.abre, a.ma || 7); q("aneis", a.aneis, 4); q("bolha", a.bolha, 5); q("arco", a.arco, 6); q("alc", a.alc, 4); q("luz", a.luz, 5); q("glow", a.glow, 5); q("carga", a.carga, 6); q("tor", a.tor, 7);
    if (!quiet) E.gir += a.gir * dt;
    if (!a.gir) E.gir = lerp(E.gir, Math.round(E.gir / (Math.PI / 2)) * Math.PI / 2, 1 - Math.exp(-dt * 5));
    const mx = aim.on ? (aim.x * W - E.x) / 420 : 0, my = aim.on ? (aim.y * H - E.y) / 420 : 0;
    E.yaw = quiet ? .38 : lerp(E.yaw, .50 * Math.sin(t * .75) + clamp(mx, -.45, .45) + clamp(E.vx / 1500, -.7, .7), 1 - Math.exp(-dt * 6));
    E.pit = quiet ? .12 : lerp(E.pit, .13 * Math.sin(t * .53 + 1) + clamp(my, -.35, .35), 1 - Math.exp(-dt * 6));
    E.rol = E.gir + clamp(E.vx / 2600, -.35, .35);
    /* ambiente */
    const g = (k: "foco" | "exp" | "lente" | "espelho" | "vel", v: number, s: number) => { G[k] = still ? v : lerp(G[k], v, 1 - Math.exp(-dt * s)); };
    const panel = S.format === "h";
    g("foco", S.screen === "modo" ? 1 : S.screen === "bolha" ? .30 : 0, 4.5); g("exp", S.screen === "explorar" || S.screen === "partida" ? 1 : 0, 4);
    g("lente", panel && S.screen === "casa" ? 1 : 0, 5); g("espelho", a.esp, 6); g("vel", a.vel || .55, 3);
    let F: number[] = photo;
    if (S.screen === "explorar") { const e = explorePhoto, m = smooth(clamp((E.x / W - .06) / .88)); F = [-(e[2] - W) * m, e[1] - (S.format === "v" ? 0 : (E.y / H - .5) * Math.max(0, e[3] - H) * .9), e[2], e[3]]; }
    else if (S.screen === "modo") F = [F[0] - F[2] * .04, F[1] - F[3] * .04, F[2] * 1.08, F[3] * 1.08];
    else if (S.screen === "bolha" && S.format !== "v") F = [F[0] - W * .28, F[1], F[2], F[3]];
    else if (S.screen === "partida") { const e = explorePhoto, m = S.format === "v" ? .42 : .5, z = 1 + (a.zoom || 0) * .10; F = [-(e[2] * z - W) * m, e[1] - e[3] * (z - 1) * .5, e[2] * z, e[3] * z]; }
    G.foto = !G.foto || still ? [...F] : G.foto.map((v, n) => lerp(v, F[n], 1 - Math.exp(-dt * (S.screen === "explorar" && G.exp > .95 ? 9 : 4.2)))).map((v, n) => Math.abs(v - F[n]) < .2 ? F[n] : v); // parou: a cena volta a ler a foto pronta
    const inteira = panel || S.screen === "explorar" || S.screen === "partida", faixa = inteira ? [0, 1] : [(view[1] - photo[1]) / photo[3], (view[1] + view[3] - photo[1]) / photo[3]];
    G.faixa = still ? faixa : G.faixa.map((v, n) => { const next = lerp(v, faixa[n], 1 - Math.exp(-dt * 4.2)); return Math.abs(next - faixa[n]) < .0004 ? faixa[n] : next; });
    const on = [panel && S.screen === "casa", S.screen === "modo", S.screen === "modo", S.screen === "bolha", S.screen === "bolha"];
    for (let n = 0; n < 5; n++) {
      const b = R["p" + n], shown = +(on[n] && Boolean(b));
      if (b) G.pl.set(b, n * 4);
      G.plA[n * 3] = still ? shown : lerp(G.plA[n * 3], shown, 1 - Math.exp(-dt * (shown ? 5 : 9)));
      if (n < 3) G.ho[n] = lerp(G.ho[n], +(focus === String(n)), .14);
      G.plA[n * 3 + 1] = G.ho[n];
    }
    G.plA[5] = G.plA[3];
    if (G.dia[0] !== G.dia[1]) { G.wt += dt / 1.1; G.wipe[2] = smooth(clamp(G.wt)) * (Math.hypot(W, H) + 200); if (G.wt >= 1 || still) G.dia[0] = G.dia[1]; }
    if (G.onda[3] > .001) { G.onda[2] += dt * G.ov; G.onda[3] *= Math.exp(-dt * 1.7); } else G.onda[3] = 0;
    /* a foto da página ou a cena inteira: fora da tela inicial a cena assume logo no começo do movimento; na volta, só depois que a câmera parou no lugar da foto */
    const trocando = G.dia[0] !== G.dia[1], parada = S.screen === "casa" && !trocando && (still || G.exp < .02 && G.foco < .02 && G.foto.every((v, n) => Math.abs(v - photo[n]) < 1) && G.faixa.every((v, n) => Math.abs(v - faixa[n]) < .003));
    G.veu = clamp(still ? +!parada : G.veu + dt * (parada ? -1 / .3 : 1 / .12));
    /* rastro */
    G.tp += dt;
    if (still) trail.forEach(p => { p[0] = E.x; p[1] = E.y; p[2] = 0; });
    else if (G.tp > .028) { G.tp = 0; const p = trail.pop()!; p[0] = E.x; p[1] = E.y; p[2] = clamp((Math.hypot(E.vx, E.vy) - 60) / 420) * .8; trail.unshift(p); }
    else { trail[0][0] = E.x; trail[0][1] = E.y; }
    jump = false;
    /* a luz passa pelo nome da operação */
    if (R.title && S.screen === "casa" && Math.hypot(E.x - glow.x, E.y - glow.y) > 2.5) {
      glow.x = E.x; glow.y = E.y;
      const near = Math.hypot(clamp(E.x, R.title[0], R.title[0] + R.title[2]) - E.x, clamp(E.y, R.title[1], R.title[1] + R.title[3]) - E.y) < 230;
      const title = near || titleLit ? find("title") : null; titleLit = near;
      title?.style.setProperty("--sx", `${(E.x - R.title[0]).toFixed(0)}px`); title?.style.setProperty("--sy", `${(E.y - R.title[1]).toFixed(0)}px`);
    }
  }
  let titleLit = false;
  function draw() {
    if (!scene || !hasPhoto) return;
    const inside = 1 - G.lente, [above, below] = melt().map(v => v * inside / (G.foto![3] * (G.faixa[1] - G.faixa[0])));
    scene.draw({
      w: W, h: H, k: holder.canvas.width / W, t: T % 900, foto: G.foto!, borda: [above, below], faixa: G.faixa, corre: S.screen === "partida", dia: G.dia, wipe: G.wipe,
      clear: [clear[0], clear[1], clear[2], clear[3] * (1 + Math.min(G.foco * 3.2, 1) * (S.format !== "v" || S.day ? .35 : .75))], foco: G.foco,
      win, winF: [win[2] * .20, .5], txt: text, lente: G.lente, pl: G.pl, plA: G.plA, e: E, onda: G.onda, farol: G.farol, vel: G.vel, exp: G.exp, tr: trail.flat(), espelho: G.espelho, veu: G.veu,
    });
    if (!live) { live = true; root.dataset.live = ""; }
  }
  function loop(ms: number) {
    if (!alive) return;
    frame = requestAnimationFrame(loop);
    const raw = (ms - last) / 1000; last = ms;
    // Enquanto só existe a foto comum, ela também acompanha a página (tela girada, aviso que entrou, letras que chegaram).
    if (!live && dirty && !document.hidden) measure();
    // A partida é curta e ninguém toca em nada nela: segue sem folga.
    if (!scene || !hasPhoto || document.hidden || S.paused && need <= 0 || isPagerActive()) return;
    if (calm()) { if (need <= 0 && !dirty) return; }
    // Só a animação contínua cede: tela, tema, medidas ou dados novos são desenhados na hora, e a foto da página acompanha.
    if (scene.behind() && S.screen !== "partida" && need <= 0 && !dirty) { waited += raw; return; }
    tick++;
    // Tela de 120 Hz ou mais: 60 quadros certos em vez de um ritmo que o aparelho não sustenta.
    beat = beat * .9 + Math.min(raw, .05) * .1;
    if (beat < .0095 && coarse() && tick % 2) { carry += raw; return; }
    const light = rate().light;
    const idle = coarse() || light, busyNow = script || !light && showing() || S.busy || patrol > 0 || ms - acted < 1500 || S.screen === "explorar" || S.screen === "partida";
    if (idle && !busyNow && need <= 0 && raw < .022 * 1.2 && tick % 2) { carry += raw; return; }
    need--;
    if (resize) resolution();
    step(Math.min(raw + carry + waited, .05), ms / 1000); carry = 0; draw();
    pace(raw + waited); waited = 0;
  }
  /** Telas em que a estrela é o assunto: ela nunca cai para 30 quadros enquanto houver resolução para ceder. */
  const showing = () => S.screen === "modo" || S.screen === "bolha" || S.screen === "partida";
  type Rate = { quality: number; mean: number; frames: number; before: number; settled: boolean; light: boolean };
  const newRate = (): Rate => ({ quality: 1, mean: .016, frames: 0, before: 0, settled: false, light: false });
  const rates = { page: newRate(), show: newRate() };
  function rate() { return showing() ? rates.show : rates.page; }
  /**
   * Quadros atrasados. Na página, primeiro a cena passa a 30 por segundo, sem perder nitidez; só se ainda atrasar a resolução desce
   * um degrau, no máximo até 80% no celular e 90% no computador. No Modo PRO é o contrário: o movimento fica inteiro e quem cede,
   * logo, é a resolução (até 60%). Nos dois casos ela volta ao total quando descer não ajudou (o limite era da tela ou de outro programa).
   */
  function pace(raw: number) {
    const r = rate(), show = r === rates.show, weight = show ? .1 : .05;
    if (raw >= .3 || r.settled) return;
    r.mean += (raw - r.mean) * weight;
    if (++r.frames < (show ? 24 : 60)) return;
    if (r.before) { r.frames = 0; if (r.mean > r.before * .88) { r.quality = 1; r.settled = true; resize = true; } r.before = 0; return; }
    if (r.mean < (show ? .021 : .024)) return;
    r.frames = 0;
    if (!show && !r.light) { r.light = true; return; }
    const floor = show ? .6 : coarse() ? .8 : .9;
    if (r.quality <= floor + .001) { r.settled = true; r.light = true; return; }
    r.before = r.mean; r.quality = Math.max(floor, r.quality - (show ? .2 : .1)); resize = true;
  }
  let carry = 0, waited = 0;

  /* ---------- toque e mouse ---------- */
  const wake = () => { acted = performance.now(); };
  const point = (e: PointerEvent) => { const r = root.getBoundingClientRect(); aim.x = clamp((e.clientX - r.left) / r.width); aim.y = clamp((e.clientY - r.top) / r.height - (e.pointerType === "touch" && S.screen === "explorar" ? .07 : 0)); aim.on = true; };
  const hot = (e: Event) => (e.target as Element | null)?.closest?.<HTMLElement>("[data-h]")?.dataset.h || "";
  const onMove = (e: PointerEvent) => { point(e); wake(); if (S.screen === "explorar") root.dataset.moved = ""; if (e.pointerType === "mouse") focus = hot(e); };
  const onDown = (e: PointerEvent) => { point(e); wake(); const h = hot(e); if (h) focus = h; };
  const onUp = (e: PointerEvent) => { if (e.pointerType !== "mouse") { aim.on = false; focus = ""; } };
  const onLeave = () => { aim.on = false; focus = ""; };
  const onFocus = (e: FocusEvent) => { wake(); const h = hot(e); if (h && (e.target as Element).matches(":focus-visible")) focus = h; };
  const onKey = (e: KeyboardEvent) => {
    if (S.screen !== "explorar") return;
    const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key];
    if (d) { aim.x = clamp(aim.x + d[0] * .05, .03, .97); aim.y = clamp(aim.y + d[1] * .05, .06, .94); e.preventDefault(); }
  };
  root.addEventListener("pointermove", onMove, { passive: true }); root.addEventListener("pointerdown", onDown, { passive: true });
  root.addEventListener("pointerup", onUp, { passive: true }); root.addEventListener("pointercancel", onUp, { passive: true });
  const onScroll = () => { dirty = true; };
  root.addEventListener("scroll", onScroll, { capture: true, passive: true });
  root.addEventListener("pointerleave", onLeave); root.addEventListener("focusin", onFocus); window.addEventListener("keydown", onKey);

  const redraw = () => { if (scene && hasPhoto) { step(0, T); draw(); } };
  const relayout = () => { layout(); if (!live) measure(); redraw(); };
  const observer = new ResizeObserver(relayout);
  observer.observe(root);
  // Um aviso que entra ou um texto que cresce empurra os cartões sem mudar o tamanho da página: as molduras desenhadas vão junto.
  const moved = new MutationObserver(() => { dirty = true; need = Math.max(need, 3); });
  moved.observe(root, { childList: true, subtree: true, characterData: true });
  // Letra que chega depois, número que cresce: a altura dos blocos muda sem mexer no conteúdo, e a foto e a barra seguem juntas.
  const grown = new ResizeObserver(() => { dirty = true; need = Math.max(need, 2); });
  for (const name of ["title", "op", "pg", "rod"]) { const block = find(name); if (block) grown.observe(block); }
  const lettered = () => { titleKey = ""; dirty = true; need = Math.max(need, 2); };
  document.fonts?.addEventListener?.("loadingdone", lettered);
  void document.fonts?.ready.then(lettered);
  inner.before(holder.canvas);
  // `jump` continua valendo até o primeiro desenho: a estrela já nasce no lugar dela, sem chegar depois da página.
  layout();
  holder.canvas.addEventListener("webglcontextlost", lost);
  function lost() { live = false; scene = null; delete root.dataset.live; root.dataset.flat = ""; dirty = true; }
  let wanted: string | null = null, celebrate = false;
  if (holder.ready && holder.fast && firstPhoto && holder.photo === firstPhoto) {
    // Cena e foto já prontas: o primeiro quadro da página é o da cena. Em placa de vídeo lenta a foto comum aparece antes, no mesmo lugar.
    scene = holder.ready; wanted = firstPhoto; aspect = holder.aspect; hasPhoto = true;
    resolution(); root.dataset.instant = ""; step(0, performance.now() / 1000); draw();
  } else measure();
  if (!scene) void (holder.ready ? painted() : Promise.resolve()).then(() => holder.scene).then(ready => {
    if (!alive) return;
    if (!ready) { root.dataset.flat = ""; return; }
    scene = ready; resolution();
    if (wanted !== null) void setPhoto(wanted);
  });
  frame = requestAnimationFrame(loop);

  /** Outro veículo: nada da foto anterior continua na tela. */
  function clearPhoto() { hasPhoto = false; live = false; wanted = null; aspect = 0; delete root.dataset.live; delete root.dataset.flat; delete root.dataset.instant; delete root.dataset.foto; }
  async function setPhoto(url: string) {
    wanted = url;
    const known = aspects.get(url);
    if (known && known !== aspect) { aspect = known; dirty = true; if (!live) measure(); }
    if (!scene) return;
    if (holder.photo === url && url) { scene.keep(); aspect = holder.aspect; hasPhoto = true; if (!live) jump = true; dirty = true; need = 3; return; }
    if (!url) {
      if (!await scene.photo(emptySky())) return;
      holder.photo = ""; holder.aspect = 2.124;
      if (!alive || wanted !== url) return;
      aspect = 2.124; hasPhoto = true; dirty = true; need = 3;
      return;
    }
    try {
      const ready = await preparePhoto(url);
      if (!alive || wanted !== url || !scene) return;
      if (!await scene.photo(ready.image)) return;
      holder.photo = url; holder.aspect = ready.aspect;
      if (!alive || wanted !== url) return;
      aspect = ready.aspect;
      if (!live) jump = true;
      const change = live && celebrate; celebrate = false; hasPhoto = true; dirty = true; need = 3; delete root.dataset.flat;
      // Só a troca feita pela pessoa ganha a onda de luz; a miniatura que vira foto inteira troca sem efeito.
      if (change && !calm()) ripple(E.x, E.y, .6, 700);
    } catch {
      /* foto sem permissão de leitura ou quebrada: a tela mostra a versão em HTML, que usa a imagem comum */
      if (alive && wanted === url) { hasPhoto = false; live = false; delete root.dataset.live; root.dataset.flat = ""; dirty = true; measure(); }
    }
  }
  const ripple = (x: number, y: number, force = 1, speed = 900) => { G.onda = [x, y, 10, force]; G.ov = speed; };

  return {
    photo: (url: string, swapped = false) => { celebrate ||= swapped; void setPhoto(url); },
    clearPhoto,
    /** Proporção de uma foto que ainda vai entrar. */
    know: (url: string, ratio: number) => rememberAspect(url, ratio),
    /** Medidas da foto comum, assim que o navegador a abre. */
    shape(url: string, width: number, height: number) {
      if (!url || !width || !height) return;
      rememberAspect(url, width / height);
      if (!live) { aspect = aspects.get(url)!; dirty = true; measure(); }
    },
    /** Posição e zoom salvos para este formato; `null`: enquadramento automático. */
    frame(next: PhotoFrame | null) {
      if (next?.x === framed?.x && next?.y === framed?.y && next?.z === framed?.z) return;
      framed = next; dirty = true; need = Math.max(need, 3);
      if (!editing) { jump = true; measure(); redraw(); }
    },
    /**
     * A pessoa ajusta a foto. O que aparece é a própria imagem da página, no mesmo lugar em que ela vai ficar depois de aplicada.
     * `ratio`: largura/altura da foto; `start`: posição de onde o ajuste começa (`null`: a automática).
     */
    edit(ratio: number, start: PhotoFrame | null) {
      const loose = () => S.format === "v", middle = (): [number, number] => [frameView[0] + frameView[2] / 2, frameView[1] + frameView[3] / 2];
      const current = editing = { aspect: ratio, frame: start, moved: () => {} };
      let settle = 0;
      /* Durante o gesto só a imagem anda (a placa de vídeo faz isso sem redesenhar a página); quando ele para, as medidas são
         escritas de verdade e a imagem volta a ser desenhada nítida no tamanho certo. */
      const land = () => { window.clearTimeout(settle); settle = 0; place(); };
      const put = (next: Box) => {
        const before = view;
        current.frame = boxFrame(frameView, ratio, next); photo = next; view = shownPart(frameView, next);
        if (view.some((v, n) => Math.abs(v - before[n]) > .05)) land();
        else {
          const k = photo[2] / placed[2];
          root.querySelectorAll<HTMLElement>(".lg-jan > img").forEach(image => { image.style.transform = `translate3d(${(photo[0] - placed[0]) * Z}px, ${(photo[1] - placed[1]) * Z}px, 0) scale(${k})`; });
          current.moved();
          window.clearTimeout(settle); settle = window.setTimeout(land, 160);
        }

      };
      /** O enquadramento automático, agora como escolha da pessoa: cobre a área visível inteira. */
      const auto = () => {
        current.frame = null; measure();
        const low = Math.max(1, frameView[3] / photo[3], frameView[2] / photo[2]), [x, y, w, h] = photo;
        put(holdBox(frameView, [x - w * (low - 1) / 2, y - h * (low - 1) / 2, w * low, h * low])); land();
      };
      measure();
      if (!current.frame) auto();
      return {
        /** Arraste, em pontos da tela. */
        move: (dx: number, dy: number) => put(holdBox(frameView, [photo[0] + dx / Z, photo[1] + dy / Z, photo[2], photo[3]])),
        /** `x`, `y`: ponto da tela que fica parado; sem ele, o centro da área visível. */
        zoom(value: number, x?: number, y?: number) {
          const r = inner.getBoundingClientRect();
          put(zoomBox(frameView, ratio, photo, value, x === undefined || y === undefined ? middle() : [(x - r.left) / Z, (y - r.top) / Z], loose()));
        },
        auto,
        /** O que a tela de ajuste mostra: zoom e limites, a parte visível da foto (em frações dela) e a área livre de textos. */
        read() {
          const [l, t, r, b] = [Math.max(0, view[0]), Math.max(0, view[1]), Math.min(W, view[0] + view[2]), Math.min(H, view[1] + view[3])];
          const under = parseFloat(inner.style.getPropertyValue("--pt")) || 0, top = S.format === "h" ? t : Math.max(t, under + 6), end = S.format === "v" ? Math.min(b, (R.title?.[1] ?? b) - 8) : b;
          return {
            zoom: current.frame!.z, low: minZoom(frameView, ratio, loose()), high: MAX_ZOOM,
            seen: [(l - photo[0]) / photo[2], (t - photo[1]) / photo[3], (r - l) / photo[2], (b - t) / photo[3]] as Box, free: [l, top, r - l, Math.max(0, end - top)] as Box,
          };
        },
        /** Avisa quando o que aparece muda, inclusive ao girar ou redimensionar a tela. */
        watch(moved: () => void) { current.moved = moved; return () => { current.moved = () => {}; }; },
        value: (): PhotoFrame => ({ ...current.frame! }),
        end() { window.clearTimeout(settle); if (editing !== current) return; editing = null; jump = true; measure(); redraw(); },
      };
    },
    /** Chamado a cada desenho do React: a posição dos elementos pode ter mudado. */
    sync(next: GuideState) {
      const before = S; S = { ...next };
      dirty = true; need = Math.max(need, 3);
      if (before.format !== S.format) relayout();
      if (before.screen !== S.screen) { carry = waited = 0; resize = true; focus = ""; wake(); if (S.screen === "explorar") { delete root.dataset.moved; aim.x = .5; aim.y = S.format === "v" ? .42 : .45; } if (S.screen === "partida") depart(); else if (before.screen === "partida") { script = null; G.farol = [0, 0]; } }
      if (before.day !== S.day) { wake(); G.dia = calm() ? [+S.day, +S.day] : [+before.day, +S.day]; G.wipe = [E.x, E.y, 0]; G.wt = 0; }
    },
    /** A estrela percorre o trecho recém-entregue e ele acende quando ela chega ao fim. */
    deliver(done: () => void) {
      if (calm() || !live || S.paused || S.screen !== "casa" || document.hidden || script) { done(); return; }
      let c = 0, lit = false;
      const start = Math.min(Math.floor(S.done / Math.max(1, S.total) * via.length + .001), via.length - 1), u = S.format === "d" ? 1.4 : 1;
      script = (a, dt) => {
        c += dt;
        const x = via[Math.min(start, via.length - 1)];
        if (!x) { done(); script = null; return; }
        a.x = lerp(x[0], x[0] + x[2] - 4, smooth(clamp(c / 1.1))); a.y = x[1] + x[3] / 2; a.r = 26 * u; a.gir = c < 1.1 ? 8 : 0; a.carga = c < 1.1 ? c : 0; a.alc = 190 * u; a.luz = 1.6;
        if (c > 1.1 && !lit) { lit = true; done(); ripple(a.x, a.y, .8, 620 * u); }
        if (lit) { a.abre = .55 * Math.exp(-(c - 1.1) * 2.6); a.ma = 18; a.luz = 2.4; }
        if (c > 2.5) script = null;
      };
    },
    /** Avisa quando a partida termina. `false`: não há cena para fazê-la. */
    departure(done: () => void) { if (calm() || !live) return false; departed = done; return true; },
    busyWith: () => Boolean(script),
    pagerSafe: redraw,
    destroy() {
      alive = false; cancelAnimationFrame(frame); observer.disconnect(); moved.disconnect(); grown.disconnect(); document.fonts?.removeEventListener?.("loadingdone", lettered); root.removeEventListener("scroll", onScroll, { capture: true });
      root.removeEventListener("pointermove", onMove); root.removeEventListener("pointerdown", onDown); root.removeEventListener("pointerup", onUp); root.removeEventListener("pointercancel", onUp);
      root.removeEventListener("pointerleave", onLeave); root.removeEventListener("focusin", onFocus); window.removeEventListener("keydown", onKey);
      holder.canvas.removeEventListener("webglcontextlost", lost);
      if (holder.canvas.parentElement === root) holder.canvas.remove();
      for (const flag of ["live", "flat", "instant", "foto"]) delete root.dataset[flag];
      release();
    },
  };

  /** Partida do Modo PRO: o cristal carrega, abre em quatro lâminas e os faróis varrem a cena. */
  function depart() {
    if (calm() || !live) return;
    // Pelo relógio, não pela soma dos quadros: num aparelho lento a partida perde quadros, mas dura o mesmo tempo.
    let c = 0, burst = false, from = 0;
    const v = S.format === "v", u = S.format === "d" ? 1.7 : v ? 1.25 : 1;
    script = (a, dt) => {
      const now = performance.now(); from ||= now; c = (now - from) / 1000; a.x = W * .5; a.y = H * (v ? .40 : .44); a.r = 62 * u; a.alc = 260 * u; a.luz = 1.5; a.aneis = 1; a.zoom = clamp(c / 3.4);
      if (c < .8) { const q = clamp(c / .8); a.carga = q; a.gir = 3 + q * 13; a.r *= 1 - q * .22; a.luz = 1 + q * .7; }
      else {
        if (!burst) { burst = true; ripple(E.x, E.y, 1, 1250 * (S.format === "d" ? 1.5 : .8)); G.farol = [-120, 1]; }
        const q = clamp((c - .8) / 1.35);
        a.abre = .95 * Math.sin(Math.min(1, q * 1.5) * Math.PI * .5) * (1 - smooth(clamp((q - .55) / .45))); a.tor = q * Math.PI * 2; a.ma = 16; a.gir = 5 * (1 - q); a.r *= 1.12; a.luz = 1.9 - q * .7; a.alc = 300 * u; a.carga = 1 - q;
        G.farol[0] += dt * W * .85; G.farol[1] = 1 - clamp((c - 1.9) / .7);
      }
      if (c >= DEPARTURE && departed) { const done = departed; departed = null; done(); }
    };
  }
}
