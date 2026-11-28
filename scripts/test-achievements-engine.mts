/** Motor de conquistas (funções puras): níveis, sequências, metas do dia/semana/mês, correção de viagens, prêmios de ranking. */
import assert from "node:assert/strict";
import { ACHIEVEMENTS } from "../functions/src/achievementsCatalog";
import {
  GOAL_LADDERS, applyJob, applyRankAwards, applyTrip, awardsForPosition, chooseGoalTarget, dayNumber, emptyState, keyOfDayNumber,
  parseState, periodProgress, removeTrip, weekStartKey, type AchState, type TripEvent,
} from "../functions/src/achievementsEngine";

const at = (key: string, hour = 12) => Date.parse(`${key}T${String(hour).padStart(2, "0")}:00:00-03:00`);
const trip = (dayKey: string, extra: Partial<TripEvent> = {}): TripEvent => ({ dayKey, atMs: at(dayKey), partner: false, ...extra });
const day = (offset: number, from = "2026-03-01") => keyOfDayNumber(dayNumber(from) + offset);
/** Persistir e ler entre eventos (como o Firestore faz) não pode mudar nada. */
const persist = (s: AchState): AchState => parseState(JSON.parse(JSON.stringify(s)), s.kind, s.subjectId);
function feed(state: AchState, events: TripEvent[]) {
  const all: Array<{ achievementId: string; tier: number; at: number }> = [];
  for (const e of events) { const r = applyTrip(state, e); state = persist(r.state); all.push(...r.unlocks); }
  return { state, unlocks: all };
}
const has = (list: Array<{ achievementId: string; tier: number }>, id: string, tier: number) => list.some(u => u.achievementId === id && u.tier === tier);

// ── Catálogo ──
const ids = new Set<string>();
for (const def of ACHIEVEMENTS) {
  assert.ok(!ids.has(def.id), `id repetido ${def.id}`); ids.add(def.id);
  assert.ok(def.tiers.length >= 3, def.id);
  assert.ok(def.tiers.every((v, i) => v > 0 && (i === 0 || v > def.tiers[i - 1])), `níveis crescentes em ${def.id}`);
  assert.ok(def.id.startsWith(def.kind === "driver" ? "d_" : "c_"), def.id);
}

// ── Níveis de viagens, com a data de cada um ──
{
  let s = emptyState("driver", "u1");
  const events = Array.from({ length: 10 }, (_, i) => trip(day(i), { atMs: at(day(i)) }));
  const r = feed(s, events);
  assert.ok(has(r.unlocks, "d_trips", 1) && has(r.unlocks, "d_trips", 2), "1ª viagem e 10 viagens");
  assert.equal(r.state.unlocked.d_trips.tier, 2);
  assert.equal(r.state.unlocked.d_trips.at[0], at(day(0)), "nível 1 na data da 1ª viagem");
  assert.equal(r.state.unlocked.d_trips.at[1], at(day(9)), "nível 2 na data da 10ª viagem");
  assert.equal(r.state.m.trips, 10);
  // Repetir a avaliação não desbloqueia de novo.
  const again = applyTrip(r.state, trip(day(10)));
  assert.ok(!again.unlocks.some(u => u.achievementId === "d_trips"), "sem nível novo, sem desbloqueio");
}

// ── Sequência de dias ──
{
  const r = feed(emptyState("driver", "u1"), [trip(day(0)), trip(day(0)), trip(day(1)), trip(day(2))]);
  assert.equal(r.state.m.dayStreak, 3);
  assert.ok(has(r.unlocks, "d_day_streak", 1), "3 dias seguidos");
  const gap = feed(r.state, [trip(day(5))]);
  assert.equal(gap.state.m.dayStreak, 1, "um dia sem viagem zera a sequência atual");
  assert.equal(gap.state.m.dayStreakBest, 3, "a melhor sequência fica");
  const late = feed(gap.state, [trip(day(1))]);
  assert.equal(late.state.m.dayStreak, 1, "viagem de dia antigo que chega tarde não mexe na sequência");
}

