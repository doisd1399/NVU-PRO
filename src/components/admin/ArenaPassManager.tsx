import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  Ban,
  Building2,
  CheckCircle2,
  Clock3,
  History,
  RefreshCw,
  Search,
  ShieldCheck,
  Truck,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import {
  getArenaPassId,
  grantArenaPass,
  revokeArenaPass,
  searchArenaPassTargets,
  subscribeArenaPassAudits,
  subscribeArenaPasses,
  type ArenaPassAuditRecord,
  type ArenaPassRecord,
  type ArenaPassTarget,
  type ArenaPassTargetType,
} from "../../services/arenaPassService";

type StatusFilter = "all" | "active" | "revoked";

const toDate = (value: unknown): Date | null => {
  if (!value) return null;
  const candidate = value as { toDate?: () => Date; seconds?: number };
  if (typeof candidate.toDate === "function") return candidate.toDate();
  if (typeof candidate.seconds === "number") {
    return new Date(candidate.seconds * 1000);
  }
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
};

const formatDate = (value: unknown) => {
  const date = toDate(value);
  return date
    ? date.toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
};

const targetLabel = (type: ArenaPassTargetType) =>
  type === "company" ? "Empresa" : "Motorista";

const actionLabel = (action: ArenaPassAuditRecord["action"]) => {
  if (action === "revoked") return "Passe revogado";
  if (action === "regranted") return "Passe reativado";
  return "Passe concedido";
};

