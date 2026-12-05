/**
 * Competições — dinheiro da Arena no servidor: parâmetros, pagamentos (Pix com comprovante, carteira ou simulado em testes), retenção
 * ("hold") dentro da competição, devolução, liquidação e livro-razão. SÓ o servidor mexe em dinheiro; o app pede e a função valida.
 *
 * Tudo nasce em ambiente de TESTES (`environment: "test"` em cada documento) e atrás da chave `competition_settings/money.enabled`
 * (desligada por padrão). Dinheiro real só depois da Fase 0 do plano (jurídico + provedor) — ver `docs/PLANO-IMPLEMENTACAO-ARENA-DINHEIRO.md`.
 *
 * Modelo: pagamento CONFIRMADO fica solto até ser ANEXADO a uma competição (retenção). Cada anexo grava um `hold` no livro-razão e no
 * documento da competição (`money.holds[uid]`). Cancelar, recusar, expirar ou não atingir o mínimo devolve para a carteira (`refund`).
 * Ao homologar, o vencedor recebe o total menos a taxa (`prize`), a NVU fica com a taxa (`fee`) e o empate devolve tudo.
 * Invariante por competição: hold = prize + refund + fee.
 */
import {
  COMPETITION_SETTINGS, COMPETITION_WALLET, PIX_RECEIVER_DOC, SETTINGS_DOC, digest, financeEnvironment, normalizeSettings, orderReference,
} from "./competitionPolicy";
import {
  COMPETITION_AUDIT, COMPETITION_LEDGER, COMPETITION_MONEY_PAIRS, COMPETITION_PAYMENTS, MONEY_SETTINGS_DOC, challengeSettlement, eventSettlement, ledgerId, normalizeMoneySettings, tierOf, type LedgerType, type MoneySettings, type Settlement,
} from "./competitionMoney";
import { buildPixBrCode } from "./pixBrCode";
import { maskPixKey } from "./rewardPolicy";
import { hasSeniorClaim } from "./authorization";
import { notify, requireOrganization, uidOf, type Context, type Data, type DB, type Env, type Tx } from "./competitionShared";
import { fail, id, text } from "./operationalCommandPolicy";

export type Environment = "test" | "live";
/** Versão mínima do aplicativo que sabe pagar e aceitar um desafio com valor (versionCode do Android). */
export const MIN_APP_VERSION = 658;
/** Versão dos termos aceitos (18+, sem aposta de azar: disputa de habilidade com taxa de organização) — gravada em cada pagamento. */
export const MONEY_TERMS_VERSION = 1;
const obj = (value: unknown): Data => value && typeof value === "object" && !Array.isArray(value) ? value as Data : {};
const clip = (value: unknown, max: number): string => text(value).replace(/\s+/g, " ").trim().slice(0, max);
const reais = (cents: number): string => `R$ ${(cents / 100).toFixed(2).replace(".", ",")}`;
const PROOF_STATES = ["awaiting_payment", "proof_sent"];

// ───────────────────────── Parâmetros ─────────────────────────
export async function readMoneySettings(db: DB): Promise<MoneySettings> {
  const data = (await db.collection(COMPETITION_SETTINGS).doc(MONEY_SETTINGS_DOC).get()).data();
  try { return normalizeMoneySettings(data || {}); } catch { return normalizeMoneySettings({}); }
}
export async function readFinance(db: DB): Promise<{ environment: Environment; providerConfigured: boolean }> {
  const settings = normalizeSettings((await db.collection(COMPETITION_SETTINGS).doc(SETTINGS_DOC).get()).data() || {});
  return { environment: financeEnvironment(settings), providerConfigured: Boolean(settings.providerConfigured) };
}
export const financeEnvironmentOf = async (db: DB): Promise<Environment> => (await readFinance(db)).environment;
export const moneyAllowedFor = (settings: Pick<MoneySettings, "enabled" | "pilotUids">, uid: string): boolean => settings.enabled || settings.pilotUids.includes(uid);

/** Auditoria de toda ação de gestão do dinheiro: quem, quando, antes e depois. */
export async function recordAudit(db: DB, env: Env, by: string, type: string, ref: string, before: unknown, after: unknown): Promise<void> {
  await db.collection(COMPETITION_AUDIT).doc(`${type}_${digest([ref, by, env.now]).slice(0, 24)}`).set({ type, by, ref, atMs: env.now, before: before ?? null, after: after ?? null }).catch(() => undefined);
}

