import { buildClassificationPeriods, type ClassificationPeriod, type ClassificationPeriodView } from "./performancePeriods";
import { getRankingUtcStartOfDay } from "./rankingPeriods";

/**
 * Histórico de classificação (ranking e perfis): só o período ATUAL (em andamento, parcial) e períodos já ENCERRADOS.
 * Nunca um período que ainda não começou, e nunca uma linha de período encerrado sem classificação confirmada.
 * O ponto de partida é sempre o instante de agora (nunca o fim do intervalo escolhido no filtro, que pode estar no futuro).
 */
export type HistoryPeriod = ClassificationPeriod & { current: boolean };

export function buildConfirmedHistory(view: ClassificationPeriodView, now: Date, closedCount: number): HistoryPeriod[] {
  const nowMs = now.getTime();
  return buildClassificationPeriods(view, now, Math.max(0, closedCount) + 1)
    .map((period, index) => ({ ...period, current: index === 0 }))
    // O índice 0 é o período que contém "agora"; os demais são anteriores. Qualquer um que comece depois de agora é descartado.
    .filter(period => period.start.getTime() <= nowMs && (period.current || period.end.getTime() < nowMs));
}

export type HistoryResult = {
  status: "loading" | "ready" | "missing" | "unavailable" | string;
  summary?: { current?: unknown; hasActivity?: boolean; position?: number | null; total?: number } | null;
};
export type HistoryRowModel =
  | { visible: false }
  | { visible: true; kind: "loading" | "current" | "confirmed"; primary: string; secondary: string };

/** O que cada linha mostra. Encerrado sem classificação confirmada = não aparece. */
export function describeHistoryRow(current: boolean, result: HistoryResult): HistoryRowModel {
  const ready = result.status === "ready", summary = result.summary;
  const ranked = ready && Boolean(summary?.current) && summary?.hasActivity === true && Number(summary?.position) > 0;
  if (current) {
    if (ranked) return { visible: true, kind: "current", primary: `${summary!.position}º de ${summary!.total}`, secondary: "Em andamento · parcial" };
    if (ready) return { visible: true, kind: "current", primary: summary?.current ? "Sem viagens ainda" : "Ainda sem classificação", secondary: "Em andamento · parcial" };
    return { visible: true, kind: "loading", primary: "Carregando classificação…", secondary: "Em andamento" };
  }
  if (result.status === "loading") return { visible: true, kind: "loading", primary: "Carregando classificação…", secondary: "" };
  return ranked ? { visible: true, kind: "confirmed", primary: `${summary!.position}º de ${summary!.total}`, secondary: "Confirmada" } : { visible: false };
}

/** Um intervalo escolhido no filtro nunca começa (nem termina) depois de hoje. Retorna null quando começa no futuro. */
export function clampRangeToToday(startKey: string, endKey: string, now: Date): { startDate: string; endDate: string } | null {
  const todayStart = getRankingUtcStartOfDay(now).getTime();
  const startMs = getRankingUtcStartOfDay(startKey).getTime();
  if (startMs > todayStart) return null;
  const endMs = getRankingUtcStartOfDay(endKey).getTime();
  return { startDate: startKey, endDate: endMs > todayStart ? keyOfRankingDay(now) : endKey };
}
const pad = (n: number) => String(n).padStart(2, "0");
/** Dia civil (São Paulo) de um instante, como "AAAA-MM-DD". */
export function keyOfRankingDay(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value || 0);
  return `${get("year")}-${pad(get("month"))}-${pad(get("day"))}`;
}
