/**
 * Competições — ponto de entrada do servidor: callables (todas passam por aqui), gatilho de viagens e rotina agendada.
 * A lógica vive em competitionsCore/Progress/Events/Finance (testadas com banco simulado); aqui só há a ligação com o Firebase e com o ranking.
 * Callables seguem o padrão do projeto: duas regiões, resposta ao "aquecimento" antes de qualquer autorização.
 */
import * as functions from "firebase-functions/v1";
import * as admin from "./firebaseAdmin";
import { CALLABLE_REGIONS, isWarmPing } from "./callableRegions";
import { requireArenaBetaAccess } from "./arenaBetaAccess";
import { COMPETITIONS, COMPETITION_PROGRESS, PRE_START, eventTimeMs } from "./competitionPolicy";
import { liveEnvWith, type Context, type Data, type DB, type Env, type Ports } from "./competitionShared";
import {
  advanceCompetition, authorizeRepresentation, cancelCompetition, confirmPresence, createChallenge, getCompetitiveProfile as readProfile, joinChallengeRoom, listChallengeRooms, proposeChange, respondToChallenge, respondToProposal, setFavorites,
} from "./competitionsCore";
import { applyTripWrite, closeCompetition, contestResult, homologate, moveToReview, resolveContest, syncProgress } from "./competitionProgress";
import { cancelOfficialEvent, joinEvent, leaveEvent, publishOfficialEvent, saveCompetitionSettings as saveSettings, saveOfficialEvent } from "./competitionEvents";
import { buyPassesWithWallet, cancelPassOrder, confirmPixPassOrder, confirmSandboxPassOrder, createPassOrder, declarePassOrderPaid, requestPassRefund, requestPayout, savePixReceiver, settlePayout } from "./competitionFinance";
import {
  cancelCompetitionPayment as cancelPayment, confirmCompetitionPaymentSandbox as confirmPaymentSandbox, createCompetitionPayment as createPayment, getMoneyConfig, refundCompetitionPayment as refundPayment,
  reviewCompetitionPayment as reviewPayment, saveMoneySettings, submitCompetitionPaymentProof as submitPaymentProof,
} from "./competitionMoneyOps";
import { isValidCompletedTrip, loadSimulatorCatalog, resolveSimulatorFromRecords } from "./rankingAggregates";
import { fail, id, text } from "./operationalCommandPolicy";
import { isTripMetricStampOnlyChange } from "./tripMetricDate";

const toMs = (value: any): number | null => {
  try { const n = typeof value?.toMillis === "function" ? value.toMillis() : typeof value?.seconds === "number" ? value.seconds * 1000 : typeof value === "number" ? value : Date.parse(String(value ?? "")); return Number.isFinite(n) && n > 0 ? n : null; } catch { return null; }
};
const AWAITING = new Set(["server_received", "validation_pending", "pending_validation", "syncing", "pending_sync", "uploading"]);

/** Regras do ranking aplicadas às viagens: confirmada pelo servidor, concluída, não cancelada. O horário é o do evento, nunca o de envio. */
export const productionPorts: Ports = {
  tripIsValid(trip: Data) { return isValidCompletedTrip(trip); },
  tripEventMs(trip: Data) {
    // Âncora: o horário gravado pelo servidor (serverValidatedAt, imutável pelas regras); completedAt só para viagens antigas sem ele.
    return eventTimeMs(toMs(trip.serverValidatedAt) ?? toMs(trip.completedAt), toMs(trip.completedAtLocal), toMs(trip.dataFechamento), toMs(trip.date), toMs(trip.dataLancamento));
  },
  tripAwaiting(trip: Data) {
    if (trip.deleted === true || trip.softDeleted === true || trip.cancelado === true) return false;
    return [trip.recordStatus, trip.status, trip.offlineSyncStatus, trip.syncStatus, trip.validationStatus].some(v => AWAITING.has(text(v).toLowerCase()));
  },
  async simulatorOfCompany(company: Data) { return resolveSimulatorFromRecords({}, company, await loadSimulatorCatalog()); },
  async simulatorOfTrip(trip: Data, company: Data | undefined) { return resolveSimulatorFromRecords(trip, company, await loadSimulatorCatalog()); },
};
const liveEnv = (): Env => liveEnvWith(Date.now(), admin.firestore.FieldValue.serverTimestamp(), productionPorts);

