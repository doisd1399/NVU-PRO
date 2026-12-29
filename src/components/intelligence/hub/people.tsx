import React from "react";
import { ChevronRight } from "lucide-react";
import { Avatar } from "../parts";
import { clock, dueLabel, statusLine, type Person, type PersonState } from "../../../lib/intelligenceBoard";
import type { SituationCard } from "../../../lib/assistant/situation";
import { suggestedMessage } from "../../../lib/assistant/situation";
import { plural } from "../missionDraft";
import { RideShot, type RideInfo } from "./Ride";

export type PhotoOf = (id: string) => string | undefined;
export const isWarn = (p: Person) => p.state === "late" || p.state === "idle";
/** "Carreta · Sider" vira "Sider": o desenho ao lado já diz o tipo. */
export const shortWork = (name: string) => name.replace(/^(Truck|Carreta|Ônibus) · /, "").replace(/^Carga aberta$/, "Aberta") || "Operação";

/** Cobrança pronta para o compositor de mensagens do app (texto sugerido, editável). */
export function nudgeCard(p: Person, now: number): SituationCard | null {
  if (!p.job) return null;
  const id = String(p.job.id), kind = p.state === "late" ? "overdue" : p.state === "idle" ? "stalled" : "risk", since = p.state === "late" && p.dueMs != null ? now - p.dueMs : p.state === "idle" ? p.idleMs : null;
  return { id: `${kind}|${id}`, kind, category: null, entityId: id, severity: 2, tag: statusLine(p, now), title: p.work, lines: [], action: { path: "/admin/trabalhos-ativos", state: { filterIds: [id] } }, sinceMs: since,
    nudge: { workId: id, driverId: p.id, driverName: p.name, workName: p.work, message: suggestedMessage(kind, p.name, p.work, since) } };
}

export function Faces({ people, photoOf, max = 4 }: { people: Person[]; photoOf: PhotoOf; max?: number }) {
  return <span className="iw-faces" aria-hidden="true">{people.slice(0, max).map((p) => <Avatar key={p.id} name={p.name} photo={photoOf(p.id)} />)}{people.length > max && <span className="ni-avatar is-more">+{people.length - max}</span>}</span>;
}
/** Foto com o aro âmbar de quem está parado ou atrasado. */
export const PersonFace = ({ person: p, photoOf }: { person: Person; photoOf: PhotoOf }) => <span className={`iw-face${isWarn(p) ? " is-warn" : ""}`}><Avatar name={p.name} photo={photoOf(p.id)} /></span>;
export function PersonRow({ person: p, photoOf, now, onClick }: { person: Person; photoOf: PhotoOf; now: number; onClick: () => void }) {
  const warn = isWarn(p);
  return <button type="button" className="nk-row iw-person" onClick={onClick}><PersonFace person={p} photoOf={photoOf} />
    <span className="nk-grow"><b>{p.name}</b><small className={warn ? "nk-wa" : undefined}>{statusLine(p, now)}</small>{p.job && p.total > 0 && <span className={`nk-bar${warn ? " is-warn" : ""}`}><i style={{ width: `${p.percent}%` }} /></span>}</span>
    {p.job && p.total > 0 ? <b className="nk-num">{p.done}/{p.total}</b> : <ChevronRight size={17} />}</button>;
}
const TAGS: Record<PersonState, [string, string]> = { late: ["Vencido", " is-warn"], idle: ["Parado", " is-warn"], soon: ["Último dia", ""], ok: ["No prazo", " is-ok"], ready: ["Falta concluir", ""], wait: ["A iniciar", ""], finished: ["Terminou", " is-ok"], closed: ["Encerrado", ""], free: ["Sem missão", ""] };
export const PersonTag = ({ person: p }: { person: Person }) => <span className={`nk-tag${TAGS[p.state][1]}`}>{TAGS[p.state][0]}</span>;

