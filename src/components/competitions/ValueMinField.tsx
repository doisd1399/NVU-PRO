import React, { useState } from "react";
import { Plus, X } from "lucide-react";
import { finishMoneyInput, maskMoneyInput } from "../../lib/competitions";

type Variant = "arena" | "cmp" | "senior";
const CLASSES: Record<Variant, { button: string; field: string; input: string; note: string }> = {
  arena: { button: "arena-more", field: "arena-field", input: "arena-input", note: "arena-note" },
  cmp: { button: "b2p-btn", field: "cmp-field", input: "cmp-input", note: "cmp-note" },
  senior: { button: "nvu-arena-more", field: "nvu-senior-field", input: "", note: "nvu-senior-note" },
};

/**
 * Valor MÍNIMO por viagem: só contam viagens com esse valor ou mais. Começa como um botão ("Definir valor mínimo por viagem"); ao tocar vira
 * o campo de digitação, que coloca os pontos e a vírgula sozinho (10000 → 10.000,00). "Remover" volta ao botão e tira o mínimo.
 */
export function ValueMinField({ value, onChange, symbol, variant = "arena", error }: { value: string; onChange: (value: string) => void; symbol: string; variant?: Variant; error?: string }) {
  const [open, setOpen] = useState(Boolean(value));
  const css = CLASSES[variant];
  if (!open) return <button type="button" className={css.button} data-v={variant === "cmp" ? "ghost" : undefined} data-block={variant === "cmp" ? "1" : undefined} onClick={() => setOpen(true)} aria-label="Definir valor mínimo por viagem">
    <span>Definir valor mínimo por viagem</span><Plus size={18} aria-hidden="true" /></button>;
  return <div className={css.field} style={{ display: "grid", gap: 6 }}>
    <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>Valor mínimo por viagem ({symbol})
      <button type="button" className="arena-link" style={{ fontSize: 13, display: "inline-flex", alignItems: "center", gap: 4 }} onClick={() => { onChange(""); setOpen(false); }} aria-label="Remover valor mínimo"><X size={14} aria-hidden="true" />Remover</button></span>
    <input className={css.input} inputMode="decimal" autoFocus={!value} value={value} placeholder="0,00" aria-label="Valor mínimo por viagem"
      onChange={event => onChange(maskMoneyInput(event.target.value))} onBlur={() => onChange(finishMoneyInput(value))} />
    {error ? <small className={css.note} data-tone="bad" role="alert">{error}</small> : <small className={css.note}>{value ? `Só contam viagens de ${symbol} ${value} ou mais. Abaixo disso, a viagem não conta.` : "Só contam viagens com esse valor ou mais."}</small>}
  </div>;
}
