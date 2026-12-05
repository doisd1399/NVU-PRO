/**
 * Competições — progresso, apuração, resultado preliminar, contestação (24 h) e homologação.
 *
 * FONTE ÚNICA: o documento `competition_progress/{id}` (alimentado pelo livro de viagens `competition_trip_ledger`) alimenta a tela de
 * progresso, a classificação provisória E o resultado. Nada é recontado por outro caminho.
 * Uma viagem conta UMA vez por competição (o livro tem um documento por competição+viagem, criado dentro da transação).
 */
import {
  COMPETITIONS, COMPETITION_PROFILES, COMPETITION_PROGRESS, COMPETITION_STATS_LEDGER, COMPETITION_TRIP_LEDGER, COMPETITION_WALLET, LIMITS,
  MAX_TIMES, applyOutcome, buildPreliminaryResult, contestOpen, digest, homologationConflict, judgeTrip, memberList, registrationModeOf, splitPrize, tripLedgerId, standingOf,
  type Member, type ProgressRow, type ResultDoc, type StandingEntry, type TripFacts, type TripRecord, type Terms,
} from "./competitionPolicy";
import { notify, requireOrganization, uidOf, type Context, type Data, type DB, type Env, type Tx } from "./competitionShared";
import { announceSettlement, applySettlement, moneyOf, previewSettlement } from "./competitionMoneyOps";
import { fail, id, text } from "./operationalCommandPolicy";
import * as admin from "./firebaseAdmin";

const obj = (value: unknown): Data => value && typeof value === "object" && !Array.isArray(value) ? value as Data : {};
/** Tempo extra depois do fim para que registros "aguardando conferência" sejam validados antes do resultado preliminar. */
export const CONFERENCE_GRACE_MS = 6 * 3_600_000;
const MAX_AWAITING_IDS = 100;
/** Viagens guardadas por participante para o acompanhamento ao vivo (as mais recentes). */
const MAX_TRIP_RECORDS = 60;
/** Motivos em que uma viagem JÁ contada deixa de contar (viagem apagada, fora do período, que não é do Modo PRO, ou cujo valor corrigido
 *  pelo Sênior passou do teto, ficou abaixo do valor mínimo ou ficou zerado no modo faturamento). */
const RETRACT_REASONS = ["not_validated", "no_event_time", "outside_period", "not_pro_mode", "value_above_cap", "value_below_min", "no_value"];
const CHUNK = 100;
/** Varredura em páginas por id do documento (índice automático do Firestore; sem o antigo limite fixo de 1000 viagens). */
const SWEEP_PAGE = 500, SWEEP_MAX_PAGES = 40;
/** Estados em que o livro/progresso aceitam gravação: ao vivo (gatilho e varredura) e, SÓ na recontagem pedida pela organização, o resultado em contestação. */
const LIVE_ONLY = ["live"], RECOUNT_STATUSES = ["live", "preliminary", "review"];

export type ProgressDoc = { competitionId: string; participantIds: string[]; kind: string; members: Record<string, ProgressRow & { awaitingIds: string[] }>; updatedAtMs: number; revision: number; frozenAtMs: number };
const emptyRow = (): ProgressRow & { awaitingIds: string[] } => ({ valid: 0, awaiting: 0, awaitingIds: [], lastTripAtMs: 0, updatedAtMs: 0, valueCents: 0, times: [] });
const progressRef = (db: DB, competitionId: string) => db.collection(COMPETITION_PROGRESS).doc(competitionId);
export const progressOf = (doc: Data | undefined): Record<string, ProgressRow> => Object.fromEntries(Object.entries(((doc || {}).members || {}) as Record<string, ProgressRow>).map(([uid, row]) => [uid, { valid: Number(row.valid) || 0, awaiting: Number(row.awaiting) || 0, lastTripAtMs: Number(row.lastTripAtMs) || 0, updatedAtMs: Number(row.updatedAtMs) || 0, valueCents: Number(row.valueCents) || 0, times: Array.isArray(row.times) ? row.times.map(Number).filter(Number.isFinite) : [] }]));

