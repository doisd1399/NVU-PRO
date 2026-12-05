/**
 * Arena com dinheiro — contas e tipos de EXIBIÇÃO no aplicativo. Quem decide é sempre o servidor (`functions/src/competitionMoney.ts`);
 * aqui só se espelham as contas para mostrar a prévia antes de pagar (um teste compara os dois lados) e se leem os documentos gravados.
 * Tudo em centavos inteiros. Nada aqui move dinheiro.
 */
export type MoneyEnvironment = "test" | "live";
export type MoneyTier = { id: string; label: string; stakeCents: number };
export type MoneyBracket = { from: number; to: number; shares: number[] };
export type MoneyLimits = { dailyCents: number; pairPerDay: number; pairGapMin: number };
/** O que o servidor entrega para desenhar as telas do dinheiro (`getCompetitionMoneyConfig`). Sem `desafio`/`evento` quando a pessoa não está liberada. */
export type MoneyConfig = {
  available: boolean; environment: MoneyEnvironment; minAppVersion: number; walletCents: number; dailyRemainingCents: number; saque: { minCents: number };
  desafio?: { tiers: MoneyTier[]; feeBps: number; durationsMin: number[] };
  evento?: { entryCents: number[]; feeBps: number; minParticipants: number; capacity: number; brackets: MoneyBracket[] };
};
/** Parâmetros completos (só a organização): chave geral, piloto, níveis, taxas, vagas, faixas, saque e limites. */
export type MoneySettingsFull = {
  enabled: boolean; pilotUids: string[];
  desafio: { tiers: MoneyTier[]; feeBps: number; durationsMin: number[] };
  evento: { entryCents: number[]; feeBps: number; minParticipants: number; capacity: number; brackets: MoneyBracket[] };
  saque: { minCents: number }; limites: MoneyLimits;
};
export const EMPTY_MONEY_CONFIG: MoneyConfig = { available: false, environment: "test", minAppVersion: 658, walletCents: 0, dailyRemainingCents: 0, saque: { minCents: 2000 } };

export type HoldView = { paymentId: string; amountCents: number; state: "held" | "refunded" | "settled"; atMs: number };
/** Retrato do dinheiro gravado em um desafio/evento no momento em que nasceu (parâmetros posteriores não o alteram). */
export type MoneyInfo = {
  kind: "challenge" | "event"; environment: MoneyEnvironment; feeBps: number; holds: Record<string, HoldView>;
  tierId: string; stakeCents: number; minDurationMs: number;
  entryCents: number; minParticipants: number; capacity: number; brackets: MoneyBracket[];
  settled: { atMs: number; feeCents: number; reason: string } | null;
};
export type MoneyProjection = { reason: "winner" | "draw" | "refund_all"; feeCents: number; entries: Record<string, { kind: "prize" | "refund"; amountCents: number }> };

const num = (value: unknown, fallback = 0): number => typeof value === "number" && Number.isFinite(value) ? value : fallback;
const rec = (value: unknown): Record<string, any> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, any> : {};

