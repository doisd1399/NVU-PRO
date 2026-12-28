import { PageBack } from "../common/BackStep";
import { AnimatedMetric } from "../common/AnimatedMetric";
import React, { useEffect, useLayoutEffect, useState } from "react";
import { ArrowLeft, ArrowRight, CalendarDays, Check, ChevronRight, House, Plus, Search, Trophy, UserRound } from "lucide-react";
import { searchDirectory } from "../../services/chatDirectoryService";
import { MODALITY_LABEL, OUTCOME_LABEL, STATUS_LABEL, type Competition, type Member } from "../../lib/competitions";
import { Person, useSimulatorLabel } from "./CompetitionParts";
import { VehicleCover, challengeSlides } from "./VehicleCover";
import { CachedImage } from "../common/CachedImage";
import { DriverDock, type DockDestination } from "../driver/DriverDock";
import "../WorkspaceDock.css";
import serra from "../../assets/arena/serra.jpg";
import patio from "../../assets/arena/patio.jpg";
import terminal from "../../assets/arena/terminal.jpg";
import hero from "../../assets/arena/hero.jpg";
import "./Competitions.css";
import "./Arena.css";
import "./Rota.css";
import { useRotaPalette } from "../../lib/rotaPalette";

/** Nome oficial da área. A rota continua `/competicoes` (links e notificações antigos seguem valendo). */
export const ARENA_NAME = "Arena NVU";

/* ───────────── tema: a página inteira segue o claro/escuro do app (paleta Rota, compartilhada com o Painel Sênior) ───────────── */
export const useArenaTheme: () => void = useRotaPalette;

/* ───────────── relógio e textos de tempo ───────────── */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), intervalMs); return () => window.clearInterval(timer); }, [intervalMs]);
  return now;
}
/** "45 min", "3 h 10 min", "2 d 4 h". */
export function timeSpan(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes < 1) return "menos de 1 min";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
  const days = Math.floor(hours / 24);
  return `${days} d${hours % 24 ? ` ${hours % 24} h` : ""}`;
}
/** O mesmo tempo de `timeSpan`, em partes (número, unidade), para mostrar o número grande e a unidade pequena: [["2","d"],["15","h"]]. */
export function spanParts(ms: number): [string, string][] {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes < 1) return [["<1", "min"]];
  if (minutes < 60) return [[String(minutes), "min"]];
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? [[String(hours), "h"], [String(minutes % 60), "min"]] : [[String(hours), "h"]];
  const days = Math.floor(hours / 24);
  return hours % 24 ? [[String(days), "d"], [String(hours % 24), "h"]] : [[String(days), "d"]];
}
export function clockOf(c: Competition, now: number): { text: string; tone: "live" | "soon" | "idle" } {
  if (c.status === "live") return { text: `Termina em ${timeSpan(c.terms.endsAtMs - now)}`, tone: "live" };
  if (c.status === "invited" || c.status === "confirmed") return c.terms.startsAtMs > now ? { text: `Começa em ${timeSpan(c.terms.startsAtMs - now)}`, tone: "soon" } : { text: "Aguardando o início", tone: "soon" };
  if (c.status === "preliminary") return { text: "Resultado preliminar", tone: "idle" };
  if (c.status === "review") return { text: "Em homologação", tone: "idle" };
  return { text: STATUS_LABEL[c.status].text, tone: "idle" };
}
const monthFmt = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "America/Sao_Paulo" }), dayFmt = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", timeZone: "America/Sao_Paulo" }), shortMonthFmt = new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "America/Sao_Paulo" });
const yearFmt = new Intl.DateTimeFormat("pt-BR", { year: "numeric", timeZone: "America/Sao_Paulo" }), hourFmt = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Sao_Paulo" });
export const dayOf = (ms: number) => dayFmt.format(new Date(ms)), monthShort = (ms: number) => shortMonthFmt.format(new Date(ms)).replace(".", "");
export const monthLabel = (ms: number) => { const text = monthFmt.format(new Date(ms)); return text.charAt(0).toUpperCase() + text.slice(1); };
export const yearOf = (ms: number) => yearFmt.format(new Date(ms));
/** "19h" ou "19h30" (Brasília). */
export const hourText = (ms: number) => { const [h, m] = hourFmt.format(new Date(ms)).split(":"); return m === "00" ? `${Number(h)}h` : `${Number(h)}h${m}`; };
/** "12 dez · 19h de Brasília". */
export const whenText = (ms: number) => `${Number(dayOf(ms))} ${monthShort(ms)} · ${hourText(ms)} de Brasília`;

