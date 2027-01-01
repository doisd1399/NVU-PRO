import React, { useState } from "react";
import { ArrowUpDown, ChevronRight, ListOrdered, Pencil, Plus, TriangleAlert } from "lucide-react";
import type { FleetRule, Transport, TripReward } from "../../../../functions/src/intelligenceModel";
import { contractsForDriver, queueApplies, type DriverOrder, type OperationalQueue } from "../../../../functions/src/operationalQueueModel";
import { byUrgency, dayLabel, missionStep, missionTeam, statusLine, type Person } from "../../../lib/intelligenceBoard";
import type { Row } from "../../../lib/assistant/appFacts";
import { useDesktopLayout, useHorizontalLayout } from "../../../hooks/useLandscapeWorkspace";
import { PageBack } from "../../common/BackStep";
import { SortHandle, Sortable } from "../../common/Sortable";
import { move, pad, plural, STEPS, type Draft } from "../missionDraft";
import { Segments } from "../parts";
import { Vehicle } from "./HubShell";
import { HubSection, type HubAction } from "./ManagerHome";
import { MissionTimeline, teamItems, type TimelineItem, type TimelineRow } from "./MissionTimeline";
import type { OperationTab } from "../../operations/OperationSheet";
import { OperationHistory } from "./OperationHistory";
import { OperationOpen, TeamOperation } from "./OperationSheets";
import { Faces, PersonFace, isWarn, type PhotoOf } from "./people";

/** O que as áreas precisam saber da equipe e o que podem pedir, já calculado pela página. */
export type HubKit = {
  people: Person[]; jobs: Row[]; now: number; uid: string; companyId: string; photoOf: PhotoOf; /** operações que a pessoa já concluiu */ finishedOf: (driverId: string) => ReadonlySet<string>;
  pace: (queueId: string) => { percent: number; endsMs: number | null } | null; /** sequência própria da pessoa, quando a empresa definiu uma */ orderOf?: (driverId: string) => DriverOrder | undefined; nudge: (p: Person) => HubAction | null; talk: (p: Person) => void;
};
export const contractIdOf = (p: Person) => String(p.job?.contractId || p.job?.contratoId || "");
export type MissionRow = TimelineRow & { pay?: TripReward };
export type MissionView = { queue: OperationalQueue; name: string; rows: MissionRow[]; /** quem faz a missão */ team: number };

/** Quem está em uma operação desta missão agora. */
const workingOn = (m: MissionView, people: Person[]) => people.filter((p) => p.job && m.rows.some((r) => r.id === contractIdOf(p)));
/** Quem faz a missão, com quem está em operação primeiro e, entre iguais, o mais urgente. */
const teamOf = (m: MissionView, people: Person[]) => { const now = new Set(workingOn(m, people)); return missionTeam(m.queue, new Set(m.rows.map((r) => r.id)), people).sort((a, b) => Number(now.has(b)) - Number(now.has(a)) || byUrgency(a, b)); };

