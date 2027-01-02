import React, { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import type { Person } from "../../../lib/intelligenceBoard";
import { Headline, VoiceWave } from "./HubShell";
import { Faces, type PhotoOf } from "./people";

export type HubAction = { label: string; onClick: () => void; disabled?: boolean };
export type DecisionCard = { key: string; tag: string; warn?: boolean; dismiss?: () => void; people: Person[]; title: string; text: string; primary: HubAction; secondary: HubAction };
export type HomeHero = { title: string; lines: React.ReactNode[]; actions: HubAction[] };
export type SpeakingNow = { text: string; onStop: () => void } | null;

export function HubSection({ title, action, note, warn }: { title: string; action?: HubAction; note?: React.ReactNode; warn?: boolean }) {
  return <h3 className={`nk-sec iw-sec${warn ? " is-warn" : ""}`}>{title}{action ? <button type="button" className="nk-link" disabled={action.disabled} onClick={action.onClick}>{action.label}</button> : note != null ? <span>{note}</span> : null}</h3>;
}

/** Decisões do empresário: um cartão por assunto, rolando para os lados, com a posição embaixo. */
export function DecisionDeck({ cards, photoOf }: { cards: DecisionCard[]; photoOf: PhotoOf }) {
  const rail = useRef<HTMLDivElement>(null), [at, setAt] = useState(0), index = Math.min(at, cards.length - 1);
  useEffect(() => { if (at > cards.length - 1) setAt(Math.max(0, cards.length - 1)); }, [at, cards.length]);
  if (!cards.length) return null;
  const go = (i: number) => { const el = rail.current, card = el?.children[i] as HTMLElement | undefined; if (el && card) el.scrollTo({ left: card.offsetLeft - (el.children[0] as HTMLElement).offsetLeft, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); };
  const onScroll = () => { const el = rail.current; if (!el) return; const first = (el.children[0] as HTMLElement).offsetLeft, x = el.scrollLeft + el.clientWidth * .4, end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4; setAt(end ? cards.length - 1 : Math.max(0, [...el.children].filter((c) => (c as HTMLElement).offsetLeft - first < x).length - 1)); };
  return <div className="iw-decisions"><div className={`iw-deck${cards.length > 1 ? "" : " is-one"}`} ref={rail} tabIndex={cards.length > 1 ? 0 : undefined} role="group" aria-label="Decisões" onScroll={onScroll}>
    {cards.map((c) => <article key={c.key} className={`nk-card iw-decision${c.warn ? " is-late" : ""}`} data-decision={c.key}><header><span>{c.tag}</span><div className="iw-aware"><Faces people={c.people} photoOf={photoOf} max={3} />
        {c.dismiss && <button type="button" className="nk-icon" aria-label="Fechar aviso de prazo" onClick={c.dismiss}><X size={19} /></button>}
      </div></header><h3>{c.title}</h3><p>{c.text}</p>
      <div className="iw-duo"><button type="button" className="nk-btn" disabled={c.primary.disabled} onClick={c.primary.onClick}>{c.primary.label}</button><button type="button" className="nk-cut nk-btn2" disabled={c.secondary.disabled} onClick={c.secondary.onClick}>{c.secondary.label}</button></div></article>)}</div>
    {cards.length > 1 && <div className="iw-dots"><button type="button" className="nk-icon" aria-label="Decisão anterior" disabled={index === 0} onClick={() => go(index - 1)}><ChevronLeft size={20} /></button><span aria-hidden="true">{cards.map((c, i) => <i key={c.key} className={i === index ? "is-on" : undefined} />)}</span><small aria-live="polite">{index + 1} de {cards.length}</small>
      <button type="button" className="nk-icon" aria-label="Próxima decisão" disabled={index === cards.length - 1} onClick={() => go(index + 1)}><ChevronRight size={20} /></button></div>}</div>;
}

export function Hero({ hero, speaking, note, children }: { hero: HomeHero; speaking: SpeakingNow; note?: string; children?: React.ReactNode }) {
  return <section className="iw-hero"><div className="iw-nest" data-iw-nest="" />
    <Headline text={hero.title} />{speaking ? <VoiceWave text={speaking.text} onStop={speaking.onStop} /> : <p className="iw-say">{hero.lines.map((line, i) => <React.Fragment key={i}>{i > 0 && " "}<span>{line}</span></React.Fragment>)}</p>}
    {!speaking && note && <p className="iw-note" role="status">{note}</p>}
    {children}
    {hero.actions.length > 0 && <div className={hero.actions.length > 1 ? "iw-duo" : "iw-duo is-one"}>{hero.actions.map((a, i) => <button key={a.label} type="button" className={i ? "nk-cut nk-btn2" : "nk-btn"} disabled={a.disabled} onClick={a.onClick}>{a.label}</button>)}</div>}</section>;
}

/** Início da empresa: a estrela, o que depende do empresário e a equipe ao vivo. Missões e atividade têm a área delas. */
export function ManagerHome({ hero, speaking, note, decisions, photoOf, children }: { hero: HomeHero; speaking: SpeakingNow; note?: string; decisions: DecisionCard[]; photoOf: PhotoOf; /** a equipe */ children?: React.ReactNode }) {
  return <div className="iw-home"><div className="iw-lead"><Hero hero={hero} speaking={speaking} note={note}><DecisionDeck cards={decisions} photoOf={photoOf} /></Hero></div>
    <div className="iw-side">{children}</div></div>;
}
