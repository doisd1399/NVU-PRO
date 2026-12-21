import { HorizontalActions } from "../../common/HorizontalActions";
import { PremiumProgress } from "../../common/PremiumProgress";
import { useHorizontalLayout } from "../../../hooks/useLandscapeWorkspace";
import React, { useId, useLayoutEffect, useRef } from "react";
import { ArrowRight, Bell, ChevronRight, BellRing, CalendarDays, ChevronDown, ClipboardPaste, Handshake, Headset, Wallet, List, MapPinned, Pencil, Swords, Truck, UsersRound, Warehouse } from "lucide-react";
import "./ManagementDashboard.css";
import "../../../styles/HomeRota.css";
import { useVisibleListFit } from "../../../hooks/useVisibleListFit";
import { CentralPortrait } from "./CentralPortrait";
import { afterFontsReady } from "../../../hooks/useLandscapeBodyHeight";
import { usePressFeedback } from "../../../hooks/usePressFeedback";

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

/** Número da Central: o valor confirmado, direto, sem contagem nem transição. Enquanto a primeira carga completa não
 * chegou, um marcador discreto ocupa o lugar (nunca um zero provisório). */
function MetricValue({ value, pending = false }: { value: string; pending?: boolean }) {
  return pending ? <span className="nvu-metric-value nvu-metric-pending" role="status" aria-label="Carregando" />
    : <span className="nvu-metric-value">{value}</span>;
}

/** Keep a full currency amount on one line, also with large real totals. */
function FittedAmount({ children, pending = false }: { children: string; pending?: boolean }) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    let lastWidth = -1;
    const fit = (force = false) => {
      const parentWidth = node.parentElement?.clientWidth || 0;
      if (!parentWidth || (!force && lastWidth === parentWidth)) return;
      lastWidth = parentWidth;
      node.style.fontSize = "";
      node.style.removeProperty("--fitted-amount");
      // The metric reserves the final label with ::before even at zero.
      const width = node.firstElementChild?.getBoundingClientRect().width || 0;
      const available = node.clientWidth;
      if (width > available && available > 0) node.style.fontSize = `${parseFloat(getComputedStyle(node).fontSize) * available / width}px`;
      if (node.style.fontSize) node.style.setProperty("--fitted-amount", node.style.fontSize);
    };
    fit();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => fit()) : null;
    observer?.observe(node.parentElement!);
    let disposed = false;
    afterFontsReady(() => { if (!disposed) fit(true); });
    return () => { disposed = true; observer?.disconnect(); };
  }, [children, pending]);
  return <strong ref={ref}><MetricValue value={children} pending={pending} /></strong>;
}

