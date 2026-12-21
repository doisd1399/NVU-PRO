import { useState } from "react";
import { Banknote, CalendarDays, Check, ChevronRight, Clock, Hourglass, Package, Truck, UserRound, X } from "lucide-react";
import { cn, getNomeContratoHistorico } from "../../lib/utils";
import { getFilteredTrips } from "../../lib/metricsEngine";
import { normalizeTrip } from "../../lib/tripNormalizer";
import { selectCanonicalOperationTrips } from "../../lib/currentOperation";
import { isTrailerlessSimulator } from "../../lib/resolveSimulator";
import { summarizeTripMoney } from "../../lib/tripMoneySummary";
import { HistoryMoneySummary } from "../common/HistoryMoneySummary";

/**
 * 1.0.712: histórico de operações concluídas, tirado da Atividade do motorista para servir também à Atividade da
 * empresa. Visual e contas iguais aos de antes; a empresa passa `driverName` para mostrar o motorista de cada operação.
 */
export function OperationHistoryList({ jobs, contractsMap, vehiclesMap, trailersMap, simulators, fallbackCompany, trips,
  allCompanies, progressByJobId, driverId, driverName, emptyText = "Nenhum histórico disponível" }: {
  jobs: any[];
  contractsMap: Map<string, any>;
  vehiclesMap: Map<string, any>;
  trailersMap: Map<string, any>;
  simulators: unknown[];
  fallbackCompany?: any;
  trips: any[];
  allCompanies?: any[];
  progressByJobId: Map<string, number>;
  /** Motorista dono das operações (Atividade do motorista); sem ele vale o motorista de cada operação. */
  driverId?: string;
  /** Nome do motorista responsável, mostrado em cada operação (Atividade da empresa). */
  driverName?: (job: any) => string | undefined;
  emptyText?: string;
}) {
  const [expandedJobId, setExpandedJobId] = useState<string | null>(null);
  if (jobs.length === 0) return (
    <div className="bg-slate-50 dark:bg-nvu-surface border border-slate-200/80 dark:border-white/5 border-dashed rounded-[24px] p-8 text-center shadow-sm">
      <p className="text-[14px] text-slate-500 dark:text-nvu-muted font-medium">
        {emptyText}
      </p>
    </div>
  );
  return (
    <div className="space-y-3 nvu-ops-history-list">
      {jobs.map((job) => {
      const contract = contractsMap.get(job.contractId);
      const jobTrailerlessSimulator = isTrailerlessSimulator(
        contract || fallbackCompany,
        simulators as unknown[],
      );
      const jobTrailerId = jobTrailerlessSimulator
        ? ""
        : job.trailerId || contract?.trailerId;
      const vehicle = vehiclesMap.get(job.vehicleId);
      const trailer = jobTrailerId ? trailersMap.get(jobTrailerId) : null;

      const parseDateSafe = (d: any): Date | null => {
        if (!d) return null;
        if (d.toDate && typeof d.toDate === "function")
          return d.toDate();
        if (d.seconds) return new Date(d.seconds * 1000);
        const date = new Date(d);
        if (isNaN(date.getTime())) return null;
        return date;
      };

      const rawCompletedAt = parseDateSafe(job.completedAt);
      const rawDeadline = parseDateSafe(
        job.dueAt || job.deadlineDate,
      );
      const rawAssignedAt = parseDateSafe(
        job.assignedAt || job.createdAt,
      );
      const isExpanded = expandedJobId === job.id;
      const driverLabel = driverName?.(job);

      const jobTrips = getFilteredTrips(
        selectCanonicalOperationTrips(job, trips, String(driverId || job.driverId || "")).map(normalizeTrip),
        undefined,
        undefined,
        undefined,
        undefined,
        allCompanies,
        undefined,
        simulators as Record<string, unknown>[],
      );
      const jobMoneyGroups = summarizeTripMoney(jobTrips);

      let tempoExecucao = "-";
      let tempoRestanteOuAtraso = "-";
      let isAtrasado = false;
      let prazoTotal = "-";

      if (rawAssignedAt && rawDeadline) {
        const diffTotalMs =
          rawDeadline.getTime() - rawAssignedAt.getTime();
        const totalDays = Math.floor(
          diffTotalMs / (1000 * 60 * 60 * 24),
        );
        prazoTotal = `${totalDays} dia${totalDays > 1 ? "s" : ""}`;
      }

      if (rawAssignedAt && rawCompletedAt) {
        const diffExecMs =
          rawCompletedAt.getTime() - rawAssignedAt.getTime();
        const execD = Math.floor(
          diffExecMs / (1000 * 60 * 60 * 24),
        );
        const execH = Math.floor(
          (diffExecMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60),
        );
        const execM = Math.floor(
          (diffExecMs % (1000 * 60 * 60)) / (1000 * 60),
        );
        tempoExecucao =
          execD > 0
            ? `${execD}d ${execH}h ${execM}min`
            : `${execH}h ${execM}min`;
      }

      if (rawCompletedAt && rawDeadline) {
        const diffRestMs =
          rawDeadline.getTime() - rawCompletedAt.getTime();
        isAtrasado = diffRestMs < 0;
        const absRest = Math.abs(diffRestMs);
        const restD = Math.floor(absRest / (1000 * 60 * 60 * 24));
        const restH = Math.floor(
          (absRest % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60),
        );
        const restM = Math.floor(
          (absRest % (1000 * 60 * 60)) / (1000 * 60),
        );
        tempoRestanteOuAtraso =
          restD > 0
            ? `${restD}d ${restH}h ${restM}min`
            : `${restH}h ${restM}min`;
      }

      return (
        <div
          key={job.id}
          className={cn(
            "bg-slate-50 dark:bg-nvu-surface border rounded-2xl transition-all shadow-sm overflow-hidden",
            isExpanded
              ? "border-slate-300 dark:border-white/20 ring-1 ring-slate-200 dark:ring-white/10"
              : "border-slate-200/80 dark:border-white/5 hover:border-slate-300 dark:hover:border-white/10",
          )}
        >
          <button
            className="w-full flex flex-col p-4 focus:outline-none"
            onClick={() =>
              setExpandedJobId(isExpanded ? null : job.id)
            }
          >
            <div className="flex items-center justify-between w-full">
              <div className="flex items-center gap-3 min-w-0">
                {/* Check / Cross */}
                <div
                  className={cn(
                    "w-[34px] h-[34px] rounded-full flex items-center justify-center shrink-0 border shadow-inner",
                    isAtrasado
                      ? "bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/50"
                      : "bg-teal-50 dark:bg-teal-950/20 border-teal-200 dark:border-teal-900/50",
                  )}
                >
                  {isAtrasado ? (
                    <X
                      size={16}
                      className="text-amber-600 dark:text-amber-400"
                      strokeWidth={2.5}
                    />
                  ) : (
                    <Check
                      size={16}
                      className="text-teal-600 dark:text-teal-400"
                      strokeWidth={2.5}
                    />
                  )}
                </div>

                {/* Name and Badge */}
                <div className="flex items-center gap-2.5 min-w-0">
                  <h4 className="text-[15px] sm:text-[16px] font-bold text-slate-900 dark:text-white truncate tracking-tight">
                    {getNomeContratoHistorico(job, contract)}
                  </h4>
                  <span
                    className={cn(
                      "h-[18px] px-2 text-[9px] font-bold tracking-wide rounded-md uppercase flex items-center justify-center shrink-0 leading-none border",
                      isAtrasado
                        ? "bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-200/50 dark:border-amber-500/20"
                        : "bg-teal-50 dark:bg-teal-500/10 text-teal-700 dark:text-teal-400 border-teal-200/50 dark:border-teal-500/20",
                    )}
                  >
                    {isAtrasado
                      ? "O prazo expirou"
                      : "Dentro do prazo"}
                  </span>
                </div>
              </div>
              <div className="text-slate-400 dark:text-nvu-muted shrink-0 ml-2">
                <ChevronRight
                  size={18}
                  className={cn(
                    "transition-transform duration-300",
                    isExpanded ? "rotate-90" : "",
                  )}
                />
              </div>
            </div>

            {/* Divider */}
            <div className="h-px w-full bg-slate-200/80 dark:bg-white/5 my-3"></div>

            {/* Info row */}
            <div className="flex items-center justify-start w-full gap-x-2 sm:gap-x-4 gap-y-1.5 overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
              {driverLabel && (
                <>
                  <div className="nvu-ops-history-driver flex items-center gap-1.5 shrink-0" data-testid="operation-driver">
                    <UserRound size={13} className="text-gray-500 dark:text-nvu-muted shrink-0" aria-hidden="true" />
                    <span className="text-[11px] sm:text-[11.5px] font-semibold text-gray-800 dark:text-nvu-text whitespace-nowrap">{driverLabel}</span>
                  </div>
                  <div className="w-px h-3.5 bg-gray-200 dark:bg-nvu-line shrink-0"></div>
                </>
              )}
              <div className="flex items-center gap-1.5 shrink-0">
                <Package
                  size={13}
                  className="text-gray-500 dark:text-nvu-muted shrink-0"
                />
                <span className="text-[11px] sm:text-[11.5px] font-medium text-gray-700 dark:text-nvu-text-soft whitespace-nowrap">
                  {progressByJobId.get(String(job.id)) || 0}{" "}
                  {(progressByJobId.get(String(job.id)) || 0) === 1 ? "viagem" : "viagens"}
                </span>
              </div>

              {!jobTrailerlessSimulator && (
                <>
                  <div className="w-px h-3.5 bg-gray-200 dark:bg-nvu-line shrink-0"></div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <Truck
                      size={13}
                      className="text-gray-500 dark:text-nvu-muted shrink-0"
                    />
                    <span className="text-[11px] sm:text-[11.5px] font-medium text-gray-700 dark:text-nvu-text-soft whitespace-nowrap">
                      {trailer?.name || "Nenhum"}
                    </span>
                  </div>

                  <div className="w-px h-3.5 bg-gray-200 dark:bg-nvu-line shrink-0"></div>
                </>
              )}

              <div className="flex items-center gap-1.5 shrink-0 pr-1">
                <Truck
                  size={13}
                  className="text-gray-500 dark:text-nvu-muted shrink-0"
                />
                <span className="text-[11px] sm:text-[11.5px] font-medium text-gray-700 dark:text-nvu-text-soft whitespace-nowrap">
                  {vehicle?.name || "Nenhum"}
                </span>
              </div>
            </div>
          </button>

          {isExpanded && (
            <div className="px-4 pb-4 animate-in fade-in slide-in-from-top-2 duration-200">
              <div className="bg-gray-50 dark:bg-nvu-strip rounded-xl border border-gray-100 dark:border-nvu-line/60 p-2.5 mb-3 space-y-2">
                {/* Total de Ganhos */}
                <div className="flex items-center gap-2">
                  <Banknote
                    size={11}
                    className="text-green-500 dark:text-green-400 shrink-0"
                    strokeWidth={2.5}
                  />
                  <div className="flex items-center gap-2 min-w-0 w-full">
                    <span className="text-[10px] font-medium text-gray-500 dark:text-nvu-muted shrink-0">
                      Total de ganhos:
                    </span>
                    <div className="text-[11.5px] font-semibold min-w-0 break-words">
                      <HistoryMoneySummary groups={jobMoneyGroups} />
                    </div>
                  </div>
                </div>

                {/* Prazo total */}
                <div className="flex items-center gap-2">
                  <CalendarDays
                    size={11}
                    className="text-gray-400 dark:text-nvu-muted shrink-0"
                    strokeWidth={2.5}
                  />
                  <div className="flex items-center gap-2 min-w-0 w-full">
                    <span className="text-[10px] font-medium text-gray-500 dark:text-nvu-muted shrink-0">
                      Prazo total:
                    </span>
                    <span className="text-[11.5px] font-semibold text-gray-900 dark:text-nvu-text truncate">
                      {prazoTotal}
                    </span>
                  </div>
                </div>

                {/* Execução */}
                <div className="flex items-center gap-2">
                  <Clock
                    size={11}
                    className="text-gray-400 dark:text-nvu-muted shrink-0"
                    strokeWidth={2.5}
                  />
                  <div className="flex items-center gap-2 min-w-0 w-full">
                    <span className="text-[10px] font-medium text-gray-500 dark:text-nvu-muted shrink-0">
                      Execução:
                    </span>
                    <span className="text-[11.5px] font-semibold text-gray-900 dark:text-nvu-text truncate">
                      {tempoExecucao}
                    </span>
                  </div>
                </div>

                {/* Tempo restante / Atraso */}
                <div className="flex items-center gap-2">
                  <Hourglass
                    size={11}
                    className={cn(
                      "shrink-0",
                      isAtrasado
                        ? "text-red-500 dark:text-red-400"
                        : "text-gray-400 dark:text-nvu-muted",
                    )}
                    strokeWidth={2.5}
                  />
                  <div className="flex items-center gap-2 min-w-0 w-full">
                    <span
                      className={cn(
                        "text-[10px] font-medium shrink-0",
                        isAtrasado
                          ? "text-red-600/80 dark:text-red-400/80"
                          : "text-gray-500 dark:text-nvu-muted",
                      )}
                    >
                      {isAtrasado ? "Atraso:" : "Tempo restante:"}
                    </span>
                    <span
                      className={cn(
                        "text-[11.5px] font-semibold truncate",
                        isAtrasado
                          ? "text-red-600 dark:text-red-400"
                          : "text-gray-900 dark:text-nvu-text",
                      )}
                    >
                      {tempoRestanteOuAtraso}
                    </span>
                  </div>
                </div>
              </div>

              {/* Result Message */}
              <div
                className={cn(
                  "flex items-center gap-2 rounded-xl px-3 py-2 border",
                  isAtrasado
                    ? "bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/20"
                    : "bg-emerald-50 dark:bg-emerald-500/10 border-emerald-100 dark:border-emerald-500/20",
                )}
              >
                <div
                  className={cn(
                    "shrink-0 w-[17px] h-[17px] rounded-full flex items-center justify-center",
                    isAtrasado
                      ? "bg-amber-200/50 dark:bg-amber-500/20 text-amber-700 dark:text-amber-400"
                      : "bg-emerald-200/50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400",
                  )}
                >
                  {isAtrasado ? (
                    <X size={10} strokeWidth={3} />
                  ) : (
                    <Check size={10} strokeWidth={3} />
                  )}
                </div>
                <div className="flex flex-col justify-center">
                  <h4
                    className={cn(
                      "text-[12px] font-semibold mb-0.5 tracking-tight leading-none",
                      isAtrasado
                        ? "text-amber-800 dark:text-amber-500"
                        : "text-emerald-800 dark:text-emerald-500",
                    )}
                  >
                    Resultado da operação
                  </h4>
                  <p
                    className={cn(
                      "text-[10px] font-normal leading-tight",
                      isAtrasado
                        ? "text-amber-700/80 dark:text-amber-400/80"
                        : "text-emerald-700/80 dark:text-emerald-400/80",
                    )}
                  >
                    {isAtrasado
                      ? "Não foi concluído no prazo estabelecido."
                      : "Dentro do prazo estabelecido."}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      );
      })}
    </div>
  );
}
