import {
  collection,
  documentId,
  getCountFromServer,
  getDocs,
  getDocsFromCache,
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
import { lastUserInputAt, scheduleBackgroundWork } from "../../lib/backgroundWork";
import { onLocalTripChange } from "../../lib/localTripChangeBus";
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
  /** Tests only: the server count of the metricAt proof (default getCountFromServer), to simulate no network. */
  countFromServer?: typeof getCountFromServer;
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
  // B163: a mesma resposta confirmada pelo servidor (os mesmos documentos) que já foi gravada não é gravada de novo. No
  // aparelho, ao voltar ao app, cada bloco do histórico repetia a gravação inteira (~20–40 ms por bloco, ~0,5 s no total)
  // sem trazer nada novo: gravar as mesmas viagens de novo não muda o repositório.
  const alreadyIngested = reuse?.serverIngested === true;
  if (serverConfirmed && !alreadyIngested) {
    try { canonicalTripRepository.applyServerReadSnapshots(trips(), undefined, true); }
    catch (error) { ingestError = error ?? new Error("CANONICAL_TRIP_INGEST_FAILED"); }
  }
  const normalized = ingestError === undefined
    ? reuse ? reuse.normalized : normalizeHistoryReadSource(read(), { fromCache, hasPendingWrites })
    : EMPTY_NORMALIZED;
  const serverIngested = serverConfirmed ? ingestError === undefined : alreadyIngested;
  if (serverConfirmed && alreadyIngested) storageUnavailable = reuse!.storageUnavailable;
  if (!serverConfirmed) {
    if (alreadyIngested) storageUnavailable = reuse!.storageUnavailable;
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
/** B154: quem quer as respostas da leitura inteira quando ela fecha confirmada pelo servidor (para os cortes da próxima). */
const historyBlockLearners = new WeakMap<Query[], (snapshots: QuerySnapshot[]) => void>();
/** As datas (metricAt) das viagens de uma leitura. */
function metricTimesOf(snapshots: QuerySnapshot[]): number[] {
  const values: number[] = [];
  for (const snapshot of snapshots) for (const doc of snapshot.docs) {
    const value = doc.get("metricAt") as { toMillis?: () => number } | null | undefined;
    const ms = typeof value?.toMillis === "function" ? value.toMillis() : NaN;
    if (Number.isFinite(ms)) values.push(ms);
  }
  return values;
}
/** B163: o período (metricAt) de cada bloco, para saber quais blocos são de meses que já fecharam. */
const historyBlockSpans = new WeakMap<Query[], Array<{ fromMs?: number; toMs?: number }>>();
/**
 * B163: só o mês atual fica em tempo real. Um bloco inteiro antes do início do mês atual (calendário do aparelho) é lido
 * uma vez: depois da primeira resposta confirmada pelo servidor a escuta dele é fechada e a resposta fica guardada na
 * leitura (as telas continuam com todas as viagens). No aparelho, ~20 blocos antigos ficavam escutando: ao voltar ao app
 * cada um repetia a resposta (cache → servidor) e o Firebase reprocessava todos (tarefas de 200–270 ms na retomada).
 * Uma viagem antiga alterada por outra pessoa aparece na próxima abertura da leitura, ou ao voltar ao app depois de
 * OLD_BLOCK_REFRESH_AFTER_HIDDEN_MS fora dele (os blocos antigos são lidos de novo, um por vez, sem disputar o toque).
 * Excluir uma viagem neste aparelho continua sumindo na hora (marca de exclusão local). O bloco que cruza o início do mês,
 * o "em diante" e o mês atual continuam escutando como antes.
 */
export const OLD_BLOCK_REFRESH_AFTER_HIDDEN_MS = 30 * 60_000;
/** B163: depois de uma alteração feita neste aparelho numa viagem de um mês fechado, o bloco dela escuta por este tempo. */
export const LOCAL_CHANGE_LIVE_MS = 2 * 60_000;
export function startOfLocalMonth(nowMs: number): number {
  const now = new Date(nowMs);
  return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
}
/** O bloco termina antes do início do mês atual (nenhuma viagem dele é do mês atual nem futura). */
export function isClosedMonthSpan(span: { fromMs?: number; toMs?: number } | undefined, nowMs: number): boolean {
  return Boolean(span && span.toMs !== undefined && Number.isFinite(span.toMs) && span.toMs <= startOfLocalMonth(nowMs));
}
/** B154: o próximo bloco só é aberto depois deste tempo sem toque: a leitura inteira não disputa o arraste. */
const BLOCK_TOUCH_QUIET_MS = 450;

/** Espera máxima por um momento sem toque: rolando sem parar, os dados chegam assim mesmo. */
const TOUCH_QUIET_MAX_WAIT_MS = 2_500;
/** Roda `run` quando não houver toque há `quietMs` (sem toque nenhum, na próxima tarefa), no máximo após 2,5 s. */
function whenTouchQuiet(run: () => void, quietMs = BLOCK_TOUCH_QUIET_MS, deadline = performance.now() + TOUCH_QUIET_MAX_WAIT_MS): void {
  const remaining = () => Math.min(quietMs - (performance.now() - lastUserInputAt()), deadline - performance.now());
  setTimeout(() => {
    if (remaining() > 0) whenTouchQuiet(run, quietMs, deadline);
    else run();
  }, Math.max(0, remaining()));
}

/** B170: escutas do histórico abertas agora (todas as leituras), para os testes no emulador. */
let openBlockListeners = 0;
export function historyBlockListenersOpen(): number { return openBlockListeners; }
/** B171: escutas da fila sem resposta do servidor (agora e o máximo já visto), para os testes no emulador. */
export const historyListenersAwaitingServer = { now: 0, peak: 0 };

/**
 * B171: fila única do histórico. O Firestore processa cada resposta do servidor inteira numa tarefa só (no aparelho,
 * ~0,65 ms por viagem) e junta na mesma tarefa as respostas que chegam juntas. Cada leitura já pedia um bloco por vez, mas
 * só dentro dela: ao voltar a rede, as operações abertas (82), dois períodos (99 + 76) e o histórico inteiro (150)
 * responderam juntos — 407 viagens, 283 ms (B170). Aqui só uma escuta por vez, entre TODAS as leituras do histórico, espera
 * a primeira resposta do servidor; a próxima abre depois dela. Quem está na tela passa na frente (HISTORY_PRIORITY).
 * Sem rede, a que está esperando é a única escuta aberta sem resposta: as outras leituras respondem com o que está
 * guardado no aparelho (sem abrir escuta) e pedem ao servidor na vez delas, quando a rede volta.
 */
type HistoryTicket = {
  priority: number;
  /** Blocos seguintes de uma leitura: só abrem sem toque recente (o primeiro abre logo, sem esperar). */
  quiet: boolean;
  open: () => void;
};
/** Operações abertas; período ou motorista; histórico inteiro e apelidos. */
const HISTORY_PRIORITY = { operations: 0, screen: 1, whole: 2 } as const;
/** Rede lenta demais (o Firestore também desiste de esperar em 10 s): a próxima leitura não fica presa por esta. */
const HISTORY_ANSWER_TIMEOUT_MS = 12_000;
class HistoryReadQueue {
  /** Sem rede confirmado pelo Firestore: as respostas guardadas valem, mesmo vazias. */
  offline = false;
  private readonly waiting: HistoryTicket[] = [];
  private asking: HistoryTicket | null = null;
  private scheduled = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly offlineReaders = new Set<() => void>();

  ask(ticket: HistoryTicket): void {
    const at = this.waiting.findIndex((other) => other.priority > ticket.priority);
    if (at < 0) this.waiting.push(ticket); else this.waiting.splice(at, 0, ticket);
    // Numa tarefa própria: abrir a escuta percorre o que está guardado, e quem pede costuma ser uma tela sendo montada.
    if (!ticket.quiet) setTimeout(() => { if (!this.asking && this.waiting[0] === ticket) this.grant(); }, 0);
    this.schedule();
  }
  /** O servidor respondeu, a leitura falhou ou foi fechada: é a vez da próxima. */
  done(ticket: HistoryTicket): void {
    const at = this.waiting.indexOf(ticket);
    if (at >= 0) this.waiting.splice(at, 1);
    if (this.asking !== ticket) return;
    clearTimeout(this.timer);
    this.asking = null;
    this.schedule();
  }
  noteServer(): void { this.offline = false; }
  noteOffline(): void {
    if (this.offline) return;
    this.offline = true;
    [...this.offlineReaders].forEach((reader) => reader());
  }
  onOffline(reader: () => void): () => void {
    this.offlineReaders.add(reader);
    return () => { this.offlineReaders.delete(reader); };
  }
  private schedule(): void {
    if (this.scheduled || this.asking || !this.waiting.length) return;
    this.scheduled = true;
    const run = () => { this.scheduled = false; this.grant(); };
    if (this.waiting[0].quiet) whenTouchQuiet(run); else setTimeout(run, 0);
  }
  private grant(): void {
    if (this.asking) return;
    const ticket = this.waiting.shift();
    if (!ticket) return;
    this.asking = ticket;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.asking !== ticket || this.offline) return;
      this.asking = null;
      this.schedule();
    }, HISTORY_ANSWER_TIMEOUT_MS);
    ticket.open();
  }
}
const historyReadQueues = new WeakMap<Firestore, HistoryReadQueue>();
function historyReadQueueOf(firestore: Firestore): HistoryReadQueue {
  let queue = historyReadQueues.get(firestore);
  if (!queue) { queue = new HistoryReadQueue(); historyReadQueues.set(firestore, queue); }
  return queue;
}