type Fact = { label: string; value: string; warn?: boolean };
/** Última viagem, prazo e o que falta da missão. O que o app não tem como saber aparece como tal, nunca como zero. */
export function factsOf(p: Person, now: number): Fact[] {
  const out: Fact[] = [{ label: "Última viagem", value: p.tripMs === undefined ? "Hora não registrada" : p.tripMs === null ? "Nenhuma ainda" : `há ${clock(now - p.tripMs)}`, warn: p.state === "idle" }];
  if (p.job && (p.state !== "wait" || p.dueMs != null)) out.push(p.dueMs == null ? { label: "Prazo", value: "Não definido" } : now > p.dueMs ? { label: "Passou do prazo", value: `há ${clock(now - p.dueMs)}`, warn: true } : { label: "Resta de prazo", value: clock(p.dueMs - now), warn: p.state === "soon" });
  if (p.where && p.where.total > 0) out.push({ label: p.job ? "Depois desta" : "A partir desta", value: p.job ? (p.where.left ? plural(p.where.left, "operação", "operações") : "Nenhuma") : plural(p.where.left + 1, "operação", "operações") });
  return out;
}
/** "Missão 01, operação 2 de 6" ou, fora de uma missão, a pasta dela. */
export const placeOf = (p: Person) => !p.where ? "" : p.where.total > 0 ? `${p.where.mission}, operação ${p.where.n} de ${p.where.total}` : p.where.mission ? `${p.where.mission}, fora da fila` : "Trabalho avulso, fora das missões";
const IDLE_TEXT: Partial<Record<PersonState, string>> = { finished: "Fez todas as operações da missão", closed: "Plano encerrado para este motorista", free: "Nenhuma missão inclui este motorista" };

/** Onde a pessoa está: veículo, missão, operação, viagens e tempos. O mesmo quadro na lista e na página do motorista. */
export function TrackBody({ person: p, now, ride, full }: { person: Person; now: number; ride: RideInfo | null; /** página do motorista: com a data do prazo */ full?: boolean }) {
  const warn = isWarn(p), left = Math.max(0, p.total - p.done), next = !p.job && p.where;
  return <>
    <span className="iw-track-work"><RideShot ride={ride} kind={p.where?.kind} /><span className="nk-grow">
      {placeOf(p) && <small>{placeOf(p)}</small>}
      <b>{p.job ? shortWork(p.work) : next ? `Próxima: ${shortWork(next.operation)}` : IDLE_TEXT[p.state] || "Aguardando operação"}</b>
      <small>{ride ? (ride.now ? ride.name : `Último veículo: ${ride.name}`) : p.job ? "Veículo não informado" : "Nenhum veículo usado ainda"}</small></span></span>
    {p.job && p.total > 0 && <span className="iw-track-go"><span><b className="nk-num">{p.done}</b> de {plural(p.total, "viagem", "viagens")}<em>{left ? `Falta${left === 1 ? "" : "m"} ${left}` : "Todas feitas"}</em></span><span className={`nk-bar${warn ? " is-warn" : ""}`}><i style={{ width: `${p.percent}%` }} /></span></span>}
    <span className="iw-facts">{factsOf(p, now).map((f) => <span key={f.label}><small>{f.label}</small><b className={f.warn ? "nk-wa" : undefined}>{f.value}</b></span>)}</span>
    {full && p.job && p.dueMs != null && <span className="iw-due">Prazo do cliente: {dueLabel(p.dueMs)}</span>}</>;
}
/** Um motorista em Acompanhar. */
export function TrackCard({ person: p, photoOf, now, ride, onClick }: { person: Person; photoOf: PhotoOf; now: number; ride: RideInfo | null; onClick: () => void }) {
  return <button type="button" className={`nk-card iw-person iw-track${isWarn(p) ? " is-warned" : ""}`} data-state={p.state} onClick={onClick}>
    <span className="iw-track-top"><PersonFace person={p} photoOf={photoOf} /><b className="nk-grow">{p.name}</b><PersonTag person={p} /><ChevronRight size={17} aria-hidden="true" /></span><TrackBody person={p} now={now} ride={ride} /></button>;
}
/** Onde a operação está em relação ao prazo do cliente. */
export function DeadlineLane({ person: p }: { person: Person }) {
  const at = p.state === "late" ? 2 : p.state === "soon" ? 1 : 0;
  return <ol className={`iw-lane${at === 2 ? " is-late" : ""}`} aria-label="Prazo da operação">{["No prazo", "Último dia", "Vencido"].map((label, i) => <li key={label} className={i < at ? "is-past" : i === at ? "is-on" : undefined} aria-current={i === at ? "step" : undefined}>{label}</li>)}</ol>;
}