/* ───────────── fotografia ───────────── */
const SCENES = { serra, patio, terminal, hero } as const;
export type Scene = keyof typeof SCENES;
export const heroScene: string = hero;
/** Cada prova tem uma luz: a capa é o cartaz do evento (quando a organização enviou um), a cena escolhida (`event.cover`) ou uma fixa por prova, sempre a mesma. */
export function sceneFor(c: { id: string; event?: object | null } | string): string {
  const id = typeof c === "string" ? c : c.id, wanted = typeof c === "string" ? "" : String((c.event as { cover?: string } | null)?.cover || "");
  const poster = typeof c === "string" ? "" : String((c.event as { posterUrl?: string } | null)?.posterUrl || "");
  if (poster) return poster;
  if (wanted in SCENES) return SCENES[wanted as Scene];
  let h = 0; for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return [serra, patio, terminal][h % 3];
}

/* ───────────── casca da página e navegação ───────────── */
export type ArenaTab = "inicio" | "calendario" | "desafios" | "perfil";
/** Destinos da Arena na dock padrão do NVU (1.0.682): mesmo componente, visual e posição da dock do app (pílula embaixo,
 *  trilho lateral nas telas deitadas), só com as quatro abas da Arena. */
const ARENA_DOCK: DockDestination[] = [
  { id: "inicio", label: "Início", icon: House }, { id: "calendario", label: "Eventos", icon: CalendarDays },
  { id: "desafios", label: "Desafios", icon: Trophy }, { id: "perfil", label: "Perfil", icon: UserRound },
];
export function ArenaNav({ value, onChange }: { value: ArenaTab; onChange: (tab: ArenaTab) => void }) {
  return <>
    <div className="nvu-workspace-dock-space" aria-hidden="true" />
    <div className="nvu-workspace-dock-region nvu-arena-dock-region" data-nvu-swipe-ignore>
      <DriverDock items={ARENA_DOCK} label="Arena NVU" active={value} onSelect={id => onChange(id as ArenaTab)} />
    </div>
  </>;
}
/** B163: enquanto uma tela da Arena está aberta, o <html> recebe `data-nvu-arena-page`. No celular em pé o contêiner da rota perde
 * a moldura de 16 px e a Arena vai de ponta a ponta com o próprio fundo (Arena.css). Antes Desafios, Eventos e as outras telas sem
 * foto no topo mostravam o fundo do app em volta de um painel com o fundo da Arena (dois fundos). O contador evita que, na troca
 * entre duas telas da Arena, a que sai apague a marca da que entra. */
