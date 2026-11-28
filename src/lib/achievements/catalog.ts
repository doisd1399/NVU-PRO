/**
 * Textos e agrupamento das conquistas. Ids, métricas e níveis vêm do MESMO catálogo do servidor (functions/src/achievementsCatalog.ts),
 * então tela e regra nunca divergem; aqui só ficam nomes, frases e a categoria de cada uma.
 */
import { ACHIEVEMENTS, achievementsOf, type AchievementDef, type AchievementKind } from "../../../functions/src/achievementsCatalog";

export type AchievementCategory = "estrada" | "prazo" | "constancia" | "ranking";
export type AchievementIcon = "route" | "clipboard" | "clock" | "flame" | "zap" | "handshake" | "hourglass" | "target" | "medal" | "trophy" | "crown" | "users" | "building";

export const CATEGORY_ORDER: readonly AchievementCategory[] = ["estrada", "prazo", "constancia", "ranking"];
export const CATEGORY_LABEL: Readonly<Record<AchievementCategory, string>> = { estrada: "Estrada", prazo: "Pontualidade", constancia: "Constância e metas", ranking: "Ranking" };
export const TIER_NAMES: readonly string[] = ["Bronze", "Prata", "Ouro", "Platina", "Diamante", "Mestre", "Lenda", "Imortal"];
export const tierName = (tier: number): string => (tier >= 1 ? TIER_NAMES[Math.min(tier, TIER_NAMES.length) - 1] : "Bloqueada");

const n = (count: number, one: string, many: string) => `${count.toLocaleString("pt-BR")} ${count === 1 ? one : many}`;
type Display = { title: string; category: AchievementCategory; icon: AchievementIcon; goal: (count: number) => string };

const D: Record<string, Display> = {
  d_trips: { title: "Estrada", category: "estrada", icon: "route", goal: c => `Confirme ${n(c, "viagem", "viagens")}` },
  d_jobs: { title: "Operações", category: "estrada", icon: "clipboard", goal: c => `Conclua ${n(c, "operação", "operações")}` },
  d_partner: { title: "Parceiro de estrada", category: "estrada", icon: "handshake", goal: c => `Faça ${n(c, "viagem", "viagens")} para empresas parceiras` },
  d_veteran: { title: "Veterano", category: "estrada", icon: "hourglass", goal: c => `Complete ${n(c, "dia", "dias")} de estrada na NVU` },
  d_best_day: { title: "Maratona", category: "estrada", icon: "zap", goal: c => `Confirme ${n(c, "viagem", "viagens")} no mesmo dia` },
  d_ontime: { title: "No prazo", category: "prazo", icon: "clock", goal: c => `Conclua ${n(c, "operação", "operações")} dentro do prazo` },
  d_ontime_streak: { title: "Sempre pontual", category: "prazo", icon: "clock", goal: c => `Conclua ${n(c, "operação", "operações")} seguidas no prazo` },
  d_day_streak: { title: "Constância", category: "constancia", icon: "flame", goal: c => `Viaje ${n(c, "dia", "dias")} seguidos` },
  d_goal_day: { title: "Meta do dia", category: "constancia", icon: "target", goal: c => `Bata a meta do dia ${n(c, "vez", "vezes")}` },
  d_goal_week: { title: "Meta da semana", category: "constancia", icon: "target", goal: c => `Bata a meta da semana ${n(c, "vez", "vezes")}` },
  d_goal_month: { title: "Meta do mês", category: "constancia", icon: "target", goal: c => `Bata a meta do mês ${n(c, "vez", "vezes")}` },
  d_rank_top10: { title: "Top 10", category: "ranking", icon: "medal", goal: c => `Termine ${n(c, "semana ou mês", "semanas ou meses")} entre os 10 primeiros` },
  d_rank_top3: { title: "Pódio", category: "ranking", icon: "trophy", goal: c => `Termine ${n(c, "semana ou mês", "semanas ou meses")} entre os 3 primeiros` },
  d_rank_leader: { title: "Líder", category: "ranking", icon: "crown", goal: c => `Termine ${n(c, "semana ou mês", "semanas ou meses")} em 1º lugar` },
  c_trips: { title: "Volume da frota", category: "estrada", icon: "route", goal: c => `A frota confirma ${n(c, "viagem", "viagens")}` },
  c_jobs: { title: "Operações da empresa", category: "estrada", icon: "clipboard", goal: c => `Conclua ${n(c, "operação", "operações")}` },
  c_partner: { title: "Parcerias", category: "estrada", icon: "handshake", goal: c => `Receba ${n(c, "viagem", "viagens")} de empresas parceiras` },
  c_team: { title: "Equipe", category: "estrada", icon: "users", goal: c => `Tenha ${n(c, "motorista", "motoristas")} diferentes viajando` },
  c_veteran: { title: "Tradição", category: "estrada", icon: "building", goal: c => `Complete ${n(c, "dia", "dias")} de estrada na NVU` },
  c_best_day: { title: "Dia de pico", category: "estrada", icon: "zap", goal: c => `Confirme ${n(c, "viagem", "viagens")} da frota no mesmo dia` },
  c_ontime: { title: "Entrega no prazo", category: "prazo", icon: "clock", goal: c => `Conclua ${n(c, "operação", "operações")} dentro do prazo` },
  c_day_streak: { title: "Frota ativa", category: "constancia", icon: "flame", goal: c => `A frota viaja ${n(c, "dia", "dias")} seguidos` },
  c_goal_day: { title: "Meta do dia", category: "constancia", icon: "target", goal: c => `Bata a meta do dia ${n(c, "vez", "vezes")}` },
  c_goal_week: { title: "Meta da semana", category: "constancia", icon: "target", goal: c => `Bata a meta da semana ${n(c, "vez", "vezes")}` },
  c_goal_month: { title: "Meta do mês", category: "constancia", icon: "target", goal: c => `Bata a meta do mês ${n(c, "vez", "vezes")}` },
  c_rank_top10: { title: "Top 10 entre empresas", category: "ranking", icon: "medal", goal: c => `Termine ${n(c, "semana ou mês", "semanas ou meses")} entre as 10 primeiras` },
  c_rank_top3: { title: "Pódio entre empresas", category: "ranking", icon: "trophy", goal: c => `Termine ${n(c, "semana ou mês", "semanas ou meses")} entre as 3 primeiras` },
  c_rank_leader: { title: "Empresa líder", category: "ranking", icon: "crown", goal: c => `Termine ${n(c, "semana ou mês", "semanas ou meses")} em 1º lugar` },
};

export type AchievementDisplay = AchievementDef & { title: string; category: AchievementCategory; icon: AchievementIcon; goalText: (tier: number) => string };
export function displayOf(def: AchievementDef): AchievementDisplay {
  const d = D[def.id];
  return { ...def, title: d?.title ?? def.id, category: d?.category ?? "estrada", icon: d?.icon ?? "medal", goalText: tier => (d ? d.goal(def.tiers[Math.max(0, Math.min(def.tiers.length, tier) - 1)]) : def.id) };
}
export const displayCatalog = (kind: AchievementKind): AchievementDisplay[] => achievementsOf(kind).map(displayOf);
export const findDisplay = (id: string): AchievementDisplay | null => { const def = ACHIEVEMENTS.find(a => a.id === id); return def ? displayOf(def) : null; };
/** Frase curta de um desbloqueio ("Estrada · Prata"). */
export const unlockLabel = (id: string, tier: number): string => { const d = findDisplay(id); return d ? `${d.title} · ${tierName(tier)}` : id; };
