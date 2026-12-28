import React, { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { dayLabel, operations, type OperationState, type Person } from "../../../lib/intelligenceBoard";
import type { Transport } from "../../../../functions/src/intelligenceModel";
import { Sheet } from "../../AssistantPanels";
import { plural } from "../missionDraft";
import { Headline, Vehicle, VoiceWave } from "./HubShell";
import { Faces, PersonRow, type PhotoOf } from "./people";

export type HubAction = { label: string; onClick: () => void; disabled?: boolean };
export type DecisionCard = { key: string; tag: string; warn?: boolean; people: Person[]; title: string; text: string; primary: HubAction; secondary: HubAction };
export type HomeHero = { title: string; lines: React.ReactNode[]; stats?: [string, number][]; actions: HubAction[] };
export type MissionBrief = { name: string; paused: boolean; percent: number | null; endsMs: number | null; /** próxima operação da missão */ next?: string; summary: string; kind?: Transport; more: number; onOpen: () => void };
export type PlanRow = { key: string; kind: Transport; name: string; trips: number; days: number; count: number };
export type SpeakingNow = { text: string; onStop: () => void } | null;

export const OPERATION_LABELS: Record<OperationState, [string, string]> = { running: ["Em andamento", "is-ok"], soon: ["Perto do prazo", "is-soon"], late: ["Atrasadas", "is-late"] };
const ORDER: OperationState[] = ["running", "soon", "late"];

export function HubSection({ title, action, note, warn }: { title: string; action?: HubAction; note?: React.ReactNode; warn?: boolean }) {
  return <h3 className={`nk-sec iw-sec${warn ? " is-warn" : ""}`}>{title}{action ? <button type="button" className="nk-link" disabled={action.disabled} onClick={action.onClick}>{action.label}</button> : note != null ? <span>{note}</span> : null}</h3>;
}

/** Situação das operações: em andamento, perto do prazo e atrasadas. Tocar abre quem está em cada uma. */
export function OperationsCard({ people, onOpen }: { people: Person[]; onOpen: (state: OperationState) => void }) {
  const by = operations(people), total = ORDER.reduce((n, k) => n + by[k].length, 0), idle = people.filter((p) => p.state === "wait").length;
  return <><HubSection title="Situação das operações" note={idle ? `${idle} a iniciar` : undefined} />
    <div className="nk-card iw-ops" data-testid="hub-operations">{total > 0 && <span className="iw-mix" aria-hidden="true">{ORDER.filter((k) => by[k].length).map((k) => <i key={k} className={OPERATION_LABELS[k][1]} style={{ flex: by[k].length }} />)}</span>}
      <div>{ORDER.map((k) => <button key={k} type="button" className={OPERATION_LABELS[k][1]} disabled={!by[k].length} onClick={() => onOpen(k)}><b className="nk-num">{by[k].length}</b><span>{k === "late" && by[k].length === 1 ? "Atrasada" : OPERATION_LABELS[k][0]}</span></button>)}</div></div></>;
}
export function OperationsSheet({ state, people, photoOf, now, onPerson, nudge, onClose }: {
  state: OperationState; people: Person[]; photoOf: PhotoOf; now: number; onPerson: (id: string) => void; nudge?: HubAction; onClose: () => void;
}) {
  const list = operations(people)[state], [shown, setShown] = useState(20);
  return <Sheet className="nvu-gx-sheet nk nk-sheet iw-sheet" title={OPERATION_LABELS[state][0]} subtitle={plural(list.length, "operação", "operações")} onClose={onClose}>
    <div className="iw-list">{list.slice(0, shown).map((p) => <PersonRow key={p.id} person={p} photoOf={photoOf} now={now} onClick={() => onPerson(p.id)} />)}
      {list.length > shown && <button type="button" className="nk-link iw-all" onClick={() => setShown(shown + 20)}>Ver mais</button>}</div>
    {nudge && <button type="button" className="nk-btn ni-gap" disabled={nudge.disabled} onClick={nudge.onClick}>{nudge.label}</button>}</Sheet>;
}

/** Decisões do empresário: um cartão por assunto, rolando para os lados, com a posição embaixo. */
export function DecisionDeck({ cards, photoOf }: { cards: DecisionCard[]; photoOf: PhotoOf }) {
  const rail = useRef<HTMLDivElement>(null), [at, setAt] = useState(0), index = Math.min(at, cards.length - 1);
  useEffect(() => { if (at > cards.length - 1) setAt(Math.max(0, cards.length - 1)); }, [at, cards.length]);
  if (!cards.length) return null;
  const go = (i: number) => { const el = rail.current, card = el?.children[i] as HTMLElement | undefined; if (el && card) el.scrollTo({ left: card.offsetLeft - (el.children[0] as HTMLElement).offsetLeft, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); };
  const onScroll = () => { const el = rail.current; if (!el) return; const first = (el.children[0] as HTMLElement).offsetLeft, x = el.scrollLeft + el.clientWidth * .4, end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4; setAt(end ? cards.length - 1 : Math.max(0, [...el.children].filter((c) => (c as HTMLElement).offsetLeft - first < x).length - 1)); };
  return <div className="iw-decisions"><div className={`iw-deck${cards.length > 1 ? "" : " is-one"}`} ref={rail} tabIndex={cards.length > 1 ? 0 : undefined} role="group" aria-label="Decisões" onScroll={onScroll}>
    {cards.map((c) => <article key={c.key} className={`nk-card iw-decision${c.warn ? " is-late" : ""}`} data-decision={c.key}><header><span>{c.tag}</span><Faces people={c.people} photoOf={photoOf} max={3} /></header><h3>{c.title}</h3><p>{c.text}</p>
      <div className="iw-duo"><button type="button" className="nk-btn" disabled={c.primary.disabled} onClick={c.primary.onClick}>{c.primary.label}</button><button type="button" className="nk-cut nk-btn2" disabled={c.secondary.disabled} onClick={c.secondary.onClick}>{c.secondary.label}</button></div></article>)}</div>
    {cards.length > 1 && <div className="iw-dots"><button type="button" className="nk-icon" aria-label="Decisão anterior" disabled={index === 0} onClick={() => go(index - 1)}><ChevronLeft size={20} /></button><span aria-hidden="true">{cards.map((c, i) => <i key={c.key} className={i === index ? "is-on" : undefined} />)}</span><small aria-live="polite">{index + 1} de {cards.length}</small>
      <button type="button" className="nk-icon" aria-label="Próxima decisão" disabled={index === cards.length - 1} onClick={() => go(index + 1)}><ChevronRight size={20} /></button></div>}</div>;
}

export function Hero({ hero, speaking, note, children }: { hero: HomeHero; speaking: SpeakingNow; note?: string; children?: React.ReactNode }) {
  return <section className="iw-hero"><div className="iw-nest" data-iw-nest="" />
    <Headline text={hero.title} />{speaking ? <VoiceWave text={speaking.text} onStop={speaking.onStop} /> : <p className="iw-say">{hero.lines.map((line, i) => <React.Fragment key={i}>{i > 0 && " "}<span>{line}</span></React.Fragment>)}</p>}
    {!speaking && note && <p className="iw-note" role="status">{note}</p>}
    {hero.stats && <dl className="ni-stats iw-stats">{hero.stats.map(([label, value]) => <div key={label}><dt>{label}</dt><dd className="nk-num">{value}</dd></div>)}</dl>}
    {children}
    {hero.actions.length > 0 && <div className={hero.actions.length > 1 ? "iw-duo" : "iw-duo is-one"}>{hero.actions.map((a, i) => <button key={a.label} type="button" className={i ? "nk-cut nk-btn2" : "nk-btn"} disabled={a.disabled} onClick={a.onClick}>{a.label}</button>)}</div>}</section>;
}

export function PlanList({ rows }: { rows: PlanRow[] }) {
  return <div className="nk-card">{rows.map((r) => <div key={r.key} className="nk-row"><span className="iw-vbox"><Vehicle kind={r.kind} /></span><span className="nk-grow"><b>{r.name}</b><small>{plural(r.trips, "viagem", "viagens")}, {plural(r.days, "dia", "dias")}</small></span><b className="nk-num iw-times">{r.count}×</b></div>)}</div>;
}
export function MissionBriefCard({ mission: m }: { mission: MissionBrief }) {
  return <button type="button" className="nk-card iw-mission" onClick={m.onOpen}>
    {m.percent != null && <><span className="iw-mission-top"><b className="nk-num">{m.percent}%</b><small className="nk-grow">das viagens</small>{m.endsMs != null && <small>termina ~{dayLabel(m.endsMs)}</small>}</span><span className="nk-bar"><i style={{ width: `${m.percent}%` }} /></span></>}
    <span className="iw-mission-foot"><span className="nk-grow"><small>{m.paused ? "Pausada" : m.next ? "Próxima" : "Por motorista"}</small><b>{(!m.paused && m.next) || m.summary}</b>{m.more > 0 && <small>e mais {plural(m.more, "missão", "missões")}</small>}</span><Vehicle kind={m.kind} /></span></button>;
}

export function ManagerHome({ hero, speaking, note, decisions, people, photoOf, onOperations, mission, plan, activity, onActivity }: {
  hero: HomeHero; speaking: SpeakingNow; note?: string; decisions: DecisionCard[]; people: Person[]; photoOf: PhotoOf; onOperations: (state: OperationState) => void;
  mission: MissionBrief | null; plan: PlanRow[] | null; activity: React.ReactNode; onActivity: () => void;
}) {
  return <div className="iw-home"><div className="iw-lead"><Hero hero={hero} speaking={speaking} note={note}><DecisionDeck cards={decisions} photoOf={photoOf} /></Hero></div>
    <div className="iw-side">{plan && <><HubSection title="O que o plano prevê" /><PlanList rows={plan} /></>}
      {people.some((p) => p.job) || mission ? <OperationsCard people={people} onOpen={onOperations} /> : null}
      {mission && <><HubSection title={mission.name} action={{ label: "Abrir", onClick: mission.onOpen }} /><MissionBriefCard mission={mission} /></>}
      {activity && <><HubSection title="Atividade do assistente" action={{ label: "Ver tudo", onClick: onActivity }} />{activity}</>}</div></div>;
}
