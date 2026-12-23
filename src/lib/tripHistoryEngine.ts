import {
  getMonthlyRange,
  getTodayRange,
  getWeeklyRange,
  safeSingleCurrencyRevenue,
} from "./metricsEngine";
import { normalizeTrip, NormalizedTrip } from "./tripNormalizer";
import { summarizeTripMoney } from "./tripMoneySummary";
import { isPendingHistoryTrip } from "./pendingHistoryTrips";
import { getTripMetricAssessment } from "./tripMetricPolicy";
import {
  getCanonicalTripDriverId,
  getCanonicalTripDriverName,
} from "./tripIdentity";

export type TripHistoryPeriodPreset =
  | "todos"
  | "hoje"
  | "semana"
  | "7dias"
  | "mes"
  | "data";

export interface TripHistoryFilterInput {
  includePending?: boolean;
  periodPreset?: TripHistoryPeriodPreset | string;
  customStartDate?: string;
  customEndDate?: string;
  driverId?: string;
  driverName?: string;
  embeddedJob?: any;
}

function resolveRange(input: TripHistoryFilterInput): {
  startDate?: Date;
  endDate?: Date;
} {
  if (input.periodPreset === "hoje") {
    const { start, end } = getTodayRange();
    return { startDate: start, endDate: end };
  }

  if (input.periodPreset === "semana" || input.periodPreset === "7dias") {
    const { start, end } = getWeeklyRange();
    return { startDate: start, endDate: end };
  }

  if (input.periodPreset === "mes") {
    const { start, end } = getMonthlyRange();
    return { startDate: start, endDate: end };
  }

  if (input.periodPreset === "data") {
    const startDate = input.customStartDate
      ? new Date(`${input.customStartDate}T00:00:00.000Z`)
      : undefined;
    const endDate = input.customEndDate
      ? new Date(`${input.customEndDate}T23:59:59.999Z`)
      : undefined;
    return { startDate, endDate };
  }

  return {};
}

/**
 * 1.0.716: the date range a period filter can match, for a period read (the app still filters each trip exactly).
 * undefined: no bound ("todos", or a custom range without both ends): the whole history is read.
 */
export function historyPeriodWindow(input: Pick<TripHistoryFilterInput, "periodPreset" | "customStartDate" | "customEndDate">): { startMs: number; endMs: number } | undefined {
  const { startDate, endDate } = resolveRange(input as TripHistoryFilterInput);
  const startMs = startDate?.getTime(), endMs = endDate?.getTime();
  return startMs !== undefined && endMs !== undefined && Number.isFinite(startMs) && Number.isFinite(endMs) ? { startMs, endMs } : undefined;
}

/** 1.0.712: o mesmo período do Histórico aplicado a outra data (operações na Atividade da empresa). */
export function isWithinHistoryPeriod(ms: number, input: Pick<TripHistoryFilterInput, "periodPreset" | "customStartDate" | "customEndDate">): boolean {
  const { startDate, endDate } = resolveRange(input);
  if (!startDate && !endDate) return true;
  if (!Number.isFinite(ms) || ms <= 0) return false;
  return (!startDate || ms >= startDate.getTime()) && (!endDate || ms <= endDate.getTime());
}

export function belongsToEmbeddedJob(trip: NormalizedTrip, embeddedJob: any): boolean {
  if (!embeddedJob) return true;

  const tripJobId = String((trip as any).jobId || (trip as any).trabalhoId || "").trim();
  const embeddedJobId = String(embeddedJob.id || "").trim();
  // A row without a physical job binding is legacy-unbound. It may remain in
  // general history, but it is never auto-attached to the current execution.
  if (!tripJobId || !embeddedJobId || tripJobId !== embeddedJobId) return false;
  const tripDriverId = getCanonicalTripDriverId(trip);
  if (tripDriverId !== String(embeddedJob.driverId || embeddedJob.motoristaId || "").trim()) return false;
  const tripCompanyId = String((trip as any).companyId || trip.empresaId || "").trim();
  const jobCompanyId = String(embeddedJob.companyId || embeddedJob.empresaId || "").trim();
  if (tripCompanyId !== jobCompanyId) return false;
  const tripContractId = String(trip.contratoId || (trip as any).contractId || (trip as any).contrato_id || "").trim();
  return tripContractId === String(embeddedJob.contractId || embeddedJob.contratoId || "").trim();
}

