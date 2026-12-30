import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useOperationalStore, useSessionStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { useTripHistory } from "../../hooks/useTripHistory";
import { auth } from "../../lib/firebase";
import { deriveCurrentOperationProgress, selectCanonicalOperationTrips } from "../../lib/currentOperation";
import { workTiming } from "../../lib/assistant/appFacts";
import { managementOperationOf } from "../../lib/managementOperation";
import { applySimulatorCurrencyContext, normalizeTrip } from "../../lib/metricsEngine";
import { resolveSimulatorId } from "../../lib/resolveSimulator";
import { canManageCompanyOperations } from "../../lib/seniorOperationSupport";
import { OperationInfoSheet, type OperationInfoAction } from "../admin/management/OperationInfoSheet";
import { OperationActions, type OperationRequest } from "./OperationActions";
import type { OperationFact, OperationTab } from "./OperationSheet";
import { payFacts } from "./payFacts";

const NONE: never[] = [];
/** Quem pode trocar o veículo e cancelar: administradores da empresa e o Sênior que está dentro dela (suporte direto). */
export function useCanManageOperations(companyId: string) {
  const { currentUser, seniorCompanyId } = useSessionStore(), { companies, allCompanyMembers } = useCompanyStore();
  const seniorAccess = (() => { try { return sessionStorage.getItem("seniorAccess") === "true"; } catch { return false; } })();
  return canManageCompanyOperations({ viewerIds: [auth.currentUser?.uid, currentUser?.id], company: companies.find((c) => c.id === companyId), members: allCompanyMembers as never[], seniorCompanyId, seniorAccess });
}

/**
 * Um trabalho aberto em qualquer lugar do app: informações, resultados e as opções dele. Lê o registro do trabalho e as viagens
 * confirmadas; `own` é o próprio motorista vendo o trabalho dele, sem as opções da empresa.
 */
export function OperationDesk({ jobId, start = "info", own = false, now, history, returnTo, facts, context, sheetId, known, children, onClose }: {
  jobId: string; start?: OperationTab; own?: boolean; now: number; /** viagens que a tela já leu; sem elas a folha lê só as deste trabalho */ history?: { trips: any[]; loading: boolean };
  /** para onde o perfil do motorista volta */ returnTo?: string; facts?: OperationFact[]; context?: string; /** id do diálogo, para o botão que o abre */ sheetId?: string; /** a página já mostra as informações: só as opções */ known?: boolean; children?: React.ReactNode; onClose: () => void;
}) {
  const navigate = useNavigate(), { currentUser } = useSessionStore(), { companies, allCompanyMembers, allCompanyMembersReady } = useCompanyStore();
  const { jobs, contracts, vehicles, trailers, simulators, users } = useOperationalStore();
  const [tab, setTab] = useState<OperationTab>(start), [request, setRequest] = useState<OperationRequest | null>(null);
  const job = jobs.find((row) => row.id === jobId) as any, companyId = String(job?.companyId || job?.empresaId || ""), company = companies.find((row) => row.id === companyId) as any, manage = useCanManageOperations(companyId);
  const ids = useMemo(() => [...new Set([jobId, String(job?.operationId || "")])].filter(Boolean).sort(), [jobId, job?.operationId]);
  const read = useTripHistory(companyId, { userId: currentUser?.id, companyView: !own, jobIds: ids, enabled: !history && !!companyId });
  const all = (history ? history.trips : read.historicoTrips || NONE) as any[], loading = (history ? history.loading : read.loading) && !all.length;
  const trips = useMemo(() => job ? selectCanonicalOperationTrips(job, all, String(job.driverId || job.motoristaId || job.assignedDriverId || "")).map((trip) => applySimulatorCurrencyContext(normalizeTrip(trip), companies, simulators)) : [], [job, all, companies, simulators]);
  const operation = useMemo(() => {
    if (!job) return undefined;
    const driverId = String(job.driverId || job.motoristaId || job.assignedDriverId || ""), find = (rows: any[] | undefined) => (id: string) => (rows || []).find((row) => row.id === id);
    return managementOperationOf({ ...job, driverId, companyId }, {
      company, companies, simulators: simulators as any[], simulatorId: company ? resolveSimulatorId(company, simulators, companies) : "", contracts, members: allCompanyMembers as any[], membersReady: Boolean(allCompanyMembersReady),
      user: (id) => (users || []).find((row) => row.id === id) || (id === currentUser?.id ? currentUser : undefined), vehicle: find(vehicles), trailer: find(trailers),
      // Só com as viagens deste trabalho lidas aqui: o carimbo do servidor vale enquanto elas não chegam (o mesmo número dos cartões).
    }, Math.max(history ? 0 : Number(job.progress) || 0, deriveCurrentOperationProgress(job, trips as never, driverId)), now);
  }, [job, !history, companyId, company, companies, simulators, contracts, vehicles, trailers, users, currentUser, allCompanyMembers, allCompanyMembersReady, trips, now]);
  const timing = useMemo(() => job ? { ...workTiming(job), done: job.status === "completed" } : undefined, [job]);
  if (!operation) return null;
  const act = (action: OperationInfoAction) => {
    if (action !== "profile") { setRequest({ kind: action, id: jobId }); return; }
    onClose(); navigate(`/admin/driver/${operation.driverId}/perfil`, { state: { returnUrl: returnTo || "/admin/fleet", companyId } });
  };
  return <>
    <OperationInfoSheet id={sheetId} operation={operation} now={now} own={own} canManage={!own && manage} trips={trips as unknown as Record<string, unknown>[]} loading={loading} tab={tab} onTab={setTab} facts={facts || (job.tripReward ? payFacts(job.tripReward) : undefined)} context={context} known={known} timing={timing} onAction={act} onClose={onClose}>{children}</OperationInfoSheet>
    <OperationActions request={request} onRequest={setRequest} operationOf={(id) => id === jobId ? operation : undefined} canManage={!own && manage} companyTrips={all} loading={loading} error={history ? undefined : read.error} onCancelled={onClose} />
  </>;
}
