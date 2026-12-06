/**
 * Competições — passes (pedido, crédito após confirmação, reembolso) e carteira de prêmios (solicitação semanal).
 *
 * O passe remunera o SERVIÇO de organização: não há prêmio em dinheiro nos desafios, nem aposta, nem depósito entre adversários, nem prêmio
 * formado com perdas dos participantes. Prêmio em dinheiro só existe em evento gratuito patrocinado, financiado antes pelo patrocinador.
 *
 * Pagamento real depende do modelo aprovado e de um provedor configurado. Sem isso TUDO roda em ambiente de TESTES, identificado em cada
 * documento (`environment: "test"`). O sistema atual de pagamentos da NVU (Pix entre empresas com comprovante) NÃO confirma pagamento de
 * forma automática e confiável; por isso o crédito de passes só acontece pela confirmação do provedor (aqui, o simulado de testes).
 *
 * Pix direto para a NVU: com a conta Pix cadastrada no Painel Sênior e o modo "Real", o pedido sai com o Pix copia e cola do valor exato
 * (gerado aqui, na chave da NVU) e o passe é creditado SÓ quando a organização confere o recebimento no extrato e confirma. Avisar
 * "já paguei" não credita nada.
 */
import {
  COMPETITION_PASSES, COMPETITION_PASS_ORDERS, COMPETITION_PAYOUTS, COMPETITION_REFUNDS, COMPETITION_WALLET, LIMITS, assertPayoutAmount, effectivePassPrice, financeEnvironment, passTierOf,
  passIdsForOrder, payoutId, walletTotals, weekKeyBRT, digest, type WalletEntry, COMPETITION_SETTINGS, PIX_RECEIVER_DOC, SETTINGS_DOC, normalizePixReceiver, orderReference,
} from "./competitionPolicy";
import { buildPixBrCode } from "./pixBrCode";
import { normalizePixKey } from "./partnershipPolicy";
import { readSettings } from "./competitionEvents";
import { hasSeniorClaim } from "./authorization";
import { notify, requireOrganization, uidOf, type Context, type Data, type DB, type Env } from "./competitionShared";
import { fail, id, text } from "./operationalCommandPolicy";
import { REWARD_PAYEES, maskPixKey } from "./rewardPolicy";
import { readMoneySettings, recordAudit, seniorUids, walletBalance } from "./competitionMoneyOps";
import { COMPETITION_PAYMENTS } from "./competitionMoney";
import { AUTO_MAX_CENTS, AUTO_MAX_PER_DAY, judgePassReceipt } from "./pixReceiptReading";

const obj = (value: unknown): Data => value && typeof value === "object" && !Array.isArray(value) ? value as Data : {};

// ───────────────────────── Passes ─────────────────────────
const pixReceiverRef = (db: DB) => db.collection(COMPETITION_SETTINGS).doc(PIX_RECEIVER_DOC);
const cleanName = (value: unknown): string => text(value).replace(/\s+/g, " ").trim().slice(0, 80);

/**
 * Pedido de passes. O preço vem da configuração da organização (sem preço configurado não há compra) e fica gravado no pedido. Em
 * pagamento real por Pix, o pedido já leva o código copia e cola (chave da NVU, valor exato e o código do pedido).
 */
