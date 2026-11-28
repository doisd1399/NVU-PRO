/**
 * Seleção das frases contextuais a partir de FATOS já confirmados. Porte tipado do seletor de referência do pacote.
 * Não acessa conta, rede ou áudio: o adaptador do aplicativo entrega fatos oficiais e autorizados (ver driverFacts/businessFacts).
 * Campo ausente, nulo ou ainda carregando nunca vira zero, "sem pendências" ou sucesso: a função devolve null.
 */
import type { ContextCueId } from './contextCatalog';

export type Readiness = { contextValid?: boolean; complete?: boolean; synchronized?: boolean; pendingSyncCount?: number };
export interface DriverFacts extends Readiness {
  workId?: string;
  status?: string;
  progressPercent?: number | null;
  /** Tempo consumido do prazo oficial; pode passar de 100. */
  elapsedPercent?: number | null;
  deadlinePassed?: boolean;
  canFinalize?: boolean;
  /** null = comparação de prazo desconhecida. */
  completedOnTime?: boolean | null;
  stalledVerified?: boolean;
  resumedAfterReminder?: boolean;
  payment?: { workId?: string; state?: string } | null;
  rankUpVerified?: boolean;
}
export interface RankFacts extends Readiness {
  accountId?: string; subjectId?: string; role?: string; companyId?: string; simulatorKey?: string; rankingType?: string; periodId?: string;
  rankFinal?: boolean; ranked?: boolean; position?: number | null;
}
export interface BusinessFacts extends Readiness {
  overdueWorkIds?: string[]; shortLowProgressWorkIds?: string[]; readyToFinishWorkIds?: string[]; stalledWorkIds?: string[];
  declinedWorkIds?: string[]; unassignedDriverIds?: string[]; previouslyAlertedWorkIds?: string[]; currentAlertWorkIds?: string[]; completedWorkIds?: string[];
  deltaReferenceValid?: boolean; newCompletedWorkIds?: string[]; newPartnerOfferIds?: string[]; newProgressWorkIds?: string[]; shortDeadlineWorkIds?: string[];
  payableEntryIds?: string[]; pendingPartnerOfferIds?: string[]; pendingCandidateIds?: string[];
  /** Trabalhos dentro do prazo cujo ritmo atual passa do prazo (mesma regra do cartão "Pode atrasar"). */ riskWorkIds?: string[];
  /** Trabalhos designados e ainda não iniciados além do tempo de conferência (mesma regra de "Aguarda início"). */ waitingStartWorkIds?: string[];
  activeWorkCount?: number; finalPhaseWorkCount?: number; explicitSummary?: boolean;
  /** Itens que existem mas estão fora do que é FALADO (categoria desligada ou "já estou ciente"): impedem dizer "tudo em ordem". */ hiddenByPreference?: number;
}

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
export const isReady = (s: Readiness | null | undefined): boolean =>
  s?.contextValid === true && s?.complete === true && s?.synchronized === true && s?.pendingSyncCount === 0;
const nonempty = (value: unknown): boolean => Array.isArray(value) && value.length > 0;
const cue = (id: ContextCueId): ContextCueId => id;

export function selectDriver(s: DriverFacts | null | undefined): ContextCueId | null {
  if (!s || !isReady(s) || typeof s.workId !== 'string' || s.workId.length === 0) return null;
  if (s.status === 'canceled') return cue('ctx_driver_cancelled');
  const payment = s.payment?.workId === s.workId ? s.payment.state : null;
  if (s.status === 'completed') {
    if (s.completedOnTime === true) {
      if (payment === 'pending') return cue('ctx_driver_result_ontime_payment_pending');
      if (payment === 'recorded_paid') return cue('ctx_driver_result_ontime_payment_recorded');
      if (s.rankUpVerified === true) return cue('ctx_driver_result_ontime_rank_up');
      return cue('ctx_driver_completed_ontime');
    }
    if (s.completedOnTime === false) return payment === 'pending' ? cue('ctx_driver_result_late_payment_pending') : cue('ctx_driver_completed_late');
    return cue('ctx_driver_completed_no_deadline');
  }
  const p = s.progressPercent;
  if (!finite(p) || p < 0 || p > 100) return null;
  if (p === 100) return s.status === 'awaiting_completion' || s.canFinalize === true ? cue('ctx_driver_ready_to_finish') : null;
  if (s.status !== 'active') return null;
  const t = finite(s.elapsedPercent) && s.elapsedPercent >= 0 ? s.elapsedPercent : null;
  if (s.deadlinePassed === true || (t !== null && t > 100)) return cue('ctx_driver_deadline_passed');
  if (t === 100) return cue('ctx_driver_deadline_critical');
  if (t !== null && t >= 75) {
    if (p >= 90) return cue('ctx_driver_nearfinish_short_deadline');
    if (s.resumedAfterReminder === true) return cue('ctx_driver_resumed_short_deadline');
    if (p < 50) return cue('ctx_driver_underhalf_final_deadline');
    if (s.stalledVerified === true) return cue('ctx_driver_stalled_short_deadline');
    return t >= 90 ? cue('ctx_driver_deadline_critical') : cue('ctx_driver_deadline_short');
  }
  if (t !== null && t >= 50 && p < 25) return cue('ctx_driver_half_time_low_progress');
  if (t !== null && t >= 50 && t - p >= 20) return cue('ctx_driver_time_ahead_of_progress');
  if (s.resumedAfterReminder === true) return cue('ctx_driver_progress_resumed');
  if (s.stalledVerified === true) return cue('ctx_driver_progress_stalled');
  if (p >= 50 && p < 75 && t !== null && t < 50) return cue('ctx_driver_half_time_available');
  if (p >= 90) return cue('ctx_driver_current_final');
  if (p >= 75) return cue('ctx_driver_current_advanced');
  if (p >= 50) return cue('ctx_driver_current_middle');
  if (p >= 25) return cue('ctx_driver_current_quarter');
  return p > 0 ? cue('ctx_driver_current_early') : cue('ctx_driver_current_zero');
}

