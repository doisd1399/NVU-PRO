import { lastUserInputAt } from "./backgroundWork";

/** Tempo máximo de cada pedaço antes de devolver a thread à tela (toques, quadros do arraste). */
const SLICE_MS = 6;
/** Depois de um toque, tecla ou rolagem, ou com o arraste entre páginas em andamento, espera antes do próximo pedaço. */
const INPUT_QUIET_MS = 160;
const INPUT_WAIT_MS = 80;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
const pagerActive = () => typeof document !== "undefined" && document.documentElement.classList.contains("nvu-pager-active");

/**
 * Percorre `total` itens em pedaços de até ~6 ms (`step(from, to)` com `batch` itens por vez), devolvendo a thread entre
 * um pedaço e outro e esperando enquanto a pessoa toca ou arrasta. Resolve `true` ao terminar, `false` se cancelado.
 */
export async function runInSlices(total: number, step: (from: number, to: number) => void, isCancelled: () => boolean, batch = 40): Promise<boolean> {
  let index = 0;
  while (index < total) {
    if (isCancelled()) return false;
    if (pagerActive() || now() - lastUserInputAt() < INPUT_QUIET_MS) {
      await pause(INPUT_WAIT_MS);
      continue;
    }
    const sliceStart = now();
    while (index < total && now() - sliceStart < SLICE_MS) {
      const to = Math.min(total, index + batch);
      step(index, to);
      index = to;
    }
    if (index < total) await pause(0);
  }
  return !isCancelled();
}