export async function createPassOrder(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), raw = obj(input), requestId = id(raw.requestId, "Pedido");
  const quantity = Number(raw.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > LIMITS.maxPassesPerOrder) fail("invalid-argument", `Escolha de 1 a ${LIMITS.maxPassesPerOrder} passes.`);
  const settings = await readSettings(db);
  // Faixa escolhida (Econômico, Mediano ou Lucrativo): o preço é o da faixa. Apps antigos não mandam faixa e seguem o preço único configurado.
  const tier = raw.tierId === undefined || raw.tierId === null || raw.tierId === "" ? null : passTierOf(raw.tierId);
  if (raw.tierId !== undefined && raw.tierId !== null && raw.tierId !== "" && !tier) fail("invalid-argument", "Escolha uma faixa de passe válida.");
  const price = tier ? tier.cents : effectivePassPrice(settings);
  if (price == null) fail("failed-precondition", "A organização ainda não configurou o preço do passe. A compra não está disponível.");
  const orderId = `po_${digest([uid, requestId]).slice(0, 40)}`, environment = financeEnvironment(settings);
  const viaPix = environment === "live" && !settings.providerConfigured;
  const [receiverSnap, buyer] = await Promise.all([viaPix ? pixReceiverRef(db).get() : Promise.resolve(null), db.collection("users").doc(uid).get()]);
  let pix: Data | null = null;
  if (viaPix) {
    const receiver = receiverSnap?.exists ? receiverSnap.data() || {} : null;
    if (!receiver || !text(receiver.key)) fail("failed-precondition", "A conta Pix da NVU ainda não foi cadastrada. Tente mais tarde.");
    const reference = orderReference(orderId), totalCents = price! * quantity;
    pix = { code: buildPixBrCode({ key: text(receiver!.key), amountCents: totalCents, name: text(receiver!.holder) || "NVU", city: text(receiver!.city) || "BRASIL", txid: reference }),
      reference, holder: text(receiver!.holder), keyType: text(receiver!.type), keyMasked: maskPixKey(text(receiver!.type), text(receiver!.key)) };
  }
  return db.runTransaction(async tx => {
    const ref = db.collection(COMPETITION_PASS_ORDERS).doc(orderId), snap = await tx.get(ref);
    if (snap.exists) { if (snap.get("ownerId") !== uid) fail("permission-denied", "Pedido inválido."); return { success: true, orderId, replayed: true, environment: snap.get("environment"), status: snap.get("status"), pix: snap.get("pix") || null, totalCents: Number(snap.get("totalCents")) }; }
    tx.create(ref, { ownerId: uid, ownerName: cleanName(buyer.get("name") || buyer.get("displayName")), quantity, unitCents: price, totalCents: price! * quantity, tierId: tier ? tier.id : "", status: "pending", environment,
      provider: environment === "live" ? (viaPix ? "pix" : "provider") : "sandbox", pix, buyerDeclaredAtMs: 0, createdAtMs: env.now, updatedAtMs: env.now });
    return { success: true, orderId, replayed: false, environment, status: "pending", pix, totalCents: price! * quantity };
  });
}

const SHA256 = /^[a-f0-9]{64}$/;
const clip = (value: unknown, max: number): string => text(value).replace(/\s+/g, " ").trim().slice(0, max);

/**
 * Quem comprou envia o comprovante do Pix (o arquivo já está na pasta dele no armazenamento; aqui entram a referência, o hash e, se houver, o
 * código da transação) e o pedido sobe na conferência da organização. NÃO credita passe: só a conferência da NVU credita. Arquivo ou
 * transação repetidos em OUTRO pedido ou pagamento ficam marcados. Sem comprovante (aplicativo antigo) apenas avisa que pagou, como antes.
 */
