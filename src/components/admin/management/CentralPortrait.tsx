import React, { useContext, useId, useLayoutEffect, useRef } from "react";
import { ArrowRight, BellRing, CalendarDays, ChevronDown, ClipboardList, ClipboardPaste, Handshake, Headset, List, MapPinned, Pencil, UsersRound, Wallet, Warehouse } from "lucide-react";
import { AnimatedMetric } from "../../common/AnimatedMetric";
import { PremiumProgress } from "../../common/PremiumProgress";
import { WorkspacePageHiddenContext } from "../../common/workspacePageVisibility";
import type { ManagementAction } from "./ManagementDashboard";
import "./CentralPortrait.css";
import { afterFontsReady } from "../../../hooks/useLandscapeBodyHeight";
import { syncRouteStateAttrs } from "../../../lib/routeStateAttrs";
import { useDesktopLayout } from "../../../hooks/useLandscapeWorkspace";

/**
 * Central de gestão em pé (1.0.705): o layout aprovado, no tema do Painel do motorista.
 *
 * Estabilidade (o que as versões anteriores erravam):
 * - 1.0.707: ganhos e viagens aparecem direto no valor final, sem contagem nem esmaecer.
 * - Nenhuma medida depende da animação. Números contam por cima do valor final já reservado (AnimatedMetric), a barra
 *   cresce por transform (PremiumProgress) e o brilho dos cartões anda numa faixa de 1 px por transform.
 * - A contagem só começa com o total completo (metricsPending), não reinicia quando o Firebase reenvia o mesmo valor
 *   e, com um valor novo, parte do número que está na tela.
 * - A entrada roda uma vez por montagem. Voltar à página (Activity/RetainedPanel saem do display: none) não a repete.
 * - A moldura do resumo é desenhada no tamanho real do cartão, direto no DOM antes da pintura, sem render do React.
 */

type IconType = React.ComponentType<{ className?: string; size?: number; strokeWidth?: number; "aria-hidden"?: boolean | "true" }>;

function ShieldStar({ className }: { className?: string }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M12 2.6 4.4 5.4v6.1c0 4.9 3.2 8.4 7.6 9.9 4.4-1.5 7.6-5 7.6-9.9V5.4Z" />
    <path fill="currentColor" stroke="none" d="m12 7.4 1.37 2.78 3.07.45-2.22 2.16.52 3.06L12 14.4l-2.74 1.45.52-3.06-2.22-2.16 3.07-.45Z" />
  </svg>;
}

const wideActions: { id: ManagementAction; label: string; detail: string; icon: IconType }[] = [
  { id: "operations", label: "Operações", detail: "Visão geral", icon: List },
  { id: "activeJobs", label: "Trabalhos ativos", detail: "Em andamento", icon: ClipboardList },
];
const tileActions: { id: ManagementAction; label: string; hint: string; icon: IconType }[] = [
  { id: "assign", label: "Designar Trabalhos", hint: "Envie uma operação à equipe", icon: ClipboardPaste },
  { id: "teams", label: "Equipes", hint: "Motoristas e permissões", icon: UsersRound },
  { id: "hr", label: "Recursos Humanos", hint: "Candidatos e vagas", icon: Headset },
  { id: "fleet", label: "Frota", hint: "Veículos e reboques", icon: Warehouse },
  { id: "trips", label: "Viagens", hint: "Histórico da empresa", icon: MapPinned },
  { id: "partnerships", label: "Parcerias B2P", hint: "Ofertas entre empresas", icon: Handshake },
  { id: "rewards", label: "Carteira", hint: "Pagamentos dos motoristas", icon: Wallet },
  { id: "competitions", label: "Arena NVU", hint: "Desafios e eventos", icon: ShieldStar },
];

/** Contorno do cartão do resumo com a aba do período encaixada no canto (mesma forma do layout aprovado):
 * chanfro em cima à esquerda e embaixo à direita, aba com chanfro à esquerda e canto arredondado à direita. */
export function summaryFramePath(width: number, height: number, tabWidth: number, tabHeight: number): string {
  const w = Math.max(0, width), h = Math.max(0, height);
  const tab = Math.min(Math.max(tabWidth, 40), w - 40), top = Math.min(Math.max(tabHeight, 16), h - 40);
  const left = w - tab, r = 10, c = 16, k = 10, j = 8;
  const n = (value: number) => Math.round(value * 100) / 100;
  return [`M${n(c)} ${n(top)}`, `H${n(left - j)}`, `Q${n(left)} ${n(top)} ${n(left)} ${n(top - j)}`, `V${n(k)}`, `L${n(left + k)} 0`,
    `H${n(w - r)}`, `Q${n(w)} 0 ${n(w)} ${n(r)}`, `V${n(h - c)}`, `L${n(w - c)} ${n(h)}`, `H${n(r)}`, `Q0 ${n(h)} 0 ${n(h - r)}`, `V${n(top + c)}`, "Z"].join(" ");
}

