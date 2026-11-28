/** Read-only observations from existing subscriptions/ACKs. Never fetches data. */
export const VOICE_OBSERVATION_EVENT = 'nvu:voice-observation-v2';
export type VoiceObservation = {
  kind: 'jobs' | 'partnerships' | 'payments' | 'candidates' | 'offers' | 'trip-ack' | 'trip-failed' | 'ranking';
  userId: string; companyId: string; role?: 'admin' | 'driver';
  channel?: string; rows: Record<string, any>[]; at: number;
};
export function emitVoiceObservation(value: Omit<VoiceObservation, 'at'>): void {
  try {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(VOICE_OBSERVATION_EVENT,
      { detail: { ...value, at: Date.now() } }));
  } catch { /* Optional audio cannot affect the transaction or subscription. */ }
}

/** Posição OFICIAL do sujeito (motorista ou empresa) já calculada pela tela de ranking/perfil: o assistente nunca recalcula a classificação. */
export type RankingObservation = {
  subjectKind: 'driver' | 'company'; subjectId: string; rankingType: string; periodId: string; simulatorKey: string;
  /** null = o sujeito não aparece nesta classificação (consulta já completa). */ position: number | null; total: number; score: number | null;
  /** Fontes comparativas completas, sem dados antigos ou parciais. */ complete: boolean; final: boolean; periodLabel?: string; typeLabel?: string;
};
export function emitRankingObservation(userId: string, observation: RankingObservation): void {
  if (!userId || !observation.subjectId) return;
  emitVoiceObservation({ kind: 'ranking', userId, companyId: '', rows: [{ ...observation, id: `${observation.subjectKind}:${observation.subjectId}:${observation.rankingType}:${observation.periodId}` }] });
}
