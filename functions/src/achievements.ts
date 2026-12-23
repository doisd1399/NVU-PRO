import * as functions from "firebase-functions/v1";
import * as admin from "./firebaseAdmin";
import { requireActiveSenior } from "./seniorAccountCommands";
import { ACHIEVEMENTS, type AchievementKind } from "./achievementsCatalog";
import {
  applyJob, applyRankAwards, applyTrip, awardsForPosition, emptyState, parseState, removeTrip,
  type AchState, type TripEvent, type Unlock,
} from "./achievementsEngine";
import {
  aggregateDocumentId, companyIdOf, driverIdOf, isValidCompletedTrip, loadSimulatorCatalog, scoreCompanyIdOf, tripMetricDate,
} from "./rankingAggregates";
import { rankedParticipants } from "./rankingStandingPolicy";
import { closedPeriodsInRange, dateKey } from "./rankingCalendar";
import { isTripMetricStampOnlyChange } from "./tripMetricDate";

/**
 * Conquistas dos perfis (motorista e empresa). Perfis são PÚBLICOS para leitura; só o servidor grava.
 *
 * - achievement_profiles/{driver|company}_{id}: contadores, últimos dias, metas do período e níveis desbloqueados (cada um com a data).
 * - achievement_profiles/{perfil}/unlocks/{conquista}_{nível}: um documento por desbloqueio (é o que o assistente observa).
 * - achievement_trip_ledger/{viagem} e achievement_job_ledger/{trabalho}: o que cada viagem/trabalho JÁ somou, para que repetir o evento
 *   (a plataforma entrega "pelo menos uma vez") ou reescrever o documento não conte duas vezes, e para que uma correção recue o total.
 * - achievement_awards/…: uma linha por (período fechado, simulador, perfil) já premiado no ranking.
 */
export const PROFILES = "achievement_profiles";
export const TRIP_LEDGER = "achievement_trip_ledger";
export const JOB_LEDGER = "achievement_job_ledger";
export const AWARD_LEDGER = "achievement_awards";
/** Desbloqueio cujo fato aconteceu há mais que isto é "retroativo": entra no histórico, mas o assistente não o anuncia. */
export const RETROACTIVE_AFTER_MS = 3 * 24 * 3_600_000;

const db = () => admin.firestore();
const profileId = (kind: AchievementKind, id: string) => `${kind}_${id}`;
const safeId = (value: string) => value.replace(/[^a-zA-Z0-9%_.~-]/g, "_").slice(0, 300);
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const toMs = (v: any): number | null => {
  if (v == null || v === "") return null;
  try { const n = typeof v?.toMillis === "function" ? v.toMillis() : typeof v?.seconds === "number" ? v.seconds * 1000 : typeof v === "number" ? v : Date.parse(String(v)); return Number.isFinite(n) && n > 0 ? n : null; } catch { return null; }
};

// ───────────────────────── Viagens ─────────────────────────
export type CountedTrip = { driverId: string; creditCompanyId: string; dayKey: string; atMs: number; driverPartner: boolean; companyPartner: boolean };

/** A viagem que conta (a mesma regra do ranking: confirmada pelo servidor, com motorista, empresa e data). */
export function countedTripOf(data: FirebaseFirestore.DocumentData | undefined | null): CountedTrip | null {
  if (!data || !isValidCompletedTrip(data)) return null;
  const date = tripMetricDate(data), driverId = driverIdOf(data), executor = companyIdOf(data), credit = scoreCompanyIdOf(data);
  if (!date || !driverId || !credit) return null;
  return { driverId, creditCompanyId: credit, dayKey: dateKey(date), atMs: date.getTime(), driverPartner: Boolean(data.partnershipId), companyPartner: credit !== executor };
}
const tripSignature = (t: CountedTrip | null): string => t ? [t.driverId, t.creditCompanyId, t.dayKey, t.atMs, t.driverPartner ? 1 : 0, t.companyPartner ? 1 : 0].join("|") : "";
const driverEvent = (t: CountedTrip): TripEvent => ({ dayKey: t.dayKey, atMs: t.atMs, partner: t.driverPartner });
const companyEvent = (t: CountedTrip): TripEvent => ({ dayKey: t.dayKey, atMs: t.atMs, partner: t.companyPartner, driverId: t.driverId });

type Subject = { kind: AchievementKind; id: string };
type Ledger = { sig: string; c: CountedTrip };