export default function ArenaPassManager() {
  const [passes, setPasses] = useState<ArenaPassRecord[]>([]);
  const [auditEvents, setAuditEvents] = useState<ArenaPassAuditRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [targetType, setTargetType] = useState<ArenaPassTargetType>("driver");
  const [lookupTerm, setLookupTerm] = useState("");
  const [note, setNote] = useState("");
  const [searchResults, setSearchResults] = useState<ArenaPassTarget[]>([]);
  const [searching, setSearching] = useState(false);
  const [busyTargetId, setBusyTargetId] = useState("");
  const [busyPassId, setBusyPassId] = useState("");
  const [confirmingPassId, setConfirmingPassId] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [listSearch, setListSearch] = useState("");

  useEffect(() => {
    const stopPasses = subscribeArenaPasses(
      (nextPasses) => {
        setPasses(nextPasses);
        setLoading(false);
        setLoadError("");
      },
      (error) => {
        console.error("[NVU Arena Beta] Falha ao carregar passes:", error);
        setLoading(false);
        setLoadError("Não foi possível carregar os passes. Verifique sua autorização e tente novamente.");
      },
    );
    const stopAudit = subscribeArenaPassAudits(
      setAuditEvents,
      (error) => {
        console.error("[NVU Arena Beta] Falha ao carregar auditoria:", error);
      },
    );

    return () => {
      stopPasses();
      stopAudit();
    };
  }, []);

  const activeCount = useMemo(
    () => passes.filter((pass) => pass.status === "active").length,
    [passes],
  );
  const revokedCount = useMemo(
    () => passes.filter((pass) => pass.status === "revoked").length,
    [passes],
  );

  const filteredPasses = useMemo(() => {
    const term = listSearch.trim().toLocaleLowerCase("pt-BR");
    return passes.filter((pass) => {
      const matchesStatus =
        statusFilter === "all" || pass.status === statusFilter;
      const matchesSearch =
        !term ||
        [pass.targetName, pass.targetEmail, pass.targetId]
          .some((value) => String(value || "").toLocaleLowerCase("pt-BR").includes(term));
      return matchesStatus && matchesSearch;
    });
  }, [listSearch, passes, statusFilter]);

  const handleSearch = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (lookupTerm.trim().length < 2) {
      toast.error("Digite pelo menos 2 caracteres para pesquisar.");
      return;
    }

    setSearching(true);
    setSearchResults([]);
    try {
      const results = await searchArenaPassTargets(targetType, lookupTerm);
      setSearchResults(results);
      if (results.length === 0) {
        toast.info(
          targetType === "company"
            ? "Nenhuma empresa ativa encontrada."
            : "Nenhum motorista encontrado. Tente o e-mail ou ID exato.",
        );
      }
    } catch (error) {
      console.error("[NVU Arena Beta] Falha na pesquisa:", error);
      toast.error("Não foi possível pesquisar este cadastro.");
    } finally {
      setSearching(false);
    }
  };

  const handleGrant = async (target: ArenaPassTarget) => {
    const passId = getArenaPassId(target.type, target.id);
    const currentPass = passes.find((pass) => pass.id === passId);
    if (currentPass?.status === "active") {
      toast.info("Este cadastro já possui passe ativo.");
      return;
    }

    setBusyTargetId(target.id);
    try {
      await grantArenaPass(target, note);
      toast.success(
        currentPass ? "Passe reativado com sucesso." : "Passe concedido com sucesso.",
      );
      setNote("");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Não foi possível conceder o passe.",
      );
    } finally {
      setBusyTargetId("");
    }
  };

  const handleRevoke = async (pass: ArenaPassRecord) => {
    setBusyPassId(pass.id);
    try {
      await revokeArenaPass(pass.id);
      toast.success("Passe revogado. O acesso será bloqueado na próxima validação.");
      setConfirmingPassId("");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Não foi possível revogar o passe.",
      );
    } finally {
      setBusyPassId("");
    }
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-300">
      <div className="rounded-[22px] border border-slate-200/70 bg-white/90 p-4 shadow-sm dark:border-slate-800 dark:bg-[#121213] sm:p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300">
            <ShieldCheck size={22} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Gerenciamento de Passes — Arena Beta
              </h2>
              <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-300">
                Acesso controlado
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Conceda acesso individual a motoristas ou acesso próprio a empresas. Os passes não vencem automaticamente e podem ser revogados a qualquer momento.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-[#121213]">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Total</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{passes.length}</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/20">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">Ativos</p>
          <p className="mt-1 text-2xl font-bold text-emerald-800 dark:text-emerald-200">{activeCount}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-[#121213]">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Revogados</p>
          <p className="mt-1 text-2xl font-bold text-slate-700 dark:text-slate-200">{revokedCount}</p>
        </div>
      </div>

      <section className="rounded-[22px] border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-[#121213] sm:p-5">
        <div className="mb-4 flex items-center gap-2">
          <Activity size={18} className="text-indigo-600 dark:text-indigo-300" />
          <h3 className="font-bold text-slate-900 dark:text-white">Conceder novo passe</h3>
        </div>
        <form onSubmit={handleSearch} className="space-y-3">
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Tipo de cadastro</span>
            <select
              value={targetType}
              onChange={(event) => {
                setTargetType(event.target.value as ArenaPassTargetType);
                setSearchResults([]);
              }}
              className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            >
              <option value="driver">Motorista (passe individual)</option>
              <option value="company">Empresa (passe independente)</option>
            </select>
          </label>

          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 dark:border-slate-700 dark:bg-slate-900">
              <Search size={17} className="shrink-0 text-slate-400" />
              <input
                value={lookupTerm}
                onChange={(event) => setLookupTerm(event.target.value)}
                placeholder={targetType === "company" ? "Nome ou ID da empresa" : "Nome, e-mail ou ID do motorista"}
                className="min-w-0 flex-1 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-white"
              />
            </label>
            <button
              type="submit"
              disabled={searching}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
            >
              <Search size={16} />
              {searching ? "Pesquisando..." : "Pesquisar"}
            </button>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Observação administrativa (opcional)</span>
            <input
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={500}
              placeholder="Ex.: grupo inicial de testes da Arena"
              className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </label>
        </form>

        {searchResults.length > 0 && (
          <div className="mt-4 space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Resultados encontrados</p>
            {searchResults.map((target) => {
              const passId = getArenaPassId(target.type, target.id);
              const existingPass = passes.find((pass) => pass.id === passId);
              const isActive = existingPass?.status === "active";
              const isBusy = busyTargetId === target.id;
              return (
                <div key={target.id} className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-start gap-2.5">
                    {target.type === "company" ? <Building2 size={18} className="mt-0.5 shrink-0 text-slate-500" /> : <UserRound size={18} className="mt-0.5 shrink-0 text-slate-500" />}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-slate-900 dark:text-white">{target.name}</p>
                      <p className="break-all text-xs text-slate-500 dark:text-slate-400">{target.email || "Sem e-mail"} · ID: {target.id}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isActive || isBusy}
                    onClick={() => void handleGrant(target)}
                    className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 text-xs font-bold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 dark:disabled:bg-slate-700 dark:disabled:text-slate-400"
                  >
                    {isBusy ? <RefreshCw size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                    {isBusy ? "Salvando..." : isActive ? "Passe ativo" : existingPass ? "Reativar passe" : "Conceder passe"}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="rounded-[22px] border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-[#121213] sm:p-5">
        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck size={18} className="text-indigo-600 dark:text-indigo-300" />
            <h3 className="font-bold text-slate-900 dark:text-white">Passes atribuídos</h3>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              value={listSearch}
              onChange={(event) => setListSearch(event.target.value)}
              placeholder="Filtrar por nome, e-mail ou ID"
              className="h-10 min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white sm:w-56"
            />
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
              className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            >
              <option value="all">Todos os status</option>
              <option value="active">Ativos</option>
              <option value="revoked">Revogados</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
            <RefreshCw size={16} className="animate-spin" /> Carregando passes...
          </div>
        ) : loadError ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/20 dark:text-rose-300">
            {loadError}
          </div>
        ) : filteredPasses.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 px-4 py-10 text-center dark:border-slate-700">
            <ShieldCheck size={28} className="mx-auto mb-2 text-slate-400" />
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">Nenhum passe encontrado.</p>
            <p className="mt-1 text-xs text-slate-500">Os passes concedidos aparecerão aqui.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {filteredPasses.map((pass) => {
              const isConfirming = confirmingPassId === pass.id;
              const isBusy = busyPassId === pass.id;
              return (
                <div key={pass.id} className="flex flex-col gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {pass.targetType === "company" ? <Building2 size={17} /> : <Truck size={17} />}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-slate-900 dark:text-white">{pass.targetName}</p>
                        <span className="rounded-full border border-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-500 dark:border-slate-700 dark:text-slate-400">{targetLabel(pass.targetType)}</span>
                        {pass.status === "active" ? (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">ATIVO</span>
                        ) : (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">REVOGADO</span>
                        )}
                      </div>
                      <p className="mt-1 break-all text-[11px] text-slate-500 dark:text-slate-400">{pass.targetEmail || "Sem e-mail"} · ID: {pass.targetId}</p>
                      <p className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                        <Clock3 size={12} /> Concedido em {formatDate(pass.grantedAt)} · Sem vencimento
                      </p>
                      {pass.note && <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Obs.: {pass.note}</p>}
                    </div>
                  </div>
                  {pass.status === "active" && (
                    <div className="flex shrink-0 items-center gap-2">
                      {isConfirming ? (
                        <>
                          <button type="button" onClick={() => setConfirmingPassId("")} className="h-9 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300">Cancelar</button>
                          <button type="button" disabled={isBusy} onClick={() => void handleRevoke(pass)} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-rose-600 px-3 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-60">
                            <Ban size={14} /> {isBusy ? "Revogando..." : "Confirmar revogação"}
                          </button>
                        </>
                      ) : (
                        <button type="button" onClick={() => setConfirmingPassId(pass.id)} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-rose-200 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-300 dark:hover:bg-rose-950/20">
                          <Ban size={14} /> Revogar
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="rounded-[22px] border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-[#121213] sm:p-5">
        <div className="mb-3 flex items-center gap-2">
          <History size={18} className="text-slate-500" />
          <h3 className="font-bold text-slate-900 dark:text-white">Histórico administrativo</h3>
        </div>
        {auditEvents.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 px-4 py-6 text-center text-xs text-slate-500 dark:border-slate-700">Nenhuma movimentação registrada ainda.</p>
        ) : (
          <div className="space-y-2">
            {auditEvents.slice(0, 12).map((event) => (
              <div key={event.id} className="flex flex-col gap-1 rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-800 dark:text-slate-100">{actionLabel(event.action)} · {event.targetName}</p>
                  <p className="break-all text-[10px] text-slate-500 dark:text-slate-400">{targetLabel(event.targetType)} · ID: {event.targetId}</p>
                </div>
                <div className="shrink-0 text-[10px] text-slate-500 dark:text-slate-400">
                  {formatDate(event.createdAt)} · Admin: {event.actorId}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
