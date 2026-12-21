import React from "react";
import { BarChart3, Pencil } from "lucide-react";
import { useSessionStore } from "../../context/AppContext";
import { useGameCurrency } from "../../hooks/useGameCurrency";
import { StableImage } from "../common/StableImage";
import { ManagementDialog } from "../admin/management/ManagementDialog";
import type { ManagementOperation } from "../admin/management/ManagementOperationCard";
import { formatMoney } from "../../lib/partnerships";
import { goalOf, termText, type RewardCampaign, type RewardOffer } from "../../lib/rewards";
import { rewardOfferEarnings, type RewardOperationStatus } from "../../lib/rewardOperation";
import "../admin/management/OperationInfoSheet.css";

/**
 * 1.0.712 — "Informações da operação" da Carteira para UM motorista: o MESMO desenho da folha da Central e de Parcerias (motorista,
 * operação e situação, lista compacta, barra e ações), com os ganhos só desse motorista: valor por viagem, ganho atual, total ao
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
  return <ManagementDialog title="Informações da operação" variant="sheet" onClose={onClose}>
    <div className="nvu-op-sheet-body" data-testid="reward-operation-info-sheet">
      <div className="nvu-op-sheet-col">
      <div className="nvu-op-sheet-driver">
        <StableImage src={operation.driverPhoto} persistentViewerId={currentUser?.id} persistentAssetId={`management-avatar:${operation.companyId}:${offer.driverId}`} alt={`Foto de ${operation.driverName}`}
          wrapperClassName="nvu-op-sheet-photo" className="object-cover" referrerPolicy="no-referrer" fallback={<span>{operation.driverName.slice(0, 2).toUpperCase()}</span>} />
        <div><strong>{operation.driverName}</strong><span>{operation.companyName} · {operation.simulatorLabel}</span></div>
      </div>
      <div className="nvu-op-sheet-operation">
        <strong>{campaign.name}</strong>
        <span className="nvu-op-sheet-status" data-tone={status.tone}><i aria-hidden="true" />{status.label}</span>
      </div>
      <dl className="nvu-op-sheet-list">
        {campaign.contractName && campaign.contractName !== campaign.name ? <div><dt>Operação cadastrada</dt><dd>{campaign.contractName}</dd></div> : null}
        <div><dt>Veículo</dt><dd>{operation.vehicleName}{offer.vehiclePlate ? <small>{offer.vehiclePlate}</small> : null}</dd></div>
        {operation.showTrailer ? <div><dt>Reboque</dt><dd className="nvu-op-sheet-trailer">{operation.trailerName}</dd></div> : null}
        <div><dt>Entregas</dt><dd>{operation.required ? `${operation.completed} de ${operation.required}` : `${operation.completed}`} {(operation.required || operation.completed) === 1 ? "entrega" : "entregas"}
          <small>{operation.required ? `${operation.remaining} ${operation.remaining === 1 ? "restante" : "restantes"} · ` : ""}{operation.progress}%</small></dd></div>
        <div><dt>Prazo</dt><dd>{termText(campaign)}{operation.deadlineTimestamp ? <small>até {operation.deadline}</small> : null}</dd></div>
        <div><dt>{running ? "Restante" : "Situação"}</dt><dd data-warning={status.tone === "overdue" || undefined}>{operation.timeRemaining}</dd></div>
      </dl>
      <div className="nvu-central-progress nvu-op-sheet-bar" role="progressbar" aria-label="Progresso da operação" aria-valuemin={0} aria-valuemax={100} aria-valuenow={operation.progress}><span style={{ width: `${operation.progress}%` }} /></div>

      </div>
      <div className="nvu-op-sheet-col">
      <h3 className="nvu-op-sheet-heading">Ganhos</h3>
      <div className="nvu-op-sheet-earnings" data-testid="reward-operation-earnings">
        <div><small>Por viagem</small><b>{formatMoney(money.perTrip)}</b></div>
        <div><small>Ganho atual</small><b data-tone={money.lost ? undefined : "pos"}>{formatMoney(money.current)}</b><em>{trips(offer.trips)}</em></div>
        <div><small>Total da operação</small><b>{formatMoney(money.total)}</b><em>{operation.required ? `em ${trips(operation.required)}` : "ao concluir"}</em></div>
      </div>
      <dl className="nvu-op-sheet-list" data-testid="reward-operation-trips">
        <div><dt>Ganhos por viagem</dt><dd>{formatMoney(money.tripCents)}<small>{offer.trips} × {formatMoney(money.perTrip)}</small></dd></div>
        {money.bonus ? <div><dt>Bônus da meta</dt><dd>{money.bonusEarned ? formatMoney(money.bonusEarned) : "—"}<small>{formatMoney(money.bonus)} em {trips(campaign.bonusGoalTrips)}</small></dd></div> : null}
        {goal ? <div><dt>Meta da operação</dt><dd>{game.cents(offer.simCents)}<small>de {game.cents(goal)} no jogo{offer.simCents >= goal ? " ✓" : ""}</small></dd></div> : null}
        {money.lost ? <div><dt>Não pago</dt><dd data-warning="true">{formatMoney(money.lostCents)}<small>{offer.goalMissed ? "Meta não atingida" : "Prazo vencido"}</small></dd></div> : null}
        {accepted && money.settled ? <div><dt>Já pago</dt><dd>{formatMoney(money.settled)}</dd></div> : null}
      </dl>

      <div className="nvu-op-sheet-actions">
        <button type="button" className="nvu-op-sheet-action" data-action="results" onClick={() => { onClose(); onResults(); }}><BarChart3 className="nvu-op-sheet-action-icon" size={20} strokeWidth={1.7} aria-hidden="true" /><span>Resultados da operação</span></button>
        {onEdit ? <button type="button" className="nvu-op-sheet-action" data-action="edit" onClick={() => { onClose(); onEdit(); }}><Pencil className="nvu-op-sheet-action-icon" size={20} strokeWidth={1.7} aria-hidden="true" /><span>Editar operação</span></button> : null}
      </div>
      </div>
    </div>
  </ManagementDialog>;
}
