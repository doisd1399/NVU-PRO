/**
 * Competições — eventos oficiais e configurações da organização.
 * SOMENTE a organização global da NVU (conta com a marca de Sênior) cria, edita e publica eventos; administrar uma empresa não basta.
 * Três formatos: (1) com taxa pelo serviço de organização (5 ou 10 participantes, um passe por participante, sem premiação em dinheiro),
 * (2) gratuito patrocinado, com prêmio fixo JÁ financiado (não exige passe) e (3) COM POTE (inscrição de R$ 10/15/20, de 5 a 20 inscritos,
 * pote = inscrições menos a taxa da NVU, dividido por faixa de inscritos; abaixo do mínimo cancela e devolve tudo).
 * Taxas dos participantes dos formatos 1 e 2 nunca viram prêmio.
 */
import {
  COMPETITIONS, COMPETITION_PASSES, COMPETITION_SETTINGS, SETTINGS_DOC, digest, effectivePassPrice, isOfficialCapacity, normalizePrize, normalizeSettings, normalizeTerms, PRE_START,
  type Member, type Settings,
} from "./competitionPolicy";
import { advanceCompetition, cancelCompetition, settle } from "./competitionsCore";
import { assertPaymentUsable, moneyAllowedFor, moneyOf, readFinance, readMoneySettings, readPaymentForHold, refundHolds, writeHold, MIN_APP_VERSION, type MoneyDoc } from "./competitionMoneyOps";
import { potEventTransition } from "./competitionMoney";
import { loadDriver, memberFrom, notify, passRef, requireOrganization, uidOf, writePassMove, type Context, type Data, type DB, type Env } from "./competitionShared";
import { fail, id, text } from "./operationalCommandPolicy";

const obj = (value: unknown): Data => value && typeof value === "object" && !Array.isArray(value) ? value as Data : {};
const clip = (value: unknown, max: number): string => text(value).replace(/\s+/g, " ").slice(0, max);
/** Cartaz do evento: só imagem enviada ao armazenamento do app (pasta `arena-posters`, escrita só pelo Painel Sênior). */
export const ARENA_POSTER_URL = /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/[a-z0-9._-]+\/o\/arena-posters%2F[A-Za-z0-9_.%-]+\?alt=media(&token=[A-Za-z0-9-]+)?$/;
/** `undefined` mantém o cartaz atual; vazio remove; qualquer outro valor precisa ser uma URL do cartaz enviado. */
export function posterOf(value: unknown, current: string): string {
  if (value === undefined) return current;
  const url = text(value).trim();
  if (!url) return "";
  if (url.length > 600 || !ARENA_POSTER_URL.test(url)) fail("invalid-argument", "O cartaz precisa ser uma imagem enviada pelo Painel Sênior.");
  return url;
}
export const readSettings = async (db: DB): Promise<Settings> => normalizeSettings((await db.collection(COMPETITION_SETTINGS).doc(SETTINGS_DOC).get()).data() || {});

/** Preço do passe, contato oficial de patrocínio e modo financeiro: tudo configurável pela organização, sem valores inventados. */
export async function saveCompetitionSettings(db: DB, context: Context, input: unknown, env: Env) {
  const uid = requireOrganization(context);
  // O meio de recebimento (provedor / conta Pix) não vem do app: continua o que o servidor já registrou.
  const current = await readSettings(db);
  const settings = { ...normalizeSettings(input), providerConfigured: current.providerConfigured, pixReady: current.pixReady };
  await db.collection(COMPETITION_SETTINGS).doc(SETTINGS_DOC).set({ ...settings, updatedAtMs: env.now, updatedBy: uid }, { merge: false });
  return { success: true, settings };
}

