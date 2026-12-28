// Shared by the assistant, the queue reader and the authoritative start command.
export type Transport = "truck" | "carreta" | "onibus";
export type FleetRule = { vehicles: string[]; minimum: number };
export type TripReward = { on: boolean; cents: number; freq: "Semanal" | "Mensal"; floor: number };
export const emptyReward: TripReward = {on:false, cents:0, freq:"Semanal", floor:0};
export const rewardRate = (p?:TripReward) => p?.on ? p.cents : 0;
export type Mission = {
  rewards?: Record<string, TripReward>;
  fleet: Partial<Record<Transport, FleetRule>>;
  newcomers: boolean;
  excluded: string[];
};
export type DriverDecision = {
  driverId: string;
  cycle?: number;
  closed?: boolean;
  unlock?: Partial<Record<Transport, string>>;
};
export type Plan = { repeat: boolean; decisions: DriverDecision[] };
export const labels = { truck: "Truck", carreta: "Carreta", onibus: "Ônibus" };
/** Carrocerias do Truck. "Carga aberta" é o nome gravado nas missões desde o início; na tela ela se chama "Aberta". */
export const bodies = ["Baú", "Carga aberta", "Caçamba"];
export const bodyLabel = (body: string) => (body === "Carga aberta" ? "Aberta" : body);
export const kinds = Object.keys(labels) as Transport[];
export type Work = {
  pay?: TripReward;
  kind: Transport;
  item: string;
  trips: number;
  days: number;
};
export type Target = Work & { count: number; rules?: TripReward[] };
export function ordered(targets: Target[], alternate: boolean): Work[] {
  const rows = targets.map(({ count, rules, ...work }) =>
    Array.from({ length: count }, (_,i) => {
      const pay = rules?.[i] || work.pay;
      return pay ? {...work,pay} : {...work};
    }),
  );
  if (!alternate) return rows.flat();
  const groups = kinds.map((kind) =>
    rows.filter((row) => row[0]?.kind === kind),
  );
  const result: Work[] = [];
  const index = groups.map(() => 0);
  while (groups.some((g) => g.length))
    groups.forEach((g, i) => {
      if (!g.length) return;
      const j = index[i] % g.length;
      result.push(g[j].shift()!);
      if (!g[j].length) {
        g.splice(j, 1);
        index[i] = j;
      } else index[i] = j + 1;
    });
  return result;
}
type Job = Record<string, any>;
export function confirmed(job: Job) {
  return (
    job.status === "completed" &&
    job.operationStatusUpdatedByCanonicalGateway === true &&
    job.completionSource === "driver-explicit-confirmation" &&
    !!job.manualCompletionConfirmedAt
  );
}
export function chooseModels(
  rule: FleetRule,
  kind: Transport,
  history: Job[],
  models: string[],
  unlock?: string,
) {
  const allowed = rule.vehicles.filter((v) => models.includes(v));
  const done = history
    .filter((j) => confirmed(j) && j.intelligenceKind === kind)
    .sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
  const current = done[0]?.vehicleId;
  const streak = done.findIndex((j) => j.vehicleId !== current);
  const count = streak < 0 ? done.length : streak;
  const minimum = allowed.length > 1 ? rule.minimum : 0;
  const known = allowed.includes(current);
  const locked = known && count < minimum && unlock !== done[0]?.id;
  return {
    ids: locked ? [current] : allowed,
    current: known ? current : "",
    count: known ? count : 0,
    minimum,
    locked,
    lastJob: done[0]?.id || "",
  };
}
export function planCycle(
  ids: string[],
  jobs: Job[],
  done: Set<string>,
  repeat: boolean,
  decision?: DriverDecision,
) {
  const complete = jobs.filter((j) => confirmed(j) && j.intelligenceCycle);
  let cycle = Math.max(1, decision?.cycle || 1);
  for (const j of complete) cycle = Math.max(cycle, j.intelligenceCycle);
  const finished =
    cycle === 1
      ? new Set(done)
      : new Set<string>(
          complete
            .filter((j) => j.intelligenceCycle === cycle)
            .map((j) => j.contractId),
        );
  if (repeat && ids.length && ids.every((id) => finished.has(id)))
    return { cycle: cycle + 1, finished: new Set<string>() };
  return { cycle, finished };
}
