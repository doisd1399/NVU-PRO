import "../StartWork.css";
import { PageBack } from "../common/BackStep";
import { HorizontalActions } from "../common/HorizontalActions";
import { CachedImage } from "../common/CachedImage";
import { PremiumProgress } from "../common/PremiumProgress";
import { AnimatedMetric } from "../common/AnimatedMetric";
import React, { useState } from "react";
import { ArrowLeft, ArrowRight, Briefcase, CheckCircle2, ChevronDown, ChevronRight, ClipboardList, Clock, History, KeyRound, Package, Route, Swords, Trophy, Truck, UserRound, Wallet } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useSessionStore } from "../../context/AppContext";
import { useDriverRewards } from "../../hooks/useRewards";
import { formatMoney } from "../../lib/partnerships";
import { DiscreetDisclosure } from "../common/DiscreetDisclosure";
import { DriverStatusRow } from "./DriverStatusRow";
import { AchievementsSection } from "../achievements/AchievementsPanel";
import type { CompanyProfile, Contract, Job } from "../../context/AppContext";
import { resolveOperationContract } from "../../lib/operationResultSummary";
import { deriveCurrentOperationProgress } from "../../lib/currentOperation";
import { useVisibleListFit } from "../../hooks/useVisibleListFit";
import { useDesktopLayout, useLandscapeWorkspace } from "../../hooks/useLandscapeWorkspace";
import { DriverOperationalPanel } from "./DriverOperationalPanel";
import type { OperationalAccess } from "./DriverOperationalPanel";
import "../../styles/HomeRota.css";

export type IdleView = "menu" | "works" | "history" | "achievements";
type IdleMenuItem = { id: string; label: string; icon: LucideIcon; hint?: string; badge?: string | number; soon?: boolean; disabled?: boolean; onSelect?: () => void };

/**
 * Painel do motorista sem operação: status no topo e uma lista de opções (mesmo desenho da Central de gestão).
 * "Ver Trabalhos" e "Histórico de operações" abrem a própria tela dentro do painel, com botão de voltar.
 */
