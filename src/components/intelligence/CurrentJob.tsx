import React, { useEffect, useMemo, useState } from "react";
import { Clock, Truck } from "lucide-react";
import { useOperationalStore, useSessionStore } from "../../context/AppContext";
import { useTripHistory } from "../../hooks/useTripHistory";
import { deriveCurrentOperationProgress, selectCurrentOperationJob } from "../../lib/currentOperation";
import { operationTitle } from "../../lib/missionOperation";
import { operationDateMs, resolveOperationContract } from "../../lib/operationResultSummary";
import { isOpenJobStatus } from "../../lib/jobStatus";
import { operationClock } from "../../lib/partnershipOperation";
import type { Transport } from "../../../functions/src/intelligenceModel";
import { VehicleSilhouette } from "../fleet/VehicleType";
import { Section } from "./parts";

const day = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
const states = { active: ["Em andamento", " is-ok"], pending: ["Não iniciado", ""], late: ["Atrasado", " is-bad"], ready: ["Aguardando conclusão", " is-ok"] } as const;

/** Trabalho atual do motorista, na própria página de progresso. Os dados já estão no app (os mesmos de Trabalhos ativos), então aparece sem esperar o servidor. */
export function CurrentJob({ companyId, driverId, jobId, fallback = null }: { /** enquanto o trabalho não chegou ao app */ fallback?: React.ReactNode; companyId: string; driverId: string; /** trabalho apontado pelo servidor, quando a resposta já chegou */ jobId?: string }) {
  const { jobs, contracts, vehicles, trailers } = useOperationalStore(), { currentUser } = useSessionStore();
  const job = useMemo(() => jobs.find((item) => item.id === jobId && item.companyId === companyId && isOpenJobStatus(item.status)) || selectCurrentOperationJob(jobs, driverId, companyId), [jobs, jobId, driverId, companyId]) as (ReturnType<typeof useOperationalStore>["jobs"][number] & Record<string, any>) | null;
  const ids = useMemo(() => [...new Set([String(job?.id || ""), String(job?.operationId || "")])].filter(Boolean), [job?.id, job?.operationId]);
  const { historicoTrips, loading } = useTripHistory(companyId, { userId: currentUser?.id, companyView: true, jobIds: ids });
  const [now, setNow] = useState(Date.now);
  useEffect(() => { if (!job) return; const timer = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(timer); }, [!!job]);
  if (!job) return <>{fallback}</>;

  const contract = resolveOperationContract(job, contracts), snapshot = job;
  const kind = (snapshot.intelligenceKind || (contract as { intelligenceKind?: Transport } | null)?.intelligenceKind) as Transport | undefined;
  const trailer = trailers.find((item) => item.id === (job.trailerId || contract?.trailerId))?.name || snapshot.trailerName;
  const { title, detail } = operationTitle({ name: contract?.name || snapshot.contractName || "Operação", intelligenceKind: kind }, trailer);
  const vehicle = vehicles.find((item) => item.id === job.vehicleId)?.name || snapshot.vehicleName || snapshot.vehicleSnapshot?.name || "Veículo não confirmado";
  const total = Math.max(0, Number(contract?.totalDeliveries) || 0), done = deriveCurrentOperationProgress(job, historicoTrips || [], driverId);
  const percent = total ? Math.min(100, Math.round((done / total) * 100)) : 0, due = operationDateMs(job.dueAt || job.deadlineDate);
  const state = job.status === "pending" ? "pending" : job.status === "awaiting_completion" ? "ready" : job.status === "delayed" || (due > 0 && due < now) ? "late" : "active";
  const waiting = loading && !done;
  return <><Section title="Trabalho atual" /><article className="nk-card ni-job" aria-label={`Trabalho atual: ${title}, ${detail}`} data-testid="intelligence-current-job">
    <header>{kind ? <span className="ni-job-art"><VehicleSilhouette type={kind} height={26} /></span> : null}<span className="nk-grow"><b className="nk-h">{title}</b><small>{detail}</small></span>
      <span className={"nk-tag" + states[state][1]}>{states[state][0]}</span></header>
    <p className="ni-count"><span>{waiting ? "Conferindo as viagens…" : <><b className="nk-num">{done}</b> de {total} {total === 1 ? "viagem" : "viagens"}</>}</span><strong>{waiting ? "" : percent + "%"}</strong></p>
    <span className={"nk-bar" + (waiting ? " is-waiting" : "")}><i style={{ width: `${waiting ? 100 : percent}%` }} /></span>
    <footer><span><Truck size={16} aria-hidden="true" />{vehicle}</span>
      <span><Clock size={16} aria-hidden="true" />{!due ? "Sem prazo definido" : state === "late" ? `Prazo venceu em ${day.format(due)}` : `Até ${day.format(due)} · faltam ${operationClock(due, now).replaceAll(" · ", " ")}`}</span></footer>
  </article></>;
}