// ── Melhor dia ──
{
  const r = feed(emptyState("driver", "u1"), Array.from({ length: 5 }, () => trip(day(0))));
  assert.equal(r.state.m.bestDayTrips, 5);
  assert.ok(has(r.unlocks, "d_best_day", 1));
}

// ── Metas ──
{
  assert.equal(chooseGoalTarget("driver", "day", {}, day(0)), 3, "sem histórico: primeiro degrau");
  assert.equal(chooseGoalTarget("driver", "week", {}, day(0)), 10);
  assert.equal(chooseGoalTarget("driver", "month", {}, day(0)), 30);
  assert.equal(chooseGoalTarget("company", "day", {}, day(0)), 5);
  // Ritmo recente de 6/dia nos últimos 14 dias → 6,6 → 7 → degrau 8.
  const history: Record<string, number> = {};
  for (let i = 1; i <= 14; i++) history[day(-i)] = 6;
  assert.equal(chooseGoalTarget("driver", "day", history, day(0)), 8);
  // A meta nunca passa do último degrau.
  const huge: Record<string, number> = {}; for (let i = 1; i <= 14; i++) huge[day(-i)] = 500;
  assert.equal(chooseGoalTarget("driver", "day", huge, day(0)), GOAL_LADDERS.driver.day.at(-1));

  // Meta do dia batida UMA vez, na 3ª viagem; e vira conquista.
  const r = feed(emptyState("driver", "u1"), [trip(day(0)), trip(day(0)), trip(day(0)), trip(day(0))]);
  assert.equal(r.state.goals.day!.target, 3);
  assert.equal(r.state.goals.day!.hit, true);
  assert.equal(r.state.m.goalDaysHit, 1, "contou uma vez");
  assert.ok(has(r.unlocks, "d_goal_day", 1));
  // Dia seguinte: nova meta, ainda não batida.
  const next = feed(r.state, [trip(day(1))]);
  assert.equal(next.state.goals.day!.key, day(1));
  assert.equal(next.state.goals.day!.hit, false);
  assert.equal(next.state.m.goalDaysHit, 1);
  // Semana: 10 viagens na mesma semana (domingo a sábado).
  const sunday = "2026-03-01"; assert.equal(weekStartKey(sunday), sunday, "2026-03-01 é domingo");
  const week = feed(emptyState("driver", "u2"), Array.from({ length: 10 }, (_, i) => trip(day(i % 7, sunday))));
  assert.equal(week.state.goals.week!.hit, true);
  assert.equal(week.state.m.goalWeeksHit, 1);
  assert.equal(periodProgress(week.state.days, "week", day(6, sunday)), 10);
  // Mês: 30 viagens no mesmo mês.
  const month = feed(emptyState("driver", "u3"), Array.from({ length: 30 }, (_, i) => trip(day(i % 20, sunday))));
  assert.equal(month.state.goals.month!.hit, true);
  assert.equal(month.state.m.goalMonthsHit, 1);
  assert.ok(has(month.unlocks, "d_goal_month", 1));
  // Viagem de um período antigo que chega tarde não reabre nem altera a meta atual.
  const lateGoal = feed(next.state, [trip(day(-3))]);
  assert.equal(lateGoal.state.goals.day!.key, day(1));
  assert.equal(lateGoal.state.m.goalDaysHit, 1);
}

// ── Correção de viagem: o total recua, o que foi conquistado fica ──
{
  const r = feed(emptyState("driver", "u1"), Array.from({ length: 10 }, (_, i) => trip(day(i))));
  const back = removeTrip(r.state, trip(day(9)));
  assert.equal(back.m.trips, 9);
  assert.equal(back.days[day(9)], undefined);
  assert.equal(back.unlocked.d_trips.tier, 2, "nível 2 já obtido não é retirado");
  const floor = removeTrip(emptyState("driver", "x"), trip(day(0)));
  assert.equal(floor.m.trips, 0, "nunca fica negativo");
}

