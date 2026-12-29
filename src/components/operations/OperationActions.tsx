import React, { Suspense, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useOperationalStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { useNetworkOnline } from "../../hooks/useNetworkOnline";
import { selectCanonicalOperationTrips } from "../../lib/currentOperation";
import { countFleetAssetUsage } from "../../lib/fleetUsage";
import { applySimulatorCurrencyContext, normalizeTrip } from "../../lib/metricsEngine";
import AssignJobAssetPicker from "../admin/AssignJobAssetPicker";
import { ManagementDialog } from "../admin/management/ManagementDialog";
import type { ManagementOperation } from "../admin/management/ManagementOperationCard";
import { NightSheets } from "../common/nightSheets";

// O histórico completo (editar, fotos, filtros) só é lido quando alguém abre as viagens.
const OperationTripsSheet = React.lazy(() => import("../admin/management/OperationTripsSheet").then(module => ({ default: module.OperationTripsSheet })));

export type OperationRequest = { kind: "trips" | "vehicle" | "cancel"; id: string };
const OPEN = ["pending", "active", "delayed", "awaiting_completion"];
const failureMessage = (error: unknown, fallback: string) => {
  const code = String((error as any)?.code || "");
  const message = String((error as any)?.message || "");
  return /^functions\/(failed-precondition|permission-denied|not-found|invalid-argument)$/.test(code) && message && !/^internal$/i.test(message) ? message : fallback;
};

/** As opções das informações de um trabalho: viagens, troca de veículo e cancelamento. As mesmas regras em Trabalhos ativos e no NVU Intelligence. */
export function OperationActions({ request, onRequest, operationOf, canManage, companyTrips, loading, error, onCancelled }: {
  request: OperationRequest | null; onRequest: (request: OperationRequest | null) => void; operationOf: (id: string) => ManagementOperation | undefined;
  /** trocar veículo e cancelar são da administração da empresa */ canManage: boolean; companyTrips: any[]; loading: boolean; error?: unknown; onCancelled: () => void;
}) {
  const { jobs, contracts, vehicles, simulators, sequences, cancelJob, changeJobVehicle } = useOperationalStore();
  const { companies, allCompanyMembers, allCompanyMembersReady } = useCompanyStore();
  const online = useNetworkOnline();
  const [attempt, setAttempt] = useState<{ jobId: string; vehicleId: string; status: "saving" | "error"; message: string } | null>(null);
  const [cancelError, setCancelError] = useState("");
  const saving = useRef(false);
  const close = () => { setCancelError(""); onRequest(null); };
  const operation = request ? operationOf(request.id) : undefined, job = request ? jobs.find(item => item.id === request.id) : undefined;
  // Trips of one job: the canonical projection (job identity, driver, company and contract), newest first. Two jobs
  // with the same operation name never share trips.
  const tripsJob = request?.kind === "trips" ? job : undefined;
  const trips = useMemo(() => tripsJob
    ? selectCanonicalOperationTrips(tripsJob as any, companyTrips, String(tripsJob.driverId || "")).map(trip => applySimulatorCurrencyContext(normalizeTrip(trip), companies, simulators))
    : [], [tripsJob, companyTrips, companies, simulators]);
  // Vehicles of this company that can be linked to the job (a vehicle in maintenance cannot; sharing follows the
  // assignment screen: several drivers may use the same vehicle).
  const fleetOf = request?.kind === "vehicle" ? operation?.companyId : undefined;
  const choices = useMemo(() => fleetOf ? vehicles.filter(vehicle => vehicle.companyId === fleetOf && vehicle.status !== "maintenance" && (vehicle as any).deleted !== true) : [], [fleetOf, vehicles]);
  const usage = useMemo(() => new Map(choices.map(vehicle => [vehicle.id, allCompanyMembersReady
    ? countFleetAssetUsage({ jobs, members: allCompanyMembers, contracts, assetId: vehicle.id, kind: "vehicle", companyId: fleetOf! })
    : null] as [string, number | null])), [choices, allCompanyMembersReady, jobs, allCompanyMembers, contracts, fleetOf]);
  const changeVehicle = async (jobId: string, vehicleId: string) => {
    if (saving.current) return;
    const target = jobs.find(item => item.id === jobId);
    const choice = target && vehicles.find(vehicle => vehicle.id === vehicleId && vehicle.companyId === target.companyId && vehicle.status !== "maintenance" && (vehicle as any).deleted !== true);
    const fail = (message: string) => setAttempt({ jobId, vehicleId, status: "error", message });
    if (!canManage) { fail("Somente administradores da empresa podem trocar o veículo."); return; }
    if (!target || !OPEN.includes(String(target.status))) { fail("Este trabalho já foi encerrado."); return; }
    if (!choice || choice.id === target.vehicleId) { fail("Escolha um veículo disponível diferente do atual."); return; }
    if (!online) { fail("Sem conexão. Conecte-se para trocar o veículo."); return; }
    saving.current = true;
    setAttempt({ jobId, vehicleId, status: "saving", message: "" });
    try { await changeJobVehicle(jobId, vehicleId); setAttempt(null); }
    catch (error) { fail(failureMessage(error, "Não foi possível trocar o veículo. Tente novamente.")); }
    finally { saving.current = false; }
  };
  const confirmCancel = () => {
    if (!request) return;
    if (!canManage) { setCancelError("Somente administradores da empresa podem cancelar trabalhos."); return; }
    if (!job || !OPEN.includes(String(job.status))) { setCancelError("Este trabalho já foi encerrado."); return; }
    if (!online) { setCancelError("Sem conexão. Conecte-se para cancelar o trabalho."); return; }
    // Immediate response: the dialog closes and the card leaves the list now.
    // The server confirms in the background; AppContext restores the card and
    // shows the reason if the cancellation is refused.
    const jobId = request.id;
    close(); onCancelled();
    void Promise.resolve().then(() => cancelJob(jobId)).catch(error => {
      toast.error(failureMessage(error, "Não foi possível cancelar o trabalho. Tente novamente."));
    });
  };
  return <NightSheets.Provider value={true}>
    {request?.kind === "trips" && operation && job && <Suspense fallback={<ManagementDialog title="Viagens da operação" variant="sheet" onClose={close}><div className="nvu-central-dialog-body"><p role="status">Carregando viagens…</p></div></ManagementDialog>}><OperationTripsSheet operation={operation} job={job as any} trips={trips} companyTrips={companyTrips} loading={loading} error={error} onClose={close} /></Suspense>}
    {request?.kind === "vehicle" && operation && !attempt && <AssignJobAssetPicker kind="vehicle" open selectedId={operation.vehicleId} currentId={operation.vehicleId} vehicles={choices as any} sequences={sequences as any} vehicleUsageById={usage}
      onClose={close} onSelect={vehicleId => { const jobId = operation.id; close(); void changeVehicle(jobId, vehicleId); }} />}
    {attempt && <ManagementDialog title="Trocar veículo" busy={attempt.status === "saving"} onClose={() => setAttempt(null)}><div className="nvu-central-dialog-body">
      {attempt.status === "saving" ? <p role="status">Trocando o veículo da operação…</p> : <><p role="alert">{attempt.message}</p>
        <div className="nvu-central-dialog-actions"><button type="button" onClick={() => setAttempt(null)}>Fechar</button>
          <button type="button" data-primary="true" onClick={() => void changeVehicle(attempt.jobId, attempt.vehicleId)}>Tentar novamente</button></div></>}
    </div></ManagementDialog>}
    {request?.kind === "cancel" && <ManagementDialog title="Cancelar trabalho" onClose={close}><div className="nvu-central-dialog-body">
      <p>Deseja cancelar o trabalho {operation?.name || "selecionado"} de {operation?.driverName || "motorista"}? As viagens já registradas serão preservadas.</p>{cancelError && <p role="alert">{cancelError}</p>}
      <div className="nvu-central-dialog-actions"><button type="button" onClick={close}>Voltar</button><button type="button" data-orange="true" onClick={confirmCancel}>Confirmar cancelamento</button></div>
    </div></ManagementDialog>}
  </NightSheets.Provider>;
}