let arenaPagesOpen = 0;
function useArenaPageMark(): void {
  useLayoutEffect(() => {
    const html = document.documentElement;
    arenaPagesOpen += 1;
    if (!("nvuArenaPage" in html.dataset)) html.dataset.nvuArenaPage = "";
    return () => {
      arenaPagesOpen = Math.max(0, arenaPagesOpen - 1);
      if (!arenaPagesOpen) delete html.dataset.nvuArenaPage;
    };
  }, []);
}
export function ArenaShell({ title, subtitle, icon, onBack, backLabel = ARENA_NAME, right, nav, hero, className, children }: { title?: string; subtitle?: string; /** ícone do botão da Arena, ao lado do título */ icon?: React.ReactNode; onBack?: () => void; backLabel?: string; right?: React.ReactNode; nav?: { value: ArenaTab; onChange: (tab: ArenaTab) => void }; /** área de ponta a ponta antes do conteúdo (ex.: ArenaCinematicHero) */ hero?: React.ReactNode; className?: string; children: React.ReactNode }) {
  useArenaTheme();
  useArenaPageMark();
  return <div className={className ? `arena ${className}` : "arena"}>
    {hero}
    {onBack ? <div className="arena-top"><PageBack onBack={onBack} /><button type="button" className="arena-back nvu-page-back" aria-label="Voltar" onClick={onBack}><ArrowLeft size={19} aria-hidden="true" /></button><span className="arena-top-label">{backLabel}</span>{right ? <span className="arena-top-right">{right}</span> : null}</div>
      : right ? <div className="arena-brand">{right}</div> : null}
    <div className="arena-main">
      {title ? <header className="arena-title" data-icon={icon ? "1" : "0"}>{icon ? <span className="arena-title-ic" aria-hidden="true">{icon}</span> : null}<h1>{title}</h1>{subtitle ? <p>{subtitle}</p> : null}</header> : null}
      {children}
    </div>
    {nav ? <ArenaNav value={nav.value} onChange={nav.onChange} /> : null}
  </div>;
}

/* ───────────── blocos ───────────── */
export const Section = ({ title, aside, children }: { title: React.ReactNode; aside?: React.ReactNode; children: React.ReactNode }) => <section className="arena-sec"><div className="arena-sec-head"><h2>{title}</h2>{aside}</div>{children}</section>;

