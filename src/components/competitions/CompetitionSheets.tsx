import React, { useState } from "react";
import { toast } from "sonner";
import { Sheet } from "../AssistantPanels";
import { competitionService } from "../../services/competitionService";
import { competitionErrorMessage, type Settings } from "../../lib/competitions";
import { parseMoneyToCents } from "../../lib/partnerships";

/** Data e hora digitadas valem no horário de Brasília (o mesmo que o app mostra). */
export const brtToMs = (value: string): number => value ? Date.parse(`${value}:00-03:00`) : NaN;
export const msToBrtInput = (ms: number): string => ms ? new Date(ms - 3 * 3_600_000).toISOString().slice(0, 16) : "";

/** Configurações da organização: preço do passe, contato oficial de patrocínio e modo financeiro. */
export function SettingsSheet({ settings, onClose }: { settings: Settings | null; onClose: () => void }) {
  const [price, setPrice] = useState(settings?.passPriceCents != null ? (settings.passPriceCents / 100).toFixed(2).replace(".", ",") : "");
  const [kind, setKind] = useState<"whatsapp" | "email" | "url">(settings?.sponsorContact?.kind || "email");
  const [value, setValue] = useState(settings?.sponsorContact?.value || ""), [label, setLabel] = useState(settings?.sponsorContact?.label || "Contato oficial NVU");
  const [mode, setMode] = useState<"test" | "live">(settings?.financeMode || "test"), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const save = async () => {
    setBusy(true); setError("");
    try {
      const cents = price.trim() ? parseMoneyToCents(price) : null;
      await competitionService.saveSettings({ passPriceCents: cents, financeMode: mode, sponsorContact: value.trim() ? { label, kind, value: value.trim() } : null });
      toast.success("Configurações salvas."); onClose();
    } catch (e) { setError(competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  return <Sheet title="Configurações da organização" subtitle="Só a organização da NVU altera estes dados." onClose={onClose}>
    <div className="cmp-form">
      <label className="cmp-field"><span>Preço de cada passe (R$) — vazio usa o preço de teste (R$ 10,00 simulados)</span><input className="cmp-input" inputMode="decimal" placeholder="Ex.: 15,00" value={price} onChange={event => setPrice(event.target.value)} /></label>
      <div className="cmp-field"><span>Contato oficial para patrocínio</span>
        <div className="cmp-seg" role="radiogroup" aria-label="Tipo de contato">{([["email", "E-mail"], ["whatsapp", "WhatsApp"], ["url", "Link"]] as const).map(([id, text]) => <button type="button" role="radio" aria-checked={kind === id} key={id} data-on={kind === id ? "1" : "0"} onClick={() => setKind(id)}>{text}</button>)}</div>
        <input className="cmp-input" value={value} onChange={event => setValue(event.target.value)} placeholder={kind === "email" ? "contato@…" : kind === "whatsapp" ? "+55 21 90000-0000" : "https://…"} aria-label="Contato oficial" />
        <input className="cmp-input" value={label} onChange={event => setLabel(event.target.value)} aria-label="Nome do contato" /></div>
      <div className="cmp-field"><span>Pagamentos</span>
        <div className="cmp-seg" role="radiogroup" aria-label="Modo financeiro">{([["test", "Testes"], ["live", "Real"]] as const).map(([id, text]) => <button type="button" role="radio" aria-checked={mode === id} key={id} data-on={mode === id ? "1" : "0"} onClick={() => setMode(id)}>{text}</button>)}</div>
        <p className="cmp-note">“Real” cobra por Pix na conta da NVU cadastrada em Painel Sênior › Opções › Pagamentos da Arena. Sem a conta, tudo continua em testes.</p></div>
      {error ? <p className="cmp-note" data-tone="bad" role="alert">{error}</p> : null}
      <button type="button" className="b2p-btn" data-v="primary" data-block="1" disabled={busy} onClick={() => void save()}>{busy ? "Salvando…" : "Salvar"}</button>
    </div>
  </Sheet>;
}
