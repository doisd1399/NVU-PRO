/** Duração da contagem dos números e do preenchimento das barras.
 * 1.0.692: mais calma e com a mesma curva nos números e nas barras (era 1400 ms, curva cúbica). */
export const NVU_METRIC_MOTION_MS = 2000;
/** Curva suave de saída (seno): começa sem pressa e assenta devagar. Igual em JS e em CSS. */
export const NVU_METRIC_EASING_CSS = "cubic-bezier(0.61, 1, 0.88, 1)";
export const nvuMetricEase = (progress: number) => Math.sin((Math.min(1, Math.max(0, progress)) * Math.PI) / 2);

export const prefersReducedMotion = () =>
  typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

const BOOT_CLASS = "nvu-initial-boot-active";

/** Chama `start` uma vez, quando o elemento estiver de fato à vista: fora da abertura do app,
 * com a aba visível e dentro da tela. Até lá o número/barra fica parado no início (nada corre
 * escondido). Devolve a limpeza; cada visita à página chama de novo, então a animação toca a cada visita. */
export function whenMotionVisible(node: Element, start: () => void): () => void {
  if (typeof document === "undefined") { start(); return () => undefined; }
  let inView = typeof IntersectionObserver === "undefined";
  let done = false;
  const io = typeof IntersectionObserver === "undefined" ? null
    : new IntersectionObserver((entries) => { inView = entries.some(entry => entry.isIntersecting); check(); });
  const mo = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => check());
  const stop = () => { io?.disconnect(); mo?.disconnect(); document.removeEventListener("visibilitychange", check); };
  function check() {
    if (done || !inView || document.documentElement.classList.contains(BOOT_CLASS) || document.visibilityState === "hidden") return;
    done = true; stop(); start();
  }
  io?.observe(node);
  mo?.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  document.addEventListener("visibilitychange", check);
  check();
  return () => { done = true; stop(); };
}
