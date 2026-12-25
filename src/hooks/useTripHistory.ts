import { useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePartnershipTrips } from "./usePartnershipTrips";
import { isPartnershipExecution } from "../lib/partnershipTrips";
import { CanonicalTripQueryService } from "../application/trip/CanonicalTripQueryService";
import { getTripMetricDate } from "../lib/tripNormalizer";
import {
  isAuthTeardownActive,
  onAuthTeardown,
} from "../lib/authLifecycle";
import {
  buildTripHistoryCacheScope,
  readTripHistoryCache,
  writeTripHistoryCache,
  type TripHistoryCacheScope,
} from "../lib/tripHistoryPersistentCache";
import {
  filterTombstonedTrips,
  isTripTombstoned,
} from "../lib/tripTombstones";
import { reconcileTrips } from "../lib/tripReconciliationEngine";
import type { TripReadCoverage, TripReadCoverageStatus } from "../lib/tripReadCoverage";
import { getCanonicalTripId } from "../lib/tripCanonicalStore";
import { afterBootSettled, isBootSettled } from "../lib/bootScheduler";
import { normalizeMetricWindow } from "../application/trip/CanonicalTripRealtimeFirebaseAdapter";
import { WorkspacePageHiddenContext } from "../components/common/workspacePageVisibility";

/**
 * A narrower read of the same company history: only the trips of some operations (progress of the open operations) or
 * only a period (Central totals). Same pipeline, same rows for what the screen shows, far fewer documents.
 */
export type TripHistoryNarrowing = { jobIds?: string[]; metricWindow?: { startMs: number; endMs: number } };

function narrowingKey(narrow: TripHistoryNarrowing | undefined): string {
  if (!narrow) return "";
  if (Array.isArray(narrow.jobIds)) return `#jobs:${[...new Set(narrow.jobIds.map((id) => String(id || "").trim()).filter(Boolean))].sort().join(",")}`;
  const window = normalizeMetricWindow(narrow.metricWindow);
  return window ? `#window:${window.key}` : "";
}

type TripHistoryState = {
  trips: any[];
  loading: boolean;
  refreshing: boolean;
  error: any;
  coverage: TripReadCoverageStatus;
  readCoverage: TripReadCoverage | null;
  historyReady: boolean;
};

type TripHistoryCacheEntry = TripHistoryState & {
  key: string;
  /** Key of the whole-company scope this entry belongs to (equal to key when it is not narrowed). */
  baseKey: string;
  narrow: TripHistoryNarrowing | null;
  scope: TripHistoryCacheScope;
  diagnosticOwnerDriverIds: string[];
  remoteTrips: any[];
  optimisticTrips: Map<string, any>;
  listeners: Set<() => void>;
  unsubscribe: (() => void) | null;
  releaseTimer: ReturnType<typeof setTimeout> | null;
  retryTimer: ReturnType<typeof setTimeout> | null;
  retryAttempt: number;
  subscriptionGeneration: number;
  notifyQueued?: boolean;
  /** B153: the remote list `trips` was last merged from (no optimistic rows), and the trips/coverage last written. */
  mergedFrom?: { remote: any[]; trips: any[] } | null;
  lastWrite?: { trips: any[]; coverage: TripReadCoverageStatus } | null;
  /** B169: período servido pela leitura inteira da mesma empresa (sem escuta própria); `source` = lista inteira já recortada. */
  derived?: { whole: TripHistoryCacheEntry; source: any[] | null } | null;
};

const CACHE_RELEASE_DELAY_MS = 120_000;
/**
 * 1.0.716: o histórico inteiro da empresa (sem recorte) é lido pelas páginas retidas da dock (Central, Atividade,
 * Resultados, Empresa). Quando uma delas sai de vista o React desmonta os efeitos e o leitor some; com 2 min a escuta
 * fechava e, como o cache do Firestore é só em memória, a volta à página baixava e processava de novo TODAS as viagens
 * (no laboratório, um quadro de ~3 s com 2.400 viagens). Esta escuta continua aberta enquanto a sessão estiver na empresa
 * (só recebe as mudanças); recortes por período/operação continuam liberados em 2 min.
 */
const WHOLE_SCOPE_RELEASE_DELAY_MS = 30 * 60_000;
const RETRY_MAX_DELAY_MS = 30_000;
const tripHistoryCache = new Map<string, TripHistoryCacheEntry>();

const EMPTY_STATE: TripHistoryState = {
  trips: [],
  loading: false,
  refreshing: false,
  error: null,
  coverage: "unknown",
  readCoverage: null,
  historyReady: false,
};

/** An operation read with no open operation: complete and empty, without any listener. */
const NO_OPERATIONS_STATE: TripHistoryState = { ...EMPTY_STATE, coverage: "complete", historyReady: true };

let teardownListenerAttached = false;

function scopeKey(scope: TripHistoryCacheScope): string {
  return buildTripHistoryCacheScope(scope);
}

