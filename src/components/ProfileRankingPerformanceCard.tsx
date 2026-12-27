import { ProfileResultsButton } from "./driver/ProfileResultsCard";
import { ModalSelect } from "./ui/ModalSelect";
import { Sheet } from "./AssistantPanels";
import React, { useCallback, useEffect, useId, useMemo, useState } from "react";
import { DriverProfileSummary, type FigureStability, type ProfilePresentation, type RankingFigures } from "./driver/DriverProfileSummary";
import { useStableFigures } from "../hooks/useStableFigures";
import { ProfileAchievementsButton } from "./achievements/AchievementsPanel";
import { buildConfirmedHistory, describeHistoryRow, type HistoryPeriod } from "../lib/rankingHistoryPeriods";
import { CompanyProfileSummary } from "./CompanyProfileSummary";
import { useLocation, useNavigate } from "react-router-dom";
import { useRankingFilterStore } from "../context/AppContext";
import {
  Banknote,
  CalendarDays,
  ChevronRight,
  History,
  Package,
  Star,
  Trophy,
} from "lucide-react";
import { cn } from "../lib/utils";
import {
  useProfileRanking,
  type ProfileRankingQuery,
} from "../hooks/useProfileRanking";
import { useLiveCalendarReference } from "../hooks/useLiveCalendarReference";
import { useTripsRealtime } from "../hooks/useTripsRealtime";
import {
  resolvePerformanceInterval,
} from "../lib/performancePeriods";
import {
  buildProfileActivityCalendar,
  type ProfileRankingScope,
} from "../lib/profileRanking";
import { RANKING_TIME_ZONE } from "../lib/rankingPeriods";
import { resolveSimulatorDisplayLabel } from "../lib/simulatorOptions";
import type { NormalizedTrip } from "../lib/tripNormalizer";
import type { RankingAggregatePeriodType } from "../lib/rankingAggregates";
import { Ordinal, withOrdinals } from "./Ordinal";

const currency = (entry?: { val: number; currency?: string; currencyBreakdown?: { currency: string; value: number }[] } | null) => {
  const groups = entry?.currencyBreakdown || [];
  if (groups.length) return groups.map((group) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: group.currency }).format(group.value)).join(" · ");
  if (!entry?.currency) return "—";
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: entry.currency }).format(entry.val);
};
const dateLabel = (value: Date) =>
  value.toLocaleDateString("pt-BR", {
    timeZone: RANKING_TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
  });
const scopeLabels: Record<ProfileRankingScope, string> = {
  internal: "Ranking Interno",
  global: "Ranking Global",
  companies: "Entre empresas",
};
const cardClass =
  "rounded-[24px] border border-slate-200/80 dark:border-white/5 bg-white dark:bg-nvu-surface p-4 sm:p-5 shadow-sm";
export type ProfileRankingResult = ReturnType<typeof useProfileRanking>;

