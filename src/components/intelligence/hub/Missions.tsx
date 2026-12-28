import React, { useState } from "react";
import { ArrowUpDown, ChevronRight, MoreHorizontal, Plus, TriangleAlert } from "lucide-react";
import type { FleetRule, Transport, TripReward } from "../../../../functions/src/intelligenceModel";
import type { OperationalQueue } from "../../../../functions/src/operationalQueueModel";
import { dayLabel, type Person } from "../../../lib/intelligenceBoard";
import type { Row } from "../../../lib/assistant/appFacts";
import { PageBack } from "../../common/BackStep";
import { SortHandle, Sortable } from "../../common/Sortable";
import { move, pad, plural, STEPS, type Draft } from "../missionDraft";
import { HubSection, PlanList, type HubAction, type PlanRow } from "./ManagerHome";
import { MissionTimeline, teamItems, type TimelineItem, type TimelineRow } from "./MissionTimeline";
import { OperationInfo, OperationResults } from "./OperationSheets";
import type { PhotoOf } from "./people";

/** O que as áreas precisam saber da equipe e o que podem pedir, já calculado pela página. */
export type HubKit = {
  people: Person[]; jobs: Row[]; now: number; uid: string; companyId: string; photoOf: PhotoOf; /** quantos já concluíram a operação */ doneOf: (id: string) => number;
  pace: (queueId: string) => { percent: number; endsMs: number | null } | null; nudge: (p: Person) => HubAction | null; talk: (p: Person) => void; onFollow: () => void;
  plan: { rows: PlanRow[]; approve: HubAction; customize: HubAction } | null;
};
export const contractIdOf = (p: Person) => String(p.job?.contractId || p.job?.contratoId || "");
export type MissionRow = TimelineRow & { pay?: TripReward };
export type MissionView = { queue: OperationalQueue; name: string; rows: MissionRow[]; /** quem faz a missão */ team: number };

export const StateTag = ({ queue }: { queue: OperationalQueue }) => <span className={`nk-tag${queue.state === "active" ? " is-ok" : ""}`}>{queue.state === "active" ? "Ativa" : "Pausada"}</span>;
/** Nome, números e quanto da missão a equipe já fez. */
export function MissionHead({ mission: m, pace, title, tools, children }: { mission: MissionView; pace: ReturnType<HubKit["pace"]>; title?: React.ReactNode; tools?: React.ReactNode; children?: React.ReactNode }) {
  return <section className="nk-card iw-head"><header>{title || <h2 className="nk-h">{m.name}</h2>}<StateTag queue={m.queue} />{tools}</header>
    <dl className="iw-nums"><div><dt>Operações</dt><dd className="nk-num">{m.rows.length}</dd></div><div><dt>Viagens</dt><dd className="nk-num">{m.rows.reduce((n, r) => n + (r.trips || 0), 0)}</dd></div>
      <div><dt>Motoristas</dt><dd className="nk-num">{m.team}{m.queue.audience === "selected" && m.queue.mission?.newcomers ? <small> + novos</small> : null}</dd></div></dl>
    {pace && <div className="iw-pace"><p>{pace.percent}% das viagens{m.queue.state === "active" && pace.endsMs != null ? `, termina por volta de ${dayLabel(pace.endsMs)}` : ""}</p><span className="nk-bar"><i style={{ width: `${pace.percent}%` }} /></span></div>}
    {children}</section>;
}
export const vehicleNames = (fleet: Partial<Record<Transport, FleetRule>> | undefined, kind: Transport | undefined, names: (id: string) => string | undefined) => (kind && fleet?.[kind]?.vehicles || []).map(names).filter((v): v is string => !!v);

