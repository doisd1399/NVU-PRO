/**
 * Quanto cada motorista ganhou por semana, o que ficou acumulado e o total ainda não pago. Só lê o que o servidor gravou:
 * o que está em uma folha aberta sai do saldo da operação (`settledCents`) e entra pelo pagamento, então nada é contado duas vezes.
 */
import { weekKeyBRT } from "./competitions";
import { offerCompleted, type RewardOffer } from "./rewards";
import type { RewardPayment } from "./rewardPayments";

export type RewardWeek = { key: string; label: string; earned: number; pending: number };
export type WaitingCredit = { id: string; name: string; cents: number; trips: number; of: number };
export type DriverBalance = {
  driverId: string; driverName: string; weeks: RewardWeek[];
  /** ganho nesta semana, pago ou não */ week: number;
  /** não pago, de semanas anteriores */ carried: number;
  /** tudo o que ainda não foi pago: carried + o que falta desta semana */ total: number;
  /** pronto para entrar em uma folha agora */ ready: number;
  /** ganho mensal que a folha normal só libera depois do fim do mês */ monthly: number;
  /** já em folha, esperando o pagamento (ou contestado) */ open: RewardPayment[];
  /** pago pela empresa e ainda sem a confirmação do motorista */ confirming: number;
  /** só recebe quando concluir: não entra no total */ waiting: WaitingCredit[];
};
const DAY = 86_400_000;
const whole = (value: number) => Math.max(0, Math.floor(Number(value) || 0));
/** "Semana de 29/12 a 04/01" (segunda a domingo, horário de Brasília). */
export function weekLabel(key: string, current: string): string {
  if (key === current) return "Esta semana";
  const start = Date.parse(`${key}T12:00:00Z`), text = (at: number) => { const iso = new Date(at).toISOString(); return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`; };
  return `${text(start)} a ${text(start + 6 * DAY)}`;
}
/** Em que semana cada parte do ganho foi feita. Sem a divisão do servidor, vale a semana da última viagem. */
function weeksOf(offer: RewardOffer): [string, number][] {
  const total = whole(offer.totalCents), rows = Object.entries(offer.weekTrips || {}).filter(([, trips]) => trips > 0).sort(([a], [b]) => a.localeCompare(b));
  if (rows.length && rows.reduce((sum, [, trips]) => sum + trips, 0) * offer.perTripCents === total) return rows.map(([key, trips]) => [key, trips * offer.perTripCents]);
  return [[weekKeyBRT(offer.completedAtMs || offer.startMs || offer.acceptedAtMs || offer.createdAtMs), total]];
}

export function driverBalances(offers: RewardOffer[], payments: RewardPayment[], now = Date.now()): DriverBalance[] {
  const current = weekKeyBRT(now), drivers = new Map<string, DriverBalance & { byWeek: Map<string, RewardWeek> }>();
  const of = (driverId: string, driverName: string) => {
    let row = drivers.get(driverId);
    if (!row) { row = { driverId, driverName, weeks: [], week: 0, carried: 0, total: 0, ready: 0, monthly: 0, open: [], confirming: 0, waiting: [], byWeek: new Map() }; drivers.set(driverId, row); }
    return row;
  };
  const add = (row: ReturnType<typeof of>, key: string, earned: number, pending: number) => { const week = row.byWeek.get(key) || { key, label: weekLabel(key, current), earned: 0, pending: 0 }; week.earned += earned; week.pending += pending; row.byWeek.set(key, week); };
  // Em folha e não pago, por operação: volta para a semana em que foi ganho.
  const held = new Map<string, number>();
  for (const payment of payments) {
    if (payment.status === "paid") of(payment.driverId, payment.driverName).confirming += whole(payment.amountCents);
    if (payment.status !== "pending" && payment.status !== "contested") continue;
    of(payment.driverId, payment.driverName).open.push(payment);
    for (const item of payment.items) held.set(item.offerId, (held.get(item.offerId) || 0) + whole(item.cents));
  }
  for (const offer of offers) {
    if (offer.status !== "accepted") continue;
    const total = whole(offer.totalCents), free = Math.max(0, total - whole(offer.settledCents));
    if (total <= 0) continue;
    if (!offerCompleted(offer)) { if (!offer.expired && !offer.goalMissed && free > 0) of(offer.driverId, offer.driverName).waiting.push({ id: offer.id, name: offer.name, cents: free, trips: offer.trips, of: offer.maxTripsPerDriver }); continue; }
    const row = of(offer.driverId, offer.driverName), inPayroll = Math.min(held.get(offer.id) || 0, total - free);
    if ((offer.missionReleaseMs || 0) > now) row.monthly += free; else row.ready += free;
    held.set(offer.id, (held.get(offer.id) || 0) - inPayroll);
    // O que já foi pago quita as semanas mais antigas primeiro.
    let paid = total - free - inPayroll;
    for (const [key, cents] of weeksOf(offer)) { const done = Math.min(paid, cents); paid -= done; add(row, key, cents, cents - done); }
  }
  // Folha aberta de um ganho que depois mudou (viagem removida, operação cancelada): continua a pagar, na semana da folha.
  for (const row of drivers.values()) for (const payment of row.open) {
    let left = 0;
    for (const item of payment.items) { const rest = Math.min(whole(item.cents), Math.max(0, held.get(item.offerId) || 0)); held.set(item.offerId, (held.get(item.offerId) || 0) - rest); left += rest; }
    if (left) add(row, weekKeyBRT(payment.payrollAtMs || payment.createdAtMs), left, left);
  }
  return [...drivers.values()].map(({ byWeek, ...row }) => {
    const weeks = [...byWeek.values()].sort((a, b) => b.key.localeCompare(a.key)), total = weeks.reduce((sum, week) => sum + week.pending, 0), now = byWeek.get(current);
    return { ...row, weeks, week: now?.earned || 0, carried: total - (now?.pending || 0), total, open: row.open.sort((a, b) => a.payrollAtMs - b.payrollAtMs), waiting: row.waiting.sort((a, b) => a.name.localeCompare(b.name)) };
  }).filter((row) => row.total || row.week || row.confirming || row.waiting.length)
    .sort((a, b) => b.total - a.total || b.week - a.week || a.driverName.localeCompare(b.driverName));
}
