import { useLayoutEffect, useState } from "react";
import { useHorizontalLayout } from "../../hooks/useLandscapeWorkspace";

/** Visual-only count-up: the final value remains in the DOM/accessibility tree
 * throughout, so finance values, copying and assistive readers stay exact. */
export function AnimatedMetric({ value }: { value: string | number }) {
  const text = String(value);
  const horizontal = useHorizontalLayout();
  const [display, setDisplay] = useState(text);
  useLayoutEffect(() => {
    if (!horizontal || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setDisplay(text); return;
    }
    const match = text.match(/-?\d[\d.]*(?:,\d+)?/);
    if (!match) { setDisplay(text); return; }
    const number = Number(match[0].replace(/\./g, "").replace(",", "."));
    if (!Number.isFinite(number)) { setDisplay(text); return; }
    const digits = match[0].split(",")[1]?.length ?? 0;
    const format = new Intl.NumberFormat("pt-BR", { useGrouping: match[0].includes("."), minimumFractionDigits: digits, maximumFractionDigits: digits });
    setDisplay(text.replace(match[0], format.format(0)));
    let frame = 0, started: number | null = null;
    const tick = (time: number) => {
      started ??= time;
      const progress = Math.min(1, (time - started) / 900);
      setDisplay(progress === 1 ? text : text.replace(match[0], format.format(number * (1 - (1 - progress) ** 3))));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [text, horizontal]);
  return <span className="nvu-animated-metric" aria-label={text} data-animating={horizontal && display !== text ? "true" : "false"} data-display-value={display}><span aria-hidden="true">{text}</span></span>;
}