export function normalizeMoney(raw: unknown): MoneyInfo | null {
  const m = rec(raw);
  if (m.kind !== "challenge" && m.kind !== "event") return null;
  const holds: Record<string, HoldView> = {};
  for (const [uid, value] of Object.entries(rec(m.holds))) {
    const h = rec(value);
    holds[uid] = { paymentId: String(h.paymentId || ""), amountCents: num(h.amountCents), state: h.state === "refunded" || h.state === "settled" ? h.state : "held", atMs: num(h.atMs) };
  }
  const settled = rec(m.settled);
  return {
    kind: m.kind, environment: m.environment === "live" ? "live" : "test", feeBps: num(m.feeBps), holds,
    tierId: String(m.tierId || ""), stakeCents: num(m.stakeCents), minDurationMs: num(m.minDurationMs),
    entryCents: num(m.entryCents), minParticipants: num(m.minParticipants), capacity: num(m.capacity),
    brackets: (Array.isArray(m.brackets) ? m.brackets : []).map((b: any) => ({ from: num(b?.from), to: num(b?.to), shares: (Array.isArray(b?.shares) ? b.shares : []).map((x: unknown) => num(x)) })),
    settled: settled.atMs ? { atMs: num(settled.atMs), feeCents: num(settled.feeCents), reason: String(settled.reason || "") } : null,
  };
}
export function normalizeProjection(raw: unknown): MoneyProjection | null {
  const p = rec(raw);
  if (!p.reason) return null;
  const entries: MoneyProjection["entries"] = {};
  for (const [uid, value] of Object.entries(rec(p.entries))) { const e = rec(value); entries[uid] = { kind: e.kind === "refund" ? "refund" : "prize", amountCents: num(e.amountCents) }; }
  return { reason: p.reason === "draw" || p.reason === "refund_all" ? p.reason : "winner", feeCents: num(p.feeCents), entries };
}

// ───────────────────────── Contas (espelho do servidor) ─────────────────────────
/** Taxa em centavos: meia unidade para cima ("3,00", "4,50", "6,00" nos três níveis). */
export const feeCents = (grossCents: number, feeBps: number): number => Math.floor((grossCents * feeBps + 5000) / 10_000);

/** O que cada lado recebe se vencer, perder ou empatar — mostrado antes de aceitar. `participants` = quantas pessoas colocam o valor. */
export function tierPreview(stakeCents: number, feeBps: number, participants = 2, winners = 1) {
  const gross = stakeCents * participants, fee = feeCents(gross, feeBps), net = gross - fee, win = Math.floor(net / winners);
  const profit = win - stakeCents;
  return { grossCents: gross, feeCents: fee, winCents: win, profitCents: profit, profitPct: stakeCents ? Math.round((profit / stakeCents) * 100) : 0, lossCents: -stakeCents, breakEvenPct: win ? Math.round((stakeCents / win) * 100) : 0 };
}
export const bracketFor = (brackets: MoneyBracket[], count: number): MoneyBracket | null => brackets.find(b => count >= b.from && count <= b.to) || null;
export function eventPot(entryCents: number, count: number, feeBps: number) {
  const gross = entryCents * count, fee = feeCents(gross, feeBps);
  return { grossCents: gross, feeCents: fee, potCents: gross - fee };
}
/** Valor de cada colocação (1º, 2º…): centavos para baixo e a sobra vai ao 1º — a mesma regra do servidor. */
export function prizeTable(potCents: number, shares: number[]): number[] {
  const slots = shares.map(share => Math.floor(potCents * share / 100));
  if (slots.length) slots[0] += potCents - slots.reduce((a, b) => a + b, 0);
  return slots;
}
/** Tabela mostrada na tela do evento para o número ATUAL de inscritos (ou o mínimo, antes de haver inscritos). */
export function eventTable(money: Pick<MoneyInfo, "entryCents" | "feeBps" | "brackets" | "minParticipants" | "capacity">, count: number) {
  const bracket = bracketFor(money.brackets, count);
  const pot = eventPot(money.entryCents, count, money.feeBps), prizes = bracket ? prizeTable(pot.potCents, bracket.shares) : [];
  return { count, bracket, ...pot, prizes, missing: Math.max(0, money.minParticipants - count), full: count >= money.capacity };
}
/** Estimativa da faixa seguinte: quantas inscrições faltam para o pote subir de faixa. */
export function nextBracket(brackets: MoneyBracket[], count: number): MoneyBracket | null {
  return [...brackets].sort((a, b) => a.from - b.from).find(b => b.from > count) || null;
}

