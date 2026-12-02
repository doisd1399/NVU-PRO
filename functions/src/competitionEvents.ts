/**
 * Competições — eventos oficiais e configurações da organização.
 * SOMENTE a organização global da NVU (conta com a marca de Sênior) cria, edita e publica eventos; administrar uma empresa não basta.
 * Dois formatos, 5 ou 10 participantes: (1) com taxa pelo serviço de organização (um passe por participante, sem premiação em dinheiro) e
 * (2) gratuito patrocinado, com prêmio fixo JÁ financiado (não exige passe). Taxas dos participantes nunca viram prêmio.
 */
import {
  COMPETITIONS, COMPETITION_PASSES, COMPETITION_SETTINGS, SETTINGS_DOC, digest, effectivePassPrice, isOfficialCapacity, normalizePrize, normalizeSettings, normalizeTerms, PRE_START,
  type Member, type Settings,
} from "./competitionPolicy";
import { advanceCompetition, cancelCompetition, settle } from "./competitionsCore";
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
  const capacity = Number(raw.capacity);
  if (!isOfficialCapacity(capacity)) fail("invalid-argument", "O evento precisa ter 5 ou 10 participantes.");
  const mode = raw.mode === "sponsored" ? "sponsored" : raw.mode === "fee" ? "fee" : fail("invalid-argument", "Escolha o formato do evento (com taxa pelo serviço ou gratuito patrocinado).");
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
  // Prêmio só existe no evento patrocinado; o de taxa NUNCA tem prêmio em dinheiro.
  const prize = mode === "sponsored" ? normalizePrize(raw.prize) : null;
  const eventId = text(raw.eventId) || `ev_${digest([uid, id(raw.requestId, "Pedido")]).slice(0, 40)}`;
  return db.runTransaction(async tx => {
    const ref = db.collection(COMPETITIONS).doc(eventId), snap = await tx.get(ref);
    const base: Data = snap.exists ? snap.data() || {} : {};
    if (snap.exists && (base.kind !== "event" || !["draft", "invited"].includes(base.status))) fail("failed-precondition", "Este evento não pode mais ser editado.");
    if (snap.exists && base.status === "invited" && (base.participantIds || []).length) fail("failed-precondition", "Há inscritos: as condições não podem mudar. Cancele o evento (os passes voltam) e crie outro.");
    const event = { capacity, mode, title, description: clip(raw.description, 400), prize, feeCents: base.event?.feeCents ?? null, sponsorName: prize?.sponsorName || "", posterUrl: posterOf(raw.posterUrl, text(base.event?.posterUrl)) };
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
  const eventId = id(obj(input).eventId, "Evento"), settings = await readSettings(db);
  return db.runTransaction(async tx => {
    const ref = db.collection(COMPETITIONS).doc(eventId), snap = await tx.get(ref);
    if (!snap.exists || snap.get("kind") !== "event") fail("not-found", "O evento não foi encontrado.");
    const c = snap.data() || {};
    if (c.status === "invited") return { success: true, replayed: true };
    if (c.status !== "draft") fail("failed-precondition", "Só dá para publicar um rascunho.");
    if (Number(c.terms.startsAtMs) < env.now + 60 * 60_000) fail("failed-precondition", "O início do evento precisa estar pelo menos 1 hora à frente para abrir as inscrições.");
    if (c.event.mode === "sponsored") {
      const prize = c.event.prize;
      if (!prize || prize.funded !== true || !text(prize.fundingRef)) fail("failed-precondition", "Evento patrocinado só pode ser publicado com o prêmio já financiado (informe a referência do financiamento).");
    } else if (effectivePassPrice(settings) == null) fail("failed-precondition", "Configure o preço do passe antes de publicar um evento com taxa pelo serviço de organização.");
    tx.update(ref, { status: "invited", publishedAtMs: env.now, updatedAtMs: env.now, event: { ...c.event, feeCents: c.event.mode === "fee" ? effectivePassPrice(settings) : null } });
    return { success: true, replayed: false };
  });
}

/** Inscrição do participante. Evento com taxa reserva UM passe do participante; o patrocinado não exige passe. */
export async function joinEvent(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), competitionId = id(obj(input).competitionId, "Evento");
  const out = await db.runTransaction(async tx => {
    const ref = db.collection(COMPETITIONS).doc(competitionId), snap = await tx.get(ref);
    if (!snap.exists || snap.get("kind") !== "event") fail("not-found", "O evento não foi encontrado.");
    const c = snap.data() || {};
    if (c.members?.[uid]) return { c, replayed: true, status: c.status };
    if (c.status !== "invited") fail("failed-precondition", "As inscrições deste evento não estão abertas.");
    if (env.now >= Number(c.terms.startsAtMs)) fail("failed-precondition", "As inscrições deste evento já encerraram.");
    if ((c.participantIds || []).length >= Number(c.event.capacity)) fail("resource-exhausted", "O evento já está com todas as vagas preenchidas.");
    const me = await loadDriver(db, tx, env, uid);
    if (me.simulatorId !== c.terms.simulatorId) fail("failed-precondition", "O simulador da sua empresa não é o do evento.");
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
    const extra = { members, participantIds: Object.keys(members), companyIds: [...new Set(Object.values(members).map(m => (m as Member).companyId))], passes };
    const moved = settle(tx, env, ref, { ...c, passes: {} }, [], extra);
    return { c: { ...c, ...extra }, replayed: false, status: moved.status };
  });
  if (!out.replayed && out.status === "confirmed") await notify(db, env, out.c.participantIds, { type: "COMPETITION_CONFIRMED", competitionId, title: "Evento completo", message: `${out.c.title}: todas as vagas foram preenchidas. Confirme sua presença e o veículo.` });
  return { success: true, replayed: out.replayed, status: out.status };
}

/** Sai do evento antes do início: o passe reservado volta e a vaga reabre. */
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
    tx.update(ref, { ...extra, status: "invited", updatedAtMs: env.now });
    return { success: true, replayed: false };
  });
}

/** A organização cancela o evento (rascunho ou antes do início): todos os passes reservados voltam. */
export async function cancelOfficialEvent(db: DB, context: Context, input: unknown, env: Env) {
  requireOrganization(context);
  return cancelCompetition(db, context, input, env, { organization: true });
}

export { advanceCompetition };