function getInitialState(scope: TripHistoryCacheScope | null): TripHistoryState {
  if (!scope) return EMPTY_STATE;
  const live = tripHistoryCache.get(scopeKey(scope));
  if (live) return getState(live);
  const persisted = readTripHistoryCache(scope);
  const trips = filterTombstonedTrips(persisted?.trips || []);
  const historyReady = trips.length > 0 || persisted?.complete === true;
  return {
    trips,
    loading: !historyReady,
    refreshing: true,
    error: null,
    coverage: "unknown",
    readCoverage: null,
    historyReady,
  };
}

function tripIdentity(trip: any): string {
  const id = getCanonicalTripId(trip);
  return id;
}

function sortTrips(trips: any[]): any[] {
  // B159: a data de cada viagem é lida uma vez (antes, duas vezes a cada comparação, milhares de vezes no histórico
  // inteiro). A comparação dá os mesmos valores de antes (0 quando a data de uma das duas falha), então a ordem é a mesma.
  const times = trips.map((trip) => {
    try {
      return getTripMetricDate(trip).getTime();
    } catch {
      return null;
    }
  });
  const order = trips.map((_, index) => index);
  order.sort((left, right) => {
    const rightTime = times[right], leftTime = times[left];
    return rightTime === null || leftTime === null ? 0 : rightTime - leftTime;
  });
  return order.map((index) => trips[index]);
}

function mergeRemoteAndOptimistic(
  remoteTrips: any[],
  optimisticTrips: Map<string, any>,
): any[] {
  const remoteIdentities = new Set(
    remoteTrips.map(tripIdentity).filter((identity) => Boolean(identity)),
  );
  for (const identity of optimisticTrips.keys()) {
    if (remoteIdentities.has(identity)) optimisticTrips.delete(identity);
  }

  const merged = new Map<string, any>();
  remoteTrips.forEach((trip, index) => {
    const identity = tripIdentity(trip) || `remote:${index}`;
    merged.set(identity, trip);
  });
  for (const [identity, trip] of optimisticTrips.entries()) {
    if (!merged.has(identity)) merged.set(identity, { ...trip, historyLocalCommandOnly: true });
  }
  return filterTombstonedTrips(sortTrips(reconcileTrips(Array.from(merged.values()))));
}

function tripMetricMs(trip: any): number {
  try { return getTripMetricDate(trip).getTime(); } catch { return NaN; }
}

/**
 * 1.0.716: a period read (Atividade, Central) starts from what the device already has instead of an empty screen: the
 * whole-company read when it is open and complete, otherwise the newest trips of the device copy that fall in the
 * period (as the whole read shows the copy). The period read replaces them when it is complete.
 */
function windowSeedState(scope: TripHistoryCacheScope, narrow: TripHistoryNarrowing | undefined): TripHistoryState | null {
  const window = narrow && !Array.isArray(narrow.jobIds) && normalizeMetricWindow(narrow.metricWindow) ? narrow.metricWindow : null;
  if (!window) return null;
  const live = tripHistoryCache.get(scopeKey(scope));
  let trips: any[] | null = live && live.historyReady && live.coverage === "complete" ? live.trips : null;
  if (!trips) {
    const persisted = readTripHistoryCache(scope);
    const copy = filterTombstonedTrips(persisted?.trips || []);
    const oldest = copy.reduce((min, trip) => { const ms = tripMetricMs(trip); return Number.isFinite(ms) ? Math.min(min, ms) : min; }, Infinity);
    const inWindow = copy.filter((trip) => { const ms = tripMetricMs(trip); return ms >= window.startMs && ms < window.endMs; });
    // Like the whole read, the newest trips of the copy show at once; an empty slice only counts when the copy reaches
    // back to the period start (otherwise it would show "no trips" for a period the copy simply does not hold).
    if (inWindow.length || (copy.length && (persisted?.complete === true || oldest <= window.startMs))) {
      return { trips: inWindow, loading: false, refreshing: true, error: null, coverage: "unknown", readCoverage: null, historyReady: true };
    }
    return null;
  }
  return {
    trips: trips.filter((trip) => { const ms = tripMetricMs(trip); return ms >= window.startMs && ms < window.endMs; }),
    loading: false, refreshing: true, error: null, coverage: "unknown", readCoverage: null, historyReady: true,
  };
}

/** Same rows in the same order (the read projection hands over the same objects when no trip changed). */
function sameRows(left: readonly any[], right: readonly any[]): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index++) if (left[index] !== right[index]) return false;
  return true;
}

/**
 * B153: ao voltar ao app (ou a cada troca cache/servidor) a escuta entrega as MESMAS viagens de novo. A fusão clona e
 * reordena todas elas (milhares), as telas recalculavam as métricas e a cópia local era regravada. Com as mesmas linhas
 * e nenhuma viagem local pendente, a lista anterior continua valendo: nada é refeito nem regravado.
 */
