import { memo, useContext, useLayoutEffect, useRef, useState } from "react";
import { NVU_METRIC_MAX_FRAME_STEP_MS, NVU_METRIC_MOTION_MS, nvuMetricEase, onSharedFrame, prefersReducedMotion, whenMotionVisible } from "./metricMotion";
import { WorkspacePageHiddenContext } from "./workspacePageVisibility";

export { NVU_METRIC_MOTION_MS } from "./metricMotion";

type ParsedMetric = { raw: string; number: number; digits: number; grouped: boolean; prefix: string; suffix: string };
export function parseMetric(text: string): ParsedMetric | null {
  const match = text.match(/-?\d[\d.]*(?:,\d+)?/);
  if (!match || match.index === undefined) return null;
  const number = Number(match[0].replace(/\./g, "").replace(",", "."));
  if (!Number.isFinite(number)) return null;
  return { raw: match[0], number, digits: match[0].split(",")[1]?.length ?? 0, grouped: match[0].includes("."),
    prefix: text.slice(0, match.index), suffix: text.slice(match.index + match[0].length) };
}

/** Visual-only count-up: the final value remains in the DOM/accessibility tree
 * throughout, so finance values, copying and assistive readers stay exact.
 * Swipe fluido: as páginas da dock ficam montadas (ocultas) entre as visitas, então o número conta na primeira
 * exibição e depois só quando o valor muda de verdade, a partir do valor mostrado. Voltar à página, girar a tela
 * ou renderizar de novo não reinicia a contagem; uma página pré-renderizada (montada oculta) já aparece com o valor
 * final. Todas as contagens andam no mesmo laço de quadros (onSharedFrame). */
/** `pace="wall"` (1.0.710, meta da Central): o número segue o relógio real, como a barra que anda no compositor.
 * Um quadro atrasado não vira pausa; o número alcança a barra no quadro seguinte e os dois terminam juntos. */
export const AnimatedMetric = memo(function AnimatedMetric({ value, pace = "frame" }: { value: string | number; pace?: "frame" | "wall" }) {
  const text = String(value);
  const hiddenAtMount = useContext(WorkspacePageHiddenContext);
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef<string | null>(hiddenAtMount ? text : null);
  const live = useRef<number | null>(null);
  const [display, setDisplay] = useState(text);
  useLayoutEffect(() => {
    const node = ref.current;
    const target = parseMetric(text);
    const settle = () => { live.current = null; shown.current = text; setDisplay(text); };
    if (!node || !target || (target.number === 0 && !shown.current && live.current === null) || prefersReducedMotion() || shown.current === text) { settle(); return; }
    const from = shown.current ? parseMetric(shown.current) : null;
    const compatible = Boolean(from && from.digits === target.digits && from.prefix === target.prefix && from.suffix === target.suffix);
    // Uma contagem interrompida (página oculta no meio) continua de onde parou, nunca volta a zero.
    const start = live.current ?? (compatible ? from!.number : 0);
    const format = new Intl.NumberFormat("pt-BR", { useGrouping: target.grouped, minimumFractionDigits: target.digits, maximumFractionDigits: target.digits });
    const render = (n: number) => text.replace(target.raw, format.format(n));
    setDisplay(render(start));
    let stopFrames: (() => void) | null = null;
    const stop = whenMotionVisible(node, () => {
      // 1.0.694: o tempo da contagem anda no máximo um quadro curto por vez (um quadro atrasado vira pausa, não
      // salto) e o número é escrito direto no atributo, sem renderizar o React a cada quadro.
      let previous: number | null = null;
      let elapsed = 0;
      stopFrames = onSharedFrame((time) => {
        if (previous !== null) elapsed += pace === "wall" ? Math.max(0, time - previous) : Math.min(NVU_METRIC_MAX_FRAME_STEP_MS, Math.max(0, time - previous));
        previous = time;
        const progress = Math.min(1, elapsed / NVU_METRIC_MOTION_MS);
        if (progress >= 1) { stopFrames = null; settle(); return false; }
        live.current = start + (target.number - start) * nvuMetricEase(progress);
        node.dataset.displayValue = render(live.current);
        return true;
      });
    });
    return () => { stop(); stopFrames?.(); stopFrames = null; };
  }, [text, pace]);
  return <span ref={ref} className="nvu-animated-metric" aria-label={text} data-animating={display !== text ? "true" : "false"} data-display-value={display}><span aria-hidden="true">{text}</span></span>;
});
