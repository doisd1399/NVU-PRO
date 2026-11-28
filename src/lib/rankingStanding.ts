import type { RankingObservation } from "./voiceEventSource";

/**
 * Resumo da posição vindo do servidor (callable `getRankingStanding`) → observação para o assistente de voz.
 *
 * O servidor devolve só a posição de quem pediu, calculada no agregado oficial do período atual. A tela de Ranking continua sendo
 * a fonte exata (refiltra com empresas e nomes ao vivo); por isso estas observações têm `rankingType` próprio ("srv:"): nunca são
 * comparadas com as da tela (um "subiu/caiu" só nasce de duas leituras da MESMA origem) e o texto da tela fala "resumo".
 */
export type RankingStandingResponse = {
  success?: boolean; status?: string; subject?: string; periodType?: string; periodKey?: string;
  position?: number | null; total?: number; ranked?: boolean; ageMs?: number | null;
};
export type StandingRequest = { subject: "driver" | "company"; userId: string; companyId: string; simulatorKey: string; periodType: "semana" | "mes" };

/** Só um resumo pronto e coerente com o que foi pedido vira observação; qualquer outra coisa deixa o assistente em silêncio. */
export function observationFromStanding(response: RankingStandingResponse | null | undefined, request: StandingRequest): RankingObservation | null {
  if (!response || response.success !== true || response.status !== "ready") return null;
  if (response.subject !== request.subject || response.periodType !== request.periodType || !response.periodKey) return null;
  const total = Number(response.total);
  if (!Number.isInteger(total) || total < 1) return null;
  const ranked = response.ranked === true && Number.isInteger(response.position) && Number(response.position) >= 1 && Number(response.position) <= total;
  const company = request.subject === "company";
  return {
    subjectKind: request.subject, subjectId: company ? request.companyId : request.userId, simulatorKey: request.simulatorKey,
    rankingType: company ? "srv:entre" : "srv:global", periodId: `${request.periodType}:${response.periodKey}`,
    position: ranked ? Number(response.position) : null, total, score: null, complete: true, final: true,
    periodLabel: request.periodType === "semana" ? "semana atual" : "mês atual",
    typeLabel: company ? "Entre empresas (resumo)" : "Global de motoristas (resumo)",
  };
}
