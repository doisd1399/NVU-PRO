import { useNotificationStore } from "../../../context/NotificationsContext";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useActivityStore, useOperationalStore, useSessionStore } from "../../../context/AppContext";
import { useCompanyStore } from "../../../context/CompanyContext";
import { pendingRecruitment } from "../../../lib/recruitmentPending";
import { ManagementDashboard, type ManagementAction } from "../../../components/admin/management/ManagementDashboard";
import { ManagementDialog } from "../../../components/admin/management/ManagementDialog";
import { ManagementActiveJobs } from "../../../components/admin/management/ManagementActiveJobs";
import { OperationInfoSheet, type OperationInfoAction } from "../../../components/admin/management/OperationInfoSheet";
import { OperationTripsSheet } from "../../../components/admin/management/OperationTripsSheet";
import { OperationResultsPage } from "../../../components/admin/management/OperationResultsPage";
import AssignJobAssetPicker from "../../../components/admin/AssignJobAssetPicker";
import { countFleetAssetUsage } from "../../../lib/fleetUsage";
import type { ManagementOperation } from "../../../components/admin/management/ManagementOperationCard";
import { RankingPeriodModal } from "../../../components/RankingPeriodModal";
import { useTripHistory } from "../../../hooks/useTripHistory";
import { auth } from "../../../lib/firebase";
import { useOperationalGoal } from "../../../hooks/useOperationalGoal";
import { useNetworkOnline, useOfflineNotice } from "../../../hooks/useNetworkOnline";
import { managementCacheKey, readManagementCache, writeManagementCache } from "../../../lib/managementOfflineCache";
import { deriveCurrentOperationProgress, selectCanonicalOperationTrips } from "../../../lib/currentOperation";
import { operationDateMs, resolveOperationContract } from "../../../lib/operationResultSummary";
import { normalizeTrip, calculateWeeklyMetrics, getWeeklyRange, getMonthlyRange, applySimulatorCurrencyContext } from "../../../lib/metricsEngine";
import { isTrailerlessSimulator, resolveSimulatorId } from "../../../lib/resolveSimulator";
import { resolveVehiclePhotoOperationSimulatorId } from "../../../lib/vehiclePhotoIdentity";
import { resolveSimulatorDisplayLabel } from "../../../lib/simulatorOptions";
import { resolveDriverPhoto } from "../../../lib/resolveDriverPhoto";
import { StableImage } from "../../../components/common/StableImage";
import { formatDriverName } from "../../../lib/utils";
import { formatHistoryMoney } from "../../../lib/tripMoneyPresentation";
import { rankingPickerDateFromKey, type RankingPeriodSelection } from "../../../lib/rankingPeriodSelection";
import { getRankingUtcCustomRange } from "../../../lib/rankingPeriods";
import { preloadImages } from "../../../lib/imageCache";
import { formatGoalAmount, formatGoalDraft, parseGoalAmount } from "../../../lib/goalMoneyInput";
import { goalCurrencySymbol, goalRevenueIn, resolveGoalCurrency } from "../../../lib/goalCurrency";
import { gameCurrencyOf } from "../../../lib/gameCurrency";
import { commitNavigation } from "../../../lib/navigationTransition";
import { preloadFleetPanel, preloadRoute } from "../../../lib/routePreload";
import { canManageCompanyOperations, isDriverOutsideCompany } from "../../../lib/seniorOperationSupport";
import { isRunningJobStatus } from "../../../lib/jobStatus";
import { usePartnerships } from "../../../hooks/usePartnerships";
import { warmCompanyRewards } from "../../../hooks/useRewards";
import { usePartnershipTripsReady } from "../../../hooks/usePartnershipTrips";
import { useVisibleDriverIdentity } from "../../../hooks/useVisibleDriverIdentity";
import { usePartnershipAlerts } from "../../../hooks/usePartnershipAlerts";
import { partnershipOperation } from "../../../lib/partnershipOperation";
import { PartnershipInfoSheet } from "../../../components/partnerships/PartnershipInfoSheet";

type SummaryPeriod = "semana" | "mensal" | "personalizado";
const dateFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });
const dayFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
const monthFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", month: "long", year: "numeric" });
// 1.0.713: um formatador só (criar um Intl.DateTimeFormat a cada chamada custava vários ms por render da Central no aparelho).
const dateKeyFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
const dateKey = (date: Date) => dateKeyFormat.format(date);

function savedSummaryPeriod(key: string, companyId: string) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || sessionStorage.getItem(`nvu-central-gestao-period:${companyId}`) || "{}");
    const dates = rankingPickerDateFromKey(saved.startDate || "") && rankingPickerDateFromKey(saved.endDate || "") && saved.startDate <= saved.endDate;
    return { period: (saved.period === "semana" ? "semana" : saved.period === "personalizado" && dates ? "personalizado" : "mensal") as SummaryPeriod, startDate: dates ? saved.startDate : dateKey(new Date()), endDate: dates ? saved.endDate : dateKey(new Date()) };
  } catch { return { period: "mensal" as SummaryPeriod, startDate: dateKey(new Date()), endDate: dateKey(new Date()) }; }
}

/** Data adapter only. Both mobile and desktop mount the new management view. */
/** "há 5 min", "há 2 h", "há 3 dias": quando o motorista pediu (vazio se a data não vier). */
function requestedAgo(value: unknown): string {
  const at = operationDateMs(value); if (!at) return "";
  const minutes = Math.max(0, Math.round((Date.now() - at) / 60000));
  if (minutes < 1) return "agora há pouco";
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.round(minutes / 60); if (hours < 24) return `há ${hours} h`;
  const days = Math.round(hours / 24); return `há ${days} ${days === 1 ? "dia" : "dias"}`;
}
const driverInitials = (name: string) => name.split(/\s+/).map(word => word[0]).filter(Boolean).slice(0, 2).join("").toUpperCase();

