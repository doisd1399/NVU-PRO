import React, { useMemo, useState } from "react";
import { labels, type TripReward } from "../../../../functions/src/intelligenceModel";
import { useOperationalStore } from "../../../context/AppContext";
import { useCompanyStore } from "../../../context/CompanyContext";
import { useTripHistory } from "../../../hooks/useTripHistory";
import { selectCanonicalOperationTrips } from "../../../lib/currentOperation";
import { completedOnTimeOf, workTiming, type Row } from "../../../lib/assistant/appFacts";
import { driverOf } from "../../../lib/intelligenceBoard";
import { applySimulatorCurrencyContext, normalizeTrip } from "../../../lib/metricsEngine";
import { formatHistoryMoney } from "../../../lib/tripMoneyPresentation";
import { summarizeTripMoney } from "../../../lib/tripMoneySummary";
import { OperationDesk } from "../../operations/OperationDesk";
import { payFacts } from "../../operations/payFacts";
import { OperationPeople, OperationSheet, type OperationFact, type OperationTab } from "../../operations/OperationSheet";
import { pad, plural } from "../missionDraft";
import type { PhotoOf } from "./people";
import type { TimelineItem } from "./MissionTimeline";

export { payFacts };

/** Só o trabalho mais recente de cada pessoa nesta operação: outros ciclos da mesma missão não se somam. */
export function operationJobs(jobs: Row[], contractId: string): Row[] {
  const last = new Map<string, Row>();
  for (const job of jobs) { const id = driverOf(job); if (!id || String(job.contractId || job.contratoId || "") !== contractId || job.status === "cancelled") continue; const old = last.get(id); if (!old || (workTiming(job).startedMs ?? 0) > (workTiming(old).startedMs ?? 0)) last.set(id, job); }
  return [...last.values()];
}
export const jobIdsOf = (jobs: Row[]) => [...new Set(jobs.flatMap((job) => [String(job.id || ""), String(job.operationId || "")]))].filter(Boolean).sort();
export const earnings = (jobs: Row[], trips: readonly unknown[]) => summarizeTripMoney(jobs.flatMap((job) => selectCanonicalOperationTrips(job as never, trips as never, driverOf(job)) as unknown as Record<string, unknown>[]));
/** Um valor por moeda; sem moeda confirmada não há total. */
export function Earned({ groups }: { groups: ReturnType<typeof earnings> }) {
  const known = groups.filter((g) => g.currencyStatus === "known" && g.value != null);
  return <>{known.length ? known.map((g) => <span key={g.currency} className="iw-earned">{formatHistoryMoney(g.value, g.currency, g.currencyStatus)}</span>) : "–"}</>;
}

type Opened = {
  item: TimelineItem; start: OperationTab; /** trabalhos de quem está sendo visto */ jobs: Row[]; now: number; companyId: string; uid: string; /** o próprio motorista */ own?: boolean;
  context?: string; pay?: TripReward | null; vehicles?: string[]; returnTo?: string; onClose: () => void; children?: React.ReactNode;
};
/** Uma operação de uma pessoa: o trabalho dela, com as opções da gestão. Antes de existir um trabalho, só o que foi combinado. */
export function OperationOpen({ item, start, jobs, now, own, context, pay, vehicles, returnTo, onClose, children }: Opened) {
  const job = operationJobs(jobs, item.row.id)[0], used = job && (item.state === "run" || item.state === "done" || job.status === "pending");
  return used ? <OperationDesk jobId={String(job.id)} start={start} own={own} now={now} returnTo={returnTo} context={context} facts={payFacts(pay)} onClose={onClose}>{children}</OperationDesk>
    : <OperationSheet onClose={onClose} info={planned(item, { context, pay, vehicles })}>{children}</OperationSheet>;
}
const planned = ({ row, n, note, state, done }: TimelineItem, x: { context?: string; pay?: TripReward | null; vehicles?: string[] }) => ({
  name: row.name, context: x.context || `Operação ${pad(n)}`, kind: row.kind, status: note ? { label: note, tone: "pending" as const } : state === "done" ? { label: "Concluída", tone: "done" as const } : { label: done ? "Em andamento" : "Programada", tone: "pending" as const },
  facts: [...(row.trips ? [{ label: "Viagens", value: row.trips }] : []), ...(row.days ? [{ label: "Prazo", value: plural(row.days, "dia", "dias") }] : []), ...(row.kind ? [{ label: "Transporte", value: labels[row.kind] }] : []), ...payFacts(x.pay),
    ...(x.vehicles?.length ? [{ label: x.vehicles.length > 1 ? "Veículos" : "Veículo", value: x.vehicles.join(", "), wide: true }] : [])] as OperationFact[],
});

