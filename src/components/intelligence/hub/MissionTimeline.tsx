import React, { useState } from "react";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
import type { Transport } from "../../../../functions/src/intelligenceModel";
import { firstName, statusLine, type Person } from "../../../lib/intelligenceBoard";
import { pad, plural } from "../missionDraft";
import { HubSection } from "./ManagerHome";
import { Vehicle } from "./HubShell";
import { Faces, PersonFace, isWarn, type PhotoOf } from "./people";

export type TimelineRow = { id: string; kind?: Transport; name: string; trips?: number; days?: number; /** nome da missão, quando a rota junta mais de uma */ mission?: string };
export type TimelineState = "done" | "run" | "next" | "plan";
export type TimelineItem = { row: TimelineRow; n: number; state: TimelineState; key?: string; /** quem está nela agora */ here: Person[]; /** quem vai para ela em seguida */ soon: Person[]; /** quantos já concluíram */ done: number; /** o que falta para ela andar, quando é a rota de uma pessoa */ note?: string; warn?: boolean };

/** A rota da equipe: o que todos concluíram, o que está rodando, a próxima e as programadas. */
export function teamItems(rows: TimelineRow[], team: number, at: { here: (id: string) => Person[]; soon: (id: string) => Person[]; done: (id: string) => number }): TimelineItem[] {
  const all = rows.map((row, i) => ({ row, n: i + 1, here: at.here(row.id), soon: at.soon(row.id), done: at.done(row.id) }));
  const first = all.findIndex((x) => !x.here.length && (x.soon.length > 0 || x.done < team));
  return all.map((x, i) => ({ ...x, state: x.here.length ? "run" : team > 0 && x.done >= team ? "done" : x.soon.length || i === first ? "next" : "plan" }));
}

const FEW = 2, PLAN = 6;
const goal = (r: TimelineRow) => `${r.mission ? `${r.mission} · ` : ""}${plural(r.trips || 0, "viagem", "viagens")}, ${plural(r.days || 0, "dia", "dias")}`;
/** `team`: quantas pessoas fazem a missão; sem ele, é a rota de uma pessoa só. */
export function MissionTimeline({ items, team, now, photoOf, onPerson, onMore, onInfo, onResults, children }: {
  items: TimelineItem[]; team?: number; now: number; photoOf: PhotoOf; onPerson?: (id: string) => void; onMore?: () => void; onInfo: (item: TimelineItem) => void; onResults: (item: TimelineItem) => void; /** depois das programadas */ children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false), [all, setAll] = useState(false);
  const by = (s: TimelineState) => items.filter((x) => x.state === s), finished = by("done"), running = by("run"), next = by("next"), plan = by("plan"), shown = all || plan.length <= PLAN + 1 ? plan : plan.slice(0, PLAN);
  const links = (x: TimelineItem) => <div className="iw-acts"><button type="button" className="nk-link" onClick={() => onInfo(x)}>Informações</button><button type="button" className="nk-link" onClick={() => onResults(x)}>Resultados</button></div>;
  const step = (x: TimelineItem, body: React.ReactNode) => <li key={x.key || x.row.id} className={`iw-op is-${x.state}`} data-operation={x.n}><i aria-label={x.state === "done" ? "Concluída" : undefined}>{x.state === "done" ? <Check size={15} strokeWidth={3} /> : <b>{pad(x.n)}</b>}</i><div>{body}</div></li>;
  const who = (x: TimelineItem, p: Person) => { const warn = isWarn(p), body = <><PersonFace person={p} photoOf={photoOf} /><b>{p.name}</b><span className={warn ? "nk-wa" : "nk-mu"}>{p.done} de {p.total || x.row.trips || 0}</span><span className={`nk-bar${warn ? " is-warn" : ""}`}><i style={{ width: `${p.percent}%` }} /></span><small className={warn ? "nk-wa" : "nk-mu"}>{statusLine(p, now)}</small></>;
    return onPerson ? <button key={p.id} type="button" className="iw-who-row" onClick={() => onPerson(p.id)}>{body}</button> : <div key={p.id} className="iw-who-row">{body}</div>; };
  const left = finished.length > 0 || running.length > 0, right = next.length > 0 || plan.length > 0 || !!children;
  return <div className={`iw-timeline${left && right ? " iw-pair" : ""}`}>
    {left && <div>{finished.length > 0 && <><button type="button" className="iw-fold" aria-expanded={open} onClick={() => setOpen(!open)}><i><Check size={15} strokeWidth={3} /></i><b className="nk-grow">{plural(finished.length, "operação concluída", "operações concluídas")}</b><ChevronDown size={18} /></button>
      {open && <ol>{finished.map((x) => step(x, <><b>{x.row.name}</b>{x.row.mission && <small className="nk-mu"> {x.row.mission}</small>}{links(x)}</>))}</ol>}</>}
      {running.length > 0 && <><HubSection title="Em execução" /><ol>{running.map((x) => step(x, <div className="nk-card iw-box"><header><b className="nk-grow">{x.row.name}</b>{team != null && <span className="nk-mu">{x.done} de {team}</span>}</header>
        {x.here.slice(0, FEW).map((p) => who(x, p))}
        {x.here.length > FEW && <button type="button" className="iw-more" onClick={onMore}><Faces people={x.here.slice(FEW)} photoOf={photoOf} max={3} /><span className="nk-grow">mais {x.here.length - FEW}</span><ChevronRight size={17} /></button>}
        {links(x)}</div>))}</ol></>}</div>}
    {right && <div>{next.length > 0 && <><HubSection title="Próxima operação" /><ol>{next.map((x) => step(x, <div className="nk-card iw-box"><div className="iw-next"><span className="nk-grow"><b>{x.row.name}</b><small>{goal(x.row)}</small>{x.note ? <small className={x.warn ? "nk-wa" : undefined}>{x.note}</small> : x.soon.length > 0 ? <small>{x.soon.length > 2 ? `${x.soon.length} a iniciar` : `${x.soon.map((p) => firstName(p.name)).join(" e ")}, a iniciar`}</small> : null}</span><Vehicle kind={x.row.kind} /></div>{links(x)}</div>))}</ol></>}
      {plan.length > 0 && <><HubSection title="Programadas" note={plural(plan.length, "operação", "operações")} /><ol className="nk-card iw-plan">{shown.map((x) => step(x, <button type="button" aria-label={`Informações: ${x.row.name}`} onClick={() => onInfo(x)}><b className="nk-grow">{x.row.name}</b>{x.note ? <small className={x.warn ? "nk-wa" : undefined}>{x.note}</small> : <small>{x.row.mission ? `${x.row.mission} · ` : ""}{plural(x.row.trips || 0, "viagem", "viagens")}</small>}</button>))}</ol>
        {plan.length > shown.length && <button type="button" className="nk-link iw-all" onClick={() => setAll(true)}>Ver as {plan.length} programadas</button>}</>}
      {children}</div>}
  </div>;
}
