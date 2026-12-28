import React, { useState } from "react";
import { statusLine, type Person, type PersonState } from "../../../lib/intelligenceBoard";
import { plural } from "../missionDraft";
import { MissionTimeline, type TimelineItem } from "./MissionTimeline";
import { OperationInfo, OperationResults } from "./OperationSheets";
import { DeadlineLane, PersonFace } from "./people";
import { contractIdOf, type HubKit, type MissionRow } from "./Missions";

const TAGS: Record<PersonState, [string, string]> = { late: ["Vencido", " is-warn"], idle: ["Parado", " is-warn"], soon: ["Último dia", ""], ok: ["No prazo", " is-ok"], ready: ["Concluir", ""], wait: ["A iniciar", ""], finished: ["Concluiu", " is-ok"], closed: ["Encerrado", ""], free: ["Sem missão", ""] };
export type RouteRow = MissionRow & { key?: string; state: "done" | "current" | "pending" | "review" | "unavailable"; issue?: string };

/** A rota de uma pessoa. A operação aberta no app vale antes da resposta do servidor. */
export function personItems(rows: RouteRow[], p: Person): TimelineItem[] {
  const now = p.job ? contractIdOf(p) : "", at = rows.findIndex((r) => r.state !== "done" && (now ? r.id === now : r.state === "current")), next = rows.findIndex((r, i) => i !== at && r.state !== "done" && (at < 0 || i > at) && r.state !== "review" && r.state !== "unavailable"), pending = p.state === "wait" && !!p.job;
  return rows.map((row, i): TimelineItem => {
    const state = row.state === "done" ? "done" : i === at && !pending ? "run" : i === (pending ? at : next) ? "next" : "plan";
    return { row, n: i + 1, key: row.key, state, here: state === "run" ? [p] : [], soon: [], done: row.state === "done" ? 1 : 0, warn: row.state === "review" || row.state === "unavailable",
      note: row.state === "review" ? row.issue || "Revisar" : row.state === "unavailable" ? row.issue || "Indisponível" : state === "next" ? (at >= 0 && !pending ? "Libera ao concluir a atual" : "Falta iniciar") : undefined };
  });
}
function Sentence({ person: p, now }: { person: Person; now: number }) {
  const left = Math.max(0, p.total - p.done), miss = left > 0 && `Falta${left === 1 ? "" : "m"} ${plural(left, "viagem", "viagens")}.`, due = p.dueMs != null && statusLine({ ...p, state: "ok" }, now).replace("Até ", "");
  if (p.state === "late") return <>{miss} {statusLine(p, now)}.</>;
  if (p.state === "idle") return <>Sem viagem há <b>{statusLine(p, now).replace("Parado há ", "")}</b>.{due && <> Prazo: {due}.</>}</>;
  if (p.state === "soon") return <>{miss} <b>{statusLine(p, now)}</b>.</>;
  if (p.state === "ready") return <>Fez todas as viagens. Falta concluir.</>;
  if (p.state === "wait") return <>Operação liberada, falta iniciar.</>;
  if (p.state === "finished") return <>Concluiu as operações da missão.</>;
  if (p.state === "closed") return <>Plano encerrado para este motorista.</>;
  if (p.state === "free") return <>Nenhuma operação em andamento.</>;
  return <>{due ? <>Prazo: <b>{due}</b>.</> : "Sem prazo definido."}{p.forecastMs != null && p.dueMs != null && (p.forecastMs <= p.dueMs ? " No ritmo atual, dá tempo." : " No ritmo atual, passa do prazo.")}</>;
}

/** Um motorista: situação, prazo, cobrança e a rota dele. `children`: decisões que dependem da empresa. */
export function DriverPage({ kit, person: p, rows, meta, loading, vehicles, children }: { kit: HubKit; person: Person; rows: RouteRow[]; /** missão e ciclo, confirmados pelo servidor */ meta: string; loading: boolean; vehicles: (row: MissionRow) => string[]; children?: React.ReactNode }) {
  const [sheet, setSheet] = useState<{ kind: "info" | "results"; item: TimelineItem } | null>(null), items = personItems(rows, p), nudge = kit.nudge(p), self = p.id === kit.uid, done = rows.filter((r) => r.state === "done").length;
  const row = sheet && rows.find((r) => r.id === sheet.item.row.id);
  return <div className="iw-wide" aria-busy={loading}><section className="nk-card iw-head"><header><PersonFace person={p} photoOf={kit.photoOf} /><h2 className="nk-h">{p.name}</h2><span className={`nk-tag${TAGS[p.state][1]}`}>{TAGS[p.state][0]}</span></header>
      <p className="iw-lead-text"><Sentence person={p} now={kit.now} /></p>
      {p.job && p.dueMs != null && p.state !== "ready" && p.state !== "wait" && <DeadlineLane person={p} />}
      {meta && <p className="iw-meta">{meta}{rows.length > 0 && `, ${done} de ${plural(rows.length, "operação", "operações")}`}</p>}
      {!self && <div className={`iw-duo${nudge ? "" : " is-one"}`}>{nudge && <button type="button" className="nk-btn" disabled={nudge.disabled} onClick={nudge.onClick}>{nudge.label}</button>}<button type="button" className="nk-cut nk-btn2" onClick={() => kit.talk(p)}>Conversar</button></div>}</section>
    {children}
    <MissionTimeline key={p.id} items={items} now={kit.now} photoOf={kit.photoOf} onInfo={(item) => setSheet({ kind: "info", item })} onResults={(item) => setSheet({ kind: "results", item })} />
    {sheet?.kind === "info" && row && <OperationInfo item={sheet.item} pay={row.pay ?? null} vehicles={vehicles(row)} onClose={() => setSheet(null)} />}
    {sheet?.kind === "results" && <OperationResults item={sheet.item} jobs={kit.jobs.filter((j) => String(j.driverId || j.motoristaId || j.assignedDriverId || "") === p.id)} team={1} who={p.name} companyId={kit.companyId} uid={kit.uid} companyView onClose={() => setSheet(null)} />}</div>;
}