// ───────────────────────── Viagens → fatos ─────────────────────────
/** Recibo gravado na MESMA transação que cria a viagem do Modo PRO (registerCanonicalSimpleTrip / registerGtoProReceipt). */
async function hasServerReceipt(db: DB, tripId: string, driverId: string, key: string): Promise<boolean> {
  if (!key || key.includes("/") || key.length > 1500 || !driverId) return false;
  const snap = await db.collection("pro_receipt_events").doc(key).get();
  const event = snap.exists ? snap.data() || {} : {};
  return snap.exists && text(event.tripId) === tripId && text(event.driverId) === driverId;
}
/** Fatos da viagem para a regra pura. O simulador vem da porta (o mesmo do ranking); o horário é o do EVENTO, nunca o de envio. */
export async function tripFactsOf(env: Env, tripId: string, trip: Data, companyCache: Map<string, Data | undefined>, db: DB): Promise<TripFacts> {
  const driverId = text(trip.driverId) || text(trip.motoristaId) || text(trip.userId);
  const companyId = text(trip.companyId) || text(trip.empresaId);
  if (companyId && !companyCache.has(companyId)) companyCache.set(companyId, (await db.collection("frotas").doc(companyId).get()).data());
  const atMs = env.ports.tripEventMs(trip), validated = env.ports.tripIsValid(trip);
  // Viagem já validada só é do Modo PRO se o RECIBO do servidor existir e for desta viagem e deste motorista: as marcas no documento
  // (simpleAutomation, telemetria, receiptEventKey) sozinhas não bastam, porque o servidor nunca confia no que o cliente gravou.
  const proMode = registrationModeOf(trip, validated) === "pro" && (!validated || await hasServerReceipt(db, tripId, driverId, text(trip.receiptEventKey)));
  const km = Number(trip.distanciaPercorrida), cents = Number(trip.valorCents);
  return {
    tripId, driverId, atMs, simulatorId: await env.ports.simulatorOfTrip(trip, companyCache.get(companyId)),
    vehicleId: text(trip.vehicleId) || text(trip.veiculoId), hasTrailer: Boolean(text(trip.trailerId) || text(trip.reboqueId)),
    validated, awaiting: env.ports.tripAwaiting(trip), proMode, valueCents: Number.isSafeInteger(cents) && cents > 0 ? cents : 0,
    detail: { tripId, atMs: atMs || 0, origin: text(trip.origem).slice(0, 60) || text(trip.origin).slice(0, 60), destination: text(trip.destino).slice(0, 60) || text(trip.destination).slice(0, 60),
      km: Number.isFinite(km) && km > 0 && km <= 50_000 ? Math.round(km * 10) / 10 : null, vehicleName: (text(trip.veiculoNome) || text(trip.vehicleName)).slice(0, 60), plate: (text(trip.veiculoPlaca) || text(trip.vehiclePlate)).slice(0, 20) },
  };
}

type Item = { tripId: string; driverId: string; atMs: number | null; verdict: "counted" | "awaiting" | "ignored"; reason: string; detail?: TripRecord; valueCents?: number };

/**
 * Aplica o julgamento de várias viagens a UMA competição em uma transação: cria o livro (se ainda não existir), ajusta contadores,
 * mantém a lista de registros em conferência e, enquanto a competição está ao vivo, RECUA a viagem que deixou de ser válida.
 */