// ── Empresa: equipe, parceria e volume ──
{
  const events: TripEvent[] = ["a", "b", "c", "a", "b"].map((id, i) => trip(day(i), { driverId: id, partner: i === 0 }));
  const r = feed(emptyState("company", "co"), events);
  assert.equal(r.state.m.distinctDrivers, 3, "motoristas diferentes");
  assert.ok(has(r.unlocks, "c_team", 1), "3 motoristas");
  assert.equal(r.state.m.partnerTrips, 1);
  const motorista = feed(emptyState("driver", "u9"), events);
  assert.equal(motorista.state.m.distinctDrivers, 0, "motorista não guarda equipe");
}

// ── Trabalhos no prazo ──
{
  let s = emptyState("driver", "u1"); const all: any[] = [];
  for (const onTime of [true, true, true, false, true] as const) { const r = applyJob(s, { atMs: at(day(all.length)), onTime }); s = persist(r.state); all.push(...r.unlocks); }
  assert.equal(s.m.jobs, 5);
  assert.equal(s.m.onTimeJobs, 4);
  assert.equal(s.m.onTimeStreakBest, 3);
  assert.equal(s.m.onTimeStreak, 1, "o atraso zerou a sequência");
  assert.ok(has(all, "d_jobs", 1) && has(all, "d_jobs", 2), "1 e 5 operações");
  assert.ok(has(all, "d_ontime_streak", 1), "3 no prazo seguidas");
  const unknown = applyJob(s, { atMs: at(day(9)), onTime: null });
  assert.equal(unknown.state.m.onTimeStreak, 1, "sem prazo comparável não altera a sequência");
}

// ── Ranking: só com participantes suficientes ──
{
  assert.deepEqual(awardsForPosition(1, 12), ["leader", "top3", "top10"]);
  assert.deepEqual(awardsForPosition(3, 12), ["top3", "top10"]);
  assert.deepEqual(awardsForPosition(10, 12), ["top10"]);
  assert.deepEqual(awardsForPosition(11, 12), []);
  assert.deepEqual(awardsForPosition(1, 2), [], "líder de uma disputa de dois não vale");
  assert.deepEqual(awardsForPosition(1, 4), ["leader"]);
  assert.deepEqual(awardsForPosition(null, 12), []);
  const r = applyRankAwards(emptyState("driver", "u1"), ["leader", "top3", "top10"], at(day(0)));
  assert.equal(r.state.m.rankLeader, 1);
  assert.ok(has(r.unlocks, "d_rank_leader", 1) && has(r.unlocks, "d_rank_top3", 1) && has(r.unlocks, "d_rank_top10", 1));
}

// ── Estado: dias antigos saem, documento lixo não quebra ──
{
  const r = feed(emptyState("driver", "u1"), [trip(day(0)), trip(day(100))]);
  assert.deepEqual(Object.keys(r.state.days), [day(100)], "só os últimos 62 dias ficam");
  assert.equal(r.state.m.trips, 2, "o total continua");
  const junk = parseState({ m: { trips: "x", lastDayKey: 5 }, days: { "ruim": 3, [day(0)]: -1 }, goals: { day: { key: 1 } }, unlocked: { a: { tier: "z" } }, drivers: [1] }, "driver", "u1");
  assert.equal(junk.m.trips, 0);
  assert.deepEqual(junk.days, {});
  assert.equal(junk.goals.day, null);
  assert.deepEqual(junk.unlocked, {});
  assert.equal(parseState(null, "company", "c").kind, "company");
}

// ── Mesmo resultado ao vivo (evento a evento) e na carga (ordem cronológica) ──
{
  const events = Array.from({ length: 40 }, (_, i) => trip(day(Math.floor(i / 2) * (i % 7 === 0 ? 2 : 1))));
  const sorted = [...events].sort((a, b) => a.atMs - b.atMs);
  const live = feed(emptyState("driver", "u1"), sorted).state;
  let rebuild = emptyState("driver", "u1"); for (const e of sorted) rebuild = applyTrip(rebuild, e).state;
  assert.deepEqual(live, rebuild, "persistir entre eventos não muda o resultado");
}

console.log("PASS motor de conquistas: níveis com data, sequências, metas dia/semana/mês (adaptativas, uma vez), correção sem retirar, empresa, prazos, ranking e robustez do estado.");
