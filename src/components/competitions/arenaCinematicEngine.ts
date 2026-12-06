/**
 * Motor das cenas da Arena: duas camadas de imagem sobrepostas e um ciclo de EXATAMENTE 5 s por cena.
 *
 *   0,0–0,5 s  a cena entra (já revelada por baixo da anterior, em escala 1.0)
 *   0,5–4,0 s  aproximação contínua até ~1.075 (com aceleração e desaceleração suaves)
 *   4,0–5,0 s  a cena sai em fade-out enquanto a próxima entra por baixo (crossfade real: nunca há tela preta)
 *   5,0 s      a próxima cena assume o destaque e o ciclo recomeça
 *
 * Desempenho (causas corrigidas na 1.0.646):
 *  - SÓ `transform` e `opacity` são animados. Animar `transform-origin` (versões anteriores) tirava a animação do compositor e a
 *    fazia depender da thread principal: qualquer trabalho do app (listas, React) travava a aproximação. Os movimentos de
 *    deslocamento e subida agora são `translate3d` proporcional à escala, então a foto nunca mostra a borda.
 *  - A próxima foto recebe o endereço NA CAMADA ESCONDIDA aos 1 s e é decodificada (`img.decode()`) antes de entrar. Antes, o
 *    endereço era trocado na hora da entrada (4 s): a decodificação de 1600 px acontecia no meio do crossfade (piscada/atraso).
 * Só a PRÓXIMA imagem é preparada. Tudo para em segundo plano ou fora da tela, e é liberado ao sair da página.
 */
import type { CinematicMotion, CinematicScene } from "./arenaCinematicCatalog";

export const CINEMATIC_TIMING = { period: 5000, holdEnd: 500, zoomEnd: 4000, exitStart: 4000, enter: 500, preloadAt: 1000, firstFade: 600, maxWaitNext: 4000 } as const;
export const CINEMATIC_SCALE = { start: 1, end: 1.075, exitEnd: 1.082 } as const;

type Layer = HTMLImageElement;
type Options = {
  root: HTMLElement; layers: [Layer, Layer]; scenes: readonly CinematicScene[]; reducedMotion: boolean; now?: () => number;
  /** a cena `index` começa a aparecer (primeira entrada ou início do crossfade): quem usa o motor troca junto o que escreve sobre a foto */
  onShow?: (index: number) => void;
};
type Pending = { at: number; run: () => void; id: number };

const clamp = (n: number) => Math.max(0, Math.min(100, n));
const parseFocus = (focus: string): [number, number] => { const [x, y] = focus.split(/\s+/).map(v => parseFloat(v)); return [Number.isFinite(x) ? x : 50, Number.isFinite(y) ? y : 50]; };
const pct = (x: number, y: number) => `${clamp(x)}% ${clamp(y)}%`;

/**
 * Plano do movimento: a origem (FIXA, nunca animada) e quanto a foto se desloca por unidade de aproximação.
 * Com a origem no centro, um deslocamento de até 0,5 × (escala − 1) nunca expõe a borda; usamos 0,4 para ter folga.
 */
export function motionPlan(motion: CinematicMotion, focus: string): { origin: string; shift: [number, number] } {
  const [x, y] = parseFocus(focus);
  switch (motion) {
    case "left": return { origin: pct(x - 16, y), shift: [0, 0] };
    case "right": return { origin: pct(x + 16, y), shift: [0, 0] };
    case "pan": return { origin: "50% 50%", shift: [x <= 50 ? 0.4 : -0.4, 0] };   // desliza na direção do assunto
    case "rise": return { origin: "50% 50%", shift: [0, 0.4] };                     // leve subida da câmera (a foto desce um pouco)
    default: return { origin: pct(x, y), shift: [0, 0] };
  }
}
/** `transform` de uma escala no plano: translate3d proporcional à aproximação + scale (camada no compositor). */
export function motionTransform(plan: { shift: [number, number] }, scale: number): string {
  const tx = plan.shift[0] * (scale - 1) * 100, ty = plan.shift[1] * (scale - 1) * 100;
  return `translate3d(${tx.toFixed(3)}%, ${ty.toFixed(3)}%, 0) scale(${scale})`;
}