/**
 * Canonical dataset for the trip-history screen.
 *
 * The same validity rule, metric date and value normalization used by ranking
 * are applied here before counting, summing, ordering or paginating. This
 * prevents the visible first page (30 rows) from being mistaken for the total.
 */
export function filterAndSortTripHistory(
  trips: any[],
  input: TripHistoryFilterInput,
): NormalizedTrip[] {
  const { startDate, endDate } = resolveRange(input);
  const normalizedDriverName = String(input.driverName || "").trim().toLowerCase();

  return trips
    .map((trip) => normalizeTrip(trip))
    .filter((trip) => {
      if (!trip.isValid && !(input.includePending && isPendingHistoryTrip(trip))) return false;
      if (!belongsToEmbeddedJob(trip, input.embeddedJob)) return false;

      if (
        input.driverId &&
        getCanonicalTripDriverId(trip) !== String(input.driverId).trim()
      ) {
        return false;
      }
      if (
        !input.driverId &&
        normalizedDriverName &&
        (getCanonicalTripDriverName(trip) || "").toLowerCase() !==
          normalizedDriverName
      ) {
        return false;
      }

      if (startDate && trip.metricDate < startDate) return false;
      if (endDate && trip.metricDate > endDate) return false;
      return true;
    })
    .sort((a, b) => b.metricDate.getTime() - a.metricDate.getTime());
}

export function summarizeTripHistory(trips: NormalizedTrip[]) {
  const confirmed = trips.filter(trip => trip.isValid);
  const moneyGroups = summarizeTripMoney(confirmed);
  return {
    totalViagens: confirmed.length,
    faturamentoTotal: safeSingleCurrencyRevenue(moneyGroups),
    moneyGroups,
  };
}

export function getTripDisplayDate(trip: any): Date {
  return normalizeTrip(trip).metricDate;
}

/* 1.0.712: card de horário do histórico PRO — horário de finalização e intervalo desde a finalização anterior. */
function toEpochMs(value: any): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : null;
  if (value instanceof Date) { const t = value.getTime(); return Number.isFinite(t) && t > 0 ? t : null; }
  if (typeof value?.toMillis === "function") { const t = value.toMillis(); return Number.isFinite(t) && t > 0 ? t : null; }
  if (typeof value?.seconds === "number") return value.seconds * 1000 + Math.floor((value.nanoseconds || 0) / 1e6);
  if (typeof value === "string") { const t = Date.parse(value); return Number.isFinite(t) && t > 0 ? t : null; }
  return null;
}

/** Horário de finalização: no PRO é a captura original do recibo (relógio do aparelho); nas demais, a data da viagem. */
export function getTripFinishedAtMs(trip: any): number | null {
  const captured = toEpochMs(trip?.proTimingAudit?.capturedAt) ?? toEpochMs(trip?.simpleReceiptCapturedAt);
  if (captured) return captured;
  try { return toEpochMs(getTripDisplayDate(trip)); } catch { return null; }
}

/** Finalização imediatamente anterior do mesmo motorista (pendentes e a própria viagem ficam de fora). */
export function findPreviousTripFinish(trips: readonly any[], trip: any): { trip: any; finishedAtMs: number } | null {
  const current = getTripFinishedAtMs(trip);
  const driverId = getCanonicalTripDriverId(trip);
  if (!current || !driverId) return null;
  const currentId = String(trip?.id || "");
  let best: { trip: any; finishedAtMs: number } | null = null;
  for (const candidate of trips) {
    if (!candidate || String(candidate.id || "") === currentId) continue;
    if (isPendingHistoryTrip(candidate) || candidate.localPendingRegistration === true) continue;
    if (getTripMetricAssessment(candidate).deletedOrCanceled) continue;
    if (getCanonicalTripDriverId(candidate) !== driverId) continue;
    const at = getTripFinishedAtMs(candidate);
    if (!at || at >= current) continue;
    if (!best || at > best.finishedAtMs) best = { trip: candidate, finishedAtMs: at };
  }
  return best;
}

export function formatFinishInterval(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (days > 0) return `${days} d ${hours} h ${minutes} min`;
  if (hours > 0) return `${hours} h ${minutes} min`;
  if (minutes > 0) return `${minutes} min ${seconds} s`;
  return `${seconds} s`;
}