function mergeRemoteIfChanged(entry: TripHistoryCacheEntry): boolean {
  if (entry.optimisticTrips.size === 0 && entry.mergedFrom?.remote === entry.remoteTrips && entry.mergedFrom.trips === entry.trips) return false;
  entry.trips = mergeRemoteAndOptimistic(entry.remoteTrips, entry.optimisticTrips);
  entry.mergedFrom = entry.optimisticTrips.size === 0 ? { remote: entry.remoteTrips, trips: entry.trips } : null;
  return true;
}

function writeVisibleCacheIfChanged(entry: TripHistoryCacheEntry): void {
  if (entry.lastWrite?.trips === entry.trips && entry.lastWrite.coverage === entry.coverage) return;
  writeVisibleCache(entry);
}

function writeVisibleCache(entry: TripHistoryCacheEntry): void {
  entry.lastWrite = { trips: entry.trips, coverage: entry.coverage };
  // The device copy holds the whole history. A complete period read refreshes the copy's trips of that period (the
  // rest of the copy stays as it was); an operation read never writes it.
  if (entry.narrow) {
    // The exact period (not the query range, which has a margin): a copy trip inside it is surely inside the read.
    const window = Array.isArray(entry.narrow.jobIds) || !normalizeMetricWindow(entry.narrow.metricWindow) ? null : entry.narrow.metricWindow;
    if (!window || entry.coverage !== "complete") return;
    const persisted = readTripHistoryCache(entry.scope);
    const outside = filterTombstonedTrips(persisted?.trips || [])
      .filter((trip) => { const ms = tripMetricMs(trip); return !(ms >= window.startMs && ms < window.endMs); });
    // A copy that held everything still does (the period's trips were replaced by the complete period read).
    writeTripHistoryCache(entry.scope, [...entry.trips, ...outside], (trip) => tripMetricMs(trip) || 0, { complete: persisted?.complete === true });
    return;
  }
  writeTripHistoryCache(entry.scope, entry.trips, (trip) => {
    try {
      return getTripMetricDate(trip).getTime();
    } catch {
      return 0;
    }
  }, { complete: entry.coverage === "complete" && entry.optimisticTrips.size === 0 });
}

function notify(entry: TripHistoryCacheEntry) {
  // One Firestore response emits coverage -> rows -> coverage synchronously.
  // Publish the resulting snapshot once, avoiding a visible refresh between them.
  if (entry.notifyQueued) return;
  entry.notifyQueued = true;
  queueMicrotask(() => {
    entry.notifyQueued = false;
    entry.listeners.forEach((listener) => listener());
  });
}

function ensureTeardownListener() {
  if (teardownListenerAttached || typeof window === "undefined") return;
  teardownListenerAttached = true;
  window.addEventListener("nvu-offline-trip-status", (rawEvent) => {
    const detail = (rawEvent as CustomEvent<any>).detail || {};
    const id = String(detail.id || "").trim();
    if (!id) return;
    for (const entry of tripHistoryCache.values()) {
      const trip = entry.optimisticTrips.get(id);
      if (!trip) continue;
      entry.optimisticTrips.set(id, {
        ...trip,
        offlineSyncStatus: String(detail.offlineSyncStatus || trip.offlineSyncStatus || "awaiting_connection"),
        offlineSyncError: String(detail.errorMessage || ""),
      });
      entry.trips = mergeRemoteAndOptimistic(entry.remoteTrips, entry.optimisticTrips);
      writeVisibleCache(entry);
      notify(entry);
    }
  });
  onAuthTeardown(() => {
    for (const entry of tripHistoryCache.values()) {
      if (entry.releaseTimer) clearTimeout(entry.releaseTimer);
      if (entry.retryTimer) clearTimeout(entry.retryTimer);
      entry.releaseTimer = null;
      entry.retryTimer = null;
      entry.retryAttempt = 0;
      try {
        entry.unsubscribe?.();
      } catch {
        // Cleanup must never abort logout.
      }
      entry.unsubscribe = null;
      entry.remoteTrips = [];
      entry.optimisticTrips.clear();
      entry.trips = [];
      entry.loading = false;
      entry.refreshing = false;
      entry.error = null;
      entry.coverage = "unknown";
      entry.readCoverage = null;
      entry.subscriptionGeneration += 1;
      notify(entry);
      entry.listeners.clear();
    }
    tripHistoryCache.clear();
  });
}

function scheduleEntryRelease(entry: TripHistoryCacheEntry) {
  if (isAuthTeardownActive()) return;
  if (entry.releaseTimer) clearTimeout(entry.releaseTimer);

  entry.releaseTimer = setTimeout(() => {
    entry.releaseTimer = null;
    releaseEntryNow(entry);
  }, entry.narrow ? CACHE_RELEASE_DELAY_MS : WHOLE_SCOPE_RELEASE_DELAY_MS);
}