/** Missão ligada, mas com todos os motoristas desativados: continua guardada e ninguém a recebe. */
export const nobodyIn = (queue: OperationalQueue) => queue.audience === "selected" && !queue.driverIds.length && !queue.mission?.newcomers;
export const StateTag = ({ queue }: { queue: OperationalQueue }) => { const on = queue.state === "active", empty = on && nobodyIn(queue); return <span className={`nk-tag${on && !empty ? " is-ok" : ""}`}>{empty ? "Sem motoristas" : on ? "Ativa" : "Pausada"}</span>; };
const paceText = (m: MissionView, pace: NonNullable<ReturnType<HubKit["pace"]>>) => `${pace.percent}% das viagens${m.queue.state === "active" && pace.endsMs != null ? `, termina por volta de ${dayLabel(pace.endsMs)}` : ""}`;
/** Nome, números e quanto da missão a equipe já fez. */
export function MissionHead({ mission: m, pace, title, tools, children }: { mission: MissionView; pace: ReturnType<HubKit["pace"]>; title?: React.ReactNode; tools?: React.ReactNode; children?: React.ReactNode }) {
  return <section className="nk-card iw-head"><header>{title || <h2 className="nk-h">{m.name}</h2>}<StateTag queue={m.queue} />{tools}</header>
    <dl className="iw-nums"><div><dt>Operações</dt><dd className="nk-num">{m.rows.length}</dd></div><div><dt>Viagens</dt><dd className="nk-num">{m.rows.reduce((n, r) => n + (r.trips || 0), 0)}</dd></div>
      <div><dt>Motoristas</dt><dd className="nk-num">{m.team}{m.queue.audience === "selected" && m.queue.mission?.newcomers ? <small> + novos</small> : null}</dd></div></dl>
    {pace && <div className="iw-pace"><p>{paceText(m, pace)}</p><span className="nk-bar"><i style={{ width: `${pace.percent}%` }} /></span></div>}
    {children}</section>;
}
export const vehicleNames = (fleet: Partial<Record<Transport, FleetRule>> | undefined, kind: Transport | undefined, names: (id: string) => string | undefined) => (kind && fleet?.[kind]?.vehicles || []).map(names).filter((v): v is string => !!v);

/** Uma missão na lista da empresa: tamanho, quanto já andou e quem está nela agora. Todas têm o mesmo peso. */
function MissionCard({ mission: m, index, kit, onOpen }: { mission: MissionView; index: number; kit: HubKit; onOpen: () => void }) {
  const pace = kit.pace(m.queue.id), working = workingOn(m, kit.people), team = teamOf(m, kit.people), late = working.filter((p) => p.state === "late").length, idle = working.filter((p) => p.state === "idle").length, soon = working.filter((p) => p.state === "soon").length;
  const alert = [late && plural(late, "atrasado", "atrasados"), idle && plural(idle, "parado", "parados"), !late && !idle && soon && `${soon} perto do prazo`].filter(Boolean).join(", ");
  return <button type="button" className={`nk-card iw-mcard${m.queue.state === "active" ? "" : " is-paused"}`} aria-label={`Abrir ${m.name}`} onClick={onOpen}>
    <span className="iw-mcard-top"><i>{pad(index + 1)}</i><b className="nk-h nk-grow">{m.name}</b><StateTag queue={m.queue} /><ChevronRight size={18} aria-hidden="true" /></span>
    <span className="iw-mcard-mid"><span className="nk-grow"><small>{plural(m.rows.length, "operação", "operações")}, {plural(m.rows.reduce((n, r) => n + (r.trips || 0), 0), "viagem", "viagens")}</small><b>{pace ? paceText(m, pace) : "Sem viagens ainda"}</b></span><Vehicle kind={m.rows.find((r) => r.kind)?.kind} /></span>
    <span className="nk-bar"><i style={{ width: `${pace?.percent ?? 0}%` }} /></span>
    <span className="iw-mcard-team">{team.length > 0 && <Faces people={team} photoOf={kit.photoOf} max={3} />}<span className="nk-grow">{!team.length ? "Nenhum motorista" : working.length ? `${working.length} de ${plural(team.length, "motorista", "motoristas")} em operação` : `${plural(team.length, "motorista", "motoristas")}, ninguém em operação`}{alert && <small className={late || idle ? "nk-wa" : undefined}>{alert}</small>}</span></span></button>;
}

