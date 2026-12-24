import {
  collection,
  getCountFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  Timestamp,
  where,
  type Firestore,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
  type Unsubscribe,
} from "firebase/firestore";
import { auth, db } from "../../lib/firebase";
import { canonicalTripRepository } from "../../repositories/CanonicalTripRepository";
import { canonicalTripRealtimeService } from "./CanonicalTripRealtimeService";
import type { CanonicalTrip } from "../../domain/trip/CanonicalTrip";
import { tripMatchesReadScope } from "../../lib/tripReadScope";
import type { TripReadCoverageHandler, TripReadSourceStatus } from "../../lib/tripReadCoverage";
import { historyReadFailureCode } from "../../lib/historyReadFailure";
import { inspectLocalTripSync } from "../../lib/localTripSyncDiagnostic";
import {
  ScopedHistoryReadProjection,
  normalizeHistoryReadSource,
  type NormalizedHistorySource,
} from "../../lib/scopedHistoryReadProjection";
import { isWithinLaunchWindow } from "../../lib/bootScheduler";
import { notePerfDataSnapshot } from "../../lib/perfTelemetry";
import { TRIP_METRIC_AT_QUERY_MARGIN_MS } from "../../../functions/src/tripMetricDate";

/**
 * Na abertura do app as escutas de apelidos (driverId, motoristaId, userId, criadoPor…) devolvem em grande parte as
 * mesmas viagens. Abertas juntas, as respostas chegavam juntas e eram processadas numa tarefa única de 0,6–1 s.
 * Só na janela da abertura, cada fonte abre LAUNCH_SOURCE_STAGGER_MS depois da anterior; fora dela, todas abrem na hora.
 * A cobertura continua exigindo todas as fontes: nada é dado como completo antes de todas responderem.
 */
const LAUNCH_SOURCE_STAGGER_MS = 220;

export type CanonicalTripReadScope = {
  driverId?: string;
  companyId?: string;
  companyIds?: string[];
  diagnosticOwnerDriverIds?: string[];
  /**
   * Only the trips whose period date (metricAt, stamped by the server with the app's own date policy) falls in this
   * window, plus a safety margin. Applies to the company sources; the caller still filters with the exact policy.
   * Used only after two server counts prove that every trip of the company carries metricAt; otherwise the company is
   * read whole, exactly as before.
   */
  metricWindow?: { startMs: number; endMs: number };
  /**
   * Only the trips bound to these operations (jobId), for the progress of the open operations. A trip counts for an
   * operation only when its jobId is the operation id (isCanonicalConfirmedTrip), so this read is exact. Applies to the
   * company sources and takes precedence over metricWindow. An empty list is not a scope: the caller has nothing to read.
   */
  jobIds?: string[];
};
type SnapshotHandler = (trips: CanonicalTrip[]) => void;
type ErrorHandler = (error: unknown) => void;
type RealtimeDependencies = {
  firestore?: Firestore;
  getCurrentUser?: () => { uid: string } | null;
  readProjection?: "history";
  /** Tests of the old behaviour only: always open the legacy alias listener. */
  skipLegacyAliasProof?: boolean;
};
const clean = (value: unknown) => String(value || "").trim();
let readGeneration = 0;

const ingestSnapshot = (documents: QueryDocumentSnapshot[], authoritative = false) =>
  canonicalTripRepository.applyServerReadSnapshots(
    documents.map(
      (document) =>
        ({
          ...document.data(),
          id: document.id,
          physicalDocumentId: document.id,
        }) as Partial<CanonicalTrip> as CanonicalTrip,
    ), undefined, authoritative,
  );

type SharedSourceMeta = { fromCache: boolean; hasPendingWrites: boolean; ids: Set<string> };
type SharedSourceResult = {
  docCount: number;
  normalized: NormalizedHistorySource;
  /** The authoritative repository ingestion failed: the response is not usable. */
  ingestError?: unknown;
  /** A non-authoritative ingestion failed: the history view still works, local commands are unavailable. */
  storageUnavailable: boolean;
  /** These exact documents were already written to the repository from a server-confirmed response. */
  serverIngested?: boolean;
};
type SharedSourceConsumer = {
  begin: (meta: SharedSourceMeta) => boolean;
  finish: (result: SharedSourceResult) => void;
  fail: (error: unknown) => void;
};
type SharedSource = {
  consumers: Set<SharedSourceConsumer>;
  last: { meta: SharedSourceMeta; result: SharedSourceResult } | null;
  stop: Unsubscribe | null;
};
const EMPTY_NORMALIZED: NormalizedHistorySource = { rows: new Map(), rejected: new Set() };
const sharedHistorySources = new WeakMap<Firestore, Map<string, SharedSource>>();

/**
 * Central, Operações, Frota, Relatórios e o Ranking leem o mesmo histórico da empresa. Cada leitor abria a própria escuta
 * e cada resposta era convertida e gravada no repositório uma vez POR LEITOR (no aparelho: ~0,5 s por leitor, com o toque
 * esperando). Aqui uma única escuta por fonte (usuário + campo + valor) converte e grava cada resposta uma vez e entrega o
 * resultado a todos os leitores. Um leitor que chega depois recebe a última resposta já pronta, sem refazer o trabalho.
 * Cada leitor continua dono da própria cobertura e da própria união de fontes; nada é dado como completo antes.
 */
/**
 * B153: o SDK repete a resposta inteira quando só os metadados da consulta mudam (cache → servidor na abertura, servidor
 * → cache ao perder a rede ou ao sair do app, de volta ao servidor ao voltar). Os documentos são os mesmos: `docChanges`
 * com metadados vem vazio (a pendência de cada documento entra nessa lista, então uma escrita pendente nunca é ignorada).
 * Nesse caso a conversão anterior é reaproveitada: as mesmas linhas (os mesmos objetos) chegam aos leitores, que não
 * recalculam nada. A origem gravada em cada linha (cache ou servidor) pode ficar a da resposta anterior; quem a lê trata
 * as duas igualmente, e o estado de cada fonte (a cobertura) continua seguindo a resposta atual.
 * Ingestão no repositório: uma resposta confirmada pelo servidor sempre grava (como antes). Uma resposta do cache com os
 * mesmos documentos de uma resposta do servidor já gravada não grava de novo: não traz nada que aquela já não trouxe.
 */
function sameDocumentsAs(snapshot: QuerySnapshot, previous?: SharedSourceResult): previous is SharedSourceResult {
  if (!previous || previous.ingestError !== undefined || typeof snapshot.docChanges !== "function") return false;
  try { return snapshot.docChanges({ includeMetadataChanges: true }).length === 0 && previous.docCount === snapshot.size; }
  catch { return false; }
}