/** Salva os parâmetros (só a organização). A chave geral, as pessoas do piloto, os níveis, taxas, vagas, faixas e o saque ficam aqui. */
export async function saveMoneySettings(db: DB, context: Context, input: unknown, env: Env) {
  const uid = requireOrganization(context);
  const settings = normalizeMoneySettings(obj(input).settings ?? input);
  const ref = db.collection(COMPETITION_SETTINGS).doc(MONEY_SETTINGS_DOC), before = (await ref.get()).data() || null;
  await ref.set({ ...settings, updatedAtMs: env.now, updatedBy: uid }, { merge: false });
  await recordAudit(db, env, uid, "money_settings", MONEY_SETTINGS_DOC, before, settings);
  return { success: true, settings };
}

/** Saldo da carteira que pode ser usado: entradas DISPONÍVEIS do ambiente atual (entrada sem ambiente, anterior a esta função, vale no atual). */
export function walletBalance(rows: { amountCents: number; environment?: string }[], environment: Environment): number {
  return rows.filter(row => (row.environment || environment) === environment).reduce((sum, row) => sum + (Number(row.amountCents) || 0), 0);
}

/** O que o aplicativo precisa para desenhar a tela de dinheiro. Nada de pessoas do piloto nem de configuração interna. */
export async function getMoneyConfig(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), settings = await readMoneySettings(db), environment = await financeEnvironmentOf(db), full = obj(input).full === true;
  if (full) requireOrganization(context);
  const available = moneyAllowedFor(settings, uid);
  const wallet = await db.collection(COMPETITION_WALLET).where("userId", "==", uid).where("state", "==", "available").limit(200).get();
  const walletCents = walletBalance(wallet.docs.map(row => ({ amountCents: Number(row.get("amountCents")), environment: text(row.get("environment")) || undefined })), environment);
  const spent = await dailyUsedCents(db, uid, env.now);
  const view = { available, environment, minAppVersion: MIN_APP_VERSION, walletCents, dailyRemainingCents: Math.max(0, settings.limites.dailyCents - spent), saque: settings.saque };
  if (!available && !full) return { success: true, ...view };
  const base = { desafio: settings.desafio, evento: settings.evento };
  return { success: true, ...view, ...base, ...(full ? { settings } : {}) };
}

// ───────────────────────── Pagamentos ─────────────────────────
export const paymentRef = (db: DB, paymentId: string) => db.collection(COMPETITION_PAYMENTS).doc(paymentId);

/** Soma dos pagamentos criados nas últimas 24 h (menos os cancelados/recusados): limite diário por pessoa. */
async function dailyUsedCents(db: DB, uid: string, now: number): Promise<number> {
  const rows = await db.collection(COMPETITION_PAYMENTS).where("ownerId", "==", uid).limit(200).get();
  return rows.docs.filter(row => Number(row.get("createdAtMs")) >= now - 86_400_000 && !["canceled", "rejected"].includes(text(row.get("state")))).reduce((sum, row) => sum + (Number(row.get("amountCents")) || 0), 0);
}

/**
 * Cria o pagamento (Pix com comprovante, carteira ou simulado em testes). O valor vem SEMPRE dos parâmetros (nível ou valor de inscrição
 * permitido) — nunca do aplicativo. Pedido com `requestId` fixo: repetir devolve o mesmo pagamento.
 */