async function applyItems(db: DB, env: Env, competitionId: string, items: Item[], opts: { allowRetract: boolean; statuses?: string[]; source?: string }): Promise<{ added: number; removed: number; adjusted: number }> {
  let added = 0, removed = 0, adjusted = 0;
  const statuses = opts.statuses || LIVE_ONLY;
  for (let start = 0; start < items.length; start += CHUNK) {
    const chunk = items.slice(start, start + CHUNK);
    const done = await db.runTransaction(async tx => {
      const [pSnap, compSnap, ledgers] = await Promise.all([tx.get(progressRef(db, competitionId)), tx.get(db.collection(COMPETITIONS).doc(competitionId)),
        Promise.all(chunk.map(item => tx.get(db.collection(COMPETITION_TRIP_LEDGER).doc(tripLedgerId(competitionId, item.tripId)))))]);
      if (!compSnap.exists) return { a: 0, r: 0, v: 0 };
      const comp = compSnap.data() || {};
      if (!statuses.includes(comp.status)) return { a: 0, r: 0, v: 0 };   // fora do período ao vivo o progresso está congelado (é o que o resultado usa), salvo na recontagem
      const doc: ProgressDoc = pSnap.exists ? pSnap.data() as ProgressDoc : { competitionId, participantIds: comp.participantIds || [], kind: comp.kind, members: {}, updatedAtMs: 0, revision: 0, frozenAtMs: 0 };
      const rows: ProgressDoc["members"] = { ...doc.members };
      let a = 0, r = 0, v = 0, changed = false;
      chunk.forEach((item, index) => {
        const row = { ...(rows[item.driverId] || emptyRow()) }; row.awaitingIds = [...row.awaitingIds]; row.trips = [...(row.trips || [])]; row.times = [...(row.times || [])];
        const ledger = ledgers[index], inAwaiting = row.awaitingIds.indexOf(item.tripId);
        if (item.verdict === "counted") {
          if (inAwaiting >= 0) { row.awaitingIds.splice(inAwaiting, 1); changed = true; }
          if (!ledger.exists) {
            tx.create(ledger.ref, { competitionId, tripId: item.tripId, driverId: item.driverId, atMs: item.atMs || 0, valueCents: item.valueCents || 0, countedAtMs: env.now });
            row.valueCents = (row.valueCents || 0) + (item.valueCents || 0); row.times = [...(row.times || []), item.atMs || 0].sort((x, y) => x - y).slice(0, MAX_TIMES);
            row.valid += 1; row.lastTripAtMs = Math.max(row.lastTripAtMs, item.atMs || 0); a += 1; changed = true;
            if (item.detail) row.trips = [...(row.trips || []), item.detail].sort((x, y) => x.atMs - y.atMs).slice(-MAX_TRIP_RECORDS);
          } else if (ledger.get("driverId") === item.driverId && (Number(ledger.get("valueCents")) || 0) !== (item.valueCents || 0)) {
            // Valor corrigido pelo Sênior numa viagem já contada: ajusta o placar pela diferença e registra no livro (o valor anterior fica guardado).
            const previous = Number(ledger.get("valueCents")) || 0, next = item.valueCents || 0;
            row.valueCents = Math.max(0, (row.valueCents || 0) - previous + next); v += 1; changed = true;
            tx.update(ledger.ref, { valueCents: next, valueAdjustments: [...((ledger.get("valueAdjustments") as Data[]) || []), { fromCents: previous, toCents: next, atMs: env.now, source: opts.source || "trip_write" }].slice(-20) });
          }
        } else if (item.verdict === "awaiting") {
          if (!ledger.exists && inAwaiting < 0 && row.awaitingIds.length < MAX_AWAITING_IDS) { row.awaitingIds.push(item.tripId); changed = true; }
        } else {
          if (inAwaiting >= 0) { row.awaitingIds.splice(inAwaiting, 1); changed = true; }
          if (ledger.exists && opts.allowRetract && RETRACT_REASONS.includes(item.reason) && ledger.get("driverId") === item.driverId) {
            tx.delete(ledger.ref); row.valid = Math.max(0, row.valid - 1); row.valueCents = Math.max(0, (row.valueCents || 0) - (Number(ledger.get("valueCents")) || 0)); { const at = Number(ledger.get("atMs")) || 0, k = (row.times || []).indexOf(at); if (k >= 0) row.times = (row.times || []).filter((_, n) => n !== k); } row.trips = (row.trips || []).filter(trip => trip.tripId !== item.tripId); r += 1; changed = true;
          }
        }
        row.awaiting = row.awaitingIds.length; row.updatedAtMs = env.now; rows[item.driverId] = row;
      });
      if (!changed) return { a: 0, r: 0, v: 0 };
      tx.set(progressRef(db, competitionId), { ...doc, participantIds: comp.participantIds || doc.participantIds, kind: comp.kind, members: rows, updatedAtMs: env.now, revision: (doc.revision || 0) + 1 });
      return { a, r, v };
    });
    added += done.a; removed += done.r; adjusted += done.v;
  }
  return { added, removed, adjusted };
}

/** Gatilho de uma viagem gravada: julga a viagem para cada competição ao vivo do motorista. */
export async function applyTripWrite(db: DB, env: Env, tripId: string, trip: Data | undefined): Promise<number> {
  if (!trip) return 0;
  const driverId = text(trip.driverId) || text(trip.motoristaId) || text(trip.userId);
  if (!driverId) return 0;
  const live = await db.collection(COMPETITIONS).where("participantIds", "array-contains", driverId).where("status", "==", "live").limit(20).get();
  let touched = 0;
  const cache = new Map<string, Data | undefined>();
  for (const row of live.docs) {
    const comp = row.data() || {}, facts = await tripFactsOf(env, tripId, trip, cache, db);
    const me = (comp.members || {})[driverId] as Member | undefined; if (!me) continue;
    const verdict = judgeTrip(facts, { participantId: driverId, terms: comp.terms as Terms, windowStartMs: comp.terms.startsAtMs, windowEndMs: comp.terms.endsAtMs, alreadyCounted: false, participantVehicleId: me.vehicle?.vehicleId });
    const result = await applyItems(db, env, row.id, [{ tripId, driverId, atMs: facts.atMs, verdict: verdict.verdict, reason: verdict.reason, detail: facts.detail, valueCents: facts.valueCents }], { allowRetract: true });
    touched += result.added + result.removed;
  }
  return touched;
}

