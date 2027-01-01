import { labels, planCycle, type Transport } from "../../functions/src/intelligenceModel";
import { compareQueueContracts, contractsForDriver, driverOrderOf, queueApplies, queuesForDriver, type OperationalQueue, type QueueCatalog, type QueueContract } from "../../functions/src/operationalQueueModel";
import { isOpenWork, isOverdueWork, isReadyWork, progressPercentOf, toMs, tripsOf, workTiming, type Row } from "./assistant/appFacts";
import { forecastOf } from "./assistant/situation";

/**
 * Situação das operações da empresa, por motorista, com os registros que o app já tem. Funções puras: sem rede e sem estado.
 * O que não dá para saber fica de fora (sem registro de avanço, ninguém é chamado de parado).
 */
export const HOUR = 3_600_000, DAY = 24 * HOUR;
/** Sem viagem há 24 h = parado. Prazo em até 24 h = perto do prazo. */
export const IDLE_MS = DAY, SOON_MS = DAY;

export type PersonState = "late" | "idle" | "soon" | "ready" | "ok" | "wait" | "finished" | "closed" | "free";
/** Em que missão e em que operação dela a pessoa está. `total` 0: trabalho fora das missões em uso. */
export type Where = { mission: string; queueId: string; operation: string; kind?: Transport; n: number; total: number; /** operações que ainda faltam depois desta */ left: number };
export type Person = {
  id: string; name: string; state: PersonState; job: Row | null; work: string; done: number; total: number; percent: number;
  dueMs: number | null; idleMs: number | null; forecastMs: number | null;
  /** Próxima operação da missão, para quem está sem trabalho em andamento. */ nextId?: string;
  where?: Where | null;
  /** Hora da última viagem confirmada. null = nenhuma registrada; undefined = há viagem, mas o registro não guarda a hora. */ tripMs?: number | null;
  /** Trabalho mais recente com veículo: o de agora ou o último feito. */ last?: Row | null;
  /** Última operação concluída. */ latest?: Row | null;
};
/** Os cinco grupos de quem acompanha a equipe. Cada pessoa aparece em um só, no mais urgente. */
export type FollowGroup = "late" | "soon" | "idle" | "ok" | "wait";
export const GROUP_OF: Record<PersonState, FollowGroup> = { late: "late", soon: "soon", idle: "idle", ok: "ok", ready: "ok", wait: "wait", finished: "wait", closed: "wait", free: "wait" };

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
export const driverOf = (job: Row) => text(job.driverId) || text(job.motoristaId) || text(job.assignedDriverId);
export const workNameOf = (job: Row) => text(job.contractName) || text(job.contractNameSnapshot) || text(job.contractSnapshot?.name) || text(job.name) || "Operação";
const contractOf = (job: Row) => text(job.contractId) || text(job.contratoId);
const startOf = (job: Row) => workTiming(job).startedMs ?? 0;

/** Último avanço conhecido: o carimbo do servidor ou, sem nenhuma viagem ainda, o início. */
export function lastMoveOf(job: Row): number | null {
  const stamp = toMs(job.progressUpdatedAt); if (stamp != null) return stamp;
  return Number(job.progress) === 0 ? workTiming(job).startedMs : null;
}

export function jobState(job: Row, now: number, stalledSince?: number | null): PersonState {
  if (!isOpenWork(job)) return "wait";
  if (isReadyWork(job) || progressPercentOf(job) === 100) return "ready";
  if (isOverdueWork(job, now)) return "late";
  const last = lastMoveOf(job), idle = last != null ? now - last : stalledSince ?? 0, { dueMs } = workTiming(job);
  if (dueMs != null && dueMs - now <= SOON_MS) return "soon";
  return idle >= IDLE_MS ? "idle" : "ok";
}

function person(id: string, name: string, job: Row | null, state: PersonState, now: number, stalled?: number | null): Person {
  const trips = job ? tripsOf(job) : null, last = job && state !== "wait" ? lastMoveOf(job) : null, idle = last != null ? now - last : stalled ?? null;
  return {
    id, name, job, state, work: job ? workNameOf(job) : "", done: trips?.done ?? 0, total: trips?.total ?? 0, percent: trips ? Math.min(100, (trips.done / trips.total) * 100) : 0,
    dueMs: job ? workTiming(job).dueMs : null, idleMs: idle != null && idle >= IDLE_MS && state !== "ready" ? idle : null, forecastMs: job && state !== "ready" ? forecastOf(job, now)?.etaMs ?? null : null,
  };
}

/** Trabalho que vale agora para cada motorista: o que está em andamento, senão o recebido mais recente. */
export function currentJobs(jobs: Row[]): Map<string, Row> {
  const map = new Map<string, Row>();
  for (const job of jobs) {
    const id = driverOf(job), open = isOpenWork(job); if (!id || (!open && job.status !== "pending")) continue;
    const other = map.get(id); if (!other || (open && !isOpenWork(other)) || (open === isOpenWork(other) && startOf(job) > startOf(other))) map.set(id, job);
  }
  return map;
}