export async function createCompetitionPayment(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), raw = obj(input), requestId = id(raw.requestId, "Pedido");
  const purpose = raw.purpose === "event_entry" ? "event_entry" : raw.purpose === "stake" ? "stake" : fail("invalid-argument", "Escolha o que está sendo pago (valor do desafio ou inscrição).");
  const method = raw.method === "wallet" ? "wallet" : "pix";
  const [settings, finance] = await Promise.all([readMoneySettings(db), readFinance(db)]), environment = finance.environment;
  if (!moneyAllowedFor(settings, uid)) fail("failed-precondition", "O dinheiro nas disputas ainda não está liberado para você.");
  if (raw.acceptTerms !== true) fail("failed-precondition", "TERMS_REQUIRED: Confirme que você tem 18 anos ou mais e aceite os termos das disputas com valor.");
  if (environment === "live" && method === "pix" && finance.providerConfigured) fail("failed-precondition", "O pagamento por provedor ainda não está habilitado para disputas. Use a carteira ou tente mais tarde.");
  let amountCents = 0, tierId = "";
  if (purpose === "stake") {
    const tier = tierOf(settings, text(raw.tierId)) || fail("invalid-argument", "Escolha o nível do desafio.");
    amountCents = tier.stakeCents; tierId = tier.id;
  } else {
    amountCents = Number(raw.entryCents);
    if (!settings.evento.entryCents.includes(amountCents)) fail("invalid-argument", "Escolha um dos valores de inscrição do evento.");
  }
  const paymentId = `pay_${digest([uid, requestId]).slice(0, 40)}`;
  const used = await dailyUsedCents(db, uid, env.now);
  const existing = (await paymentRef(db, paymentId).get()).data();
  if (!existing && used + amountCents > settings.limites.dailyCents) fail("resource-exhausted", `Limite diário de ${reais(settings.limites.dailyCents)} em disputas atingido. Tente de novo amanhã.`);
  const [receiverSnap, buyer] = await Promise.all([environment === "live" && method === "pix" ? db.collection(COMPETITION_SETTINGS).doc(PIX_RECEIVER_DOC).get() : Promise.resolve(null), db.collection("users").doc(uid).get()]);
  let pix: Data | null = null;
  if (environment === "live" && method === "pix") {
    const receiver = receiverSnap?.exists ? receiverSnap.data() || {} : null;
    if (!receiver || !text(receiver.key)) fail("failed-precondition", "A conta Pix da NVU ainda não foi cadastrada. Tente mais tarde.");
    const reference = orderReference(paymentId);
    pix = { code: buildPixBrCode({ key: text(receiver!.key), amountCents, name: text(receiver!.holder) || "NVU", city: text(receiver!.city) || "BRASIL", txid: reference }), reference, holder: text(receiver!.holder), keyType: text(receiver!.type), keyMasked: maskPixKey(text(receiver!.type), text(receiver!.key)) };
  }
  const ownerName = clip(buyer.get("name") || buyer.get("displayName"), 80);
  return db.runTransaction(async tx => {
    const ref = paymentRef(db, paymentId);
    const walletRows = method === "wallet" ? await tx.get(db.collection(COMPETITION_WALLET).where("userId", "==", uid).where("state", "==", "available").limit(200)) : null;
    const snap = await tx.get(ref);
    if (snap.exists) {
      if (snap.get("ownerId") !== uid) fail("permission-denied", "Pedido inválido.");
      return { success: true, paymentId, replayed: true, state: snap.get("state"), environment: snap.get("environment"), provider: snap.get("provider"), pix: snap.get("pix") || null, amountCents: Number(snap.get("amountCents")) };
    }
    const doc: Data = { ownerId: uid, ownerName, purpose, tierId, amountCents, competitionId: "", environment, provider: method === "wallet" ? "wallet" : environment === "live" ? "pix" : "sandbox", state: "awaiting_payment",
      pix, proof: null, checks: {}, terms: { version: MONEY_TERMS_VERSION, acceptedAtMs: env.now }, createdAtMs: env.now, updatedAtMs: env.now, confirmedAtMs: 0, attachedAtMs: 0 };
    if (method === "wallet") {
      const balance = walletBalance((walletRows!.docs).map(row => ({ amountCents: Number(row.get("amountCents")), environment: text(row.get("environment")) || undefined })), environment);
      if (balance < amountCents) fail("failed-precondition", `Saldo insuficiente na carteira (${reais(Math.max(0, balance))}).`);
      // Gasto da carteira: entrada NEGATIVA disponível, que o saque (e o saldo) somam junto das demais.
      tx.create(db.collection(COMPETITION_WALLET).doc(`spend_${paymentId}`), { userId: uid, competitionId: "", kind: "spend", amountCents: -amountCents, state: "available", payoutId: null, paymentId, environment, createdAtMs: env.now, updatedAtMs: env.now });
      doc.state = "confirmed"; doc.confirmedAtMs = env.now; doc.confirmedBy = "wallet";
    }
    tx.create(ref, doc);
    return { success: true, paymentId, replayed: false, state: doc.state, environment, provider: doc.provider, pix, amountCents };
  });
}

