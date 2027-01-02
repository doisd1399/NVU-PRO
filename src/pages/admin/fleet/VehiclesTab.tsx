import { AvailableVehiclesButton } from "../../../components/admin/OperationalQueuesManager";
import React, { useMemo, useState } from "react";
import { useOperationalStore } from "../../../context/AppContext";
import { useCompanyStore } from "../../../context/CompanyContext";
import { Button } from "../../../components/ui/Button";
import { BottomSheet } from "../../../components/ui/BottomSheet";
import { FleetAssetOptions } from "../../../components/fleet/FleetAssetOptions";
import FleetAssetFolderManager from "../../../components/admin/FleetAssetFolderManager";
import {
  resolveCurrentFleetUsageJobs,
  resolveFleetJobAssetId,
  resolveFleetJobDriverId,
} from "../../../lib/fleetUsage";
import { vehicleTypeOf, categoryOf } from "../../../lib/vehicleType";
import { isTrailerlessSimulator } from "../../../lib/resolveSimulator";
import { Vehicle3D, VehicleTypeSheet, VehicleTypeTiles } from "../../../components/fleet/VehicleType";
import { kinds, labels, type Transport } from "../../../../functions/src/intelligenceModel";
import type { Vehicle } from "../../../context/AppContext";
import { Pencil, TriangleAlert } from "lucide-react";

import { FleetPhotoField } from "./FleetPhotoField";

