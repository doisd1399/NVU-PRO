import type { ManagementOperation } from "../components/admin/management/ManagementOperationCard";
import { operationClock } from "./partnershipOperation";
import { DEADLINE_LABEL } from "./deadlineStatus";
import { campaignState, rewardOfferDeadline, type CampaignState, type RewardCampaign, type RewardOffer } from "./rewards";
import { formatDriverName } from "./utils";

/**
 * 1.0.712 — Carteira: cada motorista de uma operação paga por viagem é uma operação individual, no MESMO card de "Trabalhos ativos"
 * (`ManagementOperationCard`), como em Parcerias. Nada é somado entre motoristas: entregas, prazo, situação e ganhos são os da
 * oferta daquele motorista. A situação é a da execução da operação (prazo), não a das viagens. Só leitura; nada é gravado.
 */
const dateFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });

export type RewardOperationContext = {
  companyId: string; companyName: string; simulatorId: string; simulatorLabel: string; now: number;
  /** Operação cadastrada (contrato): entregas e reboque. */
  contract?: { totalDeliveries?: number; trailerId?: string | null; simulatorId?: string } | null;
  trailer?: { name?: string; paintCode?: string } | null;
  vehicle?: { name?: string; paintCode?: string } | null;
  driverPhoto?: (driverId: string) => string | undefined;
};

export type RewardOperationStatus = { state: ManagementOperation["state"]; label: string; tone: "active" | "pending" | "overdue" | "done" | "cancelled"; campaignState: CampaignState;
  /** Concluída com problema (fora do prazo, meta não atingida): pílula de alerta, mas no grupo das concluídas. */
  finished?: boolean };
export type RewardOperationGroup = "running" | "waiting" | "done" | "cancelled";
export const REWARD_OPERATION_GROUP_LABEL: Record<RewardOperationGroup, string> = { running: "Em andamento", waiting: "Aguardando", done: "Concluídas", cancelled: "Encerradas" };
export const REWARD_OPERATION_GROUP_ORDER: RewardOperationGroup[] = ["running", "waiting", "done", "cancelled"];
export const rewardOperationGroup = (status: Pick<RewardOperationStatus, "state" | "finished">): RewardOperationGroup =>
  status.finished ? "done" : status.state === "closed" ? "cancelled" : status.state === "done" ? "done" : status.state === "pending" ? "waiting" : "running";

/** Situação da execução de UM motorista: aguardando, dentro do prazo, vencida, concluída no prazo/fora do prazo, recusada ou cancelada. */
export function rewardOfferStatus(campaign: RewardCampaign, offer: RewardOffer, now: number): RewardOperationStatus {
  const cState = campaignState(campaign, now), base = { campaignState: cState };
  if (cState === "cancelled" || offer.status === "cancelled") return { ...base, state: "closed", label: "Cancelada", tone: "cancelled" };
  if (offer.status === "declined") return { ...base, state: "closed", label: "Recusada", tone: "cancelled" };
  if (offer.status === "pending") {
    if (cState === "ended" || cState === "capped") return { ...base, state: "closed", label: "Sem aceite", tone: "cancelled" };
    return { ...base, state: "pending", label: cState === "scheduled" ? "Aguardando início" : offer.jobId ? "Na fila do motorista" : "Aguardando aceite", tone: "pending" };
  }
  if (offer.goalMissed) return { ...base, state: "overdue", label: "Meta não atingida", tone: "overdue", finished: true };
  const deadline = rewardOfferDeadline(offer, now);
  if (deadline === "overdue") return { ...base, state: "overdue", label: DEADLINE_LABEL.overdue, tone: "overdue" };
  if (deadline === "done_on_time") return { ...base, state: "done", label: DEADLINE_LABEL.done_on_time, tone: "done", finished: true };
  if (deadline === "done_late") return { ...base, state: "overdue", label: DEADLINE_LABEL.done_late, tone: "overdue", finished: true };
  if (cState === "capped") return { ...base, state: "ready", label: "Teto atingido", tone: "overdue" };
  if (cState === "ended") return { ...base, state: "closed", label: "Encerrada", tone: "cancelled" };
  return { ...base, state: "active", label: DEADLINE_LABEL.on_time, tone: "active" };
}

