import React, { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { GROUP_OF, type FollowGroup, type Person, type PersonState } from "../../../lib/intelligenceBoard";
import { HubSection, type HubAction } from "./ManagerHome";
import { PersonRow, type PhotoOf } from "./people";

const GROUPS: [FollowGroup, string, string][] = [["ok", "No prazo", "is-ok"], ["late", "Vencidos", "is-late"], ["idle", "Parados", "is-idle"], ["wait", "Em espera", "is-wait"]];
const LISTS: [FollowGroup, string][] = [["late", "Prazo vencido"], ["idle", "Parados"], ["wait", "Em espera"], ["ok", "No prazo"]];
const RANK: PersonState[] = ["late", "idle", "ready", "finished", "free", "wait", "closed", "soon", "ok"];
const plain = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Acompanhar: quatro grupos para qualquer tamanho de equipe, os primeiros de cada um e o resto a um toque. */
export function FollowView({ people, photoOf, now, filter, onFilter, onPerson, nudgeAll, wide }: {
  people: Person[]; photoOf: PhotoOf; now: number; filter: FollowGroup | "all"; onFilter: (f: FollowGroup | "all") => void; onPerson: (id: string) => void;
  nudgeAll: (group: "late" | "idle", list: Person[]) => HubAction | null; wide: boolean;
}) {
  const [query, setQuery] = useState(""), [shown, setShown] = useState(12), q = plain(query.trim());
  const by = useMemo(() => { const out: Record<FollowGroup, Person[]> = { ok: [], late: [], idle: [], wait: [] }; for (const p of people) out[GROUP_OF[p.state]].push(p); for (const l of Object.values(out)) l.sort((a, b) => RANK.indexOf(a.state) - RANK.indexOf(b.state) || (a.dueMs ?? Infinity) - (b.dueMs ?? Infinity)); return out; }, [people]);
  if (!people.length) return <div className="nk-card"><p className="ni-empty">Aguardando o primeiro motorista.</p></div>;
  const current = filter !== "all" && by[filter].length ? filter : "all", all = current === "all" && !q, lim = people.length > 12 ? 3 : 5;
  const blocks = LISTS.filter(([g]) => current === "all" || g === current).map(([g, title]) => {
    const list = by[g].filter((p) => !q || plain(p.name).includes(q)); if (!list.length) return null;
    const warn = g === "late" || g === "idle", cut = all ? (g === "ok" ? lim + 2 : lim) : shown, action = warn && !q ? nudgeAll(g as "late" | "idle", list) : null;
    return { g, node: <section key={g} aria-label={title}><HubSection title={title} warn={warn} action={action || undefined} note={list.length} />
      <div className="nk-card">{list.slice(0, cut).map((p) => <PersonRow key={p.id} person={p} photoOf={photoOf} now={now} onClick={() => onPerson(p.id)} />)}
        {list.length > cut && <button type="button" className="nk-link iw-all" onClick={() => { if (all) { setShown(12); onFilter(g); } else setShown(shown + 12); }}>{all ? `Ver todos os ${list.length}` : "Ver mais"}</button>}</div></section> };
  }).filter((b): b is { g: FollowGroup; node: React.JSX.Element } => !!b);
  const last = blocks.length > 1 ? blocks.pop()! : null;
  return <div className="iw-follow"><div className="nk-card iw-groups"><span className="iw-mix" aria-hidden="true">{GROUPS.filter(([g]) => by[g].length).map(([g, , tone]) => <i key={g} className={tone} style={{ flex: by[g].length }} />)}</span>
    <div role="group" aria-label="Situação dos motoristas">{GROUPS.map(([g, label, tone]) => <button key={g} type="button" className={tone} aria-pressed={current === g} disabled={!by[g].length} onClick={() => { setShown(12); onFilter(current === g ? "all" : g); }}><b className="nk-num">{by[g].length}</b><span>{label}</span></button>)}</div></div>
    {people.length > 8 && <label className="iw-find"><Search size={18} aria-hidden="true" /><input type="search" aria-label="Buscar motorista" placeholder="Buscar motorista" value={query} autoComplete="off" onChange={(e) => { setQuery(e.target.value); setShown(12); }} /></label>}
    {!blocks.length ? <p className="ni-empty">Nenhum motorista encontrado.</p> : <div className={wide && last ? "iw-pair" : "iw-single"}><div>{blocks.map((b) => b.node)}</div>{last && <div>{last.node}</div>}</div>}</div>;
}