export function DriverIdlePanel({ horizontal = false, online, suspended, onAvailabilityChange, onProfile, onWallet, onCompetitions, current = null, onCurrent, workJobIds = [], works, history, defaultView = "menu", children }: {
  online: boolean;
  suspended: boolean;
  onAvailabilityChange: (online: boolean) => void;
  onProfile: () => void;
  /** Abre a página Carteira (ofertas, recebimentos e histórico de ganhos). */
  onWallet: () => void;
  /** Abre a Arena NVU (desafios, eventos e histórico). Sem o atalho, o item não aparece. */
  onCompetitions?: () => void;
  /** Trabalho em andamento (se houver): a opção "Trabalho atual" abre a tela da operação. */
  horizontal?: boolean;
  current?: { name: string; progress?: string; vehicleName?: string; photo?: string | null;
    done?: number; total?: number; remaining?: string } | null;
  onCurrent?: () => void;
  /** Trabalhos recebidos (ids) — conta quantos têm oferta de pagamento nova. */
  workJobIds?: string[];
  works: React.ReactNode;
  history: React.ReactNode;
  defaultView?: IdleView;
  /** Janelas e avisos que ficam sempre montados (resultado da operação, suspensão, condições do trabalho). */
  children?: React.ReactNode;
}) {
  const [view, setView] = useState<IdleView>(defaultView);
  const { currentUser } = useSessionStore();
  const { offers } = useDriverRewards(currentUser?.id);
  const worksCount = workJobIds.length, worksNew = offers.filter(offer => offer.status === "pending" && offer.jobId && workJobIds.includes(offer.jobId)).length;
  const id = React.useId();
  const listRef = React.useRef<HTMLDivElement>(null);
  // Em pé (2026-12) o menu é o Painel operacional em cartões (DriverOperationalPanel), sem rolagem interna; a lista com rolagem
  // continua no celular deitado e nas janelas largas, onde o layout não mudou.
  const landscape = useLandscapeWorkspace(), desktop = useDesktopLayout();
  const cards = !horizontal && !landscape;
  // Tema Rota só no menu do painel; as telas internas (Trabalhos, Histórico, Conquistas) ficam como estão.
  useVisibleListFit(listRef, view === "menu" && !horizontal && !cards);
  // Celular deitado (1.0.682): as telas internas rolam dentro da coluna da direita, com a mesma barra visível da lista.
  const viewRef = React.useRef<HTMLDivElement>(null);
  useVisibleListFit(viewRef, view !== "menu", { compactOnly: true });
  const items: IdleMenuItem[] = [
    { id: "current", label: "Trabalho atual", icon: Truck, hint: current ? [current.name, current.progress].filter(Boolean).join(" · ") : "Nenhum em andamento", disabled: !current, onSelect: onCurrent },
    { id: "works", label: "Ver Trabalhos", icon: Briefcase, badge: worksNew > 0 ? `${worksNew} ${worksNew === 1 ? "nova" : "novas"}` : worksCount || undefined, onSelect: () => setView("works") },
    { id: "history", label: "Histórico de operações", icon: History, onSelect: () => setView("history") },
    { id: "wallet", label: "Carteira", icon: Wallet, onSelect: onWallet },
    ...(onCompetitions ? [{ id: "competitions", label: "Arena NVU", icon: Swords, hint: "Desafios, eventos e histórico", onSelect: onCompetitions }] : []),
    { id: "profile", label: "Perfil", icon: UserRound, onSelect: onProfile },
    { id: "achievements", label: "Conquistas", icon: Trophy, hint: "Metas do dia, da semana e do mês", onSelect: () => setView("achievements") },
  ];
  if (horizontal && view === "menu") {
    const total = current?.total || 0, done = current?.done || 0;
    const percent = total > 0 ? Math.min(100, Math.round(done / total * 100)) : null;
    const left = Math.max(0, total - done);
    return <section className="a3-driver" data-testid="driver-idle-panel" data-view="menu">
      <h1 className="a3-title">Painel do motorista</h1>
      <DriverStatusRow online={online} suspended={suspended} onChange={onAvailabilityChange} />
      {children}
      <button type="button" className="a3-job" data-item="current" disabled={!current} onClick={onCurrent}>
        <span className="a3-caption"><Truck/> Trabalho atual {current && <ArrowRight/>}</span>
        {current ? <>
          <span className="a3-job-body">
            <span className="a3-thumb">{current.photo ? <CachedImage src={current.photo} alt="" /> : <Truck/>}</span>
            <span className="a3-job-copy">
              <strong>{current.name}</strong>
              <span>{current.vehicleName}</span>
              <span className="a3-deadline" data-late={current.remaining === "Atrasado"}><Clock/>{current.remaining}</span>
            </span>
          </span>
          <span className="a3-deliveries">{current.progress}
            {percent !== null && <><small>·　<AnimatedMetric value={left} /> {left === 1 ? "restante" : "restantes"}</small><b><AnimatedMetric value={`${percent}%`} /></b></>}
          </span>
          {percent !== null && <span className="a3-bar"><PremiumProgress percent={percent} /></span>}
        </> : <span className="a3-empty">Nenhum em andamento</span>}
      </button>
      <HorizontalActions>
        {["works","history","wallet","competitions","achievements","profile"].map(key => {
          const item = items.find(entry => entry.id === key);
          if (!item) return null;
          const { icon: Icon, label, badge, onSelect } = item;
          return <button key={key} type="button" data-item={key} onClick={onSelect} aria-label={label}>
            <Icon/><span>{key === "history" ? "Histórico" : label}</span>
            {badge !== undefined && <em>{badge}</em>}
          </button>;
        })}
      </HorizontalActions>
    </section>;
  }
  const title = view === "works" ? "Trabalhos" : view === "achievements" ? "Conquistas" : "Histórico de operações";
  return <section className="nvu-driver-idle-workspace nvu-workspace-theme" data-testid="driver-idle-panel" data-view={view} data-opg-layout={view === "menu" && cards ? "" : undefined}>
    <header className="nvu-idle-heading">
      <h1>Painel do motorista</h1>
      <p>Suas operações, no seu ritmo.</p>
    </header>
    <DriverStatusRow online={online} suspended={suspended} onChange={onAvailabilityChange} />
    {/* nvu-idle-body e nvu-idle-view só têm caixa no celular deitado (1.0.682): lá formam a coluna da direita, abaixo do Status.
        Nas demais telas são display: contents e o painel continua igual. */}
    <div className="nvu-idle-body">
    {children}
    {view === "menu" && cards ? <DriverOperationalPanel hasCurrent={Boolean(current)} currentHint={desktop && current ? items[0].hint : undefined} onCurrent={onCurrent}
      accesses={items.filter((item): item is IdleMenuItem & { id: OperationalAccess["id"] } => item.id !== "current")
        .map(({ id: itemId, badge, onSelect }) => ({ id: itemId, badge, onSelect }))} />
    : view === "menu" ? <section className="nvu-idle-menu" aria-labelledby={`${id}-menu`}>
      <h2 id={`${id}-menu`} className="nvu-idle-menu-heading">Painel operacional</h2>
      <div ref={listRef} className="nvu-idle-menu-list">
        {items.map(({ id: itemId, label, icon: Icon, hint, badge, soon, disabled, onSelect }) => <button type="button" key={itemId} className="nvu-idle-menu-item" data-item={itemId} disabled={disabled} onClick={onSelect}>
          <Icon className="nvu-idle-menu-icon" size={24} strokeWidth={1.7} aria-hidden="true" />
          <span className="nvu-idle-menu-label">{label}{hint ? <small>{hint}</small> : null}</span>
          {soon ? <em className="nvu-idle-menu-soon">Em breve</em> : badge !== undefined ? <em className="nvu-idle-menu-badge">{badge}</em> : null}
          <span className="nvu-idle-menu-arrow" aria-hidden="true"><ArrowRight size={17} strokeWidth={2} /></span>
        </button>)}
      </div>
    </section> : <div ref={viewRef} className="nvu-idle-view">
      <div className="nvu-idle-subhead">
        <PageBack onBack={() => setView("menu")} />
        <button type="button" className="nvu-idle-back nvu-page-back" onClick={() => setView("menu")} aria-label="Voltar ao painel do motorista"><ArrowLeft size={18} aria-hidden="true" /></button>
        <h2>{title}</h2>
      </div>
      {view === "works" ? works : view === "achievements" ? <AchievementsSection kind="driver" subjectId={currentUser?.id} /> : history}
    </div>}
    </div>
  </section>;
}

