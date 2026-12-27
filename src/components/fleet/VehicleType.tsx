import React, { useEffect, useRef, useState } from "react";
import { kinds, labels, type Transport } from "../../../functions/src/intelligenceModel";
import { registerOptionModal } from "../../lib/optionModalStack";
import { BottomSheet } from "../ui/BottomSheet";
import "../../styles/NvuKit.css";

/** Silhuetas laterais, todas na mesma altura (44) para o comprimento diferenciar Truck, Ônibus e Carreta. */
const SHAPES: Record<Transport, { width: number; wheels: number[]; body: React.ReactNode }> = {
  truck: {
    width: 88, wheels: [17, 70],
    body: <><path className="f" d="M4 5h48v29H4z" /><path d="M20 5v29M36 5v29" opacity=".28" /><path className="f" d="M55 34V12h13c3 0 5 1.2 6.6 3.8L82 26v8z" /><path className="t" d="M61 24v-7h8l5 7z" /></>,
  },
  carreta: {
    width: 164, wheels: [14, 28, 42, 122, 150],
    body: <><path className="f" d="M3 6h104v26H3z" /><path d="M24 6v26M45 6v26M66 6v26M87 6v26" opacity=".28" /><path className="f" d="M117 34V9c0-2 1-3 3-3h22c4 0 6 2 7.5 5l5 13c1 2 1.5 3 1.5 5v5z" /><path className="t" d="M134 21v-9h8l4 9z" /><path d="M107 28h10" /></>,
  },
  onibus: {
    width: 134, wheels: [28, 40, 108],
    body: <><path className="f" d="M10 6h108c5 0 7 2 8 6l3 14v8H4V12c0-4 2-6 6-6z" /><path className="t" d="M11 12h15v9H11zM31 12h15v9H31zM51 12h15v9H51zM71 12h15v9H71zM111 12h9l2.5 11H111z" /><path d="M93 12h11v22H93z" /></>,
  },
};

export function VehicleSilhouette({ type, height = 24, dim }: { type: Transport; height?: number; dim?: boolean }) {
  const { width, wheels, body } = SHAPES[type];
  return <svg className={`nk-sil${dim ? " is-dim" : ""}`} viewBox={`0 0 ${width} 44`} style={{ height }} aria-hidden="true" focusable="false">
    {body}{wheels.map(x => <React.Fragment key={x}><circle className="f" cx={x} cy="35" r="5.6" /><circle cx={x} cy="35" r="1" /></React.Fragment>)}
  </svg>;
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
      <VehicleSilhouette type={type} height={compact ? 18 : 24} dim={value !== type} /><span>{labels[type]}</span>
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
