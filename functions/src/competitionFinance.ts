/**
 * Competições — passes (pedido, crédito após confirmação, reembolso) e carteira de prêmios (solicitação semanal).
 *
 * O passe remunera o SERVIÇO de organização: não há prêmio em dinheiro nos desafios, nem aposta, nem depósito entre adversários, nem prêmio
 * formado com perdas dos participantes. Prêmio em dinheiro só existe em evento gratuito patrocinado, financiado antes pelo patrocinador.
 *
 * Pagamento real depende do modelo aprovado e de um provedor configurado. Sem isso TUDO roda em ambiente de TESTES, identificado em cada
 * documento (`environment: "test"`). O sistema atual de pagamentos da NVU (Pix entre empresas com comprovante) NÃO confirma pagamento de
 * forma automática e confiável; por isso o crédito de passes só acontece pela confirmação do provedor (aqui, o simulado de testes).
 */
import {
  COMPETITION_PASSES, COMPETITION_PASS_ORDERS, COMPETITION_PAYOUTS, COMPETITION_REFUNDS, COMPETITION_WALLET, LIMITS, assertPayoutAmount, effectivePassPrice, financeEnvironment,
  passIdsForOrder, payoutId, walletTotals, weekKeyBRT, digest, type WalletEntry,
} from "./competitionPolicy";
import { readSettings } from "./competitionEvents";
import { hasSeniorClaim } from "./authorization";
import { requireOrganization, uidOf, type Context, type Data, type DB, type Env } from "./competitionShared";
import { fail, id, text } from "./operationalCommandPolicy";
import { REWARD_PAYEES, maskPixKey } from "./rewardPolicy";

const obj = (value: unknown): Data => value && typeof value === "object" && !Array.isArray(value) ? value as Data : {};

// ───────────────────────── Passes ─────────────────────────
/** Pedido de passes. O preço vem da configuração da organização (sem preço configurado não há compra) e fica gravado no pedido. */
export async function createPassOrder(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), raw = obj(input), requestId = id(raw.requestId, "Pedido");
  const quantity = Number(raw.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > LIMITS.maxPassesPerOrder) fail("invalid-argument", `Escolha de 1 a ${LIMITS.maxPassesPerOrder} passes.`);
  const settings = await readSettings(db);
  const price = effectivePassPrice(settings);
  if (price == null) fail("failed-precondition", "A organização ainda não configurou o preço do passe. A compra não está disponível.");
  const orderId = `po_${digest([uid, requestId]).slice(0, 40)}`, environment = financeEnvironment(settings);
  return db.runTransaction(async tx => {
    const ref = db.collection(COMPETITION_PASS_ORDERS).doc(orderId), snap = await tx.get(ref);
    if (snap.exists) { if (snap.get("ownerId") !== uid) fail("permission-denied", "Pedido inválido."); return { success: true, orderId, replayed: true, environment: snap.get("environment"), status: snap.get("status") }; }
    tx.create(ref, { ownerId: uid, quantity, unitCents: price, totalCents: price! * quantity, status: "pending", environment, provider: environment === "live" ? "provider" : "sandbox", createdAtMs: env.now, updatedAtMs: env.now });
    return { success: true, orderId, replayed: false, environment, status: "pending" };
  });
}

/**
 * Crédito dos passes SOMENTE depois da confirmação confiável do pagamento (o valor confirmado precisa ser o do pedido). Ids fixos por
 * pedido+posição: confirmar duas vezes não cria passes novos. No provedor real, só o webhook assinado chama isto; em testes, a organização.
 */
export async function creditPassOrder(db: DB, env: Env, orderId: string, evidence: { amountCents: number; reference: string; by: string }) {
  return db.runTransaction(async tx => {
    const ref = db.collection(COMPETITION_PASS_ORDERS).doc(orderId), snap = await tx.get(ref);
    if (!snap.exists) fail("not-found", "O pedido não foi encontrado.");
    const order = snap.data() || {};
    if (order.status === "paid") return { credited: 0, replayed: true, order };
    if (order.status !== "pending") fail("failed-precondition", "Este pedido não está aguardando pagamento.");
    if (evidence.amountCents !== Number(order.totalCents)) fail("failed-precondition", "O valor confirmado não confere com o pedido.");
    const ids = passIdsForOrder(orderId, Number(order.quantity));
    const existing = await Promise.all(ids.map(passId => tx.get(db.collection(COMPETITION_PASSES).doc(passId))));
    ids.forEach((passId, index) => { if (!existing[index].exists) tx.create(db.collection(COMPETITION_PASSES).doc(passId), { ownerId: order.ownerId, state: "available", competitionId: null, source: "purchase", orderId, environment: order.environment, createdAtMs: env.now, updatedAtMs: env.now, reservedAtMs: 0, usedAtMs: 0 }); });
    tx.update(ref, { status: "paid", paidAtMs: env.now, confirmedBy: evidence.by, confirmationRef: evidence.reference, updatedAtMs: env.now });
    return { credited: ids.length, replayed: false, order };
  });
}

/** Confirmação SIMULADA (ambiente de testes): só a organização, e só para pedido de teste. Em produção real quem confirma é o provedor. */
export async function confirmSandboxPassOrder(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), orderId = id(obj(input).orderId, "Pedido");
  const order = (await db.collection(COMPETITION_PASS_ORDERS).doc(orderId).get()).data();
  if (!order) fail("not-found", "O pedido não foi encontrado.");
  if (order!.environment !== "test") fail("failed-precondition", "Este pedido é de pagamento real: só o provedor confirma.");
  // Ambiente de TESTES (dinheiro nenhum): quem fez o pedido conclui a compra simulada; a organização também pode. Pagamento real nunca passa por aqui.
  if (order!.ownerId !== uid && !hasSeniorClaim(context)) fail("permission-denied", "Só quem fez o pedido (ou a organização) conclui a compra simulada.");
  const result = await creditPassOrder(db, env, orderId, { amountCents: Number(order!.totalCents), reference: `sandbox:${orderId}`, by: uid });
  return { success: true, credited: result.credited, replayed: result.replayed, environment: "test" };
}

