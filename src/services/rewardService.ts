import { emitVoiceObservation } from '../lib/voiceEventSource';
import { collection, getDocs, limit, onSnapshot as firestoreOnSnapshot, query, where, type Unsubscribe } from "firebase/firestore";
import { auth, db, functions } from "../lib/firebase";
import { httpsCallable } from "../lib/regionalCallable";
import { doc } from "firebase/firestore";
import { normalizeCampaign, normalizeOffer, type RewardCampaign, type RewardOffer } from "../lib/rewards";
import { normalizePayment, type RewardPayment } from "../lib/rewardPayments";
import { openSavedRows } from "../lib/savedRows";
import { subscribeAfterBoot } from "../lib/bootScheduler";

/** Na abertura do app esta escuta espera a primeira tela (ver bootScheduler); a última lista salva aparece na hora. */
const onSnapshot: typeof firestoreOnSnapshot = ((...args: unknown[]) =>
  subscribeAfterBoot("rewards", () => (firestoreOnSnapshot as (...a: unknown[]) => () => void)(...args))) as unknown as typeof firestoreOnSnapshot;
const watchDoc = onSnapshot;

const call = async <T,>(name: string, data: Record<string, unknown>, timeout = 30_000): Promise<T> => (await httpsCallable<Record<string, unknown>, T>(functions, name, { timeout })(data)).data;
export type CampaignPayload = { companyId: string; contractId: string; vehicleId: string; name: string; startDate?: string; endDate?: string; perTripCents: number; goalCents: number; audience: "all" | "selected"; driverIds: string[]; requestId: string };