function processHistorySourceSnapshot(snapshot: QuerySnapshot, previous?: SharedSourceResult): SharedSourceResult {
  const { fromCache, hasPendingWrites } = snapshot.metadata;
  const serverConfirmed = !fromCache && !hasPendingWrites;
  const reuse = sameDocumentsAs(snapshot, previous) ? previous : undefined;
  let documents: Array<{ id: string; data: Record<string, unknown>; hasPendingWrites?: boolean }> | null = null;
  const read = () => documents ||= snapshot.docs.map((document) => ({
    id: document.id, data: document.data(), hasPendingWrites: document.metadata?.hasPendingWrites,
  }));
  const trips = () => read().map((document) =>
    ({ ...document.data, id: document.id, physicalDocumentId: document.id }) as Partial<CanonicalTrip> as CanonicalTrip);
  let ingestError: unknown;
  let storageUnavailable = false;
  if (serverConfirmed) {
    try { canonicalTripRepository.applyServerReadSnapshots(trips(), undefined, true); }
    catch (error) { ingestError = error ?? new Error("CANONICAL_TRIP_INGEST_FAILED"); }
  }
  const normalized = ingestError === undefined
    ? reuse ? reuse.normalized : normalizeHistoryReadSource(read(), { fromCache, hasPendingWrites })
    : EMPTY_NORMALIZED;
  const serverIngested = serverConfirmed ? ingestError === undefined : reuse?.serverIngested === true;
  if (!serverConfirmed) {
    if (reuse?.serverIngested === true) storageUnavailable = reuse.storageUnavailable;
    else {
      try { canonicalTripRepository.applyServerReadSnapshots(trips()); }
      catch { storageUnavailable = true; }
    }
  }
  // Nada mudou: devolve a própria resposta anterior, para que a união e os leitores a reconheçam como a mesma.
  if (reuse && ingestError === undefined && reuse.storageUnavailable === storageUnavailable && reuse.serverIngested === serverIngested) return reuse;
  return { docCount: snapshot.size, normalized, ingestError, storageUnavailable, serverIngested };
}

const snapshotMeta = (snapshot: QuerySnapshot): SharedSourceMeta => ({
  fromCache: snapshot.metadata.fromCache,
  hasPendingWrites: snapshot.metadata.hasPendingWrites,
  ids: new Set(snapshot.docs.map((document) => document.id)),
});

/**
 * 1.0.716: a leitura INTEIRA de uma fonte em blocos de período (metricAt), abertos um depois do outro. Com uma escuta
 * única, o Firestore ordena e indexa todas as viagens da empresa numa tarefa só (no laboratório, 2.400 viagens: um
 * quadro de ~2,8 s, ~2,2 s dentro do próprio SDK). Em blocos, cada resposta é pequena e o toque é atendido entre elas.
 * Os blocos cobrem a linha do tempo inteira ("dos últimos dias em diante", blocos de dias do tamanho da empresa e "antes
 * da mais antiga"; historyBlockRanges): a união é exatamente a mesma consulta inteira. Para os leitores é UMA fonte: só recebem a resposta quando todos os blocos
 * responderam (a cobertura nunca fecha antes) e, depois disso, a cada mudança de qualquer bloco.
 */
function listenInBlocks(
  blocks: Query[], label: string, isCurrent: () => boolean,
  deliver: (meta: SharedSourceMeta, process: () => SharedSourceResult) => void, onError: (error: unknown) => void,
): Unsubscribe {
  const parts: Array<{ meta: SharedSourceMeta; result: SharedSourceResult } | null> = blocks.map(() => null);
  const stops: Unsubscribe[] = [];
  let stopped = false;
  const stopAll = () => { stopped = true; stops.splice(0).forEach((stop) => stop()); };
  const combinedMeta = (): SharedSourceMeta => ({
    fromCache: parts.some((part) => part!.meta.fromCache),
    hasPendingWrites: parts.some((part) => part!.meta.hasPendingWrites),
    ids: new Set(parts.flatMap((part) => [...part!.meta.ids])),
  });
  // A mesma combinação de respostas (nenhum bloco mudou de documentos) devolve a mesma união já montada.
  let lastCombined: { from: SharedSourceResult[]; result: SharedSourceResult } | null = null;
  const combinedResult = (): SharedSourceResult => {
    const from = parts.map((part) => part!.result);
    const same = (a: SharedSourceResult, b: SharedSourceResult) => a === b || (a.normalized === b.normalized &&
      a.docCount === b.docCount && a.ingestError === b.ingestError && a.storageUnavailable === b.storageUnavailable);
    if (lastCombined && lastCombined.from.every((result, at) => same(result, from[at]))) return lastCombined.result;
    const result = combineParts();
    lastCombined = { from, result };
    return result;
  };
  const combineParts = (): SharedSourceResult => {
    const rows = new Map<string, CanonicalTrip>(), rejected = new Set<string>();
    let docCount = 0, ingestError: unknown, storageUnavailable = false;
    for (const part of parts) {
      const result = part!.result;
      docCount += result.docCount;
      result.normalized.rows.forEach((row, id) => rows.set(id, row));
      result.normalized.rejected.forEach((id) => rejected.add(id));
      if (ingestError === undefined && result.ingestError !== undefined) ingestError = result.ingestError;
      storageUnavailable ||= result.storageUnavailable;
    }
    return { docCount, normalized: { rows, rejected }, ingestError, storageUnavailable };
  };
  const open = (index: number) => {
    if (stopped || index >= blocks.length) return;
    let opened = false;
    // A última resposta deste bloco que foi de fato convertida (docChanges compara com a resposta anterior da escuta).
    let converted: SharedSourceResult | undefined;
    stops.push(onSnapshot(blocks[index], { includeMetadataChanges: true }, (snapshot) => {
      if (stopped || !isCurrent()) return;
      const meta = snapshotMeta(snapshot);
      const prior = converted;
      converted = undefined;
      const processBlock = () => {
        const startedAt = performance.now();
        const result = processHistorySourceSnapshot(snapshot, prior);
        converted = result;
        notePerfDataSnapshot(`${label}:bloco`, result.docCount, performance.now() - startedAt, 1);
        parts[index] = { meta, result };
      };
      if (!opened) { opened = true; setTimeout(() => open(index + 1), 0); }
      if (parts.every((part, at) => part || at === index)) {
        // Every block already answered: readers downgrade first, then this block is processed, then the union goes out.
        const previous = parts[index];
        parts[index] = { meta, result: previous?.result || { docCount: 0, normalized: EMPTY_NORMALIZED, storageUnavailable: false } };
        deliver(combinedMeta(), () => { processBlock(); return combinedResult(); });
      } else processBlock();
    }, (error) => { stopAll(); onError(error); }));
  };
  open(0);
  return stopAll;
}

