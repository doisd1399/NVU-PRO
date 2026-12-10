import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { ModalSelect } from "../ui/ModalSelect";
import { SENIOR_TRIP_RESTORE_CONFIRMATION, listSeniorTripRemovalAudits, previewSeniorTripRestore, restoreSeniorMemberTrips, recoverSeniorBlockedAccount, restoreSeniorMemberAccess } from "../../services/seniorAccountAdministrationService";

type Audit = { auditId: string; name: string; removed: number; totalRemoved?: number; restored?: number; remaining?: number; reason: string; createdAt: string | null };
type Trip = { tripId: string; tripNumber: string | null; createdAt: string | null; companyId: string | null; value: number | null; currency: string | null };
export function RestoreMemberTripsPanel({ refreshVersion = 0 }: { refreshVersion?: number } = {}) {
  const [audits, setAudits] = useState<Audit[]>([]);
  const [audit, setAudit] = useState("");
  const [trips, setTrips] = useState<Trip[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [available, setAvailable] = useState(0);
  const [account, setAccount] = useState<any>(null);
  const [memberships, setMemberships] = useState<any[]>([]);
  const [removals, setRemovals] = useState<any[]>([]);
  const [accessConfirmed, setAccessConfirmed] = useState(false);
  const [reason, setReason] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const refresh = async (includeCompleted = showHistory, selectedAudit = audit) => {
    setBusy(true); setError("");
    try {
      const rows: Audit[] = (await listSeniorTripRemovalAudits(includeCompleted)).audits || [];
      setAudits(rows);
      await preview(rows.some(row => row.auditId === selectedAudit) ? selectedAudit : "");
    }
    catch (e) { setError(e instanceof Error ? e.message : "Falha ao consultar auditorias."); }
    finally { setBusy(false); }
  };
  useEffect(() => { void refresh(); }, [refreshVersion, showHistory]);
  const preview = async (id: string) => {
    setAudit(id); setTrips([]); setSelected([]); setAvailable(0); setAccount(null); setMemberships([]); setRemovals([]); setAccessConfirmed(false); setError("");
    if (!id) return;
    setBusy(true);
    try { const data = await previewSeniorTripRestore(id); setTrips(data.trips || []); setAvailable(Number(data.available) || 0); setAccount(data.account || null); setMemberships(data.memberships || []); setRemovals(data.removals || []); }
    catch (e) { setError(e instanceof Error ? e.message : "Falha ao consultar viagens."); }
    finally { setBusy(false); }
  };
  const restore = async () => {
    setBusy(true); setError("");
    try {
      const data = await restoreSeniorMemberTrips(audit, selected, reason.trim(), confirmation.trim());
      toast.success(`${data.restored} viagem(ns) recuperada(s). Aguarde a atualização das projeções.`);
      setReason(""); setConfirmation(""); await refresh(showHistory, audit);
    } catch (e) { setError(e instanceof Error ? e.message : "Falha na recuperação."); }
    finally { setBusy(false); }
  };
  const recoverAccess = async (removalId?: string) => {
    if (!account || !accessConfirmed || reason.trim().length < 5 || busy) return;
    setBusy(true); setError("");
    try {
      if (removalId) await restoreSeniorMemberAccess(removalId, reason.trim(), true);
      else await recoverSeniorBlockedAccount(account.uid, reason.trim(), true, account.deleted === true);
      toast.success("A recuperação foi registrada no servidor. Confira o estado atualizado.");
      setAccessConfirmed(false); await preview(audit);
    } catch (e) { setError(e instanceof Error ? e.message : "Falha ao recuperar acesso."); }
    finally { setBusy(false); }
  };
  return <section className="space-y-3 text-sm" data-testid="senior-trip-restore">
    <h3 className="font-bold">Recuperação de viagens</h3>
    <p className="text-xs text-slate-500 dark:text-nvu-muted">Somente exclusões coletivas auditadas pelo Sênior, com comprovantes e estado original preservados. Registros incompatíveis não são recuperados automaticamente.</p>
    {error && <p role="alert" className="text-red-500">{error}</p>}
    <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={showHistory} disabled={busy} onChange={e => setShowHistory(e.target.checked)}/>Mostrar histórico concluído (inclusive para recuperar perfil ou vínculo)</label>
    {!busy && audits.length === 0 && <p className="text-xs text-slate-500">Nenhuma exclusão pendente nesta lista.</p>}
    <div className="space-y-1"><span className="block">Exclusão registrada</span><ModalSelect title="Exclusões de viagens" description="Selecione o motorista e a exclusão registrada." searchable className="w-full" value={audit} disabled={busy} onChange={e => void preview(e.target.value)}>
      <option value="">Selecione uma exclusão</option>{audits.map(row => <option key={row.auditId} value={row.auditId} title={[row.createdAt?.slice(0,10), row.reason].filter(Boolean).join(" · ")}>{row.name} · {(row.remaining ?? row.removed) > 0 ? `${row.remaining ?? row.removed} viagens pendentes` : "Viagens recuperadas"}</option>)}
    </ModalSelect></div>
    <button type="button" className="rounded-lg border px-3 py-2" disabled={busy} onClick={() => void refresh()}>Atualizar</button>
    {audit && <>{account && <div className="space-y-2 rounded-xl border p-3 dark:border-white/10"><h4 className="font-bold">Perfil, conta e vínculos</h4><p>{account.name} · {account.deleted ? "Perfil excluído" : account.disabled || account.blocked ? "Conta bloqueada" : account.profileExists && account.identityExists ? "Perfil localizado" : "Identidade ou perfil ausente"}</p>
      {memberships.map(m => <p key={m.companyId} className="text-xs">{m.companyName || m.companyId} · {m.roles.join(", ") || "Sem função ativa"}</p>)}
      {!account.profileExists || !account.identityExists ? <p className="text-xs text-amber-600">Recuperação integral exige backup da identidade e do perfil original.</p> : null}
      <p className="text-xs text-slate-500">Recupere separadamente o acesso e os vínculos comprovados. Restrições independentes e alterações posteriores não são apagadas.</p>
      {((account.profileExists && account.identityExists && (account.deleted || account.blocked || account.disabled)) || removals.some(m => m.recoverable)) && <label className="flex gap-2 items-center"><input type="checkbox" checked={accessConfirmed} onChange={e => setAccessConfirmed(e.target.checked)} disabled={busy}/>Confirmo a recuperação de acesso com o motivo informado abaixo.</label>}
      {account.profileExists && account.identityExists && (account.deleted || account.blocked || account.disabled) && <button type="button" className="rounded-lg border px-3 py-2" disabled={busy || !accessConfirmed || reason.trim().length < 5} onClick={() => void recoverAccess()}>{account.deleted ? "Restaurar perfil excluído" : "Recuperar conta bloqueada"}</button>}
      {removals.map(m => <div key={m.auditId} className="rounded-lg border p-2 text-xs"><p>{m.companyName || m.companyId} · {m.roles.join(", ") || "Função anterior não comprovada"}</p><p>{m.recoverable ? "Vínculo anterior comprovado" : m.reason}</p>{m.recoverable && <button type="button" className="mt-2 rounded-lg border px-3 py-2" disabled={busy || !accessConfirmed || reason.trim().length < 5} onClick={() => void recoverAccess(m.auditId)}>Restaurar vínculo e funções originais</button>}</div>)}
      </div>}<p>{available} viagem(ns) recuperável(is). Até 100 por chamada.</p>
      <button type="button" className="rounded-lg border px-3 py-2" disabled={busy || !trips.length} onClick={() => setSelected(selected.length === trips.length ? [] : trips.map(t => t.tripId))}>{selected.length === trips.length && trips.length ? "Desmarcar todas" : "Selecionar todas desta página"}</button>
      {trips.map(t => <label className="flex items-center gap-2 rounded-xl border p-3" key={t.tripId}><input type="checkbox" disabled={busy} checked={selected.includes(t.tripId)} onChange={e => setSelected(old => e.target.checked ? [...old,t.tripId] : old.filter(id => id !== t.tripId))}/><span>Viagem {t.tripNumber || t.tripId} · {t.createdAt?.slice(0,10)}{t.value !== null ? ` · ${t.currency || ""} ${t.value}` : ""}</span></label>)}
      <label className="block">Motivo<textarea className="mt-1 w-full rounded-xl border p-2 dark:bg-nvu-surface" value={reason} maxLength={500} disabled={busy} onChange={e => setReason(e.target.value)}/></label>
      <label className="block">Digite {SENIOR_TRIP_RESTORE_CONFIRMATION}<input className="mt-1 w-full rounded-xl border p-2 dark:bg-nvu-surface" value={confirmation} disabled={busy} onChange={e => setConfirmation(e.target.value)}/></label>
      <button type="button" className="rounded-xl bg-teal-700 px-3 py-2 font-bold text-white disabled:opacity-50" disabled={busy || !selected.length || reason.trim().length < 5 || confirmation.trim() !== SENIOR_TRIP_RESTORE_CONFIRMATION} onClick={() => void restore()}>Recuperar {selected.length} viagem(ns)</button></>}
    {busy && <p role="status">Consultando servidor...</p>}
  </section>;
}