/** Troca a lista de registros em conferência pelo que a varredura viu agora (some o que foi apagado ou deixou de existir). */
async function replaceAwaiting(db: DB, env: Env, competitionId: string, perDriver: Record<string, string[]>, statuses: string[] = LIVE_ONLY): Promise<void> {
  await db.runTransaction(async tx => {
    const [pSnap, cSnap] = await Promise.all([tx.get(progressRef(db, competitionId)), tx.get(db.collection(COMPETITIONS).doc(competitionId))]);
    if (!cSnap.exists || !statuses.includes(cSnap.get("status"))) return;
    const doc = pSnap.exists ? pSnap.data() as ProgressDoc : { competitionId, participantIds: cSnap.get("participantIds") || [], kind: cSnap.get("kind"), members: {}, updatedAtMs: 0, revision: 0, frozenAtMs: 0 } as ProgressDoc;
    const rows = { ...doc.members }; let changed = false;
    for (const [driverId, ids] of Object.entries(perDriver)) {
      const row = { ...(rows[driverId] || emptyRow()) }, next = ids.slice(0, MAX_AWAITING_IDS);
      if (JSON.stringify([...row.awaitingIds].sort()) === JSON.stringify([...next].sort())) continue;
      row.awaitingIds = next; row.awaiting = next.length; row.updatedAtMs = env.now; rows[driverId] = row; changed = true;
    }
    if (changed) tx.set(progressRef(db, competitionId), { ...doc, members: rows, updatedAtMs: env.now, revision: (doc.revision || 0) + 1 });
  });
}

/** Todos os documentos de uma consulta de igualdade, em páginas por id (sem índice composto novo). `truncated` quando passa do teto de páginas. */
async function allPages(db: DB, collection: string, field: string, value: string): Promise<{ docs: FirebaseFirestore.QueryDocumentSnapshot[]; truncated: boolean }> {
  const docs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
  let cursor: FirebaseFirestore.QueryDocumentSnapshot | null = null;
  for (let page = 0; page < SWEEP_MAX_PAGES; page++) {
    let query = db.collection(collection).where(field, "==", value).orderBy(admin.firestore.FieldPath.documentId()).limit(SWEEP_PAGE);
    if (cursor) query = query.startAfter(cursor);
    const snap = await query.get();
    docs.push(...snap.docs);
    if (snap.size < SWEEP_PAGE) return { docs, truncated: false };
    cursor = snap.docs[snap.docs.length - 1];
  }
  return { docs, truncated: true };
}

/**
 * Varredura completa (a pedido do participante, antes de encerrar e na recontagem da organização): reconta os registros do período de cada
 * participante. Busca por `driverId` E por `motoristaId` (registros antigos), em páginas, sem repetir a mesma viagem; o livro só ganha UMA
 * entrada por viagem (criada dentro da transação). Viagem já contada com valor corrigido tem o valor ajustado.
 */