function attachSharedHistorySource(
  firestore: Firestore, key: string, label: string, buildQuery: () => Query | Query[], consumer: SharedSourceConsumer,
): Unsubscribe {
  let registry = sharedHistorySources.get(firestore);
  if (!registry) { registry = new Map(); sharedHistorySources.set(firestore, registry); }
  const sources = registry;
  let entry = sources.get(key);
  if (!entry) {
    const created: SharedSource = { consumers: new Set(), last: null, stop: null };
    entry = created;
    sources.set(key, created);
    const deliver = (meta: SharedSourceMeta, process: () => SharedSourceResult, readersOf?: (count: number) => void) => {
      // Every reader downgrades its coverage before the repository receives this response (same order as before).
      const accepted = [...created.consumers].filter((reader) => reader.begin(meta));
      if (!accepted.length) { created.last = null; return; }
      const result = process();
      readersOf?.(accepted.length);
      const last = { meta, result };
      created.last = last;
      // Each reader finishes in its own task, so a tap can be handled between readers instead of after all of them.
      // A newer response supersedes this one; that response already started every reader again.
      accepted.forEach((reader) => setTimeout(() => {
        if (created.last === last && created.consumers.has(reader)) reader.finish(result);
      }, 0));
    };
    const failAll = (error: unknown) => {
      if (sources.get(key) === created) sources.delete(key);
      created.last = null;
      const readers = [...created.consumers];
      created.consumers.clear();
      readers.forEach((reader) => reader.fail(error));
    };
    const built = buildQuery();
    let converted: SharedSourceResult | undefined;
    created.stop = Array.isArray(built)
      ? listenInBlocks(built, label, () => sources.get(key) === created, (meta, process) => deliver(meta, process), failAll)
      : onSnapshot(
        built,
        { includeMetadataChanges: true },
        (snapshot) => {
          if (sources.get(key) !== created) return;
          let docCount = 0, processMs = 0;
          const prior = converted;
          converted = undefined;
          deliver(snapshotMeta(snapshot), () => {
            const startedAt = performance.now();
            const result = processHistorySourceSnapshot(snapshot, prior);
            converted = result;
            docCount = result.docCount; processMs = performance.now() - startedAt;
            return result;
          }, (readers) => notePerfDataSnapshot(label, docCount, processMs, readers));
        },
        failAll,
      );
  }
  const current = entry;
  current.consumers.add(consumer);
  if (current.last) {
    const last = current.last;
    // Delivered asynchronously, like a Firestore listener served from its in-memory view.
    setTimeout(() => {
      if (!current.consumers.has(consumer) || current.last !== last) return;
      if (consumer.begin(last.meta)) consumer.finish(last.result);
    }, 0);
  }
  return () => {
    if (!current.consumers.delete(consumer)) return;
    if (current.consumers.size) return;
    if (sources.get(key) === current) sources.delete(key);
    current.last = null;
    current.stop?.();
    current.stop = null;
  };
}

type LegacyAliasVerdict =
  | { kind: "covered"; aliasRows: number }
  | { kind: "denied"; error: unknown }
  | { kind: "listen" };
const LEGACY_ALIAS_PROOF_TIMEOUT_MS = 6000;
const legacyAliasProofs = new WeakMap<Firestore, Map<string, Promise<LegacyAliasVerdict>>>();

/**
 * O alias legado `empresaId` devolve, na pratica, as MESMAS viagens da fonte canonica `companyId` (o servidor grava os dois
 * campos). No aparelho isso dobrava a abertura do perfil da empresa: 2.340 viagens baixadas e processadas duas vezes
 * (~1,3 s do Firebase + ~0,6 s nosso, com o toque esperando). Antes de abrir a escuta do alias, duas contagens no servidor
 * (baratas, sem baixar documentos) provam se ela traria algo a mais:
 *   A = empresaId == X        B = empresaId == X e companyId == X  (B esta contido em A)
 * |A| == |B| prova que todo documento do alias ja chega pela fonte canonica: a escuta nao e aberta e a fonte fica
 * "coberta" na cobertura (visivel, nao some). Contagem do alias negada pelas regras = mesmo caminho de hoje
 * (legacyAliasUnreadable). Qualquer outra falha, diferenca ou demora: a escuta do alias abre como antes.
 * So o resultado "coberto" e reaproveitado na sessao; os demais sao refeitos na proxima leitura.
 */
/*
 * B152: o mesmo vale para o motorista. As quatro escutas do historico dele (driverId, motoristaId, userId, criadoPor)
 * devolviam, na pratica, os mesmos documentos (o servidor grava driverId, motoristaId e criadoPor juntos), e cada
 * resposta era convertida e gravada quatro vezes (aparelho: ~265 ms por resposta, duas rodadas, cache e servidor).
 * Para cada apelido: A = apelido == X, B = apelido == X e driverId == X. |A| == |B| prova que tudo ja chega pela
 * escuta do driverId. Negado, diferente, com erro ou demorado: a escuta do apelido abre como antes.
 */
type AliasProof = { aliasField: "empresaId" | "motoristaId" | "userId" | "criadoPor"; canonicalField: "companyId" | "driverId"; kind: "company" | "driver" };
const COMPANY_ALIAS: AliasProof = { aliasField: "empresaId", canonicalField: "companyId", kind: "company" };

