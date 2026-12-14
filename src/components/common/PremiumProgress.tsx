import React, { useLayoutEffect, useRef } from "react";
import { prefersReducedMotion, whenMotionVisible } from "./metricMotion";

/** Barra "premium" (Central e Painel): preenche a cada visita com a mesma duração e curva dos números,
 * só quando está à vista. Um valor que muda com a página aberta cresce a partir do anterior. */
export function PremiumProgress({ percent, className = "nvu-premium-progress", style }: {
  percent: number; className?: string; style?: React.CSSProperties;
}) {
  const target = Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0));
  const ref = useRef<HTMLSpanElement>(null);
  const last = useRef<number | null>(null);
  useLayoutEffect(() => () => { last.current = null; }, []);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const previous = last.current;
    last.current = target;
    node.style.setProperty("--nvu-progress-from", String(previous !== null && target > 0 ? Math.min(4, previous / target) : 0));
    if (prefersReducedMotion()) { node.dataset.motion = "run"; return; }
    node.dataset.motion = "wait";
    return whenMotionVisible(node, () => { node.dataset.motion = "run"; });
  }, [target]);
  return <span ref={ref} key={target} className={className} data-motion="wait" style={{ ...style, width: `${target}%` }} />;
}
