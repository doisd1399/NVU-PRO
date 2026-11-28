import { auth, functions } from "../lib/firebase";
import { httpsCallable } from "../lib/regionalCallable";
import { emitRankingObservation } from "../lib/voiceEventSource";
import { observationFromStanding, type RankingStandingResponse, type StandingRequest } from "../lib/rankingStanding";

/**
 * Lê UMA vez o resumo de posição no servidor e o entrega ao assistente de voz como observação. Sem assinatura, sem reconstruir
 * ranking, sem tela. Qualquer falha (offline, sem agregado atual, agregado velho) = o assistente simplesmente não fala de ranking.
 */
export const rankingStandingService = {
  async readOnce(request: Omit<StandingRequest, "userId">): Promise<boolean> {
    const userId = auth.currentUser?.uid;
    if (!userId || !request.simulatorKey || (request.subject === "company" && !request.companyId)) return false;
    try {
      const result = await httpsCallable<Record<string, unknown>, RankingStandingResponse>(functions, "getRankingStanding", { timeout: 15_000 })({
        simulatorId: request.simulatorKey, subject: request.subject, periodType: request.periodType, ...(request.subject === "company" ? { companyId: request.companyId } : {}),
      });
      // A conta pode ter trocado durante a chamada: nunca entregar a posição de outra conta.
      if (auth.currentUser?.uid !== userId) return false;
      const observation = observationFromStanding(result.data, { ...request, userId });
      if (!observation) return false;
      emitRankingObservation(userId, observation);
      return true;
    } catch { return false; }
  },
};
