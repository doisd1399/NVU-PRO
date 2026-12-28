import { BackClose } from "../common/BackStep";
import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import {
  SENIOR_TRIP_REMOVAL_CONFIRMATION,
  previewSeniorMemberTripRemoval,
  removeAllMemberTripsSenior,
  type SeniorTripRemovalPreview,
} from "../../services/seniorAccountAdministrationService";

export interface RemoveMemberTripsDialogProps {
  userId: string;
  memberName: string;
  onClose: () => void;
  onRemoved?: (removed: number) => void;
}

/**
 * Painel Sênior: remoção de TODAS as viagens registradas de um participante, para quando uma
 * trapaça é identificada. Exclusão lógica (recuperável e auditada); não altera saldos, carteiras
 * nem prêmios já liberados. Exige prévia da quantidade, motivo e a frase de confirmação.
 */
export function RemoveMemberTripsDialog({ userId, memberName, onClose, onRemoved }: RemoveMemberTripsDialogProps) {
  const [preview, setPreview] = useState<SeniorTripRemovalPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);

  const loadPreview = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setPreview(await previewSeniorMemberTripRemoval(userId));
    } catch (err) {
      setPreview(null);
      setError(err instanceof Error ? err.message : "Não foi possível consultar as viagens do participante.");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => { void loadPreview(); }, [loadPreview]);

  const count = preview?.activeTrips ?? 0;
  const canConfirm = !busy && !loading && count > 0 && reason.trim().length >= 5 && typed.trim() === SENIOR_TRIP_REMOVAL_CONFIRMATION;

  const confirm = async () => {
    if (!canConfirm) return;
    setBusy(true);
    try {
      const result = await removeAllMemberTripsSenior(userId, reason.trim(), count, typed.trim());
      const removed = Number(result?.removed) || 0;
      toast.success(result?.completed === false
        ? `${removed} viagem(ns) removida(s); restam ${Number(result?.remaining) || 0}. Repita a ação para concluir.`
        : `${removed} viagem(ns) removida(s) de ${memberName}.`);
      onRemoved?.(removed);
      onClose();
    } catch (err) {
      console.error("[NVU Senior] remove all member trips failed", err);
      toast.error(err instanceof Error ? err.message : "Não foi possível remover as viagens.");
      void loadPreview();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[240] flex items-center justify-center bg-slate-950/70 p-3 backdrop-blur-sm"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="remove-trips-title"
      data-testid="remove-member-trips-dialog"
    ><BackClose onClose={onClose} busy={busy} />
      <div className="flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-red-200 bg-white shadow-2xl dark:border-red-900/50 dark:bg-nvu-surface">
        <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-white/10">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 shrink-0 text-red-600" size={20} aria-hidden="true" />
            <div>
              <h2 id="remove-trips-title" className="text-base font-bold text-slate-900 dark:text-white">Remover todas as viagens</h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-nvu-muted">{memberName}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={busy} className="rounded-xl p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-white/5" aria-label="Fechar">
            <X size={18} />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4 text-sm">
          <p className="text-xs text-slate-600 dark:text-nvu-text-soft">
            Use somente quando houver trapaça identificada. As viagens deixam de contar no histórico, nas empresas e nas competições
            (exclusão lógica, com registro de auditoria). Saldos, carteiras e prêmios já liberados <strong>não</strong> são alterados
            e nenhuma notificação é enviada.
          </p>

          {loading ? (
            <div className="flex items-center gap-2 text-xs text-slate-500"><Loader2 className="animate-spin" size={14} />Consultando viagens ativas...</div>
          ) : error ? (
            <div className="rounded-2xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/20 dark:text-red-300">
              {error}{" "}
              <button type="button" className="font-bold underline" onClick={() => void loadPreview()}>Tentar novamente</button>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-white/10 dark:bg-white/[0.03]" data-testid="remove-trips-preview">
              <p><strong>Viagens ativas a remover:</strong> <span data-testid="remove-trips-count">{count}</span>{preview?.exceedsCallLimit ? " (limite por operação; repita para concluir)" : ""}</p>
              {preview && preview.byCompany.length > 0 && (
                <ul className="mt-1.5 space-y-0.5 text-slate-600 dark:text-nvu-text-soft">
                  {preview.byCompany.map((row) => (
                    <li key={row.companyId}>{row.companyId === "sem-empresa" ? "Sem empresa" : `Empresa ${row.companyId}`}: {row.count}</li>
                  ))}
                </ul>
              )}
              {count === 0 && <p className="mt-1 text-slate-500">Este participante não possui viagens ativas.</p>}
            </div>
          )}

          <label className="block text-xs font-semibold text-slate-700 dark:text-nvu-text">
            Motivo (obrigatório)
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={3}
              maxLength={500}
              disabled={busy}
              placeholder="Ex.: trapaça identificada na competição"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2 text-sm font-normal dark:border-white/10 dark:bg-nvu-surface"
            />
          </label>

          <label className="block text-xs font-semibold text-slate-700 dark:text-nvu-text">
            Para confirmar, digite <span className="font-mono text-red-700 dark:text-red-300">{SENIOR_TRIP_REMOVAL_CONFIRMATION}</span>
            <input
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              disabled={busy}
              autoComplete="off"
              autoCapitalize="characters"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2 font-mono text-sm dark:border-white/10 dark:bg-nvu-surface"
            />
          </label>
        </div>

        <footer className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3 dark:border-white/10">
          <button type="button" onClick={onClose} disabled={busy} className="rounded-xl px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 dark:text-nvu-text-soft dark:hover:bg-white/5">Cancelar</button>
          <button
            type="button"
            onClick={() => void confirm()}
            disabled={!canConfirm}
            data-testid="remove-trips-confirm"
            className="rounded-xl bg-red-600 px-3 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
          >
            {busy ? "Removendo..." : count > 0 ? `Remover ${count} viagem(ns)` : "Remover viagens"}
          </button>
        </footer>
      </div>
    </div>
  );
}