/** Área Missões: todas as missões e filas da empresa, na ordem em que são enviadas. Tocar abre a missão. */
export function MissionsArea({ kit, missions, draft, untyped, note, onNew, onContinue, onDiscard, onTypes, onOpen, onSort }: {
  kit: HubKit; missions: MissionView[]; draft: Draft | null; untyped: number; /** andamento da gravação da ordem */ note: string; onNew: () => void; onContinue: () => void; onDiscard: () => void; onTypes: () => void; onOpen: (id: string) => void; onSort: (from: number, to: number) => void;
}) {
  const [sorting, setSorting] = useState(false);
  const waiting = <>{draft && <section className="nk-card iw-head"><header><h2 className="nk-h">{draft.name || "Nova missão"}</h2><span className="nk-tag">Rascunho · Etapa {draft.step} de {STEPS}</span></header>
      <div className="iw-duo"><button type="button" className="nk-btn" onClick={onContinue}>Continuar</button><button type="button" className="nk-cut nk-btn2" onClick={onDiscard}>Descartar rascunho</button></div></section>}
    {untyped > 0 && <button type="button" className="nk-card is-warn iw-alert" onClick={onTypes}><TriangleAlert size={21} /><span className="nk-grow"><b>{plural(untyped, "veículo sem tipo", "veículos sem tipo")}</b><small>Informe se é Truck, Carreta ou Ônibus</small></span><strong className="nk-wa">Definir</strong></button>}</>;
  if (!missions.length) return <div className="iw-single iw-missions">{waiting}
    {!draft && <section className="nk-card iw-head"><header><h2 className="nk-h">Monte sua primeira missão</h2></header><p className="iw-lead-text">Escolha os transportes e as metas. Cada operação sai quando a anterior termina.</p><div className="iw-duo is-one"><button type="button" className="nk-btn" onClick={onNew}>Criar com o Intelligence</button></div></section>}</div>;
  if (sorting && missions.length > 1) return <div className="iw-single iw-missions"><PageBack onBack={() => setSorting(false)} /><HubSection title="Ordem das missões" note={note || "A de cima vai primeiro"} />
    <div className="nk-card iw-sort"><Sortable label="Ordem das missões" onMove={onSort}>{missions.map((x, i) => <li key={x.queue.id} className="iw-op is-plan"><i><b>{pad(i + 1)}</b></i>
      <div><span className="nk-grow"><b>{x.name}</b><small>{plural(x.rows.length, "operação", "operações")}</small></span><StateTag queue={x.queue} /><SortHandle name={x.name} /></div></li>)}</Sortable></div>
    <button type="button" className="nk-btn ni-gap" onClick={() => setSorting(false)}>Concluir</button></div>;

  const lists = ([["Missões ativas", "active"], ["Pausadas", "paused"]] as const).map(([title, state]) => ({ title, list: missions.filter((m) => (m.queue.state === "active") === (state === "active")) })).filter((x) => x.list.length);
  const actions = [!draft && <button key="new" type="button" className="nk-btn" onClick={onNew}><Plus size={18} />Nova missão</button>, missions.length > 1 && <button key="sort" type="button" className="nk-cut nk-btn2" onClick={() => setSorting(true)}><ArrowUpDown size={17} />Mudar ordem</button>].filter(Boolean);
  return <div className="iw-wide iw-missions">{waiting}{actions.length > 0 && <div className={`iw-duo iw-list-tools${actions.length > 1 ? "" : " is-one"}`}>{actions}</div>}
    {lists.map(({ title, list }) => <section key={title} aria-label={title}><HubSection title={title} note={list.length} /><div className="iw-mcards">{list.map((m) => <MissionCard key={m.queue.id} mission={m} index={missions.indexOf(m)} kit={kit} onOpen={() => onOpen(m.queue.id)} />)}</div></section>)}</div>;
}