// ───────────────────────── Pagamentos ─────────────────────────
export type PaymentState = "awaiting_payment" | "proof_sent" | "confirmed" | "rejected" | "canceled" | "spent" | "refunded";
export type PaymentView = {
  id: string; ownerId: string; ownerName: string; purpose: "stake" | "event_entry"; tierId: string; amountCents: number; competitionId: string;
  environment: MoneyEnvironment; provider: "pix" | "sandbox" | "wallet"; state: PaymentState; rejectedReason: string;
  pix: { code: string; reference: string; holder: string; keyMasked: string; keyType: string } | null;
  proof: { storagePath: string; sha256: string; e2eId: string; sentAtMs: number } | null;
  checks: { duplicateHash: boolean; duplicateTransaction: boolean };
  createdAtMs: number; updatedAtMs: number; confirmedAtMs: number;
};
const PAYMENT_STATES: PaymentState[] = ["awaiting_payment", "proof_sent", "confirmed", "rejected", "canceled", "spent", "refunded"];
export function normalizePayment(id: string, data: Record<string, any> | undefined): PaymentView {
  const d = rec(data), pix = rec(d.pix), proof = rec(d.proof), checks = rec(d.checks);
  return {
    id, ownerId: String(d.ownerId || ""), ownerName: String(d.ownerName || ""), purpose: d.purpose === "event_entry" ? "event_entry" : "stake", tierId: String(d.tierId || ""), amountCents: num(d.amountCents),
    competitionId: String(d.competitionId || ""), environment: d.environment === "live" ? "live" : "test", provider: d.provider === "pix" || d.provider === "wallet" ? d.provider : "sandbox",
    state: PAYMENT_STATES.includes(d.state) ? d.state : "awaiting_payment", rejectedReason: String(d.rejectedReason || ""),
    pix: typeof pix.code === "string" && pix.code ? { code: pix.code, reference: String(pix.reference || ""), holder: String(pix.holder || ""), keyMasked: String(pix.keyMasked || ""), keyType: String(pix.keyType || "") } : null,
    proof: proof.storagePath ? { storagePath: String(proof.storagePath), sha256: String(proof.sha256 || ""), e2eId: String(proof.e2eId || ""), sentAtMs: num(proof.sentAtMs) } : null,
    checks: { duplicateHash: checks.duplicateHash === true, duplicateTransaction: checks.duplicateTransaction === true },
    createdAtMs: num(d.createdAtMs), updatedAtMs: num(d.updatedAtMs), confirmedAtMs: num(d.confirmedAtMs),
  };
}
export const PAYMENT_STATE_TEXT: Record<PaymentState, string> = {
  awaiting_payment: "Aguardando pagamento", proof_sent: "Comprovante em conferência", confirmed: "Pago", rejected: "Não confirmado", canceled: "Cancelado", spent: "Usado em disputa", refunded: "Devolvido",
};
/** Um pagamento confirmado e ainda não usado pode ser anexado a uma disputa. */
export const paymentUsable = (p: Pick<PaymentView, "state" | "competitionId">): boolean => p.state === "confirmed" && !p.competitionId;

/** Mensagem da tela quando o servidor pede o aceite dos termos (18+). */
export const TERMS_TEXT = "Tenho 18 anos ou mais e aceito os termos: disputa de habilidade entre motoristas, com taxa de organização da NVU; não é aposta nem jogo de azar. O valor fica retido até o resultado ser homologado e volta se a disputa não acontecer.";

export const reais = (cents: number): string => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format((cents || 0) / 100);
export const percentText = (bps: number): string => `${(bps / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
export const durationText = (min: number): string => min % 60 === 0 ? `${min / 60} h` : min > 60 ? `${Math.floor(min / 60)} h ${min % 60}` : `${min} min`;

/** Revanche: o que a tela de novo desafio recebe (por `location.state`) para repetir a disputa com as mesmas pessoas e o mesmo nível. O pagamento é sempre novo. */
export type RematchState = {
  modality: "duel" | "pairs"; opponents: { kind: "driver"; id: string; name: string; photoURL: string }[]; partner: { kind: "driver"; id: string; name: string; photoURL: string } | null;
  tierId: string; scoring: "trips" | "race"; goal: number; minValueCents: number | null;
};
