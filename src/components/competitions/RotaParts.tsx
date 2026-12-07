import React from "react";
import type { ScoringMode, VehicleCategory } from "../../lib/competitions";
import { Person } from "./CompetitionParts";
import { timeSpan, type Slot } from "./ArenaParts";
import "./Pista.css";

/**
 * Tema "Pista NVU" da página do desafio (1.0.670): placas usinadas com cantos chanfrados, ícones próprios da NVU (traço em degradê
 * turquesa e preenchimento suave), confronto com miras, radar na vaga aberta e selo VS, a pista do horário com o caminhão na largada,
 * a medalha do "Como vencer" e os efeitos (todos desligados com "reduzir animações" no aparelho). Cores nos dois temas (`Pista.css`).
 */

/** Degradês dos ícones e o xadrez da bandeira de chegada: uma vez por página (a folha do regulamento, fora da página, usa os mesmos). */
export function PistaDefs() {
  return <svg className="pn-defs" width="0" height="0" aria-hidden="true" focusable="false"><defs>
    <linearGradient id="pn-gS" x1="3" y1="2" x2="21" y2="22" gradientUnits="userSpaceOnUse"><stop offset="0" className="pn-st-a" /><stop offset=".5" className="pn-st-b" /><stop offset="1" className="pn-st-c" /></linearGradient>
    <linearGradient id="pn-gF" x1="12" y1="2" x2="12" y2="22" gradientUnits="userSpaceOnUse"><stop offset="0" className="pn-st-fa" /><stop offset="1" className="pn-st-fb" /></linearGradient>
    <linearGradient id="pn-gT" x1="0" y1="0" x2="0" y2="14" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor="#B9FFF6" /><stop offset="1" stopColor="#3FC2B6" /></linearGradient>
    <linearGradient id="pn-gC" x1="0" y1="0" x2="196" y2="124" gradientUnits="userSpaceOnUse"><stop offset="0" className="pn-st-a" /><stop offset="1" className="pn-st-b" /></linearGradient>
    <pattern id="pn-chk" width="3" height="3" patternUnits="userSpaceOnUse"><rect width="3" height="3" fill="#0B161B" /><rect width="1.5" height="1.5" fill="#F2F6F7" /><rect x="1.5" y="1.5" width="1.5" height="1.5" fill="#F2F6F7" /></pattern>
  </defs></svg>;
}

