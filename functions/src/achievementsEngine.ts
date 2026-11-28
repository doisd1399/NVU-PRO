/**
 * Motor de conquistas: funções PURAS (sem Firestore, sem relógio). O mesmo código roda ao vivo (gatilho de cada viagem/trabalho) e na carga
 * do histórico (as viagens antigas entram em ordem cronológica), então o resultado é o mesmo nos dois caminhos.
 *
 * O estado cabe em UM documento pequeno por perfil: contadores, os últimos dias com viagem (para metas e constância), as metas do período
 * e o que já foi desbloqueado (com a data de cada nível). Datas de dia usam o calendário de São Paulo ("AAAA-MM-DD"), calculado por quem chama.
 */
import { ACHIEVEMENTS, type AchievementKind, type AchievementMetric } from "./achievementsCatalog";

export const DAY_MS = 86_400_000;
/** Quantos dias com viagem ficam no estado (cobre mês + janela de comparação das metas). */
export const DAYS_KEPT = 62;
/** Limite da lista de motoristas já vistos pela empresa (acima disso a contagem para; o maior nível é 50). */
export const DRIVERS_CAP = 300;

export type GoalPeriod = "day" | "week" | "month";
export type Goal = { key: string; target: number; hit: boolean; hitAt: number | null };

export type Metrics = Record<AchievementMetric, number> & {
  onTimeStreak: number; lastDayKey: string; dayStreak: number; bestDayKey: string; firstAt: number; lastAt: number;
};
export type Unlocked = { tier: number; at: number[] };
export type AchState = {
  v: 1; kind: AchievementKind; subjectId: string;
  m: Metrics;
  days: Record<string, number>;
  goals: Record<GoalPeriod, Goal | null>;
  drivers: Record<string, 1>;
  unlocked: Record<string, Unlocked>;
};
export type Unlock = { achievementId: string; tier: number; at: number };
export type TripEvent = { dayKey: string; atMs: number; partner: boolean; driverId?: string };
export type JobEvent = { atMs: number; onTime: boolean | null };

/** Escadas de metas: a meta do período é o menor degrau que supera o ritmo recente (+10%), sem nunca ficar abaixo do primeiro. */
export const GOAL_LADDERS: Record<AchievementKind, Record<GoalPeriod, readonly number[]>> = {
  driver: { day: [3, 5, 8, 12, 20, 30, 50], week: [10, 20, 35, 50, 80, 120, 200, 300], month: [30, 60, 100, 150, 250, 400, 600, 1000] },
  company: { day: [5, 10, 20, 40, 80, 150, 300], week: [30, 60, 120, 250, 500, 1000, 2000], month: [100, 250, 500, 1000, 2000, 4000, 8000] },
};

// ───────────────────────── Datas (chaves "AAAA-MM-DD") ─────────────────────────
export const dayNumber = (key: string): number => {
  const [y, m, d] = key.split("-").map(Number);
  return Math.round(Date.UTC(y, (m || 1) - 1, d || 1) / DAY_MS);
};
export const keyOfDayNumber = (n: number): string => new Date(n * DAY_MS).toISOString().slice(0, 10);
const validDayKey = (key: unknown): key is string => typeof key === "string" && /^\d{4}-\d{2}-\d{2}$/.test(key) && keyOfDayNumber(dayNumber(key)) === key;
/** Domingo da semana (mesma convenção do ranking). */
export const weekStartKey = (key: string): string => { const n = dayNumber(key); return keyOfDayNumber(n - new Date(n * DAY_MS).getUTCDay()); };
export const monthKeyOf = (key: string): string => key.slice(0, 7);
export const periodKeyOf = (period: GoalPeriod, dayKey: string): string => period === "day" ? dayKey : period === "week" ? weekStartKey(dayKey) : monthKeyOf(dayKey);

/** Soma das viagens dos dias que pertencem ao mesmo período (dia, semana de domingo a sábado ou mês) de `dayKey`. */
export function periodProgress(days: Record<string, number>, period: GoalPeriod, dayKey: string): number {
  const key = periodKeyOf(period, dayKey);
  let sum = 0;
  for (const [k, v] of Object.entries(days)) if (periodKeyOf(period, k) === key) sum += v;
  return sum;
}