/** Confirmação SIMULADA (ambiente de testes): quem fez o pedido ou a organização. Pagamento real nunca passa por aqui. */
export async function confirmCompetitionPaymentSandbox(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), paymentId = id(obj(input).paymentId, "Pagamento");
  return db.runTransaction(async tx => {
    const ref = paymentRef(db, paymentId), snap = await tx.get(ref);
    if (!snap.exists) fail("not-found", "O pagamento não foi encontrado.");
    if (snap.get("environment") !== "test" || snap.get("provider") !== "sandbox") fail("failed-precondition", "Este pagamento é real: só a conferência da NVU o confirma.");
    if (snap.get("ownerId") !== uid && !hasSeniorClaim(context)) fail("permission-denied", "Só quem fez o pedido (ou a organização) conclui o pagamento simulado.");
    if (snap.get("state") === "confirmed") return { success: true, replayed: true, state: "confirmed" };
    if (!PROOF_STATES.includes(text(snap.get("state")))) fail("failed-precondition", "Este pagamento não está aguardando confirmação.");
    tx.update(ref, { state: "confirmed", confirmedAtMs: env.now, confirmedBy: `sandbox:${uid}`, updatedAtMs: env.now });
    return { success: true, replayed: false, state: "confirmed" };
  });
}

/** Gestores do Painel Sênior (todos que têm o papel de Sênior): recebem os avisos de comprovante e de saque. */
export async function seniorUids(db: DB): Promise<string[]> {
  const [byRoles, byRole] = await Promise.all([db.collection("users").where("roles", "array-contains", "senior").limit(50).get(), db.collection("users").where("role", "==", "senior").limit(50).get()]);
  return [...new Set([...byRoles.docs, ...byRole.docs].filter(row => !["suspended", "deleted", "blocked"].includes(text(row.get("status")))).map(row => row.id))];
}

const SHA256 = /^[a-f0-9]{64}$/;
/**
 * Comprovante do Pix: o arquivo já foi enviado pelo aplicativo ao armazenamento (pasta do próprio usuário); aqui só entra a referência, o
 * hash e, se houver, a identificação da transação. Duplicidade (mesmo hash ou mesma transação em OUTRO pagamento) é marcada para a
 * conferência — nunca confirma nada sozinha. Avisa TODOS os gestores Sênior.
 */
export async function submitCompetitionPaymentProof(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), raw = obj(input), paymentId = id(raw.paymentId, "Pagamento");
  const storagePath = clip(raw.storagePath, 300), sha256 = text(raw.sha256).toLowerCase(), e2eId = clip(raw.e2eId, 64);
  if (!storagePath.startsWith(`competition_proofs/${uid}/${paymentId}`) || storagePath.includes("..")) fail("invalid-argument", "O comprovante precisa ser enviado pelo aplicativo.");
  if (!SHA256.test(sha256)) fail("invalid-argument", "Não foi possível identificar o arquivo do comprovante.");
  const [sameHash, sameE2e] = await Promise.all([
    db.collection(COMPETITION_PAYMENTS).where("proof.sha256", "==", sha256).limit(5).get(),
    e2eId ? db.collection(COMPETITION_PAYMENTS).where("proof.e2eId", "==", e2eId).limit(5).get() : Promise.resolve(null),
  ]);
  const out = await db.runTransaction(async tx => {
    const ref = paymentRef(db, paymentId), snap = await tx.get(ref);
    if (!snap.exists || snap.get("ownerId") !== uid) fail("not-found", "O pagamento não foi encontrado.");
    if (snap.get("provider") !== "pix") fail("failed-precondition", "Este pagamento não é por Pix.");
    if (!PROOF_STATES.includes(text(snap.get("state")))) return { replayed: true, state: text(snap.get("state")), owner: text(snap.get("ownerName")), amountCents: Number(snap.get("amountCents")), first: false };
    const first = !snap.get("proof");
    const checks = { duplicateHash: sameHash.docs.some(row => row.id !== paymentId), duplicateTransaction: Boolean(sameE2e?.docs.some(row => row.id !== paymentId)), amountCents: Number(snap.get("amountCents")), at: env.now };
    tx.update(ref, { proof: { storagePath, sha256, e2eId, sentAtMs: env.now }, checks, state: "proof_sent", updatedAtMs: env.now });
    return { replayed: false, state: "proof_sent", owner: text(snap.get("ownerName")), amountCents: Number(snap.get("amountCents")), first, flagged: checks.duplicateHash || checks.duplicateTransaction };
  });
  if (out.first && !out.replayed) await notify(db, env, await seniorUids(db), { type: "COMPETITION_PAYMENT_PROOF", competitionId: "", refKey: paymentId, target: "corporate", title: "Comprovante recebido",
    message: `${out.owner || "Um motorista"} enviou o comprovante de ${reais(out.amountCents)}${out.flagged ? " (atenção: possível comprovante repetido)" : ""}. Confira em Financeiro da Arena.` });
  return { success: true, replayed: out.replayed, state: out.state };
}

