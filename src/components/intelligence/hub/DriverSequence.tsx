import React, { useMemo, useState } from "react";
import { LocateFixed, RotateCcw } from "lucide-react";
import { contractsForDriver, queuesForDriver, type DriverOrder } from "../../../../functions/src/operationalQueueModel";
import { PageBack } from "../../common/BackStep";
import { SortHandle, Sortable } from "../../common/Sortable";
import { move, pad, plural } from "../missionDraft";
import { HubSection } from "./ManagerHome";
import type { MissionView } from "./Missions";

/** As missões de um motorista na sequência dele, com todas as operações de cada uma. */
export const missionsInOrder = (missions: MissionView[], own?: DriverOrder): MissionView[] =>
  queuesForDriver(missions.map((m) => ({ id: m.queue.id, m })), own).map(({ m }) => ({ ...m, rows: contractsForDriver(m.rows, own) }));

/**
 * A sequência de um motorista só. Concluídas e a de agora ficam onde estão; as que faltam trocam de posição entre si.
 * A ordem da missão e a dos outros motoristas não mudam.
 */
export function DriverSequence({ name, missions, own, finished, current, busy, onSave, onReset, onBack }: {
  name: string; /** na ordem da empresa */ missions: MissionView[]; own?: DriverOrder; finished: ReadonlySet<string>; current: string; busy: boolean;
  onSave: (order: Pick<DriverOrder, "queueIds" | "orderIds">) => void; onReset: () => void; onBack: () => void;
}) {
  const start = useMemo(() => missionsInOrder(missions, own).map((m) => ({ id: m.queue.id, ids: m.rows.map((r) => r.id) })), [missions, own]);
  const [list, setList] = useState(start), by = useMemo(() => new Map(missions.map((m) => [m.queue.id, m])), [missions]);
  const same = JSON.stringify(list) === JSON.stringify(start), several = list.length > 1;
  const fixed = (id: string) => id === current || finished.has(id);
  /** Só as livres trocam entre si: cada uma ocupa uma das posições que já eram delas. */
  const reorder = (queueId: string, from: number, to: number) => setList(list.map((q) => {
    if (q.id !== queueId) return q;
    const slots = q.ids.flatMap((id, i) => (fixed(id) ? [] : [i])), next = move(slots.map((i) => q.ids[i]), from, to), ids = [...q.ids];
    slots.forEach((at, i) => { ids[at] = next[i]; });
    return { ...q, ids };
  }));
  // A primeira livre, na ordem das missões ativas, é a próxima que o motorista recebe.
  const nextId = list.filter((q) => by.get(q.id)?.queue.state === "active").flatMap((q) => q.ids).find((id) => !fixed(id));
  return <div className="iw-single iw-missions iw-sequence"><PageBack onBack={onBack} />
    <section className="nk-card iw-head"><header><h2 className="nk-h">Sequência de {name}</h2>{own && <span className="nk-tag is-ok">Própria</span>}</header>
      <p className="iw-lead-text">Vale só para este motorista. A missão e os outros continuam iguais.</p>
      {own && <button type="button" className="nk-cut nk-btn2 ni-gap" disabled={busy} onClick={onReset}><RotateCcw size={17} />Voltar à ordem da missão</button>}</section>
    {several && <><HubSection title="Ordem das missões" note="A de cima vai primeiro" /><div className="nk-card iw-sort">
      <Sortable label="Ordem das missões deste motorista" disabled={busy} onMove={(from, to) => setList(move(list, from, to))}>{list.map((q, i) => { const m = by.get(q.id)!; return <li key={q.id} className="iw-op is-plan"><i><b>{pad(i + 1)}</b></i>
        <div><span className="nk-grow"><b>{m.name}</b><small>{q.ids.some((id) => !fixed(id)) ? plural(q.ids.filter((id) => !fixed(id)).length, "operação a fazer", "operações a fazer") : "Nada a fazer agora"}{m.queue.state === "active" ? "" : " · Pausada"}</small></span><SortHandle name={m.name} /></div></li>; })}</Sortable></div></>}
    {list.map((q) => { const m = by.get(q.id)!, free = q.ids.filter((id) => !fixed(id)), held = q.ids.length - free.length;
      return !free.length ? null : <section key={q.id} aria-label={`Sequência em ${m.name}`}><HubSection title={several ? m.name : "Operações"} note={free.length > 1 ? "Arraste para mudar" : undefined} /><div className="nk-card iw-sort">
        {held > 0 && <p className="nk-mu">{plural(held, "já começou ou terminou e não muda", "já começaram ou terminaram e não mudam")}.</p>}
        <Sortable label={`Sequência em ${m.name}`} disabled={busy || free.length < 2} onMove={(from, to) => reorder(q.id, from, to)}>{free.map((id) => { const r = m.rows.find((x) => x.id === id)!; return <li key={id} className={`iw-op is-plan${id === nextId ? " is-first" : ""}`}><i><b>{pad(q.ids.indexOf(id) + 1)}</b></i>
          <div><span className="nk-grow"><b>{r.name}</b><small>{plural(r.trips || 0, "viagem", "viagens")} · {plural(r.days || 0, "dia", "dias")}</small></span>{id === nextId && <em className="iw-turn"><LocateFixed size={13} aria-hidden="true" />Próxima</em>}{free.length > 1 && <SortHandle name={r.name} />}</div></li>; })}</Sortable>
</div></section>; })}
    <div className="iw-save"><button type="button" className="nk-cut nk-btn2" disabled={busy} onClick={onBack}>Cancelar</button><button type="button" className="nk-btn" disabled={same || busy} onClick={() => onSave({ queueIds: list.map((q) => q.id), orderIds: list.flatMap((q) => q.ids) })}>Salvar sequência</button></div></div>;
}
