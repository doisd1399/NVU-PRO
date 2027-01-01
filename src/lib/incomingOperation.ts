import type { DriverQueueView, QueueVehicle } from "../../functions/src/operationalQueueModel";
import { labels, type Transport } from "../../functions/src/intelligenceModel";
import { kindOfContract } from "./intelligenceBoard";
import { driverQueuePresentation } from "./driverQueuePresentation";

export type IncomingOperation = {
  /** muda quando é outra operação ou outra autorização do servidor */ key: string; mission: string; position: number; name: string; kind?: Transport; trips: number; days: number;
  /** centavos por viagem confirmada */ pay: number; detailed: boolean; vehicles: QueueVehicle[]; /** o de antes, quando continua liberado */ vehicleId: string; locked: boolean;
};
export type Incoming = { state: "checking" } | ({ state: "ready"; count: number; start: (vehicleId: string) => Promise<void> } & IncomingOperation);

/**
 * O que a tela da operação finalizada mostra da fila: a próxima já autorizada, "checking" enquanto o servidor ainda não considerou a
 * finalização, ou nada (sem fila, sem próxima, sem conexão): aí o pedido manual continua como sempre foi.
 */
export function incomingFrom(view: DriverQueueView | null | undefined, now: { finishedJobId: string; fresh: boolean; offline: boolean; offlineAvailable: boolean; failed: boolean; pending: boolean }): IncomingOperation | "checking" | undefined {
  if (!view?.queues.some((q) => q.state === "active" && q.count > 0)) return undefined;
  const ready = view.reason === "ready" && !!view.next, old = !!view.currentJob && view.currentJob.id === now.finishedJobId;
  if (now.offline ? !(ready && now.offlineAvailable) : !now.fresh || old || now.pending) return now.offline || now.failed ? undefined : "checking";
  const next = ready ? driverQueuePresentation(view).next : null;
  if (!next || !view.vehicles.length) return undefined;
  const kind = kindOfContract(next), label = kind ? `${labels[kind]} · ` : "", name = next.name || "Operação";
  return { key: view.next!.previewToken, mission: next.folderName || "Fila operacional", position: next.position + 1, name: label && name.startsWith(label) ? name.slice(label.length) : name, kind,
    trips: next.totalDeliveries || 0, days: next.deadlineDays || 0, pay: next.missionReward?.on ? next.missionReward.cents : 0, detailed: next.mode === "detailed", vehicles: view.vehicles,
    vehicleId: view.vehicles.find((v) => v.id === view.lastVehicleId)?.id || (view.vehicles.length === 1 ? view.vehicles[0].id : ""), locked: !!view.intelligence?.choice?.locked };
}
