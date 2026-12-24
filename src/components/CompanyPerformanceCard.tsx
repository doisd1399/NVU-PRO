import React, { startTransition, useEffect, useMemo, useRef, useState } from "react";
import { ProfileRankingPerformanceCard } from "./ProfileRankingPerformanceCard";
import { filterTripsBySimulator, getFilteredTrips } from "../lib/metricsEngine";
import { normalizeTrip } from "../lib/tripNormalizer";
import { summarizeTripMoney } from "../lib/tripMoneySummary";
import type { CompanyProfilePresentation } from "./driver/DriverProfileSummary";
import { figuresKey } from "../lib/stableFigures";
import { useStableFigures } from "../hooks/useStableFigures";
import { scheduleBackgroundWork } from "../lib/backgroundWork";
import { runInSlices } from "../lib/sliceWork";

/** Até este tamanho as contas do cartão cabem num quadro e são feitas na hora. */
const DIRECT_TRIPS = 400;
const NO_TRIPS: any[] = [];
type CardInputs = { trips: any[]; companyId: string; companies: any[]; simulators: Record<string, unknown>[]; simulatorId?: string };
const sameInputs = (a: CardInputs | null, b: CardInputs) => Boolean(a) && a!.trips === b.trips && a!.companyId === b.companyId &&
  a!.companies === b.companies && a!.simulators === b.simulators && a!.simulatorId === b.simulatorId;

/** As mesmas contas do cartão (e do resumo do período), num pedaço do histórico: deixa guardado o que o redesenho vai usar. */
function warmCardSlice(inputs: CardInputs, from: number, to: number) {
  const normalized = inputs.trips.slice(from, to).map(normalizeTrip);
  const companyTrips = getFilteredTrips(normalized, undefined, undefined, inputs.companyId, undefined, inputs.companies, undefined, inputs.simulators);
  summarizeTripMoney(companyTrips);
  const own = filterTripsBySimulator(companyTrips, inputs.simulatorId, inputs.companies, inputs.simulators);
  summarizeTripMoney(getFilteredTrips(own));
}

/**
 * B157 no aparelho: ao chegar o histórico inteiro da empresa (~2.600 viagens) — ou ao abrir o perfil com ele já
 * carregado, ou ao chegar o catálogo de empresas — o cartão refazia todas as contas num redesenho só (888 ms no
 * laboratório com 4.260 viagens; 400–640 ms de script no aparelho, ao entrar no perfil da empresa).
 * Agora, com um histórico grande e novo, as contas são feitas antes, em pedaços pelo organizador de fundo (pausa ao
 * toque e no arraste), e o cartão só troca para o histórico novo quando tudo está guardado: o redesenho fica leve.
 * Enquanto isso o cartão continua com o que já mostrava da mesma empresa e simulador (ou "carregando", sem isso), e os
 * números não são dados como completos — nada é salvo de um histórico que não é o atual. As contas e os números são os
 * mesmos.
 */
function useWarmedCardInputs(inputs: CardInputs): { inputs: CardInputs; current: boolean } {
  const direct = inputs.trips.length <= DIRECT_TRIPS;
  const [warmed, setWarmed] = useState<CardInputs | null>(null);
  /** O que o cartão mostrou por último (contas prontas): continua na tela enquanto o histórico novo é preparado. */
  const shown = useRef<CardInputs | null>(null);
  const current = direct || sameInputs(warmed, inputs);
  const { trips, companyId, companies, simulators, simulatorId } = inputs;
  useEffect(() => {
    if (current) return undefined;
    const target: CardInputs = { trips, companyId, companies, simulators, simulatorId };
    let cancelled = false;
    const cancel = scheduleBackgroundWork("perfil-empresa:contas-do-historico", () =>
      runInSlices(trips.length, (from, to) => warmCardSlice(target, from, to), () => cancelled).then((done) => {
        if (done && !cancelled) startTransition(() => setWarmed(target));
      }), { priority: "high" });
    return () => {
      cancelled = true;
      cancel();
    };
  }, [current, trips, companyId, companies, simulators, simulatorId]);
  if (current) {
    shown.current = inputs;
    return { inputs, current: true };
  }
  const previous = shown.current && shown.current.companyId === companyId && shown.current.simulatorId === simulatorId ? shown.current : null;
  return { inputs: previous ?? { ...inputs, trips: NO_TRIPS }, current: false };
}