const FIRST = 6, MORE = 12;
/** Endereço desta página, para voltar do perfil do motorista. */
export const HERE = "/admin/assistente";
/** O andamento de cada motorista dentro desta missão. */
function MissionTeam({ kit, mission: m, onPerson }: { kit: HubKit; mission: MissionView; onPerson: (id: string) => void }) {
  const [shown, setShown] = useState(FIRST), team = teamOf(m, kit.people);
  if (!team.length) return <div className="nk-card"><p className="ni-empty">{nobodyIn(m.queue) ? "Todos os motoristas estão desativados. A missão fica guardada; ative em Editar missão." : "Nenhum motorista nesta missão. Inclua em Editar missão."}</p></div>;
  return <div className="nk-card iw-members">{team.slice(0, shown).map((p) => {
    const own = kit.orderOf?.(p.id), rows = contractsForDriver(m.rows, own), step = missionStep(rows, p, kit.finishedOf(p.id)), row = rows[step.at], next = rows[step.next], here = !!row, over = step.done >= m.rows.length, warn = here && isWarn(p);
    const what = row ? `Operação ${step.at + 1}: ${row.name}` : over ? "Concluiu a missão" : p.job ? `Agora em ${p.where?.mission || "outro trabalho"}` : next && m.queue.state === "active" ? `A iniciar: ${next.name}` : !queueApplies(m.queue, p.id) ? "Sem operação agora" : m.queue.state === "active" ? "Aguardando a vez desta missão" : "Missão pausada";
    return <button key={p.id} type="button" className="nk-row iw-person" onClick={() => onPerson(p.id)}><PersonFace person={p} photoOf={kit.photoOf} />
      <span className="nk-grow"><b>{p.name}</b><small>{what}</small>{own && <small className="iw-own">Sequência própria</small>}{here && <small className={warn ? "nk-wa" : undefined}>{p.total > 0 && `${p.done} de ${plural(p.total, "viagem", "viagens")}. `}{statusLine(p, kit.now)}</small>}<span className={`nk-bar${warn ? " is-warn" : ""}`}><i style={{ width: `${step.percent}%` }} /></span></span>
      <span className="iw-members-n"><b className="nk-num">{step.done}/{m.rows.length}</b><small>feitas</small></span><ChevronRight size={18} aria-hidden="true" /></button>; })}
    {team.length > shown && <button type="button" className="nk-link iw-all" onClick={() => setShown(shown + MORE)}>{shown === FIRST ? `Ver todos os ${team.length}` : "Ver mais"}</button>}</div>;
}

