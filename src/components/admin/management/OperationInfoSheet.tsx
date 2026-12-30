import React from "react";
import { ArrowLeftRight, MapPinned, Trash2, User } from "lucide-react";
import { useSessionStore } from "../../../context/AppContext";
import { describeOperationInfo } from "../../../lib/operationInfo";
import { shortName } from "../../../lib/partnerships";
import { formatHistoryMoney } from "../../../lib/tripMoneyPresentation";
import { summarizeTripMoney } from "../../../lib/tripMoneySummary";
import { OperationConclusion, OperationOptions } from "../../operations/OperationFaces";
import type { OperationTiming } from "../../../lib/operationTiming";
import { OperationActionsGrid, OperationFacts, OperationSheet, type OperationFace, type OperationFact, type OperationSheetAction, type OperationTab } from "../../operations/OperationSheet";
import { RideShot, type RideInfo } from "../../intelligence/hub/Ride";
import type { ManagementOperation } from "./ManagementOperationCard";

export type OperationInfoAction = "profile" | "trips" | "vehicle" | "cancel";

/**
 * "Informações da operação" e "Resultados" de um trabalho: motorista, veículo, viagens, prazo, ganhos e as quatro opções da gestão.
 * Todos os números vêm do registro do trabalho e das viagens confirmadas; a folha só apresenta.
 */
export function OperationInfoSheet({ id, operation, now, canManage, readOnly = false, own = false, trips, loading, tab, onTab, facts = [], context, timing, known = false, children, onAction, onClose }: {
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
  /** início, prazo e conclusão do trabalho */ timing?: OperationTiming;
  /** a página que abriu já mostra as informações: a folha traz só as opções */ known?: boolean;
  onAction: (action: OperationInfoAction) => void;
  onClose: () => void;
}) {
  const { currentUser } = useSessionStore();
  const view = describeOperationInfo(operation, now), over = view.tone === "cancelled" || view.tone === "done";
  const blocked = !canManage ? "Somente administradores da empresa" : !view.editable ? "Trabalho encerrado" : undefined;
  const actions: OperationSheetAction[] = readOnly ? [] : [
    ...(own ? [] : [{ id: "profile", label: "Visualizar perfil", detail: `${operation.companyName} · ${operation.simulatorLabel}`, icon: User, onClick: () => onAction("profile") }]),
    { id: "trips", label: "Viagens da operação", detail: view.required ? `${view.completed} de ${view.required} feitas` : `${view.completed} feitas`, icon: MapPinned, onClick: () => onAction("trips") },
    ...(own ? [] : [
      { id: "vehicle", label: "Trocar veículo", detail: [operation.vehicleName, operation.showTrailer && operation.trailerName].filter(Boolean).join(" · "), icon: ArrowLeftRight, enabled: !blocked, hint: blocked, onClick: () => onAction("vehicle") },
      { id: "cancel", label: "Cancelar trabalho", detail: "As viagens já registradas são mantidas.", icon: Trash2, enabled: !blocked, hint: blocked, danger: true, onClick: () => onAction("cancel") },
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
  const ride = operation.vehicleId ? { id: operation.vehicleId, name: operation.vehicleName, kind: operation.transport, userId: operation.driverId, simulatorId: operation.simulatorId, companyId: operation.companyId, now: !over } : null;
  const person = { name: operation.driverName, photo: operation.driverPhoto, viewerId: currentUser?.id, assetId: `management-avatar:${operation.companyId}:${operation.driverId}` };
  // Trabalho concluído: a primeira face conta como ele terminou. Quem já vê as informações na página recebe só as opções.
  const done = view.tone === "done" && !!timing;
  const face: OperationFace | null | undefined = known ? (own ? null : { title: "Opções da operação", tab: "Opções", body: <OperationOptions actions={actions} person={person} ride={ride} facts={facts}>{children}</OperationOptions> })
    : done ? { title: "Conclusão da operação", tab: "Conclusão", body: <><OperationConclusion timing={timing!} now={now} facts={<div className="nvu-end-facts"><OperationHeadline operation={operation} context={context} ride={ride} />
        <OperationFacts rows={[{ label: "Viagens", value: view.required ? `${view.completed} de ${view.required}` : view.completed }, ...rows.filter((f) => f.label !== "Prazo" && f.label !== "Situação")]} /></div>} />{children}<OperationActionsGrid actions={actions.filter((a) => a.enabled !== false)} /></> } : undefined;
  return <OperationSheet id={id} onClose={onClose} tab={tab} onTab={onTab} actions={actions} face={face}
    info={{
      name: operation.name, context: context || operation.missionName || undefined, status: { label: view.statusLabel, tone: view.tone }, vehicle: operation.vehicleName, kind: operation.transport,
      ride,
      person: {
        ...person,
        note: operation.partnership ? operation.partnership.role === "contractor" ? `Executada por ${shortName(operation.partnership.executorName)}` : `Contratada por ${shortName(operation.partnership.contractorName)}` : `${operation.companyName} · ${operation.simulatorLabel}`,
      },
      progress: { done: view.completed, required: view.required, percent: view.percent }, warn: view.tone === "overdue", facts: rows,
      note: operation.driverOutsideCompany ? { testId: "operation-orphan-note", text: "Este motorista não faz mais parte da empresa, mas o trabalho ficou aberto e mantém o veículo em uso. Cancele-o para encerrar. As viagens já registradas são preservadas." } : undefined,
    }}
    results={trips ? { trips, required: view.required, loading, timing, now, onTrips: readOnly ? undefined : () => onAction("trips") } : undefined}>{children}</OperationSheet>;
}
/** O que foi feito e com qual veículo, em uma linha. */
const OperationHeadline = ({ operation, context, ride }: { operation: ManagementOperation; context?: string; ride: RideInfo | null }) => <div className="nvu-opx-hero"><RideShot ride={ride} kind={operation.transport} scale={1} /><div className="nk-grow">{(context || operation.missionName) && <small>{context || operation.missionName}</small>}<h3 className="nk-h">{operation.name}</h3><small>{operation.vehicleName}</small><small>{operation.driverName}</small></div></div>;
const lateBy = (ms: number) => { const m = Math.max(0, Math.floor(ms / 60_000)), d = Math.floor(m / 1440), h = Math.floor(m / 60) % 24; return `${d ? `${d}d · ` : ""}${h}h · ${m % 60}min`; };
