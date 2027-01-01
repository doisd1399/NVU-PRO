// Pure shared model: no Firebase, platform, storage, or clock dependency.
import type { Mission, Plan, Transport, TripReward, chooseModels } from "./intelligenceModel";
export type QueueAudience = "all" | "selected";
export type QueueState = "active" | "paused" | "archived";
export type OperationalQueue = {
  id: string;
  folderId: string;
  mission?: Mission;
  state: QueueState;
  audience: QueueAudience;
  driverIds: string[];
  orderIds: string[];
  /** Pix por viagem de uma fila montada na Central (a missão guarda o dela em mission.rewards). */
  rewards?: Record<string, TripReward>;
};
/** Pagamento por viagem das operações de uma fila, seja ela uma missão ou não. */
export const rewardsOf = (queue?: Pick<OperationalQueue, "mission" | "rewards">): Record<string, TripReward> => (queue?.mission ? queue.mission.rewards : queue?.rewards) || {};
export type VehicleOverride = { driverId: string; vehicleIds: string[] };
/** Sequência própria de um motorista: as filas e as operações dele, na ordem dele. O que ele não lista segue no fim, na ordem da empresa. */
export type DriverOrder = { driverId: string; queueIds: string[]; orderIds: string[] };
export type QueueSettings = {
  companyId: string;
  schemaVersion: 1;
  revision: number;
  queues: OperationalQueue[];
  plan?: Plan;
  vehicleIds: string[] | null;
  driverVehicles: VehicleOverride[];
  driverOrders?: DriverOrder[];
};
export type QueueContract = {
  id: string;
  companyId: string;
  name: string;
  intelligenceKind?: Transport;
  sequenceId?: string;
  sequenceOrder?: number;
  simulator?: string;
  totalDeliveries?: number;
  deadlineDays?: number;
  trailerId?: string | null;
  mode?: string;
  deliveries?: { id?: string; origin: string; destination: string }[];
  deleted?: boolean;
  status?: string;
};
export type QueueVehicle = {
  id: string;
  name: string;
  plate?: string;
  status?: string;
  deleted?: boolean;
  companyId?: string;
};
export type QueueItem = QueueContract & {
  missionReward?: import("./intelligenceModel").TripReward;
  queueId: string;
  folderName: string;
  position: number;
  state: "done" | "current" | "pending" | "review" | "unavailable";
  completionSource?: "canonical" | "legacy-ledger" | "manager-review";
  trailerName?: string;
  issue?: string;
};
export type QueueHeader = {
  id: string;
  name: string;
  state: QueueState;
  audience: QueueAudience;
  count: number;
  done: number;
  review: number;
};
export type QueueNext = {
  queueId: string;
  contractId: string;
  configRevision: number;
  previewToken: string;
};
export type DriverQueueView = {
  companyId: string;
  driverId: string;
  simulatorId: string;
  configRevision: number;
  viewToken: string;
  historyToken: string;
  reviewedAt?: string;
  generatedAt: string;
  queues: QueueHeader[];
  items: QueueItem[];
  vehicles: QueueVehicle[];
  next: QueueNext | null;
  currentJob: { id: string; contractId: string; status: string } | null;
  manualPendingIds: string[];
  lastVehicleId?: string;
  intelligence?: {cycle:number; kind?: Transport; missionName?: string; choice?: ReturnType<typeof chooseModels>; closed?:boolean};
  reason:
    | "running"
    | "manual_pending"
    | "review"
    | "vehicles_unconfigured"
    | "no_vehicles"
    | "no_queues"
    | "complete"
    | "ready";
};
export type QueueCatalog = {
  missionRewardsVersion?: 1;
  /** Pagamento por viagem também em filas da Central (missionReward) e em trabalhos avulsos (jobReward). */
  tripRewardsVersion?: 1;
  /** Ação missionEdit: repetição, novos aprovados e transportes de uma missão já criada. */
  missionEditVersion?: 1;
  /** Ação driverOrder (sequência própria de cada motorista) e missão sem nenhum motorista marcado. */
  driverOrderVersion?: 1;
  companyId: string;
  configRevision: number;
  viewToken: string;
  settings: QueueSettings;
  folders: { id: string; name: string; token: string }[];
  contracts: QueueContract[];
  vehicles: QueueVehicle[];
  trailers?: {id:string; name:string}[];
  drivers: { id: string; name: string }[];
};
export type QueuePage = {
  success: true;
  version: 1;
  companyId: string;
  kind: "driver" | "catalog";
  viewToken: string;
  totalItems: number;
  offset: number;
  nextOffset: number | null;
  view: Omit<DriverQueueView, "items"> | Omit<QueueCatalog, "contracts">;
  items: QueueItem[] | QueueContract[];
};

export const emptyQueueSettings = (companyId: string): QueueSettings => ({
  companyId,
  schemaVersion: 1,
  revision: 0,
  queues: [],
  vehicleIds: null,
  driverVehicles: [],
});
const rank = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : Number.MAX_SAFE_INTEGER;
export function compareQueueContracts(
  a: QueueContract,
  b: QueueContract,
): number {
  return (
    rank(a.sequenceOrder) - rank(b.sequenceOrder) ||
    String(a.name || "").localeCompare(String(b.name || ""), "pt-BR", {
      numeric: true,
      sensitivity: "base",
    }) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}
export function orderQueueContracts<T extends QueueContract>(
  items: T[],
  orderIds: string[] = [],
): T[] {
  const positions = new Map(orderIds.map((id, index) => [id, index]));
  return [...items].sort(
    (a, b) =>
      (positions.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
        (positions.get(b.id) ?? Number.MAX_SAFE_INTEGER) ||
      compareQueueContracts(a, b),
  );
}
/** Ordem estável: o que está em `order` vem primeiro, na ordem dela; o resto continua como estava. */
function listedFirst<T>(items: T[], idOf: (item: T) => string, order: string[]): T[] {
  const at = new Map(order.map((id, index) => [id, index]));
  return [...items].sort((a, b) => (at.get(idOf(a)) ?? order.length) - (at.get(idOf(b)) ?? order.length));
}
export const driverOrderOf = (settings: Pick<QueueSettings, "driverOrders">, driverId: string): DriverOrder | undefined =>
  settings.driverOrders?.find((row) => row.driverId === driverId);
/** As filas na sequência de um motorista; sem sequência própria, a da empresa. */
export const queuesForDriver = <T extends { id: string }>(queues: T[], own?: DriverOrder): T[] =>
  own ? listedFirst(queues, (q) => q.id, own.queueIds) : queues;
/** As operações de uma fila (já na ordem da empresa) na sequência de um motorista. */
export const contractsForDriver = <T extends { id: string }>(contracts: T[], own?: DriverOrder): T[] =>
  own ? listedFirst(contracts, (c) => c.id, own.orderIds) : contracts;
export function visibleVehicleIds(
  settings: QueueSettings,
  driverId: string,
): Set<string> {
  const defaults = new Set(settings.vehicleIds || []),
    override = settings.driverVehicles.find((row) => row.driverId === driverId);
  return override
    ? new Set(override.vehicleIds.filter((id) => defaults.has(id)))
    : defaults;
}
export function queueApplies(
  queue: OperationalQueue,
  driverId: string,
): boolean {
  return (
    queue.state !== "archived" &&
    (queue.audience === "all" || queue.driverIds.includes(driverId) || (!!queue.mission?.newcomers && !queue.mission.excluded.includes(driverId)))
  );
}