/** Meta do período: calculada uma vez, com os dias ANTERIORES ao dia de referência. */
export function chooseGoalTarget(kind: AchievementKind, period: GoalPeriod, days: Record<string, number>, refDayKey: string): number {
  const ref = dayNumber(refDayKey);
  const window = (back: number) => { let sum = 0, active = 0; for (let n = ref - back; n < ref; n++) { const v = days[keyOfDayNumber(n)] || 0; sum += v; if (v > 0) active += 1; } return { sum, active }; };
  let base = 0;
  if (period === "day") { const w = window(14); base = w.active > 0 ? Math.ceil((w.sum / w.active) * 1.1) : 0; }
  else if (period === "week") base = Math.ceil((window(28).sum / 28) * 7 * 1.1);
  else base = Math.ceil((window(56).sum / 56) * 30 * 1.1);
  const ladder = GOAL_LADDERS[kind][period];
  return ladder.find(step => step >= base) ?? ladder[ladder.length - 1];
}

// ───────────────────────── Estado ─────────────────────────
export function emptyState(kind: AchievementKind, subjectId: string): AchState {
  return {
    v: 1, kind, subjectId,
    m: { trips: 0, jobs: 0, onTimeJobs: 0, onTimeStreak: 0, onTimeStreakBest: 0, dayStreak: 0, dayStreakBest: 0, lastDayKey: "", bestDayTrips: 0, bestDayKey: "",
      partnerTrips: 0, tenureDays: 0, firstAt: 0, lastAt: 0, goalDaysHit: 0, goalWeeksHit: 0, goalMonthsHit: 0, distinctDrivers: 0, rankTop10: 0, rankTop3: 0, rankLeader: 0 },
    days: {}, goals: { day: null, week: null, month: null }, drivers: {}, unlocked: {},
  };
}
const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0; };
const clone = (state: AchState): AchState => JSON.parse(JSON.stringify(state)) as AchState;

/** Lê um documento gravado (qualquer campo ausente ou inválido volta ao valor vazio). */
export function parseState(data: unknown, kind: AchievementKind, subjectId: string): AchState {
  const base = emptyState(kind, subjectId);
  if (!data || typeof data !== "object") return base;
  const raw = data as Record<string, any>;
  for (const key of Object.keys(base.m) as Array<keyof Metrics>) {
    const value = raw.m?.[key];
    if (key === "lastDayKey" || key === "bestDayKey") (base.m as any)[key] = validDayKey(value) ? value : "";
    else (base.m as any)[key] = num(value);
  }
  for (const [key, value] of Object.entries(raw.days && typeof raw.days === "object" ? raw.days : {})) if (validDayKey(key) && num(value) > 0) base.days[key] = num(value);
  for (const period of ["day", "week", "month"] as GoalPeriod[]) {
    const g = raw.goals?.[period];
    if (g && typeof g.key === "string" && num(g.target) > 0) base.goals[period] = { key: g.key, target: num(g.target), hit: g.hit === true, hitAt: num(g.hitAt) || null };
  }
  for (const id of Object.keys(raw.drivers && typeof raw.drivers === "object" ? raw.drivers : {})) if (id) base.drivers[id] = 1;
  for (const [id, value] of Object.entries(raw.unlocked && typeof raw.unlocked === "object" ? raw.unlocked : {})) {
    const u = value as any, tier = num(u?.tier);
    if (tier > 0 && Array.isArray(u?.at)) base.unlocked[id] = { tier, at: u.at.map(num).slice(0, tier) };
  }
  return base;
}

function pruneDays(state: AchState): void {
  const keys = Object.keys(state.days).sort();
  if (!keys.length) return;
  const newest = dayNumber(keys[keys.length - 1]);
  for (const key of keys) if (newest - dayNumber(key) >= DAYS_KEPT) delete state.days[key];
}

function metricValue(state: AchState, metric: AchievementMetric): number { return num(state.m[metric]); }

/** Compara os contadores com o catálogo e registra os níveis novos (um desbloqueio por nível; nunca retira). */
export function evaluate(state: AchState, atMs: number): Unlock[] {
  const out: Unlock[] = [];
  for (const def of ACHIEVEMENTS) {
    if (def.kind !== state.kind) continue;
    const value = metricValue(state, def.metric), current = state.unlocked[def.id];
    let tier = current?.tier ?? 0;
    const at = [...(current?.at ?? [])];
    while (tier < def.tiers.length && value >= def.tiers[tier]) { tier += 1; at.push(atMs); out.push({ achievementId: def.id, tier, at: atMs }); }
    if (tier > (current?.tier ?? 0)) state.unlocked[def.id] = { tier, at };
  }
  return out;
}

const GOAL_COUNTER: Record<GoalPeriod, "goalDaysHit" | "goalWeeksHit" | "goalMonthsHit"> = { day: "goalDaysHit", week: "goalWeeksHit", month: "goalMonthsHit" };

