/**
 * Catálogo de conquistas (fonte única das regras). A tela importa ESTE arquivo e só acrescenta nomes, frases e ícones em
 * src/lib/achievements/catalog.ts; scripts/test-achievements-ui.mjs confere que a tela mostra exatamente as mesmas conquistas.
 *
 * Uma conquista tem NÍVEIS (1 = Bronze, 2 = Prata, …): o mesmo cartão evolui em vez de existirem dezenas de medalhas soltas.
 * Conquista obtida nunca é retirada (a coleção é permanente), mesmo que uma viagem seja corrigida depois.
 */
export type AchievementKind = "driver" | "company";

export type AchievementMetric =
  | "trips" | "jobs" | "onTimeJobs" | "onTimeStreakBest" | "dayStreakBest" | "bestDayTrips" | "partnerTrips"
  | "tenureDays" | "goalDaysHit" | "goalWeeksHit" | "goalMonthsHit" | "distinctDrivers"
  | "rankTop10" | "rankTop3" | "rankLeader";

export type AchievementDef = {
  id: string;
  kind: AchievementKind;
  metric: AchievementMetric;
  /** Valor mínimo da métrica para cada nível (crescente). */
  tiers: readonly number[];
};

const driver = (id: string, metric: AchievementMetric, tiers: readonly number[]): AchievementDef => ({ id, kind: "driver", metric, tiers });
const company = (id: string, metric: AchievementMetric, tiers: readonly number[]): AchievementDef => ({ id, kind: "company", metric, tiers });

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  // Motorista — estrada, prazo, constância, metas, ranking
  driver("d_trips", "trips", [1, 10, 50, 100, 250, 500, 1000, 2500]),
  driver("d_jobs", "jobs", [1, 5, 25, 100]),
  driver("d_ontime", "onTimeJobs", [1, 5, 25, 100]),
  driver("d_ontime_streak", "onTimeStreakBest", [3, 5, 10, 20]),
  driver("d_day_streak", "dayStreakBest", [3, 7, 14, 30]),
  driver("d_best_day", "bestDayTrips", [5, 10, 20]),
  driver("d_partner", "partnerTrips", [1, 10, 50]),
  driver("d_veteran", "tenureDays", [30, 90, 180, 365]),
  driver("d_goal_day", "goalDaysHit", [1, 7, 30]),
  driver("d_goal_week", "goalWeeksHit", [1, 4, 12]),
  driver("d_goal_month", "goalMonthsHit", [1, 3, 6]),
  driver("d_rank_top10", "rankTop10", [1, 5, 15]),
  driver("d_rank_top3", "rankTop3", [1, 5, 15]),
  driver("d_rank_leader", "rankLeader", [1, 3, 10]),
  // Empresa
  company("c_trips", "trips", [100, 500, 1000, 5000, 10000, 50000]),
  company("c_jobs", "jobs", [1, 10, 50, 200, 1000]),
  company("c_ontime", "onTimeJobs", [5, 25, 100, 500]),
  company("c_day_streak", "dayStreakBest", [7, 14, 30, 60]),
  company("c_best_day", "bestDayTrips", [25, 50, 100, 250]),
  company("c_team", "distinctDrivers", [3, 10, 25, 50]),
  company("c_partner", "partnerTrips", [10, 50, 250]),
  company("c_veteran", "tenureDays", [30, 90, 180, 365]),
  company("c_goal_day", "goalDaysHit", [1, 7, 30]),
  company("c_goal_week", "goalWeeksHit", [1, 4, 12]),
  company("c_goal_month", "goalMonthsHit", [1, 3, 6]),
  company("c_rank_top10", "rankTop10", [1, 5, 15]),
  company("c_rank_top3", "rankTop3", [1, 5, 15]),
  company("c_rank_leader", "rankLeader", [1, 3, 10]),
];

export const achievementsOf = (kind: AchievementKind): AchievementDef[] => ACHIEVEMENTS.filter(def => def.kind === kind);
