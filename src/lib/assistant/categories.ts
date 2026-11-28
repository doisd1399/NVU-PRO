/**
 * Categorias que a pessoa pode ligar/desligar no assistente (só afetam o que é FALADO; a tela "Situação agora" mostra tudo).
 * Frases de conclusão, saudações e o estado geral do boletim não pertencem a nenhuma categoria: nunca são silenciadas por aqui.
 */
export type VoiceCategory = 'deadline' | 'stalled' | 'hr' | 'payments' | 'ranking' | 'achievements';
export const VOICE_CATEGORIES: readonly VoiceCategory[] = ['deadline', 'stalled', 'hr', 'payments', 'ranking', 'achievements'];
export const CATEGORY_LABEL: Readonly<Record<VoiceCategory, { title: string; hint: string }>> = {
  deadline: { title: 'Prazos', hint: 'Prazo próximo, vencido e trabalho pronto para finalizar' },
  stalled: { title: 'Parado', hint: 'Trabalho sem avanço e motoristas sem trabalho' },
  hr: { title: 'RH', hint: 'Candidaturas aguardando análise' },
  payments: { title: 'Parcerias e pagamentos', hint: 'Propostas e pagamentos pendentes' },
  ranking: { title: 'Ranking', hint: 'Subidas, quedas e liderança' },
  achievements: { title: 'Conquistas', hint: 'Aviso quando você desbloqueia uma conquista' },
};
/** Cada papel vê só os contextos que existem para ele, com o texto do seu dia a dia. */
export const CATEGORIES_BY_ROLE: Readonly<Record<'admin' | 'driver', readonly { id: VoiceCategory; title: string; hint: string; example: string }[]>> = {
  admin: [
    { id: 'deadline', title: 'Prazos', hint: 'Prazo vencido, prazo curto e trabalho pronto para finalizar', example: 'Ex.: "Há trabalho com prazo vencido na empresa."' },
    { id: 'stalled', title: 'Trabalho parado', hint: 'Trabalho sem avanço e motoristas sem trabalho designado', example: 'Ex.: "Há trabalho sem novos avanços registrados."' },
    { id: 'hr', title: 'RH', hint: 'Candidaturas aguardando análise', example: 'Ex.: "Há candidaturas aguardando sua análise no RH."' },
    { id: 'payments', title: 'Parcerias e pagamentos', hint: 'Propostas de parceria e acertos pendentes', example: 'Ex.: "Há proposta de parceria aguardando sua resposta."' },
    { id: 'ranking', title: 'Ranking', hint: 'Subidas, quedas e liderança da empresa', example: 'Ex.: "Sua empresa subiu no ranking deste período."' },
    { id: 'achievements', title: 'Conquistas', hint: 'Aviso quando a empresa desbloqueia uma conquista', example: 'Ex.: "Confira, você desbloqueou uma nova conquista."' },
  ],
  driver: [
    { id: 'deadline', title: 'Prazos', hint: 'Prazo curto ou vencido e meta pronta para finalizar', example: 'Ex.: "O prazo da sua operação está curto."' },
    { id: 'stalled', title: 'Trabalho parado', hint: 'Aviso quando a operação fica sem avanço', example: 'Ex.: "Sua operação permanece sem novos avanços registrados."' },
    { id: 'payments', title: 'Pagamentos', hint: 'Pagamento do trabalho pendente ou registrado', example: 'Ex.: "O pagamento deste trabalho ainda está pendente."' },
    { id: 'ranking', title: 'Ranking', hint: 'Subidas, quedas e posição no ranking', example: 'Ex.: "Você subiu no ranking deste período."' },
    { id: 'achievements', title: 'Conquistas', hint: 'Aviso quando você desbloqueia uma conquista', example: 'Ex.: "Confira, você desbloqueou uma nova conquista."' },
  ],
};
export type VoiceCategories = Record<VoiceCategory, boolean>;
export const ALL_CATEGORIES_ON: Readonly<VoiceCategories> = { deadline: true, stalled: true, hr: true, payments: true, ranking: true, achievements: true };
export const normalizeCategories = (value: unknown): VoiceCategories => {
  const raw = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return { deadline: raw.deadline !== false, stalled: raw.stalled !== false, hr: raw.hr !== false, payments: raw.payments !== false, ranking: raw.ranking !== false, achievements: raw.achievements !== false };
};

/** Categoria de uma frase do assistente (null = sempre permitida). */
export function categoryOfCue(cue: string): VoiceCategory | null {
  // Conclusões (inclusive as combinadas com pagamento ou ranking), saudações e estado geral nunca são silenciados.
  if (/^ctx_driver_(result_|done_|completed_)/.test(cue) || /^ctx_admin_status_/.test(cue) || /^ctx_driver_status_/.test(cue)) return null;
  if (/^ctx_rank_/.test(cue)) return 'ranking';
  if (cue === 'ctx_achievement_unlocked') return 'achievements';
  if (/^ctx_rh_|next_candidates/.test(cue)) return 'hr';
  if (/^ctx_wallet_|^ctx_partner_|next_proposals|next_payments/.test(cue)) return 'payments';
  if (/stalled|resumed|nudge|without_work|next_assign|declined_unassigned|waiting_start/.test(cue)) return 'stalled';
  if (/deadline|overdue|short_low_progress|ready_to_finish|next_finish|time_ahead|half_time|underhalf|nearfinish|risk_late/.test(cue)) return 'deadline';
  return null;
}