function releaseEntryNow(entry: TripHistoryCacheEntry) {
  if (entry.listeners.size > 0) return;

  try {
    entry.unsubscribe?.();
  } catch {
    // Cleanup is best-effort.
  }
  entry.unsubscribe = null;
  if (entry.retryTimer) clearTimeout(entry.retryTimer);
  entry.retryTimer = null;
  entry.retryAttempt = 0;
  entry.subscriptionGeneration += 1;
  // Release network work, retain a bounded last snapshot for instant Back.
  const idle = [...tripHistoryCache.values()].filter(item => !item.listeners.size && !item.unsubscribe && !item.optimisticTrips.size);
  for (const item of idle.slice(0, Math.max(0, idle.length - 6))) tripHistoryCache.delete(item.key);
}

function scheduleHistoryRetry(entry: TripHistoryCacheEntry) {
  if (isAuthTeardownActive() || entry.retryTimer) return;

  const delay = Math.min(RETRY_MAX_DELAY_MS, 1_000 * 2 ** entry.retryAttempt);
  entry.retryAttempt += 1;
  entry.retryTimer = setTimeout(() => {
    entry.retryTimer = null;
    if (
      isAuthTeardownActive() ||
      entry.listeners.size === 0 ||
      tripHistoryCache.get(entry.key) !== entry
    ) {
      return;
    }
    try {
      entry.unsubscribe?.();
    } catch {
      // Cleanup is best-effort before retry.
    }
    entry.unsubscribe = null;
    entry.loading = !entry.historyReady;
    entry.refreshing = entry.trips.length > 0;
    subscribeEntry(entry);
  }, delay);
}

/** Leitura por período (não por operação). */
function isWindowEntry(entry: TripHistoryCacheEntry): boolean {
  return Boolean(entry.narrow && !Array.isArray(entry.narrow.jobIds) && normalizeMetricWindow(entry.narrow.metricWindow));
}

/**
 * B169: a leitura inteira da empresa aberta, confirmada pelo servidor e sem erro. Ela já traz todas as viagens de
 * qualquer período: uma leitura por período (Central, Atividade, Relatórios) passa a ser um recorte dela, sem escuta
 * própria. No laboratório, com a leitura inteira aberta (Perfil da empresa), as leituras por período baixavam e o
 * Firebase processava de novo ~1.450 viagens que já tinham chegado, e cada viagem nova era processada 2–3 vezes.
 */
function completeWholeEntry(entry: TripHistoryCacheEntry): TripHistoryCacheEntry | null {
  if (!isWindowEntry(entry)) return null;
  const whole = tripHistoryCache.get(entry.baseKey);
  return whole && whole !== entry && !whole.narrow && whole.unsubscribe && !whole.retryTimer && !whole.error &&
    whole.historyReady && whole.readCoverage?.status === "complete" ? whole : null;
}

/** A leitura inteira continua servindo: a mesma leitura aberta, sem erro e sem recomeçar (cobertura zerada). */
function wholeStillServes(entry: TripHistoryCacheEntry, whole: TripHistoryCacheEntry): boolean {
  return tripHistoryCache.get(entry.baseKey) === whole && Boolean(whole.unsubscribe) && !whole.retryTimer &&
    !whole.error && whole.readCoverage !== null;
}

/** A data de cada viagem (objeto imutável da leitura): os recortes de vários períodos não a recalculam. */
const metricMsByTrip = new WeakMap<object, number>();
function cachedTripMetricMs(trip: any): number {
  if (!trip || typeof trip !== "object") return tripMetricMs(trip);
  let ms = metricMsByTrip.get(trip);
  if (ms === undefined) { ms = tripMetricMs(trip); metricMsByTrip.set(trip, ms); }
  return ms;
}

/** Mesmo conteúdo (a leitura do período e a inteira entregam objetos diferentes para a mesma viagem). */
function sameTripContent(left: any, right: any): boolean {
  if (left === right) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  for (const key of keys) {
    const a = left[key], b = right[key];
    if (a === b) continue;
    if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
    try { if (JSON.stringify(a) !== JSON.stringify(b)) return false; } catch { return false; }
  }
  return true;
}

/** O que as telas mostram da cobertura: um relatório novo com o mesmo resumo não as redesenha. */
function coverageSignature(coverage: TripReadCoverage | null): string {
  if (!coverage) return "";
  return [coverage.status, coverage.fromCache, coverage.hasPendingWrites, coverage.failedSources, coverage.pendingLocalRows,
    coverage.rejectedRows, coverage.physicalRows, coverage.projectedRows, coverage.unverifiedProjectionRows].join("|");
}

