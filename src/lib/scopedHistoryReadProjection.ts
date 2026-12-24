import type { CanonicalTrip } from "../domain/trip/CanonicalTrip";
import { TripRegistrationService } from "../application/trip/TripRegistrationService";
import { isTrustedServerConfirmedTrip } from "../../functions/src/isCanonicalConfirmedTrip";
import { getTripMetricAssessment } from "./tripMetricPolicy";
import { tripMatchesReadScope } from "./tripReadScope";
import { isTripTombstoned, tripTombstoneRevision } from "./tripTombstones";
import type { HistoryReadEvidence } from "./historyReadEvidence";
export type HistoryReadAssessment = {
  eligibleRows: number;
  excludedRows: number;
  deletedOrCanceledRows: number;
  missingDateRows: number;
  notCompletedRows: number;
  identityConflictRows: number;
  pendingWriteRows: number;
  locallyHiddenRows: number;
};
type ReadScope = { driverId?: string; companyId?: string; companyIds?: string[] };
const clean = (value: unknown) => String(value ?? "").trim();

export function normalizeHistoryReadDocument(
  physicalId: string, data: Record<string, unknown>,
  metadata: { fromCache: boolean; hasPendingWrites: boolean },
): CanonicalTrip {
  const id = clean(physicalId);
  if (!id) throw new Error("HISTORICAL_TRIP_PHYSICAL_ID_REQUIRED");
  // Projections supplied by document payloads cannot assert SDK provenance.
  const input = { ...data, id, physicalDocumentId: id, historyReadEvidence: undefined,
    historyLocalCommandOnly: undefined } as Partial<CanonicalTrip>;
  const live = Boolean(clean(input.jobId)) && isTrustedServerConfirmedTrip(input as Record<string, unknown>);
  const trip = live ? TripRegistrationService.register(input) : TripRegistrationService.registerHistoricalRead(input);
  return { ...trip, id, physicalDocumentId: id, historyReadEvidence: {
    version: 1, collection: "historico_viagens", physicalDocumentId: id,
    transport: metadata.hasPendingWrites ? "pending" : metadata.fromCache ? "cache" : "server",
  } satisfies HistoryReadEvidence };
}

export type NormalizedHistorySource = { rows: ReadonlyMap<string, CanonicalTrip>; rejected: ReadonlySet<string> };

/** Normalizes one query response. The returned rows are read-only: readers filter them, never mutate them. */
export function normalizeHistoryReadSource(
  documents: Array<{ id: string; data: Record<string, unknown>; hasPendingWrites?: boolean }>,
  metadata: { fromCache: boolean; hasPendingWrites: boolean },
): NormalizedHistorySource {
  const rows = new Map<string, CanonicalTrip>(), rejected = new Set<string>();
  for (const document of documents) {
    try { rows.set(document.id, normalizeHistoryReadDocument(document.id, document.data,
      { ...metadata, hasPendingWrites: document.hasPendingWrites ?? metadata.hasPendingWrites })); }
    catch { rejected.add(document.id); }
  }
  return { rows, rejected };
}

/** Os campos que tripMatchesReadScope lê. */
const scopeKey = (scope: ReadScope) => `${clean(scope.driverId)}|${clean(scope.companyId)}|${(scope.companyIds || []).map(clean).join(",")}`;

function hasIdentityConflict(trip: CanonicalTrip): boolean {
  return [[trip.companyId, trip.empresaId], [trip.driverId, trip.motoristaId]]
    .some(([a, b]) => clean(a) && clean(b) && clean(a) !== clean(b));
}

/**
 * One listener generation owns the exact union of its current query snapshots.
 * Replacing a source removes absent rows from this view without deleting a
 * command, writing an ACK, or mutating another reader's projection.
 */
export class ScopedHistoryReadProjection {
  private readonly sources = new Map<string, ReadonlyMap<string, CanonicalTrip>>();
  private readonly rejected = new Map<string, ReadonlySet<string>>();

  replaceSource(source: string, documents: Array<{ id: string; data: Record<string, unknown>; hasPendingWrites?: boolean }>,
    metadata: { fromCache: boolean; hasPendingWrites: boolean }): number {
    return this.replaceNormalizedSource(source, normalizeHistoryReadSource(documents, metadata));
  }