function SummaryFrame() {
  const svgRef = useRef<SVGSVGElement>(null);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  // 1.0.709: a última medida sobrevive ao display: none da página retida; ao voltar com o mesmo tamanho nada é reescrito.
  const lastKey = useRef("");
  useLayoutEffect(() => {
    // A seção e a aba vêm do próprio SVG: as refs do pai só são ligadas depois deste efeito.
    const svg = svgRef.current, section = svg?.parentElement, tab = section?.querySelector<HTMLElement>(".nvu-cg-period");
    if (!svg || !section || !tab) return;
    const draw = () => {
      const w = section.offsetWidth, h = section.offsetHeight;
      if (!w || !h) return; // oculta (display: none): desenha quando aparecer
      const key = `${w}x${h}:${tab.offsetWidth}x${tab.offsetHeight}`;
      if (key === lastKey.current) return;
      lastKey.current = key;
      // Escrito direto no DOM: o ResizeObserver entrega antes da pintura, então o cartão nunca aparece sem moldura.
      svg.setAttribute("viewBox", `-1 -1 ${w} ${h}`);
      const d = summaryFramePath(w - 2, h - 2, tab.offsetWidth, tab.offsetHeight);
      svg.querySelectorAll("path").forEach(path => path.setAttribute("d", d));
    };
    // 1.0.709: sem medir dentro do commit (forçava um layout síncrono a cada abertura da Central). A primeira entrega
    // do ResizeObserver vem depois do layout e antes da pintura, então a moldura continua presente no primeiro quadro.
    if (typeof ResizeObserver === "undefined") { draw(); return; }
    const observer = new ResizeObserver(draw);
    observer.observe(section); observer.observe(tab);
    return () => observer.disconnect();
  }, []);
  return <svg ref={svgRef} className="nvu-cg-frame" aria-hidden="true" focusable="false" preserveAspectRatio="none">
    <defs>
      <linearGradient id={`${uid}-fill`} x1="0" y1=".14" x2="1" y2="1">
        <stop offset="0" className="nvu-cg-frame-stop-a" /><stop offset=".45" className="nvu-cg-frame-stop-b" /><stop offset="1" className="nvu-cg-frame-stop-c" />
      </linearGradient>
      <radialGradient id={`${uid}-sheen`} cx="0" cy=".14" r=".68">
        <stop offset="0" className="nvu-cg-frame-sheen" /><stop offset="1" className="nvu-cg-frame-sheen-end" />
      </radialGradient>
    </defs>
    <path className="nvu-cg-frame-halo" d="" />
    <path className="nvu-cg-frame-fill" d="" fill={`url(#${uid}-fill)`} />
    <path className="nvu-cg-frame-sheen-fill" d="" fill={`url(#${uid}-sheen)`} />
    <path className="nvu-cg-frame-line" d="" />
  </svg>;
}

/** Valor em uma linha: a fonte só diminui quando o valor final não cabe. Mede o valor final (a contagem fica por cima
 * dele), então o tamanho não muda durante a animação. */
function FitLine({ children, className }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLElement>(null);
  // 1.0.709: mede só quando a largura disponível ou o texto mudam. Antes o efeito rodava a cada render (sem deps),
  // zerava a fonte e lia scrollWidth — um layout forçado por valor em toda renderização da Central.
  const measured = useRef({ width: -1, text: null as string | null });
  const fitRef = useRef<(force?: boolean) => void>(() => undefined);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const fit = (force = false) => {
      const available = node.parentElement?.clientWidth || 0;
      const text = node.textContent;
      if (!available || (!force && available === measured.current.width && text === measured.current.text)) return;
      measured.current = { width: available, text };
      node.style.fontSize = "";
      const width = node.scrollWidth;
      if (width > available) node.style.fontSize = `${parseFloat(getComputedStyle(node).fontSize) * available / width}px`;
    };
    fitRef.current = fit;
    let disposed = false;
    afterFontsReady(() => { if (!disposed) fit(true); });
    // A primeira entrega do observador acontece após o layout e antes da pintura: o valor já aparece ajustado.
    if (typeof ResizeObserver === "undefined") { fit(); return () => { disposed = true; }; }
    const observer = new ResizeObserver(() => fit());
    if (node.parentElement) observer.observe(node.parentElement);
    return () => { disposed = true; observer.disconnect(); };
  }, []);
  // Valor novo (período, contagem): reajusta só se o texto realmente mudou.
  useLayoutEffect(() => {
    const node = ref.current;
    if (node && measured.current.text !== null && node.textContent !== measured.current.text) fitRef.current();
  });
  return <strong ref={ref} className={className}>{children}</strong>;
}

