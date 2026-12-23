import { useEffect, useState } from "react";
import { getRankingCalendarDateParts, getRankingNextCalendarMidnight } from "../lib/rankingPeriods";

export type LiveCalendarMode = "local" | "utc";

/**
 * Keeps date-based periods aligned with their canonical calendar boundary.
 * Ranking consumers use the business calendar of São Paulo so every device
 * advances at the same local calendar boundary. Other screens may keep the
 * local default.
 */
function calendarDayKey(value: Date, mode: LiveCalendarMode) {
  if (mode === "utc") {
    const parts = getRankingCalendarDateParts(value);
    return `${parts.year}-${parts.month}-${parts.day}`;
  }
  return `${value.getFullYear()}-${value.getMonth()}-${value.getDate()}`;
}

export function useLiveCalendarReference(mode: LiveCalendarMode = "local") {
  const [referenceDate, setReferenceDate] = useState(() => new Date());

  useEffect(() => {
    let midnightTimer: ReturnType<typeof setTimeout> | null = null;

    // Returning to the app (focus/visibility) only matters when the calendar
    // day changed meanwhile. Same day keeps the same Date object, so periods,
    // queries and images of every consumer stay as they are (no resume flash).
    const refresh = () => {
      const next = new Date();
      setReferenceDate(current =>
        calendarDayKey(current, mode) === calendarDayKey(next, mode) ? current : next,
      );
    };
    const scheduleMidnightRefresh = () => {
      if (midnightTimer) clearTimeout(midnightTimer);
      const now = new Date();
      const nextMidnight =
        mode === "utc"
          ? getRankingNextCalendarMidnight(now)
          : new Date(now);
      if (mode === "local") {
        nextMidnight.setDate(nextMidnight.getDate() + 1);
        nextMidnight.setHours(0, 0, 1, 0);
      }
      midnightTimer = setTimeout(() => {
        refresh();
        scheduleMidnightRefresh();
      }, Math.max(1_000, nextMidnight.getTime() - now.getTime()));
    };

    const handleVisibility = () => {
      if (!document.hidden) refresh();
    };

    scheduleMidnightRefresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      if (midnightTimer) clearTimeout(midnightTimer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [mode]);

  return referenceDate;
}