const F = "url(#pn-gF)";
const ICONS = {
  podium: <><path d="M9 21v-9.2h6V21" fill={F} /><path d="M3 21v-5.6h6M15 17.2h6V21M2 21h20" /><path d="m12 3.4 1 2 2.2.33-1.6 1.56.38 2.2L12 8.45l-1.98 1.04.38-2.2-1.6-1.56L11 5.4z" fill={F} /></>,
  carreta: <><rect x="1.5" y="5.5" width="12.3" height="8.6" rx="1" fill={F} /><path d="M4.5 8.3h6.3M4.5 11.2h4M13.8 13.2h1.6" /><path d="M15.4 14.6V8.7c0-.6.4-1 1-1h2.9c.4 0 .7.2.9.5l1.5 2.6c.1.2.2.4.2.6v3.2" /><path d="M17.2 7.7v3.3h4.6M1.5 15h1.5M6.7 15h.2M10.3 15h6.6M20.5 15h1.4" /><circle cx="4.9" cy="16.6" r="1.7" /><circle cx="8.6" cy="16.6" r="1.7" /><circle cx="18.7" cy="16.6" r="1.7" /></>,
  truck: <><rect x="1.5" y="5.5" width="13" height="9" rx="1" fill={F} /><path d="M14.5 14.6V8.6c0-.6.4-1 1-1h3c.4 0 .7.2.9.5l2 3c.1.2.2.4.2.6v2.9" /><path d="M16.3 7.6v3.4h5.3M1.5 15h2.4M8.6 15h7.2M20.7 15h1.1M4.5 8.5h6.5" /><circle cx="6.2" cy="16.4" r="1.9" /><circle cx="18.3" cy="16.4" r="1.9" /></>,
  bus: <><rect x="1.5" y="5" width="21" height="10.6" rx="2" fill={F} /><path d="M4 7.4h3.2v2.7H4zM8.7 7.4h3.2v2.7H8.7zM13.4 7.4h3.2v2.7h-3.2zM18.2 7.4h2.5l.9 2.7h-3.4zM1.5 12.4h21" /><circle cx="6" cy="16.4" r="1.8" /><circle cx="17.6" cy="16.4" r="1.8" /></>,
  shield: <><path d="M12 2.7 19.3 5.4v5.7c0 4.5-3 8.3-7.3 10.1-4.3-1.8-7.3-5.6-7.3-10.1V5.4z" fill={F} /><path d="M12 5.4 16.8 7.2v3.9c0 3.1-1.9 5.8-4.8 7.2" opacity=".55" /><path d="m8.7 12 2.3 2.3 4.4-4.6" /></>,
  scale: <><path d="M12 5.2V20M8.3 20.6h7.4M4.4 7.6c2.6.5 5.1-.4 7.6-.4s5 .9 7.6.4" /><circle cx="12" cy="4.1" r="1.2" fill={F} /><path d="M4.4 7.6 2 13.6M4.4 7.6l2.4 6M19.6 7.6 17.2 13.6M19.6 7.6l2.4 6" /><path d="M1.8 13.6h5.2a2.6 2.6 0 0 1-5.2 0zM17 13.6h5.2a2.6 2.6 0 0 1-5.2 0z" fill={F} /></>,
  doc: <><path d="M14.4 2.8H6.6c-.9 0-1.6.7-1.6 1.6v15.2c0 .9.7 1.6 1.6 1.6h6" fill={F} /><path d="m14.4 2.8 4.6 4.6v3.6M14.4 2.8v3.5c0 .6.5 1.1 1.1 1.1H19M8.2 8h3.4M8.2 11h6.8M8.2 14h3.8" /><circle cx="17" cy="15.9" r="3" fill={F} /><path d="m15.5 18.5-.7 3.1 2.2-1 2.2 1-.7-3.1M16 15.9l.7.7 1.4-1.4" /></>,
  start: <><path d="M5 21.2V3.4" /><path d="M5 4.4h12l-3 3.9 3 3.9H5" fill={F} /></>,
  finish: <><path d="M5 21.2V3.4" /><path d="M5 4.4c2.3-1.2 4.7-1.2 7 0s4.7 1.2 7 0v8c-2.3 1.2-4.7 1.2-7 0s-4.7-1.2-7 0z" fill={F} /><path d="M8.5 3.6v8M12 4.4v8M15.5 5.2v8" opacity=".5" /></>,
  wheel: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2.3" fill={F} /><path d="M3.3 10.6c3 .9 5.5 1.1 6.4 1.1M20.7 10.6c-3 .9-5.5 1.1-6.4 1.1M12 14.3V21" /></>,
  box: <><path d="M12 2.8 20 7.2v9.6l-8 4.4-8-4.4V7.2z" fill={F} /><path d="m4 7.2 8 4.4 8-4.4M12 11.6v9.6M8 5l8 4.4" /></>,
  coin: <><ellipse cx="12" cy="6.8" rx="7" ry="3" fill={F} /><path d="M5 6.8v5.1c0 1.7 3.1 3 7 3s7-1.3 7-3V6.8" /><path d="M5 11.9V17c0 1.7 3.1 3 7 3s7-1.3 7-3v-5.1" /></>,
} as const;
export type PistaIconName = keyof typeof ICONS;
export const categoryIcon = (category?: VehicleCategory | "" | null): PistaIconName => category === "truck" ? "truck" : category === "bus" ? "bus" : "carreta";