export function ManagementDashboard({ periodLabel, periodDescription, onPeriod, earnings, tripCount, metricsPending = false,
  unread, onNotifications, goal, onGoal, activeJobsCount, onAction, onIntent, loading, refreshing, active = true, partnershipAlert, hrPending = 0,
}: {
  periodLabel: string; periodDescription: string; onPeriod: () => void;
  earnings: string[]; tripCount: number; /** Ganhos e viagens ainda sem a primeira carga completa. */ metricsPending?: boolean;
  unread?: number; onNotifications?: () => void;
  goal: { remaining?: string; amount: string; progress: number | null; loading: boolean; error: string; canEdit: boolean; onRetry?: () => void };
  onGoal: () => void; /** Quantidade na opção "Trabalhos ativos" (a lista agora é uma página própria). */ activeJobsCount: number;
  onAction: (value: ManagementAction) => void;
  /** Ao tocar (antes do clique): pré-carrega o código do destino para a página abrir sem tela de carregamento. */ onIntent?: (value: ManagementAction) => void;
  loading: boolean; refreshing: boolean; active?: boolean;
  /** Parcerias B2P: indicador do botão (oferta para responder, aceite, recusa, conclusão). Sem itens = sem indicador. */
  partnershipAlert?: { toAnswer: number; news: number; total: number; label: string };
  /** Recursos Humanos: candidaturas (e solicitações antigas) aguardando análise. Sem pendência = sem contador. */ hrPending?: number;
}) {
  const id = useId();
  const listRef = useRef<HTMLDivElement>(null);
  // Tema Rota só enquanto a Central de gestão está à vista (o painel fica retido ao trocar de aba).
  const horizontal = useHorizontalLayout() && !!onNotifications;
  useVisibleListFit(listRef, false);
  // Toque: resposta na hora (pressionado e "abrindo") em pé e deitado, também quando o destino ainda carrega.
  const rootRef = useRef<HTMLDivElement>(null);
  usePressFeedback(rootRef, active);
  // Em pé: o layout aprovado da 1.0.705 (CentralPortrait). Deitado continua o layout R2 abaixo.
  if (!horizontal) return <div ref={rootRef} className="nvu-central-dashboard" data-testid="management-dashboard" data-horizontal={false} data-cg="portrait">
    <CentralPortrait periodLabel={periodLabel} periodDescription={periodDescription} onPeriod={onPeriod} earnings={earnings} tripCount={tripCount}
      metricsPending={metricsPending} goal={goal} onGoal={onGoal} activeJobsCount={activeJobsCount} onAction={onAction} onIntent={onIntent}
      partnershipAlert={partnershipAlert} hrPending={hrPending} active={active} />
    {(loading || refreshing) && <p role="status" className="nvu-central-sync-status">Atualizando dados da empresa…</p>}
  </div>;
  return <div ref={rootRef} className="nvu-central-dashboard" data-testid="management-dashboard" data-horizontal={horizontal}>
    <section className="nvu-central-section nvu-central-summary" aria-labelledby={`${id}-summary`}>
      <div className="nvu-central-section-heading nvu-central-summary-heading">
        <h2 id={`${id}-summary`}>Resumo operacional</h2>
        <button type="button" className="nvu-central-period" onClick={onPeriod} aria-label={`Escolher período: ${periodLabel}`} title={periodDescription}>
          <CalendarDays size={17} strokeWidth={1.8} /><span>{periodLabel}</span><ChevronDown size={16} />
        </button>
      </div>
      <div id={`${id}-summary-body`} className="nvu-central-summary-body" aria-busy={metricsPending}>
        <div className="nvu-central-financial-metrics">
          <div><span>Ganhos do período</span><div className="nvu-central-earnings">{metricsPending ? <FittedAmount pending>{""}</FittedAmount> : earnings.map((amount, i) => <FittedAmount key={i}>{amount}</FittedAmount>)}</div></div>
          <div><span>Viagens</span><strong className="nvu-central-trip-count"><MetricValue value={tripCount.toLocaleString("pt-BR")} pending={metricsPending} /></strong></div>
        </div>
        <div className="nvu-central-goal" aria-busy={goal.loading}>
          <div className="nvu-central-goal-top"><span>Meta do período</span>{goal.canEdit && <button type="button" onClick={onGoal} disabled={goal.loading} aria-label="Ajustar meta financeira"><Pencil size={16} strokeWidth={1.7} />Ajustar</button>}</div>
          <div className="nvu-central-goal-values"><FittedAmount>{goal.loading ? "Carregando…" : goal.amount}</FittedAmount>{goal.progress !== null && <span><MetricValue value={`${goal.progress.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% atingido`} /></span>}</div>
          <div className="nvu-central-progress" role="progressbar" aria-label="Meta financeira do período" aria-valuemin={0} aria-valuemax={100} aria-valuenow={goal.progress === null ? undefined : Math.min(100, goal.progress)} aria-valuetext={goal.progress === null ? goal.amount : undefined}>
            <PremiumProgress percent={goal.progress === null ? 0 : goal.progress} />
          </div>
          {horizontal && goal.remaining && <p className="a3-balance">Faltam {goal.remaining} para atingir a meta</p>}
          {goal.error && <div className="nvu-central-goal-feedback"><p className="nvu-central-goal-error" role="status">{goal.error}</p>{goal.onRetry && <button type="button" onClick={goal.onRetry} disabled={goal.loading}>Atualizar meta</button>}</div>}
        </div>
      </div>
    </section>
    {horizontal ? <>
      <section className="a3-tracking">
        <h2 className="a3-caption">Acompanhamento</h2>
        {actions.filter(a => a.id === "activeJobs" || a.id === "hr").map(({id, label, icon: Icon}) =>
          <button type="button" key={id} data-action={id} onPointerDown={() => onIntent?.(id)} onClick={() => onAction(id)}>
            <Icon/>{label}<b data-tone={id}>{id === "hr" ? hrPending : activeJobsCount}</b><ChevronRight/>
          </button>)}
        <button type="button" data-action="notifications" onClick={onNotifications}>
          <Bell/>Notificações<b data-tone="notifications">{unread}</b><ChevronRight/>
        </button>
      </section>
      <HorizontalActions>
        {["operations","assign","trips","teams","fleet","partnerships","rewards","competitions"].map(key => {
          const {id, label, icon: Icon} = actions.find(item => item.id === key)!;
          return <button type="button" key={id} data-action={id} onPointerDown={() => onIntent?.(id)} onClick={() => onAction(id)}>
            <Icon/><span>{label}</span>
            {id === "partnerships" && !!partnershipAlert?.total &&
              <em title={partnershipAlert.label} aria-label={partnershipAlert.label}>{partnershipAlert.total}</em>}
          </button>;
        })}
      </HorizontalActions>
    </> : <section className="nvu-central-section nvu-central-actions" aria-labelledby={`${id}-actions`}>
      <div className="nvu-central-section-heading"><h2 id={`${id}-actions`}>Gerenciar empresa</h2></div>
      <div ref={listRef} id={`${id}-actions-body`} className="nvu-central-action-list">
        {actions.map(({ id: actionId, label, icon: Icon }) => <button type="button" key={actionId} className="nvu-central-action" data-action={actionId} onPointerDown={() => onIntent?.(actionId)} onClick={() => onAction(actionId)}>
          <Icon className="nvu-central-action-icon" size={24} strokeWidth={1.7} aria-hidden="true" /><span>{label}</span>{actionId === "hr" && hrPending > 0 ? <span className="nvu-central-count nvu-central-count-warn" aria-label={`${hrPending} aguardando análise`}>{hrPending > 99 ? "99+" : hrPending}</span> : null}{actionId === "activeJobs" && activeJobsCount > 0 ? <span className="nvu-central-count" aria-label={`${activeJobsCount} em andamento`}>{activeJobsCount}</span> : null}{actionId === "partnerships" && partnershipAlert?.total ? <span className="nvu-central-action-alert" data-tone={partnershipAlert.toAnswer ? "warn" : "info"} role="status" title={partnershipAlert.label}
            aria-label={`Parcerias B2P: ${partnershipAlert.label}`}><BellRing size={13} strokeWidth={2.2} aria-hidden="true" /><b>{partnershipAlert.total > 9 ? "9+" : partnershipAlert.total}</b></span> : null}<span className="nvu-central-action-arrow"><ArrowRight size={20} strokeWidth={1.8} /></span>
        </button>)}
      </div>
    </section>}
    {(loading || refreshing) && <p role="status" className="nvu-central-sync-status">Atualizando dados da empresa…</p>}
  </div>;
}