function updateGoals(state: AchState, event: TripEvent): void {
  for (const period of ["day", "week", "month"] as GoalPeriod[]) {
    const key = periodKeyOf(period, event.dayKey);
    let goal = state.goals[period];
    if (goal && goal.key > key) continue; // viagem de um período antigo que chegou tarde: não mexe na meta atual
    if (!goal || goal.key < key) {
      // O dia da viagem já entrou em `days`; a meta olha só os dias anteriores.
      goal = { key, target: chooseGoalTarget(state.kind, period, state.days, event.dayKey), hit: false, hitAt: null };
      state.goals[period] = goal;
    }
    if (!goal.hit && periodProgress(state.days, period, event.dayKey) >= goal.target) {
      goal.hit = true; goal.hitAt = event.atMs; state.m[GOAL_COUNTER[period]] += 1;
    }
  }
}

/** Uma viagem confirmada entrou na conta do perfil. */
export function applyTrip(prev: AchState, event: TripEvent): { state: AchState; unlocks: Unlock[] } {
  const state = clone(prev), m = state.m;
  m.trips += 1;
  if (event.partner) m.partnerTrips += 1;
  m.firstAt = m.firstAt === 0 ? event.atMs : Math.min(m.firstAt, event.atMs);
  m.lastAt = Math.max(m.lastAt, event.atMs);
  m.tenureDays = Math.max(0, Math.floor((m.lastAt - m.firstAt) / DAY_MS));
  state.days[event.dayKey] = (state.days[event.dayKey] || 0) + 1;
  pruneDays(state);

  if (m.lastDayKey === "") { m.dayStreak = 1; m.lastDayKey = event.dayKey; }
  else if (event.dayKey > m.lastDayKey) {
    m.dayStreak = dayNumber(event.dayKey) === dayNumber(m.lastDayKey) + 1 ? m.dayStreak + 1 : 1;
    m.lastDayKey = event.dayKey;
  } // dia igual ou anterior ao último: não altera a sequência
  m.dayStreakBest = Math.max(m.dayStreakBest, m.dayStreak);
  if ((state.days[event.dayKey] || 0) > m.bestDayTrips) { m.bestDayTrips = state.days[event.dayKey]; m.bestDayKey = event.dayKey; }

  if (state.kind === "company" && event.driverId && !state.drivers[event.driverId] && Object.keys(state.drivers).length < DRIVERS_CAP) {
    state.drivers[event.driverId] = 1; m.distinctDrivers += 1;
  }
  updateGoals(state, event);
  return { state, unlocks: evaluate(state, event.atMs) };
}

/** Correção/remoção de uma viagem já contada: só os totais recuam; conquistas obtidas e sequências não são desfeitas. */
export function removeTrip(prev: AchState, event: TripEvent): AchState {
  const state = clone(prev), m = state.m;
  m.trips = Math.max(0, m.trips - 1);
  if (event.partner) m.partnerTrips = Math.max(0, m.partnerTrips - 1);
  const left = (state.days[event.dayKey] || 0) - 1;
  if (left > 0) state.days[event.dayKey] = left; else delete state.days[event.dayKey];
  return state;
}

/** Um trabalho foi concluído (onTime = null quando não há prazo comparável). */
export function applyJob(prev: AchState, event: JobEvent): { state: AchState; unlocks: Unlock[] } {
  const state = clone(prev), m = state.m;
  m.jobs += 1;
  if (event.onTime === true) { m.onTimeJobs += 1; m.onTimeStreak += 1; m.onTimeStreakBest = Math.max(m.onTimeStreakBest, m.onTimeStreak); }
  else if (event.onTime === false) m.onTimeStreak = 0;
  return { state, unlocks: evaluate(state, event.atMs) };
}

export type RankAward = "top10" | "top3" | "leader";
/** Quantos participantes o período precisa ter para a posição valer (evita "líder" de uma disputa de duas pessoas). */
export const RANK_MIN_PARTICIPANTS: Record<RankAward, number> = { top10: 10, top3: 5, leader: 3 };
/** Prêmios de uma posição em um período fechado (1º = líder + top 3 + top 10). */
export function awardsForPosition(position: number | null, total: number): RankAward[] {
  if (!position || position < 1) return [];
  const out: RankAward[] = [];
  if (position === 1 && total >= RANK_MIN_PARTICIPANTS.leader) out.push("leader");
  if (position <= 3 && total >= RANK_MIN_PARTICIPANTS.top3) out.push("top3");
  if (position <= 10 && total >= RANK_MIN_PARTICIPANTS.top10) out.push("top10");
  return out;
}
export function applyRankAwards(prev: AchState, awards: RankAward[], atMs: number): { state: AchState; unlocks: Unlock[] } {
  const state = clone(prev), m = state.m;
  for (const award of awards) { if (award === "leader") m.rankLeader += 1; else if (award === "top3") m.rankTop3 += 1; else m.rankTop10 += 1; }
  return { state, unlocks: evaluate(state, atMs) };
}
