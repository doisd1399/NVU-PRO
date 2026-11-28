import * as functions from "firebase-functions/v1";
import * as admin from "./firebaseAdmin";
import { planRewardCleanup, writeRewardCleanup } from "./rewardMembershipCleanup";
import { REWARD_OFFERS } from "./rewardPolicy";

type Data = FirebaseFirestore.DocumentData;
type DB = FirebaseFirestore.Firestore;
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const OPEN_OFFER = ["pending", "accepted"];

/**
 * Trabalho designado por uma CAMPANHA de recompensa que a empresa cancela na Central (ou que sai da lista por outro caminho): a oferta
 * ligada a ele deixa de valer e a campanha que ficou sem nenhuma oferta aberta é encerrada junto — o motorista não fica com uma
 * campanha "ativa" de um trabalho que não existe mais, e a empresa não precisa encerrá-la à mão.
 * Campanha com outros motoristas ativos continua para eles (só a oferta deste motorista termina). Os pagamentos já gerados e os
 * ganhos já registrados não são tocados. Idempotente: oferta que já não está aberta (recusada, cancelada, encerrada) não é reescrita,
 * então os caminhos que já cancelam o trabalho (recusa do motorista, "encerrar campanha", remoção da frota) não geram efeito duplo.
 */
export async function closeRewardOffersOfJob(db: DB, jobId: string, companyId: string): Promise<{ offers: number; campaignsClosed: number; driverId: string; names: string[] }> {
  const none = { offers: 0, campaignsClosed: 0, driverId: "", names: [] as string[] };
  if (!jobId || !companyId) return none;
  const outcome = await db.runTransaction(async tx => {
    const rows = await tx.get(db.collection(REWARD_OFFERS).where("jobId", "==", jobId));
    const mine = rows.docs.filter(row => text(row.get("companyId")) === companyId);
    const first = mine.find(row => OPEN_OFFER.includes(text(row.get("status"))));
    if (!first) return null;
    const driverId = text(first.get("driverId"));
    const plan = await planRewardCleanup(tx, db, { docs: mine } as unknown as FirebaseFirestore.QuerySnapshot, driverId);
    if (!plan.offers.length) return null;
    writeRewardCleanup(tx, plan, "job_cancelled", "work_cancelled");
    return { driverId, names: plan.offers.map(offer => text(offer.get("contractName")) || text(offer.get("name"))).filter(Boolean),
      offers: plan.offers.length, campaignsClosed: plan.campaigns.filter(campaign => campaign.exists && campaign.remaining === 0 && text(campaign.data.status) === "active").length,
      campaignIds: plan.campaigns.map(campaign => campaign.ref.id) };
  });
  if (!outcome) return none;
  // O aviso ao motorista nunca desfaz o encerramento.
  try {
    const message = `A empresa cancelou o trabalho${outcome.names[0] ? ` ${outcome.names[0]}` : ""}. A campanha de pagamento ligada a ele foi encerrada.`;
    await db.collection("notifications").doc(`REWARD_JOB_CANCELLED_${jobId}_${outcome.driverId}`).set({ userId: outcome.driverId, companyId, targetProfile: "driver", type: "REWARD_JOB_CANCELLED", title: "Campanha encerrada",
      message, titulo: "Campanha encerrada", mensagem: message, tipo: "REWARD_JOB_CANCELLED", metadata: { jobId, campaignId: outcome.campaignIds[0] || "" }, dedupeKey: `REWARD_JOB_CANCELLED_${jobId}`,
      schemaVersion: 3, read: false, lida: false, createdAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: false });
  } catch { /* já avisado ou indisponível */ }
  return { offers: outcome.offers, campaignsClosed: outcome.campaignsClosed, driverId: outcome.driverId, names: outcome.names };
}

/** Passou a ser cancelado (ou removido da listagem) agora? Só a transição conta: gravações posteriores no mesmo trabalho não repetem nada. */
export const jobJustCancelled = (before: Data | undefined, after: Data | undefined): boolean => {
  if (!before) return false;
  if (!after) return true;
  return (text(after.status) === "cancelled" && text(before.status) !== "cancelled") || (after.deleted === true && before.deleted !== true);
};

export const closeRewardOnJobCancel = functions.runWith({ failurePolicy: true }).region("us-central1").firestore.document("trabalhos/{jobId}").onWrite(async (change, context) => {
  const before = change.before.exists ? change.before.data() : undefined, after = change.after.exists ? change.after.data() : undefined;
  if (!jobJustCancelled(before, after)) return;
  const row = (after || before) as Data, companyId = text(row.companyId) || text(row.empresaId);
  await closeRewardOffersOfJob(admin.firestore(), context.params.jobId as string, companyId);
});
