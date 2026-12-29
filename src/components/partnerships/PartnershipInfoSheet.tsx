import React from "react";
import { BarChart3, Repeat } from "lucide-react";
import { useSessionStore } from "../../context/AppContext";
import { OperationSheet, type OperationFact } from "../operations/OperationSheet";
import type { OperationInfoTone } from "../../lib/operationInfo";
import { formatDays, formatPixMoney, remainingText, roleIn, shortName, type Partnership } from "../../lib/partnerships";

const toneOf = (p: Partnership, late: boolean): OperationInfoTone => p.status === "cancelled" ? "cancelled" : p.status === "completed" ? "done" : late ? "overdue" : p.status === "accepted" || p.status === "pending" ? "pending" : "active";
const LABEL: Record<string, string> = { active: "Em andamento", pending: "Não iniciado", overdue: "Atrasado", done: "Concluído", cancelled: "Cancelado" };

/**
 * "Informações da operação" da parceria: a MESMA folha da Central, do painel do motorista e do NVU Intelligence. O acordo (valor e pagamento) entra como linhas a mais.
 */
export function PartnershipInfoSheet({ p, me, driverPhoto, onResults, onRepeat, onClose }: { p: Partnership; me: string; driverPhoto?: string; onResults: () => void; onRepeat?: () => void; onClose: () => void }) {
  const { currentUser } = useSessionStore();
  const now = Date.now(), contractor = roleIn(p, me) === "contractor", s = p.settlement, pay = p.payment;
  const late = !["completed", "cancelled", "declined"].includes(p.status) && Boolean(p.deadlineMs) && p.deadlineMs <= now;
  const tone = toneOf(p, late), money = (cents: number) => formatPixMoney(cents);
  const percent = p.totalTrips ? Math.min(100, Math.round(p.progress / p.totalTrips * 100)) : 0;
  const person = p.driverName || "Motorista a designar", other = contractor ? `Executada por ${shortName(p.executorName)}` : `Contratada por ${shortName(p.contractorName)}`;
  const time = tone === "done" ? (s ? (s.late ? "Fora do prazo" : "No prazo") : "Operação encerrada") : tone === "cancelled" ? "Operação cancelada" : p.deadlineMs ? (remainingText(p.deadlineMs, now) || "Prazo vencido") : p.durationDays ? `${formatDays(p.durationDays)} após o aceite` : "Não definido";
  const facts: OperationFact[] = [
    { label: "Prazo", value: p.deadlineMs ? new Date(p.deadlineMs).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : p.durationDays ? formatDays(p.durationDays) : "Não definido" },
    { label: tone === "done" || tone === "cancelled" ? "Situação" : "Restante", value: time, tone: late ? "warn" : undefined },
    ...(p.agreedAmountCents ? [{ label: "Valor do acordo", value: money(p.agreedAmountCents) }] : []),
    ...(s?.goalMissed ? [{ label: "Pagamento", value: "Sem pagamento", note: "Meta de ganhos não atingida", tone: "warn" as const }]
      : s ? [{ label: contractor ? "A pagar" : "A receber", value: money(s.finalCents), tone: s.late ? "warn" as const : undefined,
        note: `${s.late ? `−${s.penaltyPercent}% fora do prazo · ` : ""}${pay?.status === "settled" ? "Liquidado" : pay?.status === "paid" ? "Pago · aguarda confirmação" : contractor ? "A pagar" : "A receber"}` }] : []),
    ...(contractor && p.payeePix && pay?.status !== "settled" ? [{ label: "Pix do recebedor", value: p.payeePix.key, wide: true }] : []),
    ...(p.trailerName || p.trailerRequirement ? [{ label: "Reboque", value: p.trailerName || p.trailerRequirement, wide: true }] : []),
  ];
  return <OperationSheet testId="partnership-info-sheet" onClose={onClose}
    info={{ name: p.operationName, context: "Parceria", status: { label: LABEL[tone], tone }, vehicle: p.vehicleName ? `${p.vehicleName}${p.vehiclePlate ? ` · ${p.vehiclePlate}` : ""}` : "Veículo a definir",
      person: { name: person, photo: driverPhoto, note: other, viewerId: currentUser?.id, assetId: p.driverId ? `partnership-driver:${p.driverId}` : undefined },
      progress: { done: p.progress, required: p.totalTrips, percent, unit: "delivery" }, warn: late, facts }}
    actions={[
      ...(p.progress > 0 || p.status === "completed" ? [{ id: "results", label: "Resultados", icon: BarChart3, onClick: () => { onClose(); onResults(); } }] : []),
      ...(onRepeat && contractor && ["completed", "declined", "cancelled"].includes(p.status) ? [{ id: "repeat", label: "Repetir oferta", icon: Repeat, onClick: () => { onClose(); onRepeat(); } }] : []),
    ]}>{p.conditions ? <p className="nvu-opx-note" role="note">{p.conditions}</p> : null}</OperationSheet>;
}
