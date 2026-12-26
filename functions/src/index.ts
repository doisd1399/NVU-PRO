export { syncUserPublicProfile, readPrivateUserProfiles } from "./userProfiles";
import * as functions from "firebase-functions/v1";
import * as admin from "./firebaseAdmin";
import { createPushDispatcher } from "./pushDispatch";
export { registerPushDevice, revokePushDevice } from "./pushDevices";
import { buildCanonicalProductionAudit } from "./canonicalProductionAudit";
import { requireActiveSenior } from "./seniorAccountCommands";
import { approveFleetMemberCore } from "./fleetMembership";
import { CALLABLE_REGIONS } from "./callableRegions";
export { manageFleetMembership } from "./fleetMembership";
export { manageCompanyGroup } from "./companyGroups";
export { ensureCompanyAccess, syncCompanyAccessOnMembershipWrite, syncCompanyPublicProfile, syncCompanyAccessOnUserWrite } from "./companyAccess";
export { notifySeniorsOnCompanyCreated } from "./companyRegistrationNotice";
export { classifyRemainingDebt } from "./remainingDebtClassifier";
export { noticeManagersOnRecruitmentApplication, noticeManagersOnJoinRequest, noticeManagersOnJobDemand } from "./managerNotices";
export { manageOperationalGoal } from "./operationalGoals";

if (admin.apps.length === 0) admin.initializeApp();

const db = admin.firestore();

/** Read-only production audit. No document writes are performed by this callable. */
export const auditCanonicalProductionData = functions.region("us-central1").https.onCall(
  async (_input: unknown, context) => {
    await requireActiveSenior(context);
    const [jobs, trips, claims] = await Promise.all([
      db.collection("trabalhos").get(),
      db.collection("historico_viagens").get(),
      db.collection("trip_operation_slots").get(),
    ]);
    return buildCanonicalProductionAudit({
      operations: jobs.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
      trips: trips.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
      claims: claims.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
    });
  },
);

function readEnabledFlag(value: unknown, defaultValue = true) {
  if (typeof value !== "string" || !value.trim()) return defaultValue;
  const normalized = value.trim().toLowerCase();
  if (["false", "0", "off", "no"].includes(normalized)) return false;
  if (["true", "1", "on", "yes"].includes(normalized)) return true;
  return defaultValue;
}

// Compatibilidade ativada por padrão. A Function só deve ser removida depois
// que nenhum cliente ou regra ainda gravar na coleção `notificacoes`.
const LEGACY_NOTIFICATION_PUSH_ENABLED = readEnabledFlag(
  process.env.ENABLE_LEGACY_NOTIFICATION_PUSH,
);

const sendNotificationDocumentPush = createPushDispatcher(db, message => admin.messaging().sendEachForMulticast(message));
export const pushOnNotificationCreated = functions.runWith({failurePolicy:true}).firestore
  .document("notifications/{notificationId}").onCreate(async(snapshot,context)=>{
    // Avisos de chat têm um aviso por conversa, atualizado a cada mensagem: o push sai por mensagem (gatilho abaixo), não aqui.
    if(snapshot.get('pushManaged')===true)return;
    await sendNotificationDocumentPush('notifications',context.params.notificationId,snapshot.data());
  });
/** Cada mensagem nova do chat gera um push para cada destinatário (o aviso no app é um só por conversa). */
export const pushOnChatMessageCreated = functions.runWith({failurePolicy:true}).firestore
  .document("chat_threads/{threadId}/messages/{messageId}").onCreate(async(snapshot,context)=>{
    const message=snapshot.data()||{},list=Array.isArray(message.notify)?message.notify:[];
    const preview=String(message.text||'').replace(/\s+/g,' ').trim().slice(0,160),title=`Mensagem de ${String(message.senderName||'Nova mensagem')}`;
    if(!preview)return;
    const {threadId,messageId}=context.params;
    for(const target of list.slice(0,21)){
      const userId=String(target?.uid||'');if(!userId)continue;
      await sendNotificationDocumentPush('notifications',`CHAT_${threadId}_${userId}`,{userId,title,message:preview,type:'CHAT_MESSAGE',companyId:String(target?.companyId||''),targetProfile:String(target?.targetProfile||'driver'),
        dedupeKey:`CHAT_MSG_${messageId}_${userId}`,metadata:{threadId},pushTag:`chat_${threadId}`});
    }
  });