function serialize(state: AchState, previousRevision: number): Record<string, unknown> {
  return { v: 1, kind: state.kind, subjectId: state.subjectId, m: state.m, days: state.days, goals: state.goals, drivers: state.drivers, unlocked: state.unlocked,
    revision: previousRevision + 1, updatedAt: admin.firestore.FieldValue.serverTimestamp() };
}
function unlockDoc(kind: AchievementKind, subjectId: string, unlock: Unlock, nowMs: number, retroactive: boolean) {
  return { v: 1, kind, subjectId, achievementId: unlock.achievementId, tier: unlock.tier, unlockedAtMs: unlock.at, createdAtMs: nowMs, retroactive };
}
const isRetroactive = (atMs: number, nowMs: number) => nowMs - atMs > RETROACTIVE_AFTER_MS;

/**
 * Ajusta os perfis pela diferença entre o que a viagem JÁ somou (livro) e o que ela é agora. Idempotente: se nada mudou, não escreve.
 * Tudo em uma transação (leituras antes das escritas).
 */
export async function syncTrip(tripId: string, after: CountedTrip | null, nowMs = Date.now()): Promise<{ changed: boolean; unlocks: number }> {
  const firestore = db();
  return firestore.runTransaction(async (tx) => {
    const ledgerRef = firestore.collection(TRIP_LEDGER).doc(tripId);
    const ledgerSnap = await tx.get(ledgerRef);
    const before = ledgerSnap.exists ? (ledgerSnap.data() as Ledger) : null;
    if ((before?.sig ?? "") === tripSignature(after)) return { changed: false, unlocks: 0 };

    const subjects = new Map<string, Subject>();
    const add = (s: Subject) => subjects.set(profileId(s.kind, s.id), s);
    if (before) { add({ kind: "driver", id: before.c.driverId }); add({ kind: "company", id: before.c.creditCompanyId }); }
    if (after) { add({ kind: "driver", id: after.driverId }); add({ kind: "company", id: after.creditCompanyId }); }
    const refs = [...subjects.entries()].map(([id, s]) => ({ id, s, ref: firestore.collection(PROFILES).doc(id) }));
    const snaps = await Promise.all(refs.map(r => tx.get(r.ref)));

    let count = 0;
    refs.forEach(({ s, ref }, index) => {
      const data = snaps[index].exists ? snaps[index].data() : undefined;
      let state = parseState(data, s.kind, s.id);
      const revision = Number(data?.revision) || 0;
      const isDriver = s.kind === "driver";
      if (before) {
        const mine = isDriver ? before.c.driverId === s.id : before.c.creditCompanyId === s.id;
        if (mine) state = removeTrip(state, isDriver ? driverEvent(before.c) : companyEvent(before.c));
      }
      const unlocks: Unlock[] = [];
      if (after) {
        const mine = isDriver ? after.driverId === s.id : after.creditCompanyId === s.id;
        if (mine) { const next = applyTrip(state, isDriver ? driverEvent(after) : companyEvent(after)); state = next.state; unlocks.push(...next.unlocks); }
      }
      tx.set(ref, serialize(state, revision));
      for (const unlock of unlocks) {
        tx.set(ref.collection("unlocks").doc(`${unlock.achievementId}_${unlock.tier}`), unlockDoc(s.kind, s.id, unlock, nowMs, isRetroactive(unlock.at, nowMs)));
        count += 1;
      }
    });
    if (after) tx.set(ledgerRef, { sig: tripSignature(after), c: after, countedAtMs: nowMs }); else tx.delete(ledgerRef);
    return { changed: true, unlocks: count };
  });
}

export const updateAchievementsOnTripWrite = functions.runWith({ failurePolicy: true }).region("us-central1").firestore
  .document("historico_viagens/{tripId}")
  .onWrite(async (change, context) => {
    // A write that only stamped metricAt changes nothing this trigger reads.
    if (isTripMetricStampOnlyChange(change.before.exists ? change.before.data() : undefined, change.after.exists ? change.after.data() : undefined)) return;
    const tripId = context.params.tripId as string;
    await syncTrip(tripId, countedTripOf(change.after.exists ? change.after.data() : undefined));
  });

// ───────────────────────── Trabalhos concluídos ─────────────────────────
export type CountedJob = { driverId: string; companyId: string; atMs: number; onTime: boolean | null };
export function countedJobOf(data: FirebaseFirestore.DocumentData | undefined | null): CountedJob | null {
  if (!data || data.deleted === true || text(data.status) !== "completed") return null;
  const atMs = toMs(data.completedAt) ?? toMs(data.finishedAt);
  const driverId = text(data.driverId) || text(data.motoristaId) || text(data.assignedDriverId);
  const companyId = text(data.companyId) || text(data.empresaId);
  if (atMs == null || !driverId || !companyId) return null;
  const dueMs = toMs(data.dueAt) ?? toMs(data.deadlineDate);
  return { driverId, companyId, atMs, onTime: dueMs != null ? atMs <= dueMs : null };
}

