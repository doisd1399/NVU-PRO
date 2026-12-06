import { normalizeCompetition, normalizePassOrder, normalizeProgress, normalizeSettings } from "../../../src/lib/competitions";
import { normalizePayment } from "../../../src/lib/competitionMoney";
type G = { __ctx: Record<string, any>; __calls: { name: string; args: unknown[] }[] };
const g = () => globalThis as unknown as G;
const record = (name: string, ...args: unknown[]) => { g().__calls.push({ name, args }); return Promise.resolve({ success: true, competitionId: "ch_new", replayed: false, status: "confirmed", applied: false, declined: false, eligibility: "eligible", credited: g().__ctx.credited ?? 1, orderId: "po_1", environment: "test", amountCents: 2500, weekKey: "2026-11-30", throttled: false, eventId: "ev_1", proposalId: "pr_1", version: 2, favorites: [], autoApproved: g().__ctx.autoApproved === true, reasons: g().__ctx.reasons ?? [] }); };
const emit = <T,>(onData: (value: T, cache: boolean) => void, value: T, cache = false) => { const timer = setTimeout(() => onData(value, cache), 0); return () => clearTimeout(timer); };
export const competitionService = {
  newRequestId: () => "req-fixed",
  /** `__ctx.profilePending`: o servidor não responde (para ver a Garagem guardada no aparelho / o "Carregando"). */
  profile: (kind: string, id: string) => g().__ctx.profilePending ? new Promise(() => undefined) : Promise.resolve(g().__ctx.profiles[`${kind}:${id}`]),
  buyPassesWithWallet: (...a: unknown[]) => g().__ctx.walletError ? Promise.reject(g().__ctx.walletError) : record("buyPassesWithWallet", ...a).then(r => ({ ...r, credited: Number(a[0]) || 1, totalCents: 0, environment: g().__ctx.orderEnv || "test" })),
  setFavorites: (...a: unknown[]) => record("setFavorites", ...a), create: (...a: unknown[]) => g().__ctx.createError ? Promise.reject(g().__ctx.createError) : record("create", ...a), respond: (...a: unknown[]) => record("respond", ...a), joinRoom: (...a: unknown[]) => g().__ctx.joinError ? Promise.reject(g().__ctx.joinError) : record("joinRoom", ...a), listRooms: (...a: unknown[]) => record("listRooms", ...a).then(r => ({ ...r, rooms: g().__ctx.rooms || [] })), authorize: (...a: unknown[]) => record("authorize", ...a),
  propose: (...a: unknown[]) => record("propose", ...a), respondProposal: (...a: unknown[]) => record("respondProposal", ...a), confirmPresence: (...a: unknown[]) => record("confirmPresence", ...a), cancel: (...a: unknown[]) => record("cancel", ...a),
  syncProgress: (...a: unknown[]) => record("syncProgress", ...a), contest: (...a: unknown[]) => record("contest", ...a), resolveContest: (...a: unknown[]) => record("resolveContest", ...a), homologate: (...a: unknown[]) => record("homologate", ...a),
  saveSettings: (...a: unknown[]) => record("saveSettings", ...a), saveEvent: (...a: unknown[]) => record("saveEvent", ...a), publishEvent: (...a: unknown[]) => record("publishEvent", ...a), cancelEvent: (...a: unknown[]) => record("cancelEvent", ...a),
  join: (...a: unknown[]) => record("join", ...a), leave: (...a: unknown[]) => record("leave", ...a), buyPasses: (...a: unknown[]) => record("buyPasses", ...a).then(r => ({ ...r, environment: g().__ctx.orderEnv || "test", totalCents: g().__ctx.orderTotal, pix: g().__ctx.orderPix || null })),
  declareOrderPaid: (...a: unknown[]) => record("declareOrderPaid", ...a), cancelOrder: (...a: unknown[]) => record("cancelOrder", ...a),
  savePixReceiver: (...a: unknown[]) => record("savePixReceiver", ...a), confirmPixOrder: (...a: unknown[]) => record("confirmPixOrder", ...a),
  // pedido em tempo real: o teste empurra mudanças com window.__pushOrder(id, dados)
  subscribeOrder: (id: string, h: { onData: (v: any, c: boolean) => void }) => { const subs = ((globalThis as any).__orderSubs ||= {}); (subs[id] ||= []).push(h.onData);
    (globalThis as any).__pushOrder = (orderId: string, data: any) => (subs[orderId] || []).forEach((fn: any) => fn(normalizePassOrder(orderId, data), false));
    const data = g().__ctx.orders?.[id]; return data ? emit(h.onData, normalizePassOrder(id, data)) : () => undefined; },
  subscribeMyOpenOrders: (_uid: string, h: { onData: (v: any, c: boolean) => void }) => emit(h.onData, (g().__ctx.openOrders || []).map((d: any) => normalizePassOrder(d.id, d))), confirmSandboxOrder: (...a: unknown[]) => record("confirmSandboxOrder", ...a),
  refund: (...a: unknown[]) => record("refund", ...a), requestPayout: (...a: unknown[]) => record("requestPayout", ...a), settlePayout: (...a: unknown[]) => record("settlePayout", ...a),
  // dinheiro da Arena
  moneyConfig: () => Promise.resolve(g().__ctx.money || { success: true, available: false, environment: "test", minAppVersion: 658, walletCents: 0, dailyRemainingCents: 0, saque: { minCents: 2000 } }),
  createPayment: (...a: unknown[]) => g().__ctx.payError ? Promise.reject(g().__ctx.payError) : record("createPayment", ...a).then(r => ({ ...r, paymentId: "pay_1", state: "awaiting_payment", provider: "sandbox", amountCents: 1000, pix: null, ...(g().__ctx.payResult || {}) })),
  confirmPaymentSandbox: (...a: unknown[]) => record("confirmPaymentSandbox", ...a), cancelPayment: (...a: unknown[]) => record("cancelPayment", ...a), submitPaymentProof: (...a: unknown[]) => record("submitPaymentProof", ...a), refundPayment: (...a: unknown[]) => record("refundPayment", ...a),
  subscribeMyPayments: (_uid: string, h: { onData: (v: any, c: boolean) => void }) => emit(h.onData, (g().__ctx.payments || []).map((d: any) => normalizePayment(d.id, d))),
  subscribePayment: (id: string, h: { onData: (v: any, c: boolean) => void }) => { const subs = ((globalThis as any).__paySubs ||= {}); (subs[id] ||= []).push(h.onData);
    (globalThis as any).__pushPayment = (paymentId: string, data: any) => (subs[paymentId] || []).forEach((fn: any) => fn(normalizePayment(paymentId, data), false));
    const data = (g().__ctx.payments || []).find((d: any) => d.id === id); return data ? emit(h.onData, normalizePayment(id, data)) : () => undefined; },
  subscribeMine: (_uid: string, h: { onData: (v: any, c: boolean) => void }) => emit(h.onData, g().__ctx.mine.map((d: any) => normalizeCompetition(d.id, d)), Boolean(g().__ctx.fromCache)),
  subscribeEvents: (h: { onData: (v: any, c: boolean) => void }) => emit(h.onData, g().__ctx.events.map((d: any) => normalizeCompetition(d.id, d))),
  subscribeEventDrafts: (h: { onData: (v: any, c: boolean) => void }) => emit(h.onData, (g().__ctx.drafts || []).map((d: any) => normalizeCompetition(d.id, d))),
  subscribeCompetition: (id: string, h: { onData: (v: any, c: boolean) => void }) => emit(h.onData, g().__ctx.competitions[id] ? normalizeCompetition(id, g().__ctx.competitions[id]) : null),
  subscribeProgress: (id: string, h: { onData: (v: any, c: boolean) => void }) => emit(h.onData, normalizeProgress(g().__ctx.progress?.[id])),
  subscribePasses: (_uid: string, h: { onData: (v: any, c: boolean) => void }) => emit(h.onData, g().__ctx.passes),
  subscribeWallet: (_uid: string, h: { onData: (v: any, c: boolean) => void }) => emit(h.onData, g().__ctx.wallet),
  subscribeSettings: (h: { onData: (v: any, c: boolean) => void }) => emit(h.onData, normalizeSettings(g().__ctx.settings)),
  loadCompanyDrivers: (id: string) => Promise.resolve(g().__ctx.drivers?.[id] || []),
  loadHistory: () => Promise.resolve({ rows: (g().__ctx.history || []).map((d: any) => normalizeCompetition(d.id, d)), cursor: null, done: true }),
};