/** Com a leitura já na tela e mais blocos a caminho do servidor, a união sai no máximo uma vez a cada intervalo destes. */
const UNION_DELIVERY_MS = 1_500;
/** Com rede, o que está guardado só é mostrado antes do servidor nas leituras pequenas (a união só sai inteira). */
const SAVED_ANSWER_MAX_BLOCKS = 6;

function listenInBlocks(
  queue: HistoryReadQueue, priority: number, blocks: Query[], label: string, isCurrent: () => boolean,
  deliver: (meta: SharedSourceMeta, process: () => SharedSourceResult) => void, onError: (error: unknown) => void,
): Unsubscribe {
  const parts: Array<{ meta: SharedSourceMeta; result: SharedSourceResult } | null> = blocks.map(() => null);
  const lastSnapshots: Array<QuerySnapshot | null> = blocks.map(() => null);
  const learn = historyBlockLearners.get(blocks);
  const spans = historyBlockSpans.get(blocks);
  let learned = false;
  // B163: a escuta de cada bloco (null quando o bloco de um mês fechado já foi lido e a escuta foi fechada).
  const stops: Array<Unsubscribe | null> = blocks.map(() => null);
  // A escuta atual de cada bloco: uma resposta de uma escuta já fechada (ou substituída pela releitura) é ignorada.
  const listening: Array<object | null> = blocks.map(() => null);
  const closedBlocks = new Set<number>();
  // Um mês fechado relido por causa de uma alteração deste aparelho continua escutando até este momento.
  const keepLiveUntil: number[] = blocks.map(() => 0);
  let stopped = false;
  let stopVisibility: (() => void) | null = null;
  let stopLocalChanges: (() => void) | null = null;
  // B171: os blocos que ainda vão ser pedidos ao servidor; esta leitura ocupa um lugar por vez na fila.
  const toAsk: number[] = blocks.map((_, index) => index);
  let asked: HistoryTicket | null = null;
  let asksMade = 0;
  // Uma vez por leitura, quando todos os blocos responderam pelo servidor: as datas reais dão os blocos da próxima abertura.
  const learnWhenConfirmed = () => {
    if (!learn || learned || stopped || lastSnapshots.some((snapshot) => !snapshot || snapshot.metadata.fromCache)) return;
    learned = true;
    const snapshots = lastSnapshots.slice() as QuerySnapshot[];
    scheduleBackgroundWork("historico:limites-dos-blocos", () => { if (!stopped) learn(snapshots); }, { priority: "low" });
  };
  const stopAll = () => {
    stopped = true;
    clearTimeout(unionTimer);
    stopOffline();
    stopVisibility?.();
    stopVisibility = null;
    stopLocalChanges?.();
    stopLocalChanges = null;
    if (asked) queue.done(asked);
    asked = null;
    stops.forEach((stop, at) => { stops[at] = null; listening[at] = null; stop?.(); });
  };
  const closeOldBlock = (index: number) => {
    // Fora da resposta atual (a escuta não é fechada dentro do próprio retorno dela).
    setTimeout(() => {
      const stop = stops[index];
      if (stopped || closedBlocks.has(index) || !stop || Date.now() < keepLiveUntil[index]) return;
      stops[index] = null;
      listening[index] = null;
      closedBlocks.add(index);
      stop();
      const oldBlocks = spans ? spans.filter((span) => isClosedMonthSpan(span, Date.now())).length : 0;
      if (closedBlocks.size === oldBlocks) notePerfDataSnapshot(`${label.replace(/:bloco$/, "")}:meses-fechados-lidos-uma-vez`, closedBlocks.size, 0, 0);
    }, 0);
  };
  const combinedMeta = (): SharedSourceMeta => parts.length === 1 ? parts[0]!.meta : ({
    fromCache: parts.some((part) => part!.meta.fromCache),
    hasPendingWrites: parts.some((part) => part!.meta.hasPendingWrites),
    ids: new Set(parts.flatMap((part) => [...part!.meta.ids])),
  });
  // A mesma combinação de respostas (nenhum bloco mudou de documentos) devolve a mesma união já montada.
  let lastCombined: { from: SharedSourceResult[]; result: SharedSourceResult } | null = null;
  const combinedResult = (): SharedSourceResult => {
    if (parts.length === 1) return parts[0]!.result;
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
  // B171: a leitura já saiu uma vez (com o que estava guardado) e os blocos chegam do servidor um a um: montar a união e
  // redesenhar as telas a cada bloco custaria mais do que o próprio bloco. Ela sai a cada UNION_DELIVERY_MS e no último.
  let lastUnionAt = -Infinity;
  let unionTimer: ReturnType<typeof setTimeout> | undefined;
  const deliverUnionLater = () => {
    clearTimeout(unionTimer);
    unionTimer = setTimeout(() => {
      if (stopped || !isCurrent() || parts.some((part) => !part)) return;
      lastUnionAt = performance.now();
      deliver(combinedMeta(), combinedResult);
    }, Math.max(0, UNION_DELIVERY_MS - (performance.now() - lastUnionAt)));
  };
  /** Uma resposta (do servidor ou guardada) de um bloco. Devolve a conversão que vale para a próxima resposta da escuta. */
  const accept = (index: number, snapshot: QuerySnapshot, prior: SharedSourceResult | undefined): SharedSourceResult | undefined => {
    const serverConfirmed = !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites;
    lastSnapshots[index] = snapshot;
    const meta = snapshotMeta(snapshot);
    let converted: SharedSourceResult | undefined;
    const processBlock = () => {
      const startedAt = performance.now();
      const result = processHistorySourceSnapshot(snapshot, prior);
      converted = result;
      notePerfDataSnapshot(label, result.docCount, performance.now() - startedAt, 1);
      parts[index] = { meta, result };
      if (serverConfirmed && result.ingestError === undefined && isClosedMonthSpan(spans?.[index], Date.now())) closeOldBlock(index);
    };
    if (!parts.every((part, at) => part || at === index)) { processBlock(); return converted; }
    const catchingUp = serverConfirmed && asked !== null;
    if (catchingUp && performance.now() - lastUnionAt < UNION_DELIVERY_MS) {
      processBlock();
      deliverUnionLater();
      return converted;
    }
    // Every block already answered: readers downgrade first, then this block is processed, then the union goes out.
    clearTimeout(unionTimer);
    lastUnionAt = performance.now();
    const previous = parts[index];
    parts[index] = { meta, result: previous?.result || { docCount: 0, normalized: EMPTY_NORMALIZED, storageUnavailable: false } };
    deliver(combinedMeta(), () => { processBlock(); return combinedResult(); });
    learnWhenConfirmed();
    // B163: nenhum leitor aceitou a resposta (leitura fechando): a conversão anterior continua valendo para a próxima
    // resposta se esta não trouxe documentos diferentes; senão a próxima é convertida inteira.
    return converted ?? (sameDocumentsAs(snapshot, prior) ? prior : undefined);
  };
  // B171: enquanto a vez no servidor não chega, a leitura mostra o que está guardado no aparelho, sem abrir escuta. Sem
  // rede vale até a resposta vazia (a leitura fecha igual); com rede, só se todos os blocos têm viagens guardadas (uma
  // resposta vazia do aparelho não quer dizer que não há viagens).
  let readingSaved = false;
  const answerFromSaved = async () => {
    if (readingSaved || stopped || (!queue.offline && blocks.length > SAVED_ANSWER_MAX_BLOCKS)) return;
    readingSaved = true;
    const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
    const unanswered = (index: number) => !parts[index] && !listening[index];
    const found = new Map<number, QuerySnapshot>();
    try {
      for (;;) {
        const index = blocks.findIndex((_, at) => unanswered(at) && !found.has(at));
        if (index < 0) break;
        const snapshot = await getDocsFromCache(blocks[index]);
        if (stopped || !isCurrent()) return;
        if (snapshot.empty && !queue.offline) return;
        found.set(index, snapshot);
        if (queue.offline) for (const [at, saved] of [...found]) { found.delete(at); if (unanswered(at)) accept(at, saved, undefined); }
        await pause();
      }
      for (const [at, saved] of found) {
        if (stopped || !isCurrent()) return;
        if (unanswered(at)) accept(at, saved, undefined);
        await pause();
      }
    } catch {
      // Sem leitura do que está guardado: a resposta do servidor vem na vez dela.
    } finally {
      readingSaved = false;
    }
  };
  const stopOffline = queue.onOffline(() => { void answerFromSaved(); });
  const askNext = () => {
    if (stopped || asked) return;
    const index = toAsk.shift();
    if (index === undefined) return;
    if (listening[index]) { askNext(); return; }
    const ticket: HistoryTicket = { priority, quiet: asksMade++ > 0, open: () => {
      if (!stopped && !listening[index]) { open(index, ticket); return; }
      queue.done(ticket);
      if (asked === ticket) asked = null;
      askNext();
    } };
    asked = ticket;
    queue.ask(ticket);
  };
  const open = (index: number, ticket: HistoryTicket | null) => {
    // Releitura de um mês fechado: a resposta guardada vale até o servidor responder (o cache não troca nada na tela).
    const rereading = closedBlocks.delete(index);
    let answered = false;
    // A última resposta deste bloco que foi de fato convertida (docChanges compara com a resposta anterior da escuta).
    let converted: SharedSourceResult | undefined;
    const token = {};
    listening[index] = token;
    openBlockListeners += 1;
    let closed = false;
    if (ticket) historyListenersAwaitingServer.peak = Math.max(historyListenersAwaitingServer.peak, ++historyListenersAwaitingServer.now);
    // Uma vez por escuta: o servidor respondeu ou a escuta fechou antes disso.
    const release = () => {
      if (!ticket) return;
      historyListenersAwaitingServer.now -= 1;
      queue.done(ticket);
      if (asked === ticket) { asked = null; askNext(); }
    };
    const unsubscribe = onSnapshot(blocks[index], { includeMetadataChanges: true }, (snapshot) => {
      if (stopped || !isCurrent() || listening[index] !== token) return;
      const { fromCache, hasPendingWrites } = snapshot.metadata;
      if (!fromCache) {
        queue.noteServer();
        if (!answered) { answered = true; release(); }
      } else if (answered || snapshot.empty) {
        // Com rede o Firestore não entrega cache vazio nem volta uma escuta já respondida para o cache.
        queue.noteOffline();
      }
      // O que já está na tela (guardado ou de um mês fechado) vale até o servidor responder.
      if (fromCache && !hasPendingWrites && parts[index] && (rereading || !answered)) return;
      const prior = converted;
      converted = undefined;
      converted = accept(index, snapshot, prior);
      if (!answered && !snapshot.empty) void answerFromSaved();
    }, (error) => { if (listening[index] !== token) return; stopAll(); onError(error); });
    stops[index] = () => { if (closed) return; closed = true; openBlockListeners -= 1; if (!answered) { answered = true; release(); } unsubscribe(); };
  };
  // B163: uma viagem de um mês fechado alterada ou excluída neste aparelho: o bloco dela é relido na hora e escuta por
  // LOCAL_CHANGE_LIVE_MS (a gravação pode ainda estar a caminho do servidor); depois fecha de novo.
  if (spans?.some((span) => span.toMs !== undefined)) {
    stopLocalChanges = onLocalTripChange((ids) => {
      if (stopped || !closedBlocks.size) return;
      for (const index of [...closedBlocks]) {
        const known = parts[index]?.meta.ids;
        if (!known || !ids.some((id) => known.has(id))) continue;
        keepLiveUntil[index] = Date.now() + LOCAL_CHANGE_LIVE_MS;
        if (!listening[index]) open(index, null);
        setTimeout(() => {
          const part = parts[index];
          if (!stopped && listening[index] && part && !part.meta.fromCache && !part.meta.hasPendingWrites) closeOldBlock(index);
        }, LOCAL_CHANGE_LIVE_MS + 50);
      }
    });
  }
  // B163: de volta ao app depois de muito tempo fora: os meses fechados são lidos de novo, um por vez, sem disputar o toque.
  if (spans?.some((span) => span.toMs !== undefined) && typeof document !== "undefined" && typeof document.addEventListener === "function") {
    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") { hiddenAt = Date.now(); return; }
      const away = hiddenAt ? Date.now() - hiddenAt : 0;
      hiddenAt = 0;
      if (away < OLD_BLOCK_REFRESH_AFTER_HIDDEN_MS || !closedBlocks.size) return;
      toAsk.push(...[...closedBlocks].filter((index) => !toAsk.includes(index)).sort((a, b) => a - b));
      askNext();
    };
    document.addEventListener("visibilitychange", onVisibility);
    stopVisibility = () => document.removeEventListener("visibilitychange", onVisibility);
  }
  askNext();
  // A vez no servidor ainda não chegou (ou só o primeiro bloco abriu): o que está guardado aparece já.
  if (!listening[0] || queue.offline) void answerFromSaved();
  return stopAll;
}