export async function syncProgress(db: DB, env: Env, competitionId: string, opts: { recount?: boolean } = {}): Promise<{ added: number; removed: number; adjusted: number; awaiting: number; truncated: boolean }> {
  const statuses = opts.recount ? RECOUNT_STATUSES : LIVE_ONLY;
  const snap = await db.collection(COMPETITIONS).doc(competitionId).get();
  const comp = snap.data();
  if (!snap.exists || !comp || !statuses.includes(comp.status)) return { added: 0, removed: 0, adjusted: 0, awaiting: 0, truncated: false };
  const cache = new Map<string, Data | undefined>();
  const ledgerRows = await allPages(db, COMPETITION_TRIP_LEDGER, "competitionId", competitionId);
  const ledgered = new Map(ledgerRows.docs.map(row => [text(row.get("tripId")), Number(row.get("valueCents")) || 0]));
  const awaitingNow: Record<string, string[]> = {};
  let added = 0, removed = 0, adjusted = 0, truncated = ledgerRows.truncated;
  const { startsAtMs, endsAtMs } = comp.terms;
  for (const m of memberList(comp as never)) {
    awaitingNow[m.uid] = [];
    const seen = new Set<string>(), items: Item[] = [];
    for (const field of ["driverId", "motoristaId"]) {
      const page = await allPages(db, "historico_viagens", field, m.uid); truncated = truncated || page.truncated;
      for (const doc of page.docs) {
        if (seen.has(doc.id)) continue; seen.add(doc.id);
        const data = doc.data() || {}, isLedgered = ledgered.has(doc.id);
        // Antes de qualquer leitura extra: viagem que não está no livro e cujo horário fica fora do período não muda nada.
        const quickAt = env.ports.tripEventMs(data);
        if (!isLedgered && quickAt != null && (quickAt < startsAtMs || quickAt > endsAtMs)) continue;
        const facts = await tripFactsOf(env, doc.id, data, cache, db);
        const verdict = judgeTrip(facts, { participantId: m.uid, terms: comp.terms, windowStartMs: startsAtMs, windowEndMs: endsAtMs, alreadyCounted: false, participantVehicleId: m.vehicle?.vehicleId });
        // Só entra no livro o que muda algo: viagem nova válida/em conferência, valor corrigido, ou viagem já contada que deixou de valer.
        if (verdict.verdict === "counted" && (!isLedgered || ledgered.get(doc.id) !== facts.valueCents)) items.push({ tripId: doc.id, driverId: m.uid, atMs: facts.atMs, verdict: "counted", reason: "", detail: facts.detail, valueCents: facts.valueCents });
        else if (verdict.verdict === "awaiting" && !isLedgered) { awaitingNow[m.uid].push(doc.id); items.push({ tripId: doc.id, driverId: m.uid, atMs: facts.atMs, verdict: "awaiting", reason: verdict.reason }); }
        else if (verdict.verdict === "ignored" && isLedgered && RETRACT_REASONS.includes(verdict.reason)) items.push({ tripId: doc.id, driverId: m.uid, atMs: facts.atMs, verdict: "ignored", reason: verdict.reason });
      }
    }
    const result = await applyItems(db, env, competitionId, items, { allowRetract: true, statuses, source: opts.recount ? "recount" : "sweep" });
    added += result.added; removed += result.removed; adjusted += result.adjusted;
  }
  await replaceAwaiting(db, env, competitionId, awaitingNow, statuses);
  const progress = (await progressRef(db, competitionId).get()).data();
  return { added, removed, adjusted, awaiting: Object.values(progressOf(progress)).reduce((sum, row) => sum + row.awaiting, 0), truncated };
}

// ───────────────────────── Encerramento e resultado preliminar ─────────────────────────
/** Encerra o período: varre os registros, espera a conferência (até 6 h) e publica o resultado PRELIMINAR com 24 h para contestar. */
export async function closeCompetition(db: DB, env: Env, competitionId: string): Promise<{ status: string }> {
  const first = (await db.collection(COMPETITIONS).doc(competitionId).get()).data();
  if (!first || first.status !== "live" || env.now < Number(first.endsAtMs)) return { status: first?.status || "missing" };
  await syncProgress(db, env, competitionId);
  const out = await db.runTransaction(async tx => {
    const ref = db.collection(COMPETITIONS).doc(competitionId);
    const [snap, pSnap] = await Promise.all([tx.get(ref), tx.get(progressRef(db, competitionId))]);
    const comp = snap.data();
    if (!snap.exists || !comp || comp.status !== "live") return { status: comp?.status || "missing", comp: comp || {}, published: false };
    const progress = progressOf(pSnap.data()), waiting = Object.values(progress).reduce((sum, row) => sum + row.awaiting, 0);
    if (waiting > 0 && env.now < Number(comp.endsAtMs) + CONFERENCE_GRACE_MS) return { status: "live", comp, published: false };
    const result = buildPreliminaryResult(comp as never, progress, env.now);
    const prizeEntries = prizeEntriesFor(comp, result.standing, env.now);
    const existing = await Promise.all(Object.keys(prizeEntries).map(uid => tx.get(db.collection(COMPETITION_WALLET).doc(`${competitionId}__${uid}`))));
    tx.update(ref, { status: "preliminary", endedAtMs: env.now, result, resultByUid: outcomesByUid(comp, result.standing), updatedAtMs: env.now, ...projectionPatch(comp, result.standing) });
    if (pSnap.exists) tx.update(progressRef(db, competitionId), { frozenAtMs: env.now });
    Object.entries(prizeEntries).forEach(([uid, cents], index) => { if (!existing[index].exists) tx.create(db.collection(COMPETITION_WALLET).doc(`${competitionId}__${uid}`), { userId: uid, competitionId, kind: "prize", amountCents: cents, state: "pending", payoutId: null, createdAtMs: env.now, updatedAtMs: env.now }); });
    return { status: "preliminary", comp, published: true, result };
  });
  if (out.published) await notify(db, env, Object.keys(out.comp.members || {}), { type: "COMPETITION_RESULT", competitionId, title: "Resultado preliminar", message: `${out.comp.title}: o resultado preliminar saiu. Você tem 24 horas para contestar.` });
  return { status: out.status };
}