/** Presentation is independent of retrieval, including loading and empty states. */
export function ProfileRankingOverview({
  result,
  scope,
  onOpenRanking,
  viewingOther = false,
}: {
  result: ProfileRankingResult;
  scope: ProfileRankingScope;
  onOpenRanking: () => void;
  /** Another person's profile (opened by a company manager): the copy is in the third person. */
  viewingOther?: boolean;
}) {
  const { summary, status } = result;
  const ready = status === "ready";
  const participantLabel =
    scope === "companies"
      ? summary.total === 1
        ? "empresa"
        : "empresas"
      : summary.total === 1
        ? "motorista"
        : "motoristas";
  const title = !ready
    ? status === "unavailable"
      ? "Ranking indisponível"
      : status === "missing" ? "Histórico não consolidado" : "Confirmando classificação"
    : !summary.current
      ? "Sem classificação no período"
      : !summary.hasActivity
        ? "Sem viagens no período"
        : <><Ordinal n={summary.position ?? 0} /> de {summary.total} {participantLabel}</>;
  const description = !ready
    ? status === "unavailable"
      ? "Não foi possível carregar o ranking agora."
      : status === "missing" ? "Este período não possui consolidação disponível. Isso não significa ausência de viagens." : "A posição será exibida quando os dados do grupo estiverem disponíveis."
    : !summary.current
      ? "Este perfil não consta no ranking selecionado."
      : !summary.hasActivity
        ? "Ainda não há viagens registradas para este perfil neste período."
        : summary.total === 1
          ? "Há somente um participante neste ranking."
          : summary.activeParticipants === 1
            ? "Somente um participante registrou viagens neste período."
              : summary.isLeader && summary.comparableCurrency
                ? viewingOther ? "O motorista lidera este ranking por ganhos." : "Você lidera este ranking por ganhos."
                : summary.comparableCurrency
                  ? viewingOther ? "Posição do motorista na classificação por ganhos." : "Sua posição na classificação por ganhos."
                  : "Classificação pelo número de viagens.";

  return (
    <div
      className="nvu-stats-ranking-body space-y-4"
      aria-live="polite"
      aria-busy={status === "loading"}
    >
      <div className="nvu-stats-hero rounded-[20px] border border-teal-500/15 bg-teal-50 dark:bg-nvu-accent-soft p-4 sm:p-5">
        <div className="flex items-center gap-2 text-teal-700 dark:text-teal-400 mb-3">
          <Trophy size={19} aria-hidden="true" />
          <span className="text-xs font-semibold">{scopeLabels[scope]}</span>
        </div>
        <p
          data-nvu-ranking-position
          className={cn(
            "font-bold tracking-tight text-slate-900 dark:text-white",
            ready && summary.hasActivity ? "text-3xl sm:text-4xl" : "text-xl",
          )}
        >
          {title}
        </p>
        <p className="mt-2 text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-nvu-text-soft">
          {description}
        </p>
        {status === "unavailable" && (
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-3 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
          >
            Tentar novamente
          </button>
        )}
      </div>
      <div className="nvu-stats-tiles grid grid-cols-2 gap-3">
        <div className="rounded-[16px] border border-slate-200 dark:border-white/10 p-3 sm:p-4">
          <div className="flex items-center gap-2 text-slate-500 dark:text-nvu-muted text-[10px] sm:text-xs font-semibold uppercase tracking-wider">
            <Package
              size={16}
              className="text-teal-600 dark:text-teal-400"
              aria-hidden="true"
            />{" "}
            Viagens
          </div>
          <p data-nvu-profile-stat className="mt-2 text-base sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white break-words">
            {ready && summary.current ? summary.current.trips : "—"}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-nvu-muted">
            No período
          </p>
        </div>
        <div className="rounded-[16px] border border-slate-200 dark:border-white/10 p-3 sm:p-4">
          <div className="flex items-center gap-2 text-slate-500 dark:text-nvu-muted text-[10px] sm:text-xs font-semibold uppercase tracking-wider">
            <Banknote
              size={16}
              className="text-teal-600 dark:text-teal-400"
              aria-hidden="true"
            />{" "}
            Ganhos
          </div>
          <p data-nvu-profile-stat className="mt-2 text-base sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white break-words">
            {ready && summary.current ? currency(summary.current) : "—"}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-nvu-muted">
            {summary.current?.currencyBreakdown?.length && summary.current.currencyBreakdown.length > 1
              ? "Valores por moeda"
              : "No período"}
          </p>
        </div>
      </div>
      {ready && summary.hasActivity && summary.next && (
        <div className="nvu-stats-extra rounded-[16px] border border-slate-200 dark:border-white/10 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-nvu-muted">
            {viewingOther ? "Logo acima do motorista" : "Logo acima de você"}
          </p>
          <div className="flex flex-wrap items-start justify-between gap-2 mt-2">
            <div className="min-w-0">
              <p className="font-semibold text-sm text-slate-900 dark:text-white">
                <Ordinal n={(summary.position || 1) - 1} /> · {summary.next.name}
              </p>
              {scope === "global" && summary.next.companyName && (
                <p className="text-xs text-slate-500 dark:text-nvu-muted mt-1">
                  {summary.next.companyName}
                </p>
              )}
            </div>
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              {currency(summary.next)}
            </p>
          </div>
          {summary.comparableCurrency && <p className="text-xl font-bold text-teal-700 dark:text-teal-400 mt-3">
            {new Intl.NumberFormat("pt-BR", { style: "currency", currency: summary.current?.currency }).format(summary.gapToNext || 0)}
          </p>}
          {summary.comparableCurrency && summary.current && summary.next.val > 0 && (() => {
            const ratio = Math.min(100, Math.max(0, (summary.current.val / summary.next.val) * 100));
            return <>
              <div className="flex items-center justify-between gap-3 mt-3">
                <span className="text-[11px] text-slate-500 dark:text-nvu-muted">Seus ganhos em relação ao participante acima</span>
                <span className="text-xs font-semibold text-teal-700 dark:text-teal-400">{ratio.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 dark:bg-white/5 mt-2 overflow-hidden" role="progressbar" aria-label="Seus ganhos em relação ao participante imediatamente acima" aria-valuenow={ratio} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full rounded-full bg-teal-500" style={{ width: `${ratio}%` }} />
              </div>
            </>;
          })()}
          <p className="text-xs text-slate-500 dark:text-nvu-muted mt-2">
            {!summary.comparableCurrency
              ? "Moedas não comparáveis; classificação ordenada por viagens."
              : summary.gapToNext === 0
              ? "Empate em ganhos. A posição segue o desempate do ranking."
              : "Diferença de ganhos para igualar este participante."}
          </p>
        </div>
      )}
      {ready &&
        summary.hasActivity &&
        !summary.isLeader &&
        summary.leader &&
        summary.leaderRatio !== null && (
          <div className="nvu-stats-extra rounded-[16px] border border-slate-200 dark:border-white/10 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-nvu-muted">
              Ganhos em relação ao líder
            </p>
            <div className="flex items-center justify-between gap-3 mt-2">
              <p className="text-sm text-slate-900 dark:text-white min-w-0">
                {summary.leader.name}
              </p>
              <p className="font-semibold text-sm text-teal-700 dark:text-teal-400">
                {summary.leaderRatio.toLocaleString("pt-BR", {
                  maximumFractionDigits: 1,
                })}
                %
              </p>
            </div>
            <div
              className="h-2 rounded-full bg-slate-100 dark:bg-white/5 mt-3 overflow-hidden"
              role="progressbar"
              aria-label="Seus ganhos em relação aos ganhos do líder"
              aria-valuenow={summary.leaderRatio}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className="h-full rounded-full bg-teal-500"
                style={{ width: `${summary.leaderRatio}%` }}
              />
            </div>
            <p className="text-xs text-slate-500 dark:text-nvu-muted mt-2">
              {viewingOther ? "Motorista" : "Você"}: {currency(summary.current)} · Líder:{" "}
              {currency(summary.leader)}
            </p>
          </div>
        )}
      <button
        type="button"
        onClick={onOpenRanking}
        className="nvu-stats-more w-full flex items-center justify-between gap-2 rounded-xl bg-blue-50 dark:bg-blue-500/10 px-4 py-3 text-sm font-semibold text-blue-700 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-500/20"
      >
        Ver ranking completo <ChevronRight size={17} aria-hidden="true" />
      </button>
      <p className="nvu-stats-note text-[11px] leading-relaxed text-slate-500 dark:text-nvu-muted">
        Ordenação por ganhos. Em empate, seguem os critérios de desempate do
        ranking.
      </p>
    </div>
  );
}

export function ProfileActivityCalendar({
  trips,
  start,
  end,
  referenceDate,
  loading,
  stability,
}: {
  trips: NormalizedTrip[];
  start: Date;
  end: Date;
  referenceDate: Date;
  loading: boolean;
  stability?: FigureStability;
}) {
  const liveDays = useMemo(
    () => buildProfileActivityCalendar(start, end, trips, referenceDate),
    [end, referenceDate, start, trips],
  );
  const days = useStableFigures(stability ? `${stability.key}:${start.toISOString().slice(0, 10)}` : "", liveDays, Boolean(stability?.settled));
  return (
    <section className={cn(cardClass, "nvu-stats-calendar")}>
      <h3 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-700 dark:text-nvu-text-soft">
        Atividade no período
      </h3>
      <p className="text-xs text-slate-500 dark:text-nvu-muted mt-2 mb-5">
        Dias com viagens nesta empresa {loading ? "· atualizando" : ""}
      </p>
      <div className="nvu-stats-calendar-grid grid grid-cols-7 gap-y-2 gap-x-1 max-w-md mx-auto text-center">
        {["DOM", "SEG", "TER", "QUA", "QUI", "SEX", "SÁB"].map((day) => (
          <span
            key={day}
            className="text-[9px] sm:text-[10px] font-bold text-slate-500 mb-1"
          >
            {day}
          </span>
        ))}
        {Array.from({ length: days[0]?.weekday || 0 }, (_, index) => (
          <span key={`blank-${index}`} aria-hidden="true" />
        ))}
        {days.map((day) => (
          <span
            key={day.key}
            title={`${day.key}: ${day.trips} viagens`}
            aria-label={`${day.key}: ${day.future ? "dia futuro" : `${day.trips} viagens no histórico`}`}
            className={cn(
              "nvu-stats-day w-8 h-8 sm:w-10 sm:h-10 mx-auto rounded-full flex items-center justify-center text-xs",
              day.trips > 0
                ? "bg-teal-500 text-white shadow-sm"
                : "border border-slate-200 dark:border-nvu-line text-slate-500 dark:text-nvu-muted",
              day.future && day.trips === 0 && "opacity-40",
            )}
          >
            {day.day}
          </span>
        ))}
      </div>
      <p className="text-center text-xs text-slate-500 dark:text-nvu-muted mt-5">
        {dateLabel(start)} a {dateLabel(end)} · Horário de Brasília
      </p>
    </section>
  );
}

function RankingHistoryRow({
  query,
  period,
  report,
}: {
  query: ProfileRankingQuery;
  period: HistoryPeriod;
  report: (key: string, state: "shown" | "hidden" | "loading") => void;
}) {
  const result = useProfileRanking(query);
  const summary = result.summary;
  // Só o período atual (parcial) e períodos ENCERRADOS com classificação confirmada aparecem; o resto não é mostrado.
  const model = describeHistoryRow(period.current, { status: result.status, summary });
  const key = `${query.periodType}:${period.start.toISOString()}`;
  useEffect(() => { report(key, !model.visible ? "hidden" : model.kind === "loading" ? "loading" : "shown"); }, [key, model, report]);
  if (!model.visible) return null;
  const ready = result.status === "ready";
  return (
    <div className="grid grid-cols-[1fr_auto] gap-2 py-3 border-t border-slate-200 dark:border-white/5" data-history-kind={model.kind}>
      <div>
        <p className="text-sm font-semibold text-slate-800 dark:text-nvu-text">
          {period.label}{period.current ? " · atual" : ""}
        </p>
        <p className="text-xs text-slate-500 dark:text-nvu-muted mt-1">
          <span>{withOrdinals(model.primary)}</span>{model.secondary ? <> · <span data-history-note>{model.secondary}</span></> : null}
        </p>
      </div>
      <div className="text-right">
        <p className="text-sm font-semibold text-slate-900 dark:text-white">
          {ready && summary.current ? currency(summary.current) : "—"}
        </p>
        {ready && summary.current && (
          <p className="text-xs text-slate-500 dark:text-nvu-muted mt-1">
            {summary.current.trips} viagens
          </p>
        )}
      </div>
    </div>
  );
}

function RankingHistory({
  query,
  periods,
}: {
  query: ProfileRankingQuery;
  periods: HistoryPeriod[];
}) {
  // All internal periods share one company listener rather than opening the
  // same authorized company queries once for each historical row.
  const historySource = useTripsRealtime({
    startDate: periods.at(-1)?.start,
    endDate: periods[0]?.end,
    companyIds: query.companyId ? [query.companyId] : [],
    enabled: query.scope === "internal" && Boolean(query.companyId),
    keepPreviousData: false,
  });
  const [seen, setSeen] = useState<Record<string, "shown" | "hidden" | "loading">>({});
  const report = useCallback((key: string, state: "shown" | "hidden" | "loading") => setSeen((previous) => previous[key] === state ? previous : { ...previous, [key]: state }), []);
  const states = periods.map((period) => seen[`${query.periodType}:${period.start.toISOString()}`]);
  const settled = states.every((state) => state === "shown" || state === "hidden");
  const closedShown = periods.some((period, index) => !period.current && states[index] === "shown");
  return (
    <div className="mt-3">
      {periods.map((period) => (
        <RankingHistoryRow
          key={`${query.scope}:${query.simulatorId}:${query.periodType}:${period.start.toISOString()}`}
          period={period}
          report={report}
          query={{
            ...query,
            start: period.start,
            end: period.end,
            internalSource:
              query.scope === "internal" ? historySource : undefined,
          }}
        />
      ))}
      {settled && !closedShown && (
        <p className="text-xs text-slate-500 dark:text-nvu-muted mt-3" data-testid="ranking-history-empty">
          Ainda não há {query.periodType === "mes" ? "meses encerrados" : "semanas encerradas"} com classificação confirmada.
        </p>
      )}
    </div>
  );
}

export interface ProfileRankingPerformanceCardProps {
  participantId: string;
  companyId?: string | null;
  companyProfile?: boolean;
  simulatorId?: string;
  companies: Record<string, unknown>[];
  simulators: Record<string, unknown>[];
  users?: Record<string, unknown>[];
  companyMembers?: Record<string, unknown>[];
  ownTrips: NormalizedTrip[];
  ownTripsLoading?: boolean;
  career: { level: number; xp: number; progress: number };
  rankingScope?: "internal" | "global";
  hideScopeSelector?: boolean;
  profilePresentation?: ProfilePresentation;
  /** Números salvos no aparelho: enquanto os dados completos não chegam, mostra o último resultado completo (sem "pular"). */
  stability?: FigureStability;
}

export const ProfileRankingPerformanceCard = React.memo(
  function ProfileRankingPerformanceCard(
    props: ProfileRankingPerformanceCardProps,
  ) {
    const navigate = useNavigate();
    const location = useLocation();
    const { setGlobalPeriodPreset } = useRankingFilterStore();
    const referenceDate = useLiveCalendarReference("utc");
    const [localScope, setScope] = useState<ProfileRankingScope>(
      props.companyProfile ? "companies" : "global",
    );
    const scope = props.companyProfile ? localScope : props.rankingScope ?? localScope;
    const [localPeriodType, setLocalPeriodType] =
      useState<RankingAggregatePeriodType>("mes");
    const presentation = props.profilePresentation;
    const periodType = presentation?.periodType ?? localPeriodType;
    const setPeriodType = presentation?.onPeriodChange ?? setLocalPeriodType;
    const summaryView = presentation?.view === "summary";
    const [historyOpen, setHistoryOpen] = useState(false);
    const historyId = useId();
    const range = useMemo(
      () =>
        resolvePerformanceInterval(
          periodType === "mes" ? "Mês atual" : "Semana atual",
          undefined,
          referenceDate,
        ),
      [periodType, referenceDate],
    );
    const query: ProfileRankingQuery = {
      participantId: props.participantId,
      companyId: props.companyId,
      scope,
      simulatorId: props.simulatorId,
      periodType,
      start: range.start,
      end: range.end,
      companies: props.companies,
      simulators: props.simulators,
      users: props.users,
      companyMembers: props.companyMembers,
      // The own-trip summary paints from its local repository. Comparative
      // reads belong to Statistics, or to history rows after explicit opening.
      // Perfil de outra pessoa/empresa: o Resumo usa o próprio ranking, então a leitura também vale para ele.
      enabled: !summaryView || Boolean(presentation?.rankingFigures),
    };
    const result = useProfileRanking(query);
    const limited = Boolean(presentation?.limited);
    const rankingFigures: RankingFigures | undefined = presentation?.rankingFigures ? {
      status: result.status === "ready" ? "ready" : result.status === "unavailable" ? "unavailable" : result.status === "missing" ? "missing" : "loading",
      entry: result.status === "ready" ? result.summary.current : null,
    } : undefined;
    const simulatorName =
      resolveSimulatorDisplayLabel(
        { simulatorId: result.simulatorId },
        props.simulators,
        props.companies,
      ) || "Simulador não definido";
    const history = useMemo(
      () =>
        buildConfirmedHistory(
          periodType === "mes" ? "Mensal" : "Semanal",
          referenceDate,
          5,
        ),
      [periodType, referenceDate],
    );
    const openRanking = () => {
      setGlobalPeriodPreset(periodType);
      navigate("/ranking", {
        state: {
          backgroundLocation: location,
          profileRanking: {
            type:
              scope === "companies"
                ? "entre"
                : scope === "internal"
                  ? "interno"
                  : "global",
            simulatorId: result.simulatorId,
            companyId: props.companyId || "",
            periodType,
          },
        },
      });
    };
    const progress = Math.min(100, Math.max(0, props.career.progress || 0));
    const periodControl = (
      <label className={presentation ? "nvu-profile-period" : "inline-flex items-center gap-2 rounded-full border border-slate-200 dark:border-white/10 px-3 py-2 text-xs text-slate-700 dark:text-nvu-text-soft"}>
        <CalendarDays size={14} aria-hidden="true" />
        <span className="sr-only">Período do ranking</span>
        <ModalSelect title="Período do ranking" aria-label="Período do ranking" value={periodType}
          onChange={(event) => setPeriodType(event.target.value as RankingAggregatePeriodType)}
          className="w-auto border-0 bg-transparent p-0 text-xs dark:bg-transparent max-w-full outline-none">
          <option value="mes" className="dark:bg-nvu-surface">Mês atual</option>
          <option value="semana" className="dark:bg-nvu-surface">Semana atual</option>
        </ModalSelect>
      </label>
    );
    const historyIntro = <p className="text-xs text-slate-500 dark:text-nvu-muted mt-2">
      Período atual (parcial) e {periodType === "mes" ? "meses encerrados" : "semanas encerradas"} com classificação confirmada · {scopeLabels[scope]}
    </p>;
    const historyCard = (
      <section className={cardClass} data-nvu-profile-history>
        <button type="button" aria-expanded={historyOpen} aria-controls={historyId}
          onClick={() => setHistoryOpen((open) => !open)} className="w-full flex items-center justify-between gap-3 text-left">
          <h3 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-700 dark:text-nvu-text-soft">Histórico de classificação</h3>
          <ChevronRight size={18} className={cn("text-slate-500 transition-transform", historyOpen && "rotate-90")} aria-hidden="true"/>
        </button>
        <div id={historyId}>
          {historyIntro}
          {historyOpen && <RankingHistory query={{ ...query, enabled: true }} periods={history} />}
        </div>
      </section>
    );

    // Três ícones junto da empresa (ao lado no computador, logo abaixo em pé) abrem conquistas, resultados e classificação em folhas.
    const achievementsKind = presentation?.kind === "company" ? "company" : "driver";
    const shortcuts = summaryView && presentation ? <div className="nvu-profile-shortcuts" role="group" aria-label="Conquistas, resultados e classificação">
      <ProfileAchievementsButton kind={achievementsKind} subjectId={props.participantId} />
      {presentation.results && <ProfileResultsButton getTrips={presentation.results.getTrips} loading={presentation.results.loading} />}
      <button type="button" aria-haspopup="dialog" data-nvu-profile-history onClick={() => setHistoryOpen(true)}>
        <History size={20} strokeWidth={1.7} aria-hidden="true" /><span>Classificação</span><small>Histórico</small></button>
      {historyOpen && <Sheet className="nvu-gx-sheet" title="Histórico de classificação" onClose={() => setHistoryOpen(false)}>
        {historyIntro}<RankingHistory query={{ ...query, enabled: true }} periods={history} /></Sheet>}
    </div> : null;

    return (
      <div className={cn(presentation ? "space-y-3 sm:space-y-4 w-full" : "space-y-4 sm:space-y-5 w-full", (presentation || props.hideScopeSelector) && "nvu-profile-ranking-layout")} data-nvu-profile-view={presentation?.view}>
        {summaryView && presentation ? <>
          {presentation.kind === "company"
            ? <CompanyProfileSummary presentation={presentation} periodControl={periodControl} trips={props.ownTrips} loading={Boolean(props.ownTripsLoading)} start={range.start} end={range.end} figures={rankingFigures} stability={props.stability}/>
            : <DriverProfileSummary presentation={presentation} periodControl={periodControl} trips={props.ownTrips} loading={Boolean(props.ownTripsLoading)} start={range.start} end={range.end} figures={rankingFigures} shortcuts={shortcuts}/>}
          {presentation.kind === "company" && shortcuts}
        </> : <>
        {!props.companyProfile && !props.hideScopeSelector && !presentation && (
          <div
            className="inline-flex rounded-xl bg-slate-100 dark:bg-nvu-surface p-1 gap-1"
            aria-label="Grupo de comparação"
          >
            {(["internal", "global"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={scope === value}
                onClick={() => setScope(value)}
                className={cn(
                  "px-3 py-2 rounded-lg text-xs font-bold",
                  scope === value
                    ? "bg-blue-600 text-white"
                    : "text-slate-600 dark:text-nvu-text-soft",
                )}
              >
                {scopeLabels[value]}
              </button>
            ))}
          </div>
        )}
        <section className={cn(cardClass, "nvu-stats-ranking")}>
          <div className="nvu-profile-performance-heading flex flex-wrap items-center justify-between gap-3 mb-4">
            <h3 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-700 dark:text-nvu-text-soft">
              Desempenho no ranking
            </h3>
            {periodControl}
          </div>
          {presentation && !props.companyProfile && !limited && <div className="nvu-profile-scope-control" role="group" aria-label="Grupo de comparação">
            {(["internal", "global"] as const).map((value) => <button type="button" key={value}
              aria-pressed={scope === value} onClick={() => presentation.onScopeChange(value)}>{scopeLabels[value]}</button>)}
          </div>}
          {presentation && props.companyProfile && <div className="nvu-profile-company-ranking-label">Entre empresas</div>}
          {!presentation && <p className="text-xs text-slate-500 dark:text-nvu-muted mb-4">
            {dateLabel(range.start)} a {dateLabel(range.end)} · {simulatorName}
          </p>}
          <ProfileRankingOverview
            result={result}
            scope={scope}
            onOpenRanking={openRanking}
            viewingOther={presentation?.kind !== "company" && Boolean((presentation as { viewingOther?: boolean } | undefined)?.viewingOther)}
          />
        </section>
        {!limited && <section className={cn(cardClass, "nvu-stats-career")}>
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-700 dark:text-nvu-text-soft">
              Carreira
            </h3>
            <span className="flex items-center gap-2 text-teal-700 dark:text-teal-400 text-sm font-bold">
              <Star size={16} aria-hidden="true" /> Nível {props.career.level}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-nvu-muted mt-4 mb-2">
            <span>{Math.floor(props.career.xp || 0) % 1000} / 1.000 XP</span>
            <span>{Math.round(progress)}%</span>
          </div>
          <div
            className="h-2 rounded-full bg-slate-100 dark:bg-white/5 overflow-hidden"
            role="progressbar"
            aria-label="Progresso de carreira"
            aria-valuenow={progress}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="h-full rounded-full bg-teal-500"
              style={{ width: `${progress}%` }}
            />
          </div>
        </section>}
        {!limited && <ProfileActivityCalendar
          stability={props.stability ? { key: `${props.stability.key}:calendar:${periodType}`, settled: props.stability.settled } : undefined}
          trips={props.ownTrips}
          start={range.start}
          end={range.end}
          referenceDate={referenceDate}
          loading={Boolean(props.ownTripsLoading)}
        />}
        {!presentation && historyCard}
        </>}
      </div>
    );
  },
);