/** A conclusão conta UMA vez (livro por trabalho): reescrever o trabalho depois não soma de novo. */
export async function syncJob(jobId: string, job: CountedJob | null, nowMs = Date.now()): Promise<{ counted: boolean }> {
  if (!job) return { counted: false };
  const firestore = db();
  return firestore.runTransaction(async (tx) => {
    const ledgerRef = firestore.collection(JOB_LEDGER).doc(jobId);
    const driverRef = firestore.collection(PROFILES).doc(profileId("driver", job.driverId)), companyRef = firestore.collection(PROFILES).doc(profileId("company", job.companyId));
    const [ledger, driverSnap, companySnap] = await Promise.all([tx.get(ledgerRef), tx.get(driverRef), tx.get(companyRef)]);
    if (ledger.exists) return { counted: false };
    for (const [kind, id, ref, snap] of [["driver", job.driverId, driverRef, driverSnap], ["company", job.companyId, companyRef, companySnap]] as const) {
      const data = snap.exists ? snap.data() : undefined;
      const next = applyJob(parseState(data, kind, id), { atMs: job.atMs, onTime: job.onTime });
      tx.set(ref, serialize(next.state, Number(data?.revision) || 0));
      for (const unlock of next.unlocks) tx.set(ref.collection("unlocks").doc(`${unlock.achievementId}_${unlock.tier}`), unlockDoc(kind, id, unlock, nowMs, isRetroactive(unlock.at, nowMs)));
    }
    tx.set(ledgerRef, { driverId: job.driverId, companyId: job.companyId, atMs: job.atMs, onTime: job.onTime, countedAtMs: nowMs });
    return { counted: true };
  });
}

export const updateAchievementsOnJobWrite = functions.runWith({ failurePolicy: true }).region("us-central1").firestore
  .document("trabalhos/{jobId}")
  .onWrite(async (change, context) => {
    if (!change.after.exists) return;
    await syncJob(context.params.jobId as string, countedJobOf(change.after.data()));
  });

// ───────────────────────── Ranking: períodos FECHADOS ─────────────────────────
/**
 * Premia o top 10/3/líder de um período já fechado (agregado completo do schema atual). Cada perfil é premiado uma vez por período e simulador.
 * O desbloqueio leva a data do FIM do período (e não a de quando o prêmio foi processado): período que fechou há mais de 3 dias é retroativo
 * (entra na coleção sem aviso); recém-fechado conta como novo e o assistente avisa.
 */
export async function awardPeriod(simulatorId: string, periodKey: string, nowMs = Date.now(), periodEndMs?: number): Promise<{ status: "awarded" | "missing"; awarded: number }> {
  const firestore = db();
  const atMs = periodEndMs != null && Number.isFinite(periodEndMs) && periodEndMs <= nowMs ? periodEndMs : nowMs;
  const snap = await firestore.collection("ranking_aggregates").doc(aggregateDocumentId(simulatorId, periodKey)).get();
  if (!snap.exists) return { status: "missing", awarded: 0 };
  const doc = snap.data() as Record<string, unknown>;
  let awarded = 0;
  for (const kind of ["driver", "company"] as AchievementKind[]) {
    const rows = rankedParticipants(doc, kind);
    if (!rows) continue;
    for (let index = 0; index < Math.min(10, rows.length); index++) {
      const awards = awardsForPosition(index + 1, rows.length);
      if (!awards.length) continue;
      const id = rows[index].id;
      const done = await firestore.runTransaction(async (tx) => {
        const awardRef = firestore.collection(AWARD_LEDGER).doc(safeId(`${simulatorId}__${periodKey}__${kind}_${id}`));
        const ref = firestore.collection(PROFILES).doc(profileId(kind, id));
        const [award, profile] = await Promise.all([tx.get(awardRef), tx.get(ref)]);
        if (award.exists) return false;
        const data = profile.exists ? profile.data() : undefined;
        const next = applyRankAwards(parseState(data, kind, id), awards, atMs);
        tx.set(ref, serialize(next.state, Number(data?.revision) || 0));
        for (const unlock of next.unlocks) tx.set(ref.collection("unlocks").doc(`${unlock.achievementId}_${unlock.tier}`), unlockDoc(kind, id, unlock, nowMs, isRetroactive(unlock.at, nowMs)));
        tx.set(awardRef, { simulatorId, periodKey, kind, subjectId: id, position: index + 1, total: rows.length, awards, periodEndMs: atMs, awardedAtMs: nowMs });
        return true;
      });
      if (done) awarded += 1;
    }
  }
  return { status: "awarded", awarded };
}