function attachSharedHistorySource(
  firestore: Firestore, key: string, label: string, buildQuery: () => Query | Query[], consumer: SharedSourceConsumer,
  { priority, calm }: { priority: number; calm: boolean },
): Unsubscribe {
  let registry = sharedHistorySources.get(firestore);
  if (!registry) { registry = new Map(); sharedHistorySources.set(firestore, registry); }
  const sources = registry;
  let entry = sources.get(key);
  if (!entry) {
    const created: SharedSource = { consumers: new Set(), last: null, stop: null };
    const built = buildQuery();
    entry = created;
    sources.set(key, created);
    const deliver = (meta: SharedSourceMeta, process: () => SharedSourceResult) => {
      // Every reader downgrades its coverage before the repository receives this response (same order as before).
      const accepted = [...created.consumers].filter((reader) => reader.begin(meta));
      if (!accepted.length) { created.last = null; return; }
      const result = process();
      const last = { meta, result };
      created.last = last;
      // Each reader finishes in its own task, so a tap can be handled between readers instead of after all of them.
      // A newer response supersedes this one; that response already started every reader again.
      // B154: a união do histórico inteiro (milhares de viagens) espera o dedo parar antes de ir para as telas.
      accepted.forEach((reader) => (calm ? whenTouchQuiet : (run: () => void) => setTimeout(run, 0))(() => {
        if (created.last === last && created.consumers.has(reader)) reader.finish(result);
      }));
    };
    const failAll = (error: unknown) => {
      if (sources.get(key) === created) sources.delete(key);
      created.last = null;
      const readers = [...created.consumers];
      created.consumers.clear();
      readers.forEach((reader) => reader.fail(error));
    };
    // B171: toda fonte do histórico passa pela fila única (uma resposta do servidor por vez, entre todas as fontes).
    created.stop = listenInBlocks(historyReadQueueOf(firestore), priority, Array.isArray(built) ? built : [built],
      Array.isArray(built) && built.length > 1 || historyBlockSpans.has(built as Query[]) ? `${label}:bloco` : label,
      () => sources.get(key) === created, deliver, failAll);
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

/*
 * B169: plano de leitura do historico do motorista. No aparelho, motoristaId e criadoPor tem 106 viagens antigas sem driverId:
 * a prova da B152 (cada apelido contido no driverId) falhava para os dois e o app abria tres escutas que traziam quase as
 * mesmas viagens (261 + 367 + 367 = 995 documentos para 367 viagens, cada resposta convertida e gravada de novo).
 * Agora uma rodada de contagens (todas juntas, sem baixar documentos) mede cada campo e cada par de campos. Um campo f esta
 * contido em g quando |f == X| == |f == X e g == X|. Os campos sao escolhidos em ordem de tamanho: um campo contido num campo
 * ja escutado fica "coberto" por ele (visivel na cobertura, nao some); os demais abrem a escuta como antes. O campo que
 * contem todos os outros e guardado neste aparelho e, na proxima abertura, a escuta dele abre na hora (como a do driverId
 * abria). A prova vale a cada leitura: o campo guardado so decide qual escuta abre primeiro, nunca o que deixa de ser lido.
 * Qualquer contagem negada, com erro ou demorada: todas as escutas abrem, como antes.
 */
export type DriverHistoryField = "driverId" | "motoristaId" | "userId" | "criadoPor";
const DRIVER_HISTORY_FIELDS: readonly DriverHistoryField[] = ["driverId", "motoristaId", "criadoPor", "userId"];
const DRIVER_BASE_STORE_KEY = "nvu.history.driverBase.v1";
export type DriverReadPlan = {
  /** Campo -> campo escutado que o contem. */
  coveredBy: Map<DriverHistoryField, DriverHistoryField>;
  listened: DriverHistoryField[];
  /** Campo que contem todos os outros (para abrir primeiro na proxima vez); o atual se nenhum contem. */
  nextBase: DriverHistoryField;
};
const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
/** Decide, a partir das contagens, quais escutas abrem. Pura (testada com os numeros do aparelho). */
export function planDriverHistoryReads(
  base: DriverHistoryField,
  fields: readonly DriverHistoryField[],
  single: Record<string, number>,
  pair: Record<string, number>,
): DriverReadPlan {
  const contained = (f: DriverHistoryField, g: DriverHistoryField) => single[f] === 0 || pair[pairKey(f, g)] === single[f];
  const order = DRIVER_HISTORY_FIELDS.filter((f) => fields.includes(f) && f !== base)
    .sort((a, b) => single[b] - single[a] || DRIVER_HISTORY_FIELDS.indexOf(a) - DRIVER_HISTORY_FIELDS.indexOf(b));
  const listened: DriverHistoryField[] = [base];
  const coveredBy = new Map<DriverHistoryField, DriverHistoryField>();
  for (const f of order) {
    const by = listened.find((g) => contained(f, g));
    if (by) coveredBy.set(f, by);
    else listened.push(f);
  }
  const coversAll = (g: DriverHistoryField) => fields.every((f) => f === g || contained(f, g));
  const nextBase = coversAll(base) ? base
    : [...fields].sort((a, b) => single[b] - single[a] || DRIVER_HISTORY_FIELDS.indexOf(a) - DRIVER_HISTORY_FIELDS.indexOf(b)).find(coversAll) ?? base;
  return { coveredBy, listened, nextBase };
}
function readDriverBase(driverId: string): DriverHistoryField {
  try {
    const stored = JSON.parse(globalThis.localStorage?.getItem(DRIVER_BASE_STORE_KEY) || "{}")?.[driverId]?.field;
    return DRIVER_HISTORY_FIELDS.includes(stored) ? stored : "driverId";
  } catch {
    return "driverId";
  }
}
function saveDriverBase(driverId: string, field: DriverHistoryField): void {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return;
    const all = JSON.parse(storage.getItem(DRIVER_BASE_STORE_KEY) || "{}") || {};
    all[driverId] = { field, savedAt: Date.now() };
    // So os 6 motoristas mais recentes deste aparelho.
    const kept = Object.entries(all).sort((a: any, b: any) => (b[1]?.savedAt || 0) - (a[1]?.savedAt || 0)).slice(0, 6);
    storage.setItem(DRIVER_BASE_STORE_KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // Sem armazenamento: a proxima abertura comeca pelo driverId, como antes.
  }
}
/**
 * B171: o histórico do motorista em pacotes de ~75 viagens. Ele vinha inteiro numa escuta só (367 viagens = 229 ms no
 * aparelho, no Firestore, sem pausa). Os cortes são pelo identificador do documento, não pela data: "antes do primeiro
 * corte", os intervalos e "do último em diante" cobrem todo identificador possível, então a união é exatamente a consulta
 * inteira, por construção. Uma viagem nova (mesmo antes de o servidor carimbar a data dela) cai em algum pacote e aparece
 * na hora, como antes. Igualdade num campo + faixa de identificador usa o índice automático do campo (nenhum índice novo).
 * Os cortes vêm da última leitura confirmada neste aparelho; sem eles (primeira vez) a leitura é inteira e aprende.
 */
const DRIVER_PACKET_CUTS_KEY = "nvu.history.driverPackets.v1";
/** Identificadores que cortam a lista em pacotes de cerca de `target` viagens (nenhum corte: cabe num pacote só). */
export function driverPacketCuts(ids: string[], target = LEARNED_BLOCK_TARGET_TRIPS): string[] {
  const sorted = [...new Set(ids.filter(Boolean))].sort();
  const packets = Math.min(HISTORY_BLOCK_MAX_BLOCKS, Math.round(sorted.length / target));
  const cuts: string[] = [];
  for (let at = 1; at < packets; at++) cuts.push(sorted[Math.round((sorted.length * at) / packets)]);
  return cuts;
}
function readDriverPacketCuts(key: string): string[] {
  try {
    const cuts = JSON.parse(globalThis.localStorage?.getItem(DRIVER_PACKET_CUTS_KEY) || "{}")?.[key]?.cuts;
    return Array.isArray(cuts) && cuts.length < HISTORY_BLOCK_MAX_BLOCKS && cuts.every((cut) => typeof cut === "string" && cut && !cut.includes("/"))
      ? cuts : [];
  } catch {
    return [];
  }
}
function saveDriverPacketCuts(key: string, cuts: string[]): void {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return;
    const all = JSON.parse(storage.getItem(DRIVER_PACKET_CUTS_KEY) || "{}") || {};
    if (cuts.length) all[key] = { cuts, savedAt: Date.now() }; else delete all[key];
    // Só os 6 motoristas mais recentes deste aparelho.
    const kept = Object.entries(all).sort((a: any, b: any) => (b[1]?.savedAt || 0) - (a[1]?.savedAt || 0)).slice(0, 6);
    storage.setItem(DRIVER_PACKET_CUTS_KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // Sem armazenamento: a próxima leitura é inteira, como antes.
  }
}
/**
 * Primeira leitura neste aparelho (ou depois de atualizar o app): as viagens já guardadas para a tela servem de amostra
 * para os cortes. Eles só dividem a leitura; qualquer corte cobre todos os documentos. A leitura confirmada os refaz.
 */
export function suggestDriverPacketCuts(driverId: string, savedIds: string[]): void {
  if (!driverId || readDriverPacketCuts(driverId).length) return;
  // A cópia da tela guarda até 180 viagens: perto do limite ela é uma amostra (o histórico é maior), abaixo é tudo.
  const cuts = driverPacketCuts(savedIds.filter((id) => id && !id.includes("/")),
    savedIds.length < 150 ? LEARNED_BLOCK_TARGET_TRIPS : LEARNED_BLOCK_TARGET_TRIPS / 2);
  if (cuts.length) saveDriverPacketCuts(driverId, cuts);
}
const driverReadPlans = new WeakMap<Firestore, Map<string, Promise<DriverReadPlan | null>>>();
function proveDriverReadPlan(
  firestore: Firestore, key: string, driverId: string, base: DriverHistoryField, fields: readonly DriverHistoryField[],
  countFromServer: typeof getCountFromServer = getCountFromServer,
): Promise<DriverReadPlan | null> {
  let registry = driverReadPlans.get(firestore);
  if (!registry) { registry = new Map(); driverReadPlans.set(firestore, registry); }
  const plans = registry;
  const cached = plans.get(key);
  if (cached) return cached;
  const trips = collection(firestore, "historico_viagens");
  const startedAt = performance.now();
  const pairs: Array<[DriverHistoryField, DriverHistoryField]> = [];
  for (let at = 0; at < fields.length; at++) for (let next = at + 1; next < fields.length; next++) pairs.push([fields[at], fields[next]]);
  const counting = Promise.all([
    Promise.all(fields.map((f) => countFromServer(query(trips, where(f, "==", driverId))).then((r) => r.data().count))),
    Promise.all(pairs.map(([a, b]) => countFromServer(query(trips, where(a, "==", driverId), where(b, "==", driverId))).then((r) => r.data().count))),
  ]).then(([singles, paired]) => {
    const single: Record<string, number> = {};
    fields.forEach((f, at) => { single[f] = singles[at]; });
    const pair: Record<string, number> = {};
    pairs.forEach(([a, b], at) => { pair[pairKey(a, b)] = paired[at]; });
    return planDriverHistoryReads(base, fields, single, pair) as DriverReadPlan | null;
  }, () => null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), LEGACY_ALIAS_PROOF_TIMEOUT_MS); });
  const plan = Promise.race([counting, timeout]).then((result) => {
    clearTimeout(timer);
    if (!result) {
      if (plans.get(key) === plan) plans.delete(key);
      return null;
    }
    // Mesmo rotulo da B152, uma vez por campo coberto (o medidor do aparelho ja le esse formato).
    const ms = performance.now() - startedAt;
    for (const [field] of result.coveredBy) notePerfDataSnapshot(`historico_viagens:driver:${field}:coberto`, 0, ms, 0);
    if (result.nextBase !== base) saveDriverBase(driverId, result.nextBase);
    return result;
  });
  plans.set(key, plan);
  return plan;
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
 * B168: a prova confirmada fica guardada neste aparelho. Sem servidor (aberto sem rede, contagem com erro ou demorada)
 * a prova guardada vale de forma provisória: as leituras por período e em blocos continuam (servidas pelo cache), em vez
 * de abrir a leitura da empresa inteira — no aparelho (B167) as 2.348 viagens dela chegaram juntas ao voltar a rede, numa
 * travada de ~2 s. A prova é refeita no servidor até responder; se as contagens não baterem mais, a prova guardada é
 * apagada e quem a usou volta a ler a empresa inteira (onMetricProofRevoked), como antes.
 */
