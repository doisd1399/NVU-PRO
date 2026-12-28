import { BackClose } from "../../../components/common/BackStep";
import { queueError } from "../../../components/operations/OperationalQueueUI";
import { operationTitle } from "../../../lib/missionOperation";
import { isPartnershipContract } from "../../../lib/partnerships";
import { ModalSelect } from "../../../components/ui/ModalSelect";
import { OperationalQueuesManager } from "../../../components/admin/OperationalQueuesManager";
import { OperationalQueueGuide } from "../../../components/admin/OperationalQueueGuide";
import { useOptionalAutomaticOperations } from "../../../contexts/AutomaticOperationsProvider";
import { orderOperationalContracts, orderOperationalFolders } from "../../../lib/operationalQueueOrder";
import React, { useState, useMemo } from "react";
import { BottomSheet } from "../../../components/ui/BottomSheet";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useOperationalStore } from "../../../context/AppContext";
import { useCompanyStore } from "../../../context/CompanyContext";
import { Card, CardContent } from "../../../components/ui/Card";
import { Button } from "../../../components/ui/Button";
import {
  FileText,
  Plus,
  X,
  MapPin,
  Trash2,
  Pencil,
  Search,
  MoreVertical,
  PlayCircle,
  Edit2,
  Trash,
  Truck,
  Filter,
  FolderPlus,
  Folder,
  FolderOpen,
  FolderTree,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { Contract } from "../../../context/AppContext";

interface ContractsTabProps {
  editContractId?: string | null;
  onEditComplete?: () => void;
}

function ContractsTab({
  editContractId,
  onEditComplete,
}: ContractsTabProps = {}) {
  const { companies, activeCompanyId, allCompanyMembers } = useCompanyStore();
  const {
    contracts,
    sequences,
    createSequence,
    updateSequence,
    deleteSequence,
    updateContract,
    deleteContract,
    trailers,
    jobs,
    users,
  } = useOperationalStore();
  const activeCompany = companies.find((c) => c.id === activeCompanyId);
  const navigate = useNavigate();
  const automatic=useOptionalAutomaticOperations();
  const [queueManager,setQueueManager]=useState<{folderId?:string}|null>(null);
  const [search, setSearch] = useState("");
  const [trailerFilter, setTrailerFilter] = useState("all");
  const [openDropdownId, setOpenDropdownId] = useState<string | null>(null);
  const [openFolderDropdownId, setOpenFolderDropdownId] = useState<string | null>(null);
  const [contractToDelete, setContractToDelete] = useState<string | null>(null);
  const [sequenceToDelete, setSequenceToDelete] = useState<string | null>(null);


  // Sequence Modal
  const [isSequenceModalOpen, setIsSequenceModalOpen] = useState(false);
  const [editSequenceId, setEditSequenceId] = useState<string | null>(null);
  const [sequenceName, setSequenceName] = useState("");
  const [sequenceDesc, setSequenceDesc] = useState("");
  const [selectedContracts, setSelectedContracts] = useState<string[]>([]);
  
  // Move Modal
  const [moveContractId, setMoveContractId] = useState<string | null>(null);
  
  const [successMsg, setSuccessMsg] = useState("");
  
  const [collapsedSequences, setCollapsedSequences] = useState<Record<string, boolean>>({});
  const [selectedContractForDrivers, setSelectedContractForDrivers] = useState<Contract | null>(null);

  const toggleSequence = (id: string) => {
    setCollapsedSequences(prev => ({...prev, [id]: !prev[id]}));
  };

  const filteredContracts = contracts.filter((c) => {
    if (isPartnershipContract(c as any)) return false;
    const matchesSearch =
      !search ||
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      c.simulator.toLowerCase().includes(search.toLowerCase());
    const matchesTrailer =
      trailerFilter === "all" ||
      (trailerFilter === "none" && !c.trailerId) ||
      c.trailerId === trailerFilter;

    return matchesSearch && matchesTrailer;
  });

  const getGroupedContracts = () => {
    const groups: { seq: any, contracts: Contract[] }[] = [];
    
    // Pastas de Operações; pastas de Veículos/Reboques não pertencem a esta página.
    orderOperationalFolders(sequences,automatic?.settings)
      .filter((seq) => !seq.deleted && (seq.scope || "operations") === "operations")
      .forEach(seq => {
      groups.push({
        seq: seq,
        contracts: orderOperationalContracts(filteredContracts.filter(c => c.sequenceId === seq.id),automatic?.settings)
      });
      });
    
    // Sem sequencia
    groups.push({
      seq: { id: "none", name: "Sem pasta" },
      contracts: orderOperationalContracts(filteredContracts.filter(c => !c.sequenceId),automatic?.settings)
    });
    
    return groups;
  };

  const groupedContracts = getGroupedContracts();

  /** Pasta criada por uma missão do NVU Intelligence: `active` enquanto a missão existe; `ended` quando sobrou de uma já excluída. */
  const missionOf = (folderId: string) => {
    const queue = automatic?.settings?.queues.find((q) => q.folderId === folderId && q.mission && q.state !== "archived");
    const count = contracts.filter((c) => c.sequenceId === folderId && c.intelligenceKind).length;
    return { queue, count, isMission: Boolean(queue) || count > 0, ended: !queue && count > 0 && Boolean(automatic?.settings) };
  };
  const [deletingFolder, setDeletingFolder] = useState(false);
  const removeFolder = async (folderId: string) => {
    if (deletingFolder) return;
    const { queue, isMission } = missionOf(folderId);
    setDeletingFolder(true);
    try {
      // A missão para de enviar operações antes de a pasta sair: nada é enviado a partir de uma operação excluída.
      if (queue) await automatic!.save({ action: "setState", queueId: queue.id, state: "archived", expectedRevision: automatic!.settings!.revision });
      await deleteSequence(folderId, { withMission: isMission });
      setSequenceToDelete(null);
      setSuccessMsg(isMission ? "Missão e operações excluídas." : "Pasta excluída com sucesso.");
      setTimeout(() => setSuccessMsg(""), 3000);
    } catch (error) {
      toast.error(queueError(error));
    } finally { setDeletingFolder(false); }
  };

  const getAssignedDrivers = (contractId: string) => {
    const activeDriverIds = new Set(
      allCompanyMembers
        .filter((member) => member.status === "active" && member.roles.includes("driver"))
        .map((member) => member.userId),
    );
    const seen = new Set<string>();
    return jobs
      .filter((job) => {
        const driverId = String(job.driverId || job.motoristaId || "").trim();
        return job.contractId === contractId && Boolean(driverId) && activeDriverIds.has(driverId) && !["completed", "cancelled"].includes(String(job.status || "").toLowerCase());
      })
      .filter((job) => {
        const driverId = String(job.driverId || job.motoristaId || "").trim();
        if (seen.has(driverId)) return false;
        seen.add(driverId);
        return true;
      });
  };

  const handleCreateSequence = async () => {
    if (!sequenceName.trim() || !activeCompanyId) return;
    
    if (editSequenceId) {
      await updateSequence(editSequenceId, { name: sequenceName, description: sequenceDesc });
      // Update contracts order and association
      // 1. Remove from all existing not selected
      const currentContracts = contracts.filter(c => c.sequenceId === editSequenceId);
      // Cada contrato é um documento independente: gravados ao mesmo tempo (antes, um por vez).
      await Promise.all([
        ...currentContracts.filter(c => !selectedContracts.includes(c.id)).map(c => updateContract(c.id, { sequenceId: null, sequenceOrder: null })),
        // 2. Add selected with new order
        ...selectedContracts.map((contractId, i) => updateContract(contractId, { sequenceId: editSequenceId, sequenceOrder: i })),
      ]);
      
    } else {
      await createSequence({
        companyId: activeCompanyId,
        name: sequenceName,
        description: sequenceDesc,
        scope: "operations",
      });
      // We would ideally get the new ID and link them, but without returned ID we might just create empty.
      // Firebase addDoc doesn't return ID directly in our store unless we modify it, so we'll just skip assigning immediately or let user assign later.
      // Or we can modify createSequence to return string. Since we can't do that now easily, we just create empty.
    }
    closeSequenceModal();
  };
  
  const closeSequenceModal = () => {
    setIsSequenceModalOpen(false);
    setEditSequenceId(null);
    setSequenceName("");
    setSequenceDesc("");
    setSelectedContracts([]);
  };

  return (
      <div className="nvu-ops-tab flex flex-col gap-4 pb-20 sm:gap-6">
      {queueManager&&<OperationalQueuesManager key={automatic?.scopeKey} initialFolderId={queueManager.folderId} onClose={()=>setQueueManager(null)}
        onCreateOperation={() => { setQueueManager(null); navigate("/admin/contract/new"); }}
        onCreateFolder={() => { setQueueManager(null); setIsSequenceModalOpen(true); }} />}
      <section className="nvu-ops-auto rounded-2xl border border-slate-200 bg-white p-4 dark:border-nvu-line dark:bg-nvu-surface" aria-label="Envio automático de operações">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-nvu-text">Envio automático de operações</h2>
          <Button size="sm" variant="outline" onClick={()=>setQueueManager({})}>Filas operacionais</Button>
        </div>
        <p className="mb-3 mt-2 text-xs leading-relaxed text-slate-500 dark:text-nvu-muted">Crie as operações, organize em pastas e ative uma fila. O NVU libera os trabalhos na ordem definida para cada motorista.</p>
        <OperationalQueueGuide />
      </section>
            {successMsg && (
        <div className="nvu-ops-notice bg-green-50 text-green-700 p-3 rounded-xl border border-green-200 text-sm font-medium animate-in fade-in">
          {successMsg}
        </div>
      )}

      {/* Header & Actions */}
      <div className="nvu-ops-toolbar flex flex-col sm:flex-row gap-3 sm:gap-4 sm:items-center justify-between">
        <div className="flex gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-72">
            <Search
              size={18}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
            />
            <input
              type="text"
              placeholder="Buscar operação..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full h-9 pl-9 pr-4 rounded-lg bg-white dark:bg-nvu-surface border border-gray-200 dark:border-nvu-line text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all dark:text-white"
            />
          </div>
          <div className="relative group shrink-0">
            <ModalSelect title="Filtrar por reboque" showChevron={false}
              value={trailerFilter}
              onChange={(e) => setTrailerFilter(e.target.value)}
              className="h-9 pl-9 pr-8 rounded-lg bg-white dark:bg-nvu-surface border border-gray-200 dark:border-nvu-line text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 appearance-none cursor-pointer transition-all dark:text-white hover:bg-gray-50 dark:hover:bg-nvu-strip"
            >
              <option value="all">Todos reboques</option>
              <option value="none">Sem reboque (Truck)</option>
              {trailers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </ModalSelect>
            <div className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
              <Filter size={16} className="text-gray-400" />
            </div>
            <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                className="text-gray-400"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M19 9l-7 7-7-7"
                />
              </svg>
            </div>
          </div>
        </div>
        
        <div className="grid w-full grid-cols-1 gap-2 sm:w-auto sm:grid-cols-2">
          <Button
            onClick={() => setIsSequenceModalOpen(true)}
            className="h-10 justify-center gap-1.5 rounded-xl bg-blue-600 px-4 text-[13px] font-semibold text-white shadow-sm hover:bg-blue-700"
          >
            <FolderPlus size={16} />
            Criar pasta
          </Button>
          <Button
            onClick={() => navigate("/admin/contract/new")}
            className="h-10 justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-[13px] font-semibold text-white shadow-sm hover:bg-emerald-700"
          >
            <Plus size={16} />
            Criar operação
          </Button>
        </div>
      </div>

      {filteredContracts.length === 0 && sequences.length === 0 && search === "" && trailerFilter === "all" ? (
        <div className="nvu-ops-list text-center py-12 bg-white dark:bg-nvu-surface rounded-2xl border border-gray-200 dark:border-nvu-line border-dashed">
          <div className="mx-auto w-16 h-16 bg-gray-50 dark:bg-nvu-surface rounded-full flex items-center justify-center text-gray-400 mb-4">
            <FileText size={24} />
          </div>
          <h3 className="text-lg font-semibold text-gray-900 dark:text-nvu-text">
            Nenhuma operação encontrada
          </h3>
          <p className="text-gray-500 dark:text-nvu-muted mt-1 max-w-sm mx-auto">
            Crie sua primeira operação para começar.
          </p>
        </div>
      ) : (
        <div className="nvu-ops-list flex flex-col gap-6">
          {groupedContracts.map(group => {
             const isCollapsed = collapsedSequences[group.seq.id];
             if (group.contracts.length === 0 && group.seq.id === "none") return null;
             
             return (
               <div key={group.seq.id} className="flex flex-col gap-3">
                 {/* Group Header */}
                 <div 
                   className="flex items-center justify-between group/header cursor-pointer py-2 px-3 hover:bg-gray-50 dark:hover:bg-nvu-surface rounded-lg transition-colors border border-transparent hover:border-gray-200 dark:hover:border-nvu-line mb-2"
                   onClick={() => toggleSequence(group.seq.id)}
                 >
                   <div className="flex items-center gap-3">
                     <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-500/10 flex items-center justify-center text-blue-600 dark:text-blue-500">
                       {!isCollapsed ? <FolderOpen size={16} className={group.seq.id === "none" ? "text-gray-400" : "fill-blue-500/20 text-blue-600"} /> : <Folder size={16} className={group.seq.id === "none" ? "text-gray-400" : "fill-blue-500/20 text-blue-600"} />}
                     </div>
                     <h3 className="font-semibold text-[15px] text-gray-900 dark:text-nvu-text">
                       {group.seq.name}
                     </h3>
                     <span className="text-[12px] font-medium px-2 py-0.5 rounded-full bg-gray-100 dark:bg-nvu-strip text-gray-600 dark:text-nvu-muted">
                       {group.contracts.length}
                     </span>
                     {group.seq.id !== "none" && missionOf(group.seq.id).ended && <span className="shrink-0 whitespace-nowrap text-[12px] font-medium px-2 py-0.5 rounded-full border border-amber-500/40 text-amber-700 dark:text-amber-300">Encerrada</span>}
                   </div>
                   
                   {group.seq.id !== "none" && (
                     <div className="relative" onClick={e => e.stopPropagation()}>
                       <button
                         aria-label={`Opções da pasta ${group.seq.name}`}
                         onClick={() => setOpenFolderDropdownId(openFolderDropdownId === group.seq.id ? null : group.seq.id)}
                         className="p-1.5 text-gray-400 hover:text-gray-700 dark:text-nvu-text-soft dark:hover:text-nvu-text-soft rounded-lg hover:bg-gray-100 dark:bg-transparent dark:hover:bg-nvu-strip transition-colors"
                       >
                         <MoreVertical size={18} />
                       </button>

                     </div>
                   )}
                 </div>
                 
                 {/* Group Grid */}
                 {!isCollapsed && (
                   <div className="nvu-ops-cards grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4 lg:gap-6 pl-2 sm:pl-4 border-l-2 border-gray-100 dark:border-nvu-line ml-2">
                    {group.contracts.length === 0 ? (
                       <div className="col-span-full text-[13px] text-gray-400 italic py-2">
                         Nenhuma operação encontrada
                       </div>
                    ) : (
                      group.contracts.map((contract) => {
                        const contractTrailer = trailers.find(
                          (t) => t.id === contract.trailerId,
                        );

                        const { title: operationName, detail } = operationTitle(contract, contractTrailer?.name);

                        return (
                          <Card
                            key={contract.id}
                            className="rounded-2xl border border-gray-200 dark:border-nvu-line/80 shadow-sm dark:shadow-none relative overflow-visible bg-white dark:bg-nvu-surface hover:border-gray-300 dark:border-nvu-line hover:shadow-md dark:shadow-none transition-all cursor-pointer group/card"
                            onClick={() => setSelectedContractForDrivers(contract)}
                          >
                            <CardContent className="p-4 sm:p-5">
                              <div className="flex justify-between items-start mb-3">
                                <div className="pr-8">
                                  <h3 className="font-bold text-gray-900 dark:text-nvu-text text-[15px] sm:text-[16px] leading-tight mb-1 line-clamp-2">
                                    {operationName}
                                  </h3>
                                  <p className="text-[13px] font-medium text-gray-500 dark:text-nvu-muted truncate flex items-center gap-1.5">
                                    <Truck size={14} className="text-gray-400" />
                                    {detail}
                                  </p>
                                </div>
                                <div
                                  className="absolute top-3 right-3"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <button
                                    onClick={() =>
                                      setOpenDropdownId(
                                        openDropdownId === contract.id ? null : contract.id,
                                      )
                                    }
                                    className="p-1.5 text-gray-400 hover:text-gray-700 dark:text-nvu-text-soft dark:hover:text-nvu-text-soft hover:bg-gray-100 dark:bg-nvu-strip dark:hover:bg-nvu-strip/50 rounded-full transition-colors"
                                  >
                                    <MoreVertical size={18} />
                                  </button>
                                  {/* 1.0.707: o menu de opções vai para o corpo da página (portal); dentro do card ele ficava preso ao card.
                                      1.0.710: folha que sobe da parte inferior da tela (não mais centralizada), com a operação
                                      apresentada num cartão acima das opções. */}
                                  {openDropdownId === contract.id && (
                                    <BottomSheet
                                      role="menu"
                                      kicker="Opções da operação"
                                      ariaLabel={`Opções da operação ${operationName}, ${detail}`}
                                      onClose={() => setOpenDropdownId(null)}
                                      preview={{
                                        ariaLabel: `Operação ${operationName}, ${detail}`,
                                        icon: <FileText size={20} strokeWidth={1.8} />,
                                        title: operationName,
                                        meta: (<>
                                          <span><Truck size={13} aria-hidden="true" />{detail}</span>
                                          <span><MapPin size={13} aria-hidden="true" />{contract.totalDeliveries} entregas</span>
                                          <span>{contract.deadlineDays} dias</span>
                                        </>),
                                      }}
                                    >
                                        <button
                                          onClick={() => {
                                            setOpenDropdownId(null);
                                            navigate(`/admin/contract/${contract.id}`);
                                          }}
                                          className="w-full text-left px-5 py-3.5 text-[15px] font-medium text-gray-700 dark:text-nvu-text-soft hover:bg-gray-50 dark:bg-nvu-surface dark:hover:bg-nvu-strip flex items-center gap-3"
                                        >
                                          <FileText size={14} className="text-gray-500" />
                                          Ver detalhes da operação
                                        </button>
                                        <button
                                          onClick={() => {
                                            setOpenDropdownId(null);
                                            navigate(`/admin/contract/${contract.id}/edit`);
                                          }}
                                          className="w-full text-left px-5 py-3.5 text-[15px] font-medium text-gray-700 dark:text-nvu-text-soft hover:bg-gray-50 dark:bg-nvu-surface dark:hover:bg-nvu-strip flex items-center gap-3"
                                        >
                                          <Edit2
                                            size={14}
                                            className="text-gray-500 dark:text-nvu-muted"
                                          />
                                          Editar Operação
                                        </button>
                                        <button
                                          onClick={() => {
                                            setOpenDropdownId(null);
                                            setMoveContractId(contract.id);
                                          }}
                                          className="w-full text-left px-5 py-3.5 text-[15px] font-medium text-gray-700 dark:text-nvu-text-soft hover:bg-gray-50 dark:bg-nvu-surface dark:hover:bg-nvu-strip flex items-center gap-3"
                                        >
                                          <Folder
                                            size={14}
                                            className="text-gray-500 dark:text-nvu-muted"
                                          />
                                          Mover para pasta
                                        </button>
                                        
                                        {contract.sequenceId && (
                                           <button
                                            onClick={async () => {
                                              setOpenDropdownId(null);
                                              try {
                                                await updateContract(contract.id, { sequenceId: null, sequenceOrder: null });
                                              } catch {
                                                // Context already reports the precise error.
                                              }
                                            }}
                                            className="w-full text-left px-5 py-3.5 text-[15px] font-medium text-gray-700 dark:text-nvu-text-soft hover:bg-gray-50 dark:bg-nvu-surface dark:hover:bg-nvu-strip flex items-center gap-3"
                                          >
                                            <X
                                              size={14}
                                              className="text-gray-500 dark:text-nvu-muted"
                                            />
                                            Remover da pasta
                                          </button>
                                        )}
                                        
                                        <div className="h-px w-full bg-gray-100 dark:bg-nvu-line my-1"></div>
                                        <button
                                          onClick={() => {
                                            setOpenDropdownId(null);
                                            setContractToDelete(contract.id);
                                          }}
                                          className="w-full text-left px-5 py-3.5 text-[15px] font-medium text-red-600 hover:bg-red-50 dark:bg-red-500/10 dark:border-red-500/20 flex items-center gap-3"
                                        >
                                          <Trash size={14} className="text-red-500" />
                                          Excluir Operação
                                        </button>
                                    </BottomSheet>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-2 text-[13px] font-semibold text-gray-900 dark:text-nvu-text bg-gray-50 dark:bg-nvu-surface/80 p-2.5 rounded-lg border border-gray-100 dark:border-nvu-line">
                                <span>{contract.totalDeliveries} entregas</span>
                                <span className="text-gray-300">•</span>
                                <span>{contract.deadlineDays} dias</span>
                              </div>
                            </CardContent>
                          </Card>
                        );
                      })
                    )}
                   </div>
                 )}
               </div>
             );
          })}
        </div>
      )}
      
      {selectedContractForDrivers && (
        <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedContractForDrivers(null); }}><BackClose onClose={() => setSelectedContractForDrivers(null)} />
          <Card className="w-full max-w-md rounded-2xl bg-white shadow-2xl dark:bg-nvu-surface" role="dialog" aria-modal="true">
            <CardContent className="p-5 sm:p-6">
              <div className="mb-4 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-blue-600">Motoristas atribuídos</p>
                  <h2 className="mt-1 truncate text-lg font-bold text-gray-900 dark:text-white">{operationTitle(selectedContractForDrivers).title}{selectedContractForDrivers.intelligenceKind ? ` · ${operationTitle(selectedContractForDrivers, trailers.find((t) => t.id === selectedContractForDrivers.trailerId)?.name).detail}` : ""}</h2>
                  <p className="mt-1 text-xs text-gray-500 dark:text-nvu-muted">Somente motoristas ativos da empresa com esta operação designada.</p>
                </div>
                <button type="button" onClick={() => setSelectedContractForDrivers(null)} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 dark:hover:bg-nvu-strip" aria-label="Fechar lista de motoristas"><X size={18} /></button>
              </div>
              {getAssignedDrivers(selectedContractForDrivers.id).length === 0 ? (
                <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50 p-4 text-center text-xs text-gray-500 dark:border-nvu-line dark:bg-nvu-surface dark:text-nvu-muted">Nenhum motorista ativo recebeu esta operação.</div>
              ) : (
                <div className="space-y-2">
                  {getAssignedDrivers(selectedContractForDrivers.id).map((job) => {
                    const driverId = String(job.driverId || job.motoristaId || "").trim();
                    const driver = users.find((user) => user.id === driverId);
                    return (
                      <div key={String(job.id)} className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 dark:border-nvu-line dark:bg-nvu-surface">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-gray-900 dark:text-white">{driver?.name || driver?.email || "Motorista sem nome"}</p>
                          <p className="truncate text-[11px] text-gray-500 dark:text-nvu-muted">Status: {String(job.status || "atribuída")}</p>
                        </div>
                        <span className="shrink-0 rounded-full bg-blue-100 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">Designado</span>
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="mt-5 flex justify-end"><Button type="button" variant="outline" onClick={() => setSelectedContractForDrivers(null)}>Fechar</Button></div>
            </CardContent>
          </Card>
        </div>
      )}

      {openFolderDropdownId && (
        <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpenFolderDropdownId(null); }}><BackClose onClose={() => setOpenFolderDropdownId(null)} />
          <Card className="w-full max-w-sm rounded-2xl bg-white shadow-2xl dark:bg-nvu-surface" role="dialog" aria-modal="true">
            <CardContent className="p-5">
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-blue-600">Pasta de operações</p>
                  <h2 className="mt-1 text-lg font-bold text-gray-900 dark:text-white">{sequences.find((sequence) => sequence.id === openFolderDropdownId)?.name}</h2>
                  <p className="mt-1 text-xs text-gray-500 dark:text-nvu-muted">Escolha o que deseja editar nesta pasta administrativa.</p>
                </div>
                <button type="button" onClick={() => setOpenFolderDropdownId(null)} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 dark:hover:bg-nvu-strip" aria-label="Fechar ações da pasta"><X size={18} /></button>
              </div>
              <div className="grid gap-2">
                <Button type="button" variant="outline" onClick={()=>{setQueueManager({folderId:openFolderDropdownId});setOpenFolderDropdownId(null);}}>Configurar fila operacional</Button>
                <Button type="button" onClick={() => { const sequence = sequences.find((item) => item.id === openFolderDropdownId); if (!sequence) return; setOpenFolderDropdownId(null); setEditSequenceId(sequence.id); setSequenceName(sequence.name); setSequenceDesc(sequence.description || ""); setSelectedContracts(groupedContracts.find((group) => group.seq.id === sequence.id)?.contracts.map((contract) => contract.id) || []); setIsSequenceModalOpen(true); }} className="justify-start gap-2 bg-blue-600 text-white hover:bg-blue-700"><Edit2 size={15} />Editar pasta</Button>
                <Button type="button" onClick={() => { setOpenFolderDropdownId(null); setSequenceToDelete(openFolderDropdownId); }} className="justify-start gap-2 bg-red-600 text-white hover:bg-red-700"><Trash2 size={15} />{missionOf(openFolderDropdownId).isMission ? "Excluir missão" : "Excluir pasta"}</Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Sequence Modal — 1.0.712: folha inferior no padrão de "Opções da operação" */}
      {isSequenceModalOpen && (
        <BottomSheet
          kicker={editSequenceId ? "Editar pasta" : "Nova pasta"}
          ariaLabel={editSequenceId ? "Editar pasta de operações" : "Nova pasta de operações"}
          closeLabel="Fechar formulário de pasta"
          onClose={closeSequenceModal}
          preview={{
            icon: <Folder size={20} strokeWidth={1.8} />,
            title: sequenceName.trim() || (editSequenceId ? "Editar pasta" : "Nova pasta"),
            meta: <span>Pasta de operações{editSequenceId ? ` · ${selectedContracts.length} operaç${selectedContracts.length === 1 ? "ão" : "ões"}` : ""}</span>,
          }}
        >
          <form className="nvu-sheet-form" onSubmit={(event) => { event.preventDefault(); if (sequenceName.trim()) void handleCreateSequence(); }}>
            <label className="nvu-sheet-field">
              Nome da pasta *
              <input
                type="text"
                placeholder="Ex: Operações Noturnas"
                value={sequenceName}
                onChange={e => setSequenceName(e.target.value)}
                autoFocus
                className="w-full h-10 px-3 rounded-lg border border-gray-200 dark:border-nvu-line bg-white dark:bg-nvu-page text-sm font-normal focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all dark:text-white"
              />
            </label>
            <label className="nvu-sheet-field">
              Descrição (opcional)
              <textarea
                placeholder="Detalhes sobre a pasta"
                value={sequenceDesc}
                onChange={e => setSequenceDesc(e.target.value)}
                className="w-full h-20 p-3 rounded-lg border border-gray-200 dark:border-nvu-line bg-white dark:bg-nvu-page text-sm font-normal focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all dark:text-white resize-none"
              />
            </label>

            {editSequenceId && (
              <div>
                <p className="nvu-sheet-field mb-2">Operações na pasta</p>
                {automatic?.settings?.queues.some(q=>q.folderId===editSequenceId&&q.state!=="archived")&&<p className="nvu-sheet-hint mb-2">A sequência dos trabalhos é organizada em Filas operacionais. Novas operações entram ao final da fila.</p>}
                <div className="nvu-sheet-list flex flex-col gap-2 max-h-48 overflow-y-auto bg-gray-50 dark:bg-nvu-page p-3 rounded-xl border border-gray-100 dark:border-nvu-line">
                  {contracts.filter(c => !isPartnershipContract(c as any)).length === 0 ? (
                     <p className="text-xs text-gray-500">Nenhuma operação criada.</p>
                  ) : (
                    contracts.filter(c => !isPartnershipContract(c as any)).map(c => (
                      <label key={c.id} className="flex items-center gap-3 p-2 hover:bg-white dark:hover:bg-nvu-surface rounded-lg cursor-pointer transition-colors border border-transparent hover:border-gray-200 dark:hover:border-nvu-line">
                        <input
                          type="checkbox"
                          className="w-4 h-4 text-blue-600 rounded border-gray-300 focus:ring-blue-500"
                          checked={selectedContracts.includes(c.id)}
                          onChange={(e) => {
                            if (e.target.checked) setSelectedContracts(prev => [...prev, c.id]);
                            else setSelectedContracts(prev => prev.filter(id => id !== c.id));
                          }}
                        />
                        <div className="flex flex-col">
                          <span className="text-sm font-medium text-gray-900 dark:text-nvu-text">{operationTitle(c).title}</span>
                          <span className="text-[11px] text-gray-500">{c.intelligenceKind ? operationTitle(c, trailers.find((t) => t.id === c.trailerId)?.name).detail : c.simulator}</span>
                        </div>
                      </label>
                    ))
                  )}
                </div>
              </div>
            )}
            <div className="nvu-sheet-actions">
              <Button type="button" variant="outline" onClick={closeSequenceModal} className="px-5 text-sm">Cancelar</Button>
              <Button type="submit" disabled={!sequenceName.trim()} className="px-6 bg-blue-600 hover:bg-blue-700 text-white text-sm">Salvar</Button>
            </div>
          </form>
        </BottomSheet>
      )}
      
      {/* Move to sequence modal */}
      {moveContractId && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-gray-900/40 backdrop-blur-sm animate-in fade-in duration-200"><BackClose onClose={() => setMoveContractId(null)} />
          <div className="bg-white dark:bg-nvu-surface rounded-2xl shadow-xl w-full max-w-[340px] flex flex-col overflow-hidden">
             <div className="flex items-center justify-between p-4 border-b border-gray-100 dark:border-nvu-line">
                <h3 className="text-[15px] font-bold text-gray-900 dark:text-nvu-text">
                  Mover para Pasta
                </h3>
                <button
                  onClick={() => setMoveContractId(null)}
                  className="p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-nvu-text-soft rounded-full hover:bg-gray-100 dark:hover:bg-nvu-strip transition-colors"
                >
                  <X size={18} />
                </button>
             </div>
             <div className="p-2 max-h-60 overflow-y-auto">
               <div className="flex flex-col">
                 <button
                   onClick={async () => {
                     await updateContract(moveContractId, { sequenceId: null, sequenceOrder: null });
                     setMoveContractId(null);
                     setSuccessMsg("Operação removida da pasta.");
                     setTimeout(() => setSuccessMsg(""), 3000);
                   }}
                   className="w-full text-left px-4 py-3 text-sm font-medium text-gray-700 dark:text-nvu-text-soft hover:bg-gray-50 dark:hover:bg-nvu-strip rounded-lg transition-colors flex items-center gap-2"
                 >
                   <Folder size={16} className="text-gray-400" />
                   Sem pasta
                 </button>
                 {sequences.map(seq => (
                   <button
                     key={seq.id}
                     onClick={async () => {
                       await updateContract(moveContractId, { sequenceId: seq.id, sequenceOrder: 999 });
                       setMoveContractId(null);
                       setSuccessMsg("Operação movida com sucesso.");
                       setTimeout(() => setSuccessMsg(""), 3000);
                     }}
                     className="w-full text-left px-4 py-3 text-sm font-medium text-gray-700 dark:text-nvu-text-soft hover:bg-gray-50 dark:hover:bg-nvu-strip rounded-lg transition-colors flex items-center gap-2"
                   >
                     <FolderPlus size={16} className="text-blue-500" />
                     {seq.name}
                   </button>
                 ))}
               </div>
             </div>
          </div>
        </div>
      )}

      {/* Delete Sequence Modal */}
      {sequenceToDelete && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-gray-900/40 backdrop-blur-sm animate-in fade-in duration-200"><BackClose onClose={() => setSequenceToDelete(null)} busy={deletingFolder} />
          <div className="bg-white dark:bg-nvu-surface rounded-2xl shadow-xl w-full max-w-[320px] p-6 flex flex-col items-center text-center">
            <div className="w-12 h-12 bg-red-100 dark:bg-red-500/20 text-red-600 rounded-full flex items-center justify-center mb-4">
              <Trash2 size={24} />
            </div>
            <h3 className="text-lg font-bold text-gray-900 dark:text-nvu-text mb-2">{missionOf(sequenceToDelete).isMission ? "Excluir missão?" : "Excluir Pasta?"}</h3>
            <p className="text-[13px] text-gray-500 dark:text-nvu-muted mb-6">
              {missionOf(sequenceToDelete).isMission
                ? <>{missionOf(sequenceToDelete).count === 1 ? "A operação criada" : `As ${missionOf(sequenceToDelete).count} operações criadas`} pela missão também {missionOf(sequenceToDelete).count === 1 ? "será excluída" : "serão excluídas"}. Trabalhos em andamento e o histórico são mantidos.</>
                : <>As operações dentro desta pasta <strong>NÃO</strong> serão excluídas, apenas voltarão para "Sem pasta".</>}
            </p>
            <div className="flex items-center gap-3 w-full">
              <Button
                variant="outline"
                className="flex-1 h-10 border-gray-200 dark:border-nvu-line hover:bg-gray-50 dark:hover:bg-nvu-strip text-gray-700 dark:text-nvu-text-soft font-semibold text-[13px]"
                onClick={() => setSequenceToDelete(null)}
              >
                Cancelar
              </Button>
              <Button
                className="flex-1 h-10 bg-red-600 hover:bg-red-700 text-white font-semibold text-[13px]"
                disabled={deletingFolder}
                onClick={() => void removeFolder(sequenceToDelete)}
              >
                {deletingFolder ? "Excluindo…" : "Excluir"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Contract Modal */}
      {contractToDelete && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-gray-900/40 backdrop-blur-sm animate-in fade-in duration-200"><BackClose onClose={() => setContractToDelete(null)} />
          <div className="bg-white dark:bg-nvu-surface rounded-2xl shadow-xl w-full max-w-[320px] p-6 flex flex-col items-center text-center">
            <div className="w-12 h-12 bg-red-100 dark:bg-red-500/20 text-red-600 rounded-full flex items-center justify-center mb-4">
              <Trash2 size={24} />
            </div>
            <h3 className="text-lg font-bold text-gray-900 dark:text-nvu-text mb-2">Excluir Operação?</h3>
            <p className="text-[13px] text-gray-500 dark:text-nvu-muted mb-6">
              Esta ação não pode ser desfeita e todas as informações vinculadas serão removidas.
            </p>
            <div className="flex items-center gap-3 w-full">
              <Button
                variant="outline"
                className="flex-1 h-10 border-gray-200 dark:border-nvu-line hover:bg-gray-50 dark:hover:bg-nvu-strip text-gray-700 dark:text-nvu-text-soft font-semibold text-[13px]"
                onClick={() => setContractToDelete(null)}
              >
                Cancelar
              </Button>
              <Button
                className="flex-1 h-10 bg-red-600 hover:bg-red-700 text-white font-semibold text-[13px]"
                onClick={async () => {
                  try {
                    await deleteContract(contractToDelete);
                    setContractToDelete(null);
                    setSuccessMsg("Operação excluída com sucesso.");
                    setTimeout(() => setSuccessMsg(""), 3000);
                  } catch {
                    // Context already reports the precise error.
                  }
                }}
              >
                Excluir
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default React.memo(ContractsTab);
