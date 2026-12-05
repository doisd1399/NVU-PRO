import React, { useEffect, useState } from "react";
import { Landmark } from "lucide-react";
import { toast } from "sonner";
import { competitionService } from "../../../services/competitionService";
import { competitionErrorMessage, finishMoneyInput, maskMoneyInput, type Settings } from "../../../lib/competitions";
import { PIX_LABEL, normalizePixKey, parseMoneyToCents, type PixType } from "../../../lib/partnerships";
import { formatPixKey } from "../../../lib/rewardPayments";
import type { MoneySettingsFull } from "../../../lib/competitionMoney";

const TYPES = Object.keys(PIX_LABEL) as PixType[];
const HINT: Record<PixType, string> = { cpf: "000.000.000-00", cnpj: "00.000.000/0000-00", phone: "(11) 91234-5678", email: "financeiro@nvu.com.br", random: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" };
type Receiver = { type: string; key: string; holder: string; city: string };

/** Conta Pix em que a NVU recebe os passes. O código Pix de cada pedido é gerado no servidor com esta chave. */
export function PixAccount({ receiver, onSaved }: { receiver: Receiver | null; onSaved: (value: Receiver | null) => void }) {
  const [editing, setEditing] = useState(!receiver), [type, setType] = useState<PixType>((receiver?.type as PixType) || "cnpj");
  const [key, setKey] = useState(""), [holder, setHolder] = useState(receiver?.holder || ""), [city, setCity] = useState(receiver?.city || "");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [confirmClear, setConfirmClear] = useState(false);
  useEffect(() => { setEditing(!receiver); setHolder(receiver?.holder || ""); setCity(receiver?.city || ""); if (receiver?.type) setType(receiver.type as PixType); }, [receiver]);
  const save = async () => {
    setError("");
    let clean: { type: PixType; key: string };
    try { clean = normalizePixKey(type, key); } catch (e) { setError(e instanceof Error ? e.message : "Chave Pix inválida."); return; }
    if (holder.trim().length < 3) { setError("Informe o nome do titular da conta."); return; }
    setBusy(true);
    try { await competitionService.savePixReceiver({ ...clean, holder: holder.trim(), city: city.trim() || "BRASIL" }); onSaved({ ...clean, holder: holder.trim(), city: city.trim() || "BRASIL" }); setKey(""); toast.success("Conta Pix salva."); }
    catch (e) { setError(competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  const clear = async () => {
    setBusy(true); setError("");
    try { await competitionService.savePixReceiver({ clear: true }); onSaved(null); setConfirmClear(false); toast.success("Conta Pix removida. A venda de passes volta ao modo de testes."); }
    catch (e) { setError(competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  return <section className="nvu-senior-form" aria-label="Conta Pix da NVU" data-testid="arena-pix-account">
    <h3>Conta Pix da NVU</h3>
    {receiver && !editing ? <div className="nvu-senior-guide">
      <span className="nvu-arena-thumb"><Landmark size={22} strokeWidth={1.5} aria-hidden="true" /></span>
      <div><strong>{receiver.holder}</strong><small>{PIX_LABEL[receiver.type as PixType] || "Chave"} · {formatPixKey(receiver.type, receiver.key)}</small><small>{receiver.city}</small></div>
      <div className="nvu-senior-guide-actions">
        <button type="button" className="nvu-senior-mini" disabled={busy} onClick={() => setEditing(true)}>Alterar</button>
        {confirmClear ? <button type="button" className="nvu-senior-mini" data-tone="danger" disabled={busy} onClick={() => void clear()}>Confirmar remoção</button>
          : <button type="button" className="nvu-senior-mini" data-tone="danger" disabled={busy} onClick={() => setConfirmClear(true)}>Remover</button>}
      </div>
    </div> : <>
      <p>Os pagamentos dos passes caem nesta conta. Quem compra vê o nome do titular no app do banco.</p>
      <div className="nvu-senior-field"><span>Tipo da chave</span><div className="nvu-arena-seg" role="radiogroup" aria-label="Tipo da chave Pix">{TYPES.map(item => <button type="button" role="radio" aria-checked={type === item} data-on={type === item ? "1" : "0"} key={item} onClick={() => { setType(item); setError(""); }}>{PIX_LABEL[item]}</button>)}</div></div>
      <label className="nvu-senior-field"><span>Chave Pix</span><input value={key} onChange={e => { setKey(e.target.value); setError(""); }} placeholder={HINT[type]} autoComplete="off" inputMode={type === "email" || type === "random" ? "text" : "tel"} /></label>
      <label className="nvu-senior-field"><span>Nome do titular</span><input value={holder} maxLength={60} onChange={e => setHolder(e.target.value)} placeholder="Ex.: NVU Tecnologia Ltda" /></label>
      <label className="nvu-senior-field"><span>Cidade</span><input value={city} maxLength={40} onChange={e => setCity(e.target.value)} placeholder="Ex.: São Paulo" /></label>
      <div className="nvu-arena-actions">
        {receiver ? <button type="button" className="nvu-senior-mini" disabled={busy} onClick={() => { setEditing(false); setError(""); }}>Cancelar</button> : null}
        <button type="button" className="nvu-senior-mini" data-tone="accent" disabled={busy || !key.trim()} onClick={() => void save()}>{busy ? "Salvando…" : "Salvar conta Pix"}</button>
      </div>
    </>}
    {error ? <p className="nvu-senior-error" role="alert">{error}</p> : null}
  </section>;
}


/** Venda de passes: preço e cobrança (testes ou Pix real). O comprador envia o comprovante e a NVU aprova em Conferir. */
function PassCard({ settings, pixReady }: { settings: Settings | null; pixReady: boolean }) {
  const [price, setPrice] = useState(""), [mode, setMode] = useState<"test" | "live">("test"), [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => { if (!settings) return; setPrice(settings.passPriceCents != null ? finishMoneyInput((settings.passPriceCents / 100).toFixed(2).replace(".", ",")) : ""); setMode(settings.financeMode); }, [settings]);
  const save = async () => {
    setBusy(true); setError("");
    try {
      const cents = price.trim() ? parseMoneyToCents(price) : null;
      if (mode === "live" && cents == null) throw new Error("Defina o preço do passe para cobrar de verdade.");
      await competitionService.saveSettings({ passPriceCents: cents, financeMode: mode, sponsorContact: settings?.sponsorContact || null });
      toast.success("Passes salvos.");
    } catch (e) { setError(e instanceof Error && !("code" in e) ? e.message : competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  const live = mode === "live" && pixReady;
  return <section className="nvu-senior-form" aria-label="Venda de passes" data-testid="arena-pass-price">
    <h3>Venda de passes</h3>
    <label className="nvu-senior-field"><span>Preço de cada passe (R$)</span><input inputMode="decimal" value={price} placeholder="15,00" onChange={e => setPrice(maskMoneyInput(e.target.value))} onBlur={() => setPrice(value => value ? finishMoneyInput(value) : value)} /></label>
    <div className="nvu-senior-field"><span>Cobrança</span><div className="nvu-arena-seg" role="radiogroup" aria-label="Cobrança dos passes">{([["test", "Testes"], ["live", "Real (Pix)"]] as const).map(([id, label]) => <button type="button" role="radio" aria-checked={mode === id} data-on={mode === id ? "1" : "0"} key={id} onClick={() => setMode(id)}>{label}</button>)}</div></div>
    <p data-testid="arena-pay-state">{live ? "Pix na conta da NVU. O app confere o comprovante; o que não confere vai para Conferir." : mode === "live" ? "Cadastre a conta Pix para cobrar de verdade. Até lá, é teste." : "Teste: nenhum pagamento real."}</p>
    {error ? <p className="nvu-senior-error" role="alert">{error}</p> : null}
    <button type="button" className="nvu-senior-mini" data-tone="accent" disabled={busy} onClick={() => void save()}>{busy ? "Salvando…" : "Salvar passes"}</button>
  </section>;
}

/** Chave do dinheiro nas disputas e eventos. Ligar exige a confirmação da validação jurídica; desligar é imediato. */
function MoneyCard({ settings, passLive, onLoaded }: { settings: MoneySettingsFull | null; passLive: boolean; onLoaded: (settings: MoneySettingsFull) => void }) {
  const [on, setOn] = useState(false), [ack, setAck] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => { if (settings) setOn(settings.enabled); }, [settings]);
  if (!settings) return <section className="nvu-senior-form" aria-label="Dinheiro nas disputas"><h3>Dinheiro nas disputas</h3><div className="nvu-senior-empty">Carregando…</div></section>;
  const turningOn = on && !settings.enabled, changed = on !== settings.enabled;
  const save = async () => {
    setBusy(true); setError("");
    try { const result = await competitionService.saveMoneySettings({ ...settings, enabled: on }); onLoaded(result.settings); setAck(false); toast.success(on ? "Dinheiro ligado nas disputas e eventos." : "Dinheiro desligado."); }
    catch (e) { setError(e instanceof Error && !("code" in e) ? e.message : competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  return <section className="nvu-senior-form" aria-label="Dinheiro nas disputas" data-testid="arena-money-switch">
    <h3>Dinheiro nas disputas e eventos</h3>
    <div className="nvu-arena-seg" role="radiogroup" aria-label="Dinheiro nas disputas">{([[false, "Desligado"], [true, "Ligado"]] as const).map(([value, label]) => <button type="button" role="radio" aria-checked={on === value} data-on={on === value ? "1" : "0"} key={label} onClick={() => setOn(value)}>{label}</button>)}</div>
    <p data-testid="money-state">{settings.enabled
      ? `Ligado: desafios com valor e eventos com pote liberados. ${passLive ? "" : "Pagamentos simulados enquanto os passes estão em teste."}`
      : "Desligado: ninguém paga nem recebe em disputas."}</p>
    {turningOn ? <label className="nvu-arena-check"><input type="checkbox" checked={ack} onChange={e => setAck(e.target.checked)} /><span>Confirmo que a validação jurídica, os termos e o meio de pagamento (Fase 0 do plano) foram concluídos.</span></label> : null}
    {error ? <p className="nvu-senior-error" role="alert">{error}</p> : null}
    {changed ? <button type="button" className="nvu-senior-mini" data-tone="accent" disabled={busy || (turningOn && !ack)} onClick={() => void save()}>{busy ? "Salvando…" : on ? "Ligar o dinheiro" : "Desligar o dinheiro"}</button> : null}
  </section>;
}

/** Ajustes da Arena: dinheiro, conta Pix, passes e regras. Tudo com o padrão pronto: só mexe quem precisa. */
export function ArenaSettingsTab() {
  const [settings, setSettings] = useState<Settings | null>(null), [receiver, setReceiver] = useState<Receiver | null>(null), [ready, setReady] = useState(false), [money, setMoney] = useState<MoneySettingsFull | null>(null);
  useEffect(() => competitionService.subscribeSettings({ onData: value => setSettings(value), onError: () => undefined }), []);
  useEffect(() => { let alive = true; competitionService.loadPixReceiver().then(value => { if (alive) { setReceiver(value); setReady(true); } }, () => { if (alive) setReady(true); }); return () => { alive = false; }; }, []);
  useEffect(() => { let alive = true; competitionService.moneyConfigFull().then(result => { if (alive) setMoney(result.settings); }, () => undefined); return () => { alive = false; }; }, []);
  const pixReady = Boolean(receiver) || settings?.pixReady === true, passLive = settings?.financeMode === "live" && pixReady;
  return <>
    <MoneyCard settings={money} passLive={passLive} onLoaded={setMoney} />
    {ready ? <PixAccount receiver={receiver} onSaved={setReceiver} /> : <div className="nvu-senior-empty">Carregando…</div>}
    <PassCard settings={settings} pixReady={pixReady} />
  </>;
}