const METRIC_PROOF_STORE_KEY = "nvu.trip.metricProof.v1";
const METRIC_PROOF_MAX_AGE_MS = 30 * DAY_MS;
const METRIC_PROOF_RECHECK_MS = 20_000;
function storedProofs(): Record<string, { count: number; at: number }> {
  try { return JSON.parse(globalThis.localStorage?.getItem(METRIC_PROOF_STORE_KEY) || "{}") || {}; } catch { return {}; }
}
function readStoredProof(key: string): number | null {
  const entry = storedProofs()[key];
  if (!entry || typeof entry.count !== "number" || !Number.isFinite(entry.count) || typeof entry.at !== "number") return null;
  return Date.now() - entry.at <= METRIC_PROOF_MAX_AGE_MS ? entry.count : null;
}
function writeStoredProof(key: string, count: number | null): void {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return;
    const all = storedProofs();
    if (count === null) delete all[key]; else all[key] = { count, at: Date.now() };
    const kept = Object.entries(all).sort((a, b) => (b[1]?.at || 0) - (a[1]?.at || 0)).slice(0, 12);
    storage.setItem(METRIC_PROOF_STORE_KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // Sem armazenamento: sem servidor a prova falha, como antes.
  }
}
const proofRevocations = new Map<string, Set<() => void>>();
/** Avisa quando uma prova provisória (guardada no aparelho) não se confirma no servidor. */
function onMetricProofRevoked(key: string, revoked: () => void): () => void {
  let listeners = proofRevocations.get(key);
  if (!listeners) { listeners = new Set(); proofRevocations.set(key, listeners); }
  listeners.add(revoked);
  return () => { listeners!.delete(revoked); };
}