export async function declarePassOrderPaid(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), raw = obj(input), orderId = id(raw.orderId, "Pedido");
  const storagePath = clip(raw.storagePath, 300), sha256 = text(raw.sha256).toLowerCase(), withProof = Boolean(storagePath), ocrText = text(raw.ocrText).slice(0, 8000);
  if (withProof) {
    if (!storagePath.startsWith(`competition_proofs/${uid}/${orderId}`) || storagePath.includes("..")) fail("invalid-argument", "O comprovante precisa ser enviado pelo aplicativo.");
    if (!SHA256.test(sha256)) fail("invalid-argument", "Não foi possível identificar o arquivo do comprovante.");
  }
  // Leitura do comprovante: o aparelho manda só o TEXTO lido; as contas (valor, destinatário, código e horário do Pix) são refeitas aqui.
  let verdict: ReturnType<typeof judgePassReceipt> | null = null, autoLeft = false;
  const preOrder = withProof ? (await db.collection(COMPETITION_PASS_ORDERS).doc(orderId).get()).data() : undefined;
  if (withProof && preOrder && preOrder.ownerId === uid && preOrder.provider === "pix" && preOrder.status === "pending") {
    const receiver = (await pixReceiverRef(db).get()).data() as { type: string; key: string; holder: string } | undefined;
    verdict = judgePassReceipt(ocrText, { totalCents: Number(preOrder.totalCents), createdAtMs: Number(preOrder.createdAtMs) }, receiver || null, env.now);
    // Teto por pessoa: contador em janela de 24 h (um documento por usuário; só o servidor lê e escreve).
    const limit = (await db.collection(AUTO_LIMIT).doc(uid).get()).data() as { windowStartMs?: number; count?: number } | undefined;
    autoLeft = !(limit && Number(limit.windowStartMs) > env.now - 86_400_000 && Number(limit.count) >= AUTO_MAX_PER_DAY);
  }
  const e2eId = clip(raw.e2eId, 64) || verdict?.reading.e2eId || "";
  const [sameHash, sameE2e] = withProof ? await Promise.all([
    Promise.all([db.collection(COMPETITION_PASS_ORDERS).where("proof.sha256", "==", sha256).limit(5).get(), db.collection(COMPETITION_PAYMENTS).where("proof.sha256", "==", sha256).limit(5).get()]),
    e2eId ? Promise.all([db.collection(COMPETITION_PASS_ORDERS).where("proof.e2eId", "==", e2eId).limit(5).get(), db.collection(COMPETITION_PAYMENTS).where("proof.e2eId", "==", e2eId).limit(5).get()]) : Promise.resolve(null),
  ]) : [null, null];
  const out = await db.runTransaction(async tx => {
    const ref = db.collection(COMPETITION_PASS_ORDERS).doc(orderId), snap = await tx.get(ref);
    if (!snap.exists || snap.get("ownerId") !== uid) fail("not-found", "O pedido não foi encontrado.");
    if (snap.get("provider") !== "pix") fail("failed-precondition", "Este pedido não é de Pix.");
    if (snap.get("status") !== "pending") return { replayed: true, status: snap.get("status"), first: false, owner: "", totalCents: 0, flagged: false, auto: false };
    const hadProof = Boolean(snap.get("proof")), declared = Number(snap.get("buyerDeclaredAtMs")) > 0;
    if (hadProof || (declared && !withProof)) return { replayed: true, status: "pending", first: false, owner: "", totalCents: 0, flagged: false, auto: false };
    const checks = withProof ? { duplicateHash: (sameHash as any[]).some(rows => rows.docs.some((row: any) => row.id !== orderId)), duplicateTransaction: Boolean(sameE2e && (sameE2e as any[]).some(rows => rows.docs.some((row: any) => row.id !== orderId))), amountCents: Number(snap.get("totalCents")) } : null;
    const reading = verdict ? { amount: verdict.amount, recipient: verdict.recipient, time: verdict.time, e2e: verdict.e2e } : null;
    const auto = Boolean(verdict?.ok && checks && !checks.duplicateHash && !checks.duplicateTransaction && autoLeft && Number(snap.get("totalCents")) <= AUTO_MAX_CENTS);
    tx.update(ref, { buyerDeclaredAtMs: declared ? Number(snap.get("buyerDeclaredAtMs")) : env.now, ...(withProof ? { proof: { storagePath, sha256, e2eId, sentAtMs: env.now, reading }, checks } : {}), updatedAtMs: env.now });
    return { replayed: false, status: "pending", first: true, owner: text(snap.get("ownerName")), totalCents: Number(snap.get("totalCents")), flagged: Boolean(checks && (checks.duplicateHash || checks.duplicateTransaction)), auto };
  });
  if (out.auto) {
    // Tudo conferiu: libera os passes na hora (o crédito tem a mesma trava de valor da conferência manual) e deixa o rastro para a NVU.
    const credited = await creditPassOrder(db, env, orderId, { amountCents: out.totalCents, reference: `pix-lido:${e2eId}`, by: "leitura-comprovante" });
    if (!credited.replayed) {
      await db.collection(COMPETITION_PASS_ORDERS).doc(orderId).update({ autoApproved: true });
      const limit = (await db.collection(AUTO_LIMIT).doc(uid).get()).data() as { windowStartMs?: number; count?: number } | undefined, open = Boolean(limit && Number(limit.windowStartMs) > env.now - 86_400_000);
      await db.collection(AUTO_LIMIT).doc(uid).set(open ? { windowStartMs: Number(limit!.windowStartMs), count: Number(limit!.count) + 1 } : { windowStartMs: env.now, count: 1 });
      await notify(db, env, [uid], { type: "COMPETITION_PASS_CREDITED", competitionId: "", refKey: orderId, title: credited.credited === 1 ? "Seu passe chegou" : "Seus passes chegaram", message: "Comprovante conferido. Já dá para organizar seu desafio na Arena." });
      await notify(db, env, await seniorUids(db), { type: "COMPETITION_PAYMENT_PROOF", competitionId: "", refKey: `order_${orderId}`, target: "corporate", title: "Passe liberado pela leitura do comprovante",
        message: `${out.owner || "Um motorista"} · ${formatCents(out.totalCents)}. Valor, destinatário e horário do Pix conferiram.` });
    }
    return { success: true, replayed: false, status: "paid", autoApproved: true, reasons: [] as string[] };
  }
  if (out.first && !out.replayed) await notify(db, env, await seniorUids(db), { type: "COMPETITION_PAYMENT_PROOF", competitionId: "", refKey: `order_${orderId}`, target: "corporate", title: withProof ? "Comprovante de passe recebido" : "Pix de passe avisado",
    message: `${out.owner || "Um motorista"} ${withProof ? "enviou o comprovante" : "avisou que pagou"} de ${formatCents(out.totalCents)}${out.flagged ? " (atenção: possível comprovante repetido)" : ""}. Confira em Arena NVU › Conferir.` });
  return { success: true, replayed: out.replayed, status: out.status, autoApproved: false, reasons: verdict && !verdict.ok ? verdict.reasons : [] as string[] };
}

