import React, { useContext, useLayoutEffect, useRef, useState } from "react";
import { cn } from "../../lib/utils";
import { NVU_METRIC_EASING_CSS, NVU_METRIC_MOTION_MS, prefersReducedMotion, whenMotionVisible } from "./metricMotion";
import { WorkspacePageHiddenContext } from "./workspacePageVisibility";

type OperationProgressBarProps = {
  percent: number;
  replayKey?: string | number;
  minimumVisiblePercent?: number;
  durationMs?: number;
  trackClassName?: string;
  fillClassName?: string;
};

/**
 * Progress bar that paints from zero before animating to the current operation
 * percentage the first time it is shown. `replayKey` identifies what the bar
 * shows (e.g. the job): a new key replays the reveal. Swipe fluido: the dock
 * pages stay mounted between visits, so returning to a page never replays the
 * bar; a bar mounted on a hidden (pre-rendered) page already shows its value.
 */
export function OperationProgressBar({
  percent,
  replayKey = "operation-progress",
  minimumVisiblePercent = 3,
  durationMs = NVU_METRIC_MOTION_MS,
  trackClassName,
  fillClassName,
}: OperationProgressBarProps) {
  const safePercent = Number.isFinite(percent) ? percent : 0;
  const targetPercent = Math.min(
    100,
    safePercent <= 0 ? 0 : Math.max(minimumVisiblePercent, safePercent),
  );
  const hiddenAtMount = useContext(WorkspacePageHiddenContext);
  const [displayedPercent, setDisplayedPercent] = useState(hiddenAtMount ? targetPercent : 0);
  // Back to zero without a transition, so a new reveal never shows the bar sliding backwards.
  const [transitionOn, setTransitionOn] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);
  // Already revealed for this key: a new delivery grows the bar from where it is, like the numbers.
  const revealedFor = useRef<string | number | null>(hiddenAtMount ? replayKey : null);

  useLayoutEffect(() => {
    let firstFrame = 0;
    let secondFrame = 0;

    if (prefersReducedMotion() || !trackRef.current || revealedFor.current === replayKey) {
      setTransitionOn(!prefersReducedMotion());
      setDisplayedPercent(targetPercent);
      return;
    }

    // Paint one committed frame at zero. 1.0.692: the fill starts only once the
    // bar is actually on screen (not under the app's opening or a hidden tab). A second animation frame is required so
    // Chromium/WebView cannot coalesce the initial and final transforms.
    setTransitionOn(false);
    setDisplayedPercent(0);
    const stop = whenMotionVisible(trackRef.current, () => {
      revealedFor.current = replayKey;
      firstFrame = window.requestAnimationFrame(() => {
        setTransitionOn(true);
        secondFrame = window.requestAnimationFrame(() => {
          setDisplayedPercent(targetPercent);
        });
      });
    });

    return () => {
      stop();
      window.cancelAnimationFrame(firstFrame);
      window.cancelAnimationFrame(secondFrame);
    };
  }, [replayKey, targetPercent]);

  return (
    <div
      ref={trackRef}
      className={cn(
        "w-full bg-gray-100 dark:bg-nvu-track rounded-full h-1 overflow-hidden mx-auto max-w-full",
        trackClassName,
      )}
    >
      <div
        className={cn(
          "h-full w-full origin-left rounded-full bg-slate-800 dark:bg-nvu-accent [transform:translateZ(0)] motion-reduce:transition-none",
          fillClassName,
        )}
        style={{
          transform: `scaleX(${displayedPercent / 100}) translateZ(0)`,
          transformOrigin: "left center",
          transitionProperty: "transform",
          transitionDuration: transitionOn ? `${durationMs}ms` : "0ms",
          transitionTimingFunction: NVU_METRIC_EASING_CSS,
          willChange: "transform",
        }}
      />
    </div>
  );
}