/**
 * Competição com valor: o que cada pessoa receberia com o resultado ATUAL ("a receber"). É só uma prévia mostrada no app; o dinheiro só
 * vai para a carteira na homologação, com o resultado final (contestação pode mudar a classificação).
 */
export function projectionPatch(comp: Data, standing: StandingEntry[]): Data {
  const settlement = previewSettlement(comp, standing, outcomesByUid(comp, standing));
  return settlement ? { moneyProjection: { reason: settlement.reason, feeCents: settlement.feeCents, entries: settlement.entries } } : {};
}

/** Prêmio SOMENTE de evento gratuito patrocinado e financiado. Premiados são motoristas (um por posição; empates dividem). */
export function prizeEntriesFor(comp: Data, standing: StandingEntry[], _nowMs: number): Record<string, number> {
  const prize = comp.event?.prize;
  if (comp.kind !== "event" || comp.event?.mode !== "sponsored" || !prize || prize.funded !== true) return {};
  const split = splitPrize(prize, standing.filter(s => s.kind === "driver").map(s => ({ id: s.id, position: s.position })));
  return Object.fromEntries(Object.entries(split).filter(([, cents]) => cents > 0));
}
/** Resultado de cada pessoa (para filtros do histórico): dupla e empresa passam o resultado da equipe aos integrantes. */
export function outcomesByUid(comp: Data, standing: StandingEntry[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of memberList(comp as never)) {
    const entry = standing.find(s => s.kind === "driver" ? s.id === m.uid : s.kind === "team" ? s.id === `team_${m.team}` : s.id === m.companyId);
    if (entry) out[m.uid] = entry.outcome;
  }
  return out;
}

// ───────────────────────── Contestação ─────────────────────────
/** Qualquer participante contesta o resultado preliminar durante as 24 h. Um pedido aberto por pessoa. */
export async function contestResult(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), raw = obj(input), competitionId = id(raw.competitionId, "Competição");
  const reason = text(raw.reason).replace(/\s+/g, " ").slice(0, 400);
  if (reason.length < 10) fail("invalid-argument", "Explique o motivo da contestação (pelo menos 10 caracteres).");
  const outcome = await db.runTransaction(async tx => {
    const ref = db.collection(COMPETITIONS).doc(competitionId), snap = await tx.get(ref);
    if (!snap.exists) fail("not-found", "A competição não foi encontrada.");
    const c = snap.data() || {};
    if (!(c.members || {})[uid]) fail("permission-denied", "Só participantes podem contestar.");
    const result = c.result as ResultDoc | null;
    if (c.status !== "preliminary" || !result) fail("failed-precondition", "Só dá para contestar um resultado preliminar.");
    if (!contestOpen(result!, env.now)) fail("failed-precondition", "O prazo de 24 horas para contestar terminou.");
    if (result!.contests.some(x => x.byUid === uid && x.status === "open")) return { c, replayed: true };
    const contest = { id: `ct_${digest([competitionId, uid, env.now]).slice(0, 12)}`, byUid: uid, atMs: env.now, reason, status: "open" as const };
    tx.update(ref, { result: { ...result, contests: [...result!.contests, contest] }, updatedAtMs: env.now });
    return { c, replayed: false };
  });
  return { success: true, replayed: outcome.replayed };
}

async function conflictFor(db: DB, tx: Tx | null, uid: string, comp: Data): Promise<string | null> {
  const read = (query: FirebaseFirestore.Query) => tx ? tx.get(query) : query.get();
  const [member, owned] = await Promise.all([read(db.collection("companyMembers").where("userId", "==", uid).where("status", "==", "active")), read(db.collection("frotas").where("ownerId", "==", uid))]);
  const userCompanyIds = [...member.docs.map(d => text(d.get("companyId"))), ...owned.docs.map(d => d.id)].filter(Boolean);
  return homologationConflict({ uid, participantIds: comp.participantIds || [], participantCompanyIds: comp.companyIds || [], userCompanyIds, createdBy: text(comp.createdBy), kind: comp.kind });
}

