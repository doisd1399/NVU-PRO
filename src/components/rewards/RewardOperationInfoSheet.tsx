import React from "react";
import { BarChart3, Pencil } from "lucide-react";
import { useSessionStore } from "../../context/AppContext";
import { useGameCurrency } from "../../hooks/useGameCurrency";
import { OperationFacts, OperationSheet, type OperationFact } from "../operations/OperationSheet";
import type { ManagementOperation } from "../admin/management/ManagementOperationCard";
import { formatMoney } from "../../lib/partnerships";
import { goalOf, termText, type RewardCampaign, type RewardOffer } from "../../lib/rewards";
import { rewardOfferEarnings, type RewardOperationStatus } from "../../lib/rewardOperation";

/**
 * 1.0.712 — "Informações da operação" da Carteira para UM motorista: a MESMA folha da Central, das Parcerias e do NVU
 * Intelligence, com os ganhos só desse motorista: valor por viagem, ganho atual, total ao
 * concluir e o detalhe dos ganhos por viagem. Só apresenta o que a oferta já traz.
 */
export function RewardOperationInfoSheet({ campaign, offer, operation, status, onResults, onEdit, onClose }: {
  campaign: RewardCampaign; offer: RewardOffer; operation: ManagementOperation; status: RewardOperationStatus;
  onResults: () => void; onEdit?: () => void; onClose: () => void;
}) {
  const { currentUser } = useSessionStore();
  const game = useGameCurrency(); // meta e ganhos no jogo (ETS2 €, ATS US$); valores pagos são Pix (R$)
  const money = rewardOfferEarnings(campaign, offer, operation.required);
  const goal = goalOf(campaign), running = !operation.timeLabel, accepted = offer.status === "accepted";
  const trips = (count: number) => `${count} ${count === 1 ? "viagem" : "viagens"}`;
  const facts: OperationFact[] = [
    { label: "Prazo", value: termText(campaign), note: operation.deadlineTimestamp ? `até ${operation.deadline}` : undefined },
    { label: running ? "Restante" : "Situação", value: operation.timeRemaining, tone: status.tone === "overdue" ? "warn" : undefined },
    ...(operation.showTrailer ? [{ label: "Reboque", value: operation.trailerName, wide: true }] : []),
    ...(campaign.contractName && campaign.contractName !== campaign.name ? [{ label: "Operação cadastrada", value: campaign.contractName, wide: true }] : []),
  ];
  const earnings: OperationFact[] = [
    { label: "Por viagem", value: formatMoney(money.perTrip) },
    { label: "Ganho atual", value: formatMoney(money.current), note: trips(offer.trips), tone: money.lost ? undefined : "gain" },
    { label: "Total da operação", value: formatMoney(money.total), note: operation.required ? `em ${trips(operation.required)}` : "ao concluir" },
  ];
  const detail: OperationFact[] = [
    { label: "Ganhos por viagem", value: formatMoney(money.tripCents), note: `${offer.trips} × ${formatMoney(money.perTrip)}` },
    ...(money.bonus ? [{ label: "Bônus da meta", value: money.bonusEarned ? formatMoney(money.bonusEarned) : "–", note: `${formatMoney(money.bonus)} em ${trips(campaign.bonusGoalTrips)}` }] : []),
    ...(goal ? [{ label: "Meta da operação", value: game.cents(offer.simCents), note: `de ${game.cents(goal)} no jogo${offer.simCents >= goal ? " ✓" : ""}` }] : []),
    ...(money.lost ? [{ label: "Não pago", value: formatMoney(money.lostCents), note: offer.goalMissed ? "Meta não atingida" : "Prazo vencido", tone: "warn" as const }] : []),
    ...(accepted && money.settled ? [{ label: "Já pago", value: formatMoney(money.settled) }] : []),
  ];
  return <OperationSheet testId="reward-operation-info-sheet" onClose={onClose}
    info={{ name: campaign.name, context: "Operação com pagamento", status, vehicle: `${operation.vehicleName}${offer.vehiclePlate ? ` · ${offer.vehiclePlate}` : ""}`, kind: operation.transport,
      ride: operation.vehicleId ? { id: operation.vehicleId, name: operation.vehicleName, kind: operation.transport, userId: offer.driverId, simulatorId: operation.simulatorId, companyId: operation.companyId, now: running } : null,
      person: { name: operation.driverName, photo: operation.driverPhoto, note: `${operation.companyName} · ${operation.simulatorLabel}`, viewerId: currentUser?.id, assetId: `management-avatar:${operation.companyId}:${offer.driverId}` },
      progress: { done: operation.completed, required: operation.required, percent: operation.progress, unit: "delivery" }, warn: status.tone === "overdue", facts }}
    actions={[{ id: "results", label: "Resultados da operação", icon: BarChart3, onClick: () => { onClose(); onResults(); } }, ...(onEdit ? [{ id: "edit", label: "Editar operação", icon: Pencil, onClick: () => { onClose(); onEdit(); } }] : [])]}>
    <h4 className="nk-sec">Ganhos</h4>
    <div className="nvu-opx-three"><OperationFacts rows={earnings} testId="reward-operation-earnings" /></div>
    <OperationFacts rows={detail} testId="reward-operation-trips" />
  </OperationSheet>;
}
