import { useEffect, useMemo } from "react";
import { chooseFigures, readFigures, writeFigures } from "../lib/stableFigures";

/** Ver src/lib/stableFigures.ts. `key` vazio desliga o recurso (devolve sempre o cálculo ao vivo). */
export function useStableFigures<T>(key: string, live: T, settled: boolean): T {
  const saved = useMemo(() => readFigures<T>(key), [key]);
  const serialized = useMemo(() => settled && key ? JSON.stringify(live) : "", [settled, key, live]);
  useEffect(() => {
    if (!serialized) return;
    if (!saved || JSON.stringify(saved.value) !== serialized) writeFigures(key, live);
  }, [serialized, key]);   // eslint-disable-line react-hooks/exhaustive-deps
  return key ? chooseFigures(live, saved, settled) : live;
}
