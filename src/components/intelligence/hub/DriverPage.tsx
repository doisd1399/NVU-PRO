import React, { useMemo, useState } from "react";
import { driverOf, type Person } from "../../../lib/intelligenceBoard";
import type { TripReward } from "../../../../functions/src/intelligenceModel";
import { plural } from "../missionDraft";
import { LinkRow } from "../parts";
import type { HubAction } from "./ManagerHome";
import { MissionTimeline, type TimelineItem } from "./MissionTimeline";
import { ChartNoAxesColumnIncreasing, ListOrdered, SlidersHorizontal } from "lucide-react";
import { OperationDesk } from "../../operations/OperationDesk";
import type { OperationTab } from "../../operations/OperationSheet";
import { OperationHistory, finishedJobs } from "./OperationHistory";
import { OperationOpen, payFacts } from "./OperationSheets";
import { DeadlineLane, PersonFace, PersonTag, TrackBody, placeOf } from "./people";
import { useRides } from "./Ride";
import { HERE, contractIdOf, type HubKit, type MissionRow } from "./Missions";

export type RouteRow = MissionRow & { key?: string; state: "done" | "current" | "pending" | "review" | "unavailable" | /** da missão, mas não é enviada a esta pessoa */ "outside"; issue?: string };

/** A rota de uma pessoa. A operação aberta no app vale antes da resposta do servidor. */
export function personItems(rows: RouteRow[], p: Person): TimelineItem[] {
  const now = p.job ? contractIdOf(p) : "", at = rows.findIndex((r) => r.state !== "done" && (now ? r.id === now : r.state === "current")), next = rows.findIndex((r, i) => i !== at && r.state !== "done" && (at < 0 || i > at) && r.state !== "review" && r.state !== "unavailable" && r.state !== "outside"), pending = p.state === "wait" && !!p.job;
  const seen = new Map<string, number>();
  return rows.flatMap((row, i): TimelineItem[] => {
    // Cada missão tem a sua numeração, a mesma da página dela.
    const n = (seen.get(row.mission || "") || 0) + 1; seen.set(row.mission || "", n);
    const state = row.state === "done" ? "done" : i === at && !pending ? "run" : i === (pending ? at : next) ? "next" : "plan";
    if (row.state === "outside" && i !== at) return [];
    return [{ row, n, key: row.key, state, here: state === "run" ? [p] : [], done: row.state === "done" ? 1 : 0, warn: row.state === "review" || row.state === "unavailable",
      note: row.state === "review" ? row.issue || "Revisar" : row.state === "unavailable" ? row.issue || "Indisponível" : state === "next" ? (at >= 0 && !pending ? "Libera ao concluir a atual" : "Falta iniciar") : undefined }];
  });
}
function Sentence({ person: p, now }: { person: Person; now: number }) {
  if (p.state === "ready") return <>Fez todas as viagens. Falta concluir a operação.</>;
  if (p.state === "wait") return p.job || p.where ? <>Operação liberada, falta iniciar.</> : null;
  if (p.state === "finished") return <>Concluiu as operações. A próxima sai quando houver outra missão.</>;
  if (!p.job || p.forecastMs == null || p.dueMs == null || now > p.dueMs) return null;
  return p.forecastMs <= p.dueMs ? <>No ritmo atual, dá tempo.</> : <>No ritmo atual, passa do prazo.</>;
}