/** Ícone da NVU (24×24): traço em degradê e o preenchimento suave das partes cheias. */
export function PistaIcon({ name, className }: { name: PistaIconName; className?: string }) {
  return <svg className={className ? `pn-ic ${className}` : "pn-ic"} viewBox="0 0 24 24" aria-hidden="true" focusable="false">{ICONS[name]}</svg>;
}

/** Ladrilho chanfrado com o ícone (A prova, regras, regulamento). */
export const PistaTile = ({ name, size }: { name: PistaIconName; size?: "lg" }) => <span className="pn-tile pn-cut" data-s={size} aria-hidden="true"><PistaIcon name={name} /></span>;

/** Troféu cheio da medalha do "Como vencer". */
const Trophy = () => <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7.6 3.2h8.8v4.9a4.4 4.4 0 0 1-8.8 0z" /><path d="M7.6 4.4H5.9a2.3 2.3 0 0 0 0 4.6h1.9V7.5H5.9a.8.8 0 0 1 0-1.6h1.7zM16.4 4.4h1.7a2.3 2.3 0 0 1 0 4.6h-1.9V7.5h1.9a.8.8 0 0 0 0-1.6h-1.7z" /><path d="M11 12.3h2v2.9h-2zM8.7 15.6h6.6l.6 2.5H8.1zM7.2 18.7h9.6v2H7.2z" /><path className="pn-gem-star" d="m12 4.5.62 1.26 1.39.2-1 .98.23 1.38L12 7.67l-1.24.65.23-1.38-1-.98 1.39-.2z" /></svg>;

/** Cabeçalho de seção da pista: três faixas, o título, a linha tracejada e o número da seção. */
export function PistaHead({ title, n }: { title: string; n: number }) {
  return <div className="pn-head"><span className="pn-mk" aria-hidden="true"><i /><i /><i /></span><h2 className="arena-label">{title}</h2><span className="pn-lane" aria-hidden="true" /><span className="pn-n" aria-hidden="true">{String(n).padStart(2, "0")}</span></div>;
}

/** Circuito desenhado atrás do título, com um traço de luz percorrendo a pista. */
export function PistaCircuit() {
  const d = "M24 92C22 66 40 56 70 56h44c18 0 26-12 30-26 4-14 20-20 30-8 10 12 4 40-8 56-12 16-28 26-56 26H44c-12 0-20-4-20-12z";
  return <svg className="pn-circuit" viewBox="0 0 196 124" aria-hidden="true" focusable="false"><path className="pn-c1" d={d} /><path className="pn-c0" d={d} /><path className="pn-cm" pathLength={100} d={d} /></svg>;
}

/** "Começa em 2 d 23 h" em placas de painel de largada; outros textos ficam como estão. */
export function PistaClock({ text }: { text: string }) {
  const match = /^(Come\u00e7a em|Termina em) (.+)$/.exec(text), parts = match && !/menos/.test(match[2]) ? [...match[2].matchAll(/(\d+)\s*(d|h|min)/g)] : [];
  if (!match || !parts.length) return <span className="arena-statusline-t" data-testid="status-clock">{text}</span>;
  return <span className="arena-statusline-t pn-count" data-testid="status-clock"><span>{match[1]}</span>{parts.map(([, n, unit], index) => <span className="pn-seg" key={unit} style={{ animationDelay: `${0.95 + index * 0.13}s` }}>{n}<small>{unit}</small></span>)}</span>;
}