/** O recorte do período: as viagens da leitura inteira dentro da janela da consulta (com a mesma margem). Devolve se mudou algo. */
function deriveFromWhole(entry: TripHistoryCacheEntry, whole: TripHistoryCacheEntry): boolean {
  const window = normalizeMetricWindow(entry.narrow!.metricWindow)!;
  const derived = entry.derived!;
  const before = getState(entry);
  if (derived.source !== whole.trips) {
    derived.source = whole.trips;
    // A viagem já exibida continua a mesma quando o conteúdo é igual: as telas do período não refazem as somas na troca.
    const shown = new Map<string, any>();
    for (const trip of entry.trips) { const id = getCanonicalTripId(trip); if (id) shown.set(id, trip); }
    const trips = whole.trips
      .filter((trip) => { const ms = cachedTripMetricMs(trip); return ms >= window.startMs && ms < window.endMs; })
      .map((trip) => { const before = shown.get(getCanonicalTripId(trip)); return before && sameTripContent(before, trip) ? before : trip; });
    if (!sameRows(trips, entry.trips)) entry.trips = trips;
  }
  entry.remoteTrips = entry.trips;
  // As viagens locais pendentes chegam pela leitura inteira (ela também as recebe); as que ela já reconciliou saem daqui.
  for (const identity of [...entry.optimisticTrips.keys()]) if (!whole.optimisticTrips.has(identity)) entry.optimisticTrips.delete(identity);
  entry.coverage = whole.coverage;
  if (coverageSignature(whole.readCoverage) !== coverageSignature(entry.readCoverage)) entry.readCoverage = whole.readCoverage;
  entry.loading = false;
  entry.historyReady = true;
  entry.refreshing = whole.refreshing;
  entry.error = null;
  const after = getState(entry);
  return (Object.keys(after) as Array<keyof TripHistoryState>).some((key) => after[key] !== before[key]);
}

function serveFromWhole(entry: TripHistoryCacheEntry, whole: TripHistoryCacheEntry): void {
  const generation = ++entry.subscriptionGeneration;
  let attached = true;
  const detach = () => {
    if (!attached) return;
    attached = false;
    whole.listeners.delete(onWhole);
    // Sem outro leitor, a leitura inteira segue a regra normal de liberação.
    if (whole.listeners.size === 0) scheduleEntryRelease(whole);
  };
  const onWhole = () => {
    if (entry.subscriptionGeneration !== generation || tripHistoryCache.get(entry.key) !== entry) { detach(); return; }
    if (wholeStillServes(entry, whole)) {
      if (deriveFromWhole(entry, whole)) notify(entry);
      return;
    }
    // A leitura inteira fechou, falhou ou recomeçou: o período volta a ter a sua própria leitura (a lista atual fica
    // na tela até ela responder).
    detach();
    entry.derived = null;
    entry.unsubscribe = null;
    subscribeEntry(entry);
  };
  // Leitor da leitura inteira: enquanto o recorte for usado, ela não é liberada.
  if (whole.releaseTimer) { clearTimeout(whole.releaseTimer); whole.releaseTimer = null; }
  whole.listeners.add(onWhole);
  entry.derived = { whole, source: null };
  entry.unsubscribe = () => { detach(); entry.derived = null; };
  deriveFromWhole(entry, whole);
  notify(entry);
}

/** B169: a leitura inteira acabou de se confirmar: as leituras por período abertas da mesma empresa viram recortes dela. */
function adoptWindowReads(whole: TripHistoryCacheEntry): void {
  for (const entry of [...tripHistoryCache.values()]) {
    if (entry.baseKey !== whole.baseKey || entry.derived || !entry.unsubscribe || completeWholeEntry(entry) !== whole) continue;
    try { entry.unsubscribe(); } catch { /* best-effort */ }
    entry.unsubscribe = null;
    if (entry.retryTimer) clearTimeout(entry.retryTimer);
    entry.retryTimer = null;
    entry.retryAttempt = 0;
    serveFromWhole(entry, whole);
  }
}