/**
 * A period query only sees trips that carry metricAt. Two server counts (no documents downloaded) prove that every
 * trip of the company carries it: field == X, and field == X with metricAt set. Equal counts: the period query returns
 * every trip of the period. Any difference: read the whole company, as before. Error (index not published yet, rules,
 * no network) or delay: the proof confirmed earlier on this device, if any (provisional, re-checked; see above),
 * otherwise read the whole company. Only a proven result is reused within the session.
 */
function proveMetricStampComplete(firestore: Firestore, key: string, field: "companyId" | "empresaId", value: string, countFromServer: typeof getCountFromServer = getCountFromServer): Promise<boolean> {
  let registry = metricStampProofs.get(firestore);
  if (!registry) { registry = new Map(); metricStampProofs.set(firestore, registry); }
  const proofs = registry;
  const cached = proofs.get(key);
  if (cached) return cached;
  const trips = collection(firestore, "historico_viagens");
  const countKey = `${field}|${value}`;
  const count = async (): Promise<"yes" | "no" | "error"> => {
    try {
      const [all, stamped] = await Promise.all([
        countFromServer(query(trips, where(field, "==", value))),
        countFromServer(query(trips, where(field, "==", value), where("metricAt", ">=", Timestamp.fromMillis(0)))),
      ]);
      const proven = all.data().count === stamped.data().count;
      if (proven) provenTripCounts.set(countKey, all.data().count);
      writeStoredProof(key, proven ? all.data().count : null);
      return proven ? "yes" : "no";
    } catch {
      return "error";
    }
  };
  const counting = count();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((resolve) => { timer = setTimeout(() => resolve("timeout"), METRIC_STAMP_PROOF_TIMEOUT_MS); });
  const verdict: Promise<boolean> = Promise.race([counting, timeout]).then((result) => {
    clearTimeout(timer);
    if (result === "yes") return true;
    const stored = result === "no" ? null : readStoredProof(key);
    if (stored === null) {
      if (proofs.get(key) === verdict) proofs.delete(key);
      return false;
    }
    // Provisória: refeita no servidor até ter resposta.
    if (!provenTripCounts.has(countKey)) provenTripCounts.set(countKey, stored);
    void (async () => {
      let answer = result === "timeout" ? await counting : "error";
      while (answer === "error") {
        await new Promise((resolve) => setTimeout(resolve, METRIC_PROOF_RECHECK_MS));
        if (proofs.get(key) !== verdict) return;
        answer = await count();
      }
      if (answer === "no") {
        if (proofs.get(key) === verdict) proofs.delete(key);
        provenTripCounts.delete(countKey);
        for (const revoked of [...(proofRevocations.get(key) ?? [])]) revoked();
      }
    })();
    return true;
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

/** Trips per block of a whole read before the real dates are known (average; split again by the server counts). */
const HISTORY_BLOCK_TARGET_TRIPS = 100;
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

/** B171: cada bloco traz ~75 viagens (no aparelho, uma resposta custa ~0,65 ms por viagem no Firestore mais ~0,2 ms nossos). */
export const LEARNED_BLOCK_TARGET_TRIPS = 75;

/**
 * B154: blocos pelas datas REAIS das viagens (aprendidas na última leitura inteira confirmada), não pela média. Com a
 * média, os meses movimentados viravam blocos enormes (no aparelho: 613, 887 e 389 viagens; uma resposta de 887 travou
 * a tela ~420 ms). Devolve os limites (do mais novo ao mais antigo) que deixam cerca de `target` viagens por bloco.
 */
export function learnedHistoryBlockBounds(metricMs: number[], target = LEARNED_BLOCK_TARGET_TRIPS): number[] {
  const values = metricMs.filter((value) => Number.isFinite(value)).sort((a, b) => b - a);
  const step = Math.max(target, Math.ceil(values.length / (HISTORY_BLOCK_MAX_BLOCKS - 1)));
  const bounds: number[] = [];
  for (let at = step - 1; at < values.length - 1; at += step) {
    const bound = values[at];
    if (!bounds.length || bound < bounds[bounds.length - 1]) bounds.push(bound);
  }
  return bounds;
}

/** Limites → blocos que cobrem a linha do tempo inteira: "do limite mais novo em diante", os intervalos e "antes do último". */
export function historyRangesFromBounds(bounds: number[]): Array<{ fromMs?: number; toMs?: number }> {
  if (!bounds.length) return [{}];
  const ranges: Array<{ fromMs?: number; toMs?: number }> = [{ fromMs: bounds[0] }];
  for (let at = 1; at < bounds.length; at++) ranges.push({ fromMs: bounds[at], toMs: bounds[at - 1] });
  ranges.push({ toMs: bounds[bounds.length - 1] });
  return ranges;
}

/** Limites sem conhecer a viagem mais antiga: os cortes já aprendidos nos períodos e, antes deles, um por mês (12 meses). */
export function monthlyHistoryBounds(nowMs: number, cuts: number[]): number[] {
  const known = [...new Set(cuts)].filter((cut) => cut < nowMs).sort((a, b) => b - a).slice(0, HISTORY_BLOCK_MAX_BLOCKS - 13);
  const oldestKnown = known[known.length - 1] ?? Infinity;
  const now = new Date(nowMs);
  const months = Array.from({ length: 12 }, (_, at) => new Date(now.getFullYear(), now.getMonth() - at, 1).getTime());
  return [...known, ...months.filter((month) => month < oldestKnown)];
}

type HistoryRange = { fromMs?: number; toMs?: number };
export type RangeCountOptions = { target?: number; maxBlocks?: number; maxCounts?: number; nowMs: number; minSpanMs?: number };
/**
 * B156: sem blocos aprendidos (primeira leitura inteira neste aparelho), os blocos pela média podiam trazer 613 e 887
 * viagens de uma vez (aparelho: quadros de 400–630 ms). Antes de abrir as escutas, o servidor CONTA as viagens de cada
 * bloco (sem baixar nenhuma); o bloco acima de `target` + 15% vira partes iguais no tempo, contadas de novo, até todos
 * caberem, até o limite de blocos ou de contagens (no fim, vizinhos pequenos voltam a se juntar). Só divide intervalos: a união continua sendo a linha do tempo inteira,
 * na mesma ordem (do mais novo ao mais antigo). O último bloco ("antes da mais antiga") não é contado nem dividido.
 */
export async function refineRangesByCount(
  ranges: HistoryRange[],
  countRange: (range: HistoryRange) => Promise<number>,
  { target = LEARNED_BLOCK_TARGET_TRIPS, maxBlocks = HISTORY_BLOCK_MAX_BLOCKS, maxCounts = 96, nowMs, minSpanMs = 3_600_000 }: RangeCountOptions,
): Promise<HistoryRange[]> {
  type Item = { range: HistoryRange; count?: number };
  // Folga de 15%: um bloco que já cabe nela não é dividido, e vizinhos pequenos que somados cabem nela se juntam.
  const mergeCap = Math.round(target * 1.15);
  let items: Item[] = ranges.map((range) => ({ range }));
  let budget = maxCounts;
  // B171: blocos quase vazios (meses parados) ocupam lugar antes de se juntarem: a divisão pode passar do limite, e a
  // junção no fim volta para dentro dele.
  const splitLimit = maxBlocks * 2;
  for (let level = 0; level < 8; level++) {
    const pending = items.filter((item) => item.count === undefined && item.range.fromMs !== undefined);
    if (!pending.length || pending.length > budget) break;
    budget -= pending.length;
    const counts = await Promise.all(pending.map((item) => countRange(item.range)));
    pending.forEach((item, index) => { item.count = counts[index]; });
    const next: Item[] = [];
    let changed = false;
    let total = items.length;
    for (const item of items) {
      const { fromMs, toMs } = item.range;
      const parts = item.count !== undefined && fromMs !== undefined && item.count > mergeCap ? Math.ceil(item.count / target) : 1;
      const upper = toMs ?? Math.max(nowMs, (fromMs ?? nowMs) + 1);
      if (fromMs === undefined || parts <= 1 || upper - fromMs <= minSpanMs || total + parts - 1 > splitLimit) {
        next.push(item);
        continue;
      }
      total += parts - 1;
      changed = true;
      const step = (upper - fromMs) / parts;
      // Do mais novo ao mais antigo; o pedaço mais novo herda o "em diante" (sem fim) quando o bloco não tinha fim.
      for (let part = parts - 1; part >= 0; part--) {
        const from = part === 0 ? fromMs : Math.round(fromMs + step * part);
        const to = part === parts - 1 ? toMs : Math.round(fromMs + step * (part + 1));
        next.push({ range: to === undefined ? { fromMs: from } : { fromMs: from, toMs: to } });
      }
    }
    items = next;
    if (!changed) break;
  }
  // Partes iguais no tempo saem menores que o alvo onde a densidade é uniforme (163 → 2 × ~81): vizinhos contados que
  // somados cabem no alvo (com 15% de folga) voltam a ser um bloco só, com menos idas ao servidor. Juntar vizinhos
  // mantém a linha do tempo contígua.
  const merge = (cap: number): Item[] => {
    const merged: Item[] = [];
    for (const item of items) {
      const last = merged[merged.length - 1];
      if (last && last.count !== undefined && item.count !== undefined && item.range.fromMs !== undefined && last.count + item.count <= cap) {
        last.range = last.range.toMs === undefined ? { fromMs: item.range.fromMs } : { fromMs: item.range.fromMs, toMs: last.range.toMs };
        last.count += item.count;
        continue;
      }
      merged.push({ ...item, range: { ...item.range } });
    }
    return merged;
  };
  let merged = merge(mergeCap);
  for (let cap = mergeCap * 1.25; merged.length > maxBlocks && cap < mergeCap * 16; cap *= 1.25) merged = merge(cap);
  return merged.map((item) => item.range);
}

const COUNTED_RANGES_TIMEOUT_MS = 3000;
const countedRangeLookups = new WeakMap<Firestore, Map<string, Promise<HistoryRange[] | null>>>();
/** Uma divisão por contagem por empresa na sessão (todos os leitores do histórico inteiro a reaproveitam). */
function countedHistoryRanges(firestore: Firestore, key: string, ranges: HistoryRange[], countRange: (range: HistoryRange) => Promise<number>,
  target: number, nowMs: number): Promise<HistoryRange[] | null> {
  let registry = countedRangeLookups.get(firestore);
  if (!registry) { registry = new Map(); countedRangeLookups.set(firestore, registry); }
  const lookups = registry;
  const cached = lookups.get(key);
  if (cached) return cached;
  const startedAt = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), COUNTED_RANGES_TIMEOUT_MS); });
  const counting = refineRangesByCount(ranges, countRange, { target, nowMs }).catch(() => null);
  const result = Promise.race([counting, timeout]).then((refined) => {
    clearTimeout(timer);
    if (refined) notePerfDataSnapshot("historico_viagens:company:companyId:contagem-dos-blocos", refined.length, performance.now() - startedAt, 0);
    else if (lookups.get(key) === result) lookups.delete(key);
    return refined;
  });
  lookups.set(key, result);
  return result;
}

