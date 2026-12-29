import { fail, id, text, snapshot } from "./operationalCommandPolicy";
import {
  bodies,
  bodyLabel,
  kinds,
  labels,
  type Transport,
  type Mission, type TripReward, emptyReward,
} from "./intelligenceModel";
import type { QueueCatalog, OperationalQueue } from "./operationalQueueModel";
type Data = Record<string, any>;
type DB = FirebaseFirestore.Firestore;
export type Write = { ref: FirebaseFirestore.DocumentReference; data: Data };
// Only integer BRL cents are payable. The freight hint uses whole simulator units.
export function validatedReward(value: unknown): TripReward {
  if (value === undefined) return emptyReward;
  const p = value as TripReward;
  if (!p || typeof p.on !== "boolean" || !["Semanal", "Mensal"].includes(p.freq) ||
      !Number.isSafeInteger(p.cents) || p.cents < (p.on ? 1 : 0) || p.cents > 1_000_000 ||
      !Number.isSafeInteger(p.floor) || p.floor < 0 || p.floor > 999_999_999)
    return fail("invalid-argument","Confira o valor em centavos, a frequência e o frete sugerido.");
  return {on:p.on, cents:p.on ? p.cents : 0, freq:p.freq, floor:p.floor};
}
function positive(n: number) {
  if (!Number.isSafeInteger(n) || n < 1 || n > 9999)
    fail("invalid-argument", "Use valores inteiros entre 1 e 9999.");
  return n;
}
function name(value: unknown) {
  const n = text(value);
  if (!n || n.length > 80)
    fail("invalid-argument", "Informe um nome de até 80 caracteres.");
  return n;
}
function selection(values: unknown, available: { id: string }[]) {
  if (!Array.isArray(values))
    return fail("invalid-argument", "Seleção inválida.");
  const ids = [...new Set(values.map((v) => id(v, "Cadastro")))];
  if (ids.some((v) => !available.some((a) => a.id === v)))
    fail("failed-precondition", "O cadastro mudou. Atualize a seleção.");
  return ids;
}
export function createModel(
  db: DB,
  cat: QueueCatalog,
  input: Data,
  userId: string,
): Write {
  const trailer = input.asset === "trailer";
  if (!trailer && input.asset !== "vehicle")
    fail("invalid-argument", "Cadastro inválido.");
  const model = name(input.name);
  if (
    (trailer ? cat.trailers || [] : cat.vehicles).some(
      (m) => text(m.name).toLowerCase() === model.toLowerCase(),
    )
  )
    fail("already-exists", "Este modelo já existe.");
  return {
    ref: db.collection(trailer ? "reboques" : "veiculos").doc(),
    data: {
      companyId: cat.companyId,
      userId,
      name: model,
      status: "available",
      createdAt: new Date().toISOString(),
    },
  };
}
// All writes are staged until the enclosing transaction has checked readiness and revision.
export function createMission(
  db: DB,
  cat: QueueCatalog,
  input: Data,
  userId: string,
  simulator: string,
): Write[] {
  const { companyId, settings } = cat;
  const title = name(input.name);
  if (
    !Array.isArray(input.operations) ||
    !input.operations.length ||
    input.operations.length > 450
  )
    fail("invalid-argument", "A missão precisa ter de 1 a 450 operações.");
  const folder = db.collection("sequencias").doc(),
    createdAt = new Date().toISOString();
  const common = { companyId, userId, createdAt };
  const writes: Write[] = [
    { ref: folder, data: { ...common, name: title, scope: "operations" } },
  ];
  const rewards: Record<string,TripReward> = {};
  const fleet: Mission["fleet"] = {},
    orderIds: string[] = [];
  for (const [i, op] of input.operations.entries()) {
    const kind: Transport = op?.kind;
    if (!kinds.includes(kind))
      fail("invalid-argument", "Tipo de transporte inválido.");
    if (["wbds", "pbs"].includes(simulator) && kind !== "onibus")
      fail("invalid-argument", "Escolha Ônibus neste simulador.");
    if (!fleet[kind]) fleet[kind] = fleetRule(input, cat, kind);
    const trailer =
      kind === "carreta" ? cat.trailers?.find((t) => t.id === op.item) : null;
    const label =
      kind === "carreta"
        ? trailer?.name
        : kind === "truck" && bodies.includes(op.item)
          ? bodyLabel(op.item)
          : kind === "onibus" && op.item === "Passageiros"
            ? "Passageiros"
            : "";
    if (!label)
      fail("invalid-argument", "Confira o reboque ou modelo da operação.");
    const ref = db.collection("contratos").doc();
    const data = {
      ...common,
      name: labels[kind] + " · " + label,
      simulator,
      simulatorId: simulator,
      status: "active",
      mode: "simple",
      sequenceId: folder.id,
      sequenceOrder: i + 1,
      intelligenceKind: kind,
      totalDeliveries: positive(op.trips),
      deadlineDays: positive(op.days),
      trailerId: trailer?.id || null,
    };
    const pay=validatedReward(op.pay);
    if(pay.on || pay.floor) rewards[ref.id]=pay;
    snapshot(data, ref.id, companyId, simulator);
    writes.push({ ref, data });
    orderIds.push(ref.id);
  }
  const audience = input.audience;
  if (!["all", "selected"].includes(audience))
    fail("invalid-argument", "Escolha quem recebe a missão.");
  const driverIds =
    audience === "all" ? [] : selection(input.driverIds, cat.drivers);
  const newcomers = audience === "selected" && input.newcomers === true;
  if (audience === "selected" && !driverIds.length && !newcomers)
    fail("invalid-argument", "Escolha os motoristas.");
  const queue: OperationalQueue = {
    id: folder.id,
    folderId: folder.id,
    state: "active",
    audience,
    driverIds,
    orderIds,
    mission: {
      ...(Object.keys(rewards).length ? {rewards} : {}),
      fleet,
      newcomers,
      excluded: newcomers ? cat.drivers.map((d) => d.id) : [],
    },
  };
  settings.queues.push(queue);
  settings.plan = {
    repeat: input.repeat === true,
    decisions: settings.plan?.decisions || [],
  };
  return writes;
}

