import type { HistoryMoneyGroup } from "./tripMoneySummary";
import { tripAtMs } from "./operationResults";
import { formatHistoryMoney } from "./tripMoneyPresentation";
import { parseTripMoneyRecord } from "./tripNormalizer";

/** Uma viagem da operação concluída: quando terminou (0: sem data) e quanto rendeu (null: sem valor). */
export type ArrivalTrip = { at: number; cents: number | null; currency?: string };

/** O que a tela da chegada precisa de cada viagem, na ordem em que aconteceram. */
export function arrivalTrips(trips: Record<string, unknown>[]): ArrivalTrip[] {
  return trips.map(trip => {
    const money = parseTripMoneyRecord(trip), known = money.currencyStatus === "known" && Boolean(money.currency) && money.amountCents !== null;
    return { at: tripAtMs(trip), cents: known ? money.amountCents : null, ...(known ? { currency: money.currency } : {}) };
  }).sort((a, b) => a.at - b.at);
}

/** A moeda de mais viagens manda na comparação; valores de moedas diferentes nunca são comparados entre si. */
export function bestTrip(trips: ArrivalTrip[]): number {
  const count = new Map<string, number>();
  for (const trip of trips) if (trip.currency) count.set(trip.currency, (count.get(trip.currency) || 0) + 1);
  const main = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
  let best = -1;
  trips.forEach((trip, n) => { if (trip.cents !== null && trip.cents > 0 && trip.currency === main && (best < 0 || trip.cents > trips[best].cents!)) best = n; });
  return best;
}
export const tripText = (trip: ArrivalTrip) => trip.cents === null ? "Sem valor" : formatHistoryMoney(trip.cents / 100, trip.currency, "known");

/** Ganhos por moeda e, à parte, quantas viagens ficaram fora deles. */
export function arrivalMoney(groups: HistoryMoneyGroup[] | undefined): { totals: string[]; outside: number } {
  const known = (groups || []).filter(group => group.currencyStatus === "known" && group.value !== null);
  return {
    totals: [...known].sort((a, b) => b.tripCount - a.tripCount).map(group => formatHistoryMoney(group.value, group.currency, "known")),
    outside: (groups || []).reduce((sum, group) => sum + (group.currencyStatus === "known" ? group.missingValueTrips : group.tripCount), 0),
  };
}

/**
 * Lugar de cada ponto na linha do tempo: proporcional ao tempo, com o espaço mínimo de leitura entre um e outro.
 * `gaps[n]`: distância mínima entre o ponto n e o seguinte. O comprimento de `from` a `to` já comporta a soma deles.
 */
export function placeInTime(times: number[], from: number, to: number, gaps: number[]): number[] {
  const last = times.length - 1;
  if (last < 1) return times.map(() => from);
  const span = times[last] - times[0], dated = span > 0 && times.every(time => time > 0);
  const at = times.map((time, n) => from + (to - from) * (dated ? (time - times[0]) / span : n / last));
  for (let n = 1; n <= last; n++) at[n] = Math.max(at[n], at[n - 1] + gaps[n - 1]);
  at[last] = Math.min(at[last], to);
  for (let n = last - 1; n >= 0; n--) at[n] = Math.min(at[n], at[n + 1] - gaps[n]);
  return at;
}