/** Todos os períodos (semana e mês) já encerrados na janela, em todos os simuladores. */
export async function awardClosedPeriods(sinceMs: number, nowMs = Date.now()): Promise<{ periods: number; awarded: number; missing: number }> {
  const catalog = await loadSimulatorCatalog();
  const periods = closedPeriodsInRange(new Date(sinceMs), new Date(nowMs), ["semana", "mes"], new Date(nowMs));
  let awarded = 0, missing = 0;
  for (const period of periods) for (const descriptor of catalog.descriptors) {
    const result = await awardPeriod(descriptor.id, period.key, nowMs, period.end.getTime());
    if (result.status === "missing") missing += 1; else awarded += result.awarded;
  }
  return { periods: periods.length, awarded, missing };
}

/** Todo dia de manhã: premia os períodos que fecharam nos últimos dias (premiar de novo é inofensivo). */
export const achievementRankingTick = functions.runWith({ timeoutSeconds: 540 }).pubsub.schedule("20 3 * * *").timeZone("America/Sao_Paulo").onRun(async () => {
  await awardClosedPeriods(Date.now() - 10 * 24 * 3_600_000);
});

// ───────────────────────── Histórico desde o início ─────────────────────────
const PAGE = 500;
const WRITE_BATCH = 400;

export type RebuildReport = { trips: number; counted: number; drivers: number; companies: number; jobs: number; unlocks: number; settled: number; dryRun: boolean };

/**
 * Refaz TODOS os perfis a partir do histórico (viagens confirmadas e trabalhos concluídos, em ordem cronológica) com o MESMO motor do tempo real.
 * Desbloqueios antigos ficam com a data do fato e marcados como retroativos (o assistente não os anuncia). É seguro repetir: o resultado é o mesmo.
 * Viagens que o tempo real contou enquanto a carga rodava são recontadas no final.
 */