export const RANK_SCOPE_KEYS = ['accountId', 'subjectId', 'role', 'companyId', 'simulatorKey', 'rankingType', 'periodId'] as const;
export const rankScopeKey = (s: RankFacts): string | null => {
  const parts = RANK_SCOPE_KEYS.map(k => s[k]);
  return parts.every(v => typeof v === 'string' && v.length > 0) ? JSON.stringify(parts) : null;
};
export const sameRankScope = (a: RankFacts | null | undefined, b: RankFacts | null | undefined): boolean => {
  const ka = a ? rankScopeKey(a) : null; return ka !== null && ka === (b ? rankScopeKey(b) : null);
};

/** mode 'summary' = o que está agora (consulta explícita); 'event' = mudança entre duas observações comparáveis. */
export function selectRanking(current: RankFacts | null | undefined, previous: RankFacts | null = null, mode: 'event' | 'summary' = 'event'): ContextCueId | null {
  if (!current || !isReady(current) || current.rankFinal !== true || current.ranked !== true || !Number.isInteger(current.position) || (current.position as number) < 1 || !rankScopeKey(current)) return null;
  const now = current.position as number;
  if (mode === 'summary') return now <= 100 ? (`ctx_rank_position_${String(now).padStart(3, '0')}` as ContextCueId) : cue('ctx_rank_current_uncovered');
  if (!previous || !isReady(previous) || previous.rankFinal !== true || !sameRankScope(current, previous)) return null;
  if (previous.ranked === false) return cue('ctx_rank_joined');
  const old = previous.position as number;
  if (previous.ranked !== true || !Number.isInteger(old) || old < 1 || old === now) return null;
  if (now === 1) return cue('ctx_rank_leader');
  if (old === 1 && now > 1) return cue('ctx_rank_lost_lead');
  if (old > 3 && now <= 3) return cue('ctx_rank_up_podium');
  if (old > 10 && now >= 4 && now <= 10) return cue('ctx_rank_up_top10');
  return now < old ? cue('ctx_rank_up') : cue('ctx_rank_down');
}

export function selectBusiness(s: BusinessFacts | null | undefined): ContextCueId | null {
  if (!s || !isReady(s)) return null;
  if (nonempty(s.overdueWorkIds)) return cue('ctx_admin_work_overdue');
  if (nonempty(s.shortLowProgressWorkIds)) return cue('ctx_admin_short_low_progress');
  if (nonempty(s.readyToFinishWorkIds)) return cue('ctx_admin_ready_to_finish');
  if (nonempty(s.stalledWorkIds)) return cue('ctx_admin_work_stalled');
  if (nonempty(s.declinedWorkIds) && nonempty(s.unassignedDriverIds)) return cue('ctx_admin_declined_unassigned');
  if (nonempty(s.previouslyAlertedWorkIds) && Array.isArray(s.currentAlertWorkIds) && s.currentAlertWorkIds.length === 0 &&
      Array.isArray(s.completedWorkIds) && (s.previouslyAlertedWorkIds as string[]).every(id => (s.completedWorkIds as string[]).includes(id))) return cue('ctx_admin_previous_risks_resolved');
  if (s.deltaReferenceValid === true && s.newCompletedWorkIds?.length === 1 && s.newPartnerOfferIds?.length === 1) return cue('ctx_admin_since_completed_partner');
  if (s.deltaReferenceValid === true && nonempty(s.newProgressWorkIds) && nonempty(s.shortDeadlineWorkIds)) return cue('ctx_admin_since_progress_short');
  if (nonempty(s.payableEntryIds)) return cue('ctx_wallet_payable_pending');
  if (nonempty(s.pendingPartnerOfferIds)) return cue('ctx_partner_offer_pending');
  if (nonempty(s.pendingCandidateIds)) return cue('ctx_rh_candidates_pending');
  if (nonempty(s.unassignedDriverIds)) return cue('ctx_admin_drivers_without_work');
  if (Number.isInteger(s.activeWorkCount) && (s.activeWorkCount as number) > 0 && Number.isInteger(s.finalPhaseWorkCount) &&
      (s.finalPhaseWorkCount as number) <= (s.activeWorkCount as number) && (s.finalPhaseWorkCount as number) > (s.activeWorkCount as number) / 2) return cue('ctx_admin_majority_final');
  if (s.activeWorkCount === 0 && s.explicitSummary === true) return cue('ctx_admin_no_active_work');
  return null;
}

export const MILESTONES = [25, 50, 75, 90] as const;
/** Maior marco novo: um salto de 20% para 80% anuncia só o de 75%; marcos já anunciados e correções para baixo não contam. */
export function highestNewMilestone(previous: number | null | undefined, current: number | null | undefined, announced: readonly number[] = []): number | null {
  if (!finite(previous) || !finite(current) || previous < 0 || previous > 100 || current <= previous || current > 100) return null;
  const crossed = MILESTONES.filter(n => previous < n && current >= n && !announced.includes(n));
  return crossed.length ? crossed[crossed.length - 1] : null;
}
