import type { QueueCatalog } from "../../../functions/src/operationalQueueModel";
import { kinds, ordered, type FleetRule, type Target, type Transport, type Work } from "../../../functions/src/intelligenceModel";

/** Rascunho da missão. Fica no aparelho (localStorage) para continuar depois; `v: 2` marca o assistente de 5 etapas. */
export type Draft = {
  v?: 2;
  name: string;
  manual: boolean;
  targets: Target[];
  types: Transport[];
  fleet: Record<Transport, FleetRule>;
  audience: "all" | "selected" | "new";
  driverIds: string[];
  newcomers: boolean;
  repeat: boolean;
  operations: Work[];
  order: "alternate" | "group" | "manual";
  step: number;
};
export const STEPS = 5;
/** Limite de operações aceito pelo servidor em uma gravação. */
export const MAX_OPERATIONS = 450;

/** Onde cada etapa do assistente antigo (9 etapas) continua no novo: um rascunho salvo antes não se perde. */
const FROM_NINE = [1, 1, 2, 2, 4, 3, 3, 5, 5, 5];
export function readDraft(raw: string | null): Draft | null {
  try {
    const draft = JSON.parse(raw || "null") as Draft | null;
    if (!draft || !Array.isArray(draft.types) || !Array.isArray(draft.targets) || !draft.fleet) return null;
    if (draft.v === 2) return draft;
    return sequenced({ ...draft, v: 2, step: FROM_NINE[draft.step] || 1 });
  } catch {
    return null;
  }
}
export const chosenTargets = (draft: Draft) => draft.targets.filter((t) => draft.types.includes(t.kind));
/** Na última etapa a rota sempre existe: se as quantidades mudaram, é montada de novo na ordem escolhida. */
export function sequenced(draft: Draft): Draft {
  if (draft.step < STEPS || draft.operations.length) return draft;
  return { ...draft, operations: ordered(chosenTargets(draft), draft.order === "alternate") };
}
export function target(kind: Transport, item: string): Target {
  return {
    kind,
    item,
    count: 1,
    trips: kind === "carreta" ? 12 : kind === "truck" ? 6 : 8,
    days: kind === "carreta" ? 4 : kind === "truck" ? 2 : 3,
  };
}
export const pad = (v: number) => String(v).padStart(2, "0");
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((t) => t !== v) : [...list, v]);
export const move = <T,>(items: T[], i: number, d: number) => {
  const list = [...items];
  list.splice(i + d, 0, ...list.splice(i, 1));
  return list;
};

export function initial(cat: QueueCatalog, manual: boolean, bus: boolean): Draft {
  const queues = cat.settings.queues.filter((q) => q.mission && q.state !== "archived");
  const prev = queues.at(-1);
  let n = queues.length + 1;
  while (cat.folders.some((f) => f.name === "Missão " + pad(n))) n++;
  const fleet = {} as Draft["fleet"];
  for (const kind of kinds) {
    const rule = queues.slice().reverse().find((q) => q.mission?.fleet[kind])?.mission?.fleet[kind];
    fleet[kind] = {
      vehicles: rule
        ? rule.vehicles.filter((id) => cat.vehicles.some((v) => v.id === id))
        : cat.vehicles.length === 1 ? [cat.vehicles[0].id] : [],
      minimum: rule?.minimum || 0,
    };
  }
  return {
    v: 2,
    manual,
    step: 1,
    types: bus ? ["onibus"] : [],
    targets: bus ? [target("onibus", "Passageiros")] : [],
    fleet,
    name: "Missão " + pad(n),
    audience: prev?.audience === "selected" && !prev.driverIds.length ? "new" : prev?.audience || "all",
    driverIds: prev?.driverIds.filter((id) => cat.drivers.some((d) => d.id === id)) || [],
    newcomers: prev?.mission?.newcomers ?? true,
    repeat: !!cat.settings.plan?.repeat,
    order: manual ? "manual" : "alternate",
    operations: [],
  };
}