/** A organização confere o Pix no extrato (valor e código do pedido) e confirma ou recusa (com motivo). Ação auditada. */
export async function reviewCompetitionPayment(db: DB, context: Context, input: unknown, env: Env) {
  const uid = requireOrganization(context), raw = obj(input), paymentId = id(raw.paymentId, "Pagamento"), decision = text(raw.decision);
  if (!["confirm", "reject"].includes(decision)) fail("invalid-argument", "Decisão inválida (confirmar ou recusar).");
  const reason = clip(raw.reason, 200);
  if (decision === "reject" && reason.length < 3) fail("invalid-argument", "Informe o motivo da recusa.");
  const out = await db.runTransaction(async tx => {
    const ref = paymentRef(db, paymentId), snap = await tx.get(ref);
    if (!snap.exists) fail("not-found", "O pagamento não foi encontrado.");
    const p = snap.data() || {};
    if (p.provider !== "pix" || p.environment !== "live") fail("failed-precondition", "Só pagamentos por Pix real são conferidos aqui.");
    const target = decision === "confirm" ? "confirmed" : "rejected";
    if (p.state === target) return { replayed: true, p };
    if (!PROOF_STATES.includes(text(p.state))) fail("failed-precondition", "Este pagamento já foi encerrado.");
    tx.update(ref, decision === "confirm" ? { state: "confirmed", confirmedAtMs: env.now, confirmedBy: uid, updatedAtMs: env.now } : { state: "rejected", rejectedReason: reason, rejectedBy: uid, rejectedAtMs: env.now, updatedAtMs: env.now });
    return { replayed: false, p };
  });
  if (!out.replayed) {
    await recordAudit(db, env, uid, `payment_${decision}`, paymentId, { state: out.p.state }, { decision, reason });
    await notify(db, env, [text(out.p.ownerId)], decision === "confirm"
      ? { type: "COMPETITION_PAYMENT_CONFIRMED", competitionId: "", refKey: paymentId, title: "Pagamento confirmado", message: `A NVU confirmou seu Pix de ${reais(Number(out.p.amountCents))}. Volte à Arena para concluir.` }
      : { type: "COMPETITION_PAYMENT_REJECTED", competitionId: "", refKey: paymentId, title: "Pagamento não confirmado", message: `A NVU não conseguiu confirmar seu Pix de ${reais(Number(out.p.amountCents))}: ${reason}` });
  }
  return { success: true, replayed: out.replayed, state: decision === "confirm" ? "confirmed" : "rejected" };
}

/** Cancela um pagamento ainda não pago (antes do comprovante): quem pediu ou a organização. */
export async function cancelCompetitionPayment(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), paymentId = id(obj(input).paymentId, "Pagamento");
  return db.runTransaction(async tx => {
    const ref = paymentRef(db, paymentId), snap = await tx.get(ref);
    if (!snap.exists || (snap.get("ownerId") !== uid && !hasSeniorClaim(context))) fail("not-found", "O pagamento não foi encontrado.");
    if (snap.get("state") === "canceled") return { success: true, replayed: true };
    if (snap.get("state") !== "awaiting_payment") fail("failed-precondition", "Este pagamento já foi pago ou está em conferência e não pode ser cancelado.");
    tx.update(ref, { state: "canceled", canceledBy: uid, canceledAtMs: env.now, updatedAtMs: env.now });
    return { success: true, replayed: false };
  });
}