type Handler = (db: DB, context: Context, input: unknown, env: Env) => Promise<unknown>;
const call = (handler: Handler) => async (raw: unknown, context: Context) => {
  if (isWarmPing(raw)) return { success: true, warm: true };
  await requireArenaBetaAccess(admin.firestore(), context, raw);
  return handler(admin.firestore(), context, raw, liveEnv());
};
/** Depois de uma ação que pode mudar o relógio da competição (presença, aceite), confere se já é hora de começar/encerrar. */
const thenAdvance = (handler: Handler): Handler => async (db, context, input, env) => {
  const result = await handler(db, context, input, env);
  const competitionId = text((input as Data | undefined)?.competitionId);
  if (competitionId) { try { await advanceCompetition(db, competitionId, env); } catch (error) { functions.logger.warn("competition advance", { competitionId, error: (error as Error).message }); } }
  return result;
};

// ───────────────────────── Callables ─────────────────────────
export const getCompetitiveProfile = functions.region(...CALLABLE_REGIONS).https.onCall(call(readProfile));
export const setCompetitiveFavorites = functions.region(...CALLABLE_REGIONS).https.onCall(call(setFavorites));
export const createCompetitionChallenge = functions.region(...CALLABLE_REGIONS).https.onCall(call(createChallenge));
export const joinCompetitionRoom = functions.region(...CALLABLE_REGIONS).https.onCall(call(thenAdvance(joinChallengeRoom)));
export const listCompetitionRooms = functions.region(...CALLABLE_REGIONS).https.onCall(call(listChallengeRooms));
export const respondCompetitionChallenge = functions.region(...CALLABLE_REGIONS).https.onCall(call(thenAdvance(respondToChallenge)));
export const authorizeCompetitionRepresentation = functions.region(...CALLABLE_REGIONS).https.onCall(call(thenAdvance(authorizeRepresentation)));
export const proposeCompetitionChange = functions.region(...CALLABLE_REGIONS).https.onCall(call(proposeChange));
export const respondCompetitionProposal = functions.region(...CALLABLE_REGIONS).https.onCall(call(thenAdvance(respondToProposal)));
export const confirmCompetitionPresence = functions.region(...CALLABLE_REGIONS).https.onCall(call(thenAdvance(confirmPresence)));
export const cancelCompetitionChallenge = functions.region(...CALLABLE_REGIONS).https.onCall(call((db, context, input, env) => cancelCompetition(db, context, input, env)));
export const contestCompetitionResult = functions.region(...CALLABLE_REGIONS).https.onCall(call(contestResult));
export const resolveCompetitionContest = functions.region(...CALLABLE_REGIONS).https.onCall(call(resolveContest));
export const homologateCompetition = functions.region(...CALLABLE_REGIONS).https.onCall(call(homologate));
export const saveCompetitionSettings = functions.region(...CALLABLE_REGIONS).https.onCall(call(saveSettings));
export const saveCompetitionEvent = functions.region(...CALLABLE_REGIONS).https.onCall(call(saveOfficialEvent));
export const publishCompetitionEvent = functions.region(...CALLABLE_REGIONS).https.onCall(call(publishOfficialEvent));
export const cancelCompetitionEvent = functions.region(...CALLABLE_REGIONS).https.onCall(call(cancelOfficialEvent));
export const joinCompetitionEvent = functions.region(...CALLABLE_REGIONS).https.onCall(call(joinEvent));
export const leaveCompetitionEvent = functions.region(...CALLABLE_REGIONS).https.onCall(call(leaveEvent));
export const createCompetitionPassOrder = functions.region(...CALLABLE_REGIONS).https.onCall(call(createPassOrder));
export const buyCompetitionPassesWithWallet = functions.region(...CALLABLE_REGIONS).https.onCall(call(buyPassesWithWallet));
export const confirmCompetitionPassOrderSandbox = functions.region(...CALLABLE_REGIONS).https.onCall(call(confirmSandboxPassOrder));
export const declareCompetitionPassOrderPaid = functions.region(...CALLABLE_REGIONS).https.onCall(call(declarePassOrderPaid));
export const confirmCompetitionPassOrderPix = functions.region(...CALLABLE_REGIONS).https.onCall(call(confirmPixPassOrder));
export const cancelCompetitionPassOrder = functions.region(...CALLABLE_REGIONS).https.onCall(call(cancelPassOrder));
export const saveCompetitionPixReceiver = functions.region(...CALLABLE_REGIONS).https.onCall(call(savePixReceiver));
export const requestCompetitionPassRefund = functions.region(...CALLABLE_REGIONS).https.onCall(call(requestPassRefund));
export const requestCompetitionPayout = functions.region(...CALLABLE_REGIONS).https.onCall(call(requestPayout));
export const settleCompetitionPayout = functions.region(...CALLABLE_REGIONS).https.onCall(call(settlePayout));
// Dinheiro da Arena (desafios e eventos com valor): parâmetros, pagamento por Pix com comprovante / carteira, conferência pela organização.
export const getCompetitionMoneyConfig = functions.region(...CALLABLE_REGIONS).https.onCall(call(getMoneyConfig));
export const saveCompetitionMoneySettings = functions.region(...CALLABLE_REGIONS).https.onCall(call(saveMoneySettings));
export const createCompetitionPayment = functions.region(...CALLABLE_REGIONS).https.onCall(call(createPayment));
export const confirmCompetitionPaymentSandbox = functions.region(...CALLABLE_REGIONS).https.onCall(call(confirmPaymentSandbox));
export const submitCompetitionPaymentProof = functions.region(...CALLABLE_REGIONS).https.onCall(call(submitPaymentProof));
export const reviewCompetitionPayment = functions.region(...CALLABLE_REGIONS).https.onCall(call(reviewPayment));
export const cancelCompetitionPayment = functions.region(...CALLABLE_REGIONS).https.onCall(call(cancelPayment));
export const refundCompetitionPayment = functions.region(...CALLABLE_REGIONS).https.onCall(call(refundPayment));