/** Toda fila em uso é uma missão para quem acompanha: a criada aqui e a montada direto na fila automática. */
export const queuesOf = (catalog: QueueCatalog) => catalog.settings.queues.filter((q) => q.state !== "archived");
/** As operações da missão, na ordem em que o servidor as envia: a ordem salva e, no fim, as que entraram na pasta depois dela. */
export function ordersOf(catalog: QueueCatalog, q: OperationalQueue): QueueContract[] {
  const live = catalog.contracts.filter((c) => !c.deleted), by = new Map(live.map((c) => [c.id, c])), listed = new Set(q.orderIds);
  return [...q.orderIds.flatMap((id) => { const c = by.get(id); return c && (!c.sequenceId || c.sequenceId === q.folderId) ? [c] : []; }), ...live.filter((c) => c.sequenceId === q.folderId && !listed.has(c.id)).sort(compareQueueContracts)];
}
/** As mesmas operações na sequência de um motorista: a própria, quando a empresa definiu uma, ou a da missão. */
export const ordersFor = (catalog: QueueCatalog, q: OperationalQueue, driverId: string) => contractsForDriver(ordersOf(catalog, q), driverOrderOf(catalog.settings, driverId));
export const folderName = (catalog: QueueCatalog, folderId?: string) => catalog.folders?.find((f) => f.id === folderId)?.name || "";
/** Tipo do transporte só para o desenho: o gravado, o do nome ou, com reboque, Carreta. */
export function kindOfContract(c?: Pick<QueueContract, "intelligenceKind" | "name" | "trailerId"> | null): Transport | undefined {
  return c ? c.intelligenceKind || (Object.keys(labels) as Transport[]).find((k) => c.name?.startsWith(labels[k])) || (c.trailerId ? "carreta" : undefined) : undefined;
}
/** Última viagem confirmada: o carimbo que o servidor grava a cada viagem, em qualquer trabalho da pessoa. */
export function lastTripOf(own: Row[]): number | null | undefined {
  let last: number | null = null, unknown = false;
  for (const job of own) { if (!(Number(job.progress) > 0)) continue; const at = toMs(job.progressUpdatedAt); if (at == null) unknown = true; else if (last == null || at > last) last = at; }
  return last ?? (unknown ? undefined : null);
}
/**
 * Onde o motorista está no plano. O servidor confirma ao abrir o progresso dele; aqui vale o que o app já carregou.
 * `finished` segue o histórico: toda operação concluída conta, mesmo a de uma missão que não inclui a pessoa (trabalho enviado pela empresa).
 */
export function planOf(catalog: QueueCatalog, driverId: string, jobs: Row[]) {
  const mine = queuesForDriver(queuesOf(catalog).filter((q) => queueApplies(q, driverId)), driverOrderOf(catalog.settings, driverId)), missions = mine.filter((q) => q.mission), decision = catalog.settings.plan?.decisions?.find((d) => d.driverId === driverId);
  const own = jobs.filter((job) => driverOf(job) === driverId), idsOf = (list: OperationalQueue[]) => list.flatMap((q) => ordersFor(catalog, q, driverId).map((c) => c.id));
  const planned = idsOf(missions), ids = idsOf(mine), closed = !!decision?.closed;
  // Refazendo agora uma operação que já concluiu: ela volta a estar em andamento.
  const redo = new Set(own.filter(isOpenWork).map(contractOf)), past = new Set(own.filter((job) => job.status === "completed").map(contractOf).filter((id) => id && !redo.has(id)));
  // Só as missões criadas aqui se repetem em ciclos; na fila comum, o que foi concluído segue concluído.
  const { finished } = planCycle(planned, own as never, past, !!catalog.settings.plan?.repeat && missions.every((q) => q.state === "active"), decision);
  const cyclic = new Set(planned);
  /** Só missão ativa libera operação; a pausada conta no ciclo, mas não é uma próxima. */
  const active = mine.filter((q) => q.state === "active" && !(closed && q.mission)), live = new Set(idsOf(active)), over = new Set(catalog.contracts.filter((c) => c.status === "completed").map((c) => c.id));
  return { ids: ids.filter((id) => live.has(id) && !over.has(id)), finished: new Set([...planned.filter((id) => finished.has(id)), ...[...past].filter((id) => !cyclic.has(id))]), closed: closed && !active.length, assigned: live.size > 0 };
}

