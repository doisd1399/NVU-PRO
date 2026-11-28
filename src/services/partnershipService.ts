import { emitVoiceObservation } from '../lib/voiceEventSource';
import { collection, onSnapshot, query, where, type Unsubscribe } from "firebase/firestore";
import { auth, db, functions } from "../lib/firebase";
import { httpsCallable } from "../lib/regionalCallable";
import { normalizePartnership, type Partnership } from "../lib/partnerships";
import { openSavedRows } from "../lib/savedRows";

export type OfferPayload = {
  contractorCompanyId: string; executorCompanyId: string; operationName: string; totalTrips: number;
  trailerRequirement: string | null; durationDays: number; conditions: string; goalAmountCents: number | null; agreedAmountCents: number | null; requestId: string;
};

const call = async <T,>(name: string, data: Record<string, unknown>, timeout = 20_000): Promise<T> => {
  const result = await httpsCallable<Record<string, unknown>, T>(functions, name, { timeout })(data);
  return result.data;
};

/** Parcerias B2P: toda escrita passa pelos callables (o cliente só lê o Firestore). */
export const partnershipService = {
  createOffer: (payload: OfferPayload) => call<{ success: true; partnershipId: string; replayed: boolean; executorReady?: boolean }>("createPartnershipOffer", payload),
  /** No aceite com valor do acordo a executora precisa ter a chave Pix (a informada aqui, a da oferta ou a salva da empresa). */
  respond: (partnershipId: string, decision: "accept" | "decline", pix?: { type: string; key: string }) =>
    call<{ success: true; status: string }>("respondPartnershipOffer", { partnershipId, decision, ...(pix ? { pix } : {}) }),
  settle: (partnershipId: string, action: "paid" | "received", proof?: { url: string; readCents: number | null; override?: boolean }) => call<{ success: true; status: string }>("settlePartnershipPayment", { partnershipId, action, ...(proof ? { proof } : {}) }),
  /** Liga a confirmação operacional da empresa (exigida para aceitar). O servidor só liga se não houver trabalhos simultâneos em conflito. */
  prepareCompany: (companyId: string) => call<{ success: boolean; enabled: boolean; ready: boolean }>("prepareCompanyOperationalCommands", { companyId, enable: true }, 60_000),
  /** Chave Pix da recebedora (executora) para a pagadora ver no acordo. */
  setPix: (partnershipId: string, type: string, key: string) => call<{ success: true; type: string; key: string }>("setPartnershipPix", { partnershipId, type, key }),
  /** Chave Pix da empresa para receber em parcerias, salva antes de qualquer oferta (usada no aceite). */
  setCompanyPix: (companyId: string, type: string, key: string) => call<{ success: true; type: string; key: string }>("setCompanyPartnershipPix", { companyId, type, key }),
  /** Exclui da lista da empresa uma parceria cancelada ou recusada. */
  hide: (partnershipId: string, companyId: string) => call<{ success: true }>("hidePartnership", { partnershipId, companyId }),
  cancel: (partnershipId: string) => call<{ success: true }>("cancelPartnershipOffer", { partnershipId }),
  designateDriver: (input: { partnershipId: string; driverId: string; vehicleId: string; cancelRunning?: boolean }) =>
    call<{ success: true; partnershipId: string; jobId: string }>("designatePartnershipDriver", input, 30_000),

  /** Parcerias em que a empresa é contratante OU executora (duas consultas simples, sem índice composto). */
  subscribeCompany(companyId: string, onData: (rows: Partnership[]) => void, onError: (error: unknown) => void): Unsubscribe {
    const sides = new Map<string, Map<string, Partnership>>([["contractor", new Map()], ["executor", new Map()]]);
    const emit = () => {
      const merged = new Map<string, Partnership>();
      sides.forEach(rows => rows.forEach((row, id) => merged.set(id, row)));
      onData([...merged.values()].sort((a, b) => b.updatedAtMs - a.updatedAtMs || a.id.localeCompare(b.id)));
    };
    const listen = (side: "contractor" | "executor", field: string) => {
      const saved = openSavedRows<Partnership[]>(auth.currentUser?.uid, `partnerships-${side}`, companyId, list => {
        const rows = sides.get(side)!;
        rows.clear();
        list.forEach(item => rows.set(item.id, item));
        emit();
      });
      return onSnapshot(
        query(collection(db, "partnerships"), where(field, "==", companyId)),
        snapshot => {
          const list = snapshot.docs.map(item => normalizePartnership(item.id, item.data()));
          if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites && auth.currentUser?.uid) emitVoiceObservation({ kind: 'partnerships', userId: auth.currentUser.uid, companyId, channel: side, rows: [...new Map(list.map(item => [item.id, item])).values()] });
          saved.accept(list, snapshot.metadata.fromCache);
        }, onError);
    };
    const stops = [listen("contractor", "contractorCompanyId"), listen("executor", "executorCompanyId")];
    return () => stops.forEach(stop => stop());
  },

  /** Parcerias atribuídas ao motorista (para ler resultados da própria operação). */
  subscribeDriver(driverId: string, onData: (rows: Partnership[]) => void, onError: (error: unknown) => void): Unsubscribe {
    const saved = openSavedRows<Partnership[]>(auth.currentUser?.uid, "partnerships-driver", driverId, onData);
    return onSnapshot(query(collection(db, "partnerships"), where("driverId", "==", driverId)),
      snapshot => {
        const rows = snapshot.docs.map(item => normalizePartnership(item.id, item.data()));
        if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites && auth.currentUser?.uid === driverId) for (const companyId of new Set(rows.map(r => r.executorCompanyId))) emitVoiceObservation({ kind: 'partnerships', userId: driverId, companyId, role: 'driver', channel: 'driver', rows: rows.filter(r => r.executorCompanyId === companyId) });
        saved.accept(rows, snapshot.metadata.fromCache);
      }, onError);
  },
};
