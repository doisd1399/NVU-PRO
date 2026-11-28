import React from "react";
import { Camera } from "lucide-react";

/**
 * Aviso do motorista com operação em andamento e veículo sem foto. A foto aparece no Ranking e no perfil; sem ela o
 * veículo some desses lugares. O botão leva direto ao envio (ou abre a operação, onde está o seletor de foto).
 */
export function VehiclePhotoReminder({ vehicleName, actionLabel, onAdd, onLater }: { vehicleName?: string; actionLabel: string; onAdd: () => void; onLater: () => void }) {
  return <section role="status" data-testid="vehicle-photo-reminder" aria-label="Foto do veículo pendente"
    className="flex items-start gap-3 rounded-2xl border border-amber-300/70 bg-amber-50 p-3.5 text-[13px] text-amber-950 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-100">
    <Camera size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
    <div className="min-w-0 flex-1">
      <strong className="block text-[13.5px]">Adicione a foto do veículo</strong>
      <p className="mt-0.5 leading-snug opacity-90">{vehicleName ? `${vehicleName} está` : "Seu veículo está"} em operação, mas ainda não tem foto. Ela aparece no Ranking e no seu perfil.</p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <button type="button" onClick={onAdd} className="rounded-xl bg-amber-600 px-3.5 py-2 text-[12.5px] font-bold text-white active:scale-[.98] dark:bg-amber-500 dark:text-amber-950">{actionLabel}</button>
        <button type="button" onClick={onLater} className="rounded-xl px-3 py-2 text-[12.5px] font-semibold underline-offset-2 hover:underline">Depois</button>
      </div>
    </div>
  </section>;
}