function subscribeEntry(entry: TripHistoryCacheEntry) {
  if (isAuthTeardownActive() || entry.unsubscribe) return;
  const whole = completeWholeEntry(entry);
  if (whole) { serveFromWhole(entry, whole); return; }
  // Com a cópia local já na tela, as escutas da empresa inteira (companyId e empresaId, sem limite) esperam a primeira
  // tela da abertura. Sem cópia local a escuta abre na hora.
  if (!isBootSettled() && entry.historyReady && entry.subscriptionGeneration === 0) {
    let cancelDeferred: (() => void) | null = null;
    const pending = () => { cancelDeferred?.(); cancelDeferred = null; };
    entry.unsubscribe = pending;
    cancelDeferred = afterBootSettled("company-trips", () => {
      cancelDeferred = null;
      if (entry.unsubscribe !== pending) return;
      entry.unsubscribe = null;
      if (isAuthTeardownActive() || tripHistoryCache.get(entry.key) !== entry) return;
      subscribeEntry(entry);
    });
    return;
  }
  const generation = ++entry.subscriptionGeneration;
  const isCurrent = () => !isAuthTeardownActive() &&
    tripHistoryCache.get(entry.key) === entry && generation === entry.subscriptionGeneration;
  entry.coverage = "unknown";
  entry.readCoverage = null;
  entry.loading = !entry.historyReady;
  entry.refreshing = entry.trips.length > 0;
  notify(entry);

  try {
    const stop = CanonicalTripQueryService.listenCompanyTrips(
      entry.scope.companyId,
      (trips) => {
        if (!isCurrent()) return;
        const remoteTrips = filterTombstonedTrips(trips);
        if (!sameRows(remoteTrips, entry.remoteTrips)) entry.remoteTrips = remoteTrips;
        // Wait for all aliases before replacing a usable snapshot. The first
        // alias can be empty or contain only a fraction of the previous rows.
        if (entry.historyReady && entry.coverage !== "complete") return;
        mergeRemoteIfChanged(entry);
        entry.historyReady ||= entry.trips.length > 0 || entry.coverage === "complete";
        entry.loading = !entry.historyReady;
        entry.refreshing = entry.coverage !== "complete";
        writeVisibleCacheIfChanged(entry);
        notify(entry);
      },
      (error) => {
        if (!isCurrent()) return;
        console.warn("Error fetching trip history:", error);
        // Keep successful aliases alive until the scheduled retry replaces this
        // generation. An error in one source must not discard another response.
        entry.error = error;
        entry.coverage = "partial";
        entry.trips = mergeRemoteAndOptimistic([...entry.trips, ...entry.remoteTrips], entry.optimisticTrips);
        entry.historyReady ||= entry.trips.length > 0;
        entry.loading = !entry.historyReady;
        entry.refreshing = entry.trips.length > 0;
        notify(entry);
        scheduleHistoryRetry(entry);
      },
      (coverage) => {
        if (!isCurrent()) return;
        entry.readCoverage = coverage;
        entry.coverage = coverage.projectionMode === "scoped-history" ? coverage.status
          : coverage.status === "complete" && entry.optimisticTrips.size > 0 ? "partial" : coverage.status;
        entry.loading = !entry.historyReady;
        entry.refreshing = entry.coverage !== "complete";
        if (coverage.status === "complete") {
          mergeRemoteIfChanged(entry);
          entry.historyReady = true;
          entry.loading = false;
          entry.error = null;
          entry.retryAttempt = 0;
          if (entry.retryTimer) clearTimeout(entry.retryTimer);
          entry.retryTimer = null;
          writeVisibleCacheIfChanged(entry);
          // Fora do retorno do Firestore (as escutas dos períodos não são fechadas dentro da resposta de outra).
          if (!entry.narrow) setTimeout(() => { if (isCurrent() && entry.readCoverage?.status === "complete") adoptWindowReads(entry); }, 0);
        }
        notify(entry);
      },
      entry.diagnosticOwnerDriverIds,
      entry.narrow || {},
    );
    if (!isCurrent()) stop();
    else entry.unsubscribe = stop;
  } catch (error) {
    if (isAuthTeardownActive()) return;
    console.warn("Error subscribing to trip history:", error);
    entry.error = error;
    entry.coverage = "partial";
    entry.loading = !entry.historyReady;
    entry.refreshing = entry.trips.length > 0;
    notify(entry);
    scheduleHistoryRetry(entry);
  }
}

function ensureEntry(
  scope: TripHistoryCacheScope,
  diagnosticOwnerDriverIds?: string[],
  narrow?: TripHistoryNarrowing,
  subscribe = true,
): TripHistoryCacheEntry {
  ensureTeardownListener();
  const baseKey = scopeKey(scope);
  const narrowKey = narrowingKey(narrow);
  const key = `${baseKey}${narrowKey}`;
  const existing = tripHistoryCache.get(key);
  if (existing) {
    if (existing.releaseTimer) {
      clearTimeout(existing.releaseTimer);
      existing.releaseTimer = null;
    }
    if (diagnosticOwnerDriverIds) {
      const nextOwners = [...new Set(diagnosticOwnerDriverIds.map((id) => String(id || "").trim()).filter(Boolean))].sort();
      // Diagnostic aliases do not change the Firestore query or authorization.
      // Keep its array identity so the existing adapter sees additions without
      // restarting both company queries when another history consumer mounts.
      for (const owner of nextOwners) if (!existing.diagnosticOwnerDriverIds.includes(owner)) existing.diagnosticOwnerDriverIds.push(owner);
    }
    if (subscribe && !existing.unsubscribe && !existing.retryTimer) subscribeEntry(existing);
    return existing;
  }

  // A period read starts from what the device has (windowSeedState); an operation read starts from nothing (its screen
  // shows its own last complete snapshot meanwhile); the whole-company read starts from the device copy, as before.
  const initial = narrowKey ? (windowSeedState(scope, narrow) ?? { ...EMPTY_STATE, loading: true, refreshing: true }) : getInitialState(scope);
  const entry: TripHistoryCacheEntry = {
    key,
    baseKey,
    narrow: narrowKey ? { ...narrow } : null,
    scope,
    diagnosticOwnerDriverIds: [...new Set((diagnosticOwnerDriverIds || []).map((id) => String(id || "").trim()).filter(Boolean))].sort(),
    remoteTrips: initial.trips,
    optimisticTrips: new Map(),
    trips: initial.trips,
    loading: initial.loading,
    refreshing: initial.refreshing,
    error: initial.error,
    coverage: initial.coverage,
    readCoverage: initial.readCoverage,
    historyReady: initial.historyReady,
    listeners: new Set(),
    unsubscribe: null,
    releaseTimer: null,
    retryTimer: null,
    retryAttempt: 0,
    subscriptionGeneration: 0,
  };
  tripHistoryCache.set(key, entry);
  // Outra empresa (troca de empresa ativa): o histórico inteiro da anterior, sem leitor, não fica aberto por 30 min.
  if (!narrowKey) {
    for (const item of tripHistoryCache.values()) {
      if (item === entry || item.narrow || item.baseKey === baseKey || item.listeners.size || !item.releaseTimer) continue;
      clearTimeout(item.releaseTimer);
      item.releaseTimer = null;
      releaseEntryNow(item);
    }
  }
  if (subscribe) subscribeEntry(entry);
  return entry;
}