const kindIn = (v: unknown) => (typeof v === "string" && v in labels ? (v as Transport) : undefined);
function whereOf(catalog: QueueCatalog, driverId: string, contractId: string, finished: Set<string>, job: Row | null): Where {
  const contract = catalog.contracts.find((c) => c.id === contractId), held = queuesOf(catalog).filter((q) => ordersOf(catalog, q).some((c) => c.id === contractId));
  const q = held.find((x) => x.state === "active" && queueApplies(x, driverId)) || held.find((x) => queueApplies(x, driverId)) || held[0];
  const base = { operation: job ? workNameOf(job) : contract?.name || "Operação", kind: kindIn(job?.intelligenceKind) || kindOfContract(contract) || kindOfContract(job ? { name: workNameOf(job), trailerId: text(job.trailerId) } : null) };
  if (!q) return { ...base, mission: text(job?.missionName) || folderName(catalog, contract?.sequenceId), queueId: "", n: 0, total: 0, left: 0 };
  const rows = ordersFor(catalog, q, driverId), at = rows.findIndex((c) => c.id === contractId);
  return { ...base, mission: folderName(catalog, q.folderId) || text(job?.missionName) || "Missão", queueId: q.id, n: at + 1, total: rows.length, left: rows.filter((c) => c.id !== contractId && c.status !== "completed" && !finished.has(c.id)).length };
}

export function board(input: { drivers: { id: string; name: string }[]; jobs: Row[]; now: number; catalog?: QueueCatalog; stalled?: Map<string, number> }): Person[] {
  const { drivers, jobs, now, catalog, stalled } = input, open = currentJobs(jobs), planned = !!catalog && queuesOf(catalog).some((q) => q.state === "active");
  const byDriver = new Map<string, Row[]>(); for (const job of jobs) { const id = driverOf(job); if (id) byDriver.set(id, [...(byDriver.get(id) || []), job]); }
  return drivers.map((d) => {
    const own = byDriver.get(d.id) || [], job = open.get(d.id) || null, plan = catalog ? planOf(catalog, d.id, own) : null;
    const last = job && text(job.vehicleId) ? job : own.filter((x) => text(x.vehicleId) && x.status !== "cancelled").sort((a, b) => startOf(b) - startOf(a))[0] || null, latest = own.filter((x) => x.status === "completed").sort((a, b) => startOf(b) - startOf(a))[0] || null, extra = { tripMs: lastTripOf(own), last, latest };
    if (job) { const since = stalled?.get(String(job.id)); return { ...person(d.id, d.name, job, jobState(job, now, since), now, since), ...extra, where: catalog ? whereOf(catalog, d.id, contractOf(job), plan!.finished, job) : null }; }
    const empty = (state: PersonState): Person => ({ ...person(d.id, d.name, null, state, now), ...extra });
    if (!catalog || !plan || !planned) return empty("free");
    if (plan.closed) return empty("closed");
    if (!plan.assigned) return empty("free");
    const next = plan.ids.find((id) => !plan.finished.has(id));
    return next ? { ...empty("wait"), nextId: next, where: whereOf(catalog, d.id, next, plan.finished, null) } : empty(plan.ids.length ? "finished" : "wait");
  });
}

const RANK: PersonState[] = ["late", "idle", "soon", "ready", "finished", "free", "wait", "closed", "ok"];
/** Quem precisa de atenção primeiro; entre iguais, o prazo mais perto. */
export const byUrgency = (a: Person, b: Person) => RANK.indexOf(a.state) - RANK.indexOf(b.state) || (a.dueMs ?? Infinity) - (b.dueMs ?? Infinity);
export function groupsOf(people: Person[]): Record<FollowGroup, Person[]> {
  const out: Record<FollowGroup, Person[]> = { late: [], soon: [], idle: [], ok: [], wait: [] };
  for (const p of people) out[GROUP_OF[p.state]].push(p);
  for (const list of Object.values(out)) list.sort(byUrgency);
  return out;
}
/** Quem faz a missão: os incluídos nela, quem está em uma operação dela agora e quem fez nela o último trabalho e aguarda o próximo. */
export function missionTeam(queue: OperationalQueue, contractIds: ReadonlySet<string>, people: Person[]): Person[] {
  return people.filter((p) => queueApplies(queue, p.id) || contractIds.has(contractOf(p.job || p.latest || {})));
}
/** O andamento de uma pessoa em uma missão: operações concluídas, a de agora e quanto das viagens já foi feito. */
export function missionStep(rows: { id: string; name: string; trips?: number }[], p: Person, finished: ReadonlySet<string>) {
  const now = p.job ? contractOf(p.job) : "", at = rows.findIndex((r) => r.id === now && !finished.has(r.id)), next = at < 0 && !p.job ? rows.findIndex((r) => r.id === p.nextId) : -1;
  const goal = rows.reduce((n, r) => n + (r.trips || 0), 0), made = rows.reduce((n, r, i) => n + (finished.has(r.id) ? r.trips || 0 : i === at ? Math.min(p.done, r.trips || 0) : 0), 0);
  return { done: rows.filter((r) => finished.has(r.id)).length, at, next, percent: goal ? Math.round((made / goal) * 100) : 0 };
}

