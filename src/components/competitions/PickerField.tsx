import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, X } from "lucide-react";
import { registerOptionModal } from "../../lib/optionModalStack";

export type PickOption = { value: string; label: string; hint?: string };

/** Folha de escolha: lista de opções com a atual marcada. Fecha ao escolher, no X, fora da folha e no Esc/voltar do Android. */
function PickSheet({ title, value, options, onPick, onClose }: { title: string; value: string; options: PickOption[]; onPick: (value: string) => void; onClose: () => void }) {
  const id = useId(), panel = useRef<HTMLDivElement>(null), closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    const modal = registerOptionModal(() => closeRef.current());
    const previous = document.activeElement as HTMLElement | null;
    const frame = requestAnimationFrame(() => (panel.current?.querySelector<HTMLElement>('[aria-selected="true"]') || panel.current)?.focus({ preventScroll: false }));
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && modal.isTop()) { event.preventDefault(); event.stopImmediatePropagation(); closeRef.current(); } };
    document.addEventListener("keydown", onKey, true);
    return () => { cancelAnimationFrame(frame); document.removeEventListener("keydown", onKey, true); modal.dispose(); if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, []);
  return createPortal(<div className="arena arena-dt-overlay" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="arena-dt arena-sel" role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} ref={panel} data-testid="pick-sheet">
      <span className="arena-dt-grip" aria-hidden="true" />
      <header className="arena-sel-head"><strong id={id}>{title}</strong><button type="button" className="arena-dt-x" aria-label="Fechar" onClick={onClose}><X size={18} aria-hidden="true" /></button></header>
      <div className="arena-sel-list" role="listbox" aria-label={title}>
        {options.map(option => <button type="button" role="option" key={option.value} aria-selected={option.value === value} data-on={option.value === value ? "1" : "0"} onClick={() => onPick(option.value)}>
          <span><b>{option.label}</b>{option.hint ? <small>{option.hint}</small> : null}</span>{option.value === value ? <Check size={18} aria-hidden="true" /> : null}
        </button>)}
      </div>
    </div>
  </div>, document.body);
}

/**
 * Escolha de uma opção numa folha elegante (substitui o <select> nativo, que no celular abre a roda do sistema).
 * `variant` só escolhe a família de estilos do lugar onde o campo aparece: Arena, janelas da Arena (cmp) ou Painel Sênior.
 */
export function PickerField({ label, value, options, onChange, variant = "arena", title, placeholder = "Escolher", testId, disabled }: {
  label: string; value: string; options: PickOption[]; onChange: (value: string) => void; variant?: "arena" | "cmp" | "senior"; title?: string; placeholder?: string; testId?: string; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false), current = options.find(option => option.value === value);
  const wrap = variant === "cmp" ? "cmp-field" : variant === "senior" ? "nvu-senior-field" : "arena-field", input = variant === "cmp" ? "cmp-input" : variant === "senior" ? "nvu-senior-input" : "arena-input";
  return <div className={wrap}>
    <span>{label}</span>
    <button type="button" className={`${input} arena-sel-trigger`} data-empty={current ? "0" : "1"} aria-haspopup="dialog" aria-expanded={open} aria-label={`${label}: ${current?.label ?? placeholder}`} data-testid={testId} disabled={disabled} onClick={() => setOpen(true)}>
      <span className="arena-sel-t">{current?.label ?? placeholder}</span><ChevronDown size={18} aria-hidden="true" />
    </button>
    {open ? <PickSheet title={title || label} value={value} options={options} onPick={next => { onChange(next); setOpen(false); }} onClose={() => setOpen(false)} /> : null}
  </div>;
}

/** Metas de viagens da Corrida (1 a 50): opções redondas; a atual entra na lista se não for uma delas. */
export function raceGoalOptions(current: string): PickOption[] {
  const base = [5, 10, 15, 20, 25, 30, 40, 50], now = Math.round(Number(current));
  const all = Number.isFinite(now) && now >= 1 && now <= 50 && !base.includes(now) ? [...base, now].sort((a, b) => a - b) : base;
  return all.map(n => ({ value: String(n), label: `${n} viagens` }));
}
