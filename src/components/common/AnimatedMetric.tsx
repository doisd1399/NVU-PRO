import { memo, useLayoutEffect, useRef, useState } from "react";
import { useHorizontalLayout } from "../../hooks/useLandscapeWorkspace";
import { NVU_METRIC_MAX_FRAME_STEP_MS, NVU_METRIC_MOTION_MS, nvuMetricEase, prefersReducedMotion, whenMotionVisible } from "./metricMotion";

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
 * 1.0.692: conta a cada visita (e ao girar a tela), mas só quando o número está à vista; um valor que
 * muda com a página aberta conta a partir do valor mostrado, sem voltar a zero. */
export const AnimatedMetric = memo(function AnimatedMetric({ value }: { value: string | number }) {
  const text = String(value);
  const horizontal = useHorizontalLayout();
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef<string | null>(null);
  const live = useRef<number | null>(null);
  const orientation = useRef(horizontal);
  const [display, setDisplay] = useState(text);
  // Sair da página (ou a página ficar oculta) encerra a visita: a próxima conta de novo desde o início.
  useLayoutEffect(() => () => { shown.current = null; live.current = null; }, []);
  useLayoutEffect(() => {
    if (orientation.current !== horizontal) { orientation.current = horizontal; shown.current = null; live.current = null; }
    const node = ref.current;
    const target = parseMetric(text);
    const settle = () => { live.current = null; shown.current = text; setDisplay(text); };
    if (!node || !target || (target.number === 0 && !shown.current && live.current === null) || prefersReducedMotion() || shown.current === text) { settle(); return; }
    const from = shown.current ? parseMetric(shown.current) : null;
    const compatible = Boolean(from && from.digits === target.digits && from.prefix === target.prefix && from.suffix === target.suffix);
    const start = live.current ?? (compatible ? from!.number : 0);
    const format = new Intl.NumberFormat("pt-BR", { useGrouping: target.grouped, minimumFractionDigits: target.digits, maximumFractionDigits: target.digits });
    const render = (n: number) => text.replace(target.raw, format.format(n));
    setDisplay(render(start));
    let frame = 0;
    const stop = whenMotionVisible(node, () => {
      // 1.0.694: o tempo da contagem anda no máximo um quadro curto por vez (um quadro atrasado vira pausa, não
      // salto) e o número é escrito direto no atributo, sem renderizar o React a cada quadro.
      let previous: number | null = null;
      let elapsed = 0;
      const tick = (time: number) => {
        if (previous !== null) elapsed += Math.min(NVU_METRIC_MAX_FRAME_STEP_MS, Math.max(0, time - previous));
        previous = time;
        const progress = Math.min(1, elapsed / NVU_METRIC_MOTION_MS);
        if (progress >= 1) { settle(); return; }
        live.current = start + (target.number - start) * nvuMetricEase(progress);
        node.dataset.displayValue = render(live.current);
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    });
    return () => { stop(); cancelAnimationFrame(frame); };
  }, [text, horizontal]);
  return <span ref={ref} className="nvu-animated-metric" aria-label={text} data-animating={display !== text ? "true" : "false"} data-display-value={display}><span aria-hidden="true">{text}</span></span>;
});