/* ───────────── confronto ───────────── */
function Radar() {
  return <span className="pn-radar" aria-hidden="true">
    <svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="29" /><circle cx="32" cy="32" r="19.5" strokeDasharray="2 3" /><circle cx="32" cy="32" r="10" /><path d="M32 2v60M2 32h60" strokeOpacity=".6" /></svg>
    <i className="pn-sweep" /><b className="pn-blip" data-n="1" /><b className="pn-blip" data-n="2" /><span className="pn-core" />
  </span>;
}
function SlotView({ slot, side }: { slot: Slot; side: "a" | "b" }) {
  if (slot.empty) return <div className="pn-slot" data-side={side} data-empty="1">
    <span className="pn-lock"><span className="pn-frame pn-hazard"><Radar /></span></span>
    <strong>Vaga aberta</strong><small>aguardando motorista</small></div>;
  return <div className="pn-slot" data-side={side}>
    <span className="pn-lock"><span className="pn-frame pn-ava"><Person name={slot.name} photoURL={slot.photoURL || ""} uid={slot.uid || slot.key} />{slot.ready ? <i className="pn-on" title="Confirmado na sala" /> : null}</span></span>
    <strong>{slot.name}</strong>{slot.caption ? <small>{slot.caption}</small> : null}</div>;
}
/** Os dois lados frente a frente: você (turquesa) à esquerda, o adversário (âmbar) à direita, o selo VS ou o placar no meio. */
export function PistaVersus({ left, right, score, caption }: { left: Slot[]; right: Slot[]; score?: string; caption?: string }) {
  const many = Math.max(left.length, right.length) > 1, long = Boolean(score && score.length > 9);
  const lines = caption ? caption.split(" × ") : [];
  return <div className="pn-vs" data-many={many ? "1" : "0"} data-testid="versus">
    <span className="pn-vs-ring" aria-hidden="true" />
    <div className="pn-vs-in">
      <span className="pn-vs-seam" aria-hidden="true" />
      <div className="pn-vs-col">{left.map(slot => <SlotView key={slot.key} slot={slot} side="a" />)}</div>
      <div className="pn-vs-mid" data-long={long ? "1" : "0"}>
        <span className="pn-flare" aria-hidden="true" />
        {score ? <b className="pn-score">{long ? score.split(" × ").map((part, index) => <React.Fragment key={index}>{index ? <i>×</i> : null}<span>{part}</span></React.Fragment>) : score}</b> : <span className="pn-vsx">VS</span>}
        {caption ? <small>{lines.map((line, index) => <React.Fragment key={index}>{index ? <><br />× </> : null}{line}</React.Fragment>)}</small> : null}
      </div>
      <div className="pn-vs-col">{right.map(slot => <SlotView key={slot.key} slot={slot} side="b" />)}</div>
    </div>
  </div>;
}

/* ───────────── pista do horário ───────────── */
const hourFmt = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Sao_Paulo" });
function TrackGlyph({ category }: { category?: VehicleCategory | "" | null }) {
  const wheels = (xs: number[]) => <g fill="#0A1418" stroke="#62DCD0" strokeWidth="1">{xs.map(x => <circle key={x} cx={x} cy="11.5" r="1.8" />)}</g>;
  if (category === "bus") return <svg viewBox="0 0 28 14" aria-hidden="true"><rect x="0" y="1" width="27" height="9.2" rx="2" fill="url(#pn-gT)" /><path d="M2.5 3h3.4v2.8H2.5zM7.3 3h3.4v2.8H7.3zM12.1 3h3.4v2.8h-3.4zM16.9 3h3.4v2.8h-3.4zM21.7 3h2.6l1.1 2.8h-3.7z" fill="#0B1A1E" />{wheels([6, 21])}</svg>;
  const cab = <><path d="M18.6 9.6V3.4c0-.6.4-1 1-1h3.4c.4 0 .7.2.9.5l2.6 3.4c.2.3.3.6.3.9v2.4z" fill="url(#pn-gT)" /><path d="M20.3 3.6v2.8h4.2z" fill="#0B1A1E" /><rect x="0" y="9.6" width="27" height="1.3" fill="#2A9F96" /></>;
  if (category === "truck") return <svg viewBox="0 0 28 14" aria-hidden="true"><rect x="0" y="1.2" width="18.6" height="8.4" rx="1" fill="url(#pn-gT)" />{cab}{wheels([5, 22.4])}</svg>;
  return <svg viewBox="0 0 28 14" aria-hidden="true"><rect x="0" y="1.2" width="17.6" height="8.4" rx="1" fill="url(#pn-gT)" />{cab}{wheels([3.8, 7.4, 22.4])}</svg>;
}
/**
 * A faixa entre Início e Encerramento vira uma pista: bandeira de largada, o veículo (que avança com o tempo da prova), a duração no meio
 * e a bandeira quadriculada. Embaixo, a régua com os quartos do horário (só em provas de até 12 h).
 */