/** Responsável sem conflito resolve uma contestação: mantém o resultado ou REFAZ a apuração (novo preliminar, nova janela de 24 h). */
export async function resolveContest(db: DB, context: Context, input: unknown, env: Env) {
  const uid = requireOrganization(context), raw = obj(input), competitionId = id(raw.competitionId, "Competição"), contestId = id(raw.contestId, "Contestação"), decision = text(raw.decision);
  if (!["dismiss", "recompute"].includes(decision)) fail("invalid-argument", "Decisão inválida (manter ou refazer a apuração).");
  const note = text(raw.note).slice(0, 300);
  // "Refazer a apuração" RECONTA as viagens do período (inclusive as confirmadas depois do resultado e valores corrigidos) antes de recalcular.
  // A recontagem só roda para quem pode decidir (organização sem conflito) e com a contestação ainda aberta; a transação abaixo confere de novo.
  let recount: { added: number; removed: number; adjusted: number; truncated: boolean } | null = null;
  if (decision === "recompute") {
    const pre = (await db.collection(COMPETITIONS).doc(competitionId).get()).data() || {};
    const open = ((pre.result as ResultDoc | null)?.contests || []).some(x => x.id === contestId && x.status !== "resolved");
    if (open && ["preliminary", "review"].includes(pre.status) && !(await conflictFor(db, null, uid, pre))) {
      const { added, removed, adjusted, truncated } = await syncProgress(db, env, competitionId, { recount: true });
      recount = { added, removed, adjusted, truncated };
    }
  }
  return db.runTransaction(async tx => {
    const ref = db.collection(COMPETITIONS).doc(competitionId);
    const [snap, pSnap] = await Promise.all([tx.get(ref), tx.get(progressRef(db, competitionId))]);
    if (!snap.exists) fail("not-found", "A competição não foi encontrada.");
    const c = snap.data() || {}, result = c.result as ResultDoc | null;
    if (!result || !["preliminary", "review"].includes(c.status)) fail("failed-precondition", "Esta competição não tem resultado em contestação.");
    const conflict = await conflictFor(db, tx, uid, c); if (conflict) fail("permission-denied", conflict);
    const target = result!.contests.find(x => x.id === contestId);
    if (!target) fail("not-found", "A contestação não foi encontrada.");
    if (target!.status === "resolved") return { success: true, replayed: true };
    const contests = result!.contests.map(x => x.id === contestId ? { ...x, status: "resolved" as const, decision: `${decision}${note ? `: ${note}` : ""}` } : x);
    if (decision === "recompute") {
      const fresh = buildPreliminaryResult(c as never, progressOf(pSnap.data()), env.now);
      const trace = { atMs: env.now, byUid: uid, contestId, added: recount?.added || 0, removed: recount?.removed || 0, adjusted: recount?.adjusted || 0, truncated: recount?.truncated || false };
      tx.update(ref, { status: "preliminary", result: { ...fresh, contests, recount: trace }, resultByUid: outcomesByUid(c, fresh.standing), recounts: [...((c.recounts as Data[]) || []), trace].slice(-20), updatedAtMs: env.now, ...projectionPatch(c, fresh.standing) });
    } else tx.update(ref, { result: { ...result, contests }, updatedAtMs: env.now });
    return { success: true, replayed: false };
  });
}

/** A janela de contestação passou: o resultado aguarda a homologação. Chamada pela rotina agendada (idempotente). */
export async function moveToReview(db: DB, env: Env, competitionId: string): Promise<boolean> {
  return db.runTransaction(async tx => {
    const ref = db.collection(COMPETITIONS).doc(competitionId), snap = await tx.get(ref), c = snap.data();
    if (!snap.exists || !c || c.status !== "preliminary" || !c.result || contestOpen(c.result, env.now)) return false;
    tx.update(ref, { status: "review", updatedAtMs: env.now });
    return true;
  });
}