/** Cria ou edita o evento em RASCUNHO. Depois de publicado, com inscritos, as condições não mudam (exigiriam novo aceite de todos). */
export async function saveOfficialEvent(db: DB, context: Context, input: unknown, env: Env) {
  const uid = requireOrganization(context), raw = obj(input);
  const mode = raw.mode === "sponsored" ? "sponsored" : raw.mode === "fee" ? "fee" : raw.mode === "pot" ? "pot" : fail("invalid-argument", "Escolha o formato do evento (com taxa pelo serviço, gratuito patrocinado ou com pote).");
  // Evento com pote: vagas e inscrição vêm dos PARÂMETROS da organização (mínimo, máximo e valores permitidos).
  const moneySettings = mode === "pot" ? await readMoneySettings(db) : null;
  const capacity = mode === "pot" && (raw.capacity === undefined || raw.capacity === null || raw.capacity === "") ? moneySettings!.evento.capacity : Number(raw.capacity);
  if (mode === "pot") {
    if (!Number.isInteger(capacity) || capacity < moneySettings!.evento.minParticipants || capacity > moneySettings!.evento.capacity) fail("invalid-argument", `O evento com pote precisa ter de ${moneySettings!.evento.minParticipants} a ${moneySettings!.evento.capacity} vagas.`);
  } else if (!isOfficialCapacity(capacity)) fail("invalid-argument", "O evento precisa ter 5 ou 10 participantes.");
  const entryCents = mode === "pot" ? Number(raw.entryCents) : 0;
  if (mode === "pot" && !moneySettings!.evento.entryCents.includes(entryCents)) fail("invalid-argument", "Escolha um dos valores de inscrição permitidos para o evento com pote.");
  const title = clip(raw.title, 80);
  if (title.length < 3) fail("invalid-argument", "Dê um título ao evento.");
  const simulatorId = clip(raw.simulatorId, 120);
  if (!simulatorId) fail("invalid-argument", "Escolha o simulador do evento.");
  // Início (data + horário) e DURAÇÃO: o fim é calculado aqui. Quem enviar `terms.endsAtMs` direto continua valendo.
  const rawTerms: Data = { ...obj(raw.terms), simulatorId };
  if (raw.durationMinutes !== undefined && raw.durationMinutes !== null && raw.durationMinutes !== "") {
    const minutes = Number(raw.durationMinutes);
    if (!Number.isFinite(minutes) || minutes < 60 || minutes > 30 * 24 * 60) fail("invalid-argument", "A duração do evento deve ficar entre 1 hora e 30 dias.");
    rawTerms.endsAtMs = Number(rawTerms.startsAtMs) + Math.round(minutes) * 60_000;
  }
  const terms = normalizeTerms(rawTerms, env.now);
  if (mode === "pot" && terms.mode === "revenue") fail("invalid-argument", "O dinheiro vale em Mais viagens e Corrida. Em Faturamento o evento segue sem pote.");
  // Prêmio só existe no evento patrocinado; o de taxa NUNCA tem prêmio em dinheiro.
  const prize = mode === "sponsored" ? normalizePrize(raw.prize) : null;
  const eventId = text(raw.eventId) || `ev_${digest([uid, id(raw.requestId, "Pedido")]).slice(0, 40)}`;
  return db.runTransaction(async tx => {
    const ref = db.collection(COMPETITIONS).doc(eventId), snap = await tx.get(ref);
    const base: Data = snap.exists ? snap.data() || {} : {};
    if (snap.exists && (base.kind !== "event" || !["draft", "invited"].includes(base.status))) fail("failed-precondition", "Este evento não pode mais ser editado.");
    if (snap.exists && base.money) fail("failed-precondition", "O evento com pote já foi publicado: não dá mais para editar. Cancele (as inscrições voltam para a carteira) e crie outro.");
    if (snap.exists && base.status === "invited" && (base.participantIds || []).length) fail("failed-precondition", "Há inscritos: as condições não podem mudar. Cancele o evento (os passes voltam) e crie outro.");
    const event = { capacity, mode, title, description: clip(raw.description, 400), prize, feeCents: base.event?.feeCents ?? null, ...(mode === "pot" ? { entryCents } : {}), sponsorName: prize?.sponsorName || "", posterUrl: posterOf(raw.posterUrl, text(base.event?.posterUrl)) };
    const doc: Data = {
      schemaVersion: 1, kind: "event", modality: "event", status: base.status || "draft", title, createdBy: base.createdBy || uid, createdAtMs: base.createdAtMs || env.now, updatedAtMs: env.now,
      version: Number(base.version) || 1, terms, startsAtMs: terms.startsAtMs, endsAtMs: terms.endsAtMs, simulatorId, members: base.members || {}, participantIds: base.participantIds || [], invitedIds: [],
      companyIds: base.companyIds || [], companyAuth: {}, acceptedVersions: base.acceptedVersions || [], proposal: null, passes: base.passes || {}, event, startedAtMs: 0, endedAtMs: 0, closedReason: "", result: null,
    };
    tx.set(ref, doc, { merge: false });
    return { success: true, eventId, status: doc.status };
  });
}

