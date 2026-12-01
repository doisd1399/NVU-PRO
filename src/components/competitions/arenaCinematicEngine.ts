/**
 * Motor das cenas da Arena: duas camadas de imagem sobrepostas e um ciclo de EXATAMENTE 5 s por cena.
 *
 *   0,0–0,5 s  a cena entra (já revelada por baixo da anterior, em escala 1.0)
 *   0,5–4,0 s  aproximação contínua até ~1.075 (com aceleração e desaceleração suaves)
 *   4,0–5,0 s  a cena sai em fade-out enquanto a próxima entra por baixo (crossfade real: nunca há tela preta)
 *   5,0 s      a próxima cena assume o destaque e o ciclo recomeça
 *
 * Só `transform`, `transform-origin` e `opacity` são animados (Web Animations API, sem bibliotecas). Só a PRÓXIMA imagem é
 * pré-carregada. Tudo para quando o app vai para segundo plano ou a área sai da tela, e é liberado ao sair da página.
 */
import type { CinematicMotion, CinematicScene } from "./arenaCinematicCatalog";

export const CINEMATIC_TIMING = { period: 5000, holdEnd: 500, zoomEnd: 4000, exitStart: 4000, enter: 500, preloadAt: 1000, firstFade: 600, maxWaitNext: 4000 } as const;
export const CINEMATIC_SCALE = { start: 1, end: 1.075, exitEnd: 1.082 } as const;

type Layer = HTMLImageElement;
type Options = { root: HTMLElement; layers: [Layer, Layer]; scenes: readonly CinematicScene[]; reducedMotion: boolean; now?: () => number };
type Pending = { at: number; run: () => void; id: number };

const clamp = (n: number) => Math.max(0, Math.min(100, n));
const parseFocus = (focus: string): [number, number] => { const [x, y] = focus.split(/\s+/).map(v => parseFloat(v)); return [Number.isFinite(x) ? x : 50, Number.isFinite(y) ? y : 50]; };
const pct = (x: number, y: number) => `${clamp(x)}% ${clamp(y)}%`;

/** Origem da câmera no começo e no fim da aproximação (a escala cresce a partir desse ponto). */
export function motionOrigins(motion: CinematicMotion, focus: string): [string, string] {
  const [x, y] = parseFocus(focus);
  switch (motion) {
    case "left": return [pct(x - 16, y), pct(x - 16, y)];
    case "right": return [pct(x + 16, y), pct(x + 16, y)];
    case "pan": return [pct(x - 22, y), pct(x + 22, y)];
    case "rise": return [pct(x, y + 18), pct(x, y - 12)];
    default: return [pct(x, y), pct(x, y)];
  }
}

/** Pré-carrega e decodifica uma imagem; resolve quando ela pode ser mostrada sem piscar. */
function preload(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => { (img.decode ? img.decode().catch(() => undefined) : Promise.resolve()).then(() => resolve()); };
    img.onerror = () => reject(new Error("image-load-failed"));
    img.src = src;
  });
}