export function createCinematicEngine({ root, layers, scenes, reducedMotion, now = () => performance.now(), onShow }: Options) {
  const failed = new Set<number>();
  let current = -1, top = 0, sceneStart = 0, pausedAt = 0, paused = false, destroyed = false, waiting = false, seq = 0;
  let pending: Pending[] = [], timers = new Map<number, number>(), anims: Animation[] = [];
  /** Cena já carregada e decodificada em cada camada (índice da cena ou -1). */
  const ready: [number, number] = [-1, -1];
  const canAnimate = typeof Element !== "undefined" && typeof (Element.prototype as { animate?: unknown }).animate === "function";

  const wide = () => root.clientWidth / Math.max(1, root.clientHeight) > 1.15;
  const focusOf = (scene: CinematicScene) => (wide() && scene.focusWide) || scene.focus;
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

  /** Endereço, enquadramento e origem na camada (escondida ou não), em escala 1.0. */
  const place = (layer: Layer, index: number) => {
    const scene = scenes[index], plan = motionPlan(scene.motion, focusOf(scene));
    layer.dataset.scene = scene.id;
    if (layer.getAttribute("src") !== scene.src) layer.src = scene.src;
    layer.style.objectPosition = focusOf(scene);
    layer.style.transformOrigin = plan.origin;
    layer.style.transform = motionTransform(plan, CINEMATIC_SCALE.start);
  };
  /** Prepara a cena NA camada indicada: carrega e decodifica antes de ela aparecer. Resolve true quando pode ser mostrada sem piscar. */
  const prepare = (slot: 0 | 1, index: number): Promise<boolean> => {
    if (ready[slot] === index) return Promise.resolve(true);
    const layer = layers[slot];
    place(layer, index);
    const job = (async () => {
      try {
        if (typeof layer.decode === "function") await layer.decode();
        else if (!layer.complete) await new Promise<void>((resolve, reject) => { layer.onload = () => resolve(); layer.onerror = () => reject(new Error("load")); });
        if (!layer.naturalWidth) throw new Error("empty");
        if (layer.dataset.scene !== scenes[index].id) return false; // a camada foi reaproveitada no meio do caminho
        ready[slot] = index; return true;
      } catch { if (layer.dataset.scene === scenes[index].id) { failed.add(index); ready[slot] = -1; } return false; }
    })();
    return job;
  };
  const setRoles = () => { layers[top].style.zIndex = "2"; layers[1 - top].style.zIndex = "1"; };

  /** Linha do tempo da cena que está em destaque (camada de cima). */
  const runScene = (index: number, fadeIn: boolean) => {
    const layer = layers[top], scene = scenes[index], plan = motionPlan(scene.motion, focusOf(scene));
    current = index; sceneStart = now(); waiting = false;
    root.dataset.scene = scene.id; root.dataset.sceneIndex = String(index);
    setRoles();
    if (reducedMotion || !canAnimate) { layer.style.opacity = "1"; layer.style.transform = "none"; return; }
    if (fadeIn) track(layer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: CINEMATIC_TIMING.firstFade, easing: "ease-out", fill: "forwards" }));
    else layer.style.opacity = "1";
    const { holdEnd, zoomEnd, period } = CINEMATIC_TIMING;
    track(layer.animate([
      { transform: motionTransform(plan, CINEMATIC_SCALE.start), offset: 0 },
      { transform: motionTransform(plan, CINEMATIC_SCALE.start), offset: holdEnd / period, easing: "cubic-bezier(.45,.05,.4,1)" },
      { transform: motionTransform(plan, CINEMATIC_SCALE.end), offset: zoomEnd / period, easing: "linear" },
      { transform: motionTransform(plan, CINEMATIC_SCALE.exitEnd), offset: 1 },
    ], { duration: period, fill: "forwards" }));
    const next = nextIndex(index);
    if (next < 0 || next === index) return; // uma cena só: fica parada nela, sem trocas
    // 1 s: a próxima já vai para a camada escondida e é decodificada (3 s de folga antes de entrar)
    schedule(CINEMATIC_TIMING.preloadAt, () => { void prepare((1 - top) as 0 | 1, next); });
    schedule(CINEMATIC_TIMING.exitStart, () => beginExit(next));
  };

  /** 4,0 s: a próxima (já decodificada) entra POR BAIXO em 0,5 s e a atual sai em 1 s. Se ainda não está pronta, a atual espera. */
  const beginExit = (next: number) => {
    const slot = (1 - top) as 0 | 1;
    if (ready[slot] !== next) {
      waiting = true;
      const started = now();
      void prepare(slot, next).then(ok => {
        if (destroyed || !waiting) return;
        if (ok && now() - started < CINEMATIC_TIMING.maxWaitNext) { sceneStart = now() - CINEMATIC_TIMING.exitStart; beginExit(next); return; }
        waiting = false;
        const other = nextIndex(current);
        if (other >= 0 && other !== current) { sceneStart = now() - CINEMATIC_TIMING.preloadAt; void prepare(slot, other); schedule(CINEMATIC_TIMING.exitStart, () => beginExit(other)); }
      });
      return;
    }
    const outgoing = layers[top], incoming = layers[slot];
    onShow?.(next);
    track(incoming.animate([{ opacity: 0 }, { opacity: 1 }], { duration: CINEMATIC_TIMING.enter, easing: "cubic-bezier(.33,0,.2,1)", fill: "forwards" }));
    track(outgoing.animate([{ opacity: 1 }, { opacity: 0 }], { duration: CINEMATIC_TIMING.period - CINEMATIC_TIMING.exitStart, easing: "cubic-bezier(.45,0,.55,1)", fill: "forwards" }));
    schedule(CINEMATIC_TIMING.period, () => {
      // 5,0 s: troca de papéis com a camada antiga já invisível (sem salto): a próxima vira a de cima e começa sua linha do tempo.
      anims.forEach(a => { try { a.commitStyles?.(); } catch { /* elemento fora da árvore */ } a.cancel(); });
      anims = [];
      outgoing.style.opacity = "0";
      incoming.style.opacity = "1";
      ready[top] = -1; // a camada que saiu vai receber a próxima cena
      top = slot;
      runScene(next, false);
    });
  };

  const start = async () => {
    if (!scenes.length) { root.dataset.fallback = "1"; return; }
    for (let i = 0; i < scenes.length && !destroyed; i++) {
      if (!fits(i)) continue;
      layers[1 - top].style.opacity = "0";
      if (!(await prepare(top as 0 | 1, i)) || destroyed) continue;
      root.dataset.fallback = "0";
      onShow?.(i);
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
