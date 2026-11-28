/**
 * Modelo da tela de conquistas: lê o documento do perfil (servidor) e calcula o que a pessoa vê.
 * As metas do dia/semana/mês usam a MESMA função do servidor (a meta de um período é a que o servidor guardou; antes da primeira viagem do período
 * ela é a calculada com os dias anteriores, idêntica à que será guardada).
 */
import type { AchievementKind } from "../../../functions/src/achievementsCatalog";
import { chooseGoalTarget, dayNumber, keyOfDayNumber, parseState, periodKeyOf, periodProgress, type AchState, type GoalPeriod } from "../../../functions/src/achievementsEngine";
import { rankingCalendarDateKey } from "../profileRanking";
import { CATEGORY_ORDER, displayCatalog, tierName, type AchievementCategory, type AchievementDisplay } from "./catalog";

export type AchievementCardView = {
  id: string; title: string; category: AchievementCategory; icon: AchievementDisplay["icon"];
  tier: number; maxTier: number; tierLabel: string; value: number;
  /** Alvo do próximo nível (null = nível máximo) e quanto falta. */
  next: number | null; remaining: number; progressPct: number; nextText: string | null;
  /** Quando cada nível foi alcançado (índice 0 = nível 1). */
  tierTimes: number[]; lastAt: number | null; unlocked: boolean;
};
export type GoalView = { period: GoalPeriod; label: string; key: string; target: number; progress: number; remaining: number; pct: number; hit: boolean };
export type RecentUnlock = { id: string; tier: number; at: number; title: string; tierLabel: string };
export type AchievementsView = {
  hasData: boolean; cards: AchievementCardView[]; byCategory: Array<{ category: AchievementCategory; cards: AchievementCardView[] }>;
  levelsUnlocked: number; levelsTotal: number; medalsUnlocked: number;
  goals: GoalView[]; streak: { current: number; best: number }; recent: RecentUnlock[]; trips: number; jobs: number;
};
const GOAL_LABEL: Record<GoalPeriod, string> = { day: "Hoje", week: "Esta semana", month: "Este mês" };

export function buildAchievementsView(doc: unknown, kind: AchievementKind, subjectId: string, nowMs: number): AchievementsView {
  const state: AchState = parseState(doc, kind, subjectId);
  const today = rankingCalendarDateKey(new Date(nowMs)), yesterday = keyOfDayNumber(dayNumber(today) - 1);
  const cards: AchievementCardView[] = displayCatalog(kind).map(def => {
    const tier = state.unlocked[def.id]?.tier ?? 0, value = Math.max(0, Number(state.m[def.metric]) || 0);
    const next = def.tiers[tier] ?? null, prev = tier > 0 ? def.tiers[tier - 1] : 0;
    return {
      id: def.id, title: def.title, category: def.category, icon: def.icon, tier, maxTier: def.tiers.length, tierLabel: tierName(tier), value,
      next, remaining: next === null ? 0 : Math.max(0, next - value), progressPct: next === null ? 100 : Math.max(0, Math.min(100, Math.round(((value - prev) / (next - prev)) * 100))),
      nextText: next === null ? null : def.goalText(tier + 1), tierTimes: state.unlocked[def.id]?.at ?? [], lastAt: tier > 0 ? state.unlocked[def.id]?.at[tier - 1] ?? null : null, unlocked: tier > 0,
    };
  });
  const goals: GoalView[] = (["day", "week", "month"] as GoalPeriod[]).map(period => {
    const key = periodKeyOf(period, today), stored = state.goals[period];
    const target = stored && stored.key === key ? stored.target : chooseGoalTarget(kind, period, state.days, today);
    const progress = periodProgress(state.days, period, today);
    const hit = (stored && stored.key === key && stored.hit) || progress >= target;
    return { period, label: GOAL_LABEL[period], key, target, progress, remaining: Math.max(0, target - progress), pct: Math.max(0, Math.min(100, Math.round((progress / target) * 100))), hit };
  });
  const recent: RecentUnlock[] = [];
  for (const card of cards) card.tierTimes.forEach((at, index) => recent.push({ id: card.id, tier: index + 1, at, title: card.title, tierLabel: tierName(index + 1) }));
  recent.sort((a, b) => b.at - a.at);
  const streakAlive = state.m.lastDayKey !== "" && state.m.lastDayKey >= yesterday;
  return {
    hasData: state.m.trips > 0 || state.m.jobs > 0 || recent.length > 0, cards,
    byCategory: CATEGORY_ORDER.map(category => ({ category, cards: cards.filter(card => card.category === category) })).filter(group => group.cards.length > 0),
    levelsUnlocked: cards.reduce((sum, card) => sum + card.tier, 0), levelsTotal: cards.reduce((sum, card) => sum + card.maxTier, 0), medalsUnlocked: cards.filter(card => card.unlocked).length,
    goals, streak: { current: streakAlive ? state.m.dayStreak : 0, best: state.m.dayStreakBest }, recent: recent.slice(0, 6), trips: state.m.trips, jobs: state.m.jobs,
  };
}