function Pending({ wide = false }: { wide?: boolean }) {
  return <span className="nvu-metric-value nvu-metric-pending" data-wide={wide ? "true" : undefined} role="status" aria-label="Carregando" />;
}

export function CentralPortrait({ periodLabel, periodDescription, onPeriod, earnings, tripCount, metricsPending, goal, onGoal,
  activeJobsCount, onAction, onIntent, partnershipAlert, hrPending, active,
}: {
  periodLabel: string; periodDescription: string; onPeriod: () => void; earnings: string[]; tripCount: number; metricsPending: boolean;
  goal: { amount: string; progress: number | null; loading: boolean; error: string; canEdit: boolean; onRetry?: () => void };
  onGoal: () => void; activeJobsCount: number; onAction: (value: ManagementAction) => void; onIntent?: (value: ManagementAction) => void;
  partnershipAlert?: { toAnswer: number; news: number; total: number; label: string }; hrPending: number; active: boolean;
}) {
  const id = useId(), desktop = useDesktopLayout();
  const rootRef = useRef<HTMLDivElement>(null);
  const hiddenAtMount = useContext(WorkspacePageHiddenContext);
  // Entrada uma vez por montagem; uma página pré-renderizada (montada oculta) já aparece pronta. A página retida sai e
  // volta do display: none (Activity), que remonta os efeitos e mudaria o contexto: o valor inicial fica guardado.
  const initialEnter = useRef(hiddenAtMount ? "done" : "run").current;
  const entered = useRef(hiddenAtMount);
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (entered.current) { root.dataset.cgEnter = "done"; return; }
    entered.current = true;
    root.dataset.cgEnter = "run";
    const timer = window.setTimeout(() => { root.dataset.cgEnter = "done"; }, 900);
    return () => { window.clearTimeout(timer); root.dataset.cgEnter = "done"; };
  }, []);
  // data-cg-active mudou: o estado da página ativa (lib/routeStateAttrs) é publicado antes da pintura.
  useLayoutEffect(() => { syncRouteStateAttrs(); }, [active]);
  const progress = goal.progress;
  const percentText = progress === null ? "" : `${progress.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
  const badge = (actionId: ManagementAction) => {
    if (actionId === "activeJobs" && activeJobsCount > 0) return <span className="nvu-cg-badge" aria-label={`${activeJobsCount} em andamento`}>{activeJobsCount > 99 ? "99+" : activeJobsCount}</span>;
    if (actionId === "hr" && hrPending > 0) return <span className="nvu-cg-badge" data-tone="warn" aria-label={`${hrPending} aguardando análise`}>{hrPending > 99 ? "99+" : hrPending}</span>;
    if (actionId === "partnerships" && partnershipAlert?.total) return <span className="nvu-cg-badge" data-tone={partnershipAlert.toAnswer ? "warn" : "info"} role="status" title={partnershipAlert.label}
      aria-label={`Parcerias B2P: ${partnershipAlert.label}`}><BellRing size={10} strokeWidth={2.4} aria-hidden="true" />{partnershipAlert.total > 9 ? "9+" : partnershipAlert.total}</span>;
    return null;
  };
  return <div ref={rootRef} className="nvu-cg" data-cg-enter={initialEnter} data-cg-active={active ? "true" : "false"}>
    <section className="nvu-cg-summary" aria-labelledby={`${id}-summary`}>
      <SummaryFrame />
      <div className="nvu-cg-summary-head">
        <h2 id={`${id}-summary`} className="nvu-cg-heading"><span>Resumo operacional</span><i className="nvu-cg-heading-rule" aria-hidden="true" /></h2>
        <button type="button" className="nvu-cg-period" onClick={onPeriod} aria-label={`Escolher período: ${periodLabel}`} title={periodDescription}>
          <CalendarDays size={16} strokeWidth={1.9} aria-hidden="true" /><span>{periodLabel}</span><ChevronDown size={15} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
      <div className="nvu-cg-summary-body" aria-busy={metricsPending}>
        <svg className="nvu-cg-curves" viewBox="0 0 260 150" fill="none" aria-hidden="true" focusable="false">
          <path d="M10 150 C110 110 140 10 262 -4" className="nvu-cg-curve-wide" /><path d="M40 150 C120 120 150 40 262 18" className="nvu-cg-curve-a" />
          <path d="M80 150 C150 118 170 60 262 40" className="nvu-cg-curve-b" /><path d="M120 150 C180 120 200 80 262 64" className="nvu-cg-curve-c" />
        </svg>
        <div className="nvu-cg-metrics">
          <div className="nvu-cg-metric nvu-cg-metric-money">
            <span>Ganhos do período</span>
            <div className="nvu-cg-values">{metricsPending ? <FitLine className="nvu-cg-value"><Pending wide /></FitLine>
              : earnings.map((amount, i) => <FitLine key={i} className="nvu-cg-value"><span className="nvu-cg-static-metric">{amount}</span></FitLine>)}</div>
          </div>
          <i className="nvu-cg-divider" aria-hidden="true" />
          <div className="nvu-cg-metric nvu-cg-metric-trips">
            <span>Viagens</span>
            <div className="nvu-cg-values"><FitLine className="nvu-cg-value">{metricsPending ? <Pending /> : <span className="nvu-cg-static-metric">{tripCount.toLocaleString("pt-BR")}</span>}</FitLine></div>
          </div>
        </div>
        <div className="nvu-cg-goal" aria-busy={goal.loading}>
          <div className="nvu-cg-goal-top"><span>Meta do período</span>{goal.canEdit && <button type="button" onClick={onGoal} disabled={goal.loading} aria-label="Ajustar meta financeira"><Pencil size={15} strokeWidth={1.9} aria-hidden="true" />Ajustar</button>}</div>
          <div className="nvu-cg-goal-values">
            <FitLine className="nvu-cg-goal-amount">{goal.loading ? "Carregando…" : goal.amount}</FitLine>
            {progress !== null && <span className="nvu-cg-goal-percent"><b><AnimatedMetric value={percentText} pace="wall" /></b> atingido</span>}
          </div>
          <div className="nvu-cg-progress" role="progressbar" aria-label="Meta financeira do período" aria-valuemin={0} aria-valuemax={100}
            aria-valuenow={progress === null ? undefined : Math.min(100, progress)} aria-valuetext={progress === null ? goal.amount : undefined}>
            <PremiumProgress percent={progress === null ? 0 : progress} />
          </div>
          {goal.error && <div className="nvu-cg-goal-feedback"><p role="status">{goal.error}</p>{goal.onRetry && <button type="button" onClick={goal.onRetry} disabled={goal.loading}>Atualizar meta</button>}</div>}
        </div>
      </div>
    </section>
    <section className="nvu-cg-actions" aria-labelledby={`${id}-actions`}>
      <h2 id={`${id}-actions`} className="nvu-cg-heading nvu-cg-heading-actions"><span>Gerenciar empresa</span><i className="nvu-cg-heading-rule" aria-hidden="true" /><i className="nvu-cg-slashes" aria-hidden="true"><b /><b /><b /></i></h2>
      <div className="nvu-cg-wide">
        {wideActions.map(({ id: actionId, label, detail, icon: Icon }) => <button type="button" key={actionId} className="nvu-cg-card nvu-cg-wide-card" data-action={actionId}
          onPointerDown={() => onIntent?.(actionId)} onClick={() => onAction(actionId)}>
          <span className="nvu-cg-glint" aria-hidden="true" />
          <span className="nvu-cg-icon"><Icon size={26} strokeWidth={1.7} aria-hidden="true" />{badge(actionId)}</span>
          <span className="nvu-cg-wide-copy"><span className="nvu-cg-label">{label}</span><small>{detail}</small></span>
          <span className="nvu-cg-go" aria-hidden="true"><ArrowRight size={17} strokeWidth={2} /></span>
        </button>)}
      </div>
      <div className="nvu-cg-grid">
        {tileActions.map(({ id: actionId, label, hint, icon: Icon }) => <button type="button" key={actionId} className="nvu-cg-card nvu-cg-tile" data-action={actionId}
          onPointerDown={() => onIntent?.(actionId)} onClick={() => onAction(actionId)}>
          <span className="nvu-cg-glint" aria-hidden="true" />
          <span className="nvu-cg-icon"><Icon className="nvu-cg-tile-svg" size={28} strokeWidth={1.6} aria-hidden="true" />{badge(actionId)}</span>
          <span className="nvu-cg-label">{label}</span>
          {desktop && <small className="nvu-cg-hint">{hint}</small>}
          <i className="nvu-cg-tile-accent" aria-hidden="true" />
        </button>)}
      </div>
    </section>
  </div>;
}