/** Recontagem a pedido de um participante (no máximo uma a cada 30 s por competição). */
export const syncCompetitionProgress = functions.region(...CALLABLE_REGIONS).https.onCall(call(async (db, context, input, env) => {
  const uid = context.auth?.uid; if (!uid) fail("unauthenticated", "Faça login para continuar.");
  const competitionId = id((input as Data | undefined)?.competitionId, "Competição");
  const comp = (await db.collection(COMPETITIONS).doc(competitionId).get()).data();
  if (!comp || !comp.members?.[uid as string]) fail("permission-denied", "Você não participa desta competição.");
  const ref = db.collection(COMPETITION_PROGRESS).doc(competitionId), before = (await ref.get()).data();
  if (before && env.now - Number(before.scanAtMs || 0) < 30_000) return { success: true, throttled: true };
  const result = await syncProgress(db, env, competitionId);
  await ref.set({ scanAtMs: env.now }, { merge: true });
  return { success: true, throttled: false, ...result };
}));

// ───────────────────────── Gatilho de viagens e rotina agendada ─────────────────────────
/** Cada viagem gravada é julgada para as competições AO VIVO do motorista (uma consulta pequena; viagens sem relação não escrevem nada). */
export const competitionOnTripWrite = functions.region("us-central1").firestore
  .document("historico_viagens/{tripId}").onWrite(async (change, context) => {
    // A write that only stamped metricAt changes nothing this trigger reads.
    if (isTripMetricStampOnlyChange(change.before.exists ? change.before.data() : undefined, change.after.exists ? change.after.data() : undefined)) return;
    if (!change.after.exists) return;
    // A viagem em si já foi gravada: falha aqui não deve reentregar o evento em laço. O `competitionTick` e `syncCompetitionProgress` recompõem o progresso.
    try { await applyTripWrite(admin.firestore(), liveEnv(), context.params.tripId as string, change.after.data()); }
    catch (error) { functions.logger.error("competitionOnTripWrite", { tripId: context.params.tripId, error: (error as Error).message }); }
  });

/** A cada 5 minutos: expira convites, cancela por falta de presença, começa, encerra e passa à homologação. Idempotente. */
export const competitionTick = functions.runWith({ timeoutSeconds: 300 }).pubsub.schedule("every 5 minutes").onRun(async () => {
  const db = admin.firestore(), env = liveEnv(), run = async (label: string, work: () => Promise<unknown>) => { try { await work(); } catch (error) { functions.logger.error("competitionTick", { label, error: (error as Error).message }); } };
  for (const row of (await db.collection(COMPETITIONS).where("status", "in", [...PRE_START]).limit(500).get()).docs) await run(`advance:${row.id}`, () => advanceCompetition(db, row.id, env));
  for (const row of (await db.collection(COMPETITIONS).where("status", "==", "live").where("endsAtMs", "<=", env.now).limit(100).get()).docs) await run(`close:${row.id}`, () => closeCompetition(db, env, row.id));
  for (const row of (await db.collection(COMPETITIONS).where("status", "==", "preliminary").where("result.contestUntilMs", "<=", env.now).limit(100).get()).docs) await run(`review:${row.id}`, () => moveToReview(db, env, row.id));
});