/** Pré-carregamento: página que cada opção da Central abre (a navegação continua explícita em onAction) e painel da Frota das opções internas. */
const managementRoutes: Partial<Record<ManagementAction, string>> = {
  assign: "/admin/assign", activeJobs: "/admin/trabalhos-ativos", partnerships: "/admin/parcerias", rewards: "/admin/recompensas", competitions: "/admin/competicoes",
};
const managementPanels: Partial<Record<ManagementAction, string>> = { operations: "contracts", teams: "drivers", fleet: "vehicles", hr: "hr", trips: "history" };
/** Ao tocar numa opção: o código do destino começa a carregar antes do clique terminar. */
const prepareManagementAction = (action: ManagementAction) => {
  const route = managementRoutes[action], panel = managementPanels[action];
  if (route) void preloadRoute(route).catch(() => undefined);
  if (panel) void preloadFleetPanel(panel).catch(() => undefined);
};

export default function OperationsTab({ active = true, view = "central", resultsId: controlledResultsId, onResultsChange, filterIds }: {
  /** Abertura vinda do assistente de voz: mostra só os trabalhos citados no aviso. */ filterIds?: readonly string[] | null;
  active?: boolean; /** "jobs": a página própria de Trabalhos ativos (só a lista e as janelas das operações). */ view?: "central" | "jobs";
  /** Página de resultados de uma operação (controlada pela página, que troca o título). */ resultsId?: string | null; onResultsChange?: (id: string | null) => void;
}) {
  const { currentUser, seniorCompanyId } = useSessionStore();
  const { companies, activeCompanyId, allCompanyMembers, allCompanyMembersReady, recruitmentApplications, driverRequests } = useCompanyStore();
  const { users, contracts, jobs, vehicles, trailers, simulators, sequences, cancelJob, changeJobVehicle, rejectJobDemand, operationalDataReady, operationalDataRefreshing } = useOperationalStore();
  const { jobDemands } = useActivityStore();
  const navigate = useNavigate();
  const { notifications } = useNotificationStore();
  const viewerId = auth.currentUser?.uid || currentUser?.id || "";
  const periodStorageKey = `nvu-central-period:${encodeURIComponent(viewerId)}:${encodeURIComponent(activeCompanyId || "")}`;
  const initialPeriod = useMemo(() => savedSummaryPeriod(periodStorageKey, activeCompanyId || ""), [periodStorageKey]);
  const [now, setNow] = useState(() => new Date());
  const [resumoPeriod, setResumoPeriod] = useState<SummaryPeriod>(initialPeriod.period);
  const [resumoStartDate, setResumoStartDate] = useState(() => initialPeriod.startDate);
  const [resumoEndDate, setResumoEndDate] = useState(() => initialPeriod.endDate);
  const [periodOwner, setPeriodOwner] = useState(periodStorageKey);
  const [periodOpen, setPeriodOpen] = useState(false);
  const [infoId, setInfoId] = useState<string | null>(null);
  const [jobToCancel, setJobToCancel] = useState<string | null>(null);
  const [tripsId, setTripsId] = useState<string | null>(null);
  const [localResultsId, setLocalResultsId] = useState<string | null>(null);
  const resultsId = controlledResultsId !== undefined ? controlledResultsId : localResultsId, setResultsId = onResultsChange || setLocalResultsId;
  const [vehicleJobId, setVehicleJobId] = useState<string | null>(null);
  const [vehicleAttempt, setVehicleAttempt] = useState<{ jobId: string; vehicleId: string; status: "saving" | "error"; message: string } | null>(null);
  const vehicleSaveRef = useRef(false);
  const cancelSaveRef = useRef(false);
  const [cancelSaving, setCancelSaving] = useState(false);
  const [cancelError, setCancelError] = useState("");
  const [requestsOpen, setRequestsOpen] = useState(false);
  const [requestError, setRequestError] = useState("");
  const [goalSaveError, setGoalSaveError] = useState("");
  const [goalOpen, setGoalOpen] = useState(false);
  const [goalDraft, setGoalDraft] = useState("");
  const [goalSaving, setGoalSaving] = useState(false);

  useEffect(() => {
    if (active) return;
    setInfoId(null); setJobToCancel(null); setTripsId(null); setResultsId(null); setVehicleJobId(null); setGoalOpen(false); setPeriodOpen(false); setRequestsOpen(false);
  }, [active]);
  useEffect(() => {
    if (!active) return;
    // 1.0.711: o relógio da Central tem precisão de minuto. Voltar à Central no mesmo minuto mantém o mesmo valor e,
    // com ele, as listas e os cálculos já prontos (antes, cada volta refazia todos os cartões das operações).
    const tick = () => setNow(current => Math.floor(current.getTime() / 60_000) === Math.floor(Date.now() / 60_000) ? current : new Date());
    tick();
    const timer = window.setInterval(tick, 60_000);
    return () => window.clearInterval(timer);
  }, [active]);
  useEffect(() => {
    setInfoId(null); setJobToCancel(null); setTripsId(null); setVehicleJobId(null); setGoalOpen(false); setPeriodOpen(false);
    setResumoPeriod(initialPeriod.period); setResumoStartDate(initialPeriod.startDate); setResumoEndDate(initialPeriod.endDate);
    setPeriodOwner(periodStorageKey);
  }, [periodStorageKey]);
  useEffect(() => {
    if (!activeCompanyId || periodOwner !== periodStorageKey) return;
    try { localStorage.setItem(periodStorageKey, JSON.stringify({ period: resumoPeriod, startDate: resumoStartDate, endDate: resumoEndDate })); }
    catch { /* Selection persistence cannot block the view. */ }
  }, [activeCompanyId, periodOwner, periodStorageKey, resumoPeriod, resumoStartDate, resumoEndDate]);

  const activeCompany = companies.find(company => company.id === activeCompanyId);
  const selectedSimulatorId = useMemo(() => activeCompany ? resolveSimulatorId(activeCompany, simulators, companies) : "", [activeCompany, simulators, companies]);
  const businessDay = dateKey(now);
  const range = useMemo(() => resumoPeriod === "semana" ? getWeeklyRange(now) : resumoPeriod === "mensal" ? getMonthlyRange(now) : getRankingUtcCustomRange(resumoStartDate, resumoEndDate), [resumoPeriod, resumoStartDate, resumoEndDate, businessDay]);
  // 1.0.711: ganhos, viagens e meta só aparecem na Central. A página Trabalhos ativos (view "jobs") usa a mesma lógica das
  // operações, mas não recalcula as métricas de todo o histórico a cada abertura (era o maior custo ao abrir a página).
  const summaryView = view !== "jobs";
  // B138: a Central não lê mais o histórico inteiro da empresa. O progresso das operações vem só das viagens das
  // operações abertas (jobId: é o que liga uma viagem à operação) e os ganhos/viagens/meta só do período escolhido.
  // Os números são os mesmos: as viagens de fora não entravam em nenhum dos dois cálculos.
  const openJobKey = useMemo(() => [...new Set([
    ...jobs.filter(job => job.companyId === activeCompanyId && (job.status === "pending" || isRunningJobStatus(job.status)) && (job as any).deleted !== true)
      // O progresso conta as viagens cujo jobId é a operação (operationId, ou o id do trabalho): as duas chaves entram.
      .flatMap(job => [String(job.id || ""), String(job.operationId || "")]),
    // Viagens e Resultados abertos (também de operação já encerrada) entram com as duas chaves.
    ...jobs.filter(job => job.id === tripsId || job.id === resultsId).flatMap(job => [String(job.id || ""), String(job.operationId || "")]),
    tripsId || "", resultsId || "",
  ].filter(Boolean))].sort().join(","), [jobs, activeCompanyId, tripsId, resultsId]);
  const openJobIds = useMemo(() => openJobKey ? openJobKey.split(",") : [], [openJobKey]);
  const periodWindow = useMemo(() => ({ startMs: range.start.getTime(), endMs: range.end.getTime() }), [range]);
  const jobHistory = useTripHistory(activeCompanyId, { userId: currentUser?.id, companyView: true, jobIds: openJobIds });
  const periodHistory = useTripHistory(activeCompanyId, { userId: currentUser?.id, companyView: true, enabled: summaryView, metricWindow: periodWindow });
  const historicoTrips = jobHistory.historicoTrips || [];
  const periodTrips = periodHistory.historicoTrips || [];
  const historyLoading = jobHistory.loading || (summaryView && periodHistory.loading);
  const historyRefreshing = jobHistory.refreshing || (summaryView && periodHistory.refreshing);
  const historyError = jobHistory.error || (summaryView ? periodHistory.error : null);
  const normalizedTrips = useMemo(() => summaryView ? periodTrips.map((trip: any) => normalizeTrip({ ...trip, id: trip.id || trip.idViagem })) : [], [periodTrips, summaryView]);
  const metrics = useMemo(() => calculateWeeklyMetrics(normalizedTrips, range.start, range.end, activeCompanyId, selectedSimulatorId, companies, undefined, simulators), [normalizedTrips, range, activeCompanyId, selectedSimulatorId, companies, simulators]);
  // Moeda do jogo do simulador da empresa (ETS2 €, ATS US$, demais R$), também para o zero e a meta de um período sem viagens.
  const selectedSimulator = (simulators as Record<string, unknown>[]).find(item => String(item.id ?? "") === selectedSimulatorId);
  const nativeCurrency = gameCurrencyOf(selectedSimulatorId, selectedSimulator?.code, selectedSimulator?.slug, selectedSimulator?.key, selectedSimulator?.name, (activeCompany as Record<string, unknown> | undefined)?.simulatorName);
  const earnings = useMemo(() => {
    const earnings = metrics.moneyGroups.filter(group => group.currencyStatus === "known" && group.currency).map(group => formatHistoryMoney(group.value, group.currency, group.currencyStatus));
    const unresolvedTrips = metrics.moneyGroups.filter(group => group.currencyStatus !== "known").reduce((count, group) => count + group.tripCount, 0);
    if (unresolvedTrips) earnings.push(`${unresolvedTrips} ${unresolvedTrips === 1 ? "viagem" : "viagens"} sem moeda`);
    if (!earnings.length) earnings.push(formatHistoryMoney(0, nativeCurrency, "known"));
    return earnings;
  }, [metrics, nativeCurrency]);
  // The goal is in the currency the company really earns in this period (US$ for ATS, € for ETS2, R$ for receipts); other currencies never inflate its progress.
  const goalCurrency = resolveGoalCurrency(selectedSimulatorId, metrics.moneyGroups, nativeCurrency);
  const goalRevenue = goalRevenueIn(metrics.moneyGroups, goalCurrency);
  const goalDocumentId = `${activeCompanyId}__${selectedSimulatorId || "unknown"}__${dateKey(range.start).replaceAll("-", "")}_${dateKey(range.end).replaceAll("-", "")}`;
  const identities = [viewerId, currentUser?.id].filter(Boolean);
  const canManageGoal = Boolean(viewerId && activeCompanyId && (identities.includes(activeCompany?.ownerId) || identities.includes(activeCompany?.userId) || allCompanyMembers.some(member => member.companyId === activeCompanyId && identities.includes(member.userId) && member.status === "active" && (member.roles?.includes("admin") || member.roles?.includes("owner" as any)))));
  // Cancelar trabalho e trocar veículo: administradores da empresa e o Sênior que está dentro desta empresa (suporte direto).
  const seniorAccess = (() => { try { return sessionStorage.getItem("seniorAccess") === "true"; } catch { return false; } })();
  const canManageOperations = canManageCompanyOperations({ viewerIds: identities, company: activeCompany, members: allCompanyMembers as any[], seniorCompanyId, seniorAccess });
  const cacheScope = { viewerId, companyId: activeCompanyId || "", simulatorId: selectedSimulatorId, periodId: goalDocumentId };
  const goal = useOperationalGoal(cacheScope, goalDocumentId, summaryView && canManageGoal);
  const { target: goalTarget, loading: goalLoading, error: goalError } = goal;
  const online = useNetworkOnline();
  // Avisos de "sem conexão" só numa queda que dura (não na volta do segundo plano); as regras seguem `online`.
  const offlineNotice = useOfflineNotice();
  const saveOperationalGoal = async () => {
    const amount = parseGoalAmount(goalDraft);
    setGoalSaving(true); setGoalSaveError("");
    try {
      if (!Number.isFinite(amount)) throw new Error("Informe uma meta maior que zero, no formato 200.000,00.");
      goal.save(amount, `range:${dateKey(range.start)}:${dateKey(range.end)}`);
      setGoalOpen(false);
    } catch (error) { setGoalSaveError(error instanceof Error ? error.message : "Não foi possível salvar a meta."); }
    finally { setGoalSaving(false); }
  };

  const partnershipState = usePartnerships(activeCompanyId);
  // Foto do motorista de OUTRA empresa (contratante vendo a operação executada): vem do perfil público.
  const partnershipDrivers = useVisibleDriverIdentity(partnershipState.rows.map(row => row.driverId || ""), Boolean(activeCompanyId));
  // Build this index once per history update, independently of roster, clock and fleet changes.
  const tripsByJob = useMemo(() => {
    const tripsByJob = new Map<string, any[]>();
    for (const trip of historicoTrips) {
      for (const key of new Set([trip.jobId, trip.operationId].map(value => String(value || "")).filter(Boolean))) {
        const group = tripsByJob.get(key) || []; group.push(trip); tripsByJob.set(key, group);
      }
    }
    return tripsByJob;
  }, [historicoTrips]);
  // Viagens feitas de cada trabalho: depende só dos trabalhos, das operações e do histórico (não do relógio), então a
  // atualização de minuto dos prazos não percorre o histórico de novo.
  const completedByJob = useMemo(() => {
    const completedByJob = new Map<string, number>();
    for (const job of jobs) {
      if (job.companyId !== activeCompanyId || !(job.status === "pending" || isRunningJobStatus(job.status)) || (job as any).deleted === true) continue;
      const operationTrips = [...(tripsByJob.get(job.id) || []), ...(job.operationId && job.operationId !== job.id ? tripsByJob.get(job.operationId) || [] : [])];
      completedByJob.set(job.id, deriveCurrentOperationProgress(job, operationTrips, job.driverId));
    }
    return completedByJob;
  }, [jobs, activeCompanyId, tripsByJob]);
  const jobOperations = useMemo<ManagementOperation[]>(() => {
    const partnershipById = new Map(partnershipState.rows.map(row => [row.id, row] as const));
    const partnershipInfo = (id: string, role: "contractor" | "executor") => {
      const row = partnershipById.get(id);
      return { id, role, contractorName: row?.contractorName || "Contratante", executorName: row?.executorName || "Executora" };
    };
    const userMap = new Map(users.map(user => [user.id, user]));
    const vehicleMap = new Map(vehicles.map(vehicle => [vehicle.id, vehicle]));
    const trailerMap = new Map(trailers.map(trailer => [trailer.id, trailer]));
    // Todo trabalho pendente ou em execução da empresa, não só o "atual" de cada motorista: um trabalho em andamento que nenhuma tela
    // lista, mas que o servidor conta, impede o motorista de iniciar outro e ninguém consegue cancelá-lo.
    return jobs.filter(job => job.companyId === activeCompanyId && (job.status === "pending" || isRunningJobStatus(job.status)) && (job as any).deleted !== true).map(job => {
      const contract = resolveOperationContract(job, contracts);
      const driver = userMap.get(job.driverId);
      const vehicle = vehicleMap.get(job.vehicleId);
      const snapshot = job as any;
      const showTrailer = snapshot.intelligenceKind ? snapshot.intelligenceKind === "carreta" : !isTrailerlessSimulator(contract || activeCompany, simulators as unknown[]);
      const trailer = trailerMap.get(job.trailerId || contract?.trailerId);
      const simulatorId = resolveVehiclePhotoOperationSimulatorId(job, activeCompany, "", simulators as any[], companies as any[], vehicle ? [vehicle] : []);
      const simulator = simulators.find(value => String(value.id) === String(simulatorId || selectedSimulatorId));
      const due = operationDateMs(job.dueAt || job.deadlineDate);
      const diff = due - now.getTime();
      const completed = completedByJob.get(job.id) ?? 0;
      const required = Math.max(0, Number(contract?.totalDeliveries) || 0);
      const state = job.status === "pending" ? "pending" : job.status === "awaiting_completion" ? "ready" : job.status === "delayed" || (due > 0 && diff < 0) ? "overdue" : "active";
      return {
        id: job.id, companyId: job.companyId, companyName: activeCompany?.companyName || "Empresa",
        driverId: job.driverId, driverName: formatDriverName(driver?.name || snapshot.driverName || "Motorista"), driverPhoto: resolveDriverPhoto(driver),
        contractId: job.contractId, name: contract?.name || snapshot.contractName || "Operação", missionName: snapshot.missionName || "", vehicleId: job.vehicleId || snapshot.vehicleSnapshot?.id || "",
        vehicleName: vehicle?.name || snapshot.vehicleName || snapshot.vehicleSnapshot?.name || "Veículo não confirmado",
        trailerName: trailer?.name || snapshot.trailerName, vehiclePaint: vehicle?.paintCode, trailerPaint: trailer?.paintCode, showTrailer,
        simulatorId, simulatorLabel: resolveSimulatorDisplayLabel(simulator || { id: simulatorId || selectedSimulatorId }),
        completed, required, remaining: Math.max(0, required - completed), progress: required ? Math.min(100, Math.max(0, Math.round(completed / required * 100))) : 0,
        deadline: due ? dateFormat.format(new Date(due)) : "Não definido", deadlineTimestamp: due,
        timeRemaining: !due ? "Não definido" : diff <= 0 ? "Prazo vencido" : `${Math.floor(diff / 86400000)}d · ${Math.floor(diff / 3600000) % 24}h · ${Math.floor(diff / 60000) % 60}min`,
        nearDeadline: Boolean(due && diff <= 2 * 86400000), state, jobStatus: String(job.status || ""),
        driverOutsideCompany: isDriverOutsideCompany({ driverId: job.driverId, company: activeCompany, members: allCompanyMembers as any[], membersReady: Boolean(allCompanyMembersReady) }),
        ...(snapshot.partnershipId ? { partnership: partnershipInfo(String(snapshot.partnershipId), "executor") } : {}),
      };
    });
  }, [activeCompany, activeCompanyId, allCompanyMembers, allCompanyMembersReady, companies, contracts, completedByJob, jobs, now, partnershipState.rows, selectedSimulatorId, simulators, trailers, users, vehicles]);
  // Contratante: a operação executada por outra empresa aparece em "Trabalhos ativos" lida do documento da parceria (somente leitura).
  // O mesmo mapeamento e o mesmo card são usados na página de Parcerias B2P.
  const partnershipOperations = useMemo<ManagementOperation[]>(() => partnershipState.rows
    .filter(row => row.contractorCompanyId === activeCompanyId && row.jobId && (row.status === "accepted" || row.status === "active"))
    .map(row => partnershipOperation(row, {
      me: activeCompanyId || "", companyName: activeCompany?.companyName || "Empresa", now: now.getTime(),
      simulatorLabel: resolveSimulatorDisplayLabel(simulators.find(value => String(value.id) === String(row.simulatorId)) || { id: row.simulatorId }),
      driverPhoto: partnershipDrivers[row.driverId || ""]?.profilePhotoURL || undefined,
    })), [activeCompany, activeCompanyId, now, partnershipState.rows, partnershipDrivers, simulators]);
  const operations = useMemo(() => [...jobOperations, ...partnershipOperations], [jobOperations, partnershipOperations]);
  type CentralSnapshot = { earnings: string[]; tripCount: number; goalRevenue: number; operations: ManagementOperation[] };
  const summaryKey = managementCacheKey("summary", cacheScope);
  const [lastSnapshot, setLastSnapshot] = useState<{ key: string; value: CentralSnapshot; savedAt: number } | null>(null);
  const diskSnapshot = useMemo(() => readManagementCache<CentralSnapshot>("summary", cacheScope), [summaryKey]);
  const cached = lastSnapshot?.key === summaryKey ? lastSnapshot : diskSnapshot;
  const validCached = cached && Array.isArray(cached.value.earnings) && Array.isArray(cached.value.operations) && Number.isFinite(cached.value.tripCount) ? cached : null;
  const snapshotSignature = useMemo(() => summaryView ? JSON.stringify({
    earnings, tripCount: metrics.filteredTrips.length, goalRevenue, operations,
  }) : "", [summaryView, earnings, metrics.filteredTrips.length, goalRevenue, operations]);
  // Ganhos e viagens vêm de fontes que respondem separadas: as duas escutas do histórico (companyId e empresaId) e o
  // livro das parcerias. Os números só valem quando todas responderam; antes disso a Central mostra a última foto
  // completa (cache) ou o estado de carregamento — nunca um zero provisório nem um total parcial.
  const partnershipTripsReady = usePartnershipTripsReady(activeCompanyId || "");
  const historyComplete = !historyLoading && !historyRefreshing && !historyError && partnershipTripsReady;
  useEffect(() => {
    // Só a Central grava a foto do resumo: em Trabalhos ativos as métricas não são calculadas (gravaria ganhos zerados).
    if (!summaryView || !summaryKey || !online || !operationalDataReady || operationalDataRefreshing || !historyComplete) return;
    const value = JSON.parse(snapshotSignature) as CentralSnapshot;
    // A foto em memória vale mesmo se o armazenamento do aparelho recusar a gravação: uma atualização posterior
    // (cobertura volta a "parcial" por um instante) mostra a última foto completa, sem voltar ao carregamento.
    writeManagementCache("summary", cacheScope, value);
    setLastSnapshot({ key: summaryKey, value, savedAt: Date.now() });
  }, [summaryView, summaryKey, snapshotSignature, online, operationalDataReady, operationalDataRefreshing, historyComplete]);
  const useSaved = Boolean(validCached && (!online || !operationalDataReady || !historyComplete));
  // Sem foto completa ainda: carregando (offline ou com erro mostra o que houver, para não ficar preso no carregamento).
  const metricsPending = !useSaved && online && !historyComplete && !historyError;
  const partnershipAlert = usePartnershipAlerts(partnershipState.rows, activeCompanyId, currentUser?.id);
  const hrPending = useMemo(() => { const pending = pendingRecruitment(activeCompanyId, recruitmentApplications as any[], driverRequests as any[]); return pending.applications + pending.legacyRequests; }, [activeCompanyId, recruitmentApplications, driverRequests]);
  const cachedOrLive = useMemo(() => useSaved ? validCached!.value.operations.map(operation => {
    const due = operation.deadlineTimestamp || 0, diff = due - now.getTime();
    return { ...operation, nearDeadline: Boolean(due && diff <= 2 * 86400000),
      state: due && diff <= 0 && operation.state !== "pending" && operation.state !== "ready" ? "overdue" as const : operation.state,
      timeRemaining: !due ? operation.timeRemaining : diff <= 0 ? "Prazo vencido" : `${Math.floor(diff / 86400000)}d · ${Math.floor(diff / 3600000) % 24}h · ${Math.floor(diff / 60000) % 60}min`,
    };
  }) : operations, [useSaved, validCached, operations, now]);
  // A consulta dos ganhos pode terminar depois do snapshot de trabalhos. Não
  // esconda uma missão recém-assumida nem ressuscite uma que já foi encerrada.
  const visibleOperations = useMemo(() => {
    if (!useSaved || !online || !operationalDataReady || operationalDataRefreshing) return cachedOrLive;
    const current = jobOperations.filter(row => row.missionName);
    if (!current.length && !cachedOrLive.some(row => row.missionName)) return cachedOrLive;
    const previous = new Map(cachedOrLive.map(row => [row.id, row]));
    const waiting = jobHistory.loading || jobHistory.refreshing || jobHistory.error;
    return [...current.map(row => {
      const saved = previous.get(row.id);
      if (!waiting || !saved || saved.completed <= row.completed || row.required !== saved.required) return row;
      return { ...row, completed: saved.completed, remaining: saved.remaining, progress: saved.progress };
    }), ...cachedOrLive.filter(row => !row.missionName)];
  }, [useSaved, online, operationalDataReady, operationalDataRefreshing, cachedOrLive, jobOperations,
    jobHistory.loading, jobHistory.refreshing, jobHistory.error]);
  const visibleEarnings = useSaved ? validCached!.value.earnings : earnings;
  const visibleTripCount = useSaved ? validCached!.value.tripCount : metrics.filteredTrips.length;
  const visibleGoalRevenue = useSaved ? validCached!.value.goalRevenue : goalRevenue;
  const info = visibleOperations.find(operation => operation.id === infoId);
  const infoPartnership = info?.partnership?.role === "contractor" ? partnershipState.rows.find(row => row.id === info.partnership!.id) : undefined;
  const openJobStatuses = ["pending", "active", "delayed", "awaiting_completion"];
  // Trips of one job: the canonical projection (job identity, driver, company and contract), newest first. Two jobs
  // with the same operation name never share trips.
  const tripsOperation = visibleOperations.find(operation => operation.id === tripsId);
  const tripsJob = tripsId ? jobs.find(job => job.id === tripsId) : undefined;
  const operationTrips = useMemo(() => tripsJob
    ? selectCanonicalOperationTrips(tripsJob as any, historicoTrips as any[], String(tripsJob.driverId || "")).map(trip => applySimulatorCurrencyContext(normalizeTrip(trip), companies, simulators))
    : [], [tripsJob, historicoTrips, companies, simulators]);
  // Resultados de uma operação da própria empresa (ícone ao lado da situação): página com ganhos e ritmo; % = viagens feitas ÷ previstas.
  const resultsOperation = visibleOperations.find(operation => operation.id === resultsId);
  const resultsJob = resultsId ? jobs.find(job => job.id === resultsId) : undefined;
  const resultsTrips = useMemo(() => resultsJob
    ? selectCanonicalOperationTrips(resultsJob as any, historicoTrips as any[], String(resultsJob.driverId || "")).map(trip => applySimulatorCurrencyContext(normalizeTrip(trip), companies, simulators))
    : [], [resultsJob, historicoTrips, companies, simulators]);
  const onResults = (operation: ManagementOperation) => {
    if (operation.partnership?.role === "contractor") { const partnershipId = operation.partnership.id; commitNavigation(() => navigate("/admin/parcerias", { state: { openId: partnershipId, view: "results" } })); return; }
    setResultsId(operation.id);
  };
  // Vehicles of this company that can be linked to the job (a vehicle in maintenance cannot; sharing follows the
  // assignment screen: several drivers may use the same vehicle).
  const vehicleOperation = visibleOperations.find(operation => operation.id === vehicleJobId);
  const vehicleChoices = useMemo(() => vehicleOperation ? vehicles.filter(vehicle => vehicle.companyId === vehicleOperation.companyId && vehicle.status !== "maintenance" && (vehicle as any).deleted !== true) : [], [vehicleOperation?.companyId, vehicles]);
  const vehicleUsageById = useMemo(() => new Map(vehicleChoices.map(vehicle => [vehicle.id, allCompanyMembersReady
    ? countFleetAssetUsage({ jobs, members: allCompanyMembers, contracts, assetId: vehicle.id, kind: "vehicle", companyId: activeCompanyId })
    : null] as [string, number | null])), [vehicleChoices, allCompanyMembersReady, jobs, allCompanyMembers, contracts, activeCompanyId]);
  const failureMessage = (error: unknown, fallback: string) => {
    const code = String((error as any)?.code || "");
    const message = String((error as any)?.message || "");
    return /^functions\/(failed-precondition|permission-denied|not-found|invalid-argument)$/.test(code) && message && !/^internal$/i.test(message) ? message : fallback;
  };
  const changeVehicle = async (jobId: string, vehicleId: string) => {
    if (vehicleSaveRef.current) return;
    const job = jobs.find(item => item.id === jobId);
    const choice = job && vehicles.find(vehicle => vehicle.id === vehicleId && vehicle.companyId === job.companyId && vehicle.status !== "maintenance" && (vehicle as any).deleted !== true);
    const fail = (message: string) => setVehicleAttempt({ jobId, vehicleId, status: "error", message });
    if (!job || !openJobStatuses.includes(String(job.status))) { fail("Este trabalho já foi encerrado."); return; }
    if (!choice || choice.id === job.vehicleId) { fail("Escolha um veículo disponível diferente do atual."); return; }
    if (!online) { fail("Sem conexão. Conecte-se para trocar o veículo."); return; }
    vehicleSaveRef.current = true;
    setVehicleAttempt({ jobId, vehicleId, status: "saving", message: "" });
    try { await changeJobVehicle(jobId, vehicleId); setVehicleAttempt(null); }
    catch (error) { fail(failureMessage(error, "Não foi possível trocar o veículo. Tente novamente.")); }
    finally { vehicleSaveRef.current = false; }
  };
  const confirmCancel = async () => {
    if (cancelSaveRef.current || !jobToCancel) return;
    const job = jobs.find(item => item.id === jobToCancel);
    if (!canManageOperations) { setCancelError("Somente administradores da empresa podem cancelar trabalhos."); return; }
    if (!job || !openJobStatuses.includes(String(job.status))) { setCancelError("Este trabalho já foi encerrado."); return; }
    if (!online) { setCancelError("Sem conexão. Conecte-se para cancelar o trabalho."); return; }
    // Immediate response: the dialog closes and the card leaves the list now.
    // The server confirms in the background; AppContext restores the card and
    // shows the reason if the cancellation is refused.
    setCancelError("");
    const jobId = jobToCancel;
    setJobToCancel(null); setInfoId(null);
    void Promise.resolve().then(() => cancelJob(jobId)).catch(error => {
      toast.error(failureMessage(error, "Não foi possível cancelar o trabalho. Tente novamente."));
    });
  };
  const pendingDemands = jobDemands.filter(demand => demand.companyId === activeCompanyId && demand.status === "pending");
  useEffect(() => { void preloadImages(operations.map(operation => operation.driverPhoto).filter(Boolean), 6); }, [operations]);
  const onDriver = (operation: ManagementOperation) => {
    setInfoId(null);
    navigate(`/admin/driver/${operation.driverId}/perfil`, { state: view === "jobs" ? { returnUrl: "/admin/trabalhos-ativos", companyId: operation.companyId } : { returnUrl: "/admin/fleet", returnState: { activeTab: "operations" }, companyId: operation.companyId } });
  };
  /** Toque numa opção: código do destino e, na Carteira, as escutas da empresa já começam (dados prontos ou a caminho
   * quando a página abre; as Parcerias a Central já escuta). Nada disso segura a navegação. */
  const onIntent = (action: ManagementAction) => {
    prepareManagementAction(action);
    if (action === "rewards") warmCompanyRewards(activeCompanyId);
  };
  const onAction = (action: ManagementAction) => {
    if (action === "assign") { commitNavigation(() => navigate("/admin/assign")); return; }
    if (action === "activeJobs") { commitNavigation(() => navigate("/admin/trabalhos-ativos")); return; }
    if (action === "partnerships") { commitNavigation(() => navigate("/admin/parcerias")); return; }
    if (action === "rewards") { commitNavigation(() => navigate("/admin/recompensas")); return; }
    if (action === "competitions") { commitNavigation(() => navigate("/admin/competicoes")); return; }
    const state = action === "hr" ? { activeTab: "hr" } : action === "trips" ? { activeTab: "history" } : { activeTab: "fleet", activeFleetTab: action === "operations" ? "contracts" : action === "teams" ? "drivers" : "vehicles" };
    commitNavigation(() => navigate("/admin/fleet", { state }));
  };
  const onPeriodApply = (selection: RankingPeriodSelection) => {
    setResumoPeriod(selection.preset === "mes" ? "mensal" : selection.preset === "semana" ? "semana" : "personalizado");
    setResumoStartDate(selection.startDate); setResumoEndDate(selection.endDate); setPeriodOpen(false);
  };
  const monthLabel = monthFormat.format(now).replace(" de ", " ");
  const periodLabel = resumoPeriod === "mensal" ? monthLabel.charAt(0).toUpperCase() + monthLabel.slice(1) : resumoPeriod === "semana" ? "Semana atual" : `${dayFormat.format(range.start)} – ${dayFormat.format(range.end)}`;
  return <>
    {/* 1.0.692: sem aviso de "dados salvos"; os números salvos aparecem como os demais. Só avisa quando não há o que mostrar. */}
    {offlineNotice && !validCached && <p className="nvu-central-cache-status" role="status">Sem conexão · conecte-se para carregar os dados pela primeira vez.</p>}
    {view === "jobs" && resultsId && resultsOperation ? <OperationResultsPage operation={resultsOperation} trips={resultsTrips as Record<string, unknown>[]} />
      : view === "jobs" ? <ManagementActiveJobs operations={filterIds?.length ? visibleOperations.filter(operation => filterIds.includes(String(operation.id))) : visibleOperations} active={active} loading={!operationalDataReady || historyLoading} onInfo={operation => setInfoId(operation.id)} onDriver={onDriver} onResults={onResults} />
      : <ManagementDashboard active={active}
      unread={notifications.filter(n => !n.lida).length}
      onNotifications={() => commitNavigation(() => navigate("/admin/notificacoes"))}
      periodLabel={periodLabel} periodDescription={`${dateFormat.format(range.start)} – ${dateFormat.format(range.end)}`} onPeriod={() => setPeriodOpen(true)} earnings={visibleEarnings} tripCount={visibleTripCount} metricsPending={metricsPending}
      goal={{ remaining: goalTarget && goalTarget > visibleGoalRevenue && !goalLoading && !goalError && !metricsPending && (operationalDataReady || validCached)
        ? formatHistoryMoney(goalTarget - visibleGoalRevenue, goalCurrency, "known") : undefined,
        amount: goalTarget ? formatHistoryMoney(goalTarget, goalCurrency, "known") : goalError ? "Consulta pendente" : "Não configurada", progress: goalTarget && !metricsPending ? visibleGoalRevenue / goalTarget * 100 : null, error: goalError || (goal.pending ? "Salva neste aparelho · aguardando sincronização" : offlineNotice && goal.cached ? "Offline · última meta salva" : ""), loading: goalLoading, canEdit: canManageGoal, onRetry: canManageGoal ? () => void goal.retry() : undefined }}
      onGoal={() => { setGoalDraft(goalTarget ? formatGoalAmount(goalTarget) : ""); setGoalSaveError(""); setGoalOpen(true); }}
      activeJobsCount={visibleOperations.length} partnershipAlert={partnershipAlert} hrPending={hrPending} onAction={onAction} onIntent={onIntent} loading={(!operationalDataReady && !validCached) || metricsPending} refreshing={online && operationalDataRefreshing} />}
    {view !== "jobs" && pendingDemands.length > 0 && <section className="nvu-central-section" style={{ marginTop: 10 }}><button type="button" className="nvu-central-section-toggle" onClick={() => setRequestsOpen(true)}>Solicitações de trabalho <span className="nvu-central-count">{pendingDemands.length}</span></button></section>}
    {periodOpen && <RankingPeriodModal preset={resumoPeriod === "mensal" ? "mes" : resumoPeriod === "semana" ? "semana" : "custom"} startDate={resumoStartDate} endDate={resumoEndDate} referenceDate={now} onApply={onPeriodApply} onClose={() => setPeriodOpen(false)} />}
    {goalOpen && <ManagementDialog title="Ajustar meta financeira" onClose={() => { if (!goalSaving) setGoalOpen(false); }}>
      <form className="nvu-central-dialog-body" onSubmit={event => { event.preventDefault(); void saveOperationalGoal(); }}>
        <p>{activeCompany?.companyName} · {dateFormat.format(range.start)} – {dateFormat.format(range.end)}</p>
        <label>Meta em {goalCurrencySymbol(goalCurrency)}<input inputMode="decimal" value={goalDraft} onChange={event => {
          const input = event.currentTarget, raw = input.value, caret = input.selectionStart;
          const edit = event.nativeEvent as InputEvent;
          const formatted = formatGoalDraft(raw, edit.inputType?.startsWith("delete") || edit.inputType === "insertText" && /^\d$/.test(edit.data || "")); setGoalDraft(formatted);
          if (caret !== null && formatted !== raw) requestAnimationFrame(() => { if (document.activeElement === input) input.setSelectionRange(Math.max(0, caret + formatted.length - raw.length), Math.max(0, caret + formatted.length - raw.length)); });
        }} onBlur={() => { const amount = parseGoalAmount(goalDraft); if (Number.isFinite(amount)) setGoalDraft(formatGoalAmount(amount)); }} placeholder="200.000,00" disabled={goalSaving} /></label>
        {goalSaveError && <p role="alert">{goalSaveError}</p>}
        <div className="nvu-central-dialog-actions"><button type="button" disabled={goalSaving} onClick={() => setGoalOpen(false)}>Cancelar</button><button type="submit" disabled={goalSaving || !canManageGoal} data-primary="true">{goalSaving ? "Salvando…" : "Salvar meta"}</button></div>
      </form>
    </ManagementDialog>}
    {/* Operação executada por outra empresa (parceria): o card de informações abre aqui mesmo; só "Resultados" leva à página de Parcerias. */}
    {info && infoPartnership && <PartnershipInfoSheet p={infoPartnership} me={activeCompanyId || ""} driverPhoto={info.driverPhoto} onClose={() => setInfoId(null)}
      onResults={() => commitNavigation(() => navigate("/admin/parcerias", { state: { openId: infoPartnership.id, view: "results" } }))} />}
    {info && !infoPartnership && <OperationInfoSheet operation={info} now={now.getTime()} canManage={canManageOperations} readOnly={info.partnership?.role === "contractor"} onClose={() => setInfoId(null)} onAction={(action: OperationInfoAction) => {
      if (action === "profile") onDriver(info);
      else if (action === "trips") setTripsId(info.id);
      else if (action === "vehicle") setVehicleJobId(info.id);
      else { setCancelError(""); setJobToCancel(info.id); }
    }} />}
    {tripsOperation && tripsJob && <OperationTripsSheet operation={tripsOperation} job={tripsJob as any} trips={operationTrips} companyTrips={historicoTrips as any[]} loading={historyLoading && !historicoTrips.length} error={historyError} onClose={() => setTripsId(null)} />}
    {vehicleOperation && !vehicleAttempt && <AssignJobAssetPicker kind="vehicle" open selectedId={vehicleOperation.vehicleId} currentId={vehicleOperation.vehicleId} vehicles={vehicleChoices as any} sequences={sequences as any} vehicleUsageById={vehicleUsageById}
      onClose={() => setVehicleJobId(null)} onSelect={vehicleId => { const jobId = vehicleOperation.id; setVehicleJobId(null); void changeVehicle(jobId, vehicleId); }} />}
    {vehicleAttempt && <ManagementDialog title="Trocar veículo" busy={vehicleAttempt.status === "saving"} onClose={() => setVehicleAttempt(null)}><div className="nvu-central-dialog-body">
      {vehicleAttempt.status === "saving" ? <p role="status">Trocando o veículo da operação…</p> : <><p role="alert">{vehicleAttempt.message}</p>
        <div className="nvu-central-dialog-actions"><button type="button" onClick={() => setVehicleAttempt(null)}>Fechar</button>
          <button type="button" data-primary="true" onClick={() => void changeVehicle(vehicleAttempt.jobId, vehicleAttempt.vehicleId)}>Tentar novamente</button></div></>}
    </div></ManagementDialog>}
    {jobToCancel && (() => { const target = visibleOperations.find(operation => operation.id === jobToCancel); return <ManagementDialog title="Cancelar trabalho" busy={cancelSaving} onClose={() => { if (!cancelSaving) setJobToCancel(null); }}><div className="nvu-central-dialog-body">
      <p>Deseja cancelar o trabalho {target?.name || "selecionado"} de {target?.driverName || "motorista"}? As viagens já registradas serão preservadas.</p>{cancelError && <p role="alert">{cancelError}</p>}
      <div className="nvu-central-dialog-actions"><button type="button" disabled={cancelSaving} onClick={() => setJobToCancel(null)}>Voltar</button><button type="button" data-orange="true" disabled={cancelSaving} onClick={() => void confirmCancel()}>{cancelSaving ? "Cancelando…" : "Confirmar cancelamento"}</button></div>
    </div></ManagementDialog>; })()}
    {requestsOpen && <ManagementDialog title="Solicitações de trabalho" onClose={() => setRequestsOpen(false)}><div className="nvu-central-dialog-body">
      {pendingDemands.map(demand => { const requester = users.find(user => user.id === demand.driverId); const requesterName = formatDriverName(requester?.name || "Motorista"); const since = requestedAgo(demand.createdAt);
        return <div className="nvu-central-request" key={demand.id}>
        <div className="nvu-central-request-head">
          <StableImage src={resolveDriverPhoto(requester)} alt="" loading="lazy" decoding="async" wrapperClassName="nvu-central-avatar nvu-central-request-photo" className="object-cover" referrerPolicy="no-referrer"
            persistentViewerId={viewerId} persistentAssetId={`request-avatar:${activeCompanyId}:${demand.driverId}`} fallback={<span>{driverInitials(requesterName)}</span>} />
          <div className="nvu-central-request-id"><strong>{requesterName}</strong><small>{since ? `Pediu trabalho ${since}` : "Pediu trabalho"}</small></div>
        </div>
        <div className="nvu-central-request-actions">
          <button type="button" data-primary="true" onClick={() => navigate("/admin/assign", { state: { preselectedDriverId: demand.driverId } })}>Encaminhar</button>
          <button type="button" onClick={() => navigate(`/admin/driver/${demand.driverId}/perfil`, { state: { companyId: activeCompanyId, returnUrl: "/admin/fleet", returnState: { activeTab: "operations" } } })}>Perfil</button>
          <button type="button" data-danger="true" onClick={async () => { try { await rejectJobDemand(demand.id); } catch { setRequestError("Não foi possível recusar a solicitação."); } }}>Recusar</button>
        </div></div>; })}{!pendingDemands.length && <p>Nenhuma solicitação pendente.</p>}{requestError && <p role="alert">{requestError}</p>}
    </div></ManagementDialog>}
  </>;
}