export const pushOnLegacyNotificationCreated = functions.runWith({failurePolicy:true}).firestore
  .document("notificacoes/{notificationId}").onCreate(async(snapshot,context)=>{
    if(!LEGACY_NOTIFICATION_PUSH_ENABLED)return;
    await sendNotificationDocumentPush('notificacoes',context.params.notificationId,snapshot.data());
  });

export const sendPushNotification = functions.https.onCall(async (_data, context) => {
  if (!context.auth) {
    throw new functions.https.HttpsError(
      "unauthenticated",
      "O usuário precisa estar autenticado para enviar notificações.",
    );
  }

  // Compatibilidade com versões antigas do cliente: a função continua
  // existente, mas não dispara FCM. Toda notificação deve nascer em
  // notifications/notificacoes e passar pelo gatilho idempotente acima.
  console.warn(
    "[NVU PUSH] sendPushNotification é legado; envio direto ignorado para evitar duplicação.",
  );
  return {
    success: true,
    skipped: true,
    reason: "notification_documents_are_canonical",
  };
});

/**
 * Repara de forma idempotente o vínculo de uma inscrição já aprovada.
 */
export const repairApprovedMembership = functions.region(...CALLABLE_REGIONS).https.onCall(async (data, context) =>
  approveFleetMemberCore(db, context, { applicationId: String(data?.applicationId || ""), repair: true }));

export {
  generateNvuNewsBackfill,
  generateNvuNewsScheduled,
  generateNvuNewsMonthlyScheduled,
  updateNvuNewsClassificationsOnRankingAggregateWrite,
  updateNvuNewsClassificationsOnClosedTripWrite,
  updateNvuNewsClassificationsOnCompanyWrite,
  updateNvuNewsClassificationsOnSimulatorWrite,
} from "./nvuNewsBackfill";
export {
  publishCompanyApprovalNews,
  publishCompanyApprovalNewsOnCompanyCreate,
  publishCompanyApprovalNewsOnOwnerProfileWrite,
  publishCompanyApprovalNewsOnSimulatorWrite,
  syncCompanyApprovalNews,
} from "./companyApprovalNews";
export {
  ensureRankingAggregates,
  getSeniorMonthlyMetrics,
  updateRankingAggregatesOnTripWrite,
  updateRankingAggregatesOnCompanyWrite,
  updateRankingAggregatesOnSimulatorWrite,
} from "./rankingAggregates";
export {
  auditUserStorageImagesOnUpdate,
  auditCompanyStorageImagesOnUpdate,
  auditUserStorageImagesOnDelete,
  auditCompanyStorageImagesOnDelete,
} from "./storageCleanupAudit";
export { authenticateSeniorAccess } from "./seniorAccess";
export {
  approveDriverRequest,
  rejectDriverRequest,
  approveRecruitmentApplication,
  rejectRecruitmentApplication,
} from "./adminOperations";


export { registerGtoTrip } from "./gtoTrips";

export { syncGtoTripState } from "./gtoState";

export { repairInvalidGtoPrintProgress } from "./repairInvalidGtoPrintProgress";
export { registerGtoProReceipt } from "./registerGtoProReceipt";
export { listProIntegrityReviews, decideProIntegrityReview } from "./proIntegrityReviewCommands";
export { registerCanonicalSimpleTrip } from "./registerCanonicalSimpleTrip";
export { reconcileOperationTrips } from "./reconcileOperationTrips";
export { completeCanonicalOperation } from "./completeCanonicalOperation";
export { operationalCommand, prepareCompanyOperationalCommands, notifyOperationalAssignment } from "./operationalCommands";
export { finalizeCanonicalOperation } from "./finalizeCanonicalOperation";
export {
  ensureRankingParticipantOperations,
  syncRankingParticipantOperations,
  syncRankingVehicleChange,
} from "./rankingParticipantOperations";

export { reconcileOperationProjectionOnTripWrite } from "./reconcileOperationProjectionOnTripWrite";
export { recordAssistantJournal } from "./assistantEvents";
export { closeRewardOnJobCancel } from "./rewardJobCancel";

