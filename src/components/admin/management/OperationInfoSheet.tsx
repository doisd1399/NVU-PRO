import React from "react";
import { ArrowLeftRight, MapPinned, Trash2, User } from "lucide-react";
import { useSessionStore } from "../../../context/AppContext";
import { describeOperationInfo } from "../../../lib/operationInfo";
import { shortName } from "../../../lib/partnerships";
import { formatHistoryMoney } from "../../../lib/tripMoneyPresentation";
import { summarizeTripMoney } from "../../../lib/tripMoneySummary";
import { OperationSheet, type OperationFact, type OperationSheetAction, type OperationTab } from "../../operations/OperationSheet";
import type { ManagementOperation } from "./ManagementOperationCard";

export type OperationInfoAction = "profile" | "trips" | "vehicle" | "cancel";

/**
 * "Informações da operação" e "Resultados" de um trabalho: motorista, veículo, viagens, prazo, ganhos e as quatro opções da gestão.
 * Todos os números vêm do registro do trabalho e das viagens confirmadas; a folha só apresenta.
 */
export function OperationInfoSheet({ id, operation, now, canManage, readOnly = false, own = false, trips, loading, tab, onTab, facts = [], context, children, onAction, onClose }: {
  id?: string;
  operation: ManagementOperation;
  now: number;
  /** Changing the vehicle and cancelling are company-manager actions. */
  canManage: boolean;
  /** Operation of another company (B2P): the card only informs, there is nothing to manage from here. */
  readOnly?: boolean;
  /** O próprio motorista: vê as viagens dele e não gerencia o trabalho. */
  own?: boolean;
  /** Viagens confirmadas deste trabalho; sem elas a folha não tem a face de resultados. */
  trips?: Record<string, unknown>[]; loading?: boolean; tab?: OperationTab; onTab?: (tab: OperationTab) => void;
  /** linhas a mais (pagamento por viagem…) */ facts?: OperationFact[]; context?: string; children?: React.ReactNode;
  onAction: (action: OperationInfoAction) => void;
  onClose: () => void;
}) {
  const { currentUser } = useSessionStore();
  const view = describeOperationInfo(operation, now), over = view.tone === "cancelled" || view.tone === "done";
  const blocked = !canManage ? "Somente administradores da empresa" : !view.editable ? "Trabalho encerrado" : undefined;
  const actions: OperationSheetAction[] = readOnly ? [] : [
    ...(own ? [] : [{ id: "profile", label: "Visualizar perfil", icon: User, onClick: () => onAction("profile") }]),
    { id: "trips", label: "Viagens da operação", icon: MapPinned, onClick: () => onAction("trips") },
    ...(own ? [] : [
      { id: "vehicle", label: "Trocar veículo", icon: ArrowLeftRight, enabled: !blocked, hint: blocked, onClick: () => onAction("vehicle") },
      { id: "cancel", label: "Cancelar trabalho", icon: Trash2, enabled: !blocked, hint: blocked, danger: true, onClick: () => onAction("cancel") },
    ]),
  ];
  const earned = trips?.length ? summarizeTripMoney(trips).filter(group => group.currencyStatus === "known" && group.value != null) : [];
  const rows: OperationFact[] = [
    { label: "Prazo", value: operation.deadline || "Não definido" },
    { label: over ? "Situação" : view.tone === "overdue" ? "Atraso" : "Restante", value: view.tone === "overdue" && operation.deadlineTimestamp ? lateBy(now - operation.deadlineTimestamp) : view.timeText, tone: view.timeWarning ? "warn" : undefined },
    ...(earned.length ? [{ label: "Ganhos no jogo", value: earned.map(group => formatHistoryMoney(group.value, group.currency, group.currencyStatus)).join(" · "), tone: "gain" as const }] : []),
    ...facts,
    ...(operation.showTrailer ? [{ label: "Reboque", value: operation.trailerName || "Nenhum", wide: Boolean(operation.trailerName) }] : []),
  ];
  return <OperationSheet id={id} onClose={onClose} tab={tab} onTab={onTab} actions={actions}
    info={{
      name: operation.name, context: context || operation.missionName || undefined, status: { label: view.statusLabel, tone: view.tone }, vehicle: operation.vehicleName, kind: operation.transport,
      ride: operation.vehicleId ? { id: operation.vehicleId, name: operation.vehicleName, kind: operation.transport, userId: operation.driverId, simulatorId: operation.simulatorId, companyId: operation.companyId, now: !over } : null,
      person: {
        name: operation.driverName, photo: operation.driverPhoto, viewerId: currentUser?.id, assetId: `management-avatar:${operation.companyId}:${operation.driverId}`,
        note: operation.partnership ? operation.partnership.role === "contractor" ? `Executada por ${shortName(operation.partnership.executorName)}` : `Contratada por ${shortName(operation.partnership.contractorName)}` : `${operation.companyName} · ${operation.simulatorLabel}`,
      },
      progress: { done: view.completed, required: view.required, percent: view.percent }, warn: view.tone === "overdue", facts: rows,
      note: operation.driverOutsideCompany ? { testId: "operation-orphan-note", text: "Este motorista não faz mais parte da empresa, mas o trabalho ficou aberto e mantém o veículo em uso. Cancele-o para encerrar. As viagens já registradas são preservadas." } : undefined,
    }}
    results={trips ? { trips, required: view.required, loading } : undefined}>{children}</OperationSheet>;
}
const lateBy = (ms: number) => { const m = Math.max(0, Math.floor(ms / 60_000)), d = Math.floor(m / 1440), h = Math.floor(m / 60) % 24; return `${d ? `${d}d · ` : ""}${h}h · ${m % 60}min`; };
