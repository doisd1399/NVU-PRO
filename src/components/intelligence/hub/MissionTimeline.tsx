import React, { useState } from "react";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
import type { Transport } from "../../../../functions/src/intelligenceModel";
import { statusLine, type Person } from "../../../lib/intelligenceBoard";
import { pad, plural } from "../missionDraft";
import { HubSection } from "./ManagerHome";
import { Vehicle } from "./HubShell";
import { Faces, PersonFace, isWarn, type PhotoOf } from "./people";

export type TimelineRow = { id: string; kind?: Transport; name: string; trips?: number; days?: number; /** nome da missão, quando a rota junta mais de uma */ mission?: string };
export type TimelineState = "done" | "run" | "next" | "plan";
export type TimelineItem = { row: TimelineRow; n: number; state: TimelineState; key?: string; /** quem está nela agora */ here: Person[]; /** quantos já concluíram */ done: number; /** o que falta para ela andar, quando é a rota de uma pessoa */ note?: string; warn?: boolean };

/** A rota da equipe: o que está rodando agora e o que já foi concluído por alguém. A próxima de cada um é assunto da página dele. */
export function teamItems(rows: TimelineRow[], at: { here: (id: string) => Person[]; done: (id: string) => number }): TimelineItem[] {
  return rows.map((row, i) => { const here = at.here(row.id), done = at.done(row.id); return { row, n: i + 1, here, done, state: here.length ? "run" : done ? "done" : "plan" }; });
}