/** Recompensas: toda escrita passa pelos callables (o cliente só lê o Firestore). */
export const rewardService = {
  create: (payload: CampaignPayload) => call<{ success: true; campaignId: string; drivers: number; failed: { driverId: string; driverName: string; message: string }[] }>("createRewardCampaign", payload, 180_000),
  update: (campaignId: string, patch: { name?: string; perTripCents?: number; goalCents?: number; expectedRevision?: number }) => call<{ success: true; revision: number; notified: number }>("updateRewardCampaign", { campaignId, ...patch }, 60_000),
  hide: (campaignId: string) => call<{ success: true }>("hideRewardCampaign", { campaignId }),
  prepareCompany: (companyId: string) => call<{ success: boolean; enabled: boolean; ready: boolean }>("prepareCompanyOperationalCommands", { companyId, enable: true }, 60_000),
  respond: (offerId: string, decision: "accept" | "decline") => call<{ success: true; status: string }>("respondRewardOffer", { offerId, decision }),
  cancel: (campaignId: string) => call<{ success: true }>("cancelRewardCampaign", { campaignId }, 120_000),
  setPayDay: (companyId: string, payDay: number) => call<{ success: true; payDay: number }>("setRewardPayDay", { companyId, payDay }),
  setPix: (type: string, key: string) => call<{ success: true; type: string; key: string }>("setRewardPix", { type, key }),
  generatePayroll: (companyId: string, requestId: string, advance = false) => call<{ success: true; payments: number; totalCents: number; replayed: boolean; partial: boolean; advance?: boolean }>("generateRewardPayroll", { companyId, requestId, ...(advance ? { advance } : {}) }, 120_000),
  markPaid: (paymentId: string, proof: { url: string; readCents: number | null; override?: boolean }, e2eId?: string) => call<{ success: true; status: string }>("markRewardPaid", { paymentId, e2eId: e2eId || "", proof }),
  confirmReceived: (paymentId: string) => call<{ success: true; status: string }>("confirmRewardReceived", { paymentId }),
  contest: (paymentId: string, reason: string) => call<{ success: true; status: string }>("contestRewardPayment", { paymentId, reason }),
  cancelPayment: (paymentId: string) => call<{ success: true; status: string }>("cancelRewardPayment", { paymentId }),
  /**
   * Leitura ÚNICA (no máximo 25 documentos) dos pagamentos pendentes da empresa, para o boletim do empresário saber se há contas a pagar
   * sem depender de abrir a tela de Pagamentos. Não cria assinatura. Resposta de cache não conta (só o que o servidor confirmou).
   */
  async readPendingPaymentsOnce(companyId: string): Promise<boolean> {
    const uid = auth.currentUser?.uid; if (!uid || !companyId) return false;
    try {
      const snap = await getDocs(query(collection(db, "rewardPayments"), where("companyId", "==", companyId), where("status", "==", "pending"), limit(25)));
      if (snap.metadata.fromCache) return false;
      emitVoiceObservation({ kind: 'payments', userId: uid, companyId, role: 'admin', rows: snap.docs.map(d => normalizePayment(d.id, d.data())) });
      return true;
    } catch { return false; }
  },
  subscribeCompanyPayments(companyId: string, onData: (rows: RewardPayment[]) => void, onError: (error: unknown) => void): Unsubscribe {
    const saved = openSavedRows<RewardPayment[]>(auth.currentUser?.uid, "wallet-company-payments", companyId, onData);
    return onSnapshot(query(collection(db, "rewardPayments"), where("companyId", "==", companyId)),
      snap => {
        const rows = snap.docs.map(row => normalizePayment(row.id, row.data())).sort((a, b) => b.payrollAtMs - a.payrollAtMs || a.driverName.localeCompare(b.driverName));
        if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites && auth.currentUser?.uid) emitVoiceObservation({ kind: 'payments', userId: auth.currentUser.uid, companyId, role: 'admin', rows });
        saved.accept(rows, snap.metadata.fromCache);
      }, onError);
  },
  subscribeDriverPayments(driverId: string, onData: (rows: RewardPayment[]) => void, onError: (error: unknown) => void): Unsubscribe {
    const saved = openSavedRows<RewardPayment[]>(auth.currentUser?.uid, "wallet-driver-payments", driverId, onData);
    return onSnapshot(query(collection(db, "rewardPayments"), where("driverId", "==", driverId)),
      snap => {
        const rows = snap.docs.map(row => normalizePayment(row.id, row.data())).sort((a, b) => b.payrollAtMs - a.payrollAtMs);
        if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites && auth.currentUser?.uid === driverId) for (const companyId of new Set(rows.map(r => r.companyId))) emitVoiceObservation({ kind: 'payments', userId: driverId, companyId, role: 'driver', rows: rows.filter(r => r.companyId === companyId) });
        saved.accept(rows, snap.metadata.fromCache);
      }, onError);
  },
  subscribePayDay(companyId: string, onData: (payDay: number | null) => void, onError: (error: unknown) => void): Unsubscribe {
    const saved = openSavedRows<number | null>(auth.currentUser?.uid, "wallet-payday", companyId, onData);
    return watchDoc(doc(db, "rewardSettings", companyId), snap => { const day = snap.exists() ? Number(snap.get("payDay")) : NaN; saved.accept(Number.isInteger(day) && day >= 0 && day <= 6 ? day : null, snap.metadata.fromCache); }, onError);
  },
  subscribePix(userId: string, onData: (pix: { type: string; key: string } | null) => void, onError: (error: unknown) => void): Unsubscribe {
    return watchDoc(doc(db, "rewardPayees", userId), snap => onData(snap.exists() && snap.get("pixKey") ? { type: String(snap.get("pixType") || ""), key: String(snap.get("pixKey")) } : null), onError);
  },
  subscribeCompany(companyId: string, onData: (campaigns: RewardCampaign[], offers: RewardOffer[]) => void, onError: (error: unknown) => void): Unsubscribe {
    let campaigns: RewardCampaign[] = [], offers: RewardOffer[] = [];
    const emit = () => onData([...campaigns].sort((a, b) => b.createdAtMs - a.createdAtMs), offers);
    const viewer = auth.currentUser?.uid;
    const savedCampaigns = openSavedRows<RewardCampaign[]>(viewer, "wallet-company-campaigns", companyId, rows => { campaigns = rows; emit(); });
    const savedOffers = openSavedRows<RewardOffer[]>(viewer, "wallet-company-offers", companyId, rows => { offers = rows; emit(); });
    const stops = [
      onSnapshot(query(collection(db, "rewardCampaigns"), where("companyId", "==", companyId)), snap => { savedCampaigns.accept(snap.docs.map(row => normalizeCampaign(row.id, row.data())), snap.metadata.fromCache); }, onError),
      onSnapshot(query(collection(db, "rewardOffers"), where("companyId", "==", companyId)), snap => {
        const rows = snap.docs.map(row => normalizeOffer(row.id, row.data()));
        if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites && auth.currentUser?.uid) emitVoiceObservation({ kind: 'offers', userId: auth.currentUser.uid, companyId, role: 'admin', rows: snap.docs.map(d => ({...d.data(), id:d.id})) });
        savedOffers.accept(rows, snap.metadata.fromCache); }, onError),
    ];
    return () => stops.forEach(stop => stop());
  },
  subscribeDriver(driverId: string, onData: (offers: RewardOffer[]) => void, onError: (error: unknown) => void): Unsubscribe {
    const saved = openSavedRows<RewardOffer[]>(auth.currentUser?.uid, "wallet-driver-offers", driverId, onData);
    return onSnapshot(query(collection(db, "rewardOffers"), where("driverId", "==", driverId)),
      snap => {
        const rows = snap.docs.map(row => normalizeOffer(row.id, row.data())).sort((a, b) => b.createdAtMs - a.createdAtMs);
        if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites && auth.currentUser?.uid === driverId) for (const companyId of new Set(rows.map(r => r.companyId))) emitVoiceObservation({ kind: 'offers', userId: driverId, companyId, role: 'driver', rows: rows.filter(r => r.companyId === companyId) });
        saved.accept(rows, snap.metadata.fromCache);
      }, onError);
  },
};