/** Área Missões: a missão escolhida, com a rota da equipe no tempo, e as outras logo depois. */
export function MissionsArea({ kit, missions, picked, onPick, draft, untyped, vehicleName, note, onNew, onContinue, onDiscard, onTypes, onOptions, onPerson, onSaveOrder, editor }: {
  kit: HubKit; missions: MissionView[]; /** missão aberta: fica a mesma ao voltar das opções */ picked: string; onPick: (id: string) => void; draft: Draft | null; untyped: number; vehicleName: (id: string) => string | undefined; /** "Salvando…" e "Ordem salva" */ note: (queueId: string) => string; onNew: () => void; onContinue: () => void; onDiscard: () => void; onTypes: () => void;
  onOptions: (id: string) => void; onPerson: (id: string) => void; onSaveOrder: (queue: OperationalQueue, ids: string[], done: () => void) => void; /** lápis: viagens e pagamento de uma operação */ editor: (m: MissionView, id: string, label?: string) => React.ReactNode;
}) {
  const [order, setOrder] = useState<string[] | null>(null), [sheet, setSheet] = useState<{ kind: "info" | "results"; item: TimelineItem } | null>(null);
  const mission = missions.find((m) => m.queue.id === picked) || missions.find((m) => m.queue.state === "active") || missions[0];
  const waiting = <>{draft && <section className="nk-card iw-head"><header><h2 className="nk-h">{draft.name || "Nova missão"}</h2><span className="nk-tag">Rascunho · Etapa {draft.step} de {STEPS}</span></header>
      <div className="iw-duo"><button type="button" className="nk-btn" onClick={onContinue}>Continuar</button><button type="button" className="nk-cut nk-btn2" onClick={onDiscard}>Descartar rascunho</button></div></section>}
    {untyped > 0 && <button type="button" className="nk-card is-warn iw-alert" onClick={onTypes}><TriangleAlert size={21} /><span className="nk-grow"><b>{plural(untyped, "veículo sem tipo", "veículos sem tipo")}</b><small>Informe se é Truck, Carreta ou Ônibus</small></span><strong className="nk-wa">Definir</strong></button>}</>;
  if (!mission) return <div className="iw-single iw-missions">{waiting}
    {kit.plan ? <><HubSection title="O que o plano prevê" /><PlanList rows={kit.plan.rows} /><div className="iw-duo">{[kit.plan.approve, kit.plan.customize].map((a, i) => <button key={a.label} type="button" className={i ? "nk-cut nk-btn2" : "nk-btn"} disabled={a.disabled} onClick={a.onClick}>{a.label}</button>)}</div></>
      : !draft && <section className="nk-card iw-head"><header><h2 className="nk-h">Monte sua primeira missão</h2></header><p className="iw-lead-text">Escolha os transportes e as metas. A próxima operação sai quando a anterior termina.</p><div className="iw-duo is-one"><button type="button" className="nk-btn" onClick={onNew}>Criar com o Intelligence</button></div></section>}</div>;

  const { queue, rows } = mission, items = teamItems(rows, mission.team, { here: (id) => kit.people.filter((p) => p.job && contractIdOf(p) === id), soon: (id) => kit.people.filter((p) => !p.job && p.nextId === id), done: kit.doneOf });
  /** Quem já começou não muda de lugar: só as que ninguém iniciou trocam de posição entre si. */
  const free = items.filter((x) => !x.here.length && !x.done).map((x) => x.row.id), started = rows.length - free.length;
  const others = missions.filter((m) => m !== mission), after = others.every((m) => missions.indexOf(m) > missions.indexOf(mission));
  const editing = order && order.length === free.length && order.every((id) => free.includes(id));
  const head = <MissionHead mission={mission} pace={kit.pace(queue.id)} tools={!editing && <button type="button" className="nk-icon iw-options" aria-label={`Opções de ${mission.name}`} onClick={() => onOptions(queue.id)}><MoreHorizontal size={22} /></button>} />;
  if (editing) { const slots = free.map((id) => rows.findIndex((r) => r.id === id)), next = rows.map((r) => r.id); slots.forEach((at, i) => { next[at] = order[i]; });
    return <div className="iw-single iw-missions"><PageBack onBack={() => setOrder(null)} />{head}<HubSection title="Nova ordem" note={order.length > 1 ? "Arraste para mudar" : undefined} />
      <div className="nk-card iw-sort">{started > 0 && <p className="nk-mu">{plural(started, "já começou e não muda", "já começaram e não mudam")}.</p>}
        <Sortable label="Ordem das operações" disabled={order.length < 2} onMove={(from, to) => setOrder(move(order, from, to))}>{order.map((id, i) => { const r = rows.find((x) => x.id === id)!; return <li key={id} className="iw-op is-plan"><i><b>{pad(slots[i] + 1)}</b></i>
          <div><span className="nk-grow"><b>{r.name}</b><small>{plural(r.trips || 0, "viagem", "viagens")} · {plural(r.days || 0, "dia", "dias")}</small></span>{editor(mission, id)}{order.length > 1 && <SortHandle name={`${r.name}, ${slots[i] + 1}ª operação`} />}</div></li>; })}</Sortable>
        {!order.length && <p className="ni-empty">Todas as operações já começaram.</p>}</div>
      <div className="iw-save"><button type="button" className="nk-cut nk-btn2" onClick={() => setOrder(null)}>Cancelar</button><button type="button" className="nk-btn" disabled={next.every((id, i) => id === rows[i].id)} onClick={() => onSaveOrder(queue, next, () => setOrder(null))}>Salvar programação</button></div></div>; }

  return <div className="iw-wide iw-missions">{waiting}{head}
    <div className="iw-duo iw-tools-row"><button type="button" className="nk-cut nk-btn2" onClick={() => setOrder(free)}><ArrowUpDown size={18} />Ajustar programação</button>{!draft && <button type="button" className="nk-cut nk-btn2" onClick={onNew}><Plus size={17} />Nova missão</button>}</div>
    {note(queue.id) && <p className="iw-saved" role="status">{note(queue.id)}</p>}
    <MissionTimeline key={queue.id} items={items} team={mission.team} now={kit.now} photoOf={kit.photoOf} onPerson={onPerson} onMore={kit.onFollow} onInfo={(item) => setSheet({ kind: "info", item })} onResults={(item) => setSheet({ kind: "results", item })}>
      {others.length > 0 && <><HubSection title={after ? "Depois desta missão" : "Outras missões"} /><div className="nk-card">{others.map((m) => <button key={m.queue.id} type="button" className="nk-row" onClick={() => onPick(m.queue.id)}><span className="nk-grow"><b>{m.name}</b><small>{plural(m.rows.length, "operação", "operações")}, {plural(m.team, "motorista", "motoristas")}</small></span>{m.queue.state === "active" ? <span className="nk-tag">Programada</span> : <span className="nk-tag">Pausada</span>}<ChevronRight size={17} /></button>)}</div></>}</MissionTimeline>
    {sheet?.kind === "info" && <OperationInfo item={sheet.item} pay={rows.find((r) => r.id === sheet.item.row.id)?.pay ?? null} vehicles={vehicleNames(queue.mission?.fleet, sheet.item.row.kind, vehicleName)} onClose={() => setSheet(null)}>{editor(mission, sheet.item.row.id, "Editar operação")}</OperationInfo>}
    {sheet?.kind === "results" && <OperationResults item={sheet.item} jobs={kit.jobs} team={mission.team} who="equipe" companyId={kit.companyId} uid={kit.uid} companyView onClose={() => setSheet(null)} />}</div>;
}
