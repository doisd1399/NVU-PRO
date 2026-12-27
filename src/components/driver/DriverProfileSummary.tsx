import { useStableFigures } from "../../hooks/useStableFigures";
import React, { useMemo } from "react";
import { Building2, Truck } from "lucide-react";
import { StableImage } from "../common/StableImage";
import { HistoryMoneySummary } from "../common/HistoryMoneySummary";
import { getFilteredTrips } from "../../lib/metricsEngine";
import { summarizeTripMoney } from "../../lib/tripMoneySummary";
import type { NormalizedTrip } from "../../lib/tripNormalizer";
import type { RankingAggregatePeriodType } from "../../lib/rankingAggregates";
import type { CompanyProfile } from "../../context/AppContext";
import "./DriverProfileSummary.css";

export type DriverProfileView = "summary" | "statistics";

/** Números oficiais do ranking (agregado do servidor) para perfis de OUTRA pessoa/empresa, cujas viagens o usuário não lê. */
export interface RankingFigureEntry {
  val: number; trips: number; currency?: string;
  currencyBreakdown?: { currency: string; value: number; tripCount?: number; missingValueTrips?: number }[];
}
export interface RankingFigures { status: "loading" | "ready" | "unavailable" | "missing"; entry: RankingFigureEntry | null }

/** Presentation inputs from the existing operation, company and photo stores. */
export interface DriverProfilePresentation {
  kind?: "driver";
  view: DriverProfileView;
  periodType: RankingAggregatePeriodType;
  onPeriodChange: (period: RankingAggregatePeriodType) => void;
  onScopeChange: (scope: "internal" | "global") => void;
  viewerId: string;
  /** The profile belongs to someone else (a company manager is looking at a driver). */
  viewingOther?: boolean;
  /** Perfil de outra pessoa/empresa sem acesso às viagens: os números do Resumo vêm do ranking e não há Carreira/Atividade. */
  limited?: boolean;
  rankingFigures?: boolean;
  /** When present the summary ends with the collapsible "Resultados" card; the trips are only computed once it is opened. */
  results?: { getTrips: () => NormalizedTrip[]; loading: boolean };
  company: { id: string; name: string; logo?: string | null } | null;
  companyLoading?: boolean;
  vehicle: {
    id: string;
    name: string;
    photo?: string | null;
    onPhotoLoad?: () => void;
    onPhotoError?: () => void;
  } | null;
}

export interface CompanyProfilePresentation extends Omit<DriverProfilePresentation, "kind" | "company" | "vehicle"> {
  kind: "company";
  company: CompanyProfile;
  canEdit: boolean;
}

export type ProfilePresentation = DriverProfilePresentation | CompanyProfilePresentation;

/** Grupos de moeda a partir de uma linha do ranking (mesma apresentação do histórico de viagens). */
export function rankingFigureGroups(entry: RankingFigureEntry | null) {
  if (!entry) return [];
  const breakdown = (entry.currencyBreakdown || []).filter(group => group.currency);
  if (breakdown.length) return breakdown.map(group => ({ currency: group.currency, currencyStatus: "known" as const, value: group.value, tripCount: group.tripCount ?? entry.trips, missingValueTrips: group.missingValueTrips ?? 0 }));
  return entry.currency ? [{ currency: entry.currency, currencyStatus: "known" as const, value: entry.val, tripCount: entry.trips, missingValueTrips: 0 }] : [];
}