const FEW = 2, PLAN = 6;
const goal = (r: TimelineRow) => `${r.mission ? `${r.mission} · ` : ""}${plural(r.trips || 0, "viagem", "viagens")}, ${plural(r.days || 0, "dia", "dias")}`;
/** `team`: quantas pessoas fazem a missão; sem ele, é a rota de uma pessoa só. */
export function MissionTimeline({ items, driverView, team, now, photoOf, onPerson, onMore, onInfo, onResults, below, sequence }: {
  driverView?: boolean;
  sequence?: { own: boolean; onOpen: () => void; editor?: React.ReactNode };
  items: TimelineItem[]; team?: number; now: number; photoOf: PhotoOf; onPerson?: (id: string) => void; onMore?: () => void; onInfo: (item: TimelineItem) => void; onResults: (item: TimelineItem) => void; /** logo abaixo do que está em execução */ below?: React.ReactNode;
}) {
  const organizer = React.useRef<HTMLDivElement>(null);
  const editing = !!sequence?.editor;
  React.useEffect(() => {
    if (!editing) return;
    const frame = requestAnimationFrame(() => organizer.current?.scrollIntoView({ block: "start" }));
    return () => cancelAnimationFrame(frame);
  }, [editing]);
  const [open, setOpen] = useState(false), [all, setAll] = useState(false);
  const by = (s: TimelineState) => items.filter((x) => x.state === s), finished = by("done"), running = by("run"), next = by("next"), plan = driverView ? [] : by("plan"), shown = all || plan.length <= PLAN + 1 ? plan : plan.slice(0, PLAN);
  const links = (x: TimelineItem) => <div className="iw-acts"><button type="button" className="nk-link" onClick={() => onInfo(x)}>Informações</button>{(x.here.length > 0 || x.done > 0) && <button type="button" className="nk-link" onClick={() => onResults(x)}>Resultados</button>}</div>;
  const count = (x: TimelineItem) => team != null && team > 1 && x.done > 0 && <span className="iw-made nk-mu">{x.done} de {team} {x.done === 1 ? "concluiu" : "concluíram"}</span>;
  const step = (x: TimelineItem, body: React.ReactNode) => <li key={x.key || x.row.id} className={`iw-op is-${x.state}`} data-operation={x.n}><i aria-label={x.state === "done" ? "Concluída" : undefined}>{x.state === "done" ? <Check size={15} strokeWidth={3} /> : <b>{pad(x.n)}</b>}</i><div>{body}</div></li>;
  const who = (x: TimelineItem, p: Person) => { const warn = isWarn(p), body = <><PersonFace person={p} photoOf={photoOf} /><b>{p.name}</b><span className={warn ? "nk-wa" : "nk-mu"}>{p.done} de {p.total || x.row.trips || 0}{onPerson && <ChevronRight size={16} aria-hidden="true" />}</span><span className={`nk-bar${warn ? " is-warn" : ""}`}><i style={{ width: `${p.percent}%` }} /></span><small className={warn ? "nk-wa" : "nk-mu"}>{statusLine(p, now)}</small></>;
    return onPerson ? <button key={p.id} type="button" className="iw-who-row" aria-label={`Ver detalhes de ${p.name}`} onClick={() => onPerson(p.id)}>{body}</button> : <div key={p.id} className="iw-who-row">{body}</div>; };
  const nextCard = next.length > 0 && <><HubSection title="Próxima operação" /><ol>{next.map((x) => step(x, <div className="nk-card iw-box"><div className="iw-next"><span className="nk-grow"><b>{x.row.name}</b><small>{goal(x.row)}</small>{x.note && <small className={x.warn ? "nk-wa" : undefined}>{x.note}</small>}</span><Vehicle kind={x.row.kind} /></div>{links(x)}</div>))}</ol></>;
  const left = finished.length > 0 || running.length > 0 || !!below, right = next.length > 0 || plan.length > 0 || !!sequence;
  return <div className={`iw-timeline${!driverView && left && right ? " iw-pair" : ""}`}>
    {left && <div>{finished.length > 0 && <><button type="button" className="iw-fold" aria-expanded={open} onClick={() => setOpen(!open)}><i><Check size={15} strokeWidth={3} /></i><b className="nk-grow">{plural(finished.length, "operação concluída", "operações concluídas")}</b><ChevronDown size={18} /></button>
      {open && <ol>{finished.map((x) => step(x, <><b>{x.row.name}</b>{x.row.mission && <small className="nk-mu"> {x.row.mission}</small>}{count(x)}{links(x)}</>))}</ol>}</>}
      {running.length > 0 && <><HubSection title="Em execução" /><ol>{running.map((x) => step(x, <div className="nk-card iw-box"><header><b className="nk-grow">{x.row.name}</b>{count(x)}</header>
        {x.here.slice(0, FEW).map((p) => who(x, p))}
        {x.here.length > FEW && <button type="button" className="iw-more" onClick={onMore}><Faces people={x.here.slice(FEW)} photoOf={photoOf} max={3} /><span className="nk-grow">mais {x.here.length - FEW}</span><ChevronRight size={17} /></button>}
        {links(x)}</div>))}</ol></>}{driverView && nextCard}{below}</div>}
    {right && !(driverView && left) && <div>{nextCard}
      {(plan.length > 0 || sequence) && <div ref={organizer} className="iw-scheduled">
        <HubSection title={sequence ? "Operações programadas" : "Programadas"} note={sequence ? undefined : plural(plan.length, "operação", "operações")} />
        {sequence && !editing && <div className="iw-order-line">
          <small>{sequence.own ? "Própria deste motorista" : "Segue a ordem da missão"}</small>
          <button type="button" className="nk-link" aria-label="Sequência das operações · Organizar" onClick={sequence.onOpen}>Organizar</button>
        </div>}
        {sequence?.editor || <><ol className="nk-card iw-plan">{shown.map((x) => step(x, <button type="button" aria-label={`Informações: ${x.row.name}`} onClick={() => onInfo(x)}><b className="nk-grow">{x.row.name}</b>{x.note ? <small className={x.warn ? "nk-wa" : undefined}>{x.note}</small> : <small>{x.row.mission ? `${x.row.mission} · ` : ""}{plural(x.row.trips || 0, "viagem", "viagens")}</small>}</button>))}</ol>
        {plan.length > shown.length && <button type="button" className="nk-link iw-all" onClick={() => setAll(true)}>Ver as {plan.length} programadas</button>}</>}</div>}</div>}
  </div>;
}