/** Devolve para a carteira um pagamento confirmado que não foi usado em nenhuma disputa. */
export async function refundCompetitionPayment(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), paymentId = id(obj(input).paymentId, "Pagamento");
  return db.runTransaction(async tx => {
    const ref = paymentRef(db, paymentId), snap = await tx.get(ref);
    if (!snap.exists || snap.get("ownerId") !== uid) fail("not-found", "O pagamento não foi encontrado.");
    if (snap.get("refundedAtMs")) return { success: true, replayed: true };
    if (snap.get("state") !== "confirmed" || snap.get("competitionId")) fail("failed-precondition", "Só dá para devolver um pagamento confirmado que ainda não entrou em uma disputa.");
    const amountCents = Number(snap.get("amountCents"));
    tx.update(ref, { refundedAtMs: env.now, competitionId: "", updatedAtMs: env.now, state: "refunded" });
    tx.set(db.collection(COMPETITION_WALLET).doc(`refund_${paymentId}`), { userId: uid, competitionId: "", kind: "refund", amountCents, state: "available", payoutId: null, paymentId, environment: snap.get("environment"), createdAtMs: env.now, updatedAtMs: env.now });
    return { success: true, replayed: false, amountCents };
  });
}

// ───────────────────────── Retenção, devolução e liquidação (dentro das transações das competições) ─────────────────────────
export type Hold = { paymentId: string; amountCents: number; state: "held" | "refunded" | "settled"; atMs: number };
export type MoneyDoc = {
  v: 1; kind: "challenge" | "event"; environment: Environment; minAppVersion: number; feeBps: number; holds: Record<string, Hold>;
  tierId?: string; stakeCents?: number; minDurationMs?: number;
  entryCents?: number; minParticipants?: number; capacity?: number; brackets?: { from: number; to: number; shares: number[] }[];
  settled?: { atMs: number; feeCents: number; reason: string };
};
export const moneyOf = (c: Data): MoneyDoc | null => c.money && typeof c.money === "object" ? c.money as MoneyDoc : null;
export const heldUids = (money: MoneyDoc | null): string[] => Object.entries(money?.holds || {}).filter(([, h]) => h.state === "held").map(([uid]) => uid);

/**
 * Lê o pagamento que vai ser anexado (leitura: fazer ANTES de qualquer escrita da transação). O pagamento precisa ser da pessoa, do tipo certo,
 * do valor exato, confirmado, do mesmo ambiente e ainda não usado.
 */
export async function readPaymentForHold(tx: Tx, db: DB, paymentId: string): Promise<FirebaseFirestore.DocumentSnapshot> {
  return tx.get(paymentRef(db, id(paymentId, "Pagamento")));
}
export function assertPaymentUsable(snap: FirebaseFirestore.DocumentSnapshot, req: { uid: string; purpose: "stake" | "event_entry"; amountCents: number; environment: Environment }): Data {
  if (!snap.exists) fail("not-found", "O pagamento não foi encontrado.");
  const p = snap.data() || {};
  if (p.ownerId !== req.uid) fail("permission-denied", "Este pagamento é de outra pessoa.");
  if (p.purpose !== req.purpose) fail("failed-precondition", "Este pagamento não é para este tipo de disputa.");
  if (Number(p.amountCents) !== req.amountCents) fail("failed-precondition", "O valor do pagamento não confere com o da disputa.");
  if (p.environment !== req.environment) fail("failed-precondition", "O pagamento é de outro ambiente (teste ou real).");
  if (p.state !== "confirmed") fail("failed-precondition", p.state === "proof_sent" ? "PAYMENT_PENDING: A NVU ainda está conferindo o seu Pix. Assim que confirmar, você poderá concluir." : "PAYMENT_REQUIRED: Conclua o pagamento para participar.");
  if (p.competitionId || p.refundedAtMs) fail("failed-precondition", "Este pagamento já foi usado. Faça um novo pagamento.");
  return p;
}
/** Anexa o pagamento à competição: marca o pagamento, grava o `hold` no livro-razão e devolve o `hold` para o documento da competição. */
export function writeHold(tx: Tx, db: DB, env: Env, snap: FirebaseFirestore.DocumentSnapshot, competitionId: string, uid: string, environment: Environment): Hold {
  const amountCents = Number(snap.get("amountCents"));
  tx.update(snap.ref, { competitionId, attachedAtMs: env.now, updatedAtMs: env.now });
  tx.set(db.collection(COMPETITION_LEDGER).doc(ledgerId(competitionId, "hold", snap.id)), { competitionId, userId: uid, type: "hold", amountCents, paymentId: snap.id, environment, createdAtMs: env.now });
  return { paymentId: snap.id, amountCents, state: "held", atMs: env.now };
}