/** Publica (abre as inscrições). Patrocinado exige prêmio financiado e referência do financiamento; com taxa exige preço do passe configurado. */
export async function publishOfficialEvent(db: DB, context: Context, input: unknown, env: Env) {
  requireOrganization(context);
  const eventId = id(obj(input).eventId, "Evento"), settings = await readSettings(db), moneySettings = await readMoneySettings(db), finance = await readFinance(db);
  return db.runTransaction(async tx => {
    const ref = db.collection(COMPETITIONS).doc(eventId), snap = await tx.get(ref);
    if (!snap.exists || snap.get("kind") !== "event") fail("not-found", "O evento não foi encontrado.");
    const c = snap.data() || {};
    if (c.status === "invited") return { success: true, replayed: true };
    if (c.status !== "draft") fail("failed-precondition", "Só dá para publicar um rascunho.");
    if (Number(c.terms.startsAtMs) < env.now + 60 * 60_000) fail("failed-precondition", "O início do evento precisa estar pelo menos 1 hora à frente para abrir as inscrições.");
    if (c.event.mode === "pot") {
      if (!moneySettings.enabled && !moneySettings.pilotUids.length) fail("failed-precondition", "Ligue o dinheiro da Arena (ou libere pessoas do piloto) nos Parâmetros antes de publicar um evento com pote.");
      if (!moneySettings.evento.entryCents.includes(Number(c.event.entryCents))) fail("failed-precondition", "O valor de inscrição do evento não está mais entre os permitidos nos Parâmetros. Ajuste e salve de novo.");
      // Os valores de hoje ficam GRAVADOS no evento (taxa, faixas, mínimo): mudar os Parâmetros depois não altera um evento publicado.
      const money: MoneyDoc = { v: 1, kind: "event", environment: finance.environment, minAppVersion: MIN_APP_VERSION, feeBps: moneySettings.evento.feeBps, holds: {}, entryCents: Number(c.event.entryCents), minParticipants: moneySettings.evento.minParticipants, capacity: Number(c.event.capacity), brackets: moneySettings.evento.brackets };
      tx.update(ref, { status: "invited", publishedAtMs: env.now, updatedAtMs: env.now, money, event: { ...c.event, feeCents: null } });
      return { success: true, replayed: false };
    }
    if (c.event.mode === "sponsored") {
      const prize = c.event.prize;
      if (!prize || prize.funded !== true || !text(prize.fundingRef)) fail("failed-precondition", "Evento patrocinado só pode ser publicado com o prêmio já financiado (informe a referência do financiamento).");
    } else if (effectivePassPrice(settings) == null) fail("failed-precondition", "Configure o preço do passe antes de publicar um evento com taxa pelo serviço de organização.");
    tx.update(ref, { status: "invited", publishedAtMs: env.now, updatedAtMs: env.now, event: { ...c.event, feeCents: c.event.mode === "fee" ? effectivePassPrice(settings) : null } });
    return { success: true, replayed: false };
  });
}

