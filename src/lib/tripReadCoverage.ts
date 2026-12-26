export type TripReadCoverageStatus = "unknown" | "partial" | "complete";
export type TripReadSourceStatus = "waiting" | "cache" | "pending" | "server" | "failed";

/** Local read metadata, never backend validation or an atomic/global census. */
export type TripReadCoverage = {
  generation: number;
  status: TripReadCoverageStatus;
  scope: { driverId?: string; companyIds: string[]; authenticatedUserId: string };
  expectedSources: number;
  /** Fontes do alias legado `empresaId` negadas pelas regras (P1); a fonte canonica `companyId` cobre a empresa. */
  legacyAliasUnreadable?: number;
  /** Fontes do alias legado provadas redundantes por contagem no servidor: cobertas pela fonte canonica, sem escuta. */
  legacyAliasCovered?: number;
  /** Company read by period (metricAt): window used and how many company sources were read by period or whole. */
  /** Company read by operation (jobId in): how many operations and queries. */
  operationScope?: { jobIds: number; queries: number };
  metricWindow?: { startMs: number; endMs: number; windowedSources: number; fallbackSources: number };
  respondedSources: number;
  confirmedSources: number;
  failedSources: number;
  physicalRows: number;
  projectedRows: number;
  unverifiedProjectionRows: number;
  unobservedProjectionRows?: number;
  pendingLocalRows?: number;
  projectionMode?: "scoped-history";
  commandStorageAvailable?: boolean;
  historyAssessment?: import("./scopedHistoryReadProjection").HistoryReadAssessment;
  localSyncDiagnostic?: LocalTripSyncDiagnostic;
  rejectedRows: number;
  fromCache: boolean;
  hasPendingWrites: boolean;
  atomic: false;
  sources: Array<{
    field: "driverId" | "motoristaId" | "userId" | "criadoPor" | "companyId" | "empresaId";
    status: TripReadSourceStatus;
    rows: number;
    errorCode?: string;
    /** Campo escutado que contem esta fonte (B137 empresa; B152/B169 motorista). */
    coveredBy?: "companyId" | "driverId" | "motoristaId" | "userId" | "criadoPor";
  }>;
};

export type TripReadCoverageHandler = (coverage: TripReadCoverage) => void;
import type { LocalTripSyncDiagnostic } from "./localTripSyncDiagnostic";