/** Contador da liberação automática por pessoa (janela de 24 h). */
const AUTO_LIMIT = "competition_pass_autolimit";
const formatCents = (cents: number): string => `R$ ${(cents / 100).toFixed(2).replace(".", ",")}`;

/** A organização conferiu o Pix no extrato da conta da NVU (valor e código do pedido) e confirma: os passes são creditados. */
export async function confirmPixPassOrder(db: DB, context: Context, input: unknown, env: Env) {
  const uid = requireOrganization(context), orderId = id(obj(input).orderId, "Pedido");
  const order = (await db.collection(COMPETITION_PASS_ORDERS).doc(orderId).get()).data();
  if (!order) fail("not-found", "O pedido não foi encontrado.");
  if (order!.provider !== "pix" || order!.environment !== "live") fail("failed-precondition", "Só pedidos pagos por Pix são confirmados aqui.");
  const result = await creditPassOrder(db, env, orderId, { amountCents: Number(order!.totalCents), reference: `pix-conferido:${text(order!.pix?.reference)}`, by: uid });
  if (!result.replayed) await notify(db, env, [text(order!.ownerId)], { type: "COMPETITION_PASS_CREDITED", competitionId: "", refKey: orderId,
    title: result.credited === 1 ? "Seu passe chegou" : "Seus passes chegaram", message: "Pix confirmado pela NVU. Já dá para organizar seu desafio na Arena." });
  return { success: true, credited: result.credited, replayed: result.replayed, environment: "live" };
}

