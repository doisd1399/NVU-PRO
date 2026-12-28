import { confirmed, planCycle } from "../../functions/src/intelligenceModel";
import { queueApplies, type QueueCatalog } from "../../functions/src/operationalQueueModel";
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
export type Person = {
  id: string; name: string; state: PersonState; job: Row | null; work: string; done: number; total: number; percent: number;
  dueMs: number | null; idleMs: number | null; forecastMs: number | null;
  /** Próxima operação da missão, para quem está sem trabalho em andamento. */ nextId?: string;
};
export type OperationState = "running" | "soon" | "late";
export const OPERATION_OF: Partial<Record<PersonState, OperationState>> = { ok: "running", idle: "running", ready: "running", soon: "soon", late: "late" };
export type FollowGroup = "ok" | "late" | "idle" | "wait";
export const GROUP_OF: Record<PersonState, FollowGroup> = { late: "late", idle: "idle", soon: "ok", ok: "ok", ready: "wait", wait: "wait", finished: "wait", closed: "wait", free: "wait" };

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

const missionsOf = (catalog: QueueCatalog) => catalog.settings.queues.filter((q) => q.mission && q.state !== "archived");
/** Onde o motorista está no plano. O servidor confirma ao abrir o progresso dele; aqui vale o que o app já carregou. */
export function planOf(catalog: QueueCatalog, driverId: string, jobs: Row[]) {
  const mine = missionsOf(catalog).filter((q) => queueApplies(q, driverId)), decision = catalog.settings.plan?.decisions?.find((d) => d.driverId === driverId);
  const ids = mine.flatMap((q) => q.orderIds.filter((id) => catalog.contracts.some((c) => c.id === id))), own = jobs.filter((job) => driverOf(job) === driverId);
  const done = new Set(own.filter(confirmed).map(contractOf));
  const { finished } = planCycle(ids, own as never, done, !!catalog.settings.plan?.repeat && mine.every((q) => q.state === "active"), decision);
  /** Só missão ativa libera operação; a pausada conta no ciclo, mas não é uma próxima. */
  const live = new Set(mine.filter((q) => q.state === "active").flatMap((q) => q.orderIds));
  return { ids: ids.filter((id) => live.has(id)), finished: new Set(ids.filter((id) => finished.has(id))), closed: !!decision?.closed, assigned: live.size > 0 };
}

export function board(input: { drivers: { id: string; name: string }[]; jobs: Row[]; now: number; catalog?: QueueCatalog; stalled?: Map<string, number> }): Person[] {
  const { drivers, jobs, now, catalog, stalled } = input, open = currentJobs(jobs), planned = !!catalog && missionsOf(catalog).some((q) => q.state === "active");
  const people = drivers.map((d) => {
    const job = open.get(d.id); if (job) { const since = stalled?.get(String(job.id)); return person(d.id, d.name, job, jobState(job, now, since), now, since); }
    if (!catalog || !planned) return person(d.id, d.name, null, "free", now);
    const plan = planOf(catalog, d.id, jobs);
    if (plan.closed) return person(d.id, d.name, null, "closed", now);
    if (!plan.assigned) return person(d.id, d.name, null, "free", now);
    const next = plan.ids.find((id) => !plan.finished.has(id));
    return next ? { ...person(d.id, d.name, null, "wait", now), nextId: next } : person(d.id, d.name, null, plan.ids.length ? "finished" : "wait", now);
  });
  return people;
}

/** As três situações do cartão "Situação das operações", a mais urgente primeiro dentro de cada uma. */
export function operations(people: Person[]): Record<OperationState, Person[]> {
  const out: Record<OperationState, Person[]> = { running: [], soon: [], late: [] };
  for (const p of people) { const k = OPERATION_OF[p.state]; if (k) out[k].push(p); }
  for (const list of Object.values(out)) list.sort((a, b) => (a.dueMs ?? Infinity) - (b.dueMs ?? Infinity));
  return out;
}

/** Quanto da missão a equipe já fez, em viagens, e quando termina no ritmo atual (média da equipe). Sem ritmo conhecido, sem previsão. */
export function missionPace(catalog: QueueCatalog, queueId: string, people: Person[], jobs: Row[], now: number): { percent: number; endsMs: number | null } | null {
  const queue = catalog.settings.queues.find((q) => q.id === queueId); if (!queue?.mission) return null;
  const trips = new Map(queue.orderIds.map((id) => [id, catalog.contracts.find((c) => c.id === id)?.totalDeliveries || 0])), goal = [...trips.values()].reduce((a, b) => a + b, 0);
  const team = people.filter((p) => queueApplies(queue, p.id)); if (!goal || !team.length) return null;
  let made = 0, left = 0, paced = 0, days = 0;
  for (const p of team) {
    const plan = planOf(catalog, p.id, jobs), own = jobs.filter((job) => driverOf(job) === p.id && trips.has(contractOf(job)));
    let done = queue.orderIds.reduce((n, id) => n + (plan.finished.has(id) ? trips.get(id)! : 0), 0);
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
  return p.dueMs != null ? `Até ${when.format(new Date(p.dueMs)).replace(",", "")}` : "Sem prazo definido";
}