function proveLegacyAliasCovered(firestore: Firestore, key: string, companyId: string, proof: AliasProof = COMPANY_ALIAS): Promise<LegacyAliasVerdict> {
  let registry = legacyAliasProofs.get(firestore);
  if (!registry) { registry = new Map(); legacyAliasProofs.set(firestore, registry); }
  const proofs = registry;
  const cached = proofs.get(key);
  if (cached) return cached;
  const trips = collection(firestore, "historico_viagens");
  const startedAt = performance.now();
  // As duas contagens vao juntas (antes, uma esperava a outra: ~0,5 s no aparelho). A regra do resultado nao muda.
  const counting: Promise<LegacyAliasVerdict> = (async () => {
    const [alias, both] = await Promise.allSettled([
      getCountFromServer(query(trips, where(proof.aliasField, "==", companyId))),
      getCountFromServer(query(trips, where(proof.aliasField, "==", companyId), where(proof.canonicalField, "==", companyId))),
    ]);
    if (alias.status === "rejected") {
      return historyReadFailureCode(alias.reason) === "permission-denied" ? { kind: "denied", error: alias.reason } : { kind: "listen" };
    }
    if (both.status === "rejected") return { kind: "listen" };
    const aliasRows = alias.value.data().count;
    return both.value.data().count === aliasRows ? { kind: "covered", aliasRows } : { kind: "listen" };
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<LegacyAliasVerdict>((resolve) => {
    timer = setTimeout(() => resolve({ kind: "listen" }), LEGACY_ALIAS_PROOF_TIMEOUT_MS);
  });
  const verdict = Promise.race([counting, timeout]).then((result) => {
    clearTimeout(timer);
    if (result.kind !== "covered" && proofs.get(key) === verdict) proofs.delete(key);
    // Registrado uma vez por prova, mesmo quando varias leituras reaproveitam o mesmo resultado.
    else if (result.kind === "covered") notePerfDataSnapshot(`historico_viagens:${proof.kind}:${proof.aliasField}:coberto`, result.aliasRows, performance.now() - startedAt, 0);
    return result;
  });
  proofs.set(key, verdict);
  return verdict;
}

const JOB_IDS_PER_QUERY = 30;
function chunkIds(ids: string[], size: number): string[][] {
  const chunks: string[][] = [];
  for (let index = 0; index < ids.length; index += size) chunks.push(ids.slice(index, index + size));
  return chunks;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Window widened by the margin and rounded to whole UTC days, so the Central and the Ranking of the same month share one listener. */
export function normalizeMetricWindow(window: { startMs: number; endMs: number } | undefined) {
  if (!window || !Number.isFinite(window.startMs) || !Number.isFinite(window.endMs)) return null;
  const start = Math.min(window.startMs, window.endMs), end = Math.max(window.startMs, window.endMs);
  const startMs = Math.max(1, Math.floor((start - TRIP_METRIC_AT_QUERY_MARGIN_MS) / DAY_MS) * DAY_MS);
  const endMs = Math.ceil((end + TRIP_METRIC_AT_QUERY_MARGIN_MS) / DAY_MS) * DAY_MS;
  return { startMs, endMs, key: `${startMs}-${endMs}` };
}

const METRIC_STAMP_PROOF_TIMEOUT_MS = 6000;
const metricStampProofs = new WeakMap<Firestore, Map<string, Promise<boolean>>>();
/** Trip count of a proven company (field|value), from the same server count: it sizes the blocks of a whole read. */
const provenTripCounts = new Map<string, number>();
/**
 * A period query only sees trips that carry metricAt. Two server counts (no documents downloaded) prove that every
 * trip of the company carries it: field == X, and field == X with metricAt set. Equal counts: the period query returns
 * every trip of the period. Any difference, error (index not published yet, rules) or delay: read the whole company,
 * as before. Only a proven result is reused within the session.
 */
function proveMetricStampComplete(firestore: Firestore, key: string, field: "companyId" | "empresaId", value: string): Promise<boolean> {
  let registry = metricStampProofs.get(firestore);
  if (!registry) { registry = new Map(); metricStampProofs.set(firestore, registry); }
  const proofs = registry;
  const cached = proofs.get(key);
  if (cached) return cached;
  const trips = collection(firestore, "historico_viagens");
  const counting = (async () => {
    try {
      const [all, stamped] = await Promise.all([
        getCountFromServer(query(trips, where(field, "==", value))),
        getCountFromServer(query(trips, where(field, "==", value), where("metricAt", ">=", Timestamp.fromMillis(0)))),
      ]);
      const proven = all.data().count === stamped.data().count;
      if (proven) provenTripCounts.set(`${field}|${value}`, all.data().count);
      return proven;
    } catch {
      return false;
    }
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), METRIC_STAMP_PROOF_TIMEOUT_MS); });
  const verdict = Promise.race([counting, timeout]).then((proven) => {
    clearTimeout(timer);
    if (!proven && proofs.get(key) === verdict) proofs.delete(key);
    return proven;
  });
  proofs.set(key, verdict);
  return verdict;
}

const OLDEST_TRIP_TIMEOUT_MS = 6000;
const oldestTripLookups = new WeakMap<Firestore, Map<string, Promise<number | null>>>();
/** metricAt of the company's oldest trip (one document), or null (none, error or delay: the caller reads whole). */
function findOldestMetricAt(firestore: Firestore, key: string, companyId: string): Promise<number | null> {
  let registry = oldestTripLookups.get(firestore);
  if (!registry) { registry = new Map(); oldestTripLookups.set(firestore, registry); }
  const lookups = registry;
  const cached = lookups.get(key);
  if (cached) return cached;
  const lookup = (async () => {
    try {
      const oldest = await getDocs(query(collection(firestore, "historico_viagens"), where("companyId", "==", companyId),
        orderBy("metricAt", "asc"), limit(1)));
      const value = oldest.docs[0]?.get("metricAt");
      const ms = value && typeof value.toMillis === "function" ? value.toMillis() : NaN;
      return Number.isFinite(ms) ? ms : null;
    } catch {
      return null;
    }
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), OLDEST_TRIP_TIMEOUT_MS); });
  const result = Promise.race([lookup, timeout]).then((ms) => {
    clearTimeout(timer);
    if (ms === null && lookups.get(key) === result) lookups.delete(key);
    return ms;
  });
  lookups.set(key, result);
  return result;
}

/** Trips per block of a whole read: about 0.2–0.3 s of Firestore work per response on a mid-range phone. */
const HISTORY_BLOCK_TARGET_TRIPS = 200;
const HISTORY_BLOCK_MIN_DAYS = 7;
const HISTORY_BLOCK_MAX_BLOCKS = 48;
/**
 * Period ranges (device calendar days) that tile the whole time line, newest first: "the last L days and later", then
 * blocks of L days back to the oldest trip, then "before that" (normally empty; it keeps a trip whose date was later
 * moved back inside the read). L comes from the company's own density (trips per day), so each block holds about
 * HISTORY_BLOCK_TARGET_TRIPS trips. Their union is every value of metricAt.
 */
export function historyBlockRanges(oldestMs: number, nowMs: number, totalTrips: number): Array<{ fromMs?: number; toMs?: number }> {
  const DAY = 86_400_000;
  const now = new Date(nowMs);
  const spanDays = Math.max(1, Math.ceil((nowMs - Math.min(oldestMs, nowMs)) / DAY) + 1);
  const perDay = Math.max(1, totalTrips) / spanDays;
  let days = Math.max(HISTORY_BLOCK_MIN_DAYS, Math.round(HISTORY_BLOCK_TARGET_TRIPS / perDay));
  days = Math.max(days, Math.ceil(spanDays / HISTORY_BLOCK_MAX_BLOCKS));
  const dayStart = (offset: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset).getTime();
  const ranges: Array<{ fromMs?: number; toMs?: number }> = [];
  let upper: number | undefined;
  let offset = days - 1;
  for (;;) {
    const from = dayStart(offset);
    ranges.push(upper === undefined ? { fromMs: from } : { fromMs: from, toMs: upper });
    upper = from;
    if (from <= oldestMs) break;
    offset += days;
  }
  ranges.push({ toMs: upper });
  return ranges;
}