/** Entregas do motorista: o limite da oferta, o da operação da Carteira ou o da operação cadastrada. */
export const rewardOfferTrips = (campaign: RewardCampaign, offer: RewardOffer, ctx: Pick<RewardOperationContext, "contract">) =>
  Math.max(0, Number(offer.maxTripsPerDriver) || Number(campaign.maxTripsPerDriver) || Number(ctx.contract?.totalDeliveries) || 0);

/** Ganhos do motorista nesta operação: valor por viagem, ganho atual (ou perdido) e o total possível ao concluir. */
export function rewardOfferEarnings(campaign: RewardCampaign, offer: RewardOffer, required: number) {
  const perTrip = offer.perTripCents || campaign.perTripCents, bonus = offer.bonusCents || campaign.bonusCents;
  const lost = offer.expired || offer.goalMissed;
  return { perTrip, bonus, lost, current: lost ? 0 : offer.totalCents, lostCents: lost ? offer.lostCents : 0, tripCents: offer.tripCents || offer.trips * perTrip,
    bonusEarned: offer.bonusEarnedCents, settled: offer.settledCents, total: required * perTrip + bonus };
}

export function rewardOfferOperation(campaign: RewardCampaign, offer: RewardOffer, ctx: RewardOperationContext): ManagementOperation {
  const status = rewardOfferStatus(campaign, offer, ctx.now);
  const required = rewardOfferTrips(campaign, offer, ctx), completed = offer.trips;
  const due = offer.deadlineMs || (campaign.openEnded ? 0 : campaign.endMs);
  // Em execução, o rodapé mostra o tempo restante; vencida, "Prazo vencido"; aguardando, o início; encerrada, a situação.
  const running = !status.finished && (status.state === "active" || status.state === "overdue" || status.state === "ready");
  const timeRemaining = running ? (status.state === "overdue" ? "Prazo vencido" : operationClock(due, ctx.now))
    : status.state === "pending" && campaign.startMs > ctx.now ? `Começa em ${dateFormat.format(new Date(campaign.startMs))}` : status.label;
  const trailerName = ctx.trailer?.name || undefined;
  const vehicleName = offer.vehicleName || campaign.vehicleName || ctx.vehicle?.name || "Veículo a definir";
  return {
    id: `rw_${offer.id}`, companyId: ctx.companyId, companyName: ctx.companyName || "Empresa",
    driverId: offer.driverId, driverName: formatDriverName(offer.driverName || "Motorista"), driverPhoto: ctx.driverPhoto?.(offer.driverId),
    name: campaign.name || campaign.contractName, vehicleId: offer.vehicleId || campaign.vehicleId || "", vehicleName,
    vehiclePaint: ctx.vehicle?.paintCode, trailerName, trailerPaint: ctx.trailer?.paintCode, showTrailer: Boolean(trailerName),
    simulatorId: ctx.simulatorId, simulatorLabel: ctx.simulatorLabel, contractId: campaign.contractId,
    completed, required, remaining: Math.max(0, required - completed), progress: required ? Math.min(100, Math.round(completed / required * 100)) : 0,
    deadline: due ? dateFormat.format(new Date(due)) : "Não definido", deadlineTimestamp: due, timeRemaining,
    timeLabel: running ? undefined : status.state === "pending" && campaign.startMs > ctx.now ? "Início:" : "Situação:", statusLabel: status.label,
    nearDeadline: Boolean(running && due && due - ctx.now <= 2 * 86_400_000), state: status.state,
    jobStatus: status.state === "closed" ? "cancelled" : status.finished ? "completed" : status.state === "pending" ? "pending" : "active",
  };
}