export { canonicalizeHistoricalTrip, historicalSchemaContractTable } from "./historicalTripCanonicalizer";

export { reconstructOperationHistoricalState, simulateNextTrip, simulateReplay, simulateOfflineQueue } from "./operationHistoricalReconstructor";

export { intelligencePlanCompleted } from "./intelligenceTrigger";
export { getOperationalQueues, configureOperationalQueues, refreshOperationalQueueContract, refreshOperationalQueueFolder, refreshOperationalQueueVehicle, refreshOperationalQueueTrailer } from "./operationalQueues";

// Officially recovered senior administration callables (read-only source recovery).
export { removeDriverFromFleetSenior, suspendSeniorAccount, reactivateSeniorAccount, recoverSeniorBlockedAccount, deleteSeniorProfile, reverseSeniorSuspension, endSeniorOperationalSuspension, listSeniorSuspendedMembers } from "./seniorEmployeeActions";
export { stampTripMetricAtOnWrite, backfillTripMetricAt } from "./tripMetricStamp";
export { previewSeniorMemberTripRemoval, removeAllMemberTripsSenior, listSeniorTripRemovalAudits, previewSeniorTripRestore, restoreSeniorMemberTrips } from "./seniorTripRemoval";
export { restoreSeniorMemberAccess } from "./seniorMembershipRecovery";
export { updateWorkModeAvailability } from "./workModeAvailability";

export { processSeniorAccountCommand, recoverSeniorAccountCommands } from "./seniorAccountCommands";

export { deleteCompanyCanonical, processCompanyDeletion, recoverCompanyDeletions } from "./companyDeletion";

export { getRankingStanding } from "./rankingStanding";
export { nudgeDriverAboutWork } from "./driverNudge";
export { sendChatMessage } from "./chat";
export { createPartnershipOffer, respondPartnershipOffer, cancelPartnershipOffer, designatePartnershipDriver, settlePartnershipPayment, setPartnershipPix, setCompanyPartnershipPix, hidePartnership, syncPartnershipFromJob, syncPartnershipTrips } from "./partnerships";
export { getCompetitiveProfile, setCompetitiveFavorites, createCompetitionChallenge, joinCompetitionRoom, listCompetitionRooms, respondCompetitionChallenge, authorizeCompetitionRepresentation, proposeCompetitionChange, respondCompetitionProposal, confirmCompetitionPresence, cancelCompetitionChallenge, contestCompetitionResult, resolveCompetitionContest, homologateCompetition, saveCompetitionSettings, saveCompetitionEvent, publishCompetitionEvent, cancelCompetitionEvent, joinCompetitionEvent, leaveCompetitionEvent, createCompetitionPassOrder, buyCompetitionPassesWithWallet, confirmCompetitionPassOrderSandbox, declareCompetitionPassOrderPaid, confirmCompetitionPassOrderPix, cancelCompetitionPassOrder, saveCompetitionPixReceiver, requestCompetitionPassRefund, requestCompetitionPayout, settleCompetitionPayout, getCompetitionMoneyConfig, saveCompetitionMoneySettings, createCompetitionPayment, confirmCompetitionPaymentSandbox, submitCompetitionPaymentProof, reviewCompetitionPayment, cancelCompetitionPayment, refundCompetitionPayment, syncCompetitionProgress, competitionOnTripWrite, competitionTick } from "./competitions";
export { createRewardCampaign, respondRewardOffer, cancelRewardCampaign, updateRewardCampaign, hideRewardCampaign, syncRewardTrips, rewardDeadlineTick } from "./rewards";
export { setRewardPayDay, setRewardPix, generateRewardPayroll, rewardPayDayTick, markRewardPaid, confirmRewardReceived, contestRewardPayment, cancelRewardPayment } from "./rewardPayments";
export { updateAchievementsOnTripWrite, updateAchievementsOnJobWrite, achievementRankingTick, rebuildAchievementsCallable } from "./achievements";

export { searchArenaBetaTargets, listArenaBetaPasses, grantArenaBetaPass, revokeArenaBetaPass } from "./arenaBetaAccess";
