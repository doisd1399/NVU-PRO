import React, { useMemo, useRef, useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import { groupsOf, type FollowGroup, type Person } from "../../../lib/intelligenceBoard";
import { HubSection, type HubAction } from "./ManagerHome";
import { TrackCard, type PhotoOf } from "./people";
import { useRides } from "./Ride";

/** Do mais urgente ao mais tranquilo: a mesma ordem no resumo e nas listas. */
const GROUPS: { id: FollowGroup; label: string; one: string; tone: string }[] = [
  { id: "late", label: "Atrasados", one: "Atrasado", tone: "is-late" }, { id: "soon", label: "Perto do prazo", one: "Perto do prazo", tone: "is-soon" }, { id: "idle", label: "Parados", one: "Parado", tone: "is-idle" },
  { id: "ok", label: "Em andamento", one: "Em andamento", tone: "is-ok" }, { id: "wait", label: "Em espera", one: "Em espera", tone: "is-wait" }];
const plain = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(), STEP = 12;

/** A equipe ao vivo, no início da empresa: cinco grupos para qualquer tamanho de equipe, os primeiros de cada um e o resto a um toque. */
export function FollowView({ people, photoOf, now, filter, onFilter, onPerson, nudgeAll }: {
  people: Person[]; photoOf: PhotoOf; now: number; filter: FollowGroup | "all"; onFilter: (f: FollowGroup | "all") => void; onPerson: (id: string) => void; nudgeAll: (list: Person[]) => HubAction | null;
}) {
  const [query, setQuery] = useState(""), [shown, setShown] = useState(STEP), q = plain(query.trim()), rideOf = useRides(), by = useMemo(() => groupsOf(people), [people]);
  const card = useRef<HTMLDivElement>(null), open = (id: FollowGroup | "all") => {
    setShown(STEP); onFilter(id);
    // No celular a lista fica abaixo da dobra: o toque precisa mostrar o que abriu.
    if (id !== "all") requestAnimationFrame(() => card.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  };
  const current = filter !== "all" && by[filter].length ? filter : "all", all = current === "all" && !q, few = people.length <= 12 ? 6 : 3;
  /** o grupo mais urgente com alguém: é o que o rodapé do resumo abre */
  const first = GROUPS.find((g) => by[g.id].length);
  const blocks = GROUPS.filter((g) => current === "all" || g.id === current).map(({ id, label }) => {
    const list = by[id].filter((p) => !q || plain(`${p.name} ${p.where?.mission || ""} ${p.where?.operation || ""}`).includes(q)); if (!list.length) return null;
    const warn = id === "late" || id === "idle", cut = all ? few : shown, action = warn && !q ? nudgeAll(list) : null;
    return <section key={id} aria-label={label}><HubSection title={label} warn={warn} action={action || undefined} note={list.length} />
      <div className="iw-tracks">{list.slice(0, cut).map((p) => <TrackCard key={p.id} person={p} photoOf={photoOf} now={now} ride={rideOf(p)} onClick={() => onPerson(p.id)} />)}</div>
      {list.length > cut && <button type="button" className="nk-link iw-all" onClick={() => { if (all) { setShown(STEP); onFilter(id); } else setShown(shown + STEP); }}>{all ? `Ver todos os ${list.length}` : "Ver mais"}</button>}</section>;
  }).filter((b): b is React.JSX.Element => !!b);
  return <div className="iw-follow"><div ref={card} className="nk-card iw-groups" data-testid="hub-team"><span className="iw-mix" aria-hidden="true">{GROUPS.filter((g) => by[g.id].length).map((g) => <i key={g.id} className={g.tone} style={{ flex: by[g.id].length }} />)}</span>
    <div role="group" aria-label="Situação dos motoristas">{GROUPS.map((g) => <button key={g.id} type="button" className={g.tone} aria-pressed={current === g.id} disabled={!by[g.id].length} onClick={() => open(current === g.id ? "all" : g.id)}><b className="nk-num">{by[g.id].length}</b><span>{by[g.id].length === 1 ? g.one : g.label}</span></button>)}</div>
    {first && <button type="button" className="iw-track-open" onClick={() => open(current === "all" ? first.id : "all")}>{current === "all" ? "Toque para ver os detalhes" : "Ver toda a equipe"}<ChevronRight size={18} aria-hidden="true" /></button>}</div>
    {people.length > 8 && <label className="iw-find"><Search size={18} aria-hidden="true" /><input type="search" aria-label="Buscar motorista" placeholder="Buscar motorista ou missão" value={query} autoComplete="off" onChange={(e) => { setQuery(e.target.value); setShown(STEP); }} /></label>}
    {!blocks.length ? <p className="ni-empty">Nenhum motorista encontrado.</p> : <div className="iw-follow-list">{blocks}</div>}</div>;
}
