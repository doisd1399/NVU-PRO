import React, { useEffect, useRef, useState } from "react";
import { kinds, labels, type Transport } from "../../../functions/src/intelligenceModel";
import { registerOptionModal } from "../../lib/optionModalStack";
import { BottomSheet } from "../ui/BottomSheet";
import "../../styles/NvuKit.css";

/** Veículos em 3D: Truck, cavalo mecânico (carreta) e ônibus. As larguras deixam os três na mesma escala. */
const ART: Record<Transport, { file: string; width: number }> = { truck: { file: "truck", width: 86 }, carreta: { file: "cav", width: 76 }, onibus: { file: "onibus", width: 104 } };
export function Vehicle3D({ type, scale = 1, dim }: { type: Transport; scale?: number; dim?: boolean }) {
  const { file, width } = ART[type], w = Math.round(width * scale);
  return <span className={`nk-veh is-${file}${dim ? " is-dim" : ""}`} style={{ "--w": `${w}px` } as React.CSSProperties} aria-hidden="true"><img src={`/assets/intelligence/v-${file}.webp`} alt="" width={w} loading="lazy" /><i /></span>;
}

/** Escolha obrigatória do tipo: três peças lado a lado, sem nada marcado até a pessoa tocar. */
export function VehicleTypeTiles({ value, onChange, compact, label = "Tipo do veículo" }: {
  value: Transport | ""; onChange: (type: Transport) => void; compact?: boolean; label?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const move = (event: React.KeyboardEvent, index: number) => {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + kinds.length) % kinds.length;
    onChange(kinds[next]);
    ref.current?.querySelectorAll<HTMLButtonElement>("button")[next]?.focus();
  };
  return <div ref={ref} className={`nk-types${compact ? " is-compact" : ""}`} role="radiogroup" aria-label={label}>
    {kinds.map((type, index) => <button key={type} type="button" role="radio" aria-checked={value === type} tabIndex={value === type || (!value && index === 0) ? 0 : -1}
      className="nk-cut" onClick={() => onChange(type)} onKeyDown={event => move(event, index)}>
      <Vehicle3D type={type} scale={compact ? .72 : .95} dim={!!value && value !== type} /><span>{labels[type]}</span>
    </button>)}
  </div>;
}

/** Folha "Que tipo é o …?": aparece quando um veículo antigo, sem tipo, vai ser usado. Só confirma depois da escolha. */
export function VehicleTypeSheet({ name, confirmLabel, hint = "Este veículo foi cadastrado antes dos tipos existirem. Informe uma vez e ele fica salvo na frota e no NVU Intelligence.", onSave, onClose }: {
  name: string; confirmLabel: string; hint?: string; onSave: (type: Transport) => Promise<void> | void; onClose: () => void;
}) {
  const [type, setType] = useState<Transport | "">(""), [saving, setSaving] = useState(false);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => { const modal = registerOptionModal(() => closeRef.current()); return () => modal.dispose(); }, []);
  const confirm = async () => {
    if (!type || saving) return;
    setSaving(true);
    try { await onSave(type); } catch { /* quem salva já mostra o erro; a folha continua aberta para tentar de novo */ } finally { setSaving(false); }
  };
  return <BottomSheet kicker="Tipo do veículo" ariaLabel={`Que tipo é o ${name}?`} closeLabel="Fechar tipo do veículo" onClose={() => closeRef.current()}>
    <div className="nk nk-ask">
      <h3 className="nk-h">Que tipo é o {name}?</h3>
      <p>{hint}</p>
      <VehicleTypeTiles value={type} onChange={setType} />
      <button type="button" className="nk-btn" disabled={!type || saving} onClick={() => void confirm()}>{saving ? "Salvando…" : confirmLabel}</button>
    </div>
  </BottomSheet>;
}
