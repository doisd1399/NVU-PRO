import { PageBack } from "../../components/common/BackStep";
import { handleSafeRouteBack } from "../../lib/safeBackNavigation";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { GestaoThemeMarker, useGestaoPortrait, gxRoot } from "../../components/common/GestaoThemeMarker";
import "../../styles/GestaoPortrait.css";
import { WorkspaceProfileCover } from "../../components/common/WorkspaceProfileCover";
import { 
  Calendar, 
  Building2, 
  Users, 
  ChevronDown,
  ChevronRight,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  ArrowLeft,
  Info 
} from "lucide-react";
import { cn } from "../../lib/utils";
import { useOperationalStore, useSessionStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import {
  getFilteredTrips,
  getMonthlyRange,
  getWeeklyRange,
  normalizeTrip,
} from "../../lib/metricsEngine";
import {
  getCanonicalTripDriverId,
  getCanonicalTripDriverName,
} from "../../lib/tripIdentity";
import { useTripHistory } from "../../hooks/useTripHistory";
import { emitHistoryScopeDiagnostic } from "../../lib/historyScopeDiagnostic";
import { HistoryReadCoverageNotice } from "../../components/common/HistoryReadCoverageNotice";
import { HistoryMoneySummary } from "../../components/common/HistoryMoneySummary";

import { buildTripReportHistory, type ReportPeriod, type ReportHistoryItem } from "../../lib/tripReportHistory";
import { ReportCarousel } from "../../components/admin/ReportCarousel";

const REPORT_STEP = 3;
import { useDesktopLayout, useLandscapeWorkspace } from "../../hooks/useLandscapeWorkspace";
import { cachedNumberFormat } from "../../lib/intlCache";

type ReportTrip = ReturnType<typeof normalizeTrip>;

export default function Reports({
  defaultDriverId,
  hideHeader = false,
  isInsideAdminTab = false,
  companyId,
}: {
  defaultDriverId?: string;
  hideHeader?: boolean;
  isInsideAdminTab?: boolean;
  companyId?: string;
} = {}) {
  const navigate = useNavigate();
  const companyReport = useLocation().pathname === "/admin/reports";
  const gestaoPortrait = useGestaoPortrait(companyReport);
  const { activeRole, currentUser } = useSessionStore();
  const { activeCompanyId: sessionCompanyId, allCompanyMembers, companies } = useCompanyStore();
  const activeCompanyId = companyId || sessionCompanyId;
  const { users = [], simulators = [] } = useOperationalStore("directory");
  // 1.0.716: os Relatórios abrem com 3 semanas e 3 meses. A leitura cobre só os últimos 4 meses (o período mais antigo
  // exibido ainda precisa do anterior para a variação); o histórico inteiro só é lido quando o usuário pede "Ver mais".
  const [readWholeHistory, setReadWholeHistory] = useState(false);
  const reportWindow = useMemo(() => {
    const now = new Date();
    const current = getMonthlyRange(now);
    const oldest = getMonthlyRange(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 3, 15, 12)));
    return { startMs: oldest.start.getTime(), endMs: current.end.getTime() };
  }, []);
  const {
    historicoTrips = [],
    loading: tripsLoading,
    error: tripsError,
    coverage: tripsCoverage = "unknown",
    readCoverage: tripsReadCoverage,
    historyReady: tripsHistoryReady,
  } = useTripHistory(activeCompanyId, {
    userId: currentUser?.id,
    companyView: true,
    metricWindow: readWholeHistory ? undefined : reportWindow,
  });

  const isDriverView = activeRole === "driver" || Boolean(defaultDriverId);
  const initialDriverId =
    defaultDriverId || (activeRole === "driver" ? currentUser?.id || null : null);

  const [period, setPeriod] = useState<ReportPeriod>("semanal");
  const [mode, setMode] = useState<"empresa" | "funcionarios">(
    isDriverView ? "funcionarios" : "empresa",
  );
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(
    initialDriverId,
  );
  const [visibleItems, setVisibleItems] = useState(REPORT_STEP);
  const landscapeReports = useLandscapeWorkspace(), desktopReports = useDesktopLayout();
  // Computador: duas fileiras de semanas (a leitura dos 4 meses já as cobre). No mensal continuam 3, pela comparação com o mês anterior.
  const shownItems = desktopReports && period === "semanal" ? visibleItems + REPORT_STEP : visibleItems;

  useEffect(() => {
    if (!isDriverView) return;
    setMode("funcionarios");
    setSelectedDriverId(initialDriverId);
  }, [initialDriverId, isDriverView]);

  useEffect(() => {
    if (isDriverView) return;
    setMode("empresa");
    setSelectedDriverId(null);
    setVisibleItems(REPORT_STEP);
  }, [activeCompanyId, isDriverView]);

  const formatCurrency = (value: number, currency: string) =>
    cachedNumberFormat("pt-BR", { style: "currency", currency }).format(value);

  const validTrips = useMemo<ReportTrip[]>(() => {
    if (!activeCompanyId) return [];

    const normalizedTrips = historicoTrips.map((trip) =>
      normalizeTrip(trip as any),
    );

    return getFilteredTrips(
      normalizedTrips,
      undefined,
      undefined,
      activeCompanyId,
      undefined,
      companies,
      undefined,
      simulators,
    )
      .filter(
        (trip) =>
          trip.metricDate instanceof Date &&
          Number.isFinite(trip.metricDate.getTime()),
      );
  }, [activeCompanyId, companies, historicoTrips, simulators]);

  // Com a leitura parcial, uma semana que começa antes da janela estaria incompleta: só entram períodos inteiros.
  const completeReportPeriods = useCallback((items: ReportHistoryItem[]) => readWholeHistory
    ? items : items.filter(item => item.sortDate.getTime() >= reportWindow.startMs), [readWholeHistory, reportWindow.startMs]);

  const companyHistory = useMemo(() => {
    if (mode !== "empresa") return [];
    return completeReportPeriods(buildTripReportHistory(validTrips, period));
  }, [completeReportPeriods, mode, period, validTrips]);

  const driverHistory = useMemo(() => {
    if (mode !== "funcionarios" || !selectedDriverId) return [];
    return completeReportPeriods(buildTripReportHistory(
      validTrips.filter(
        (trip) => getCanonicalTripDriverId(trip) === selectedDriverId,
      ),
      period,
    ));
  }, [completeReportPeriods, mode, period, selectedDriverId, validTrips]);

  useEffect(() => {
    const capture = () => {
      const activeMembers = allCompanyMembers.filter(
        (member) => member.companyId === activeCompanyId && member.status === "active",
      );
      const selectedGroups = mode === "empresa" ? companyHistory : driverHistory;
      emitHistoryScopeDiagnostic({
        view: "reports",
        authenticatedUserPresent: Boolean(currentUser?.id),
        activeCompanySelected: Boolean(activeCompanyId),
        currentUserActiveCompanyMember: activeMembers.some(
          (member) => member.userId === currentUser?.id,
        ),
        activeCompanyMemberCount: activeMembers.length,
        role: activeRole === "admin" || activeRole === "driver" || activeRole === "manager"
          ? activeRole
          : "other",
        period,
        mode,
        driverFilterActive: Boolean(selectedDriverId),
        simulatorFilter: "all",
        sourceRows: historicoTrips.length,
        eligibleRows: validTrips.length,
        filteredRows: mode === "empresa" ? validTrips.length : selectedDriverId
          ? validTrips.filter((trip) => getCanonicalTripDriverId(trip) === selectedDriverId).length : 0,
        visibleRows: selectedGroups.slice(0, visibleItems).reduce((sum, group) => sum + group.tripCount, 0),
        periodGroups: selectedGroups.length,
        visibleGroups: Math.min(selectedGroups.length, visibleItems),
        loading: tripsLoading,
        hasError: Boolean(tripsError),
        cacheMetadata: tripsReadCoverage ? "exposed" : "not_exposed_by_history_hook",
        selectedCompanyId: activeCompanyId,
        selectedDriverId,
        authenticatedUserId: currentUser?.id,
        coverage: tripsCoverage,
        readCoverage: tripsReadCoverage,
      });
    };

    capture();
    window.addEventListener("nvu:history-scope-diagnostic-request", capture);
    return () => window.removeEventListener("nvu:history-scope-diagnostic-request", capture);
  }, [
    activeCompanyId,
    activeRole,
    allCompanyMembers,
    companyHistory,
    currentUser?.id,
    driverHistory,
    historicoTrips.length,
    mode,
    period,
    selectedDriverId,
    tripsError,
    tripsLoading,
    tripsCoverage,
    tripsReadCoverage,
    validTrips.length,
    visibleItems,
  ]);

  const activeDrivers = useMemo(() => {
    const namesById = new Map<string, string>();
    const usersById = new Map(
      users.map((user) => [String(user.id || ""), user] as const),
    );

    allCompanyMembers.forEach((member) => {
      if (
        member.companyId !== activeCompanyId ||
        member.status !== "active" ||
        !member.userId
      ) {
        return;
      }
      const roles = Array.isArray(member.roles)
        ? member.roles
        : member.role
          ? [member.role]
          : [];
      if (!roles.includes("driver")) return;

      const user = usersById.get(member.userId);
      namesById.set(
        member.userId,
        String(user?.name || user?.email || "Motorista sem nome"),
      );
    });

    validTrips.forEach((trip) => {
      const driverId = getCanonicalTripDriverId(trip);
      if (!driverId) return;
      const user = usersById.get(driverId);
      namesById.set(
        driverId,
        String(
          user?.name ||
            getCanonicalTripDriverName(trip) ||
            namesById.get(driverId) ||
            "Motorista sem nome",
        ),
      );
    });

    if (isDriverView && initialDriverId) {
      const currentName =
        currentUser?.name || currentUser?.email || "Motorista";
      namesById.set(initialDriverId, String(currentName));
    }

    return Array.from(namesById, ([id, name]) => ({ id, name })).sort(
      (a, b) =>
        a.name.localeCompare(b.name, "pt-BR", {
          sensitivity: "base",
          numeric: true,
        }) || a.id.localeCompare(b.id),
    );
  }, [
    activeCompanyId,
    allCompanyMembers,
    currentUser?.email,
    currentUser?.name,
    initialDriverId,
    isDriverView,
    users,
    validTrips,
  ]);

  const handleLoadMore = () => {
    setVisibleItems((prev) => prev + REPORT_STEP);
    setReadWholeHistory(true);
  };

  const handleModeChange = (newMode: "empresa" | "funcionarios") => {
    if (isDriverView) return;
    setMode(newMode);
    setSelectedDriverId(null);
    setVisibleItems(REPORT_STEP);
  };

  const handlePeriodChange = (newPeriod: "semanal" | "mensal") => {
    setPeriod(newPeriod);
    setVisibleItems(REPORT_STEP);
  };

  const renderReportCard = (item: ReportHistoryItem) => (
    <div key={item.id} className="nvu-company-report-card bg-white dark:bg-nvu-surface border border-slate-200 dark:border-nvu-line rounded-[12px] shadow-sm p-3.5 flex flex-col gap-3">
      <div className="nvu-company-report-heading flex flex-col gap-0.5">
        <span className="text-[15px] font-semibold text-slate-900 dark:text-white leading-tight">
          {item.title}
        </span>
        <span className="text-[12px] font-normal text-slate-500 dark:text-nvu-muted leading-none">
          {item.subTitle.includes(' até ') ? (
            `${item.subTitle.split(' até ')[0]} até ${item.subTitle.split(' até ')[1]}`
          ) : (
            item.subTitle
          )}
        </span>
      </div>
      
      <div className="nvu-company-report-tiles grid grid-cols-2 gap-2">
        <div className="bg-slate-50 dark:bg-black/20 rounded-[8px] p-2 flex flex-col items-center justify-center border border-slate-100 dark:border-nvu-line/50 text-center">
          <span className="text-[11px] font-medium text-slate-500 dark:text-nvu-muted mb-1 flex items-center leading-none uppercase tracking-wider break-normal">Ganhos</span>
          <div className="text-[13px] sm:text-[14px] leading-tight">
            <HistoryMoneySummary groups={item.moneyGroups} />
          </div>
        </div>
        
        <div className="bg-slate-50 dark:bg-black/20 rounded-[8px] p-2 flex flex-col items-center justify-center border border-slate-100 dark:border-nvu-line/50 text-center">
          <span className="text-[11px] font-medium text-slate-500 dark:text-nvu-muted mb-1 flex items-center leading-none uppercase tracking-wider break-normal">Viagens</span>
          <span className="text-[13px] sm:text-[14px] font-bold text-slate-800 dark:text-nvu-text leading-tight break-words flex flex-wrap items-center justify-center">
            {item.tripCount} <span className="text-[12px] font-medium ml-1">viagens</span>
          </span>
        </div>
      </div>

      <div className="nvu-company-report-foot pt-2 border-t border-slate-100 dark:border-nvu-line flex justify-between items-center">
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-medium text-slate-500 dark:text-nvu-muted leading-none mt-0.5">Ticket Médio:</span>
          <span className="text-[12px] font-semibold text-slate-800 dark:text-nvu-text leading-none">{item.currencySummaries.length === 1 && item.unknownCurrencySummaries.length === 0 && item.currencySummaries[0].avgTicket !== null ? `${formatCurrency(item.currencySummaries[0].avgTicket, item.currencySummaries[0].currency)}` : "Separado por moeda"}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-medium text-slate-500 dark:text-nvu-muted leading-none mt-0.5">Desempenho:</span>
          {item.hasPrevious ? (
            <div className={cn("flex items-center gap-0.5 text-[12px] font-semibold leading-none", item.variation > 0 ? "text-emerald-600 dark:text-emerald-400" : item.variation < 0 ? "text-red-600 dark:text-red-400" : "text-slate-600 dark:text-nvu-muted")}>
              {item.variation > 0 ? <ArrowUpRight size={14} className="shrink-0" /> : item.variation < 0 ? <ArrowDownRight size={14} className="shrink-0" /> : <Minus size={14} className="shrink-0" />}
              {Math.abs(item.variation).toFixed(1)}%
            </div>
          ) : (
            <span className="text-[12px] font-medium text-slate-400 dark:text-nvu-muted leading-none">-</span>
          )}
        </div>
      </div>
    </div>
  );

  const renderHistoryList = (list: ReportHistoryItem[]) => {
    if (tripsLoading && list.length === 0) {
      return (
        <div className="bg-white dark:bg-nvu-surface border border-slate-200 dark:border-nvu-line rounded-[12px] shadow-sm px-4 py-8 flex items-center justify-center">
          <span className="text-[14px] font-medium text-slate-500 dark:text-nvu-muted">
            Atualizando resultados...
          </span>
        </div>
      );
    }

    if (list.length === 0) {
      return (
        <div className="bg-white dark:bg-nvu-surface border border-slate-200 dark:border-nvu-line rounded-[12px] shadow-sm px-4 py-8 flex flex-col items-center justify-center text-center">
          <span className="text-[15px] font-medium text-slate-600 dark:text-nvu-muted">
            Nenhum dado encontrado para o histórico {period}.
          </span>
        </div>
      );
    }
    
    // Deitado (1.0.691): todos os fechamentos deslizam na horizontal, com contador, indicador de página e setas.
    if (landscapeReports) {
      return (
        <ReportCarousel count={list.length} label={`Histórico ${period}`}>
          {list.map(renderReportCard)}
        </ReportCarousel>
      );
    }

    return (
        <div className="nvu-company-reports-list nvu-company-fill space-y-2.5">
          {list.slice(0, shownItems).map(renderReportCard)}

          {(shownItems < list.length || !readWholeHistory) && (
            <button 
              onClick={handleLoadMore}
              className="w-full bg-white dark:bg-nvu-surface border border-slate-200 dark:border-nvu-line text-emerald-600 dark:text-emerald-400 font-bold py-2.5 rounded-[12px] flex items-center justify-center gap-2 mt-4 shadow-sm hover:bg-slate-50 dark:hover:bg-nvu-strip transition-colors text-[14px]"
            >
              {readWholeHistory && tripsLoading && shownItems >= list.length ? "Carregando…" : "Ver mais"}
              <ChevronDown size={16} />
            </button>
          )}
        </div>
    );
  };

  return (
    <div className={`nvu-company-reports min-h-[calc(100vh-64px)] bg-slate-50 dark:bg-nvu-page font-sans pb-8 w-full box-border${gestaoPortrait ? " nvu-gx-scope" : ""}`} data-gx-root={gxRoot(gestaoPortrait)}>
      {gestaoPortrait && <GestaoThemeMarker />}
      <div className="nvu-company-reports-inner max-w-[900px] mx-auto flex flex-col gap-4 pt-4 sm:pt-6 w-full px-4 sm:px-4 md:px-0 box-border">
        
        {/* Header Container */}
        {!hideHeader && (
        <div className="nvu-company-reports-heading px-1 mb-2 flex items-center gap-2.5">
          <button 
            onClick={() => handleSafeRouteBack(navigate as any, activeRole === "admin" ? "/admin" : "/driver")}
            aria-label="Voltar" className="nvu-page-back w-7 h-7 rounded-full bg-slate-200 dark:bg-nvu-surface flex items-center justify-center text-slate-600 dark:text-nvu-muted hover:bg-slate-300 dark:hover:bg-nvu-strip transition-colors shrink-0"
          >
            <ArrowLeft size={16} />
          </button>
          <div className="flex flex-col justify-center">
            <h1 className="nvu-rota-title text-[16px] sm:text-[18px] font-bold text-slate-900 dark:text-white tracking-tight leading-none">
              Relatórios
            </h1>
            <p className="nvu-page-description text-slate-500 dark:text-nvu-muted mt-1">
              Fechamento de entregas e ganhos
            </p>
          </div>
        </div>
        )}

        {companyReport && !hideHeader && <div className="nvu-company-report-identity"><WorkspaceProfileCover scope="company" compact/></div>}
        <div className="nvu-company-reports-controls space-y-3">
          {/* Period Selector */}
          <div className="nvu-company-reports-toggle grid grid-cols-2 gap-2.5">
            <button
              onClick={() => handlePeriodChange("semanal")}
              className={cn(
                "flex items-center justify-center gap-1.5 py-1.5 px-3 min-h-[42px] rounded-[10px] border text-[13px] sm:text-[14px] font-bold transition-colors",
                period === "semanal"
                  ? "bg-emerald-50/50 dark:bg-emerald-500/10 border-emerald-500/30 dark:border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
                  : "bg-white dark:bg-nvu-surface border-slate-200 dark:border-nvu-line text-slate-600 dark:text-nvu-muted hover:bg-slate-50 dark:hover:bg-nvu-strip"
              )}
            >
              <Calendar size={15} className="shrink-0" />
              Semanal
            </button>
            <button
              onClick={() => handlePeriodChange("mensal")}
              className={cn(
                "flex items-center justify-center gap-1.5 py-1.5 px-3 min-h-[42px] rounded-[10px] border text-[13px] sm:text-[14px] font-bold transition-colors",
                period === "mensal"
                  ? "bg-emerald-50/50 dark:bg-emerald-500/10 border-emerald-500/30 dark:border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
                  : "bg-white dark:bg-nvu-surface border-slate-200 dark:border-nvu-line text-slate-600 dark:text-nvu-muted hover:bg-slate-50 dark:hover:bg-nvu-strip"
              )}
            >
              <Calendar size={15} className="shrink-0" />
              Mensal
            </button>
          </div>

          {!isDriverView && (
          <div className="nvu-company-reports-toggle grid grid-cols-2 gap-2.5">
            <button
              onClick={() => handleModeChange("empresa")}
              className={cn(
                "flex items-center justify-center gap-1.5 py-1.5 px-3 min-h-[42px] rounded-[10px] border text-[13px] sm:text-[14px] font-bold transition-colors",
                mode === "empresa"
                  ? "bg-emerald-50/50 dark:bg-emerald-500/10 border-emerald-500/30 dark:border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
                  : "bg-white dark:bg-nvu-surface border-slate-200 dark:border-nvu-line text-slate-600 dark:text-nvu-muted hover:bg-slate-50 dark:hover:bg-nvu-strip"
              )}
            >
              <Building2 size={15} className="shrink-0" />
              Da Empresa
            </button>
            <button
              onClick={() => handleModeChange("funcionarios")}
              className={cn(
                "flex items-center justify-center gap-1.5 py-1.5 px-3 min-h-[42px] rounded-[10px] border text-[13px] sm:text-[14px] font-bold transition-colors",
                mode === "funcionarios"
                  ? "bg-emerald-50/50 dark:bg-emerald-500/10 border-emerald-500/30 dark:border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
                  : "bg-white dark:bg-nvu-surface border-slate-200 dark:border-nvu-line text-slate-600 dark:text-nvu-muted hover:bg-slate-50 dark:hover:bg-nvu-strip"
              )}
            >
              <Users size={15} className="shrink-0" />
              Dos Funcionários
            </button>
          </div>
          )}
        </div>

        <HistoryReadCoverageNotice coverage={tripsCoverage} hasError={Boolean(tripsError)} error={tripsError} readCoverage={tripsReadCoverage} backgroundRefresh={tripsHistoryReady} />

        {mode === "empresa" && (
          <div className="nvu-company-reports-history mt-5">
            <div className="nvu-company-reports-history-title flex items-center gap-2 mb-3 px-1">
              <div className="w-[3px] h-[16px] bg-emerald-600 rounded-full"></div>
              <h2 className="text-[16px] font-bold text-slate-900 dark:text-white tracking-tight">Histórico de Fechamento</h2>
            </div>
            {renderHistoryList(companyHistory)}
          </div>
        )}

        {mode === "funcionarios" && !selectedDriverId && (
          <div className="nvu-company-reports-history mt-5 flex flex-col gap-2.5">
            <div className="nvu-company-reports-history-title flex items-center gap-2 mb-1 px-1">
              <div className="w-[3px] h-[16px] bg-emerald-600 rounded-full"></div>
              <h2 className="text-[16px] font-bold text-slate-900 dark:text-white tracking-tight">
                Selecione um Motorista
              </h2>
            </div>
            
            {activeDrivers.length === 0 ? (
              <div className="bg-white dark:bg-nvu-surface border border-slate-200 dark:border-nvu-line rounded-[12px] shadow-sm px-4 py-8 flex flex-col items-center justify-center text-center">
                <span className="text-[15px] font-medium text-slate-600 dark:text-nvu-muted">Nenhum motorista ativo encontrado.</span>
              </div>
            ) : (
              <div className="nvu-company-reports-list nvu-company-fill flex flex-col gap-2.5">
                {activeDrivers.map((driver) => (
                  <div 
                    key={driver.id} 
                    onClick={() => { setSelectedDriverId(driver.id); setVisibleItems(REPORT_STEP); }}
                    className="bg-white dark:bg-nvu-surface border border-slate-200 dark:border-nvu-line rounded-[12px] shadow-sm px-4 py-3 flex items-center justify-between cursor-pointer hover:border-emerald-200 dark:hover:border-emerald-500/30 transition-colors"
                  >
                    <div className="flex flex-col gap-1 w-full">
                      <span className="text-[15px] font-semibold text-slate-900 dark:text-white leading-tight truncate">
                         {driver.name}
                      </span>
                      <span className="text-[12px] font-normal text-slate-500 dark:text-nvu-muted leading-snug">
                         Acessar relatório financeiro individual
                      </span>
                    </div>
                    <div className="shrink-0 flex items-center">
                      <ChevronRight size={18} className="text-slate-400 dark:text-nvu-muted" />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {mode === "funcionarios" && selectedDriverId && (
          <div className="nvu-company-reports-history mt-5">
            <div className="flex items-center gap-3 mb-4 px-1">
              {!isDriverView && <PageBack onBack={() => setSelectedDriverId(null)} />}
              {!isDriverView && (
                <button 
                  onClick={() => setSelectedDriverId(null)}
                  aria-label="Voltar para os motoristas"
                  className="nvu-page-back w-8 h-8 rounded-full bg-slate-200 dark:bg-nvu-surface flex items-center justify-center text-slate-600 dark:text-nvu-muted hover:bg-slate-300 dark:hover:bg-nvu-strip transition-colors shrink-0"
                >
                  <ArrowLeft size={18} />
                </button>
              )}
              <div className="flex flex-col">
                <h2 className="text-[16px] font-bold text-slate-900 dark:text-white tracking-tight">
                  {activeDrivers.find(d => d.id === selectedDriverId)?.name || "Motorista"}
                </h2>
                <span className="text-[12px] text-slate-500 dark:text-nvu-muted leading-none mt-0.5">Histórico financeiro individual</span>
              </div>
            </div>

            {renderHistoryList(driverHistory)}
          </div>
        )}

        {/* Info Notice */}
        <div className="nvu-company-reports-notice mt-5 mb-4">
          <div className="bg-[#f4f4f4] dark:bg-blue-900/10 border border-blue-100 dark:border-blue-800/30 rounded-[12px] p-3.5 flex gap-2.5 shadow-sm">
            <Info className="text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" size={18} />
            <p className="text-[12px] text-slate-600 dark:text-nvu-text-soft font-medium leading-relaxed">
              Os dados refletem o histórico oficial e excluem entregas rejeitadas, canceladas ou viagens ainda em andamento.
            </p>
          </div>
        </div>
        
        
      </div>
    </div>
  );
}