export function DriverPreviousWork({ jobs, contracts, trips, driverId, historyReady, onReview }: {
  jobs: Job[];
  contracts: Contract[];
  trips: any[];
  driverId: string;
  historyReady: boolean;
  onReview: (job: Job) => void;
}) {
  return <DiscreetDisclosure title="Trabalhos anteriores" icon={History}
    summary={<span className="nvu-idle-history-count">{jobs.length}</span>}
    className="nvu-idle-history" testId="driver-previous-work">
    <PreviousWorkRows jobs={jobs} contracts={contracts} trips={trips} driverId={driverId}
      historyReady={historyReady} onReview={onReview} />
  </DiscreetDisclosure>;
}

// Mounted only after opening the disclosure; navigation never renders a long
// operation history or starts another trip query just to show its count.
export function PreviousWorkRows({ jobs, contracts, trips, driverId, historyReady, onReview }: React.ComponentProps<typeof DriverPreviousWork>) {
  const [limit, setLimit] = useState(10);
  if (!jobs.length) return <p className="nvu-idle-empty">Nenhum trabalho concluído nesta empresa.</p>;
  return <>
    <ul className="nvu-idle-history-list">
      {jobs.slice(0, limit).map(job => {
        const contract = resolveOperationContract(job, contracts);
        const progress = historyReady ? deriveCurrentOperationProgress(job, trips, driverId) : null;
        return <li key={job.id}><button type="button" onClick={() => onReview(job)} aria-label={`Ver trabalho ${contract?.name || "concluído"}`}>
          <CheckCircle2 size={19} className="nvu-idle-history-check" aria-hidden="true" />
          <span className="nvu-idle-history-identity"><strong>{contract?.name || "Operação concluída"}</strong>
            <small>{progress === null ? "Trabalho concluído" : contract?.totalDeliveries ? `${progress} de ${contract.totalDeliveries} entregas` : `${progress} entregas registradas`}</small></span>
          <span className="nvu-idle-history-state">Concluído</span><ChevronRight size={16} aria-hidden="true" />
        </button></li>;
      })}
    </ul>
    {jobs.length > limit && <button type="button" className="nvu-idle-history-more" onClick={() => setLimit(value => value + 10)}>Mostrar mais trabalhos</button>}
  </>;
}

const brt = (ms: number) => new Date(ms - 3 * 3_600_000).toISOString();
/** Data ("16/11") e hora ("14:19") em horário de Brasília, curtas para caber nos cartões. */
const deadlineParts = (ms: number) => { const iso = brt(ms); return { day: `${iso.slice(8, 10)}/${iso.slice(5, 7)}`, time: iso.slice(11, 16) }; };