function VehiclesTab() {
  const {
    vehicles,
    sequences,
    addVehicle,
    updateVehicle,
    deleteVehicle,
    createSequence,
    updateSequence,
    deleteSequence,
    jobs,
    contracts,
    users,
    simulators,
  } = useOperationalStore();
  const { activeCompanyId, allCompanyMembers, allCompanyMembersReady, companies } = useCompanyStore();
  const busOnly = isTrailerlessSimulator(companies?.find((company) => company.id === activeCompanyId), (simulators || []) as unknown[]);
  const [isAdding, setIsAdding] = useState(false);
  const [photo, setPhoto] = useState<string | undefined>();
  const [decoding, setDecoding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [paintCode, setPaintCode] = useState("");
  const [type, setType] = useState<Transport | "">("");
  const [asking, setAsking] = useState<Vehicle | null>(null);
  const [options, setOptions] = useState<Vehicle | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const contractsById = useMemo(
    () => new Map(contracts.map((contract) => [String(contract.id), contract] as const)),
    [contracts],
  );

  const currentUsageJobs = useMemo(
    () =>
      allCompanyMembersReady
        ? resolveCurrentFleetUsageJobs({
            jobs,
            members: allCompanyMembers,
            contracts,
            companyId: activeCompanyId,
          })
        : [],
    [activeCompanyId, allCompanyMembers, allCompanyMembersReady, contracts, jobs],
  );

  const getUsageJobs = (vehicleId: string) =>
    currentUsageJobs.filter(
      (job) => resolveFleetJobAssetId(job, "vehicle", contractsById) === vehicleId,
    );

  const renderUsageDetails = (vehicleId: string) => {
    const usageJobs = getUsageJobs(vehicleId);
    if (usageJobs.length === 0) {
      return (
        <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50 p-4 text-center text-xs text-gray-500 dark:border-nvu-line dark:bg-nvu-surface dark:text-nvu-muted">
          Nenhum motorista está usando este veículo em uma operação atual.
        </div>
      );
    }

    return (
      <div className="space-y-2">
        {usageJobs.map((job) => {
          const driverId = resolveFleetJobDriverId(job);
          const driver = users.find((user) => user.id === driverId);
          return (
            <div key={String(job.id)} className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 dark:border-nvu-line dark:bg-nvu-surface">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-gray-900 dark:text-white">{driver?.name || driver?.email || "Motorista sem nome"}</p>
                <p className="truncate text-[11px] text-gray-500 dark:text-nvu-muted">Motorista ativo com operação atual</p>
              </div>
              <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">Em uso</span>
            </div>
          );
        })}
      </div>
    );
  };

  const resetForm = () => {
    setIsAdding(false);
    setPhoto(undefined);
    setEditingId(null);
    setName("");
    setPaintCode("");
    setType("");
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !type || decoding || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const data = { name: name.trim(), paintCode, vehicleCategory: categoryOf(type),
        ...(photo === undefined ? {} : { fleetPhoto: photo }) };
      if (editingId) {
        await updateVehicle(editingId, data);
      } else {
        await addVehicle(data);
      }
      resetForm();
    } catch {
      // Context already reports the precise permission/network error.
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEdit = (vehicle: Vehicle) => {
    setPhoto(undefined);
    setEditingId(vehicle.id);
    setName(vehicle.name);
    setPaintCode(vehicle.paintCode || "");
    setType(vehicleTypeOf(vehicle, busOnly));
    setIsAdding(true);
  };

  /** Quem ainda não tem tipo vem primeiro, para ser resolvido; depois, uma seção por tipo. */
  const sectionsOf = (assets: Vehicle[]) => [
    { id: "none", title: "Falta o tipo", warn: true, assets: assets.filter((vehicle) => !vehicleTypeOf(vehicle, busOnly)) },
    ...kinds.map((kind) => ({ id: kind, title: labels[kind], assets: assets.filter((vehicle) => vehicleTypeOf(vehicle, busOnly) === kind) })),
  ].filter((section) => section.assets.length > 0);

  const handleDelete = async (id: string) => {
    try {
      await deleteVehicle(id);
    } catch {
      // Context already reports the precise permission/network error.
    }
  };

  return (
    <div className="nvu-fleet-tab space-y-6">
      <div className="nvu-fleet-available flex justify-end"><AvailableVehiclesButton/></div>
      {/* 1.0.712: cadastro/edição como folha inferior no padrão de "Opções da operação" */}
      {isAdding && (
        <BottomSheet
          kicker={editingId ? "Editar veículo" : "Novo veículo"}
          ariaLabel={editingId ? "Editar veículo" : "Registrar veículo"}
          closeLabel="Fechar formulário de veículo"
          onClose={() => { if (!isSubmitting && !decoding) resetForm(); }}
          preview={{
            icon: <span className="nk nvu-fleet-preview">{type ? <Vehicle3D type={type} scale={.5} /> : <TriangleAlert size={19} strokeWidth={1.8} />}</span>,
            title: name.trim() || (editingId ? "Editar veículo" : "Novo veículo"),
            meta: <><span>{type ? labels[type] : "Tipo ainda não informado"}</span>{paintCode.trim() && <span>Pintura {paintCode.trim()}</span>}</>,
          }}
        >
          <form onSubmit={(event) => void handleSubmit(event)} className="nvu-sheet-form">
            <label className="nvu-sheet-field">Modelo do veículo
              <input type="text" value={name} onChange={(event) => setName(event.target.value)} placeholder="Ex: Scania R500" autoFocus className="w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm font-normal text-gray-900 transition-colors focus:bg-white focus:outline-none focus:ring-2 focus:ring-green-500 dark:border-nvu-line dark:bg-nvu-surface dark:text-nvu-text dark:focus:bg-nvu-strip" required />
            </label>
            {!busOnly && <div className="nk nvu-fleet-type-field">
              <p className="nvu-sheet-field">Que tipo de veículo é?</p>
              <VehicleTypeTiles value={type} onChange={setType} />
              {editingId && !type && <p className="nvu-sheet-hint">Cadastrado antes dos tipos existirem. Escolha um para salvar.</p>}
            </div>}
            <label className="nvu-sheet-field">Código da Pintura <span className="font-normal text-gray-400">(Opcional)</span>
              <input type="text" value={paintCode} onChange={(event) => setPaintCode(event.target.value)} placeholder="Ex: #FF0000 ou Vermelho Metálico" className="w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm font-normal text-gray-900 transition-colors focus:bg-white focus:outline-none focus:ring-2 focus:ring-green-500 dark:border-nvu-line dark:bg-nvu-surface dark:text-nvu-text dark:focus:bg-nvu-strip" />
            </label>
            <FleetPhotoField key={editingId || "new"} disabled={isSubmitting || decoding}
              value={photo ?? vehicles.find(v => v.id === editingId)?.fleetPhoto ?? ""}
              onChange={setPhoto} onBusy={setDecoding} />
            <div className="nvu-sheet-actions">
              <Button type="button" variant="ghost" disabled={isSubmitting || decoding} onClick={resetForm} className="text-gray-600 dark:text-nvu-text-soft">Cancelar</Button>
              <Button type="submit" disabled={isSubmitting || decoding || !name.trim() || !type} className="border-none bg-green-600 text-white shadow-sm hover:bg-green-700">{editingId ? "Salvar Alterações" : "Salvar Veículo"}</Button>
            </div>
          </form>
        </BottomSheet>
      )}

      <FleetAssetFolderManager
        assets={vehicles}
        companyId={activeCompanyId || ""}
        scope="vehicles"
        sequences={sequences}
        assetLabel="Veículos"
        assetSingularLabel="Veículo"
        managementHint="Crie pastas para organizar a frota. Use o cadastro de veículo para registrar novos recursos; o uso exibido considera apenas motoristas ativos com operação atual."
        createAssetLabel="Registrar veículo"
        onCreateAsset={() => { setType(busOnly ? "onibus" : ""); setIsAdding(true); }}
        sectionsOf={sectionsOf}
        emptyMessage="Registre um novo veículo para sua frota usando o botão acima."
        createSequence={createSequence}
        updateSequence={updateSequence}
        deleteSequence={deleteSequence}
        onUpdateAsset={updateVehicle}
        renderAssetDetails={(vehicle) => renderUsageDetails(vehicle.id)}
        renderAsset={(vehicle) => {
          const usageCount = allCompanyMembersReady ? getUsageJobs(vehicle.id).length : null;
          const kind = vehicleTypeOf(vehicle, busOnly);
          return (
            <div className="nk-row nvu-fleet-asset-row">
              <span data-nvu-fleet-vehicle-icon className="nvu-fleet-row-icon" aria-hidden="true">{kind ? <Vehicle3D type={kind} scale={.85} /> : <TriangleAlert size={21} className="nk-wa" />}</span>
              <div className="nk-grow">
                <b>{vehicle.name}</b>
                <small>{usageCount === null ? "Conferindo uso…" : usageCount ? `Em uso por ${usageCount} motorista${usageCount === 1 ? "" : "s"}` : "Sem uso agora"}</small>
                {!kind && <button type="button" className="nk-tag is-warn" onClick={() => setAsking(vehicle)} aria-label={`Definir tipo de ${vehicle.name}`}>Definir tipo</button>}
              </div>
              <div className="nvu-fleet-asset-tools flex">
                <button type="button" className="nk-icon" onClick={() => setOptions(vehicle)} title="Editar veículo" aria-label={`Editar ${vehicle.name}`} aria-haspopup="menu"><Pencil size={17} /></button>
              </div>
            </div>
          );
        }}
      />
      {options && <FleetAssetOptions noun="veículo" onClose={() => setOptions(null)} onEdit={() => handleEdit(options)} onDelete={() => void handleDelete(options.id)}
        preview={{ icon: <Pencil size={19} strokeWidth={1.8} />, title: options.name, meta: options.paintCode ? <span>Pintura {options.paintCode}</span> : <span>Veículo da frota</span> }} />}
      {asking && <VehicleTypeSheet name={asking.name} confirmLabel="Salvar tipo" onClose={() => setAsking(null)}
        onSave={async (kind) => { await updateVehicle(asking.id, { vehicleCategory: categoryOf(kind) }); setAsking(null); }} />}
    </div>
  );
}

export default React.memo(VehiclesTab);
