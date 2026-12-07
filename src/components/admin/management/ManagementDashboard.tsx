import React, { useId, useLayoutEffect, useRef } from "react";
import { ArrowRight, BellRing, CalendarDays, ChevronDown, ClipboardPaste, Handshake, Headset, Wallet, List, MapPinned, Pencil, Swords, Truck, UsersRound, Warehouse } from "lucide-react";
import "./ManagementDashboard.css";
import "../../../styles/HomeRota.css";
import { useRotaHome, useVisibleListFit } from "../../../hooks/useRotaHome";

export type ManagementAction = "operations" | "assign" | "activeJobs" | "teams" | "hr" | "fleet" | "trips" | "partnerships" | "rewards" | "competitions";
const actions = [
  { id: "operations", label: "Operações", icon: List },
  { id: "assign", label: "Designar Trabalhos", icon: ClipboardPaste },
  { id: "activeJobs", label: "Trabalhos ativos", icon: Truck },
  { id: "teams", label: "Equipes", icon: UsersRound },
  { id: "hr", label: "Recursos Humanos", icon: Headset },
  { id: "fleet", label: "Frota", icon: Warehouse },
  { id: "trips", label: "Viagens", icon: MapPinned },
  { id: "partnerships", label: "Parcerias B2P", icon: Handshake },
  { id: "rewards", label: "Carteira", icon: Wallet },
  { id: "competitions", label: "Arena NVU", icon: Swords },
] as const;

/** Keep a full currency amount on one line, also with large real totals. */
function FittedAmount({ children }: { children: string }) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const fit = () => {
      node.style.fontSize = "";
      const range = document.createRange(); range.selectNodeContents(node);
      const width = range.getBoundingClientRect().width;
      const available = node.clientWidth;
      if (width > available && available > 0) node.style.fontSize = `${parseFloat(getComputedStyle(node).fontSize) * available / width}px`;
    };
    fit();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(fit) : null;
    observer?.observe(node.parentElement!);
    let disposed = false;
    document.fonts?.ready.then(() => { if (!disposed) fit(); });
    return () => { disposed = true; observer?.disconnect(); };
  }, [children]);
  return <strong ref={ref}>{children}</strong>;
}

export function ManagementDashboard({ periodLabel, periodDescription, onPeriod, earnings, tripCount,
  goal, onGoal, activeJobsCount, onAction, loading, refreshing, active = true, partnershipAlert, hrPending = 0,
}: {
  periodLabel: string; periodDescription: string; onPeriod: () => void;
  earnings: string[]; tripCount: number;
  goal: { amount: string; progress: number | null; loading: boolean; error: string; canEdit: boolean; onRetry?: () => void };
  onGoal: () => void; /** Quantidade na opção "Trabalhos ativos" (a lista agora é uma página própria). */ activeJobsCount: number;
  onAction: (value: ManagementAction) => void; loading: boolean; refreshing: boolean; active?: boolean;
  /** Parcerias B2P: indicador do botão (oferta para responder, aceite, recusa, conclusão). Sem itens = sem indicador. */
  partnershipAlert?: { toAnswer: number; news: number; total: number; label: string };
  /** Recursos Humanos: candidaturas (e solicitações antigas) aguardando análise. Sem pendência = sem contador. */ hrPending?: number;
}) {
  const id = useId();
  const listRef = useRef<HTMLDivElement>(null);
  // Tema Rota só enquanto a Central de gestão está à vista (o painel fica retido ao trocar de aba).
  useRotaHome(active);
  useVisibleListFit(listRef, active);
  return <div className="nvu-central-dashboard" data-testid="management-dashboard">
    <section className="nvu-central-section nvu-central-summary" aria-labelledby={`${id}-summary`}>
      <div className="nvu-central-section-heading nvu-central-summary-heading">
        <h2 id={`${id}-summary`}>Resumo operacional</h2>
        <button type="button" className="nvu-central-period" onClick={onPeriod} aria-label={`Escolher período: ${periodLabel}`} title={periodDescription}>
          <CalendarDays size={17} strokeWidth={1.8} /><span>{periodLabel}</span><ChevronDown size={16} />
        </button>
      </div>
      <div id={`${id}-summary-body`} className="nvu-central-summary-body">
        <div className="nvu-central-financial-metrics">
          <div><span>Ganhos do período</span><div className="nvu-central-earnings">{earnings.map((amount, i) => <FittedAmount key={i}>{amount}</FittedAmount>)}</div></div>
          <div><span>Viagens</span><strong className="nvu-central-trip-count">{tripCount}</strong></div>
        </div>
        <div className="nvu-central-goal" aria-busy={goal.loading}>
          <div className="nvu-central-goal-top"><span>Meta do período</span>{goal.canEdit && <button type="button" onClick={onGoal} disabled={goal.loading} aria-label="Ajustar meta financeira"><Pencil size={16} strokeWidth={1.7} />Ajustar</button>}</div>
          <div className="nvu-central-goal-values"><FittedAmount>{goal.loading ? "Carregando…" : goal.amount}</FittedAmount>{goal.progress !== null && <span>{goal.progress.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% atingido</span>}</div>
          <div className="nvu-central-progress" role="progressbar" aria-label="Meta financeira do período" aria-valuemin={0} aria-valuemax={100} aria-valuenow={goal.progress === null ? undefined : Math.min(100, goal.progress)} aria-valuetext={goal.progress === null ? goal.amount : undefined}>
            <span style={{ width: `${goal.progress === null ? 0 : Math.min(100, Math.max(0, goal.progress))}%` }} />
          </div>
          {goal.error && <div className="nvu-central-goal-feedback"><p className="nvu-central-goal-error" role="status">{goal.error}</p>{goal.onRetry && <button type="button" onClick={goal.onRetry} disabled={goal.loading}>Atualizar meta</button>}</div>}
        </div>
      </div>
    </section>
    <section className="nvu-central-section nvu-central-actions" aria-labelledby={`${id}-actions`}>
      <div className="nvu-central-section-heading"><h2 id={`${id}-actions`}>Gerenciar empresa</h2></div>
      <div ref={listRef} id={`${id}-actions-body`} className="nvu-central-action-list">
        {actions.map(({ id: actionId, label, icon: Icon }) => <button type="button" key={actionId} className="nvu-central-action" onClick={() => onAction(actionId)}>
          <Icon className="nvu-central-action-icon" size={24} strokeWidth={1.7} aria-hidden="true" /><span>{label}</span>{actionId === "hr" && hrPending > 0 ? <span className="nvu-central-count nvu-central-count-warn" aria-label={`${hrPending} aguardando análise`}>{hrPending > 99 ? "99+" : hrPending}</span> : null}{actionId === "activeJobs" && activeJobsCount > 0 ? <span className="nvu-central-count" aria-label={`${activeJobsCount} em andamento`}>{activeJobsCount}</span> : null}{actionId === "partnerships" && partnershipAlert?.total ? <span className="nvu-central-action-alert" data-tone={partnershipAlert.toAnswer ? "warn" : "info"} role="status" title={partnershipAlert.label}
            aria-label={`Parcerias B2P: ${partnershipAlert.label}`}><BellRing size={13} strokeWidth={2.2} aria-hidden="true" /><b>{partnershipAlert.total > 9 ? "9+" : partnershipAlert.total}</b></span> : null}<span className="nvu-central-action-arrow"><ArrowRight size={20} strokeWidth={1.8} /></span>
        </button>)}
      </div>
    </section>
    {(loading || refreshing) && <p role="status" className="nvu-central-sync-status">Atualizando dados da empresa…</p>}
  </div>;
}
