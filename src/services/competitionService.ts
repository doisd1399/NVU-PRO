import { collection, doc, getDoc, getDocs, limit, onSnapshot, orderBy, query, startAfter, where, type DocumentSnapshot, type Unsubscribe } from "firebase/firestore";
import { db, functions } from "../lib/firebase";
import { httpsCallable } from "../lib/regionalCallable";
import { getArenaAccessProfile } from "./arenaBetaAccessService";
import {
  ACTIVE_STATUSES, EVENT_VISIBLE_STATUSES, FINISHED_STATUSES, normalizeCompetition, normalizePassOrder, normalizeProgress, normalizeSettings, passTierOf,
  type Competition, type VehicleCategory, type PassOrder, type Modality, type Pass, type Progress, type Settings, type Status, type WalletEntry,
} from "../lib/competitions";
import { normalizePayment, type MoneyConfig, type MoneySettingsFull, type PaymentView } from "../lib/competitionMoney";

const call = async <T,>(name: string, data: Record<string, unknown>, timeout = 25_000): Promise<T> => {
  const result = await httpsCallable<Record<string, unknown>, T>(functions, name, { timeout })({ ...data, arenaAccessProfile: getArenaAccessProfile() });
  return result.data;
};
const newRequestId = (): string => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export type CompetitiveProfile = {
  success: true; kind: "driver" | "company"; id: string; name: string; photoURL: string; description: string; companyId: string; companyName: string; debut: boolean;
  stats: { completed: number; wins: number; losses: number; draws: number } | null;
  recent: { competitionId: string; title: string; modality: Modality; simulatorId: string; outcome: "win" | "loss" | "draw"; endedAtMs: number }[];
  favorites: ({ vehicleId: string; available: false } | { vehicleId: string; available: true; name: string; /** "" = ainda sem categoria escolhida na Garagem */ category: VehicleCategory | ""; paintCode: string; status: string; companyId: string; companyName: string; simulatorId: string; photoOwnerId: string })[];
};
export type ChallengeInput = {
  modality: "duel" | "pairs" | "companies"; opponentIds?: string[]; partnerId?: string; companyId?: string; representativeId?: string; companies?: { companyId: string; representativeId: string }[];
  terms: { tripGoal: number; mode?: "trips" | "race" | "revenue"; valueCapCents?: number | null; minValueCents?: number | null; startsAtMs: number; endsAtMs: number; transport: { cargoType: string; notes: string; trailerRule?: string }; vehicles?: { mode: "any" | "models"; models: string[] } };
  requestId?: string;
  /** Veículo da Garagem de quem cria: dele vem a categoria do desafio (Truck, Carreta ou Ônibus). */
  vehicleId?: string;
  /** Sala aberta: o desafio procura adversário real sozinho (duelo, ou dupla com `partnerId`: a dupla adversária entra sozinha). Sem isto, é convite. */
  open?: boolean;
  /** Passe escolhido (da faixa que a pessoa quer usar); sem ele o servidor usa o primeiro disponível. */
  passId?: string;
  /** Desafio com valor: nível escolhido e o pagamento já confirmado do criador. Sem isto o desafio usa um passe, como sempre. */
  money?: { tierId: string; paymentId: string };
};
/** Sala aberta na busca: quem criou, o veículo e as condições (nunca placa). */
export type OpenRoom = {
  competitionId: string; /** ausente em servidor antigo = duelo */ modality?: "duel" | "pairs"; /** sala em dupla: o parceiro de quem abriu e as vagas de adversário que faltam */ mates?: { uid: string; name: string; photoURL: string }[]; spots?: number; creator: { uid: string; name: string; photoURL: string; companyName: string }; vehicle: { name: string; category: VehicleCategory; /** desde a 1.0.665: o que a capa precisa para mostrar a foto do veículo de quem abriu */ vehicleId?: string; photoOwnerId?: string; simulatorId?: string } | null;
  terms: { simulatorId: string; mode: "trips" | "race" | "revenue"; tripGoal: number; startsAtMs: number; endsAtMs: number; minValueCents: number | null; cargoType: string; vehicleCategory: VehicleCategory | "" };
  money: { tierId: string; stakeCents: number; environment: "test" | "live" } | null;
};
export type PayoutRow = { id: string; userId: string; userName: string; amountCents: number; weekKey: string; state: "requested" | "paid" | "failed"; environment: "test" | "live"; reference: string; failReason: string; requestedAtMs: number; pixType: string; pixMasked: string; /** chave inteira: só o dono e a organização leem; a organização precisa dela para fazer o Pix */ pixKey: string };
export type LedgerRow = { id: string; competitionId: string; userId: string; type: "hold" | "prize" | "refund" | "fee"; amountCents: number; environment: "test" | "live"; createdAtMs: number };
export type PaymentInput = { purpose: "stake" | "event_entry"; tierId?: string; entryCents?: number; method: "pix" | "wallet"; acceptTerms: boolean; requestId: string };
export type HistoryFilters = { modality?: Modality | ""; simulatorId?: string; status?: Status | ""; fromMs?: number; toMs?: number };
type Handlers<T> = { onData: (rows: T, fromCache: boolean) => void; onError: (error: unknown) => void };