// ───────────────────────── Homologação ─────────────────────────
/** Responsável autorizado e SEM conflito de interesse homologa. Só então entram no perfil as estatísticas e o prêmio fica disponível. */
export async function homologate(db: DB, context: Context, input: unknown, env: Env) {
  const uid = requireOrganization(context), competitionId = id(obj(input).competitionId, "Competição");
  const out = await db.runTransaction(async tx => {
    const ref = db.collection(COMPETITIONS).doc(competitionId), snap = await tx.get(ref);
    if (!snap.exists) fail("not-found", "A competição não foi encontrada.");
    const c = snap.data() || {}, result = c.result as ResultDoc | null;
    if (c.status === "completed") return { c, replayed: true };
    if (!result || !["preliminary", "review"].includes(c.status)) fail("failed-precondition", "Só dá para homologar depois do resultado preliminar.");
    if (contestOpen(result!, env.now)) fail("failed-precondition", "Aguarde o fim da janela de 24 horas para contestar.");
    if (result!.contests.some(x => x.status === "open")) fail("failed-precondition", "Há contestações abertas: resolva todas antes de homologar.");
    const conflict = await conflictFor(db, tx, uid, c); if (conflict) fail("permission-denied", conflict);
    const subjects = statSubjects(c, result!.standing);
    const reads = await Promise.all(subjects.map(async s => ({ s, profile: await tx.get(db.collection(COMPETITION_PROFILES).doc(`${s.kind}_${s.id}`)), ledger: await tx.get(db.collection(COMPETITION_STATS_LEDGER).doc(`${competitionId}__${s.kind}_${s.id}`)) })));
    const wallets = await Promise.all(Object.keys(prizeEntriesFor(c, result!.standing, env.now)).map(async userId => ({ userId, snap: await tx.get(db.collection(COMPETITION_WALLET).doc(`${competitionId}__${userId}`)) })));
    for (const { s, profile, ledger } of reads) {
      if (ledger.exists) continue;
      const base = profile.exists ? profile.data() || {} : { kind: s.kind, subjectId: s.id, favorites: [] };
      tx.set(profile.ref, { ...base, kind: s.kind, subjectId: s.id, stats: applyOutcome(base.stats, { competitionId, title: text(c.title), modality: c.modality, simulatorId: text(c.simulatorId), outcome: s.outcome, endedAtMs: Number(c.endedAtMs) || env.now }), updatedAtMs: env.now });
      tx.create(ledger.ref, { competitionId, kind: s.kind, subjectId: s.id, outcome: s.outcome, atMs: env.now });
    }
    for (const w of wallets) if (w.snap.exists && w.snap.get("state") === "pending") tx.update(w.snap.ref, { state: "available", updatedAtMs: env.now });
    // Competição com valor: liquida AGORA, com a classificação final (prêmio/devolução na carteira, taxa e retenções encerradas, tudo no livro-razão).
    const money = moneyOf(c), settlement = money ? previewSettlement(c, result!.standing, outcomesByUid(c, result!.standing)) : null;
    const settledMoney = money && settlement ? applySettlement(tx, db, env, competitionId, money, settlement) : null;
    tx.update(ref, { status: "completed", result: { ...result, status: "final", homologatedBy: uid, homologatedAtMs: env.now }, updatedAtMs: env.now, ...(settledMoney ? { money: settledMoney } : {}) });
    return { c, replayed: false, settlement };
  });
  if (!out.replayed) await notify(db, env, Object.keys(out.c.members || {}), { type: "COMPETITION_HOMOLOGATED", competitionId, title: "Resultado homologado", message: `${out.c.title}: o resultado final foi homologado e já está no seu histórico.` });
  if (!out.replayed && out.settlement) await announceSettlement(db, env, competitionId, text(out.c.title) || "Disputa", out.settlement);
  return { success: true, replayed: out.replayed };
}

/** Quem recebe estatística: cada motorista participante e, no confronto de empresas, também cada empresa. */
export function statSubjects(c: Data, standing: StandingEntry[]): { kind: "driver" | "company"; id: string; outcome: StandingEntry["outcome"] }[] {
  const out: { kind: "driver" | "company"; id: string; outcome: StandingEntry["outcome"] }[] = [];
  const byUid = outcomesByUid(c, standing);
  for (const m of memberList(c as never)) if (byUid[m.uid]) out.push({ kind: "driver", id: m.uid, outcome: byUid[m.uid] as StandingEntry["outcome"] });
  if (c.modality === "companies") for (const s of standing) if (s.kind === "company") out.push({ kind: "company", id: s.id, outcome: s.outcome });
  return out;
}

export { standingOf, LIMITS };