/** Inscrição do participante. Evento com taxa reserva UM passe; o patrocinado não exige passe; o com pote exige o pagamento da inscrição (retido no ato). */
export async function joinEvent(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), raw = obj(input), competitionId = id(raw.competitionId, "Evento");
  const moneySettings = await readMoneySettings(db);
  const out = await db.runTransaction(async tx => {
    const ref = db.collection(COMPETITIONS).doc(competitionId), snap = await tx.get(ref);
    if (!snap.exists || snap.get("kind") !== "event") fail("not-found", "O evento não foi encontrado.");
    const c = snap.data() || {};
    if (c.members?.[uid]) return { c, replayed: true, status: c.status };
    // Evento com pote já confirmado (mínimo atingido) continua aceitando inscrições até o horário de início.
    if (!(c.status === "invited" || (c.money && c.status === "confirmed"))) fail("failed-precondition", "As inscrições deste evento não estão abertas.");
    if (env.now >= Number(c.terms.startsAtMs)) fail("failed-precondition", "As inscrições deste evento já encerraram.");
    if ((c.participantIds || []).length >= Number(c.event.capacity)) fail("resource-exhausted", "O evento já está com todas as vagas preenchidas.");
    const me = await loadDriver(db, tx, env, uid);
    if (me.simulatorId !== c.terms.simulatorId) fail("failed-precondition", "O simulador da sua empresa não é o do evento.");
    const money = moneyOf(c);
    let paySnap: FirebaseFirestore.DocumentSnapshot | null = null;
    if (money) {
      if (!moneyAllowedFor(moneySettings, uid)) fail("failed-precondition", "O dinheiro nos eventos ainda não está liberado para você.");
      if (!text(raw.paymentId)) fail("failed-precondition", "PAYMENT_REQUIRED: Este evento tem inscrição paga. Pague para entrar.");
      paySnap = await readPaymentForHold(tx, db, text(raw.paymentId));
      assertPaymentUsable(paySnap, { uid, purpose: "event_entry", amountCents: Number(money.entryCents), environment: money.environment });
    }
    let passId = "", passSnap: FirebaseFirestore.DocumentSnapshot | null = null;
    if (c.event.mode === "fee") {
      const found = await tx.get(db.collection(COMPETITION_PASSES).where("ownerId", "==", uid).where("state", "==", "available").limit(1));
      passSnap = found.docs[0] || null;
      if (!passSnap) fail("failed-precondition", "PASS_REQUIRED: Este evento tem taxa pelo serviço de organização: você precisa de um passe disponível.");
      passId = passSnap!.id;
    }
    const members = { ...(c.members || {}), [uid]: memberFrom(me, { response: "accepted", acceptedVersion: c.version }) as Member };
    const passes = passId ? { ...(c.passes || {}), [uid]: passId } : (c.passes || {});
    if (passSnap) writePassMove(tx, passSnap.ref, passSnap.data() || {}, "reserve", competitionId, env);
    const extra: Data = { members, participantIds: Object.keys(members), companyIds: [...new Set(Object.values(members).map(m => (m as Member).companyId))], passes };
    if (money && paySnap) extra.money = { ...money, holds: { ...money.holds, [uid]: writeHold(tx, db, env, paySnap, competitionId, uid, money.environment) } };
    const moved = settle(tx, env, ref, { ...c, passes: {} }, [], extra, db);
    return { c: { ...c, ...extra }, replayed: false, status: moved.status, was: c.status as string };
  });
  const potConfirmed = !out.replayed && out.c.money && out.status === "confirmed" && out.was !== "confirmed";
  if (!out.replayed && out.status === "confirmed" && (potConfirmed || !out.c.money)) await notify(db, env, out.c.participantIds, potConfirmed
    ? { type: "COMPETITION_CONFIRMED", competitionId, refKey: `${competitionId}_min`, title: "Evento confirmado", message: `${out.c.title}: o mínimo de inscritos foi atingido, o evento vai acontecer. Confirme sua presença e o veículo.` }
    : { type: "COMPETITION_CONFIRMED", competitionId, title: "Evento completo", message: `${out.c.title}: todas as vagas foram preenchidas. Confirme sua presença e o veículo.` });
  return { success: true, replayed: out.replayed, status: out.status };
}

/** Sai do evento antes do início: o passe reservado volta (ou a inscrição paga volta para a carteira) e a vaga reabre. */
export async function leaveEvent(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), competitionId = id(obj(input).competitionId, "Evento");
  return db.runTransaction(async tx => {
    const ref = db.collection(COMPETITIONS).doc(competitionId), snap = await tx.get(ref);
    if (!snap.exists || snap.get("kind") !== "event") fail("not-found", "O evento não foi encontrado.");
    const c = snap.data() || {};
    if (!c.members?.[uid]) return { success: true, replayed: true };
    if (!PRE_START.includes(c.status)) fail("failed-precondition", "Depois do início não dá para sair do evento.");
    const passId = (c.passes || {})[uid], passSnap = passId ? await tx.get(passRef(db, passId)) : null;
    if (passSnap && passSnap.exists && passSnap.get("state") === "reserved") writePassMove(tx, passSnap.ref, passSnap.data() || {}, "release", competitionId, env);
    const members = { ...c.members }; delete members[uid];
    const passes = { ...(c.passes || {}) }; delete passes[uid];
    const extra = { members, passes, participantIds: Object.keys(members), companyIds: [...new Set(Object.values(members).map(m => (m as Member).companyId))] };
    const money = moneyOf(c);
    // Evento com pote: sair antes do início devolve a inscrição; com o mínimo ainda atingido o evento continua confirmado.
    const status = money ? potEventTransition({ members: members as Record<string, Member>, version: Number(c.version) || 1, terms: { startsAtMs: Number(c.terms.startsAtMs) } }, Number(money.minParticipants) || 1, Math.min(env.now, Number(c.terms.startsAtMs) - 1)).status : "invited";
    tx.update(ref, { ...extra, status, updatedAtMs: env.now, ...(money ? { money: refundHolds(tx, db, env, competitionId, money, [uid]) } : {}) });
    return { success: true, replayed: false };
  });
}

/** A organização cancela o evento (rascunho ou antes do início): todos os passes reservados voltam. */
export async function cancelOfficialEvent(db: DB, context: Context, input: unknown, env: Env) {
  requireOrganization(context);
  return cancelCompetition(db, context, input, env, { organization: true });
}

export { advanceCompetition };