export function createCinematicEngine({ root, layers, scenes, reducedMotion, now = () => performance.now() }: Options) {
  const failed = new Set<number>(), loaded = new Set<number>(), inflight = new Map<number, Promise<void>>();
  let current = -1, top = 0, sceneStart = 0, pausedAt = 0, paused = false, destroyed = false, waiting = false, seq = 0;
  let pending: Pending[] = [], timers = new Map<number, number>(), anims: Animation[] = [];
  const canAnimate = typeof Element !== "undefined" && typeof (Element.prototype as { animate?: unknown }).animate === "function";

  const wide = () => root.clientWidth / Math.max(1, root.clientHeight) > 1.15;
  const focusOf = (scene: CinematicScene) => (wide() && scene.focusWide) || scene.focus;
  const load = (index: number): Promise<void> => {
    if (loaded.has(index)) return Promise.resolve();
    const known = inflight.get(index);
    if (known) return known;
    const job = preload(scenes[index].src).then(() => { loaded.add(index); }, error => { failed.add(index); throw error; }).finally(() => inflight.delete(index));
    inflight.set(index, job);
    return job;
  };
  /** A cena serve para o formato atual da área (em pé no celular, larga no tablet/computador) e não falhou. */
  const fits = (index: number): boolean => { const formats = scenes[index].formats; return !failed.has(index) && (!formats || formats.includes(wide() ? "wide" : "tall")); };
  const nextIndex = (from: number): number => {
    for (let step = 1; step <= scenes.length; step++) { const i = (from + step) % scenes.length; if (fits(i)) return i; }
    return -1;
  };

  // ── agenda que respeita pausa: cada evento tem um horário dentro da cena ──
  const schedule = (at: number, run: () => void) => { const item = { at, run, id: ++seq }; pending.push(item); arm(item); };
  const arm = (item: Pending) => {
    if (paused || destroyed) return;
    const delay = Math.max(0, item.at - (now() - sceneStart));
    timers.set(item.id, window.setTimeout(() => { timers.delete(item.id); pending = pending.filter(p => p.id !== item.id); if (!destroyed) item.run(); }, delay));
  };
  const clearAgenda = () => { timers.forEach(t => window.clearTimeout(t)); timers.clear(); pending = []; };
  const track = (animation: Animation | null) => { if (!animation) return; anims.push(animation); animation.finished.then(() => { anims = anims.filter(a => a !== animation); }, () => undefined); if (paused) animation.pause(); };

  const place = (layer: Layer, index: number) => {
    const scene = scenes[index], [origin] = motionOrigins(scene.motion, focusOf(scene));
    layer.dataset.scene = scene.id;
    if (layer.getAttribute("src") !== scene.src) layer.src = scene.src;
    layer.style.objectPosition = focusOf(scene);
    layer.style.transformOrigin = origin;
    layer.style.transform = `scale(${CINEMATIC_SCALE.start})`;
  };
  const setRoles = () => { layers[top].style.zIndex = "2"; layers[1 - top].style.zIndex = "1"; };

  /** Linha do tempo da cena que está em destaque (camada de cima). */
  const runScene = (index: number, fadeIn: boolean) => {
    const layer = layers[top], scene = scenes[index], [from, to] = motionOrigins(scene.motion, focusOf(scene));
    current = index; sceneStart = now(); waiting = false;
    root.dataset.scene = scene.id; root.dataset.sceneIndex = String(index);
    setRoles();
    if (reducedMotion || !canAnimate) { layer.style.opacity = "1"; layer.style.transform = "none"; return; }
    if (fadeIn) track(layer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: CINEMATIC_TIMING.firstFade, easing: "ease-out", fill: "forwards" }));
    else layer.style.opacity = "1";
    const { holdEnd, zoomEnd, period } = CINEMATIC_TIMING;
    track(layer.animate([
      { transform: `scale(${CINEMATIC_SCALE.start})`, transformOrigin: from, offset: 0 },
      { transform: `scale(${CINEMATIC_SCALE.start})`, transformOrigin: from, offset: holdEnd / period, easing: "cubic-bezier(.45,.05,.4,1)" },
      { transform: `scale(${CINEMATIC_SCALE.end})`, transformOrigin: to, offset: zoomEnd / period, easing: "linear" },
      { transform: `scale(${CINEMATIC_SCALE.exitEnd})`, transformOrigin: to, offset: 1 },
    ], { duration: period, fill: "forwards" }));
    const next = nextIndex(index);
    if (next < 0 || next === index) return; // uma cena só: fica parada nela, sem trocas
    schedule(CINEMATIC_TIMING.preloadAt, () => { void load(next).catch(() => undefined); });
    schedule(CINEMATIC_TIMING.exitStart, () => beginExit(next));
  };

  /** 4,0 s: a próxima entra POR BAIXO (opaca em 0,5 s) e a atual sai em 1 s. Se a próxima ainda não carregou, a atual espera. */
  const beginExit = (next: number) => {
    if (!loaded.has(next)) {
      if (failed.has(next)) { const other = nextIndex(current); if (other >= 0 && other !== current) { void load(other).catch(() => undefined); schedule(CINEMATIC_TIMING.exitStart + 400, () => beginExit(other)); } return; }
      waiting = true;
      const started = now();
      void load(next).then(() => { if (!destroyed && waiting && now() - started < CINEMATIC_TIMING.maxWaitNext) { sceneStart = now() - CINEMATIC_TIMING.exitStart; beginExit(next); } }, () => { if (!destroyed && waiting) { waiting = false; const other = nextIndex(current); if (other >= 0 && other !== current) { sceneStart = now() - CINEMATIC_TIMING.exitStart + 400; schedule(CINEMATIC_TIMING.exitStart, () => beginExit(other)); } } });
      return;
    }
    const outgoing = layers[top], incoming = layers[1 - top];
    place(incoming, next);
    track(incoming.animate([{ opacity: 0 }, { opacity: 1 }], { duration: CINEMATIC_TIMING.enter, easing: "cubic-bezier(.33,0,.2,1)", fill: "forwards" }));
    track(outgoing.animate([{ opacity: 1 }, { opacity: 0 }], { duration: CINEMATIC_TIMING.period - CINEMATIC_TIMING.exitStart, easing: "cubic-bezier(.45,0,.55,1)", fill: "forwards" }));
    schedule(CINEMATIC_TIMING.period, () => {
      // 5,0 s: troca de papéis com a camada antiga já invisível (sem salto): a próxima vira a de cima e começa sua linha do tempo.
      anims.forEach(a => { try { a.commitStyles?.(); } catch { /* elemento fora da árvore */ } a.cancel(); });
      anims = [];
      outgoing.style.opacity = "0";
      incoming.style.opacity = "1";
      top = 1 - top;
      runScene(next, false);
    });
  };

  const start = async () => {
    if (!scenes.length) { root.dataset.fallback = "1"; return; }
    for (let i = 0; i < scenes.length && !destroyed; i++) {
      if (!fits(i)) continue;
      try { await load(i); } catch { continue; }
      if (destroyed) return;
      root.dataset.fallback = "0";
      place(layers[top], i);
      layers[1 - top].style.opacity = "0";
      runScene(i, true);
      root.dataset.ready = "1";
      return;
    }
    if (!destroyed) root.dataset.fallback = "1"; // nenhuma imagem pôde ser carregada: fica o fundo da Arena
  };

  const pause = () => {
    if (paused || destroyed) return;
    paused = true; pausedAt = now();
    timers.forEach(t => window.clearTimeout(t)); timers.clear();
    anims.forEach(a => a.pause());
    root.dataset.paused = "1";
  };
  const resume = () => {
    if (!paused || destroyed) return;
    paused = false; sceneStart += now() - pausedAt;
    anims.forEach(a => a.play());
    pending.forEach(arm);
    root.dataset.paused = "0";
  };
  const reframe = () => { // mudança de tamanho/orientação: reaplica o enquadramento certo (em pé x largo) sem reiniciar
    layers.forEach(layer => { const id = layer.dataset.scene, scene = scenes.find(s => s.id === id); if (scene) layer.style.objectPosition = focusOf(scene); });
  };
  const destroy = () => {
    destroyed = true; clearAgenda();
    anims.forEach(a => a.cancel()); anims = [];
  };

  void start();
  return { pause, resume, reframe, destroy, get current() { return current; }, get paused() { return paused; } };
}
