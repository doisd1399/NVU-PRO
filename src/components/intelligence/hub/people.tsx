import React from "react";
import { ChevronRight } from "lucide-react";
import { Avatar } from "../parts";
import { statusLine, type Person } from "../../../lib/intelligenceBoard";
import type { SituationCard } from "../../../lib/assistant/situation";
import { suggestedMessage } from "../../../lib/assistant/situation";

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
/** Onde a operação está em relação ao prazo do cliente. */
export function DeadlineLane({ person: p }: { person: Person }) {
  const at = p.state === "late" ? 2 : p.state === "soon" ? 1 : 0;
  return <ol className={`iw-lane${at === 2 ? " is-late" : ""}`} aria-label="Prazo da operação">{["No prazo", "Último dia", "Vencido"].map((label, i) => <li key={label} className={i < at ? "is-past" : i === at ? "is-on" : undefined} aria-current={i === at ? "step" : undefined}>{label}</li>)}</ol>;
}
