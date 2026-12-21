import { useMemo } from "react";
import { useOperationalStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { selectCanonicalOperationTrips } from "../../lib/currentOperation";
import { operationJobTimestamp } from "../../lib/operationResultSummary";
import { isWithinHistoryPeriod } from "../../lib/tripHistoryEngine";
import { normalizeTrip } from "../../lib/tripNormalizer";
import { OperationHistoryList } from "../driver/OperationHistoryList";

/**
 * 1.0.712: histórico de operações na Atividade da empresa. Mesmo card do histórico do motorista, com o motorista
 * responsável em cada operação. Só operações concluídas da própria empresa (sem "Operação atual": a empresa administra,
 * não executa). Filtros de motorista e período vêm do Histórico.
 */
export function CompanyOperationHistory({ companyId, trips, driverId, period, driverNames }: {
  companyId: string;
  trips: any[];
  driverId?: string;
  period: { periodPreset?: string; customStartDate?: string; customEndDate?: string };
  driverNames: Map<string, string>;
}) {
  const { jobs, contracts, vehicles, trailers, simulators } = useOperationalStore();
  const { companies } = useCompanyStore();
  const maps = useMemo(() => ({
    contracts: new Map((contracts as any[]).map(item => [item.id, item])),
    vehicles: new Map((vehicles as any[]).map(item => [item.id, item])),
    trailers: new Map((trailers as any[]).map(item => [item.id, item])),
  }), [contracts, vehicles, trailers]);
  const company = useMemo(() => (companies as any[]).find(item => item.id === companyId), [companies, companyId]);

  const { list, progress } = useMemo(() => {
    // Data da operação: conclusão gravada ou, sem ela, a última viagem confirmada da própria operação.
    const lastTrip = new Map<string, number>();
    const scoped = (jobs as any[]).filter(job => companyId && job.companyId === companyId && job.status === "completed"
      && (!driverId || String(job.driverId || "") === driverId));
    const progress = new Map<string, number>();
    for (const job of scoped) {
      const own = selectCanonicalOperationTrips(job, trips, String(job.driverId || ""));
      progress.set(String(job.id), own.length);
      const last = own.reduce((max: number, trip: any) => Math.max(max, normalizeTrip(trip).metricDate?.getTime?.() || 0), 0);
      if (last) lastTrip.set(String(job.id), last);
    }
    const list = scoped
      .map(job => ({ job, at: operationJobTimestamp(job, lastTrip) }))
      .filter(({ at }) => isWithinHistoryPeriod(at, period))
      .sort((a, b) => b.at - a.at)
      .map(({ job }) => job);
    return { list, progress };
  }, [jobs, companyId, driverId, trips, period.periodPreset, period.customStartDate, period.customEndDate]);

  return <div className="nvu-company-ops-history" data-testid="company-operation-history">
    <OperationHistoryList jobs={list} contractsMap={maps.contracts} vehiclesMap={maps.vehicles} trailersMap={maps.trailers}
      simulators={simulators as unknown[]} fallbackCompany={company} trips={trips} allCompanies={companies as any[]}
      progressByJobId={progress} driverName={job => driverNames.get(String(job.driverId || "")) || job.driverName || job.motoristaName || "Motorista"}
      emptyText={driverId ? "Nenhuma operação concluída por este motorista no período." : "Nenhuma operação concluída no período."} />
  </div>;
}