/** Um motorista: situação, prazo, cobrança e a rota dele. `children`: decisões que dependem da empresa. */
export function DriverPage({ kit, person: p, rows, meta, loading, vehicles, own, editor, loose, sequence, children }: { kit: HubKit; person: Person; rows: RouteRow[]; /** missão e ciclo, confirmados pelo servidor */ meta: string; loading: boolean; vehicles: (row: MissionRow) => string[]; /** o próprio motorista vendo o trabalho dele: o que fazer agora, sem as opções da empresa */ own?: HubAction; /** editar metas e pagamento da operação */ editor?: (row: MissionRow) => React.ReactNode; /** pagamento do trabalho atual quando ele não vem de missão nem de fila */ loose?: { pay: TripReward | null; edit: React.ReactNode }; /** mudar a sequência das operações só desta pessoa */ sequence?: { own: boolean; onOpen: () => void }; children?: React.ReactNode }) {
  const [current, setCurrent] = useState<OperationTab | null>(null), [sheet, setSheet] = useState<{ start: OperationTab; item: TimelineItem } | null>(null), jobs = useMemo(() => kit.jobs.filter((j) => driverOf(j) === p.id), [kit.jobs, p.id]),
    // O que já foi feito está no histórico, com as filas e as avulsas: não aparece duas vezes.
    made = useMemo(() => new Set(finishedJobs(jobs).map((j) => String(j.contractId || j.contratoId || ""))), [jobs]), items = personItems(rows, p).filter((x) => x.state !== "done" || !made.has(x.row.id)), nudge = kit.nudge(p), self = p.id === kit.uid, done = rows.filter((r) => r.state === "done").length, ride = useRides()(p), say = Sentence({ person: p, now: kit.now });
  const doing = p.job ? rows.find((r) => r.id === contractIdOf(p)) : undefined, row = sheet && rows.find((r) => r.id === sheet.item.row.id);
  return <div className="iw-wide" aria-busy={loading}><section className="nk-card iw-head iw-driver"><header><PersonFace person={p} photoOf={kit.photoOf} /><h2 className="nk-h">{p.name}</h2><PersonTag person={p} /></header>
      <div className="iw-track-page"><TrackBody person={p} now={kit.now} ride={ride} full /></div>
      <div className="iw-driver-side">
      {p.job && p.dueMs != null && p.state !== "ready" && p.state !== "wait" && <DeadlineLane person={p} />}
      {say && <p className="iw-lead-text">{say}</p>}
      {meta && <p className="iw-meta">{meta}{rows.length > 0 && `, ${done} de ${plural(rows.length, "operação concluída", "operações concluídas")}`}</p>}
      {!self && <div className={`iw-duo${nudge ? "" : " is-one"}`}>{nudge && <button type="button" className="nk-btn" disabled={nudge.disabled} onClick={nudge.onClick}>{nudge.label}</button>}<button type="button" className="nk-cut nk-btn2" onClick={() => kit.talk(p)}>Conversar</button></div>}
      {p.job && <div className="iw-duo">{own ? <button type="button" className="nk-btn" onClick={own.onClick}>{own.label}</button> : <button type="button" className="nk-cut nk-btn2" onClick={() => setCurrent("info")}><SlidersHorizontal size={17} />Opções</button>}<button type="button" className="nk-cut nk-btn2" onClick={() => setCurrent("results")}><ChartNoAxesColumnIncreasing size={17} />Resultados</button></div>}</div></section>
    {sequence && <div className="nk-card ni-gap"><LinkRow icon={<ListOrdered size={20} />} title="Sequência das operações" hint={sequence.own ? "Própria deste motorista" : "Segue a ordem da missão"} onClick={sequence.onOpen} /></div>}
    {children}
    <MissionTimeline key={p.id} items={items} now={kit.now} photoOf={kit.photoOf} onInfo={(item) => setSheet({ start: "info", item })} onResults={(item) => setSheet({ start: "results", item })}
      below={<OperationHistory own={!!own} jobs={jobs} now={kit.now} returnTo={HERE} />} />
    {current && p.job && <OperationDesk known own={!!own} jobId={String(p.job.id)} start={current} now={kit.now} returnTo={HERE} context={placeOf(p)} facts={own ? undefined : payFacts(doing ? doing.pay ?? null : loose?.pay)} onClose={() => setCurrent(null)}>{doing ? editor?.(doing) : loose?.edit}</OperationDesk>}
    {sheet && <OperationOpen own={!!own} item={sheet.item} start={sheet.start} jobs={jobs} now={kit.now} companyId={kit.companyId} uid={kit.uid} returnTo={HERE} context={row?.mission} pay={row?.pay ?? null} vehicles={row ? vehicles(row) : []} onClose={() => setSheet(null)}>{row && editor?.(row)}</OperationOpen>}</div>;
}