export async function rebuildAchievements(options: { dryRun?: boolean; nowMs?: number } = {}): Promise<RebuildReport> {
  const firestore = db(), nowMs = options.nowMs ?? Date.now(), dryRun = options.dryRun === true;
  const startedAt = Date.now();
  const trips = new Map<string, CountedTrip>();
  let scanned = 0;
  let last: FirebaseFirestore.QueryDocumentSnapshot | null = null;
  for (;;) {
    let query = firestore.collection("historico_viagens").orderBy(admin.firestore.FieldPath.documentId()).limit(PAGE);
    if (last) query = query.startAfter(last);
    const page = await query.get();
    if (page.empty) break;
    for (const doc of page.docs) { scanned += 1; const counted = countedTripOf(doc.data()); if (counted) trips.set(doc.id, counted); }
    last = page.docs[page.docs.length - 1];
    if (page.size < PAGE) break;
  }
  const jobs = new Map<string, CountedJob>();
  last = null;
  for (;;) {
    let query = firestore.collection("trabalhos").where("status", "==", "completed").orderBy(admin.firestore.FieldPath.documentId()).limit(PAGE);
    if (last) query = query.startAfter(last);
    const page = await query.get();
    if (page.empty) break;
    for (const doc of page.docs) { const counted = countedJobOf(doc.data()); if (counted) jobs.set(doc.id, counted); }
    last = page.docs[page.docs.length - 1];
    if (page.size < PAGE) break;
  }

  // Um estado por perfil, alimentado em ordem cronológica.
  const states = new Map<string, AchState>();
  const unlocks: Array<{ pid: string; kind: AchievementKind; id: string; unlock: Unlock }> = [];
  const stateOf = (kind: AchievementKind, id: string) => { const pid = profileId(kind, id); let s = states.get(pid); if (!s) { s = emptyState(kind, id); states.set(pid, s); } return { pid, s }; };
  const ordered = [...trips.entries()].sort((a, b) => a[1].atMs - b[1].atMs || a[0].localeCompare(b[0]));
  for (const [, t] of ordered) {
    const d = stateOf("driver", t.driverId), c = stateOf("company", t.creditCompanyId);
    const dn = applyTrip(d.s, driverEvent(t)); states.set(d.pid, dn.state); dn.unlocks.forEach(unlock => unlocks.push({ pid: d.pid, kind: "driver", id: t.driverId, unlock }));
    const cn = applyTrip(c.s, companyEvent(t)); states.set(c.pid, cn.state); cn.unlocks.forEach(unlock => unlocks.push({ pid: c.pid, kind: "company", id: t.creditCompanyId, unlock }));
  }
  for (const [, j] of [...jobs.entries()].sort((a, b) => a[1].atMs - b[1].atMs || a[0].localeCompare(b[0]))) {
    for (const [kind, id] of [["driver", j.driverId], ["company", j.companyId]] as const) {
      const cur = stateOf(kind, id), next = applyJob(cur.s, { atMs: j.atMs, onTime: j.onTime });
      states.set(cur.pid, next.state); next.unlocks.forEach(unlock => unlocks.push({ pid: cur.pid, kind, id, unlock }));
    }
  }
  // Prêmios de ranking já concedidos antes da carga não vêm do histórico de viagens: contadores e níveis deles são preservados como estavam.
  const existing = await Promise.all([...states.keys()].map(pid => firestore.collection(PROFILES).doc(pid).get()));
  existing.forEach(snap => {
    if (!snap.exists) return;
    const state = states.get(snap.id)!, old = parseState(snap.data(), state.kind, state.subjectId);
    state.m.rankTop10 = old.m.rankTop10; state.m.rankTop3 = old.m.rankTop3; state.m.rankLeader = old.m.rankLeader;
    for (const def of ACHIEVEMENTS) if (def.kind === state.kind && def.metric.startsWith("rank") && old.unlocked[def.id]) state.unlocked[def.id] = old.unlocked[def.id];
  });

  const report: RebuildReport = { trips: scanned, counted: trips.size, drivers: [...states.values()].filter(s => s.kind === "driver").length,
    companies: [...states.values()].filter(s => s.kind === "company").length, jobs: jobs.size, unlocks: unlocks.length, settled: 0, dryRun };
  if (dryRun) return report;

  let batch = firestore.batch(), pending = 0;
  const flush = async (force = false) => { if (pending >= WRITE_BATCH || (force && pending > 0)) { await batch.commit(); batch = firestore.batch(); pending = 0; } };
  for (const [pid, state] of states) { batch.set(firestore.collection(PROFILES).doc(pid), serialize(state, 0)); pending += 1; await flush(); }
  for (const u of unlocks) {
    batch.set(firestore.collection(PROFILES).doc(u.pid).collection("unlocks").doc(`${u.unlock.achievementId}_${u.unlock.tier}`), unlockDoc(u.kind, u.id, u.unlock, nowMs, true));
    pending += 1; await flush();
  }
  for (const [tripId, t] of trips) { batch.set(firestore.collection(TRIP_LEDGER).doc(tripId), { sig: tripSignature(t), c: t, countedAtMs: nowMs }); pending += 1; await flush(); }
  for (const [jobId, j] of jobs) { batch.set(firestore.collection(JOB_LEDGER).doc(jobId), { driverId: j.driverId, companyId: j.companyId, atMs: j.atMs, onTime: j.onTime, countedAtMs: nowMs }); pending += 1; await flush(); }
  await flush(true);

  // O tempo real pode ter contado viagens novas depois da leitura: o livro delas existe, mas o estado acabou de ser refeito sem elas.
  const late = await firestore.collection(TRIP_LEDGER).where("countedAtMs", ">=", startedAt).get();
  for (const row of late.docs) {
    if (trips.has(row.id)) continue;
    await row.ref.delete();
    const trip = await firestore.collection("historico_viagens").doc(row.id).get();
    await syncTrip(row.id, countedTripOf(trip.exists ? trip.data() : undefined));
    report.settled += 1;
  }
  return report;
}

export const rebuildAchievementsCallable = functions.runWith({ timeoutSeconds: 540, memory: "1GB" }).region("us-central1").https.onCall(async (data, context) => {
  await requireActiveSenior(context);
  const dryRun = data?.dryRun !== false; // por padrão só simula: gravar exige dryRun:false
  const report = await rebuildAchievements({ dryRun });
  let ranking: { periods: number; awarded: number; missing: number } | null = null;
  if (!dryRun && data?.withRanking !== false) ranking = await awardClosedPeriods(Date.now() - 240 * 24 * 3_600_000);
  return { success: true, report, ranking };
});