/** Uma missão aberta: o andamento da equipe, a rota das operações e o caminho para editar e organizar. */
export function MissionPage({ kit, mission: plan, view, onView: setView, vehicleName, note, onEdit, onPerson, onSaveOrder, editor }: {
  kit: HubKit; mission: MissionView; view: "team" | "route"; onView: (view: "team" | "route") => void; vehicleName: (id: string) => string | undefined; note: string; onEdit: () => void; onPerson: (id: string) => void;
  onSaveOrder: (queue: OperationalQueue, ids: string[], done: () => void) => void; /** lápis: viagens e pagamento de uma operação */ editor: (m: MissionView, id: string, label?: string) => React.ReactNode;
}) {
  const [order, setOrder] = useState<string[] | null>(null), [sheet, setSheet] = useState<{ start: OperationTab; item: TimelineItem } | null>(null), wide = [useHorizontalLayout(), useDesktopLayout()].some(Boolean);
  // A equipe daqui é quem de fato faz a missão, também quem recebeu a operação direto da empresa.
  const { queue, rows } = plan, members = teamOf(plan, kit.people), mission = { ...plan, team: members.length };
  const items = teamItems(rows, { here: (id) => kit.people.filter((p) => p.job && contractIdOf(p) === id), done: (id) => members.filter((p) => kit.finishedOf(p.id).has(id)).length }), seen = items.filter((x) => x.state !== "plan");
  /** Quem já começou não muda de lugar: só as que ninguém iniciou trocam de posição entre si. */
  const free = items.filter((x) => !x.here.length && !x.done).map((x) => x.row.id), started = rows.length - free.length;
  const editing = order && order.length === free.length && order.every((id) => free.includes(id)), head = <MissionHead mission={mission} pace={kit.pace(queue.id)} />;
  if (editing) { const slots = free.map((id) => rows.findIndex((r) => r.id === id)), next = rows.map((r) => r.id); slots.forEach((at, i) => { next[at] = order[i]; });
    return <div className="iw-single iw-missions"><PageBack onBack={() => setOrder(null)} />{head}<HubSection title="Nova ordem" note={order.length > 1 ? "Arraste para mudar" : undefined} />
      <div className="nk-card iw-sort">{started > 0 && <p className="nk-mu">{plural(started, "já começou e não muda", "já começaram e não mudam")}.</p>}
        <Sortable label="Ordem das operações" disabled={order.length < 2} onMove={(from, to) => setOrder(move(order, from, to))}>{order.map((id, i) => { const r = rows.find((x) => x.id === id)!; return <li key={id} className="iw-op is-plan"><i><b>{pad(slots[i] + 1)}</b></i>
          <div><span className="nk-grow"><b>{r.name}</b><small>{plural(r.trips || 0, "viagem", "viagens")} · {plural(r.days || 0, "dia", "dias")}</small></span>{editor(mission, id)}{order.length > 1 && <SortHandle name={`${r.name}, ${slots[i] + 1}ª operação`} />}</div></li>; })}</Sortable>
        {!order.length && <p className="ni-empty">Todas as operações já começaram.</p>}</div>
      <div className="iw-save"><button type="button" className="nk-cut nk-btn2" onClick={() => setOrder(null)}>Cancelar</button><button type="button" className="nk-btn" disabled={next.every((id, i) => id === rows[i].id)} onClick={() => onSaveOrder(queue, next, () => setOrder(null))}>Salvar ordem</button></div></div>; }

  const inMission = new Set(rows.map((r) => r.id)), finished = kit.jobs.filter((j) => inMission.has(String(j.contractId || j.contratoId || "")));
  const past = finished.some((j) => j.status === "completed") ? <OperationHistory title="Histórico da missão" jobs={finished} now={kit.now} returnTo={HERE} nameOf={(id) => kit.people.find((p) => p.id === id)?.name || ""} /> : undefined;
  const team = <MissionTeam kit={kit} mission={mission} onPerson={onPerson} />;
  const route = !seen.length ? <div className="nk-card"><p className="ni-empty">Nenhuma operação iniciada ainda.</p></div> : <MissionTimeline items={seen} team={mission.team} now={kit.now} photoOf={kit.photoOf} onPerson={onPerson} onMore={() => setView("team")} onInfo={(item) => setSheet({ start: "info", item })} onResults={(item) => setSheet({ start: "results", item })} below={past} />;
  return <div className="iw-wide iw-missions">{head}
    <div className={`iw-duo iw-list-tools${rows.length > 1 ? "" : " is-one"}`}><button type="button" className="nk-btn" aria-label={`Editar ${mission.name}`} onClick={onEdit}><Pencil size={17} />Editar missão</button>{rows.length > 1 && <button type="button" className="nk-cut nk-btn2" aria-label="Mudar a ordem das operações" onClick={() => setOrder(free)}><ListOrdered size={18} />Mudar ordem</button>}</div>
    {note && <p className="iw-saved" role="status">{note}</p>}
    {wide ? <div className="iw-pair iw-mission-body"><div><HubSection title="Motoristas" note={plural(mission.team, "motorista", "motoristas")} />{team}</div><div>{route}</div></div>
      : <><Segments label="Andamento da missão" value={view} onChange={setView} options={[{ id: "team", label: "Motoristas" }, { id: "route", label: "Operações" }]} />{view === "team" ? team : route}</>}
    {sheet && (() => { const { item, start } = sheet, props = { item, start, jobs: kit.jobs, now: kit.now, companyId: kit.companyId, uid: kit.uid, returnTo: HERE, context: `${mission.name} · Operação ${pad(item.n)}`, pay: rows.find((r) => r.id === item.row.id)?.pay ?? null, vehicles: vehicleNames(queue.mission?.fleet, item.row.kind, vehicleName), onClose: () => setSheet(null), children: editor(mission, item.row.id, "Editar operação e pagamento") };
      return mission.team > 1 ? <TeamOperation {...props} team={mission.team} nameOf={(id) => kit.people.find((p) => p.id === id)?.name || ""} photoOf={kit.photoOf} /> : <OperationOpen {...props} />; })()}</div>;
}
