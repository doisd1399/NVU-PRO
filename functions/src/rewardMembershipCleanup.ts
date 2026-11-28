import * as admin from "./firebaseAdmin";
import { REWARD_CAMPAIGNS, REWARD_OFFERS } from "./rewardPolicy";

type Data = FirebaseFirestore.DocumentData;
type DB = FirebaseFirestore.Firestore;
type Tx = FirebaseFirestore.Transaction;
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const OPEN_OFFER = ["pending", "accepted"];
const MAX_CAMPAIGNS = 20;

export type RewardCleanupPlan = {
  offers: FirebaseFirestore.QueryDocumentSnapshot[];
  campaigns: { ref: FirebaseFirestore.DocumentReference; data: Data; exists: boolean; remaining: number; acceptedByDriver: number }[];
};

/**
 * Quando um motorista sai ou é removido da empresa, as ofertas de campanha de recompensa dele nessa empresa (esperando
 * resposta ou já aceitas) deixam de valer, e a campanha que ficou sem nenhum motorista ativo é encerrada. Os pagamentos já
 * gerados e os ganhos já registrados não são tocados.
 * Leitura primeiro (todas as leituras da transação), escrita depois — `readRewardCleanup` e `writeRewardCleanup`.
 */
/** Passo 1: as ofertas do motorista nesta empresa (uma consulta; pode sair junto com as outras leituras da transação). */
export const queryRewardOffers = (tx: Tx, db: DB, companyId: string, driverId: string) =>
  tx.get(db.collection(REWARD_OFFERS).where("driverId", "==", driverId).where("companyId", "==", companyId));

/** Passo 2: das ofertas abertas, as campanhas e quantos motoristas ativos sobram em cada uma (sem ofertas abertas: nenhuma leitura). */
export async function planRewardCleanup(tx: Tx, db: DB, rows: FirebaseFirestore.QuerySnapshot, driverId: string): Promise<RewardCleanupPlan> {
  const offers = rows.docs.filter(row => OPEN_OFFER.includes(text(row.get("status"))));
  const byCampaign = new Map<string, FirebaseFirestore.QueryDocumentSnapshot[]>();
  for (const offer of offers) { const id = text(offer.get("campaignId")); if (id) byCampaign.set(id, [...(byCampaign.get(id) || []), offer]); }
  const campaigns = await Promise.all([...byCampaign.entries()].slice(0, MAX_CAMPAIGNS).map(async ([campaignId, own]) => {
    const ref = db.collection(REWARD_CAMPAIGNS).doc(campaignId);
    const [snap, others] = await Promise.all([tx.get(ref), tx.get(db.collection(REWARD_OFFERS).where("campaignId", "==", campaignId).where("status", "in", OPEN_OFFER))]);
    return { ref, data: snap.data() || {}, exists: snap.exists, remaining: others.docs.filter(row => text(row.get("driverId")) !== driverId).length,
      acceptedByDriver: own.filter(row => text(row.get("status")) === "accepted").length };
  }));
  return { offers, campaigns };
}

/** Leitura completa em sequência (usada quando não há outra leitura em paralelo). */
export async function readRewardCleanup(tx: Tx, db: DB, companyId: string, driverId: string): Promise<RewardCleanupPlan> {
  return planRewardCleanup(tx, db, await queryRewardOffers(tx, db, companyId, driverId), driverId);
}

export const rewardCleanupWrites = (plan: RewardCleanupPlan) => plan.offers.length + plan.campaigns.length;

export function writeRewardCleanup(tx: Tx, plan: RewardCleanupPlan, reason: string, campaignReason = "no_active_drivers"): void {
  const now = admin.firestore.FieldValue.serverTimestamp();
  for (const offer of plan.offers) tx.update(offer.ref, { status: "cancelled", cancelledReason: reason, cancelledAt: now, updatedAt: now });
  for (const campaign of plan.campaigns) {
    if (!campaign.exists) continue;
    const patch: Data = { updatedAt: now };
    if (campaign.acceptedByDriver > 0 && Number(campaign.data.acceptedCount) > 0) patch.acceptedCount = admin.firestore.FieldValue.increment(-campaign.acceptedByDriver);
    if (campaign.remaining === 0 && text(campaign.data.status) === "active") Object.assign(patch, { status: "cancelled", cancelledAt: now, cancelReason: campaignReason });
    tx.update(campaign.ref, patch);
  }
}
