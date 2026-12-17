import React, { useContext, useLayoutEffect, useRef } from "react";
import { prefersReducedMotion, whenMotionVisible } from "./metricMotion";
import { WorkspacePageHiddenContext } from "./workspacePageVisibility";

/** Barra "premium" (Central e Painel): preenche com a mesma duração e curva dos números, só quando está à vista.
 * Um valor que muda cresce a partir do anterior. Swipe fluido: a página fica montada entre as visitas, então a barra
 * preenche na primeira exibição e depois só quando o valor muda; voltar à página não repete o preenchimento
 * (data-motion="done" desliga a animação CSS, que o navegador reiniciaria ao sair do display: none). Montada
 * oculta (pré-renderizada), já aparece cheia. */
export function PremiumProgress({ percent, className = "nvu-premium-progress", style }: {
  percent: number; className?: string; style?: React.CSSProperties;
}) {
  const target = Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0));
  const hiddenAtMount = useContext(WorkspacePageHiddenContext);
  const ref = useRef<HTMLSpanElement>(null);
  const last = useRef<number | null>(hiddenAtMount ? target : null);
  const motionAtMount = useRef(hiddenAtMount ? "done" : "wait").current;
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const previous = last.current;
    if (previous === target) { node.dataset.motion = "done"; return; }
    last.current = target;
    node.style.setProperty("--nvu-progress-from", String(previous !== null && target > 0 ? Math.min(4, previous / target) : 0));
    if (prefersReducedMotion()) { node.dataset.motion = "run"; return; }
    node.dataset.motion = "wait";
    return whenMotionVisible(node, () => { node.dataset.motion = "run"; });
  }, [target]);
  return <span ref={ref} key={target} className={className} data-motion={motionAtMount} style={{ ...style, width: `${target}%` }}
    onAnimationEnd={(event) => { if (event.target === event.currentTarget) event.currentTarget.dataset.motion = "done"; }} />;
}