export type FigureStability = { key: string; settled: boolean };
export function ProfileSummaryFigures({ trips, loading, start, end, figures, stability }: {
  trips: NormalizedTrip[]; loading: boolean; start: Date; end: Date; figures?: RankingFigures; stability?: FigureStability;
}) {
  const periodTrips = useMemo(() => getFilteredTrips(trips, start, end), [trips, start, end]);
  const liveMoney = useMemo(() => summarizeTripMoney(periodTrips), [periodTrips]);
  const liveFigures = useMemo(() => ({ money: liveMoney, count: periodTrips.length }), [liveMoney, periodTrips.length]);
  // Resumo do período salvo: não "pula" quando o histórico completo termina de chegar (ver stableFigures).
  const stable = useStableFigures(stability ? `${stability.key}:${start.toISOString().slice(0, 10)}:${end.toISOString().slice(0, 10)}` : "", liveFigures, Boolean(stability?.settled));
  const money = stable.money;
  const rankingGroups = useMemo(() => rankingFigureGroups(figures?.entry ?? null), [figures?.entry]);
  if (figures) {
    const waiting = figures.status === "loading" && !figures.entry, missing = figures.status === "unavailable" || figures.status === "missing";
    return <div className="nvu-profile-summary-figures" data-nvu-figures="ranking" aria-busy={waiting}>
      <div className="nvu-profile-summary-money"><span>Ganhos no período</span>
        {waiting ? <strong aria-label="Carregando ganhos">—</strong> : missing ? <strong aria-label="Ganhos indisponíveis agora">—</strong> : <HistoryMoneySummary groups={rankingGroups} totalEligibleTrips={figures.entry?.trips ?? 0}/>}
      </div>
      <div><span>Viagens</span><strong data-nvu-profile-summary-trips>{waiting || missing ? "—" : figures.entry?.trips ?? 0}</strong></div>
    </div>;
  }
  const waiting = loading && periodTrips.length === 0;
  return <div className="nvu-profile-summary-figures">
    <div className="nvu-profile-summary-money"><span>Ganhos no período</span>
      {waiting ? <strong aria-label="Carregando ganhos">—</strong> : <HistoryMoneySummary groups={money} totalEligibleTrips={stable.count}/>}
    </div>
    <div><span>Viagens</span><strong data-nvu-profile-summary-trips>{waiting ? "—" : stable.count}</strong></div>
  </div>;
}

export function DriverProfileSummary({ presentation, periodControl, trips, loading, start, end, figures, shortcuts }: {
  presentation: DriverProfilePresentation;
  periodControl: React.ReactNode;
  trips: NormalizedTrip[];
  loading: boolean;
  start: Date;
  end: Date;
  figures?: RankingFigures;
  /** Conquistas, Resultados e Classificação como ícones junto da empresa. */
  shortcuts?: React.ReactNode;
}) {
  // Reuse the financial eligibility, date, currency and cent-precision policy
  // of the existing trip history. Comparative ranking availability must not
  // hide a driver's own cached trips while offline.
  const { vehicle, company, viewerId, companyLoading } = presentation;

  const companyCard = <section className="nvu-profile-company-card" aria-label="Empresa atual" data-nvu-profile-company>
    <StableImage src={company?.logo} alt={company ? `Logo de ${company.name}` : ""}
      persistentViewerId={viewerId} persistentAssetId={company ? `company-logo:${company.id}` : undefined}
      wrapperClassName="nvu-profile-company-logo" className="object-cover"
      fallback={<Building2 size={24} aria-hidden="true"/>}/>
    <div><span>Empresa atual</span><strong>{company?.name || (companyLoading ? "Carregando empresa…" : "Sem empresa vinculada")}</strong></div>
  </section>;

  return <>
    <section className="nvu-profile-summary-card" aria-label="Resumo do período" data-nvu-profile-summary aria-busy={loading}>
      <header className="nvu-profile-performance-heading nvu-profile-summary-heading">
        <h3>Resumo do período</h3>
        {periodControl}
      </header>
      <StableImage src={vehicle?.photo} alt={vehicle ? `Foto de ${vehicle.name}` : ""}
        wrapperClassName="nvu-profile-summary-photo" className="object-cover"
        onLoad={vehicle?.onPhotoLoad} onError={vehicle?.onPhotoError}
        fallback={<span className="nvu-profile-summary-photo-empty"><Truck size={28} aria-hidden="true"/>
          <span>{vehicle ? "Foto do veículo não disponível" : "Nenhum veículo em operação"}</span></span>} />
      <div className="nvu-profile-summary-vehicle">
        <strong>{vehicle?.name || "Sem veículo em operação"}</strong>
        <span>{vehicle ? "Veículo atual" : "O veículo aparecerá ao receber uma operação."}</span>
      </div>
      <ProfileSummaryFigures trips={trips} loading={loading} start={start} end={end} figures={figures}/>
    </section>
    {shortcuts ? <div className="nvu-profile-company-row">{companyCard}{shortcuts}</div> : companyCard}
  </>;
}