/** Cancela um pedido ainda não pago: quem comprou (antes de avisar que pagou) ou a organização (Pix não encontrado no extrato). */
export async function cancelPassOrder(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), raw = obj(input), orderId = id(raw.orderId, "Pedido"), organization = hasSeniorClaim(context);
  const result = await db.runTransaction(async tx => {
    const ref = db.collection(COMPETITION_PASS_ORDERS).doc(orderId), snap = await tx.get(ref);
    if (!snap.exists || (snap.get("ownerId") !== uid && !organization)) fail("not-found", "O pedido não foi encontrado.");
    if (snap.get("status") === "canceled") return { replayed: true, ownerId: text(snap.get("ownerId")) };
    if (snap.get("status") !== "pending") fail("failed-precondition", "Este pedido já foi pago e não pode ser cancelado.");
    const byOwner = snap.get("ownerId") === uid && !organization;
    if (byOwner && Number(snap.get("buyerDeclaredAtMs")) > 0) fail("failed-precondition", "Você avisou que pagou: a NVU está conferindo o Pix.");
    const reason = byOwner ? "buyer" : clip(raw.reason, 200) || "pix_not_found";
    tx.update(ref, { status: "canceled", canceledBy: uid, cancelReason: reason, canceledAtMs: env.now, updatedAtMs: env.now });
    return { replayed: false, ownerId: text(snap.get("ownerId")), byOwner, reason };
  });
  if (!result.replayed && !result.byOwner && result.ownerId !== uid) await notify(db, env, [result.ownerId], { type: "COMPETITION_PASS_ORDER_CANCELED", competitionId: "", refKey: orderId,
    title: "Pix não confirmado", message: `A NVU não confirmou o Pix deste pedido${result.reason && result.reason !== "pix_not_found" ? `: ${result.reason}` : ": não encontrou o pagamento"}. Se você pagou, fale com o suporte com o comprovante.` });
  return { success: true, replayed: result.replayed, status: "canceled" };
}