/** Quanto da missão a equipe já fez, em viagens, e quando termina no ritmo atual (média da equipe). Sem ritmo conhecido, sem previsão. */
export function missionPace(catalog: QueueCatalog, queueId: string, people: Person[], jobs: Row[], now: number): { percent: number; endsMs: number | null } | null {
  const queue = catalog.settings.queues.find((q) => q.id === queueId); if (!queue) return null;
  const trips = new Map(ordersOf(catalog, queue).map((c) => [c.id, c.totalDeliveries || 0])), goal = [...trips.values()].reduce((a, b) => a + b, 0);
  const team = missionTeam(queue, new Set(trips.keys()), people); if (!goal || !team.length) return null;
  let made = 0, left = 0, paced = 0, days = 0;
  for (const p of team) {
    const plan = planOf(catalog, p.id, jobs), own = jobs.filter((job) => driverOf(job) === p.id && trips.has(contractOf(job)));
    let done = [...trips].reduce((n, [id, count]) => n + (plan.finished.has(id) ? count : 0), 0);
    if (p.job && isOpenWork(p.job) && trips.has(contractOf(p.job)) && !plan.finished.has(contractOf(p.job))) done += Math.min(p.done, trips.get(contractOf(p.job))!);
    made += done; left += goal - done;
    let run = 0, time = 0;
    for (const job of own) { const { startedMs, completedMs } = workTiming(job), n = Number(job.progress) || 0, end = completedMs ?? (isOpenWork(job) ? now : null); if (startedMs != null && end != null && end > startedMs && n > 0) { run += n; time += end - startedMs; } }
    if (run >= 3) { paced++; days += (goal - done) * (time / run); }
  }
  const eta = paced && left > 0 ? days / paced : 0;
  return { percent: Math.round((made / (goal * team.length)) * 100), endsMs: eta > 0 && eta < 180 * DAY ? now + eta : null };
}

export type Decision = { key: "late" | "finished" | "free"; people: Person[] };
/** Só o que depende mesmo do empresário, um cartão por assunto. */
export function decisions(people: Person[], options: { planned: boolean; asked: (p: Person) => boolean; hidden: (key: string) => boolean; self?: string }): Decision[] {
  const out: Decision[] = [], late = people.filter((p) => p.state === "late" && p.id !== options.self && !options.asked(p));
  if (late.length) out.push({ key: "late", people: late.sort((a, b) => (a.dueMs ?? 0) - (b.dueMs ?? 0)) });
  if (options.planned) for (const key of ["finished", "free"] as const) { const list = people.filter((p) => p.state === key && !options.hidden(`${key}:${p.id}`)); if (list.length) out.push({ key, people: list }); }
  return out;
}

export const firstName = (name: string) => name.trim().split(/\s+/)[0] || "Motorista";
export function span(ms: number): string {
  const h = Math.max(1, Math.round(Math.abs(ms) / HOUR)); if (h < 48) return `${h} h`;
  const d = Math.round(h / 24); return `${d} dias`;
}
/** Tempo corrido com a unidade menor, para última viagem e prazo: "12 min", "5 h 20 min", "2 dias 4 h", "9 dias". */
export function clock(ms: number): string {
  const min = Math.max(1, Math.floor(Math.abs(ms) / 60_000)); if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60); if (h < 24) return min % 60 ? `${h} h ${min % 60} min` : `${h} h`;
  const d = Math.floor(h / 24), days = d === 1 ? "1 dia" : `${d} dias`; return d < 7 && h % 24 ? `${days} ${h % 24} h` : days;
}
export const dueLabel = (ms: number) => when.format(new Date(ms)).replace(",", "");
const when = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
export const dayLabel = (ms: number) => when.format(new Date(ms)).slice(0, 5);
/** Uma linha curta com o que importa daquela pessoa agora. */
export function statusLine(p: Person, now: number): string {
  if (p.state === "late") return p.dueMs != null ? `Venceu há ${span(now - p.dueMs)}` : "Prazo vencido";
  if (p.state === "idle") return `Parado há ${span(p.idleMs ?? IDLE_MS)}`;
  if (p.state === "soon") return p.dueMs != null ? `Vence em ${span(p.dueMs - now)}` : "Perto do prazo";
  if (p.state === "ready") return "Falta concluir";
  if (p.state === "wait") return "A iniciar";
  if (p.state === "finished") return "Terminou a missão";
  if (p.state === "closed") return "Plano encerrado";
  if (p.state === "free") return "Sem operação";
  return p.dueMs != null ? `Até ${dueLabel(p.dueMs)}` : "Sem prazo definido";
}
