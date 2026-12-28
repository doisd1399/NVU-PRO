import React, { useMemo } from "react";
import { labels, type TripReward } from "../../../../functions/src/intelligenceModel";
import { useTripHistory } from "../../../hooks/useTripHistory";
import { selectCanonicalOperationTrips } from "../../../lib/currentOperation";
import { workTiming, type Row } from "../../../lib/assistant/appFacts";
import { driverOf } from "../../../lib/intelligenceBoard";
import { formatHistoryMoney } from "../../../lib/tripMoneyPresentation";
import { summarizeTripMoney } from "../../../lib/tripMoneySummary";
import { Sheet } from "../../AssistantPanels";
import { pad, plural } from "../missionDraft";
import { Vehicle } from "./HubShell";
import type { TimelineItem } from "./MissionTimeline";

const SHEET = "nvu-gx-sheet nk nk-sheet iw-sheet";
type Line = [label: string, value: React.ReactNode, tone?: string];
const Lines = ({ rows }: { rows: Line[] }) => <dl className="iw-kv">{rows.map(([label, value, tone]) => <div key={label}><dt>{label}</dt><dd className={tone}>{value}</dd></div>)}</dl>;
const money = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Os números combinados com o cliente e a empresa. O prazo é do cliente: aqui só se lê. */
export function OperationInfo({ item, vehicles, pay, onClose, children }: { item: TimelineItem; vehicles?: string[]; /** null = sem pagamento; undefined = não informado aqui */ pay?: TripReward | null; onClose: () => void; children?: React.ReactNode }) {
  const { row, n } = item, rows: Line[] = [["Operação", `${pad(n)} · ${row.name}`]];
  if (row.kind) rows.push(["Transporte", labels[row.kind]]);
  if (row.trips) rows.push(["Viagens", row.trips]); if (row.days) rows.push(["Prazo", plural(row.days, "dia", "dias")]);
  if (vehicles?.length) rows.push([vehicles.length > 1 ? "Veículos" : "Veículo", vehicles.join(", ")]);
  if (pay !== undefined) rows.push(["Pix por viagem", pay?.on && pay.cents ? money(pay.cents) : "Sem pagamento"]);
  if (pay?.floor) rows.push(["Frete no jogo", `R$ ${pay.floor.toLocaleString("pt-BR")} ou mais`]);
  return <Sheet className={SHEET} title="Informações" onClose={onClose}><div className="iw-info"><Vehicle kind={row.kind} scale={1.8} /></div><Lines rows={rows} />{children}</Sheet>;
}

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

/** O que a operação já rendeu. As viagens só são lidas com a folha aberta. */
export function OperationResults({ item, jobs, team, who, companyId, uid, companyView = false, onClose }: {
  item: TimelineItem; jobs: Row[]; /** quantas pessoas fazem a operação */ team: number; /** "equipe" ou o nome de quem está aberto */ who: string; companyId: string; uid: string; companyView?: boolean; onClose: () => void;
}) {
  const mine = useMemo(() => operationJobs(jobs, item.row.id), [jobs, item.row.id]), ids = useMemo(() => jobIdsOf(mine), [mine]), goal = (item.row.trips || 0) * team;
  const { historicoTrips, loading } = useTripHistory(companyId, { userId: uid, companyView, jobIds: ids });
  const made = Math.min(goal || Infinity, mine.reduce((n, job) => n + (Number(job.progress) || 0), 0)), groups = earnings(mine, historicoTrips || []);
  const rows: Line[] = [...(team > 1 || who === "equipe" ? [["Concluíram", `${item.done} de ${team}`] as Line] : []), ["Viagens confirmadas", `${made} de ${goal}`], ["Ganhos no jogo", loading && !groups.length ? "Conferindo…" : <Earned groups={groups} />, "is-gain"]];
  return <Sheet className={SHEET} title="Resultados" subtitle={`${pad(item.n)} · ${item.row.name}, ${who}`} onClose={onClose}><Lines rows={rows} /></Sheet>;
}