/** "3d 23h", "5h 10min" ou "menos de 1 min" — tempo que falta até o prazo da oferta. */
export function remainingLabel(deadlineMs: number, nowMs: number): string {
  const left = deadlineMs - nowMs;
  if (left <= 0) return "";
  const min = Math.floor(left / 60_000), d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}min`;
  return m > 0 ? `${m} min` : "menos de 1 min";
}

/** Fila de encaminhamentos (visual): cartões compactos; o trabalho com pagamento (oferta) ganha selo, destaque e as condições em blocos. */
export function AssignedQueueView({ jobs, contracts, suspended, startingJobId, onStart, rewardOf, defaultOpenId, companyName, nowMs, trailers, vehicles, trailerless }: {
  jobs: Job[]; contracts: Contract[]; suspended: boolean; startingJobId: string | null; onStart: (job: Job) => void;
  rewardOf: (job: Job) => { perTripCents: number; deadlineMs: number; maxTripsPerDriver: number; status: string } | undefined; defaultOpenId?: string; companyName?: string; nowMs?: number;
  /** Nomes do reboque e do veículo do trabalho recebido (mesmos dados do cartão de "Encaminhar trabalho"). */
  trailers?: { id: string; name: string }[]; vehicles?: { id: string; name: string; fleetPhoto?: string }[]; trailerless?: boolean;
}) {
  const now = nowMs ?? Date.now();
  const [expanded, setExpanded] = useState(true);
  const id = React.useId();
  return <section className="nvu-idle-assigned-queue" aria-label="Trabalhos recebidos">
    <h2><button className="nvu-idle-assigned-heading" type="button" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(value => !value)}>
      <Route size={20} aria-hidden="true" /><span>Trabalhos recebidos</span><small>{jobs.length}</small><ChevronDown size={17} className={expanded ? "rotate-180" : ""} aria-hidden="true" />
    </button></h2>
    <div hidden={!expanded} id={id} className="nvu-queue-list">
      {jobs.map(job => {
        const contract = resolveOperationContract(job, contracts), reward = rewardOf(job), deliveries = contract?.totalDeliveries || 0, days = contract?.deadlineDays || 0;
        // Ônibus (WBDS): sem reboque e a contagem é de viagens, não de entregas.
        const unit = trailerless ? "viagens" : "entregas";
        const facts = [deliveries ? `${deliveries} ${unit}` : `${trailerless ? "Viagens" : "Entregas"} a definir`, days ? `${days} ${days === 1 ? "dia" : "dias"}` : ""].filter(Boolean).join(" · ");
        // Nomes do reboque e do veículo do trabalho (os mesmos do cartão de operação abaixo).
        const trailerId = contract?.trailerId || job.trailerId, trailerName = trailerId ? trailers?.find(item => item.id === trailerId)?.name : "";
        const trailerLabel = trailerName || "Qualquer reboque", vehicleName = job.vehicleId ? vehicles?.find(item => item.id === job.vehicleId)?.name : "";
        const photo = job.vehicleId && vehicles?.find(v => v.id === job.vehicleId)?.fleetPhoto;
        if (reward) {
          const trips = reward.maxTripsPerDriver || deliveries || 0, cap = trips ? reward.perTripCents * trips : 0, left = reward.deadlineMs ? remainingLabel(reward.deadlineMs, now) : "";
          const late = Boolean(reward.deadlineMs) && !left, subtitle = [companyName, contract?.simulator].filter(Boolean).join(" · ");
          const due = reward.deadlineMs ? deadlineParts(reward.deadlineMs) : null;
          // 1.0.713: a oferta usa o mesmo desenho do cartão de operação para iniciar (ícone, nome, linhas com ícones e o mesmo botão),
          // com o selo da oferta, o valor por viagem, o teto e o prazo em linhas — nenhuma informação a menos.
          return <article key={job.id} className="nvu-received-card nvu-idle-assigned-row" data-offer="1" data-testid="received-offer-card" data-state={reward.status} data-late={late ? "1" : undefined}>
            <div className="nvu-received-main">
              {photo && <img className="nvu-assigned-photo" alt={vehicleName || "Veículo da frota"} src={photo} />}
              <span className="nvu-received-symbol" aria-hidden="true"><Wallet size={23} strokeWidth={1.65} /></span>
              <strong className="nvu-received-name">{contract?.name || "Operação atribuída"}<em className="nvu-offer-tag">{reward.status === "pending" ? "Nova" : "Aceita"}</em>{job.partnershipId ? <em className="nvu-queue-chip">Parceria</em> : null}</strong>
              <span className="nvu-offer-badge"><i><Wallet size={13} aria-hidden="true" /></i>Oferta de trabalho{subtitle ? <small>{subtitle}</small> : null}</span>
              {trailerless ? null : <span className="nvu-received-line"><Truck size={14} strokeWidth={1.7} aria-hidden="true" />{trailerLabel}</span>}
              {vehicleName ? <span className="nvu-received-line"><KeyRound size={14} strokeWidth={1.7} aria-hidden="true" />{vehicleName}</span> : null}
              <span className="nvu-received-meta"><Package size={15} strokeWidth={1.7} aria-hidden="true" />{trips ? `${trips} ${trips === 1 ? "viagem" : "viagens"}` : "Viagens a definir"}{days ? ` · ${days} ${days === 1 ? "dia" : "dias"}` : ""}</span>
              <span className="nvu-received-line nvu-offer-pay" data-k="pay"><Wallet size={14} strokeWidth={1.7} aria-hidden="true" /><b>{formatMoney(reward.perTripCents)}</b> por viagem · Teto <b>{cap ? formatMoney(cap) : "—"}</b></span>
              <span className="nvu-received-line nvu-offer-due" data-k="deadline"><Clock size={14} strokeWidth={1.7} aria-hidden="true" />Prazo <b>{due ? `${due.day} ${due.time}` : days ? `${days} d` : "—"}</b>{late ? <strong>Prazo encerrado</strong> : left ? <strong>Restam {left}</strong> : null}</span>
            </div>
            <p className="nvu-offer-note">Fora do prazo você finaliza, mas não recebe.</p>
            <div className="nvu-driver-operation-timing nvu-idle-start-timing">
              <button type="button" className="nvu-driver-start-work nvu-idle-assigned-start nvu-glass-start" onClick={() => onStart(job)} disabled={suspended || Boolean(startingJobId)} aria-busy={startingJobId === job.id}>
                <ArrowRight size={15} aria-hidden="true" /><span>{startingJobId === job.id ? "Iniciando operação…" : reward.status === "pending" ? "Ver condições e iniciar" : "Iniciar operação"}</span>
              </button>
            </div>
          </article>;
        }
        // Mesmo desenho do cartão de operação de "Encaminhar trabalho": ícone, nome, reboque, veículo, entregas e prazo.
        return <article key={job.id} className="nvu-received-card nvu-idle-assigned-row" data-testid="received-job-card" data-open={defaultOpenId === job.id || undefined}>
          <div className="nvu-received-main">
              {photo && <img className="nvu-assigned-photo" alt={vehicleName || "Veículo da frota"} src={photo} />}
            <span className="nvu-received-symbol" aria-hidden="true"><ClipboardList size={23} strokeWidth={1.65} /></span>
            <strong className="nvu-received-name">{contract?.name || "Operação atribuída"}{job.partnershipId ? <em className="nvu-queue-chip">Parceria</em> : null}</strong>
            {trailerless ? null : <span className="nvu-received-line"><Truck size={14} strokeWidth={1.7} aria-hidden="true" />{trailerLabel}</span>}
            {vehicleName ? <span className="nvu-received-line"><KeyRound size={14} strokeWidth={1.7} aria-hidden="true" />{vehicleName}</span> : null}
            <span className="nvu-received-meta"><Package size={15} strokeWidth={1.7} aria-hidden="true" />{facts}</span>
          </div>
          <div className="nvu-driver-operation-timing nvu-idle-start-timing">
            <button type="button" className="nvu-driver-start-work nvu-idle-assigned-start nvu-glass-start" onClick={() => onStart(job)} disabled={suspended || Boolean(startingJobId)} aria-busy={startingJobId === job.id}>
              <ArrowRight size={15} aria-hidden="true" /><span>{startingJobId === job.id ? "Iniciando operação…" : "Iniciar operação"}</span>
            </button>
          </div>
        </article>;
      })}
    </div>
  </section>;
}

/** Existing manual assignments use their original startJob handler; a trabalho com pagamento é identificado pela oferta do motorista (escuta compartilhada). */
export function DriverAssignedQueue(props: { jobs: Job[]; contracts: Contract[]; suspended: boolean; startingJobId: string | null; onStart: (job: Job) => void; companyName?: string; trailers?: { id: string; name: string }[]; vehicles?: { id: string; name: string; fleetPhoto?: string }[]; trailerless?: boolean }) {
  const { currentUser } = useSessionStore();
  const { offers } = useDriverRewards(currentUser?.id);
  const rewardOf = (job: Job) => offers.find(offer => offer.jobId === job.id && (offer.status === "pending" || offer.status === "accepted"));
  return <AssignedQueueView {...props} rewardOf={rewardOf} />;
}