/** Conta Pix da NVU para receber os passes. Vazia (sem chave) desliga o Pix real: os pedidos voltam a ser só de teste. */
export async function savePixReceiver(db: DB, context: Context, input: unknown, env: Env) {
  const uid = requireOrganization(context), raw = obj(input);
  const settingsRef = db.collection(COMPETITION_SETTINGS).doc(SETTINGS_DOC);
  if (raw.clear === true) {
    await pixReceiverRef(db).delete();
    await settingsRef.set({ pixReady: false, updatedAtMs: env.now, updatedBy: uid }, { merge: true });
    return { success: true, pixReady: false };
  }
  const receiver = normalizePixReceiver(raw, normalizePixKey);
  await pixReceiverRef(db).set({ ...receiver, updatedAtMs: env.now, updatedBy: uid }, { merge: false });
  await settingsRef.set({ pixReady: true, updatedAtMs: env.now, updatedBy: uid }, { merge: true });
  return { success: true, pixReady: true, keyMasked: maskPixKey(receiver.type, receiver.key) };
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
    ids.forEach((passId, index) => { if (!existing[index].exists) tx.create(db.collection(COMPETITION_PASSES).doc(passId), { ownerId: order.ownerId, state: "available", competitionId: null, source: "purchase", orderId, tierId: passTierOf(order.tierId)?.id ?? "", environment: order.environment, createdAtMs: env.now, updatedAtMs: env.now, reservedAtMs: 0, usedAtMs: 0 }); });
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
 * Passes pagos com o SALDO DISPONÍVEL da carteira da Arena (prêmios ganhos e valores devolvidos). Tudo numa transação: confere o saldo do
 * ambiente atual, grava o pedido já pago (`provider: "wallet"`), lança o gasto como entrada NEGATIVA disponível (o saldo e o saque somam
 * junto das demais, como no pagamento de disputa pela carteira) e credita os passes da faixa. O preço vem da faixa; o app só escolhe faixa
 * e quantidade. `requestId` fixo: repetir devolve o mesmo pedido, sem cobrar de novo.
 */
export async function buyPassesWithWallet(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), raw = obj(input), requestId = id(raw.requestId, "Pedido");
  const quantity = Number(raw.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > LIMITS.maxPassesPerOrder) fail("invalid-argument", `Escolha de 1 a ${LIMITS.maxPassesPerOrder} passes.`);
  const tier = passTierOf(raw.tierId) || fail("invalid-argument", "Escolha uma faixa de passe válida.");
  const [settings, buyer] = await Promise.all([readSettings(db), db.collection("users").doc(uid).get()]), environment = financeEnvironment(settings);
  const orderId = `pw_${digest([uid, requestId]).slice(0, 40)}`, totalCents = tier.cents * quantity, ids = passIdsForOrder(orderId, quantity);
  return db.runTransaction(async tx => {
    const ref = db.collection(COMPETITION_PASS_ORDERS).doc(orderId);
    const [snap, rows] = await Promise.all([tx.get(ref), tx.get(db.collection(COMPETITION_WALLET).where("userId", "==", uid).where("state", "==", "available").limit(200))]);
    if (snap.exists) {
      if (snap.get("ownerId") !== uid) fail("permission-denied", "Pedido inválido.");
      return { success: true, orderId, replayed: true, credited: Number(snap.get("quantity")) || 0, totalCents: Number(snap.get("totalCents")), environment: snap.get("environment") };
    }
    const balance = walletBalance(rows.docs.map(row => ({ amountCents: Number(row.get("amountCents")), environment: text(row.get("environment")) || undefined })), environment);
    if (balance < totalCents) fail("failed-precondition", `WALLET_INSUFFICIENT: Saldo insuficiente na carteira (R$ ${(Math.max(0, balance) / 100).toFixed(2).replace(".", ",")}).`);
    tx.create(ref, { ownerId: uid, ownerName: cleanName(buyer.get("name") || buyer.get("displayName")), quantity, unitCents: tier.cents, totalCents, tierId: tier.id, status: "paid", environment, provider: "wallet", pix: null,
      buyerDeclaredAtMs: 0, paidAtMs: env.now, confirmedBy: "wallet", confirmationRef: `wallet:${orderId}`, createdAtMs: env.now, updatedAtMs: env.now });
    tx.create(db.collection(COMPETITION_WALLET).doc(`spend_${orderId}`), { userId: uid, competitionId: "", kind: "spend", amountCents: -totalCents, state: "available", payoutId: null, orderId, environment, createdAtMs: env.now, updatedAtMs: env.now });
    ids.forEach(passId => tx.create(db.collection(COMPETITION_PASSES).doc(passId), { ownerId: uid, state: "available", competitionId: null, source: "wallet", orderId, tierId: tier.id, environment, createdAtMs: env.now, updatedAtMs: env.now }));
    return { success: true, orderId, replayed: false, credited: quantity, totalCents, environment, balanceCents: balance - totalCents };
  });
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
 * Solicitação de pagamento: UMA por beneficiário por semana (segunda a domingo, horário de Brasília), com o saldo DISPONÍVEL a partir do
 * mínimo do saque (R$ 20,00) e chave Pix cadastrada. O documento tem id fixo por semana, então repetir a chamada devolve a mesma solicitação.
 * Todos os gestores Sênior são avisados (a fila do Financeiro da Arena também mostra).
 */
export async function requestPayout(db: DB, context: Context, _input: unknown, env: Env) {
  const uid = uidOf(context), [settings, money, user] = await Promise.all([readSettings(db), readMoneySettings(db), db.collection("users").doc(uid).get()]), environment = financeEnvironment(settings);
  const week = weekKeyBRT(env.now), pid = payoutId(uid, week);
  const out = await db.runTransaction(async tx => {
    const ref = db.collection(COMPETITION_PAYOUTS).doc(pid);
    const [existing, available, payee] = await Promise.all([tx.get(ref), tx.get(db.collection(COMPETITION_WALLET).where("userId", "==", uid).where("state", "==", "available").limit(200)), tx.get(db.collection(REWARD_PAYEES).doc(uid))]);
    if (existing.exists && existing.get("state") !== "failed") return { success: true, replayed: true, payoutId: pid, amountCents: Number(existing.get("amountCents")), weekKey: week, environment: existing.get("environment") };
    const total = available.docs.reduce((sum, row) => sum + Number(row.get("amountCents") || 0), 0);
    assertPayoutAmount(total, money.saque.minCents);
    const pixType = text(payee.get("pixType")), pixKey = text(payee.get("pixKey"));
    if (!payee.exists || !pixKey) fail("failed-precondition", "PIX_REQUIRED: Cadastre sua chave Pix para solicitar o pagamento.");
    tx.set(ref, { userId: uid, userName: text(user.get("name") || user.get("displayName")).slice(0, 80), weekKey: week, amountCents: total, entryIds: available.docs.map(row => row.id), state: "requested", environment, pixType, pixMasked: maskPixKey(pixType, pixKey), /* só a própria pessoa e a organização leem (regras): a organização precisa da chave inteira para fazer o Pix */ pixKey, requestedAtMs: env.now, updatedAtMs: env.now }, { merge: false });
    available.docs.forEach(row => tx.update(row.ref, { state: "in_payment", payoutId: pid, updatedAtMs: env.now }));
    return { success: true, replayed: false, payoutId: pid, amountCents: total, weekKey: week, environment };
  });
  if (!out.replayed) await notify(db, env, await seniorUids(db), { type: "COMPETITION_PAYOUT_REQUESTED", competitionId: "", refKey: pid, target: "corporate", title: "Saque solicitado",
    message: `${text(user.get("name") || user.get("displayName")) || "Um motorista"} pediu o saque de R$ ${(out.amountCents / 100).toFixed(2).replace(".", ",")}. Veja em Financeiro da Arena.` });
  return out;
}

/**
 * Resultado do pagamento. Em testes, a organização simula. No Pix real (manual, enquanto não há API do provedor) a organização informa o
 * código da transação enviada (`reference`, obrigatório para marcar como pago); a ação fica no registro de auditoria e o beneficiário é avisado.
 */
export async function settlePayout(db: DB, context: Context, input: unknown, env: Env) {
  const uid = requireOrganization(context), raw = obj(input), pid = id(raw.payoutId, "Solicitação"), decision = text(raw.decision);
  if (!["paid", "failed"].includes(decision)) fail("invalid-argument", "Resultado inválido (pago ou falhou).");
  const reference = text(raw.reference).replace(/\s+/g, " ").trim().slice(0, 80), reason = text(raw.reason).replace(/\s+/g, " ").trim().slice(0, 200);
  const out = await db.runTransaction(async tx => {
    const ref = db.collection(COMPETITION_PAYOUTS).doc(pid), snap = await tx.get(ref);
    if (!snap.exists) fail("not-found", "A solicitação não foi encontrada.");
    const payout = snap.data() || {};
    if (payout.environment === "live") {
      if (decision === "paid" && reference.length < 6) fail("invalid-argument", "Informe o código da transação Pix enviada (pelo menos 6 caracteres) para marcar como pago.");
      if (decision === "failed" && reason.length < 3) fail("invalid-argument", "Informe o motivo da falha.");
    }
    const target = decision === "paid" ? "paid" : "failed";
    if (payout.state === target) return { replayed: true, payout };
    if (payout.state !== "requested") fail("failed-precondition", "Esta solicitação já foi encerrada.");
    const entries = await Promise.all((payout.entryIds as string[]).map(entryId => tx.get(db.collection(COMPETITION_WALLET).doc(entryId))));
    entries.forEach(entry => { if (entry.exists && entry.get("state") === "in_payment") tx.update(entry.ref, { state: decision === "paid" ? "paid" : "available", payoutId: decision === "paid" ? pid : null, updatedAtMs: env.now }); });
    tx.update(ref, { state: target, settledBy: uid, settledAtMs: env.now, updatedAtMs: env.now, ...(payout.environment === "live" ? { reference: decision === "paid" ? reference : "", failReason: decision === "failed" ? reason : "" } : {}) });
    return { replayed: false, payout };
  });
  if (!out.replayed) {
    await recordAudit(db, env, uid, `payout_${decision}`, pid, { state: "requested", amountCents: Number(out.payout.amountCents) }, { decision, reference, reason, environment: out.payout.environment });
    await notify(db, env, [text(out.payout.userId)], decision === "paid"
      ? { type: "COMPETITION_PAYOUT_PAID", competitionId: "", refKey: pid, title: "Saque pago", message: `Seu saque de R$ ${(Number(out.payout.amountCents) / 100).toFixed(2).replace(".", ",")} foi pago na sua chave Pix.` }
      : { type: "COMPETITION_PAYOUT_FAILED", competitionId: "", refKey: pid, title: "Saque não concluído", message: `Não conseguimos pagar seu saque${reason ? `: ${reason}` : ""}. O valor voltou para a sua carteira.` });
  }
  return { success: true, replayed: out.replayed };
}