/**
 * Pedido de reembolso de passe. Não há regra absoluta de "sem reembolso": passe DISPONÍVEL é elegível; reservado precisa liberar antes
 * (cancelando/aguardando); utilizado (serviço prestado) vai para análise da organização, preservando os direitos aplicáveis.
 */
export async function requestPassRefund(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), raw = obj(input), passId = id(raw.passId, "Passe"), reason = text(raw.reason).slice(0, 400);
  if (reason.length < 5) fail("invalid-argument", "Conte o motivo do pedido de reembolso.");
  return db.runTransaction(async tx => {
    const ref = db.collection(COMPETITION_PASSES).doc(passId), refundRef = db.collection(COMPETITION_REFUNDS).doc(`${passId}__${uid}`);
    const [snap, existing] = await Promise.all([tx.get(ref), tx.get(refundRef)]);
    if (!snap.exists || snap.get("ownerId") !== uid) fail("not-found", "O passe não foi encontrado.");
    if (existing.exists) return { success: true, replayed: true, status: existing.get("status") };
    const state = text(snap.get("state"));
    const eligibility = state === "available" ? "eligible" : state === "reserved" ? "release_first" : "service_rendered_review";
    tx.create(refundRef, { passId, ownerId: uid, reason, passState: state, eligibility, status: "open", environment: snap.get("environment") || "test", createdAtMs: env.now });
    return { success: true, replayed: false, status: "open", eligibility };
  });
}

// ───────────────────────── Carteira de prêmios ─────────────────────────
export const walletSummary = (entries: WalletEntry[]) => walletTotals(entries);

/**
 * Solicitação de pagamento: UMA por beneficiário por semana (segunda a domingo, horário de Brasília), com o saldo DISPONÍVEL a partir de
 * R$ 20,01 e chave Pix cadastrada. O documento tem id fixo por semana, então repetir a chamada devolve a mesma solicitação.
 */
export async function requestPayout(db: DB, context: Context, _input: unknown, env: Env) {
  const uid = uidOf(context), settings = await readSettings(db), environment = financeEnvironment(settings);
  const week = weekKeyBRT(env.now), pid = payoutId(uid, week);
  return db.runTransaction(async tx => {
    const ref = db.collection(COMPETITION_PAYOUTS).doc(pid);
    const [existing, available, payee] = await Promise.all([tx.get(ref), tx.get(db.collection(COMPETITION_WALLET).where("userId", "==", uid).where("state", "==", "available").limit(200)), tx.get(db.collection(REWARD_PAYEES).doc(uid))]);
    if (existing.exists && existing.get("state") !== "failed") return { success: true, replayed: true, payoutId: pid, amountCents: Number(existing.get("amountCents")), weekKey: week, environment: existing.get("environment") };
    const total = available.docs.reduce((sum, row) => sum + Number(row.get("amountCents") || 0), 0);
    assertPayoutAmount(total);
    const pixType = text(payee.get("pixType")), pixKey = text(payee.get("pixKey"));
    if (!payee.exists || !pixKey) fail("failed-precondition", "PIX_REQUIRED: Cadastre sua chave Pix para solicitar o pagamento.");
    tx.set(ref, { userId: uid, weekKey: week, amountCents: total, entryIds: available.docs.map(row => row.id), state: "requested", environment, pixType, pixMasked: maskPixKey(pixType, pixKey), requestedAtMs: env.now, updatedAtMs: env.now }, { merge: false });
    available.docs.forEach(row => tx.update(row.ref, { state: "in_payment", payoutId: pid, updatedAtMs: env.now }));
    return { success: true, replayed: false, payoutId: pid, amountCents: total, weekKey: week, environment };
  });
}

/** Resultado do pagamento. Em testes, a organização simula; no provedor real, só o retorno assinado do provedor chega aqui. */
export async function settlePayout(db: DB, context: Context, input: unknown, env: Env) {
  const uid = requireOrganization(context), raw = obj(input), pid = id(raw.payoutId, "Solicitação"), decision = text(raw.decision);
  if (!["paid", "failed"].includes(decision)) fail("invalid-argument", "Resultado inválido (pago ou falhou).");
  return db.runTransaction(async tx => {
    const ref = db.collection(COMPETITION_PAYOUTS).doc(pid), snap = await tx.get(ref);
    if (!snap.exists) fail("not-found", "A solicitação não foi encontrada.");
    const payout = snap.data() || {};
    if (payout.environment !== "test") fail("failed-precondition", "Pagamento real só é confirmado pelo provedor.");
    const target = decision === "paid" ? "paid" : "failed";
    if (payout.state === target) return { success: true, replayed: true };
    if (payout.state !== "requested") fail("failed-precondition", "Esta solicitação já foi encerrada.");
    const entries = await Promise.all((payout.entryIds as string[]).map(entryId => tx.get(db.collection(COMPETITION_WALLET).doc(entryId))));
    entries.forEach(entry => { if (entry.exists && entry.get("state") === "in_payment") tx.update(entry.ref, { state: decision === "paid" ? "paid" : "available", payoutId: decision === "paid" ? pid : null, updatedAtMs: env.now }); });
    tx.update(ref, { state: target, settledBy: uid, settledAtMs: env.now, updatedAtMs: env.now });
    return { success: true, replayed: false };
  });
}