/** A operação de uma missão: o combinado, o resultado da equipe e cada motorista, que abre o trabalho dele. */
export function TeamOperation({ item, start, jobs, now, companyId, uid, context, pay, vehicles, returnTo, team, nameOf, photoOf, onClose, children }: Opened & { /** quantas pessoas fazem a operação */ team: number; nameOf: (id: string) => string; photoOf: PhotoOf }) {
  const [tab, setTab] = useState(start), [open, setOpen] = useState(""), { companies } = useCompanyStore(), { simulators } = useOperationalStore();
  const mine = useMemo(() => operationJobs(jobs, item.row.id), [jobs, item.row.id]), ids = useMemo(() => jobIdsOf(mine), [mine]), each = item.row.trips || 0, goal = each * team;
  // As viagens só são lidas com os resultados à vista.
  const { historicoTrips, loading } = useTripHistory(companyId, { userId: uid, companyView: true, jobIds: ids, enabled: tab === "results" });
  const read = useMemo(() => mine.map((job) => { const id = driverOf(job); return { id, job, trips: selectCanonicalOperationTrips(job as never, (historicoTrips || []) as never, id).map((trip) => applySimulatorCurrencyContext(normalizeTrip(trip as never), companies, simulators)) as unknown as Record<string, unknown>[] }; }), [mine, historicoTrips, companies, simulators]);
  const person = (id: string) => ({ id, name: nameOf(id) || String(mine.find((job) => driverOf(job) === id)?.driverName || "Motorista"), photo: photoOf(id) }), made = (job: Row) => Number(job.progress) || 0, total = mine.reduce((n, job) => n + made(job), 0);
  if (open) return <OperationDesk jobId={open} now={now} returnTo={returnTo} context={context} facts={payFacts(pay)} onClose={() => setOpen("")}>{children}</OperationDesk>;
  const base = planned(item, { context, pay, vehicles });
  return <OperationSheet onClose={onClose} tab={tab} onTab={setTab}
    info={{ ...base, status: item.state === "run" ? { label: `${item.here.length} em operação`, tone: "active" } : base.status, progress: { done: total, required: goal, percent: goal ? Math.min(100, Math.round(total / goal * 100)) : 0 }, facts: [{ label: "Concluíram", value: `${item.done} de ${team}` }, ...base.facts] }}
    results={{ trips: read.flatMap((x) => x.trips), required: goal, loading, total: <Earned groups={summarizeTripMoney(read.flatMap((x) => x.trips))} />, people: read.map(({ id, job, trips }) => ({ ...person(id), done: Math.max(made(job), trips.length), total: each, earned: <Earned groups={summarizeTripMoney(trips)} /> })) }}>
    {mine.length > 0 && <OperationPeople title="Motoristas nesta operação" people={mine.map((job) => { const id = driverOf(job), over = job.status === "completed"; return { ...person(id), note: over ? ["Concluiu", completedOnTimeOf(job) === true ? "no prazo" : completedOnTimeOf(job) === false ? "fora do prazo" : ""].filter(Boolean).join(" ") : `${made(job)} de ${plural(each, "viagem", "viagens")}`, onOpen: () => setOpen(String(job.id)) }; })} />}
    {children}</OperationSheet>;
}
