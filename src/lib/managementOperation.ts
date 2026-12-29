import type { ManagementOperation } from "../components/admin/management/ManagementOperationCard";
import { operationDateMs, resolveOperationContract } from "./operationResultSummary";
import { isTrailerlessSimulator } from "./resolveSimulator";
import { resolveVehiclePhotoOperationSimulatorId } from "./vehiclePhotoIdentity";
import { resolveSimulatorDisplayLabel } from "./simulatorOptions";
import { resolveDriverPhoto } from "./resolveDriverPhoto";
import { formatDriverName } from "./utils";
import { isDriverOutsideCompany } from "./seniorOperationSupport";
import { vehicleTypeOf } from "./vehicleType";
import { kindOfContract } from "./intelligenceBoard";

const dateFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });

/** Os cadastros da empresa já indexados: a mesma leitura serve a todos os trabalhos da lista. */
export type OperationCatalog = {
  company: any; companies: any[]; simulators: any[]; simulatorId: string; contracts: any[];
  user: (id: string) => any; vehicle: (id: string) => any; trailer: (id: string) => any; members: any[]; membersReady: boolean;
};

/** Um trabalho da empresa como as telas de gestão o mostram. Só lê o registro; `completed` vem de quem conta as viagens. */
export function managementOperationOf(job: any, c: OperationCatalog, completed: number, now: number): ManagementOperation {
  const contract = resolveOperationContract(job, c.contracts);
  const driver = c.user(job.driverId);
  const vehicle = c.vehicle(job.vehicleId);
  const showTrailer = job.intelligenceKind ? job.intelligenceKind === "carreta" : !isTrailerlessSimulator(contract || c.company, c.simulators as unknown[]);
  const trailer = c.trailer(job.trailerId || contract?.trailerId);
  const simulatorId = resolveVehiclePhotoOperationSimulatorId(job, c.company, "", c.simulators, c.companies, vehicle ? [vehicle] : []);
  const simulator = c.simulators.find(value => String(value.id) === String(simulatorId || c.simulatorId));
  const due = operationDateMs(job.dueAt || job.deadlineDate), diff = due - now;
  const required = Math.max(0, Number(contract?.totalDeliveries) || 0);
  const state = job.status === "completed" ? "done" : job.status === "cancelled" ? "closed" : job.status === "pending" ? "pending" : job.status === "awaiting_completion" ? "ready" : job.status === "delayed" || (due > 0 && diff < 0) ? "overdue" : "active";
  return {
    id: job.id, companyId: job.companyId, companyName: c.company?.companyName || "Empresa",
    driverId: job.driverId, driverName: formatDriverName(driver?.name || job.driverName || "Motorista"), driverPhoto: resolveDriverPhoto(driver),
    contractId: job.contractId, name: contract?.name || job.contractName || "Operação", missionName: job.missionName || "", vehicleId: job.vehicleId || job.vehicleSnapshot?.id || "",
    vehicleName: vehicle?.name || job.vehicleName || job.vehicleSnapshot?.name || "Veículo não confirmado",
    trailerName: trailer?.name || job.trailerName, vehiclePaint: vehicle?.paintCode, trailerPaint: trailer?.paintCode, showTrailer,
    simulatorId, simulatorLabel: resolveSimulatorDisplayLabel(simulator || { id: simulatorId || c.simulatorId }),
    completed, required, remaining: Math.max(0, required - completed), progress: required ? Math.min(100, Math.max(0, Math.round(completed / required * 100))) : 0,
    deadline: due ? dateFormat.format(new Date(due)) : "Não definido", deadlineTimestamp: due,
    timeRemaining: !due ? "Não definido" : diff <= 0 ? "Prazo vencido" : `${Math.floor(diff / 86400000)}d · ${Math.floor(diff / 3600000) % 24}h · ${Math.floor(diff / 60000) % 60}min`,
    nearDeadline: Boolean(due && diff <= 2 * 86400000), state, jobStatus: String(job.status || ""),
    transport: vehicleTypeOf(vehicle) || job.intelligenceKind || kindOfContract(contract as any) || undefined,
    driverOutsideCompany: isDriverOutsideCompany({ driverId: job.driverId, company: c.company, members: c.members, membersReady: c.membersReady }),
  };
}
