import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { ModalSelect } from "../ui/ModalSelect";
import { SENIOR_TRIP_RESTORE_CONFIRMATION, listSeniorTripRemovalAudits, previewSeniorTripRestore, restoreSeniorMemberTrips } from "../../services/seniorAccountAdministrationService";

type Audit = { auditId: string; name: string; removed: number; reason: string; createdAt: string | null };
type Trip = { tripId: string; tripNumber: string | null; createdAt: string | null; companyId: string | null; value: number | null; currency: string | null };
export function RestoreMemberTripsPanel() {
  const [audits, setAudits] = useState<Audit[]>([]);
  const [audit, setAudit] = useState("");
  const [trips, setTrips] = useState<Trip[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [available, setAvailable] = useState(0);
  const [reason, setReason] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const refresh = async () => {
    setBusy(true); setError("");
    try { setAudits((await listSeniorTripRemovalAudits()).audits || []); }
    catch (e) { setError(e instanceof Error ? e.message : "Falha ao consultar auditorias."); }
    finally { setBusy(false); }
  };
  useEffect(() => { void refresh(); }, []);
  const preview = async (id: string) => {
    setAudit(id); setTrips([]); setSelected([]); setAvailable(0); setError("");
    if (!id) return;
    setBusy(true);
    try { const data = await previewSeniorTripRestore(id); setTrips(data.trips || []); setAvailable(Number(data.available) || 0); }
    catch (e) { setError(e instanceof Error ? e.message : "Falha ao consultar viagens."); }
    finally { setBusy(false); }
  };
  const restore = async () => {
    setBusy(true); setError("");
    try {
      const data = await restoreSeniorMemberTrips(audit, selected, reason.trim(), confirmation.trim());
      toast.success(`${data.restored} viagem(ns) recuperada(s). Aguarde a atualização das projeções.`);
      setReason(""); setConfirmation(""); await preview(audit);
    } catch (e) { setError(e instanceof Error ? e.message : "Falha na recuperação."); }
    finally { setBusy(false); }
  };
  return <section className="space-y-3 text-sm" data-testid="senior-trip-restore">
    <h3 className="font-bold">Recuperação de viagens</h3>
    <p className="text-xs text-slate-500 dark:text-nvu-muted">Somente exclusões coletivas auditadas pelo Sênior, com comprovantes e estado original preservados. Registros incompatíveis não são recuperados automaticamente.</p>
    {error && <p role="alert" className="text-red-500">{error}</p>}
    <div className="space-y-1"><span className="block">Exclusão registrada</span><ModalSelect title="Exclusões de viagens" description="Selecione o motorista e a exclusão registrada." searchable className="w-full" value={audit} disabled={busy} onChange={e => void preview(e.target.value)}>
      <option value="">Selecione uma exclusão</option>{audits.map(row => <option key={row.auditId} value={row.auditId} title={[row.createdAt?.slice(0,10), row.reason].filter(Boolean).join(" · ")}>{row.name} · {row.removed} viagens</option>)}
    </ModalSelect></div>
    <button type="button" className="rounded-lg border px-3 py-2" disabled={busy} onClick={() => void (audit ? preview(audit) : refresh())}>Atualizar</button>
    {audit && <><p>{available} viagem(ns) recuperável(is). Até 100 por chamada.</p>
      <button type="button" className="rounded-lg border px-3 py-2" disabled={busy || !trips.length} onClick={() => setSelected(selected.length === trips.length ? [] : trips.map(t => t.tripId))}>{selected.length === trips.length && trips.length ? "Desmarcar todas" : "Selecionar todas desta página"}</button>
      {trips.map(t => <label className="flex items-center gap-2 rounded-xl border p-3" key={t.tripId}><input type="checkbox" disabled={busy} checked={selected.includes(t.tripId)} onChange={e => setSelected(old => e.target.checked ? [...old,t.tripId] : old.filter(id => id !== t.tripId))}/><span>Viagem {t.tripNumber || t.tripId} · {t.createdAt?.slice(0,10)}{t.value !== null ? ` · ${t.currency || ""} ${t.value}` : ""}</span></label>)}
      <label className="block">Motivo<textarea className="mt-1 w-full rounded-xl border p-2 dark:bg-nvu-surface" value={reason} maxLength={500} disabled={busy} onChange={e => setReason(e.target.value)}/></label>
      <label className="block">Digite {SENIOR_TRIP_RESTORE_CONFIRMATION}<input className="mt-1 w-full rounded-xl border p-2 dark:bg-nvu-surface" value={confirmation} disabled={busy} onChange={e => setConfirmation(e.target.value)}/></label>
      <button type="button" className="rounded-xl bg-teal-700 px-3 py-2 font-bold text-white disabled:opacity-50" disabled={busy || !selected.length || reason.trim().length < 5 || confirmation.trim() !== SENIOR_TRIP_RESTORE_CONFIRMATION} onClick={() => void restore()}>Recuperar {selected.length} viagem(ns)</button></>}
    {busy && <p role="status">Consultando servidor...</p>}
  </section>;
}
