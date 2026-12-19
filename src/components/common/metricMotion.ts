/** Duração da contagem dos números e do preenchimento das barras.
 * 1.0.692: mais calma e com a mesma curva nos números e nas barras (era 1400 ms, curva cúbica).
 * 1.0.695: 1500 ms. No aparelho a de 2000 ms parecia arrastada (e chegava a 3,7 s com as pausas da primeira abertura). */
export const NVU_METRIC_MOTION_MS = 1500;
/** Curva suave de saída (seno): começa sem pressa e assenta devagar. Igual em JS e em CSS. */
export const NVU_METRIC_EASING_CSS = "cubic-bezier(0.61, 1, 0.88, 1)";
export const nvuMetricEase = (progress: number) => Math.sin((Math.min(1, Math.max(0, progress)) * Math.PI) / 2);

export const prefersReducedMotion = () =>
  typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

const BOOT_CLASS = "nvu-initial-boot-active";

/** Um único laço de quadros para todas as contagens e barras da tela (antes cada número tinha o próprio laço).
 * `step` recebe o tempo do quadro e devolve `false` quando terminou. */
const frameSteps = new Set<(time: number) => boolean>();
let sharedFrame = 0;
function runSharedFrame(time: number) {
  sharedFrame = 0;
  for (const step of [...frameSteps]) {
    let keep = false;
    try { keep = step(time); } catch { keep = false; }
    if (!keep) frameSteps.delete(step);
  }
  // Um passo novo registrado durante este quadro já pediu o próximo; não pedir dois.
  if (frameSteps.size && !sharedFrame) sharedFrame = requestAnimationFrame(runSharedFrame);
}
export function onSharedFrame(step: (time: number) => boolean): () => void {
  frameSteps.add(step);
  if (!sharedFrame && typeof requestAnimationFrame !== "undefined") sharedFrame = requestAnimationFrame(runSharedFrame);
  return () => {
    frameSteps.delete(step);
    if (!frameSteps.size && sharedFrame) { cancelAnimationFrame(sharedFrame); sharedFrame = 0; }
  };
}

/** A contagem anda no máximo este tanto por quadro. Um quadro atrasado vira um passo curto em vez de um salto do número.
 * 1.0.694 usava 34 ms, o que esticava a animação inteira a cada pausa; 1.0.695: 100 ms (passo pequeno, sem arrastar). */
export const NVU_METRIC_MAX_FRAME_STEP_MS = 100;
/** Um quadro mais demorado que isto conta como app ocupado. */
const SLOW_FRAME_MS = 50;
/** 1.0.695: só começa depois de o app ficar este tempo sem tarefa longa (≥ 50 ms) nem quadro lento, ou no máximo
 * QUIET_MAX_WAIT_MS depois de ficar à vista. Na primeira abertura as viagens chegam do servidor e a tela monta em
 * blocos de 100–700 ms; contar no meio disso deixava o número parando e voltando. */
const QUIET_MAIN_MS = 250;
const QUIET_FRAMES = 3;
const QUIET_MAX_WAIT_MS = 1800;

/** Fim da última tarefa longa da página (PerformanceObserver "longtask"; sem suporte fica só a medida dos quadros). */
let lastLongTaskEnd = Number.NEGATIVE_INFINITY;
let watchingLongTasks = false;
function watchLongTasks() {
  if (watchingLongTasks || typeof PerformanceObserver === "undefined") return;
  watchingLongTasks = true;
  try {
    if (!PerformanceObserver.supportedEntryTypes?.includes("longtask")) return;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) lastLongTaskEnd = Math.max(lastLongTaskEnd, entry.startTime + entry.duration);
    }).observe({ type: "longtask", buffered: true });
  } catch { /* navegador sem suporte: fica só a medida dos quadros */ }
}

/** Chama `start` uma vez, quando o elemento estiver de fato à vista: fora da abertura do app,
 * com a aba visível e dentro da tela, e com os quadros já estáveis. Até lá o número/barra fica parado no
 * início (nada corre escondido). Devolve a limpeza; cada visita à página chama de novo, então a animação
 * toca a cada visita. */
export function whenMotionVisible(node: Element, start: () => void): () => void {
  if (typeof document === "undefined") { start(); return () => undefined; }
  let inView = typeof IntersectionObserver === "undefined";
  let done = false;
  let cancelWait: (() => void) | null = null;
  const io = typeof IntersectionObserver === "undefined" ? null
    : new IntersectionObserver((entries) => { inView = entries.some(entry => entry.isIntersecting); check(); });
  const mo = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => check());
  const stop = () => { io?.disconnect(); mo?.disconnect(); document.removeEventListener("visibilitychange", check); };
  function check() {
    if (done || !inView || document.documentElement.classList.contains(BOOT_CLASS) || document.visibilityState === "hidden") return;
    done = true; stop();
    if (typeof requestAnimationFrame === "undefined") { start(); return; }
    watchLongTasks();
    let first: number | null = null;
    let previous: number | null = null;
    // Cold-start summaries share a short settling window even before the
    // first long-task observer delivery. Other counters keep their normal cadence.
    const summary = node.closest?.(".nvu-central-summary, .nvu-cg-summary");
    let lastSlow = Number.NEGATIVE_INFINITY;
    let calm = 0;
    const wait = (time: number) => {
      if (first === null && summary) lastSlow = time;
      first ??= time;
      if (previous !== null) {
        const delta = time - previous;
        if (delta > SLOW_FRAME_MS) lastSlow = time;
        calm = delta <= SLOW_FRAME_MS ? calm + 1 : 0;
      }
      previous = time;
      const quietFor = time - Math.max(lastSlow, lastLongTaskEnd);
      if ((calm >= QUIET_FRAMES && quietFor >= QUIET_MAIN_MS) || time - first >= QUIET_MAX_WAIT_MS) { cancelWait = null; start(); return false; }
      return true;
    };
    cancelWait = onSharedFrame(wait);
  }
  io?.observe(node);
  mo?.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  document.addEventListener("visibilitychange", check);
  check();
  return () => { done = true; stop(); cancelWait?.(); cancelWait = null; };
}