/** Every live entry of one company scope: the whole history and its narrowed reads. */
function entriesOfScope(scope: TripHistoryCacheScope): TripHistoryCacheEntry[] {
  const baseKey = scopeKey(scope);
  return baseKey ? [...tripHistoryCache.values()].filter((entry) => entry.baseKey === baseKey) : [];
}

function getState(entry: TripHistoryCacheEntry): TripHistoryState {
  return {
    trips: entry.trips,
    loading: entry.loading,
    refreshing: entry.refreshing,
    error: entry.error,
    coverage: entry.coverage,
    readCoverage: entry.readCoverage,
    historyReady: entry.historyReady,
  };
}

type HookState = {
  scopeKey: string;
  value: TripHistoryState;
};

/**
 * Publishes a server-created trip into the single local history store before
 * the Firestore listener echoes it back. The event is keyed by the Firestore
 * document id, so reconciliation removes the optimistic copy exactly once.
 */
export function publishTripHistoryOptimistically(
  scope: TripHistoryCacheScope,
  trip: any,
): void {
  if (isAuthTeardownActive()) return;
  const identity = tripIdentity(trip);
  if (!identity || !scope.userId || !scope.companyId || isTripTombstoned(identity)) return;

  // Every read of the company (whole, by period, by operation) shows it at once. Without any read open, the whole
  // entry keeps it without opening a listener: the next screen that needs the history opens it.
  const entries = entriesOfScope(scope);
  if (!entries.some((entry) => !entry.narrow)) entries.push(ensureEntry(scope, undefined, undefined, false));
  for (const entry of entries) {
    entry.optimisticTrips.set(identity, trip);
    entry.trips = mergeRemoteAndOptimistic(entry.remoteTrips, entry.optimisticTrips);
    entry.loading = false;
    entry.historyReady = true;
    entry.refreshing = true;
    entry.coverage = "partial";
    writeVisibleCache(entry);
    notify(entry);
  }
}

export function updateTripHistoryOptimistically(
  scope: TripHistoryCacheScope,
  tripId: string,
  patch: Record<string, unknown>,
): void {
  const normalizedId = String(tripId || "").trim();
  if (!normalizedId) return;
  const applyPatch = (trip: any) =>
    tripIdentity(trip) === normalizedId ? { ...trip, ...patch } : trip;
  for (const entry of entriesOfScope(scope)) {
    entry.remoteTrips = entry.remoteTrips.map(applyPatch);
    entry.trips = entry.trips.map(applyPatch);
    writeVisibleCache(entry);
    notify(entry);
  }
}

export function removeTripHistoryOptimistically(
  scope: TripHistoryCacheScope,
  tripId: string,
): void {
  const normalizedId = String(tripId || "").trim();
  if (!normalizedId) return;
  for (const entry of entriesOfScope(scope)) {
    entry.remoteTrips = entry.remoteTrips.filter((trip) => tripIdentity(trip) !== normalizedId);
    entry.optimisticTrips.delete(normalizedId);
    entry.trips = mergeRemoteAndOptimistic(entry.remoteTrips, entry.optimisticTrips);
    entry.refreshing = entry.coverage !== "complete";
    writeVisibleCache(entry);
    notify(entry);
  }
}