export function PistaTrack({ startMs, endMs, now, category }: { startMs: number; endMs: number; now: number; category?: VehicleCategory | "" | null }) {
  const total = Math.max(1, endMs - startMs), progress = Math.min(1, Math.max(0, (now - startMs) / total));
  const ticks = [0, 12.5, 25, 37.5, 50, 62.5, 75, 87.5, 100], labels = total <= 12 * 3_600_000 ? [25, 50, 75] : [];
  return <div className="pn-trackwrap" aria-hidden="true">
    <div className="pn-track" style={{ "--p": progress.toFixed(4) } as React.CSSProperties} data-live={progress > 0 && progress < 1 ? "1" : "0"}>
      <PistaIcon name="start" className="pn-tk-start" />
      <span className="pn-tk-fill" />
      <span className="pn-tk-line" />
      <span className="pn-tk-truck"><TrackGlyph category={category} /><i className="pn-tk-beam" /></span>
      <span className="pn-tk-dur">{timeSpan(total)} de prova</span>
      <svg className="pn-tk-fin" viewBox="0 0 24 24"><path d="M5 21.2V3.4" stroke="#DCE5E8" strokeWidth="1.6" strokeLinecap="round" /><path d="M5 4.4c2.3-1.2 4.7-1.2 7 0s4.7 1.2 7 0v8c-2.3 1.2-4.7 1.2-7 0s-4.7-1.2-7 0z" fill="url(#pn-chk)" stroke="rgba(242,246,247,.75)" strokeWidth=".8" /></svg>
    </div>
    <div className="pn-ruler">{ticks.map(t => <i key={t} data-m={t % 25 ? "1" : "0"} style={{ left: t === 100 ? "calc(100% - 1px)" : `${t}%` }} />)}
      {labels.map(t => <span key={t} style={{ left: `${t}%` }}>{hourFmt.format(new Date(startMs + (total * t) / 100))}</span>)}</div>
  </div>;
}

/* ───────────── como vencer ───────────── */
/** "Como vencer": a medalha lapidada com o troféu, o título e a regra do modo. */
export function PistaWin({ text, testId = "how-to-win" }: { text: string; mode?: ScoringMode; testId?: string }) {
  return <div className="arena-win pn-win pn-cut" data-testid={testId}>
    <svg className="pn-win-wm" viewBox="0 0 24 24" aria-hidden="true"><path d="M8.3 3.6h7.4v4.6a3.7 3.7 0 0 1-7.4 0zM11.1 11.6h1.8v3h-1.8zM9.4 15.2h5.2l.5 2.3H8.9zM8.1 18.3h7.8v1.6H8.1zM6.3 4.6c-1.6 2.6-1.4 6.1.9 8.9M17.7 4.6c1.6 2.6 1.4 6.1-.9 8.9" /></svg>
    <span className="pn-gemw" aria-hidden="true"><span className="pn-gem"><Trophy /></span></span>
    <div><b>Como vencer</b><p>{text}</p></div>
  </div>;
}

/** Setas que acendem em sequência (Regulamento completo). */
export const PistaChevrons = () => <span className="pn-chev" aria-hidden="true">{[0, 1, 2].map(i => <svg key={i} viewBox="0 0 24 24"><path d="m9 18 6-6-6-6" /></svg>)}</span>;
/** X fino (cancelar e fechar). */
export const PistaX = () => <svg className="pn-x" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /></svg>;