export interface CompanyPerformanceCardProps {
  historicoTrips: any[];
  globalHistoricoTrips?: any[];
  companyId: string;
  allCompanies: any[];
  simulatorId?: string;
  simulators?: Record<string, unknown>[];
  companiesLoading?: boolean;
  companyTripsLoading?: boolean;
  profilePresentation?: CompanyProfilePresentation;
  /** Dados completos já chegaram (histórico confirmado pelo servidor, catálogo e parcerias): só então os números são recalculados e salvos. */
  figuresSettled?: boolean;
}

export const CompanyPerformanceCard = React.memo(
  function CompanyPerformanceCard({
    historicoTrips,
    companyId,
    allCompanies,
    simulatorId,
    simulators = [],
    companyTripsLoading = false,
    profilePresentation,
    figuresSettled,
  }: CompanyPerformanceCardProps) {
    const warm = useWarmedCardInputs({ trips: historicoTrips, companyId, companies: allCompanies, simulators, simulatorId });
    const { trips: cardTrips, companies: cardCompanies, simulators: cardSimulators, simulatorId: cardSimulatorId } = warm.inputs;
    const allTimeCompanyTrips = useMemo(
      () => getFilteredTrips(
        cardTrips.map(normalizeTrip),
        undefined,
        undefined,
        companyId,
        undefined,
        cardCompanies,
        undefined,
        cardSimulators,
      ),
      [cardCompanies, companyId, cardTrips, cardSimulators],
    );
    const ownTrips = useMemo(
      () =>
        filterTripsBySimulator(
          allTimeCompanyTrips,
          cardSimulatorId,
          cardCompanies,
          cardSimulators,
        ),
      [cardCompanies, allTimeCompanyTrips, cardSimulatorId, cardSimulators],
    );
    const careerMoneyGroups = useMemo(() => summarizeTripMoney(allTimeCompanyTrips), [allTimeCompanyTrips]);
    const settled = Boolean(figuresSettled) && warm.current;
    const ownTripsLoading = companyTripsLoading || (!warm.current && cardTrips === NO_TRIPS);
    const comparableCareerValue = careerMoneyGroups.length === 1 &&
      careerMoneyGroups[0].currencyStatus === "known" &&
      careerMoneyGroups[0].value !== null &&
      careerMoneyGroups[0].missingValueTrips === 0
      ? careerMoneyGroups[0].value
      : 0;
    // Preserve the existing career formula only when every amount is in one
    // known currency; mixed/unknown trips contribute no monetary component.
    const liveXp = Math.floor(
      allTimeCompanyTrips.length * 10 + comparableCareerValue * 0.1,
    );
    // Carreira salva: com o cache de viagens parcial (limite local) o XP calculado na hora seria menor e "pularia" ao completar.
    const stabilityKey = profilePresentation?.viewerId && figuresSettled !== undefined ? figuresKey(profilePresentation.viewerId, `company:${companyId}:${simulatorId || "all"}`) : "";
    const xp = useStableFigures(stabilityKey ? `${stabilityKey}:xp` : "", liveXp, settled);
    return (
      <ProfileRankingPerformanceCard
        participantId={companyId}
        companyId={companyId}
        companyProfile
        profilePresentation={profilePresentation}
        stability={stabilityKey ? { key: `${stabilityKey}`, settled } : undefined}
        simulatorId={simulatorId}
        companies={allCompanies}
        simulators={simulators}
        ownTrips={ownTrips}
        ownTripsLoading={ownTripsLoading}
        career={{
          level: Math.floor(xp / 1000) + 1,
          xp,
          progress: (xp % 1000) / 10,
        }}
      />
    );
  },
);