const LEARNED_BOUNDS_KEY = "nvu.history-block-bounds.v1";
const MAX_PERIOD_CUTS = 96;
/** Lista de limites válida: números finitos, do mais novo ao mais antigo, sem repetição. */
function validBounds(stored: unknown, max: number): number[] | null {
  if (!Array.isArray(stored) || !stored.length || stored.length > max) return null;
  for (let at = 0; at < stored.length; at++) {
    if (typeof stored[at] !== "number" || !Number.isFinite(stored[at]) || (at > 0 && !(stored[at] < stored[at - 1]))) return null;
  }
  return stored as number[];
}
function readLearnedEntry(key: string): { bounds?: unknown; cuts?: unknown; target?: unknown } | null {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(LEARNED_BOUNDS_KEY) || "{}")?.[key] || null;
  } catch {
    return null;
  }
}
/** Limites da leitura inteira (todos juntos cobrem a linha do tempo inteira). */
function readLearnedBounds(key: string): number[] | null {
  return validBounds(readLearnedEntry(key)?.bounds, HISTORY_BLOCK_MAX_BLOCKS);
}
/** B171: os limites guardados são de blocos do tamanho atual (os da versão anterior tinham ~150 viagens por bloco). */
function learnedBoundsAreCurrent(key: string): boolean {
  return readLearnedEntry(key)?.target === LEARNED_BLOCK_TARGET_TRIPS;
}
/** Pontos de corte conhecidos (leitura inteira + leituras por período) para dividir um período em blocos menores. */
function readLearnedCuts(key: string): number[] {
  const entry = readLearnedEntry(key);
  const bounds = validBounds(entry?.bounds, HISTORY_BLOCK_MAX_BLOCKS) || [];
  const cuts = validBounds(entry?.cuts, MAX_PERIOD_CUTS) || [];
  // B171: entre dois limites da leitura inteira já há ~75 viagens. Somar os cortes dos períodos ali só criava blocos de 6
  // ou 20 viagens (mais idas ao servidor). Eles valem para o que é mais novo que o último limite.
  const divided = bounds.length > 0 && learnedBoundsAreCurrent(key)
    && Number((entry as { trips?: unknown }).trips) / (bounds.length + 1) <= LEARNED_BLOCK_TARGET_TRIPS * 1.3;
  return [...bounds, ...(divided ? cuts.filter((cut) => cut > bounds[0]) : cuts)];
}
function updateLearned(key: string, change: (entry: Record<string, unknown>) => void): void {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return;
    const all = JSON.parse(storage.getItem(LEARNED_BOUNDS_KEY) || "{}") || {};
    const entry = all[key] && typeof all[key] === "object" ? all[key] : {};
    change(entry);
    entry.savedAt = Date.now();
    all[key] = entry;
    // Só as 6 empresas mais recentes deste aparelho.
    const kept = Object.entries(all).sort((a: any, b: any) => (b[1]?.savedAt || 0) - (a[1]?.savedAt || 0)).slice(0, 6);
    storage.setItem(LEARNED_BOUNDS_KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // Sem armazenamento: a próxima abertura usa os blocos pela média, como antes.
  }
}
function saveLearnedBounds(key: string, metricMs: number[]): void {
  updateLearned(key, (entry) => { entry.bounds = learnedHistoryBlockBounds(metricMs); entry.trips = metricMs.length; entry.target = LEARNED_BLOCK_TARGET_TRIPS; });
}
/** Uma leitura por período ensina os cortes daquele período; os de fora do período continuam como estavam. */
function saveLearnedPeriodCuts(key: string, metricMs: number[], startMs: number, endMs: number): void {
  updateLearned(key, (entry) => {
    const inside = learnedHistoryBlockBounds(metricMs).filter((cut) => cut > startMs && cut < endMs);
    const outside = (validBounds(entry.cuts, MAX_PERIOD_CUTS) || []).filter((cut) => cut <= startMs || cut >= endMs);
    entry.cuts = [...new Set([...inside, ...outside])].sort((a, b) => b - a).slice(0, MAX_PERIOD_CUTS);
  });
}