/** Competições: TODA escrita passa pelos callables (o app só lê). Nada fica "confirmado" no aparelho antes de o servidor responder. */
export const competitionService = {
  newRequestId,
  profile: (kind: "driver" | "company", id: string) => call<CompetitiveProfile>("getCompetitiveProfile", { kind, id }),
  setFavorites: (kind: "driver" | "company", vehicleIds: string[], companyId?: string, categories?: Record<string, VehicleCategory>) => call<{ success: true; favorites: string[] }>("setCompetitiveFavorites", { kind, vehicleIds, ...(companyId ? { companyId } : {}), ...(categories ? { categories } : {}) }),
  create: (input: ChallengeInput) => call<{ success: true; competitionId: string; replayed: boolean }>("createCompetitionChallenge", { ...input, requestId: input.requestId || newRequestId() }, 30_000),
  /** `passId`: o passe que quem aceita usa (desafio sem valor). Sem ele o servidor usa o primeiro disponível. */
  respond: (competitionId: string, decision: "accept" | "decline", paymentId?: string, vehicleId?: string, passId?: string) => call<{ success: true; status: Status; replayed: boolean }>("respondCompetitionChallenge", { competitionId, decision, ...(paymentId ? { paymentId } : {}), ...(vehicleId ? { vehicleId } : {}), ...(passId ? { passId } : {}) }),
  /** Entra numa sala aberta com um veículo da Garagem da mesma categoria. */
  joinRoom: (competitionId: string, vehicleId: string, paymentId?: string, passId?: string) => call<{ success: true; competitionId: string; status: Status; replayed: boolean }>("joinCompetitionRoom", { competitionId, vehicleId, ...(paymentId ? { paymentId } : {}), ...(passId ? { passId } : {}) }, 30_000),
  listRooms: (category?: VehicleCategory | "") => call<{ success: true; rooms: OpenRoom[] }>("listCompetitionRooms", category ? { category } : {}),
  authorize: (competitionId: string, companyId: string, decision: "authorize" | "deny") => call<{ success: true; status: Status }>("authorizeCompetitionRepresentation", { competitionId, companyId, decision }),
  propose: (competitionId: string, terms: Record<string, unknown>, replace?: { from: string; to: string }[]) => call<{ success: true; proposalId: string; version: number }>("proposeCompetitionChange", { competitionId, terms, ...(replace ? { replace } : {}) }),
  respondProposal: (competitionId: string, decision: "accept" | "decline") => call<{ success: true; applied: boolean; declined: boolean }>("respondCompetitionProposal", { competitionId, decision }),
  confirmPresence: (competitionId: string, vehicleId: string) => call<{ success: true; status: Status }>("confirmCompetitionPresence", { competitionId, vehicleId }),
  cancel: (competitionId: string) => call<{ success: true }>("cancelCompetitionChallenge", { competitionId }),
  syncProgress: (competitionId: string) => call<{ success: true; throttled: boolean }>("syncCompetitionProgress", { competitionId }, 60_000),
  contest: (competitionId: string, reason: string) => call<{ success: true }>("contestCompetitionResult", { competitionId, reason }),
  resolveContest: (competitionId: string, contestId: string, decision: "dismiss" | "recompute", note?: string) => call<{ success: true }>("resolveCompetitionContest", { competitionId, contestId, decision, note }),
  homologate: (competitionId: string) => call<{ success: true }>("homologateCompetition", { competitionId }),
  // organização
  saveSettings: (input: { passPriceCents: number | null; sponsorContact: { label: string; kind: string; value: string } | null; financeMode: "test" | "live" }) => call<{ success: true }>("saveCompetitionSettings", input),
  saveEvent: (input: Record<string, unknown>) => call<{ success: true; eventId: string }>("saveCompetitionEvent", { ...input, requestId: (input.requestId as string) || newRequestId() }),
  publishEvent: (eventId: string) => call<{ success: true }>("publishCompetitionEvent", { eventId }),
  cancelEvent: (competitionId: string) => call<{ success: true }>("cancelCompetitionEvent", { competitionId }),
  join: (competitionId: string, paymentId?: string) => call<{ success: true; status: Status }>("joinCompetitionEvent", { competitionId, ...(paymentId ? { paymentId } : {}) }),
  leave: (competitionId: string) => call<{ success: true }>("leaveCompetitionEvent", { competitionId }),
  // passes e carteira
  buyPasses: (quantity: number, requestId = newRequestId(), tierId?: string) => call<{ success: true; orderId: string; environment: "test" | "live"; totalCents?: number; pix?: PassOrder["pix"] }>("createCompetitionPassOrder", { quantity, requestId, ...(tierId ? { tierId } : {}) }),
  /** Passes pagos com o saldo disponível da carteira da Arena (prêmios). O servidor confere o saldo e credita na hora. */
  buyPassesWithWallet: (quantity: number, tierId: string, requestId = newRequestId()) => call<{ success: true; orderId: string; replayed: boolean; credited: number; totalCents: number; environment: "test" | "live"; balanceCents?: number }>("buyCompetitionPassesWithWallet", { quantity, tierId, requestId }),
  confirmSandboxOrder: (orderId: string) => call<{ success: true; credited: number }>("confirmCompetitionPassOrderSandbox", { orderId }),
  /** "Já paguei": só avisa a NVU para conferir o Pix; não credita nada. */
  declareOrderPaid: (orderId: string, proof?: { storagePath: string; sha256: string; e2eId?: string; ocrText?: string }) => call<{ success: true; replayed: boolean; status: string; autoApproved: boolean; reasons: string[] }>("declareCompetitionPassOrderPaid", { orderId, ...(proof || {}) }),
  cancelOrder: (orderId: string, reason?: string) => call<{ success: true }>("cancelCompetitionPassOrder", { orderId, reason }),
  // organização: conta Pix da NVU e conferência dos pedidos
  savePixReceiver: (input: { type: string; key: string; holder: string; city?: string } | { clear: true }) => call<{ success: true; pixReady: boolean }>("saveCompetitionPixReceiver", input),
  confirmPixOrder: (orderId: string) => call<{ success: true; credited: number }>("confirmCompetitionPassOrderPix", { orderId }),
  refund: (passId: string, reason: string) => call<{ success: true; eligibility: string }>("requestCompetitionPassRefund", { passId, reason }),
  requestPayout: () => call<{ success: true; amountCents: number; weekKey: string; environment: "test" | "live"; replayed: boolean }>("requestCompetitionPayout", {}),
  /** Saque pago/recusado pela organização. Em Pix real: `reference` = código da transação feita; recusa pede o motivo. */
  settlePayout: (payoutId: string, decision: "paid" | "failed", extra?: { reference?: string; reason?: string }) => call<{ success: true }>("settleCompetitionPayout", { payoutId, decision, ...(extra || {}) }),

  // ───── dinheiro da Arena ─────
  moneyConfig: () => call<{ success: true } & MoneyConfig>("getCompetitionMoneyConfig", {}),
  moneyConfigFull: () => call<{ success: true; settings: MoneySettingsFull } & MoneyConfig>("getCompetitionMoneyConfig", { full: true }),
  saveMoneySettings: (settings: MoneySettingsFull) => call<{ success: true; settings: MoneySettingsFull }>("saveCompetitionMoneySettings", { settings }),
  createPayment: (input: PaymentInput) => call<{ success: true; paymentId: string; replayed: boolean; state: PaymentView["state"]; environment: "test" | "live"; provider: PaymentView["provider"]; amountCents: number; pix: PaymentView["pix"] }>("createCompetitionPayment", input as unknown as Record<string, unknown>),
  confirmPaymentSandbox: (paymentId: string) => call<{ success: true; state: string }>("confirmCompetitionPaymentSandbox", { paymentId }),
  submitPaymentProof: (input: { paymentId: string; storagePath: string; sha256: string; e2eId?: string }) => call<{ success: true; state: string; replayed: boolean }>("submitCompetitionPaymentProof", input),
  reviewPayment: (paymentId: string, decision: "confirm" | "reject", reason?: string) => call<{ success: true; state: string }>("reviewCompetitionPayment", { paymentId, decision, ...(reason ? { reason } : {}) }),
  cancelPayment: (paymentId: string) => call<{ success: true }>("cancelCompetitionPayment", { paymentId }),
  refundPayment: (paymentId: string) => call<{ success: true; amountCents?: number }>("refundCompetitionPayment", { paymentId }),

  // ───── leituras (tempo real, filtradas pelas regras do Firestore) ─────
  /** Desafios e eventos em que a pessoa está (ou foi convidada por uma proposta): duas consultas simples, sem ler o que não é dela. */
  subscribeMine(uid: string, { onData, onError }: Handlers<Competition[]>): Unsubscribe {
    const sides = new Map<string, Map<string, Competition>>([["in", new Map()], ["invited", new Map()]]);
    let cache = true;
    const emit = () => { const merged = new Map<string, Competition>(); sides.forEach(rows => rows.forEach((row, id) => merged.set(id, row))); onData([...merged.values()].sort((a, b) => a.terms.startsAtMs - b.terms.startsAtMs || a.id.localeCompare(b.id)), cache); };
    const listen = (side: string, field: string, withStatus: boolean) => onSnapshot(
      withStatus ? query(collection(db, "competitions"), where(field, "array-contains", uid), where("status", "in", ACTIVE_STATUSES), limit(50)) : query(collection(db, "competitions"), where(field, "array-contains", uid), limit(20)),
      snapshot => { const rows = sides.get(side)!; rows.clear(); snapshot.docs.forEach(item => rows.set(item.id, normalizeCompetition(item.id, item.data()))); cache = cache && snapshot.metadata.fromCache; if (!snapshot.metadata.fromCache) cache = false; emit(); }, onError);
    const stops = [listen("in", "participantIds", true), listen("invited", "invitedIds", false)];
    return () => stops.forEach(stop => stop());
  },
  subscribeEvents({ onData, onError }: Handlers<Competition[]>): Unsubscribe {
    return onSnapshot(query(collection(db, "competitions"), where("kind", "==", "event"), where("status", "in", EVENT_VISIBLE_STATUSES), orderBy("startsAtMs", "desc"), limit(30)),
      snapshot => onData(snapshot.docs.map(item => normalizeCompetition(item.id, item.data())), snapshot.metadata.fromCache), onError);
  },
  /** A organização também vê os rascunhos (regra do Firestore: só a marca de Sênior). */
  subscribeEventDrafts({ onData, onError }: Handlers<Competition[]>): Unsubscribe {
    return onSnapshot(query(collection(db, "competitions"), where("kind", "==", "event"), where("status", "==", "draft"), limit(20)),
      snapshot => onData(snapshot.docs.map(item => normalizeCompetition(item.id, item.data())), snapshot.metadata.fromCache), onError);
  },
  subscribeCompetition(id: string, { onData, onError }: Handlers<Competition | null>): Unsubscribe {
    return onSnapshot(doc(db, "competitions", id), snapshot => onData(snapshot.exists() ? normalizeCompetition(snapshot.id, snapshot.data()) : null, snapshot.metadata.fromCache), onError);
  },
  subscribeProgress(id: string, { onData, onError }: Handlers<Progress>): Unsubscribe {
    return onSnapshot(doc(db, "competition_progress", id), snapshot => onData(normalizeProgress(snapshot.exists() ? snapshot.data() : undefined), snapshot.metadata.fromCache), onError);
  },
  subscribePasses(uid: string, { onData, onError }: Handlers<Pass[]>): Unsubscribe {
    return onSnapshot(query(collection(db, "competition_passes"), where("ownerId", "==", uid), limit(100)),
      snapshot => onData(snapshot.docs.map(item => ({ id: item.id, state: item.get("state"), competitionId: item.get("competitionId") || null, environment: String(item.get("environment") || "test"), createdAtMs: Number(item.get("createdAtMs")) || 0, tierId: passTierOf(item.get("tierId"))?.id ?? "" }) as Pass), snapshot.metadata.fromCache), onError);
  },
  subscribeWallet(uid: string, { onData, onError }: Handlers<WalletEntry[]>): Unsubscribe {
    return onSnapshot(query(collection(db, "competition_wallet_entries"), where("userId", "==", uid), limit(100)),
      snapshot => onData(snapshot.docs.map(item => ({ id: item.id, competitionId: String(item.get("competitionId") || ""), amountCents: Number(item.get("amountCents")) || 0, state: item.get("state"), payoutId: item.get("payoutId") || null, kind: item.get("kind") === "refund" || item.get("kind") === "spend" ? item.get("kind") : "prize" }) as WalletEntry), snapshot.metadata.fromCache), onError);
  },
  /** Um pedido (o comprador acompanha o Pix até a NVU confirmar). */
  subscribeOrder(orderId: string, { onData, onError }: Handlers<PassOrder | null>): Unsubscribe {
    return onSnapshot(doc(db, "competition_pass_orders", orderId), snapshot => onData(snapshot.exists() ? normalizePassOrder(snapshot.id, snapshot.data()) : null, snapshot.metadata.fromCache), onError);
  },
  /** Pedidos Pix da pessoa ainda em aberto (aguardando pagamento ou conferência). */
  subscribeMyOpenOrders(uid: string, { onData, onError }: Handlers<PassOrder[]>): Unsubscribe {
    return onSnapshot(query(collection(db, "competition_pass_orders"), where("ownerId", "==", uid), where("status", "==", "pending"), limit(20)),
      snapshot => onData(snapshot.docs.map(item => normalizePassOrder(item.id, item.data())).filter(order => order.provider === "pix").sort((a, b) => b.createdAtMs - a.createdAtMs), snapshot.metadata.fromCache), onError);
  },
  /** Organização: Pix aguardando conferência (quem avisou que pagou primeiro). */
  subscribePixOrdersToConfirm({ onData, onError }: Handlers<PassOrder[]>): Unsubscribe {
    return onSnapshot(query(collection(db, "competition_pass_orders"), where("provider", "==", "pix"), where("status", "==", "pending"), limit(60)),
      snapshot => onData(snapshot.docs.map(item => normalizePassOrder(item.id, item.data())).sort((a, b) => (b.buyerDeclaredAtMs > 0 ? 1 : 0) - (a.buyerDeclaredAtMs > 0 ? 1 : 0) || a.createdAtMs - b.createdAtMs), snapshot.metadata.fromCache), onError);
  },
  /** Organização: conta Pix da NVU cadastrada (só o Sênior lê pelas regras). */
  async loadPixReceiver(): Promise<{ type: string; key: string; holder: string; city: string } | null> {
    const snapshot = await getDoc(doc(db, "competition_settings", "pix_receiver"));
    if (!snapshot.exists()) return null;
    return { type: String(snapshot.get("type") || ""), key: String(snapshot.get("key") || ""), holder: String(snapshot.get("holder") || ""), city: String(snapshot.get("city") || "") };
  },
  subscribeSettings({ onData, onError }: Handlers<Settings>): Unsubscribe {
    return onSnapshot(doc(db, "competition_settings", "global"), snapshot => onData(normalizeSettings(snapshot.exists() ? snapshot.data() : undefined), snapshot.metadata.fromCache), onError);
  },
  /** Um pagamento (quem paga acompanha o Pix até a NVU confirmar). */
  subscribePayment(paymentId: string, { onData, onError }: Handlers<PaymentView | null>): Unsubscribe {
    return onSnapshot(doc(db, "competition_payments", paymentId), snapshot => onData(snapshot.exists() ? normalizePayment(snapshot.id, snapshot.data()) : null, snapshot.metadata.fromCache), onError);
  },
  /** Pagamentos da pessoa (sem ordenar no servidor: não exige índice). */
  subscribeMyPayments(uid: string, { onData, onError }: Handlers<PaymentView[]>): Unsubscribe {
    return onSnapshot(query(collection(db, "competition_payments"), where("ownerId", "==", uid), limit(100)),
      snapshot => onData(snapshot.docs.map(item => normalizePayment(item.id, item.data())).sort((a, b) => b.createdAtMs - a.createdAtMs), snapshot.metadata.fromCache), onError);
  },
  /** Organização: comprovantes aguardando conferência (os mais antigos primeiro). */
  subscribePaymentsToReview({ onData, onError }: Handlers<PaymentView[]>): Unsubscribe {
    return onSnapshot(query(collection(db, "competition_payments"), where("state", "==", "proof_sent"), limit(80)),
      snapshot => onData(snapshot.docs.map(item => normalizePayment(item.id, item.data())).sort((a, b) => (a.proof?.sentAtMs || a.createdAtMs) - (b.proof?.sentAtMs || b.createdAtMs)), snapshot.metadata.fromCache), onError);
  },
  /** Organização: pagamentos Pix ainda em aberto (sem comprovante) e confirmados não usados — para conciliar. */
  subscribePaymentsRecent({ onData, onError }: Handlers<PaymentView[]>): Unsubscribe {
    return onSnapshot(query(collection(db, "competition_payments"), orderBy("createdAtMs", "desc"), limit(200)),
      snapshot => onData(snapshot.docs.map(item => normalizePayment(item.id, item.data())).sort((a, b) => b.createdAtMs - a.createdAtMs), snapshot.metadata.fromCache), onError);
  },
  /** Organização: livro-razão (retenções, prêmios, devoluções e taxas). */
  subscribeLedger({ onData, onError }: Handlers<LedgerRow[]>): Unsubscribe {
    return onSnapshot(query(collection(db, "competition_ledger"), orderBy("createdAtMs", "desc"), limit(300)),
      snapshot => onData(snapshot.docs.map(item => ({ id: item.id, competitionId: String(item.get("competitionId") || ""), userId: String(item.get("userId") || ""), type: item.get("type"), amountCents: Number(item.get("amountCents")) || 0, environment: item.get("environment") === "live" ? "live" : "test", createdAtMs: Number(item.get("createdAtMs")) || 0 }) as LedgerRow).sort((a, b) => b.createdAtMs - a.createdAtMs), snapshot.metadata.fromCache), onError);
  },
  /** Organização: pedidos de saque. */
  subscribePayouts({ onData, onError }: Handlers<PayoutRow[]>): Unsubscribe {
    return onSnapshot(query(collection(db, "competition_payouts"), orderBy("requestedAtMs", "desc"), limit(120)),
      snapshot => onData(snapshot.docs.map(item => ({ id: item.id, userId: String(item.get("userId") || ""), userName: String(item.get("userName") || ""), amountCents: Number(item.get("amountCents")) || 0, weekKey: String(item.get("weekKey") || ""), state: item.get("state") === "paid" || item.get("state") === "failed" ? item.get("state") : "requested", environment: item.get("environment") === "live" ? "live" : "test", reference: String(item.get("reference") || ""), failReason: String(item.get("failReason") || ""), requestedAtMs: Number(item.get("requestedAtMs")) || 0, pixType: String(item.get("pixType") || ""), pixMasked: String(item.get("pixMasked") || ""), pixKey: String(item.get("pixKey") || "") }) as PayoutRow).sort((a, b) => b.requestedAtMs - a.requestedAtMs), snapshot.metadata.fromCache), onError);
  },
  /** Motoristas de uma empresa (perfis públicos), para escolher o representante no confronto de empresas. */
  async loadCompanyDrivers(companyId: string): Promise<{ uid: string; name: string }[]> {
    const snapshot = await getDocs(query(collection(db, "public_users"), where("companyId", "==", companyId), limit(40)));
    return snapshot.docs.filter(row => row.get("deleted") !== true && String(row.get("status") || "") !== "inactive").map(row => ({ uid: row.id, name: String(row.get("name") || "Motorista") }));
  },
  /** Histórico paginado (20 por página) com filtros de modalidade, simulador, período e situação; o resultado (vitória/derrota/empate) filtra na tela. */
  async loadHistory(uid: string, filters: HistoryFilters, cursor: DocumentSnapshot | null, pageSize = 20): Promise<{ rows: Competition[]; cursor: DocumentSnapshot | null; done: boolean }> {
    const parts = [where("participantIds", "array-contains", uid), where("status", "in", filters.status ? [filters.status] : FINISHED_STATUSES)];
    if (filters.modality) parts.push(where("modality", "==", filters.modality));
    if (filters.simulatorId) parts.push(where("simulatorId", "==", filters.simulatorId));
    if (filters.fromMs) parts.push(where("endsAtMs", ">=", filters.fromMs));
    if (filters.toMs) parts.push(where("endsAtMs", "<=", filters.toMs));
    const snapshot = await getDocs(query(collection(db, "competitions"), ...parts, orderBy("endsAtMs", "desc"), ...(cursor ? [startAfter(cursor)] : []), limit(pageSize)));
    return { rows: snapshot.docs.map(item => normalizeCompetition(item.id, item.data())), cursor: snapshot.docs.at(-1) || null, done: snapshot.docs.length < pageSize };
  },
};
