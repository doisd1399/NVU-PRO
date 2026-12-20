import React from "react";
import "../../styles/GestaoPortrait.css";
import { Building2, Check, ClipboardCheck, Clock, Crown, Flame, Handshake, Hourglass, Lock, Medal, Route, Target, Trophy, Users, Zap } from "lucide-react";
import type { AchievementKind } from "../../../functions/src/achievementsCatalog";
import { CATEGORY_LABEL } from "../../lib/achievements/catalog";
import type { AchievementCardView, AchievementsView } from "../../lib/achievements/view";
import { useAchievementProfile } from "../../hooks/useAchievementProfile";
import { Sheet } from "../AssistantPanels";
import "./Achievements.css";
import "../VoiceAssistantSettings.css";

const ICONS: Record<AchievementCardView["icon"], React.ComponentType<{ size?: number; strokeWidth?: number; "aria-hidden"?: boolean }>> = {
  route: Route, clipboard: ClipboardCheck, clock: Clock, flame: Flame, zap: Zap, handshake: Handshake, hourglass: Hourglass, target: Target,
  medal: Medal, trophy: Trophy, crown: Crown, users: Users, building: Building2,
};
const dateOf = (ms: number | null) => ms ? new Date(ms).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" }) : "";
const plural = (n: number, one: string, many: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? one : many}`;

export function AchievementMedal({ card, size = 44 }: { card: Pick<AchievementCardView, "icon" | "tier" | "title">; size?: number }) {
  const Icon = ICONS[card.icon] ?? Medal;
  return <span className="nvu-ach-medal" data-tier={Math.min(card.tier, 8)} style={{ width: size, height: size }} role="img" aria-label={card.tier > 0 ? `${card.title}: nível ${card.tier}` : `${card.title}: bloqueada`}>
    {card.tier > 0 ? <Icon size={Math.round(size * 0.5)} strokeWidth={1.8} aria-hidden /> : <Lock size={Math.round(size * 0.4)} strokeWidth={1.8} aria-hidden />}
  </span>;
}

/** Tela completa: metas do dia/semana/mês, últimas conquistas e todas as conquistas por categoria. Recebe o modelo pronto (sem rede). */
export function AchievementsPanel({ view, kind }: { view: AchievementsView; kind: AchievementKind }) {
  const subject = kind === "company" ? "da frota" : "";
  return <section className="nvu-ach" data-testid="achievements-panel">
    <div className="nvu-ach-tiles" aria-label="Resumo">
      <div><b>{view.medalsUnlocked}</b><span>conquistas</span></div>
      <div><b>{view.levelsUnlocked}<small>/{view.levelsTotal}</small></b><span>níveis</span></div>
      <div><b>{view.streak.current}</b><span>{view.streak.current === 1 ? "dia seguido" : "dias seguidos"}</span></div>
    </div>
    <section aria-labelledby="nvu-ach-goals-h">
      <h3 id="nvu-ach-goals-h" className="nvu-ach-h">Metas {subject}</h3>
      <ul className="nvu-ach-goals">
        {view.goals.map(goal => <li key={goal.period} data-period={goal.period} data-hit={goal.hit ? "true" : "false"}>
          <div className="nvu-ach-goal-top"><strong>{goal.label}</strong>
            {goal.hit ? <span className="nvu-ach-hit"><Check size={14} aria-hidden /> Meta batida</span> : <span>faltam {plural(goal.remaining, "viagem", "viagens")}</span>}</div>
          <div className="nvu-ach-bar" role="progressbar" aria-valuemin={0} aria-valuemax={goal.target} aria-valuenow={Math.min(goal.progress, goal.target)} aria-label={`${goal.label}: ${goal.progress} de ${goal.target} viagens`}><i style={{ width: `${goal.hit ? 100 : goal.pct}%` }} /></div>
          <small>{goal.progress.toLocaleString("pt-BR")} de {plural(goal.target, "viagem", "viagens")}</small>
        </li>)}
      </ul>
      <p className="nvu-ach-note">As metas seguem o seu ritmo recente e se renovam à meia-noite (semana de domingo a sábado, mês do calendário), no horário de Brasília.</p>
    </section>
    {view.recent.length > 0 && <section aria-labelledby="nvu-ach-recent-h">
      <h3 id="nvu-ach-recent-h" className="nvu-ach-h">Últimas conquistas</h3>
      <ul className="nvu-ach-recent">{view.recent.map(item => {
        const card = view.cards.find(c => c.id === item.id)!;
        return <li key={`${item.id}-${item.tier}`}><AchievementMedal card={{ ...card, tier: item.tier }} size={34} /><span><strong>{item.title}</strong><small>{item.tierLabel}</small></span><time>{dateOf(item.at)}</time></li>;
      })}</ul>
    </section>}
    {!view.hasData && <p className="nvu-ach-empty">As conquistas começam na primeira viagem confirmada. O histórico anterior entra automaticamente.</p>}
    {view.byCategory.map(group => <section key={group.category} aria-label={CATEGORY_LABEL[group.category]}>
      <h3 className="nvu-ach-h">{CATEGORY_LABEL[group.category]}</h3>
      <ul className="nvu-ach-grid">{group.cards.map(card => <li key={card.id} className="nvu-ach-card" data-id={card.id} data-tier={card.tier} data-unlocked={card.unlocked ? "true" : "false"}>
        <AchievementMedal card={card} />
        <div className="nvu-ach-card-body">
          <strong>{card.title}</strong>
          <small>{card.unlocked ? `${card.tierLabel} · nível ${card.tier} de ${card.maxTier}` : `Bloqueada · ${card.maxTier} níveis`}</small>
          <div className="nvu-ach-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={card.progressPct} aria-label={`${card.title}: ${card.progressPct}%`}><i style={{ width: `${card.progressPct}%` }} /></div>
          <p>{card.nextText ? `${card.nextText} · faltam ${card.remaining.toLocaleString("pt-BR")}` : "Nível máximo alcançado"}</p>
          {card.unlocked && card.lastAt ? <time>Conquistada em {dateOf(card.lastAt)}</time> : null}
        </div>
      </li>)}</ul>
    </section>)}
  </section>;
}

/** Carrega o perfil (qualquer pessoa logada pode ver) e mostra a tela completa. */
export function AchievementsSection({ kind, subjectId }: { kind: AchievementKind; subjectId: string | undefined | null }) {
  const { status, view } = useAchievementProfile(kind, subjectId);
  if (!subjectId) return <p className="nvu-ach-empty">Perfil indisponível.</p>;
  if (status === "error" && !view.hasData) return <p className="nvu-ach-empty" role="alert">Não foi possível carregar as conquistas agora. Tente de novo em instantes.</p>;
  return <AchievementsPanel view={view} kind={kind} />;
}

/** Bloco público no perfil: poucas medalhas e "Ver todas". */
export function ProfileAchievementsCard({ kind, subjectId }: { kind: AchievementKind; subjectId: string | undefined | null }) {
  const { status, view } = useAchievementProfile(kind, subjectId);
  const [open, setOpen] = React.useState(false);
  const top = React.useMemo(() => view.cards.filter(c => c.unlocked).sort((a, b) => b.tier - a.tier || (b.lastAt ?? 0) - (a.lastAt ?? 0)).slice(0, 6), [view]);
  if (!subjectId) return null;
  return <section className="nvu-ach nvu-ach-compact" data-testid="profile-achievements" aria-label="Conquistas">
    <header><Trophy size={19} strokeWidth={1.7} aria-hidden /><h3>Conquistas</h3><span>{view.medalsUnlocked} de {view.cards.length}</span></header>
    {top.length > 0
      ? <ul className="nvu-ach-medals">{top.map(card => <li key={card.id} title={`${card.title} · ${card.tierLabel}`}><AchievementMedal card={card} size={42} /><small>{card.title}</small></li>)}</ul>
      : <p className="nvu-ach-empty">{status === "loading" ? "Carregando conquistas…" : "Nenhuma conquista ainda."}</p>}
    <button type="button" className="nvu-ach-more" onClick={() => setOpen(true)}>Ver todas as conquistas e metas</button>
    {open && <Sheet className="nvu-gx-sheet" title="Conquistas" subtitle={kind === "company" ? "Conquistas e metas da empresa" : "Conquistas e metas do motorista"} onClose={() => setOpen(false)}><AchievementsPanel view={view} kind={kind} /></Sheet>}
  </section>;
}
