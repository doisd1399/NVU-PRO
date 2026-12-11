import React, { useEffect, useMemo, useState } from "react";
import {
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
  arenaBetaAccessService,
  type ArenaBetaAuditRecord,
  type ArenaBetaPassRecord,
  type ArenaBetaTarget,
  type ArenaBetaTargetType,
} from "../../../services/arenaBetaAccessService";

type Filter = "all" | "active" | "revoked";
type Props = { onBusy?: (busy: boolean) => void };

const targetLabel = (type: ArenaBetaTargetType) => type === "company" ? "Empresa" : "Motorista";
const formatDate = (value: number) =>
  value
    ? new Date(value).toLocaleString("pt-BR", {
        day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
      })
    : "—";
const actionLabel = (action: ArenaBetaAuditRecord["action"]) => {
  if (action === "revoked") return "Passe revogado";
  if (action === "regranted") return "Passe reativado";
  return "Passe concedido";
};
const targetKey = (type: ArenaBetaTargetType, id: string) => type + ":" + id;

export function ArenaBetaAccessTab({ onBusy = () => undefined }: Props) {
  const [passes, setPasses] = useState<ArenaBetaPassRecord[]>([]);
  const [audits, setAudits] = useState<ArenaBetaAuditRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [targetType, setTargetType] = useState<ArenaBetaTargetType>("driver");
  const [searchTerm, setSearchTerm] = useState("");
  const [note, setNote] = useState("");
  const [results, setResults] = useState<ArenaBetaTarget[]>([]);
  const [searching, setSearching] = useState(false);
  const [busyTarget, setBusyTarget] = useState("");
  const [busyPass, setBusyPass] = useState("");
  const [confirming, setConfirming] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [listSearch, setListSearch] = useState("");

  const refresh = async (silent = false) => {
    if (!silent) setLoading(true);
    setLoadError("");
    try {
      const response = await arenaBetaAccessService.list();
      setPasses(response.passes || []);
      setAudits(response.audits || []);
    } catch (error) {
      console.error("[NVU Arena Beta] Não foi possível carregar os passes:", error);
      setLoadError("Não foi possível carregar os passes. Confirme a sessão do Painel Sênior.");
      if (!silent) toast.error("Falha ao carregar os passes Beta.");
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const activeCount = useMemo(() => passes.filter((pass) => pass.status === "active").length, [passes]);
  const revokedCount = useMemo(() => passes.filter((pass) => pass.status === "revoked").length, [passes]);
  const filteredPasses = useMemo(() => {
    const term = listSearch.trim().toLocaleLowerCase("pt-BR");
    return passes.filter((pass) => {
      const statusMatches = filter === "all" || pass.status === filter;
      const searchMatches = !term || [pass.targetName, pass.targetEmail, pass.targetId]
        .some((value) => String(value || "").toLocaleLowerCase("pt-BR").includes(term));
      return statusMatches && searchMatches;
    });
  }, [filter, listSearch, passes]);

  const handleSearch = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (searchTerm.trim().length < 2) {
      toast.error("Digite pelo menos dois caracteres para pesquisar.");
      return;
    }
    setSearching(true);
    setResults([]);
    try {
      const response = await arenaBetaAccessService.searchTargets(targetType, searchTerm.trim());
      setResults(response.targets || []);
      if (!response.targets?.length) {
        toast.info(targetType === "company" ? "Nenhuma empresa ativa encontrada." : "Nenhum perfil de motorista ativo encontrado.");
      }
    } catch (error) {
      console.error("[NVU Arena Beta] Falha na pesquisa:", error);
      toast.error(error instanceof Error ? error.message : "Não foi possível pesquisar os cadastros.");
    } finally {
      setSearching(false);
    }
  };

  const grant = async (target: ArenaBetaTarget) => {
    const key = targetKey(target.type, target.id);
    const existing = passes.find((pass) => pass.targetType === target.type && pass.targetId === target.id);
    if (existing?.status === "active") {
      toast.info("Este perfil já possui um passe Beta ativo.");
      return;
    }
    setBusyTarget(key);
    onBusy(true);
    try {
      const response = await arenaBetaAccessService.grant(target.type, target.id, note);
      toast.success(response.action === "regranted" ? "Passe Beta reativado com sucesso." : "Passe Beta concedido com sucesso.");
      setNote("");
      await refresh(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível conceder o passe.");
    } finally {
      setBusyTarget("");
      onBusy(false);
    }
  };

  const revoke = async (pass: ArenaBetaPassRecord) => {
    const key = targetKey(pass.targetType, pass.targetId);
    setBusyPass(key);
    onBusy(true);
    try {
      await arenaBetaAccessService.revoke(pass.targetType, pass.targetId, note);
      toast.success("Passe revogado. O acesso será bloqueado na próxima validação.");
      setConfirming("");
      await refresh(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível revogar o passe.");
    } finally {
      setBusyPass("");
      onBusy(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="arena-beta-access-tab">
      <section className="nvu-senior-form">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300">
            <ShieldCheck size={22} />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Passes de acesso — Arena Beta</h3>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Liberação individual para motoristas e liberação própria para empresas. Os passes não vencem automaticamente e podem ser revogados pelo Painel Sênior.
            </p>
          </div>
        </div>
        <div className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 text-xs leading-5 text-indigo-900 dark:border-indigo-500/20 dark:bg-indigo-500/10 dark:text-indigo-200">
          Independência de acesso: conceder um passe à empresa não libera os motoristas vinculados. Cada motorista precisa de seu próprio passe Beta.
        </div>
      </section>

      <div className="grid grid-cols-3 gap-2">
        <div className="nvu-senior-mini"><span>Total</span><strong>{passes.length}</strong></div>
        <div className="nvu-senior-mini"><span>Ativos</span><strong>{activeCount}</strong></div>
        <div className="nvu-senior-mini"><span>Revogados</span><strong>{revokedCount}</strong></div>
      </div>

      <section className="nvu-senior-form">
        <div className="mb-3 flex items-center gap-2">
          <CheckCircle2 size={18} className="text-indigo-600 dark:text-indigo-300" />
          <h3 className="font-bold text-slate-900 dark:text-white">Conceder ou reativar passe</h3>
        </div>
        <form onSubmit={handleSearch} className="space-y-3">
          <label className="nvu-senior-field">
            <span>Perfil que receberá o passe</span>
            <select value={targetType} onChange={(event) => { setTargetType(event.target.value as ArenaBetaTargetType); setResults([]); }}>
              <option value="driver">Motorista — passe individual</option>
              <option value="company">Empresa — passe independente</option>
            </select>
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="nvu-senior-field flex-1">
              <span>{targetType === "company" ? "Nome ou ID da empresa" : "Nome, e-mail ou ID do motorista"}</span>
              <input value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder={targetType === "company" ? "Pesquisar empresa" : "Pesquisar motorista"} />
            </label>
            <button type="submit" disabled={searching} className="nvu-btn nvu-btn-primary self-end">
              {searching ? <RefreshCw className="animate-spin" size={16} /> : <Search size={16} />}
              {searching ? "Pesquisando…" : "Pesquisar"}
            </button>
          </div>
          <label className="nvu-senior-field">
            <span>Observação administrativa (opcional)</span>
            <input value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} placeholder="Ex.: grupo inicial de testes da Arena" />
          </label>
        </form>

        {results.length > 0 && (
          <div className="mt-4 space-y-2">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Cadastros encontrados</p>
            {results.map((target) => {
              const key = targetKey(target.type, target.id);
              const existing = passes.find((pass) => pass.targetType === target.type && pass.targetId === target.id);
              const active = existing?.status === "active";
              const busy = busyTarget === key;
              return (
                <div key={key} className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-start gap-2.5">
                    {target.type === "company" ? <Building2 size={18} className="mt-0.5 shrink-0 text-slate-500" /> : <UserRound size={18} className="mt-0.5 shrink-0 text-slate-500" />}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-slate-900 dark:text-white">{target.name}</p>
                      <p className="break-all text-xs text-slate-500 dark:text-slate-400">{target.email || "Sem e-mail"} · ID: {target.id}</p>
                    </div>
                  </div>
                  <button type="button" disabled={active || busy} onClick={() => void grant(target)} className="nvu-btn nvu-btn-primary shrink-0">
                    {busy ? <RefreshCw size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                    {busy ? "Salvando…" : active ? "Passe ativo" : existing ? "Reativar passe" : "Conceder passe"}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="nvu-senior-form">
        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck size={18} className="text-indigo-600 dark:text-indigo-300" />
            <h3 className="font-bold text-slate-900 dark:text-white">Passes concedidos</h3>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input value={listSearch} onChange={(event) => setListSearch(event.target.value)} placeholder="Filtrar por nome, e-mail ou ID" className="nvu-senior-input" />
            <select value={filter} onChange={(event) => setFilter(event.target.value as Filter)} className="nvu-senior-input">
              <option value="all">Todos os status</option>
              <option value="active">Ativos</option>
              <option value="revoked">Revogados</option>
            </select>
            <button type="button" onClick={() => void refresh()} className="nvu-btn nvu-btn-ghost" disabled={loading}>
              <RefreshCw size={15} className={loading ? "animate-spin" : ""} /> Atualizar
            </button>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500"><RefreshCw size={16} className="animate-spin" /> Carregando passes…</div>
        ) : loadError ? (
          <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/20 dark:text-rose-300">{loadError}</p>
        ) : filteredPasses.length === 0 ? (
          <div className="nvu-senior-empty">Nenhum passe encontrado.</div>
        ) : (
          <div className="space-y-2">
            {filteredPasses.map((pass) => {
              const key = targetKey(pass.targetType, pass.targetId);
              const isConfirming = confirming === key;
              const busy = busyPass === key;
              return (
                <div key={key} className="flex flex-col gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700 sm:flex-row sm:items-center sm:justify-between">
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
                        <Clock3 size={12} /> Concedido em {formatDate(pass.grantedAtMs)} · Sem vencimento
                      </p>
                      {pass.note && <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Obs.: {pass.note}</p>}
                      {pass.revocationNote && <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Motivo da revogação: {pass.revocationNote}</p>}
                    </div>
                  </div>
                  {pass.status === "active" && (
                    <div className="flex shrink-0 items-center gap-2">
                      {isConfirming ? (
                        <>
                          <button type="button" onClick={() => setConfirming("")} className="nvu-btn nvu-btn-ghost">Cancelar</button>
                          <button type="button" disabled={busy} onClick={() => void revoke(pass)} className="nvu-btn nvu-btn-danger">
                            <Ban size={14} /> {busy ? "Revogando…" : "Confirmar revogação"}
                          </button>
                        </>
                      ) : (
                        <button type="button" onClick={() => setConfirming(key)} className="nvu-btn nvu-btn-danger">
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

      <section className="nvu-senior-form">
        <div className="mb-3 flex items-center gap-2">
          <History size={18} className="text-slate-500" />
          <h3 className="font-bold text-slate-900 dark:text-white">Histórico administrativo</h3>
        </div>
        {audits.length === 0 ? (
          <div className="nvu-senior-empty">Nenhuma movimentação registrada.</div>
        ) : (
          <div className="space-y-2">
            {audits.slice(0, 12).map((event) => (
              <div key={event.id} className="flex flex-col gap-1 rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-800 dark:text-slate-100">{actionLabel(event.action)} · {event.targetName}</p>
                  <p className="break-all text-[10px] text-slate-500 dark:text-slate-400">{targetLabel(event.targetType)} · ID: {event.targetId}{event.note ? " · " + event.note : ""}</p>
                </div>
                <div className="shrink-0 text-[10px] text-slate-500 dark:text-slate-400">{formatDate(event.createdAtMs)} · Admin: {event.actorId}</div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