/**
 * 1.0.716: uma leitura por período longo (Relatórios: o mês atual e os 3 anteriores) em blocos de um mês do calendário
 * do aparelho, como a leitura inteira: a resposta de vários meses numa escuta só travava a tela num quadro (~1,7 s no
 * laboratório). Os blocos encostam um no outro e cobrem exatamente [startMs, endMs): a união é a mesma consulta. Um
 * período de até ~40 dias (Atividade, Central) continua numa consulta só.
 */
export function periodBlockRanges(startMs: number, endMs: number): Array<{ fromMs: number; toMs: number }> {
  if (!(endMs > startMs) || endMs - startMs <= 40 * 86_400_000) return [{ fromMs: startMs, toMs: endMs }];
  const ranges: Array<{ fromMs: number; toMs: number }> = [];
  let from = startMs;
  const start = new Date(startMs);
  for (let month = 1; from < endMs && ranges.length < 24; month++) {
    const next = Math.min(endMs, new Date(start.getFullYear(), start.getMonth() + month, 1).getTime());
    if (next > from) ranges.push({ fromMs: from, toMs: next });
    from = next;
  }
  if (from < endMs) ranges.push({ fromMs: from, toMs: endMs });
  // A head or tail shorter than a week (the period starts or ends a few hours off a month in another time zone) joins
  // the block next to it.
  const WEEK = 7 * 86_400_000;
  if (ranges.length > 1 && ranges[0].toMs - ranges[0].fromMs < WEEK) { ranges.shift(); ranges[0].fromMs = startMs; }
  const last = ranges[ranges.length - 1];
  if (ranges.length > 1 && last.toMs - last.fromMs < WEEK) { ranges.pop(); ranges[ranges.length - 1].toMs = endMs; }
  return ranges.reverse();
}