export function ArenaButton({ children, variant = "solid", icon = "arrow", size, onClick, disabled, href, ariaLabel }: { children: React.ReactNode; variant?: "solid" | "outline" | "quiet" | "glass"; icon?: "arrow" | "plus" | "check" | "none"; size?: "sm"; onClick?: () => void; disabled?: boolean; href?: string; ariaLabel?: string }) {
  const glyph = icon === "arrow" ? <ArrowRight size={18} aria-hidden="true" /> : icon === "plus" ? <Plus size={18} aria-hidden="true" /> : icon === "check" ? <Check size={18} aria-hidden="true" /> : null;
  return href ? <a className="arena-btn" data-v={variant} data-s={size} href={href} target="_blank" rel="noopener noreferrer">{children}{glyph}</a>
    : <button type="button" className="arena-btn" data-v={variant} data-s={size} disabled={disabled} aria-label={ariaLabel} onClick={onClick}>{children}{glyph}</button>;
}
export const State = ({ children, tone }: { children: React.ReactNode; tone?: "good" | "muted" }) => <span className="arena-state" data-tone={tone}>{children}</span>;
export const Rows = ({ children }: { children: React.ReactNode }) => <div className="arena-rows">{children}</div>;
export const Row = ({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) => <div className="arena-row" data-wide={wide ? "1" : "0"}><span>{label}</span><span>{children}</span></div>;
/** Duas informações curtas lado a lado, na mesma linha (ex.: Início e Fim). */
export const RowPair = ({ a, b }: { a: { label: string; value: React.ReactNode }; b: { label: string; value: React.ReactNode } }) => <div className="arena-row-pair"><div><span>{a.label}</span><b>{a.value}</b></div><div><span>{b.label}</span><b>{b.value}</b></div></div>;
export const Note = ({ children, tone }: { children: React.ReactNode; tone?: "warn" | "bad" }) => <p className="arena-note" data-tone={tone}>{children}</p>;
export function Chips<T extends string>({ value, onChange, items, label }: { value: T; onChange: (value: T) => void; items: { id: T; label: string; count?: number }[]; label: string }) {
  return <div className="arena-chips" role="radiogroup" aria-label={label}>{items.map(item => <button type="button" role="radio" aria-checked={value === item.id} key={item.id} data-on={value === item.id ? "1" : "0"} onClick={() => onChange(item.id)}>{item.label}{item.count ? <i>{item.count}</i> : null}</button>)}</div>;
}
export const Tile = ({ icon, value, label }: { icon?: React.ReactNode; value: React.ReactNode; label: string }) => <div className="arena-tile">{icon}<b>{typeof value === "string" || typeof value === "number" ? <AnimatedMetric value={value} /> : value}</b><span>{label}</span></div>;
export const Tiles = ({ children, n, passCounts }: { children: React.ReactNode; n?: 3 | 4; passCounts?: boolean }) => <div className="arena-tiles" data-n={n} data-pass-counts={passCounts || undefined}>{children}</div>;
export const Empty = ({ title, children }: { title: string; children?: React.ReactNode }) => <div className="arena-empty"><strong>{title}</strong>{children ? <p>{children}</p> : null}</div>;

export function Cover({ src, ratio = "16-10", tag, title, sub, onClick, onError, below }: { src: string; ratio?: "16-10" | "4-3" | "2-1" | "3-1" | "8-3"; tag?: string; title?: string; sub?: string; onClick?: () => void; /** a imagem não carregou (ex.: sem rede): quem chama escolhe outra */ onError?: () => void; /** título e linha de apoio ficam ABAIXO da imagem, menores, em vez de sobre ela */ below?: boolean }) {
  const photo = <CachedImage src={src} alt="" loading="lazy" decoding="async" onError={onError} />, label = tag ? <span className="arena-cover-tag">{tag}</span> : null;
  if (below) {
    const media = <>{photo}{label}</>;
    return <div className="arena-cover-wrap">
      {onClick ? <button type="button" className="arena-cover" data-r={ratio} data-plain="1" onClick={onClick}>{media}</button> : <div className="arena-cover" data-r={ratio} data-plain="1">{media}</div>}
      {title || sub ? <div className="arena-cover-cap">{title ? <strong>{title}</strong> : null}{sub ? <small>{sub}</small> : null}</div> : null}
    </div>;
  }
  const body = <>{photo}{label}<span className="arena-cover-in">{title ? <strong>{title}</strong> : null}{sub ? <small>{sub}</small> : null}</span></>;
  return onClick ? <button type="button" className="arena-cover" data-r={ratio} onClick={onClick}>{body}</button> : <div className="arena-cover" data-r={ratio}>{body}</div>;
}
/** Cartaz do evento inteiro (retrato), com o título embaixo: é a primeira coisa que se vê na página do evento. */
export function PosterHero({ src, title, sub, tag }: { src: string; title: string; sub?: string; tag?: string }) {
  return <figure className="arena-poster"><CachedImage src={src} alt={`Cartaz do evento ${title}`} decoding="async" />{tag ? <span className="arena-cover-tag">{tag}</span> : null}<figcaption><strong>{title}</strong>{sub ? <small>{sub}</small> : null}</figcaption></figure>;
}
export type SectionItem = { id: string; label: string; hint: string; icon: React.ReactNode; onClick: () => void; badge?: number };
/** Grade de seções da Arena (Eventos, Desafios, Garagem, Destaques, Transporte, Veículo, Passe, Pagamento). */
export function SectionTiles({ items }: { items: SectionItem[] }) {
  return <nav aria-label="Seções da Arena NVU"><ul className="arena-sections">{items.map(item => <li key={item.id}><button type="button" className="arena-sectile" data-section={item.id} onClick={item.onClick}>
    <span className="arena-sectile-ic">{item.icon}</span><span className="arena-sectile-t"><strong>{item.label}</strong><small>{item.hint}</small></span>{item.badge ? <i aria-label={`${item.badge} pendente${item.badge === 1 ? "" : "s"}`}>{item.badge}</i> : null}</button></li>)}</ul></nav>;
}
export const Ava = ({ name, photoURL, uid, size, me }: { name: string; photoURL?: string; uid: string; size?: "sm" | "lg"; me?: boolean }) => <span className="arena-ava" data-s={size} data-me={me ? "1" : "0"}><Person name={name} photoURL={photoURL || ""} uid={uid} /></span>;

/** Linha de calendário/histórico: data, miniatura da prova, título e uma linha de contexto. */
export function CalendarItem({ ms, src, title, meta, onOpen, label }: { ms: number; src: string; title: string; meta: string; onOpen: () => void; label?: string }) {
  return <button type="button" className="arena-item" onClick={onOpen} aria-label={label || `${title}, ${meta}`}>
    <span className="arena-date"><b>{dayOf(ms)}</b><small>{monthShort(ms)}</small></span>
    <span className="arena-thumb"><CachedImage src={src} alt="" loading="lazy" decoding="async" /></span>
    <span className="arena-item-body"><strong>{title}</strong><small>{meta}</small></span><ChevronRight size={18} aria-hidden="true" />
  </button>;
}
/** Agrupa por mês (Brasília): título "Dezembro" com o ano à direita. */
export function MonthGroups<T>({ rows, msOf, render }: { rows: T[]; msOf: (row: T) => number; render: (row: T) => React.ReactNode }) {
  const groups: { key: string; ms: number; rows: T[] }[] = [];
  for (const row of rows) { const ms = msOf(row), key = `${yearOf(ms)}-${monthShort(ms)}`, last = groups[groups.length - 1]; if (last && last.key === key) last.rows.push(row); else groups.push({ key, ms, rows: [row] }); }
  return <>{groups.map(group => <div className="arena-sec" key={group.key}><div className="arena-group">{monthLabel(group.ms)}<span>{yearOf(group.ms)}</span></div><div className="arena-list">{group.rows.map(render)}</div></div>)}</>;
}

/* ───────────── confronto ───────────── */
export type Slot = { key: string; name: string; photoURL?: string; uid?: string; caption?: string; empty?: boolean; hint?: string; onClick?: () => void; me?: boolean; /** já aceitou e está na sala */ ready?: boolean };
function SlotView({ slot }: { slot: Slot }) {
  const avatar = slot.empty ? <span className="arena-ava arena-ava-empty" data-s="lg"><Plus size={22} aria-hidden="true" /></span> : <Ava name={slot.name} photoURL={slot.photoURL} uid={slot.uid || slot.key} size="lg" me={slot.me} />;
  const body = <>{avatar}<strong>{slot.empty ? (slot.hint || "Escolher") : slot.name}</strong>{slot.caption ? <small>{slot.caption}</small> : null}</>;
  return slot.onClick ? <button type="button" className="arena-vs-side" style={{ background: "none", border: 0, padding: 0 }} onClick={slot.onClick}>{body}</button> : <div className="arena-vs-side">{body}</div>;
}
/** Dois lados frente a frente. No meio, o placar (ou "×"). */
export function Versus({ left, right, score, caption }: { left: Slot[]; right: Slot[]; score?: string; caption?: string }) {
  return <div className="arena-vs">
    <div style={{ display: "grid", gap: 12, justifyItems: "center", minWidth: 0 }}>{left.map(slot => <SlotView key={slot.key} slot={slot} />)}</div>
    <div className="arena-vs-mid" data-long={score && score.length > 9 ? "1" : "0"}>{score ? <b>{score.length > 9 ? score.split(" × ").map((part, index) => <React.Fragment key={index}>{index ? <i>×</i> : null}<span>{part}</span></React.Fragment>) : score}</b> : <span className="arena-vs-x">×</span>}{caption ? <small>{caption}</small> : null}</div>
    <div style={{ display: "grid", gap: 12, justifyItems: "center", minWidth: 0 }}>{right.map(slot => <SlotView key={slot.key} slot={slot} />)}</div>
  </div>;
}
const firstName = (name: string) => String(name || "").trim().split(/\s+/)[0] || "—";
const slotOf = (m: Member, uid: string): Slot => ({ key: m.uid, name: m.uid === uid ? "Você" : firstName(m.name), photoURL: m.photoURL, uid: m.uid, caption: m.companyName || undefined, me: m.uid === uid, ready: m.response === "accepted" });
/** Divide quem participa em dois lados, com a pessoa que está olhando à esquerda. */
export function sidesOf(c: Competition, uid: string): { left: Member[]; right: Member[] } {
  const members = Object.values(c.members), me = members.find(m => m.uid === uid) || members[0];
  if (!me) return { left: [], right: [] };
  if (c.modality === "pairs") { const mine = me.team || "A"; return { left: members.filter(m => m.team === mine), right: members.filter(m => m.team !== mine) }; }
  return { left: [me], right: members.filter(m => m.uid !== me.uid) };
}
export const stageSlots = (c: Competition, uid: string): { left: Slot[]; right: Slot[] } => {
  const sides = sidesOf(c, uid), right = sides.right.map(m => slotOf(m, uid));
  // sala aberta ainda sem adversário: a vaga fica visível como "procurando"
  // (sala em dupla: duas vagas de adversário, preenchidas uma a uma)
  if (c.open) for (let index = right.length; index < (c.modality === "pairs" ? 2 : 1); index++) right.push({ key: index ? `open${index}` : "open", name: "Adversário", empty: true, hint: c.modality === "pairs" ? "Procurando…" : "Procurando adversário" });
  return { left: sides.left.map(m => slotOf(m, uid)), right };
};
export const versusText = (c: Competition, uid: string): string => {
  const sides = sidesOf(c, uid), names = (list: Member[]) => list.map(m => m.uid === uid ? "Você" : firstName(m.name)).join(" + ");
  // sala aberta: a vaga que falta aparece escrita, em vez de um "×" solto
  const open = c.open && c.status === "invited", foes = names(sides.right) || (open ? (c.modality === "pairs" ? "dupla adversária" : "adversário") : "—");
  return `${names(sides.left)} × ${foes}${open && c.modality === "pairs" && sides.right.length === 1 ? " + vaga" : ""}`;
};

/** Cartão de desafio: fotos dos veículos (se alternando quando há adversário), quem enfrenta quem, a situação e a ação certa para o momento. */
export function ChallengeCard({ c, uid, now, onOpen }: { c: Competition; uid: string; now: number; onOpen: () => void }) {
  const label = useSimulatorLabel(), clock = clockOf(c, now), mine = c.members[uid], outcome = c.resultByUid[uid];
  const needsMe = (mine && mine.response === "pending" && c.status === "invited") || Boolean(c.proposal && !c.proposal.acceptances[uid] && (mine || c.invitedIds.includes(uid)));
  const done = c.status === "completed" && outcome;
  const stateText = needsMe ? "Sua resposta" : done ? OUTCOME_LABEL[outcome] : STATUS_LABEL[c.status].text, tone = done ? (outcome === "win" ? "good" : outcome === "loss" ? "muted" : undefined) : STATUS_LABEL[c.status].tone === "muted" ? "muted" : undefined;
  const sides = sidesOf(c, uid);
  return <article className="arena-match" aria-label={`${c.title}, ${STATUS_LABEL[c.status].text}`}>
    <VehicleCover slides={challengeSlides(c)} ratio="2-1" tag={clock.text} title={c.title} sub={`${MODALITY_LABEL[c.modality]} · ${label(c.terms.simulatorId) || "Simulador não informado"}`} />
    <div className="arena-match-body">
      <div className="arena-match-versus">{sides.left[0] ? <Ava name={sides.left[0].name} photoURL={sides.left[0].photoURL} uid={sides.left[0].uid} size="sm" me={sides.left[0].uid === uid} /> : null}<span>{versusText(c, uid)}</span><small>Meta {c.terms.tripGoal}</small></div>
      <State tone={needsMe ? undefined : tone}>{stateText}</State>
      <ArenaButton variant={needsMe ? "solid" : "outline"} onClick={onOpen}>{needsMe ? "Responder" : c.status === "live" ? "Acompanhar" : "Abrir sala"}</ArenaButton>
    </div>
  </article>;
}

/* ───────────── escolha de pessoas ───────────── */
export type Target = { kind: "driver" | "company"; id: string; name: string; photoURL: string };
/** Busca no diretório público (motoristas e empresas). */
export function RadarSearch({ kind, selfId, exclude, onPick, onProfile, placeholder, pickLabel = "Desafiar" }: { kind: "driver" | "company" | "any"; selfId: string; exclude: string[]; onPick: (target: Target) => void; onProfile?: (target: Target) => void; placeholder?: string; pickLabel?: string }) {
  const [term, setTerm] = useState(""), [rows, setRows] = useState<Target[]>([]), [busy, setBusy] = useState(false), [done, setDone] = useState(false);
  useEffect(() => {
    if (term.trim().length < 2) { setRows([]); setDone(false); return; }
    let alive = true; setBusy(true);
    const timer = window.setTimeout(() => {
      searchDirectory(term, selfId).then(result => { if (alive) { setRows((kind === "driver" ? result.people : kind === "company" ? result.companies : [...result.people, ...result.companies]).filter(item => !exclude.includes(item.id)).slice(0, 8) as Target[]); setDone(true); } }, () => { if (alive) { setRows([]); setDone(true); } }).finally(() => { if (alive) setBusy(false); });
    }, 350);
    return () => { alive = false; window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term, kind, selfId, exclude.join("|")]);
  return <div className="arena-sec" style={{ gap: 0 }}>
    <label className="arena-search"><Search size={18} aria-hidden="true" /><input value={term} onChange={event => setTerm(event.target.value)} placeholder={placeholder || (kind === "driver" ? "Nome do motorista" : kind === "company" ? "Nome da empresa" : "Nome do motorista ou da empresa")} aria-label={kind === "driver" ? "Buscar motorista" : kind === "company" ? "Buscar empresa" : "Buscar motorista ou empresa"} /></label>
    {busy ? <Note>Buscando…</Note> : null}
    {done && !busy && !rows.length ? <Note>Ninguém encontrado com esse nome.</Note> : null}
    {rows.map(item => <div className="arena-hit" key={`${item.kind}-${item.id}`}>
      <Ava name={item.name} photoURL={item.photoURL} uid={item.id} /><span className="arena-hit-id"><strong>{item.name}</strong><small>{item.kind === "driver" ? "Motorista" : "Empresa"}</small></span>
      <span className="arena-hit-acts">{onProfile ? <button type="button" aria-label={`Ver perfil de ${item.name}`} onClick={() => onProfile(item)}>Perfil</button> : null}<button type="button" data-v="solid" aria-label={`Escolher ${item.name}`} onClick={() => { onPick(item); setTerm(""); setRows([]); setDone(false); }}>{pickLabel}</button></span>
    </div>)}
  </div>;
}

export function Stepper({ value, onChange, min, max, label }: { value: number; onChange: (value: number) => void; min: number; max: number; label: string }) {
  const clamp = (n: number) => Math.max(min, Math.min(max, Math.round(n) || min));
  return <div className="arena-stepper" role="group" aria-label={label}>
    <button type="button" aria-label="Diminuir" disabled={value <= min} onClick={() => onChange(clamp(value - 1))}>−</button>
    <input inputMode="numeric" aria-label={label} value={value} onChange={event => onChange(clamp(Number(event.target.value.replace(/\D/g, ""))))} />
    <button type="button" aria-label="Aumentar" disabled={value >= max} onClick={() => onChange(clamp(value + 1))}>+</button>
  </div>;
}

/** Percurso: pontos para metas pequenas (como os checkpoints da prova), barra para as maiores. */
export function Percurso({ valid, goal }: { valid: number; goal: number }) {
  const pct = goal > 0 ? Math.min(100, Math.round((valid / goal) * 100)) : 0;
  if (goal > 0 && goal <= 8) return <div className="arena-dots" role="progressbar" aria-valuemin={0} aria-valuemax={goal} aria-valuenow={Math.min(valid, goal)}>{Array.from({ length: goal }, (_, i) => <React.Fragment key={i}>{i ? <u /> : null}<i data-on={i < valid ? "1" : "0"} /></React.Fragment>)}</div>;
  return <div className="arena-track" role="progressbar" aria-valuemin={0} aria-valuemax={goal} aria-valuenow={Math.min(valid, goal)}><i style={{ width: `${pct}%` }} /></div>;
}