/**
 * B154: divide os blocos de um período nos cortes conhecidos que caem DENTRO de cada bloco. Os blocos continuam
 * contíguos e cobrem exatamente o mesmo período (só ficam menores); no máximo `maxBlocks` blocos.
 */
export function splitRangesAtCuts(ranges: Array<{ fromMs: number; toMs: number }>, cuts: number[], maxBlocks = HISTORY_BLOCK_MAX_BLOCKS): Array<{ fromMs: number; toMs: number }> {
  const sorted = [...new Set(cuts.filter((cut) => Number.isFinite(cut)))].sort((a, b) => b - a);
  const out: Array<{ fromMs: number; toMs: number }> = [];
  for (const range of ranges) {
    let upper = range.toMs;
    for (const cut of sorted) {
      if (cut >= upper || cut <= range.fromMs) continue;
      out.push({ fromMs: cut, toMs: upper });
      upper = cut;
    }
    out.push({ fromMs: range.fromMs, toMs: upper });
  }
  // Cortes demais (período muito longo): fica a divisão por mês, como antes.
  return out.length <= maxBlocks ? out : ranges;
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
    coveredBy?: "companyId" | DriverHistoryField;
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
  // B159: o último relatório entregue, em texto (só números, textos e listas). Cada bloco do histórico gravado no
  // repositório pede uma reavaliação a todos os leitores; quando nada deste leitor mudou, o relatório sai igual e não é
  // entregue de novo (antes, cada bloco redesenhava todas as telas que usam o histórico, sem nada novo para mostrar).
  let lastCoverageSent = "";
  const emitCoverage = (onlyIfChanged = false) => {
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
    const coverage: Parameters<TripReadCoverageHandler>[0] = {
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
    };
    const sent = JSON.stringify(coverage);
    if (onlyIfChanged && sent === lastCoverageSent) return;
    lastCoverageSent = sent;
    onReadCoverage(coverage);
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
  const listenSource = (source: string, buildQuery: () => Query | Query[], variant = "", labelSuffix = "",
    { priority = HISTORY_PRIORITY.whole as number, calm = false, onFailure = (error: unknown) => fail(source, error) } = {}): Unsubscribe => {
    const label = `historico_viagens:${source.split(":").slice(0, 2).join(":")}${labelSuffix ? `:${labelSuffix}` : ""}`;
    if (historyProjection) {
      let lastMeta: SharedSourceMeta | null = null;
      // The key carries the authenticated user: readers of different accounts never share a response. A period read
      // carries its window: only readers of the same window share it.
      return attachSharedHistorySource(firestore, `${authenticatedUserId}|${source}${variant}`, label, buildQuery, {
        begin: (meta) => { const ok = beginShared(source, meta); lastMeta = ok ? meta : null; return ok; },
        finish: (result) => { if (lastMeta) finishShared(source, lastMeta, result); },
        fail: onFailure,
      }, { priority, calm });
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

  const coverLegacyAlias = (source: string, coveredBy: "companyId" | DriverHistoryField = "companyId") => {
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
    const withPlan = Boolean(historyProjection && !dependencies.skipLegacyAliasProof);
    // B169: o campo que contem os outros (aprendido neste aparelho; driverId na primeira vez) abre primeiro e na hora.
    const base: DriverHistoryField = withPlan ? readDriverBase(driverId) : "driverId";
    const ordered = [base, ...driverFields.filter((field) => field !== base)];
    for (const driverField of ordered) {
      const source = `driver:${driverField}:${driverId}`;
      const buildQuery = () => query(
        collection(firestore, "historico_viagens"),
        where(driverField, "==", driverId),
      );
      // B152/B169: campo do motorista provado contido num campo escutado nao e lido (a fonte fica coberta por ele).
      unsubs.push(openSource(() => driverField !== base && withPlan
        ? listenDriverFieldWhenNeeded(source, base, driverField, buildQuery)
        : listenDriverField(source, driverField, buildQuery)));
    }
  }
  /** B171: a leitura de um campo do motorista, em pacotes quando os cortes já são conhecidos (os mesmos documentos). */
  function listenDriverField(source: string, field: DriverHistoryField, buildQuery: () => Query): Unsubscribe {
    // Os mesmos cortes servem a todos os campos (cobrem qualquer identificador); quem os aprende é o campo que contém os outros.
    const learnsCuts = field === readDriverBase(driverId);
    const learnable = (blocks: Query[]) => {
      if (learnsCuts) historyBlockLearners.set(blocks, (snapshots) => saveDriverPacketCuts(driverId,
        driverPacketCuts(snapshots.flatMap((snapshot) => snapshot.docs.map((document) => document.id)))));
      return blocks;
    };
    const options = { priority: HISTORY_PRIORITY.screen };
    const whole = () => listenSource(source, () => learnable([buildQuery()]), "", "", options);
    const cuts = historyProjection ? readDriverPacketCuts(driverId) : [];
    if (!cuts.length) return historyProjection ? whole() : listenSource(source, buildQuery);
    const packets = () => learnable([undefined, ...cuts].map((from, at) => query(
      collection(firestore, "historico_viagens"),
      where(field, "==", driverId),
      ...(from === undefined ? [] : [where(documentId(), ">=", from)]),
      ...(at < cuts.length ? [where(documentId(), "<", cuts[at])] : []),
    )));
    let stop: Unsubscribe = () => undefined;
    // Pacote recusado (índice, regra): a leitura inteira, como antes; se ela também falhar, a falha aparece.
    stop = listenSource(source, packets, "", "", { ...options, onFailure: () => {
      if (closed) return;
      saveDriverPacketCuts(driverId, []);
      stop = whole();
    } });
    return () => stop();
  }
  function listenDriverFieldWhenNeeded(source: string, base: DriverHistoryField, field: DriverHistoryField, buildQuery: () => Query): Unsubscribe {
    let stop: Unsubscribe | null = null;
    let cancelled = false;
    void proveDriverReadPlan(firestore, `${authenticatedUserId}|driver|${base}|${driverId}`, driverId, base, driverFields,
      dependencies.countFromServer).then((plan) => {
      if (cancelled || closed) return;
      const by = plan?.coveredBy.get(field);
      if (by) coverLegacyAlias(source, by);
      else stop = listenDriverField(source, field, buildQuery);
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
    let stopRevoked = () => undefined as void;
    const proofKey = `${authenticatedUserId}|companyId|${companyId}`;
    void proveMetricStampComplete(firestore, proofKey, "companyId", companyId, dependencies.countFromServer).then((proven) => {
      if (cancelled || closed) return;
      if (proven) {
        // B168: prova provisória que não se confirmou no servidor: volta a ler a empresa inteira, como sem prova.
        stopRevoked = onMetricProofRevoked(proofKey, () => {
          stopRevoked();
          if (cancelled || closed) return;
          stop?.();
          windowedSources.delete(source);
          windowFallbackSources.add(source);
          stop = listenSource(source, buildQuery);
          emitCoverage();
        });
        windowedSources.add(source);
        // B154: os meses movimentados viram vários blocos, nos cortes aprendidos neste aparelho (mesmo período no total).
        const learnedKey = `${authenticatedUserId}|${companyId}`;
        const periodSpans = splitRangesAtCuts(periodBlockRanges(window.startMs, window.endMs), readLearnedCuts(learnedKey));
        const blocks = periodSpans.map(({ fromMs, toMs }) => query(
          collection(firestore, "historico_viagens"),
          where("companyId", "==", companyId),
          where("metricAt", ">=", Timestamp.fromMillis(fromMs)),
          where("metricAt", "<", Timestamp.fromMillis(toMs)),
        ));
        historyBlockLearners.set(blocks, (snapshots) => saveLearnedPeriodCuts(learnedKey, metricTimesOf(snapshots), window.startMs, window.endMs));
        historyBlockSpans.set(blocks, periodSpans);
        // Sempre em blocos (mesmo um só): a resposta confirmada ensina os cortes da próxima abertura.
        stop = listenSource(source, () => blocks, `@metricAt:${window.key}`, "periodo", { priority: HISTORY_PRIORITY.screen, calm: true });
      } else {
        windowFallbackSources.add(source);
        stop = listenSource(source, buildQuery);
      }
      emitCoverage();
    });
    return () => { cancelled = true; stopRevoked(); stop?.(); stop = null; };
  };
  const listenWholeInBlocksWhenStamped = (source: string, companyId: string, buildQuery: () => Query): Unsubscribe => {
    let stop: Unsubscribe | null = null;
    let cancelled = false;
    let stopRevoked = () => undefined as void;
    const proofKey = `${authenticatedUserId}|companyId|${companyId}`;
    const learnedKey = `${authenticatedUserId}|${companyId}`;
    void proveMetricStampComplete(firestore, proofKey, "companyId", companyId, dependencies.countFromServer)
      // B168: com os blocos aprendidos a data da viagem mais antiga não é usada (nem buscada; sem rede ela falha).
      .then((proven) => proven ? (readLearnedBounds(learnedKey) ? 0 : findOldestMetricAt(firestore, proofKey, companyId)) : null)
      // B171: datas confirmadas, mas a mais antiga não veio (sem rede): blocos mensais, em vez da empresa inteira de uma vez.
      .then((oldestMs) => oldestMs ?? ((provenTripCounts.get(`companyId|${companyId}`) ?? 0) > 0 ? "unknown" as const : null))
      .then((oldestMs) => {
        if (cancelled || closed) return;
        if (oldestMs === null) { stop = listenSource(source, buildQuery); return; }
        let revoked = false;
        stopRevoked = onMetricProofRevoked(proofKey, () => {
          stopRevoked();
          if (cancelled || closed) return;
          revoked = true;
          stop?.();
          stop = listenSource(source, buildQuery);
        });
        const trips = collection(firestore, "historico_viagens");
        const total = provenTripCounts.get(`companyId|${companyId}`) ?? 0;
        const rangeQuery = ({ fromMs, toMs }: HistoryRange) => query(trips,
          where("companyId", "==", companyId),
          ...(fromMs !== undefined ? [where("metricAt", ">=", Timestamp.fromMillis(fromMs))] : []),
          ...(toMs !== undefined ? [where("metricAt", "<", Timestamp.fromMillis(toMs))] : []));
        // B154: os blocos aprendidos na última leitura inteira deste aparelho. B156: sem eles, os blocos pela média são
        // divididos pelas contagens do servidor antes da leitura (sem baixar viagens); contagem negada, com erro ou
        // demorada: os blocos pela média, como antes.
        const learned = readLearnedBounds(learnedKey);
        const attach = (ranges: HistoryRange[]) => {
          if (cancelled || closed || revoked) return;
          const blocks = ranges.map(rangeQuery);
          historyBlockLearners.set(blocks, (snapshots) => saveLearnedBounds(learnedKey, metricTimesOf(snapshots)));
          historyBlockSpans.set(blocks, ranges);
          // Same key for every whole reader of this company: they share the blocks as they shared the single listener.
          stop = listenSource(source, () => blocks, "@blocos", "", { calm: true });
        };
        if (learned && learnedBoundsAreCurrent(learnedKey)) { attach(historyRangesFromBounds(learned)); return; }
        const nowMs = Date.now();
        // B171: limites de blocos maiores (versão anterior): as contagens dividem os mesmos blocos, uma vez.
        const byAverage = learned ? historyRangesFromBounds(learned)
          : oldestMs === "unknown" ? historyRangesFromBounds(monthlyHistoryBounds(nowMs, readLearnedCuts(learnedKey)))
          : historyBlockRanges(oldestMs, nowMs, total);
        void countedHistoryRanges(firestore, learnedKey, byAverage, (range) => getCountFromServer(rangeQuery(range)).then((r) => r.data().count),
          Math.max(LEARNED_BLOCK_TARGET_TRIPS, Math.ceil(total / (HISTORY_BLOCK_MAX_BLOCKS - 1))), nowMs)
          .then((counted) => attach(counted ?? byAverage));
      });
    return () => { cancelled = true; stopRevoked(); stop?.(); stop = null; };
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
      ), `@jobs:${jobIds.join(",")}`, "operacoes", { priority: HISTORY_PRIORITY.operations })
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
        emitCoverage(true);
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