/** Authorized server listeners; every document is normalized into the repository. */
export function listenCanonicalTripsForScope(
  scope: CanonicalTripReadScope,
  onData: SnapshotHandler,
  onError?: ErrorHandler,
  dependencies: RealtimeDependencies = {},
  onServerConfirmed?: (confirmed: boolean) => void,
  onReadCoverage?: TripReadCoverageHandler,
): Unsubscribe {
  const firestore = dependencies.firestore || db;
  const getCurrentUser =
    dependencies.getCurrentUser || (() => auth.currentUser);
  const authenticatedUserId = clean(getCurrentUser()?.uid);
  const driverId = clean(scope.driverId);
  const companyIds = Array.from(
    new Set(
      [scope.companyId, ...(scope.companyIds || [])].map(clean).filter(Boolean),
    ),
  );
  const unsubs: Unsubscribe[] = [];
  let closed = false;
  const metricWindow = dependencies.readProjection === "history" ? normalizeMetricWindow(scope.metricWindow) : null;
  /** Company sources read by period (proven) and read whole because the proof failed. */
  const windowedSources = new Set<string>();
  const windowFallbackSources = new Set<string>();
  const failedSources = new Set<string>();
  const transportFailedSources = new Set<string>();
  const confirmedSources = new Set<string>();
  const generation = ++readGeneration;
  const historyProjection = dependencies.readProjection === "history" ? new ScopedHistoryReadProjection() : null;
  const driverFields = historyProjection
    ? ["driverId", "motoristaId", "userId", "criadoPor"] as const
    : ["driverId", "motoristaId"] as const;
  const jobIdChunks = historyProjection && Array.isArray(scope.jobIds)
    ? chunkIds([...new Set(scope.jobIds.map(clean).filter(Boolean))].sort(), JOB_IDS_PER_QUERY)
    : null;
  /** Canonical company sources: one per company, or one per chunk of operation ids (Firestore "in" takes 30 values). */
  const companySources = companyIds.flatMap((companyId) => jobIdChunks
    ? jobIdChunks.map((ids, index) => ({ companyId, source: `company:companyId:${companyId}#jobs${index}`, jobIds: ids }))
    : [{ companyId, source: `company:companyId:${companyId}`, jobIds: null as string[] | null }]);
  const baseExpectedSources = (driverId ? driverFields.length : 0) + companySources.length + companyIds.length;
  // P1 (Etapa 4): o alias legado `empresaId` e consultado alem do canonico `companyId`, e as regras de leitura nao conseguem
  // prova-lo para gestores que nao sao donos (limite de 1000 expressoes). Todo documento gravado pelo servidor leva os dois campos,
  // entao um `permission-denied` SO nesse alias deixa de reprovar a leitura inteira. Nao some em silencio: a fonte segue "failed"
  // com o codigo, entra em `legacyAliasUnreadable` e a cobertura so fecha se a fonte canonica da mesma empresa foi confirmada.
  const legacyAliasUnreadable = new Set<string>();
  // Alias legado provado redundante pelas contagens (proveLegacyAliasCovered): coberto pela fonte canonica, sem escuta.
  const legacyAliasCovered = new Set<string>();
  const expectedSourcesNow = () => baseExpectedSources - legacyAliasUnreadable.size - legacyAliasCovered.size;
  let commandStorageAvailable = true;
  const sourceStates = new Map<string, {
    field: "driverId" | "motoristaId" | "userId" | "criadoPor" | "companyId" | "empresaId";
    status: TripReadSourceStatus;
    ids: Set<string>;
    rejectedRows: number;
    fromCache: boolean;
    hasPendingWrites: boolean;
    errorCode?: string;
    coveredBy?: "companyId" | "driverId";
  }>();
  for (const field of driverFields) {
    if (driverId) sourceStates.set(`driver:${field}:${driverId}`, {
      field, status: "waiting", ids: new Set(), rejectedRows: 0, fromCache: false, hasPendingWrites: false,
    });
  }
  for (const { source } of companySources) sourceStates.set(source, {
    field: "companyId", status: "waiting", ids: new Set(), rejectedRows: 0, fromCache: false, hasPendingWrites: false,
  });
  for (const companyId of companyIds) sourceStates.set(`company:empresaId:${companyId}`, {
    field: "empresaId", status: "waiting", ids: new Set(), rejectedRows: 0, fromCache: false, hasPendingWrites: false,
  });
  const emitCoverage = () => {
    if (closed || !onReadCoverage) return;
    const states = [...sourceStates.values()];
    const ids = new Set(states.flatMap((source) => [...source.ids]));
    const projection = historyProjection ? historyProjection.list(scope) : canonicalTripRepository.list().filter((trip) => tripMatchesReadScope(trip, scope));
    const physicalId = (trip: CanonicalTrip) => clean(trip.physicalDocumentId || trip.canonicalTripId || trip.tripId);
    // Payload flags can survive in old server documents. They are not proof of
    // a command on this device. Only the durable command store and SDK metadata
    // determine local synchronization pending; no command is acknowledged here.
    let pendingRecords: ReturnType<typeof canonicalTripRepository.listPending> = [];
    try { pendingRecords = canonicalTripRepository.listPending(); }
    catch (error) {
      if (!historyProjection) throw error;
      commandStorageAvailable = false;
    }
    const pendingIds = new Set(pendingRecords.map((record) => physicalId(record.trip)));
    const projectionIds = new Set(projection.map(physicalId));
    const scopedPending = pendingRecords.filter((record) => historyProjection
      ? tripMatchesReadScope(record.trip, scope) : projectionIds.has(physicalId(record.trip)));
    const unobservedProjectionRows = historyProjection ? 0 : projection.filter((trip) => !ids.has(physicalId(trip))).length;
    const pendingLocalRows = historyProjection ? scopedPending.length : projection.filter((trip) => pendingIds.has(physicalId(trip))).length;
    const unverifiedProjectionRows = historyProjection ? 0 : projection.filter((trip) => !ids.has(physicalId(trip)) || pendingIds.has(physicalId(trip))).length;
    const respondedSources = states.filter((source) => source.status !== "waiting").length;
    const complete = expectedSourcesNow() > 0 && confirmedSources.size === expectedSourcesNow() &&
      failedSources.size === 0 && unverifiedProjectionRows === 0;
    onReadCoverage({
      generation, status: complete ? "complete" : respondedSources ? "partial" : "unknown",
      scope: { ...(driverId ? { driverId } : {}), companyIds: [...companyIds], authenticatedUserId },
      expectedSources: expectedSourcesNow(), legacyAliasUnreadable: legacyAliasUnreadable.size,
      ...(legacyAliasCovered.size ? { legacyAliasCovered: legacyAliasCovered.size } : {}),
      ...(jobIdChunks ? { operationScope: { jobIds: jobIdChunks.reduce((count, ids) => count + ids.length, 0), queries: companySources.length } } : {}),
      ...(metricWindow && !jobIdChunks ? { metricWindow: { startMs: metricWindow.startMs, endMs: metricWindow.endMs,
        windowedSources: windowedSources.size, fallbackSources: windowFallbackSources.size } } : {}), respondedSources, confirmedSources: confirmedSources.size, failedSources: failedSources.size,
      physicalRows: ids.size, projectedRows: projection.length, unverifiedProjectionRows,
      unobservedProjectionRows, pendingLocalRows,
      ...(historyProjection ? { projectionMode: "scoped-history" as const, commandStorageAvailable,
        historyAssessment: historyProjection.assess(scope) } : {}),
      ...(scopedPending.length ? { localSyncDiagnostic: inspectLocalTripSync(scopedPending, ids, authenticatedUserId, undefined, scope.diagnosticOwnerDriverIds || []) } : {}),
      rejectedRows: historyProjection ? historyProjection.getRejectedRows() : states.reduce((sum, source) => sum + source.rejectedRows, 0),
      fromCache: states.some((source) => source.fromCache),
      hasPendingWrites: states.some((source) => source.hasPendingWrites), atomic: false,
      sources: states.map((source) => ({ field: source.field, status: source.status, rows: source.ids.size,
        ...(source.errorCode ? { errorCode: source.errorCode } : {}),
        ...(source.coveredBy ? { coveredBy: source.coveredBy } : {}),
      })),
    });
  };
  const emit = () => {
    if (!closed && clean(getCurrentUser()?.uid) === authenticatedUserId)
      onData(historyProjection ? historyProjection.list(scope) : canonicalTripRepository.list());
  };
  const handle = (source: string, snapshot: QuerySnapshot) => {
    if (closed) return;
    if (clean(getCurrentUser()?.uid) !== authenticatedUserId) {
      fail(source, new Error("CANONICAL_TRIP_AUTH_SCOPE_CHANGED"));
      return;
    }
    const issueBaseline = canonicalTripRepository.getLastSnapshotIssues?.().length || 0;
    const serverConfirmed =
      !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites;
    const state = sourceStates.get(source)!;
    state.ids = new Set(snapshot.docs.map((document) => document.id));
    state.fromCache = snapshot.metadata.fromCache;
    state.hasPendingWrites = snapshot.metadata.hasPendingWrites;
    state.status = serverConfirmed ? "server" : state.hasPendingWrites ? "pending" : "cache";
    state.rejectedRows = 0;
    state.errorCode = undefined;
    // A response becomes confirmed only after the entire ingestion succeeds.
    confirmedSources.delete(source);
    onServerConfirmed?.(false);
    // Downgrade coverage before repository subscribers receive this generation.
    emitCoverage();
    try {
      if (serverConfirmed) ingestSnapshot(snapshot.docs, true);
      const rejected = historyProjection?.replaceSource(source, snapshot.docs.map(document => ({
        id: document.id, data: document.data(), hasPendingWrites: document.metadata?.hasPendingWrites,
      })), snapshot.metadata) || 0;
      state.rejectedRows = rejected;
      if (!serverConfirmed) {
        if (historyProjection) { try { ingestSnapshot(snapshot.docs); } catch { commandStorageAvailable = false; } }
        else ingestSnapshot(snapshot.docs);
      }
    } catch (error) {
      failedSources.add(source);
      state.status = "failed";
      state.errorCode = historyReadFailureCode(error);
      state.rejectedRows = snapshot.docs.length;
      onServerConfirmed?.(false);
      emitCoverage();
      onError?.(error);
      return;
    }
    emit();
    // Historical normalization is independent of operational command storage.
    const snapshotIssues = historyProjection ? [] : (canonicalTripRepository.getLastSnapshotIssues?.() || []).slice(issueBaseline);
    if (snapshotIssues.length || state.rejectedRows) {
      failedSources.add(source);
      state.status = "failed";
      state.errorCode = "CANONICAL_TRIP_SNAPSHOT_PARTIAL";
      state.rejectedRows = Math.max(state.rejectedRows, snapshotIssues.length);
      onServerConfirmed?.(false);
      emitCoverage();
      onError?.(new Error("CANONICAL_TRIP_SNAPSHOT_PARTIAL"));
      return;
    }
    if (transportFailedSources.has(source) && snapshot.docs.length === 0) failedSources.add(source);
    else {
      transportFailedSources.delete(source);
      failedSources.delete(source);
    }
    if (serverConfirmed && !failedSources.has(source)) confirmedSources.add(source);
    if (snapshotIssues.length === 0 && confirmedSources.size === expectedSourcesNow() && failedSources.size === 0)
      onServerConfirmed?.(true);
    if (failedSources.has(source)) state.status = "failed";
    emitCoverage();
  };
  const beginShared = (source: string, meta: SharedSourceMeta): boolean => {
    if (closed) return false;
    if (clean(getCurrentUser()?.uid) !== authenticatedUserId) {
      fail(source, new Error("CANONICAL_TRIP_AUTH_SCOPE_CHANGED"));
      return false;
    }
    const state = sourceStates.get(source)!;
    state.ids = meta.ids;
    state.fromCache = meta.fromCache;
    state.hasPendingWrites = meta.hasPendingWrites;
    state.status = !meta.fromCache && !meta.hasPendingWrites ? "server" : meta.hasPendingWrites ? "pending" : "cache";
    state.rejectedRows = 0;
    state.errorCode = undefined;
    confirmedSources.delete(source);
    onServerConfirmed?.(false);
    emitCoverage();
    return true;
  };
  const finishShared = (source: string, meta: SharedSourceMeta, result: SharedSourceResult) => {
    if (closed || !historyProjection) return;
    const state = sourceStates.get(source)!;
    const serverConfirmed = !meta.fromCache && !meta.hasPendingWrites;
    if (result.ingestError !== undefined) {
      failedSources.add(source);
      state.status = "failed";
      state.errorCode = historyReadFailureCode(result.ingestError);
      state.rejectedRows = result.docCount;
      onServerConfirmed?.(false);
      emitCoverage();
      onError?.(result.ingestError);
      return;
    }
    state.rejectedRows = historyProjection.replaceNormalizedSource(source, result.normalized);
    if (result.storageUnavailable) commandStorageAvailable = false;
    emit();
    if (state.rejectedRows) {
      failedSources.add(source);
      state.status = "failed";
      state.errorCode = "CANONICAL_TRIP_SNAPSHOT_PARTIAL";
      onServerConfirmed?.(false);
      emitCoverage();
      onError?.(new Error("CANONICAL_TRIP_SNAPSHOT_PARTIAL"));
      return;
    }
    if (transportFailedSources.has(source) && result.docCount === 0) failedSources.add(source);
    else {
      transportFailedSources.delete(source);
      failedSources.delete(source);
    }
    if (serverConfirmed && !failedSources.has(source)) confirmedSources.add(source);
    if (confirmedSources.size === expectedSourcesNow() && failedSources.size === 0)
      onServerConfirmed?.(true);
    if (failedSources.has(source)) state.status = "failed";
    emitCoverage();
  };
  const listenSource = (source: string, buildQuery: () => Query | Query[], variant = "", labelSuffix = ""): Unsubscribe => {
    const label = `historico_viagens:${source.split(":").slice(0, 2).join(":")}${labelSuffix ? `:${labelSuffix}` : ""}`;
    if (historyProjection) {
      let lastMeta: SharedSourceMeta | null = null;
      // The key carries the authenticated user: readers of different accounts never share a response. A period read
      // carries its window: only readers of the same window share it.
      return attachSharedHistorySource(firestore, `${authenticatedUserId}|${source}${variant}`, label, buildQuery, {
        begin: (meta) => { const ok = beginShared(source, meta); lastMeta = ok ? meta : null; return ok; },
        finish: (result) => { if (lastMeta) finishShared(source, lastMeta, result); },
        fail: (error) => fail(source, error),
      });
    }
    const built = buildQuery();
    // Blocks are only built for the history projection (listenWholeInBlocksWhenStamped).
    if (Array.isArray(built)) { fail(source, new Error("CANONICAL_TRIP_BLOCKS_REQUIRE_HISTORY")); return () => undefined; }
    return onSnapshot(
      built,
      { includeMetadataChanges: true },
      (snapshot) => handle(source, snapshot),
      (error) => fail(source, error),
    );
  };
  const fail = (source: string, error: unknown) => {
    if (closed) return;
    const code = historyReadFailureCode(error);
    const state = sourceStates.get(source);
    if (state) {
      state.status = "failed";
      state.errorCode = code;
    }
    confirmedSources.delete(source);
    if (code === "permission-denied" && source.startsWith("company:empresaId:")) {
      legacyAliasUnreadable.add(source);
      failedSources.delete(source);
      transportFailedSources.delete(source);
      onServerConfirmed?.(failedSources.size === 0 && confirmedSources.size === expectedSourcesNow());
      emitCoverage();
      return;
    }
    failedSources.add(source);
    transportFailedSources.add(source);
    onServerConfirmed?.(false);
    emitCoverage();
    onError?.(error);
  };

  const coverLegacyAlias = (source: string, coveredBy: "companyId" | "driverId" = "companyId") => {
    if (closed) return;
    legacyAliasCovered.add(source);
    const state = sourceStates.get(source);
    if (state) { state.status = "server"; state.errorCode = undefined; state.coveredBy = coveredBy; }
    failedSources.delete(source);
    transportFailedSources.delete(source);
    confirmedSources.delete(source);
    onServerConfirmed?.(failedSources.size === 0 && confirmedSources.size === expectedSourcesNow());
    emitCoverage();
  };

  emitCoverage();

  const staggerSources = isWithinLaunchWindow();
  let sourceIndex = 0;
  const openSource = (start: () => Unsubscribe): Unsubscribe => {
    const delay = staggerSources ? sourceIndex++ * LAUNCH_SOURCE_STAGGER_MS : 0;
    if (delay === 0) return start();
    let stop: Unsubscribe | null = null;
    const timer = setTimeout(() => { if (!closed) stop = start(); }, delay);
    return () => { clearTimeout(timer); stop?.(); stop = null; };
  };

  if (driverId) {
    if (!getCurrentUser() || getCurrentUser()!.uid !== driverId) {
      onError?.(new Error("CANONICAL_TRIP_DRIVER_SCOPE_MISMATCH"));
      return () => undefined;
    }
    // Each query uses one identity field so Firestore Rules can prove the
    // owner boundary even for legacy documents with different aliases.
    for (const driverField of driverFields) {
      const source = `driver:${driverField}:${driverId}`;
      const buildQuery = () => query(
        collection(firestore, "historico_viagens"),
        where(driverField, "==", driverId),
      );
      // B152: apelido do motorista provado redundante pelas contagens nao e lido (a fonte fica coberta pelo driverId).
      unsubs.push(openSource(() => driverField !== "driverId" && historyProjection && !dependencies.skipLegacyAliasProof
        ? listenDriverAliasWhenNeeded(source, driverField, buildQuery)
        : listenSource(source, buildQuery)));
    }
  }
  function listenDriverAliasWhenNeeded(source: string, aliasField: "motoristaId" | "userId" | "criadoPor", buildQuery: () => Query): Unsubscribe {
    let stop: Unsubscribe | null = null;
    let cancelled = false;
    void proveLegacyAliasCovered(firestore, `${authenticatedUserId}|driver|${aliasField}|${driverId}`, driverId,
      { aliasField, canonicalField: "driverId", kind: "driver" }).then((verdict) => {
      if (cancelled || closed) return;
      if (verdict.kind === "covered") coverLegacyAlias(source, "driverId");
      else stop = listenSource(source, buildQuery);
    });
    return () => { cancelled = true; stop?.(); stop = null; };
  }
  const listenLegacyAliasWhenNeeded = (source: string, companyId: string, buildQuery: () => Query): Unsubscribe => {
    let stop: Unsubscribe | null = null;
    let cancelled = false;
    void proveLegacyAliasCovered(firestore, `${authenticatedUserId}|${companyId}`, companyId).then((verdict) => {
      if (cancelled || closed) return;
      if (verdict.kind === "covered") {
        coverLegacyAlias(source);
      } else if (verdict.kind === "denied") fail(source, verdict.error);
      else stop = listenSource(source, buildQuery);
    });
    return () => { cancelled = true; stop?.(); stop = null; };
  };
  const listenByPeriodWhenStamped = (source: string, companyId: string, buildQuery: () => Query): Unsubscribe => {
    const window = metricWindow!;
    let stop: Unsubscribe | null = null;
    let cancelled = false;
    void proveMetricStampComplete(firestore, `${authenticatedUserId}|companyId|${companyId}`, "companyId", companyId).then((proven) => {
      if (cancelled || closed) return;
      if (proven) {
        windowedSources.add(source);
        const blocks = periodBlockRanges(window.startMs, window.endMs).map(({ fromMs, toMs }) => query(
          collection(firestore, "historico_viagens"),
          where("companyId", "==", companyId),
          where("metricAt", ">=", Timestamp.fromMillis(fromMs)),
          where("metricAt", "<", Timestamp.fromMillis(toMs)),
        ));
        stop = listenSource(source, () => blocks.length === 1 ? blocks[0] : blocks, `@metricAt:${window.key}`, "periodo");
      } else {
        windowFallbackSources.add(source);
        stop = listenSource(source, buildQuery);
      }
      emitCoverage();
    });
    return () => { cancelled = true; stop?.(); stop = null; };
  };
  const listenWholeInBlocksWhenStamped = (source: string, companyId: string, buildQuery: () => Query): Unsubscribe => {
    let stop: Unsubscribe | null = null;
    let cancelled = false;
    const proofKey = `${authenticatedUserId}|companyId|${companyId}`;
    void proveMetricStampComplete(firestore, proofKey, "companyId", companyId)
      .then((proven) => proven ? findOldestMetricAt(firestore, proofKey, companyId) : null)
      .then((oldestMs) => {
        if (cancelled || closed) return;
        if (oldestMs === null) { stop = listenSource(source, buildQuery); return; }
        const trips = collection(firestore, "historico_viagens");
        const total = provenTripCounts.get(`companyId|${companyId}`) ?? 0;
        const blocks = historyBlockRanges(oldestMs, Date.now(), total).map(({ fromMs, toMs }) => query(trips,
          where("companyId", "==", companyId),
          ...(fromMs !== undefined ? [where("metricAt", ">=", Timestamp.fromMillis(fromMs))] : []),
          ...(toMs !== undefined ? [where("metricAt", "<", Timestamp.fromMillis(toMs))] : [])));
        // Same key for every whole reader of this company: they share the blocks as they shared the single listener.
        stop = listenSource(source, () => blocks, "@blocos");
      });
    return () => { cancelled = true; stop?.(); stop = null; };
  };
  for (const { companyId, source, jobIds } of companySources) {
    const buildQuery = () => query(
      collection(firestore, "historico_viagens"),
      where("companyId", "==", companyId),
    );
    unsubs.push(openSource(() => jobIds
      ? listenSource(source, () => query(
        collection(firestore, "historico_viagens"),
        where("companyId", "==", companyId),
        where("jobId", "in", jobIds),
      ), `@jobs:${jobIds.join(",")}`, "operacoes")
      : metricWindow
        ? listenByPeriodWhenStamped(source, companyId, buildQuery)
        : historyProjection ? listenWholeInBlocksWhenStamped(source, companyId, buildQuery) : listenSource(source, buildQuery)));
  }
  for (const companyId of companyIds) {
    const source = `company:empresaId:${companyId}`;
    const buildQuery = () => query(
      collection(firestore, "historico_viagens"),
      where("empresaId", "==", companyId),
    );
    // The legacy alias keeps its proof (B137): covered by companyId it is not read at all, also by period or operation.
    // When it is not covered it is read whole, so a document that only the alias returns is never left out.
    unsubs.push(openSource(() => historyProjection && !dependencies.skipLegacyAliasProof
      ? listenLegacyAliasWhenNeeded(source, companyId, buildQuery)
      : listenSource(source, buildQuery)));
  }
  if (!unsubs.length) {
    onError?.(new Error("CANONICAL_TRIP_READ_SCOPE_REQUIRED"));
    return () => undefined;
  }
  // Local edits and other readers can change the shared projection between SDK
  // responses. Reassess coverage without creating another Firestore listener.
  let stopCoverageProjection = () => undefined;
  if (onReadCoverage || historyProjection) {
    try {
      stopCoverageProjection = canonicalTripRepository.subscribe(() => {
        emitCoverage();
        if (historyProjection && [...sourceStates.values()].some(source => source.status !== "waiting")) emit();
      });
    } catch (error) {
      if (!historyProjection) throw error;
      commandStorageAvailable = false;
      emitCoverage();
    }
  }
  return () => {
    closed = true;
    stopCoverageProjection();
    unsubs.forEach((unsubscribe) => unsubscribe());
  };
}

export function startCanonicalTripRealtimeSync(): Unsubscribe {
  // Scoped consumers own the single Firestore query for their scope. The app
  // bootstrap only subscribes to the repository-backed projection so it cannot
  // create a second driver listener and replay the same dataset.
  return canonicalTripRealtimeService.subscribe(() => undefined);
}