  /**
   * Same as replaceSource, with rows already normalized once for this query response. Several readers of the same
   * Firestore query share one normalization; each reader still owns its own union of sources.
   */
  replaceNormalizedSource(source: string, normalized: NormalizedHistorySource): number {
    // A mesma resposta já guardada (só os metadados da consulta mudaram): a união continua a mesma.
    if (this.sources.get(source) === normalized.rows && this.rejected.get(source) === normalized.rejected) return normalized.rejected.size;
    this.sources.set(source, normalized.rows);
    this.rejected.set(source, normalized.rejected);
    this.unionCache = null;
    return normalized.rejected.size;
  }

  /** The union depends only on the stored sources; list/assess still apply scope and tombstones on every call. */
  private unionCache: CanonicalTrip[] | null = null;

  private union(): CanonicalTrip[] {
    if (!this.unionCache) this.unionCache = this.computeUnion();
    return this.unionCache;
  }

  private computeUnion(): CanonicalTrip[] {
    const rows = new Map<string, CanonicalTrip>();
    const revision = (trip: CanonicalTrip) => Number(trip.syncVersion || 0) * 1e12 +
      (Date.parse(String(trip.updatedAt || trip.clientUpdatedAt || trip.createdAt || "")) || 0);
    for (const source of this.sources.values()) for (const [id, trip] of source) {
      const previous = rows.get(id);
      if (!previous || revision(trip) > revision(previous) ||
        (revision(trip) === revision(previous) && (trip.deleted === true ||
          (previous.historyReadEvidence as HistoryReadEvidence)?.transport !== "server"))) rows.set(id, trip);
    }
    return [...rows.values()];
  }

  /**
   * B159: list e assess dependem só da união guardada, do escopo e das marcas de exclusão. Cada bloco do histórico que
   * chega ao repositório faz todos os leitores reavaliarem a cobertura; sem mudança nessas três coisas o resultado é o
   * mesmo, então é reaproveitado em vez de percorrer de novo todas as viagens (no aparelho, milhares por bloco).
   */
  private listMemo: { union: CanonicalTrip[]; scope: string; tombstones: number; rows: CanonicalTrip[] } | null = null;
  private assessMemo: { union: CanonicalTrip[]; scope: string; tombstones: number; result: HistoryReadAssessment } | null = null;

  list(scope: ReadScope): CanonicalTrip[] {
    const union = this.union(), key = scopeKey(scope), tombstones = tripTombstoneRevision();
    const memo = this.listMemo;
    // Uma cópia a cada chamada (como antes, cada leitor recebe a sua lista): só a filtragem é reaproveitada.
    if (memo && memo.union === union && memo.scope === key && memo.tombstones === tombstones) return memo.rows.slice();
    const rows = union.filter(trip => tripMatchesReadScope(trip, scope) && !hasIdentityConflict(trip) &&
      !isTripTombstoned(clean(trip.physicalDocumentId)) && trip.deleted !== true && trip.softDeleted !== true);
    this.listMemo = { union, scope: key, tombstones, rows };
    return rows.slice();
  }

  assess(scope: ReadScope): HistoryReadAssessment {
    const union = this.union(), key = scopeKey(scope), tombstones = tripTombstoneRevision();
    const memo = this.assessMemo;
    if (memo && memo.union === union && memo.scope === key && memo.tombstones === tombstones) return { ...memo.result };
    const result = this.computeAssessment(scope);
    this.assessMemo = { union, scope: key, tombstones, result };
    return { ...result };
  }

  private computeAssessment(scope: ReadScope): HistoryReadAssessment {
    const result: HistoryReadAssessment = { eligibleRows: 0, excludedRows: 0, deletedOrCanceledRows: 0,
      missingDateRows: 0, notCompletedRows: 0, identityConflictRows: 0, pendingWriteRows: 0, locallyHiddenRows: 0 };
    for (const trip of this.union()) {
      const assessment = getTripMetricAssessment(trip);
      let reason: keyof HistoryReadAssessment | undefined;
      if (!tripMatchesReadScope(trip, scope) || hasIdentityConflict(trip)) reason = "identityConflictRows";
      else if (assessment.deletedOrCanceled) reason = "deletedOrCanceledRows";
      else if (isTripTombstoned(clean(trip.physicalDocumentId))) reason = "locallyHiddenRows";
      else if ((trip.historyReadEvidence as HistoryReadEvidence).transport === "pending") reason = "pendingWriteRows";
      else if (!assessment.valid) reason = "missingDateRows";
      else if (!assessment.eligible) reason = "notCompletedRows";
      if (reason) { result.excludedRows++; result[reason]++; }
      else result.eligibleRows++;
    }
    return result;
  }

  getRejectedRows(): number { return new Set([...this.rejected.values()].flatMap(ids => [...ids])).size; }
}
