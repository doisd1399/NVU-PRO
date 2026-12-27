import React, { useMemo, useState } from "react";
import { useOperationalStore } from "../../../context/AppContext";
import { useCompanyStore } from "../../../context/CompanyContext";
import { Card, CardContent } from "../../../components/ui/Card";
import { Button } from "../../../components/ui/Button";
import { BottomSheet } from "../../../components/ui/BottomSheet";
import { FleetAssetOptions } from "../../../components/fleet/FleetAssetOptions";
import FleetAssetFolderManager from "../../../components/admin/FleetAssetFolderManager";
import {
  resolveCurrentFleetUsageJobs,
  resolveFleetJobAssetId,
  resolveFleetJobDriverId,
} from "../../../lib/fleetUsage";
import { Container, Plus, X, Pencil, Users } from "lucide-react";

function TrailersTab() {
  const {
    trailers,
    sequences,
    addTrailer,
    updateTrailer,
    deleteTrailer,
    createSequence,
    updateSequence,
    deleteSequence,
    jobs,
    contracts,
    users,
  } = useOperationalStore();
  const { activeCompanyId, allCompanyMembers, allCompanyMembersReady } = useCompanyStore();
  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [optionsId, setOptionsId] = useState<string | null>(null);
  const options = trailers.find((trailer) => trailer.id === optionsId);
  const [name, setName] = useState("");
  const [paintCode, setPaintCode] = useState("");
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

  const getUsageJobs = (trailerId: string) =>
    currentUsageJobs.filter(
      (job) => resolveFleetJobAssetId(job, "trailer", contractsById) === trailerId,
    );

  const renderUsageDetails = (trailerId: string) => {
    const usageJobs = getUsageJobs(trailerId);
    if (usageJobs.length === 0) {
      return (
        <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50 p-4 text-center text-xs text-gray-500 dark:border-nvu-line dark:bg-nvu-surface dark:text-nvu-muted">
          Nenhum motorista está usando este reboque em uma operação atual.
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
    setEditingId(null);
    setName("");
    setPaintCode("");
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || isSubmitting) return;
    setIsSubmitting(true);
    try {
      if (editingId) {
        await updateTrailer(editingId, { name: name.trim(), paintCode });
      } else {
        await addTrailer({ name: name.trim(), paintCode });
      }
      resetForm();
    } catch {
      // Context already reports the precise permission/network error.
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEdit = (id: string, currentName: string, currentPaintCode?: string) => {
    setEditingId(id);
    setName(currentName);
    setPaintCode(currentPaintCode || "");
    setIsAdding(true);
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteTrailer(id);
    } catch {
      // Context already reports the precise permission/network error.
    }
  };

  return (
    <div className="nvu-fleet-tab space-y-6">
      {/* 1.0.712: cadastro/edição como folha inferior no padrão de "Opções da operação" */}
      {isAdding && (
        <BottomSheet
          kicker={editingId ? "Editar reboque" : "Novo reboque"}
          ariaLabel={editingId ? "Editar reboque" : "Registrar reboque"}
          closeLabel="Fechar formulário de reboque"
          onClose={() => { if (!isSubmitting) resetForm(); }}
          preview={{
            icon: <Container size={20} strokeWidth={1.8} />,
            title: name.trim() || (editingId ? "Editar reboque" : "Novo reboque"),
            meta: paintCode.trim() ? <span>Pintura {paintCode.trim()}</span> : <span>Reboque da frota</span>,
          }}
        >
          <form onSubmit={(event) => void handleSubmit(event)} className="nvu-sheet-form">
            <label className="nvu-sheet-field">Tipo / Nome do Reboque
              <input type="text" value={name} onChange={(event) => setName(event.target.value)} placeholder="Ex: Baú Seco 30m³" autoFocus className="w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm font-normal text-gray-900 transition-colors focus:bg-white focus:outline-none focus:ring-2 focus:ring-green-500 dark:border-nvu-line dark:bg-nvu-surface dark:text-nvu-text dark:focus:bg-nvu-strip" required />
            </label>
            <label className="nvu-sheet-field">Código da Pintura <span className="font-normal text-gray-400">(Opcional)</span>
              <input type="text" value={paintCode} onChange={(event) => setPaintCode(event.target.value)} placeholder="Ex: #00FF00 ou Verde Folha" className="w-full rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm font-normal text-gray-900 transition-colors focus:bg-white focus:outline-none focus:ring-2 focus:ring-green-500 dark:border-nvu-line dark:bg-nvu-surface dark:text-nvu-text dark:focus:bg-nvu-strip" />
            </label>
            <div className="nvu-sheet-actions">
              <Button type="button" variant="ghost" disabled={isSubmitting} onClick={resetForm} className="text-gray-600 dark:text-nvu-text-soft">Cancelar</Button>
              <Button type="submit" disabled={isSubmitting} className="border-none bg-green-600 text-white shadow-sm hover:bg-green-700">{editingId ? "Salvar Alterações" : "Salvar Reboque"}</Button>
            </div>
          </form>
        </BottomSheet>
      )}

      <FleetAssetFolderManager
        assets={trailers}
        companyId={activeCompanyId || ""}
        scope="trailers"
        sequences={sequences}
        assetLabel="Reboques"
        assetSingularLabel="Reboque"
        managementHint="Crie pastas para organizar os reboques. Use o cadastro de reboque para registrar novos recursos; o uso exibido considera apenas motoristas ativos com operação atual."
        createAssetLabel="Registrar reboque"
        onCreateAsset={() => setIsAdding(true)}
        emptyMessage="Registre um novo reboque para sua frota usando o botão acima."
        createSequence={createSequence}
        updateSequence={updateSequence}
        deleteSequence={deleteSequence}
        onUpdateAsset={updateTrailer}
        renderAssetDetails={(trailer) => renderUsageDetails(trailer.id)}
        renderAsset={(trailer) => {
          const usageCount = allCompanyMembersReady ? getUsageJobs(trailer.id).length : null;
          return (
            <Card className="nvu-fleet-asset-card group relative overflow-hidden rounded-xl border border-gray-200 bg-white shadow-none transition-shadow hover:shadow-sm dark:border-nvu-line dark:bg-nvu-surface dark:shadow-none">
              <CardContent className="p-3 md:p-4">
                <div className="mb-3 flex items-start justify-between">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-gray-50 text-gray-600 dark:bg-nvu-surface dark:text-nvu-text-soft"><Container size={20} /></div>
                    <div className="min-w-0">
                      <h3 className="mb-1 truncate text-[14px] font-semibold leading-tight text-gray-900 dark:text-nvu-text">{trailer.name}</h3>
                      <div className="flex items-center gap-1.5 text-[12px] text-gray-500 dark:text-nvu-muted"><Users size={12} /><span>Em uso por {usageCount === null ? "—" : usageCount} motorista{usageCount !== null && usageCount !== 1 ? "s" : ""}</span></div>
                    </div>
                  </div>
                  <div className="nvu-fleet-asset-tools flex gap-1">
                    <button type="button" onClick={() => setOptionsId(trailer.id)} aria-label={`Editar ${trailer.name}`} aria-haspopup="menu" className="rounded-lg p-2 text-gray-400 transition-colors hover:bg-blue-50 hover:text-blue-600 dark:bg-blue-500/10 dark:text-nvu-muted dark:hover:text-blue-400" title="Editar reboque"><Pencil size={16} /></button>
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        }}
      />
      {options && <FleetAssetOptions noun="reboque" onClose={() => setOptionsId(null)} onEdit={() => handleEdit(options.id, options.name, options.paintCode)} onDelete={() => void handleDelete(options.id)}
        preview={{ icon: <Container size={20} strokeWidth={1.8} />, title: options.name, meta: options.paintCode ? <span>Pintura {options.paintCode}</span> : <span>Reboque da frota</span> }} />}
    </div>
  );
}

export default React.memo(TrailersTab);
