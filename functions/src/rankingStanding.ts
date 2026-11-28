import * as functions from "firebase-functions/v1";
import * as admin from "./firebaseAdmin";
import { CALLABLE_REGIONS, isWarmPing } from "./callableRegions";
import { requireCompanyManager } from "./companyAccess";
import { readCurrentRankingAggregate } from "./rankingAggregates";
import { aggregateAgeMs, computeStanding, type StandingSubjectKind } from "./rankingStandingPolicy";

/**
 * Resumo da POSIÇÃO do próprio participante no agregado oficial do período atual, para o assistente de voz saber onde o
 * usuário está sem que a tela de Ranking esteja aberta.
 *
 * - Somente leitura: 1 leitura de documento (+ catálogo de simuladores em cache). Nunca reconstrói o agregado.
 * - Só devolve a posição de QUEM PEDIU: motorista → a própria; empresa → só para quem administra aquela empresa.
 *   Nunca devolve nomes, valores nem a lista de participantes.
 * - Agregado velho (>6 h) ou sem carimbo vira "stale": o assistente fica em silêncio sobre ranking em vez de afirmar algo antigo.
 */
export const getRankingStanding = functions.region(...CALLABLE_REGIONS).https.onCall(async (raw, context) => {
  if (isWarmPing(raw)) return { success: true, warm: true };
  const uid = context.auth?.uid;
  if (!uid) throw new functions.https.HttpsError("unauthenticated", "Faça login para continuar.");
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const simulatorId = typeof input.simulatorId === "string" ? input.simulatorId.trim() : "";
  const periodType = input.periodType === "mes" ? "mes" : input.periodType === "semana" || input.periodType === undefined ? "semana" : "";
  const kind: StandingSubjectKind | "" = input.subject === "company" ? "company" : input.subject === "driver" ? "driver" : "";
  const companyId = typeof input.companyId === "string" ? input.companyId.trim() : "";
  if (!simulatorId || simulatorId.length > 120 || !periodType || !kind || (kind === "company" && (!companyId || companyId.length > 180))) {
    throw new functions.https.HttpsError("invalid-argument", "Simulador, período e tipo de ranking válidos são obrigatórios.");
  }
  const db = admin.firestore();
  if (kind === "company") await db.runTransaction(tx => requireCompanyManager(db, tx, context, companyId));

  const current = await readCurrentRankingAggregate(simulatorId, periodType);
  if (!current) return { success: true, status: "unsupported", simulatorId, periodType, subject: kind, position: null, total: 0, ranked: false };
  const age = aggregateAgeMs(Date.now(), ...current.stampsMs);
  const standing = computeStanding(current.doc, kind, kind === "company" ? companyId : uid, age);
  return {
    success: true, simulatorId: current.simulatorId, periodType, periodKey: current.periodKey, subject: kind,
    ...standing, ageMs: age,
  };
});