const walletEntry = (db: DB, id: string) => db.collection(COMPETITION_WALLET).doc(id);
/**
 * Devolve TODAS as retenções ainda ativas (ou só as de `only`): entrada `refund` disponível na carteira + linha `refund` no livro-razão.
 * Os ids são fixos por pagamento e a retenção só devolve uma vez (estado `held` → `refunded` dentro da mesma transação).
 * Devolve o `money` novo para o chamador gravar no documento da competição (sem leitura: o estado já está no documento).
 */
export function refundHolds(tx: Tx, db: DB, env: Env, competitionId: string, money: MoneyDoc, only?: string[]): MoneyDoc {
  const holds = { ...money.holds };
  for (const [uid, hold] of Object.entries(money.holds)) {
    if (hold.state !== "held" || (only && !only.includes(uid))) continue;
    tx.set(walletEntry(db, `refund_${hold.paymentId}`), { userId: uid, competitionId, kind: "refund", amountCents: hold.amountCents, state: "available", payoutId: null, paymentId: hold.paymentId, environment: money.environment, createdAtMs: env.now, updatedAtMs: env.now });
    tx.set(db.collection(COMPETITION_LEDGER).doc(ledgerId(competitionId, "refund", hold.paymentId)), { competitionId, userId: uid, type: "refund" as LedgerType, amountCents: hold.amountCents, paymentId: hold.paymentId, environment: money.environment, createdAtMs: env.now, reason: "returned_before_result" });
    tx.update(db.collection(COMPETITION_PAYMENTS).doc(hold.paymentId), { state: "refunded", refundedAtMs: env.now, updatedAtMs: env.now });
    holds[uid] = { ...hold, state: "refunded", atMs: env.now };
  }
  return { ...money, holds };
}

/**
 * Prévia da liquidação (sem escrever nada): o que cada pessoa receberia com o resultado ATUAL. Usada no resultado preliminar (o app mostra
 * "a receber") e, com o resultado FINAL, na homologação. `null` = a competição não tem dinheiro.
 */
export function previewSettlement(c: Data, standing: { id: string; kind?: string; position: number; valid: number }[], outcomes: Record<string, string>): Settlement | null {
  const money = moneyOf(c);
  if (!money) return null;
  const holders = heldUids(money);
  if (money.kind === "challenge") return challengeSettlement({ stakeCents: Number(money.stakeCents), feeBps: money.feeBps, holders, outcomes });
  const bracket = (money.brackets || []).find(b => holders.length >= b.from && holders.length <= b.to);
  return eventSettlement({ entryCents: Number(money.entryCents), feeBps: money.feeBps, holders, shares: bracket ? bracket.shares : [], standing: standing.filter(s => (s.kind || "driver") === "driver").map(s => ({ id: s.id, position: s.position, valid: s.valid })) });
}

/**
 * Liquida na HOMOLOGAÇÃO (sem leituras: tudo vem do documento da competição): prêmio e devolução entram DISPONÍVEIS na carteira, a taxa vira
 * linha `fee`, cada retenção fica `settled`. Ids fixos por movimento: repetir não soma duas vezes. Invariante: retido = prêmio + devolução + taxa.
 */