export function useTripHistory(
  companyId: string | null | undefined,
  options: { enabled?: boolean; userId?: string | null; diagnosticOwnerDriverIds?: string[]; companyView?: boolean } & TripHistoryNarrowing = {},
) {
  ensureTeardownListener();
  // A page pre-rendered out of sight (RetainedWorkspaceOutlet) shows the device copy and opens its read only when it
  // is shown: at launch only what is on screen reads trips. A read already open stays open when its page is hidden.
  const pageHidden = useContext(WorkspacePageHiddenContext);
  const narrow: TripHistoryNarrowing | undefined = Array.isArray(options.jobIds) ? { jobIds: options.jobIds }
    : options.metricWindow ? { metricWindow: options.metricWindow } : undefined;
  const narrowKey = narrowingKey(narrow);
  // No open operation: nothing to read (an operation read with no ids is not a scope).
  const noOperations = Array.isArray(options.jobIds) && narrowKey === "#jobs:";
  const enabled = options.enabled !== false && !noOperations;
  const userId = String(options.userId || "").trim();
  const normalizedCompanyId = String(companyId || "").trim();
  const diagnosticOwnerDriverIds = [...new Set((options.diagnosticOwnerDriverIds || []).map((id) => String(id || "").trim()).filter(Boolean))].sort();
  const diagnosticOwnerKey = diagnosticOwnerDriverIds.join("|");
  const scope = enabled && userId && normalizedCompanyId
    ? { userId, companyId: normalizedCompanyId }
    : null;
  const normalizedScopeKey = scope ? `${scopeKey(scope)}${narrowKey}` : "";
  const initialStateFor = (): TripHistoryState => noOperations ? NO_OPERATIONS_STATE
    : narrowKey ? (tripHistoryCache.get(normalizedScopeKey) ? getState(tripHistoryCache.get(normalizedScopeKey)!)
      : scope && windowSeedState(scope, narrow) || { ...EMPTY_STATE, loading: true, refreshing: true })
      : getInitialState(scope);
  const [state, setState] = useState<HookState>(() => ({
    scopeKey: normalizedScopeKey,
    value: initialStateFor(),
  }));

  useLayoutEffect(() => {
    if (!scope || isAuthTeardownActive()) {
      setState({ scopeKey: "", value: EMPTY_STATE });
      return;
    }

    const entry = ensureEntry(scope, diagnosticOwnerDriverIds, narrow, !pageHidden);
    const updateState = () => {
      const value = getState(entry);
      setState(previous => previous.scopeKey === entry.key && Object.keys(value).every(key => previous.value[key as keyof TripHistoryState] === value[key as keyof TripHistoryState])
        ? previous : { scopeKey: entry.key, value });
    };

    entry.listeners.add(updateState);
    if (!entry.unsubscribe && !entry.retryTimer) subscribeEntry(entry);
    updateState();

    return () => {
      entry.listeners.delete(updateState);
      if (entry.listeners.size === 0) scheduleEntryRelease(entry);
    };
  }, [normalizedCompanyId, normalizedScopeKey, scope?.userId, diagnosticOwnerKey, pageHidden]);

  const currentState = noOperations ? NO_OPERATIONS_STATE : state.scopeKey === normalizedScopeKey
    ? state.value
    : initialStateFor();
  // A narrowed read whose ids or period changed (an operation opened or closed, another period) keeps showing the
  // previous narrowed result, marked as refreshing, until the new one has data: cards do not drop to zero meanwhile.
  const narrowKind = narrowKey.startsWith("#jobs:") ? "jobs" : narrowKey ? "window" : "";
  const narrowBase = scope ? `${scopeKey(scope)}|${narrowKind}` : "";
  const lastNarrowed = useRef<{ base: string; value: TripHistoryState } | null>(null);
  if (narrowKind && !noOperations && !currentState.loading) lastNarrowed.current = { base: narrowBase, value: currentState };
  const visibleState = narrowKind && currentState.loading && !currentState.trips.length && lastNarrowed.current?.base === narrowBase
    ? { ...lastNarrowed.current.value, loading: false, refreshing: true, historyReady: false, coverage: "partial" as TripReadCoverageStatus }
    : currentState;

  // Contratante: as viagens das operações executadas por parceiras também contam no histórico e nos resumos da empresa.
  const partnershipTrips = usePartnershipTrips(scope ? normalizedCompanyId : "");
  // Visão da empresa (Central, histórico, relatórios): viagens feitas em operação de parceria NÃO contam para a empresa prestadora (executora);
  // só aparecem no perfil do motorista e na empresa contratante (as do livro da parceria, acima). Perfil do motorista: tudo.
  const companyView = options.companyView === true;
  const ownTrips = useMemo(() => companyView ? visibleState.trips.filter(trip => !isPartnershipExecution(trip)) : visibleState.trips, [companyView, visibleState.trips]);
  const historicoTrips = useMemo(() => partnershipTrips.length ? sortTrips([...ownTrips, ...partnershipTrips]) : ownTrips, [ownTrips, partnershipTrips]);
  return {
    historicoTrips,
    loading: visibleState.loading,
    refreshing: visibleState.refreshing,
    error: visibleState.error,
    coverage: visibleState.coverage,
    readCoverage: visibleState.readCoverage,
    historyReady: visibleState.historyReady,
  };
}