/** Edição de uma missão existente. Só muda o que veio no pedido; trabalhos em andamento e histórico não são tocados. */
export function editMission(cat: QueueCatalog, input: Data) {
  const { settings } = cat;
  const queue = settings.queues.find((q) => q.id === input.queueId && q.state !== "archived");
  if (!queue?.mission)
    return fail("failed-precondition", "Missão não encontrada.");
  if (input.audience !== undefined) {
    if (!["all", "selected"].includes(input.audience))
      fail("invalid-argument", "Escolha quem recebe a missão.");
    const all = input.audience === "all",
      driverIds = all ? [] : selection(input.driverIds, cat.drivers),
      newcomers = !all && input.newcomers === true;
    if (!all && !driverIds.length && !newcomers)
      fail("invalid-argument", "Escolha os motoristas.");
    // Quem já está na empresa e ficou de fora não é "novo aprovado": só recebe se for marcado.
    queue.mission.excluded = newcomers ? cat.drivers.map((d) => d.id) : [];
    queue.mission.newcomers = newcomers;
    queue.audience = input.audience;
    queue.driverIds = driverIds;
  }
  if (input.repeat !== undefined) {
    if (typeof input.repeat !== "boolean")
      fail("invalid-argument", "Escolha se a missão se repete.");
    settings.plan = { decisions: settings.plan?.decisions || [], repeat: input.repeat };
  }
  if (input.fleet !== undefined)
    for (const kind of kinds)
      if (input.fleet?.[kind]) queue.mission.fleet[kind] = fleetRule(input, cat, kind);
}

export function fleetRule(input: Data, cat: QueueCatalog, kind: Transport) {
  const rule = input.fleet?.[kind],
    vehicles = selection(rule?.vehicles, cat.vehicles);
  if (!vehicles.length)
    fail("failed-precondition", "Escolha os veículos de " + labels[kind] + ".");
  return {
    vehicles,
    minimum:
      vehicles.length > 1 && rule.minimum !== 0 ? positive(rule.minimum) : 0,
  };
}