export function applySettlement(tx: Tx, db: DB, env: Env, competitionId: string, money: MoneyDoc, settlement: Settlement): MoneyDoc {
  const held = heldUids(money).reduce((sum, uid) => sum + money.holds[uid].amountCents, 0);
  const paid = Object.values(settlement.entries).reduce((sum, line) => sum + line.amountCents, 0);
  const fee = held - paid;
  if (fee < 0 || fee !== settlement.feeCents) fail("internal", "Divergência na liquidação: o valor pago não fecha com o retido.");
  const holds = { ...money.holds };
  for (const [uid, line] of Object.entries(settlement.entries)) {
    const hold = money.holds[uid];
    const entryId = line.kind === "prize" ? `${competitionId}__${uid}` : `refund_${hold?.paymentId || uid}`;
    tx.set(walletEntry(db, entryId), { userId: uid, competitionId, kind: line.kind, amountCents: line.amountCents, state: "available", payoutId: null, paymentId: hold?.paymentId || "", environment: money.environment, createdAtMs: env.now, updatedAtMs: env.now });
    tx.set(db.collection(COMPETITION_LEDGER).doc(ledgerId(competitionId, line.kind, line.kind === "refund" ? hold?.paymentId || uid : uid)), { competitionId, userId: uid, type: line.kind as LedgerType, amountCents: line.amountCents, paymentId: hold?.paymentId || "", environment: money.environment, createdAtMs: env.now });
  }
  for (const [uid, hold] of Object.entries(money.holds)) if (hold.state === "held") {
    holds[uid] = { ...hold, state: "settled", atMs: env.now };
    // Devolvido: o pagamento volta a ser saldo. Prêmio ou perda: o pagamento foi consumido (quem perdeu não recebe entrada; o valor virou prêmio de quem ganhou e taxa).
    const back = settlement.entries[uid]?.kind === "refund";
    tx.update(db.collection(COMPETITION_PAYMENTS).doc(hold.paymentId), back ? { state: "refunded", refundedAtMs: env.now, updatedAtMs: env.now } : { state: "spent", updatedAtMs: env.now });
  }
  if (fee > 0) tx.set(db.collection(COMPETITION_LEDGER).doc(ledgerId(competitionId, "fee", "nvu")), { competitionId, userId: "nvu", type: "fee" as LedgerType, amountCents: fee, environment: money.environment, createdAtMs: env.now });
  return { ...money, holds, settled: { atMs: env.now, feeCents: fee, reason: settlement.reason } };
}

/** Notificação a quem recebeu (ou teve devolução) na liquidação. Depois da transação, com id fixo (`refKey`). */
export async function announceSettlement(db: DB, env: Env, competitionId: string, title: string, settlement: Settlement): Promise<void> {
  for (const [uid, line] of Object.entries(settlement.entries)) {
    await notify(db, env, [uid], { type: line.kind === "prize" ? "COMPETITION_PRIZE" : "COMPETITION_REFUND", competitionId, refKey: `${competitionId}_${uid}_${line.kind}`,
      title: line.kind === "prize" ? "Você ganhou!" : "Valor devolvido", message: line.kind === "prize" ? `${title}: ${reais(line.amountCents)} entraram na sua carteira da Arena.` : `${title}: ${reais(line.amountCents)} voltaram para sua carteira da Arena.` });
  }
}

// ───────────────────────── Desafio com valor: plano na criação ─────────────────────────
export type ChallengePlan = { tierId: string; stakeCents: number; feeBps: number; environment: Environment; paymentId: string; minDurationMs: number; limits: { pairPerDay: number; pairGapMin: number } };
/**
 * Confere (fora da transação) o que o desafio com valor pede: chave liberada, modalidade, nível existente e o pagamento informado.
 * Valor, taxa e duração mínima vêm dos PARÂMETROS da organização e são gravados no desafio: mudar o parâmetro depois não altera disputas em andamento.
 */
export async function planChallengeMoney(db: DB, uid: string, input: Data, modality: string): Promise<ChallengePlan> {
  const [settings, finance] = await Promise.all([readMoneySettings(db), readFinance(db)]);
  if (!moneyAllowedFor(settings, uid)) fail("failed-precondition", "O dinheiro nos desafios ainda não está liberado para você.");
  if (!["duel", "pairs"].includes(modality)) fail("failed-precondition", "O valor em dinheiro vale para duelo e dupla × dupla. Em confronto de empresas o desafio segue sem valor.");
  const tier = tierOf(settings, text(input.tierId)) || fail("invalid-argument", "Escolha o nível do desafio (Econômico, Mediano ou Lucrativo).");
  const paymentId = id(input.paymentId, "Pagamento");
  return { tierId: tier.id, stakeCents: tier.stakeCents, feeBps: settings.desafio.feeBps, environment: finance.environment, paymentId, minDurationMs: Math.min(...settings.desafio.durationsMin) * 60_000, limits: settings.limites };
}
export const challengeMoneyDoc = (plan: ChallengePlan, holds: Record<string, Hold>): MoneyDoc => ({ v: 1, kind: "challenge", environment: plan.environment, minAppVersion: MIN_APP_VERSION, feeBps: plan.feeBps, holds, tierId: plan.tierId, stakeCents: plan.stakeCents, minDurationMs: plan.minDurationMs });
export const pairRef = (db: DB, key: string) => db.collection(COMPETITION_MONEY_PAIRS).doc(key);
