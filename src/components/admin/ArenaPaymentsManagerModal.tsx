import React, { useEffect, useState } from "react";
import { Landmark } from "lucide-react";
import { toast } from "sonner";
import { competitionService } from "../../services/competitionService";
import { competitionErrorMessage, finishMoneyInput, formatMoneyCents, maskMoneyInput, type PassOrder, type Settings } from "../../lib/competitions";
import { PIX_LABEL, normalizePixKey, parseMoneyToCents, type PixType } from "../../lib/partnerships";
import { formatPixKey } from "../../lib/rewardPayments";
import { fmtDateTime } from "../partnerships/shared";
import { ManagementDialog } from "./management/ManagementDialog";
import "./management/ManagementDashboard.css";
import "./management/OperationInfoSheet.css";
import "./management/SeniorSheets.css";
import "./ArenaEventsManager.css";

const TYPES = Object.keys(PIX_LABEL) as PixType[];
const HINT: Record<PixType, string> = { cpf: "000.000.000-00", cnpj: "00.000.000/0000-00", phone: "(11) 91234-5678", email: "financeiro@nvu.com.br", random: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" };
type Receiver = { type: string; key: string; holder: string; city: string };

/** Conta Pix em que a NVU recebe os passes. O código Pix de cada pedido é gerado no servidor com esta chave. */
function PixAccount({ receiver, onSaved }: { receiver: Receiver | null; onSaved: (value: Receiver | null) => void }) {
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
    try { await competitionService.savePixReceiver({ clear: true }); onSaved(null); setConfirmClear(false); toast.success("Conta Pix removida. A compra volta ao modo de testes."); }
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

/** Preço do passe e cobrança real/teste. O contato de patrocínio é mantido como está. */
function PriceAndMode({ settings, pixReady }: { settings: Settings | null; pixReady: boolean }) {
  const [price, setPrice] = useState(""), [mode, setMode] = useState<"test" | "live">("test"), [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => { if (!settings) return; setPrice(settings.passPriceCents != null ? finishMoneyInput((settings.passPriceCents / 100).toFixed(2).replace(".", ",")) : ""); setMode(settings.financeMode); }, [settings]);
  const save = async () => {
    setBusy(true); setError("");
    try {
      const cents = price.trim() ? parseMoneyToCents(price) : null;
      if (mode === "live" && cents == null) throw new Error("Defina o preço do passe para cobrar de verdade.");
      await competitionService.saveSettings({ passPriceCents: cents, financeMode: mode, sponsorContact: settings?.sponsorContact || null });
      toast.success("Preço e cobrança salvos.");
    } catch (e) { setError(competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  const live = mode === "live" && pixReady;
  return <section className="nvu-senior-form" aria-label="Preço e cobrança" data-testid="arena-pass-price">
    <h3>Preço e cobrança</h3>
    <label className="nvu-senior-field"><span>Preço de cada passe (R$)</span><input inputMode="decimal" value={price} placeholder="15,00" onChange={e => setPrice(maskMoneyInput(e.target.value))} onBlur={() => setPrice(value => value ? finishMoneyInput(value) : value)} /></label>
    <div className="nvu-senior-field"><span>Cobrança</span><div className="nvu-arena-seg" role="radiogroup" aria-label="Cobrança">{([["test", "Testes"], ["live", "Real (Pix)"]] as const).map(([id, label]) => <button type="button" role="radio" aria-checked={mode === id} data-on={mode === id ? "1" : "0"} key={id} onClick={() => setMode(id)}>{label}</button>)}</div></div>
    <p data-testid="arena-pay-state">{live ? "Compras pagas por Pix na conta da NVU." : mode === "live" ? "Cadastre a conta Pix para a cobrança real começar. Até lá, tudo é teste." : "Modo de testes: nenhum pagamento real."}</p>
    {error ? <p className="nvu-senior-error" role="alert">{error}</p> : null}
    <button type="button" className="nvu-senior-mini" data-tone="accent" disabled={busy} onClick={() => void save()}>{busy ? "Salvando…" : "Salvar preço e cobrança"}</button>
  </section>;
}

/** Pix a conferir: a NVU confere no extrato (valor e código do pedido) e confirma; só então o passe é creditado. */
function OrdersToConfirm() {
  const [rows, setRows] = useState<PassOrder[]>([]), [loaded, setLoaded] = useState(false), [failed, setFailed] = useState(false);
  const [confirm, setConfirm] = useState(""), [busy, setBusy] = useState("");
  useEffect(() => competitionService.subscribePixOrdersToConfirm({ onData: value => { setRows(value); setLoaded(true); setFailed(false); }, onError: () => { setFailed(true); setLoaded(true); } }), []);
  const act = async (id: string, run: () => Promise<unknown>, done: string) => {
    setBusy(id);
    try { await run(); toast.success(done); setConfirm(""); } catch (e) { toast.error(competitionErrorMessage(e)); } finally { setBusy(""); }
  };
  return <section className="nvu-senior-form" aria-label="Pix para conferir" data-testid="arena-pix-orders">
    <h3>Pix para conferir{rows.length ? ` · ${rows.length}` : ""}</h3>
    <p>Confira no extrato o valor e o código do pedido antes de confirmar.</p>
    <div className="nvu-senior-guides">
      {rows.map(order => <div className="nvu-senior-guide" key={order.id} data-order={order.id}>
        <div><strong>{order.ownerName || "Motorista"} · {formatMoneyCents(order.totalCents)}</strong>
          <small>{order.quantity === 1 ? "1 passe" : `${order.quantity} passes`} · {order.pix?.reference || order.id} · {fmtDateTime(order.createdAtMs)}</small>
          <small>{order.buyerDeclaredAtMs ? `Avisou que pagou às ${fmtDateTime(order.buyerDeclaredAtMs)}` : "Ainda não avisou que pagou"}</small></div>
        <div className="nvu-senior-guide-actions">
          {confirm === order.id ? <>
            <button type="button" className="nvu-senior-mini" disabled={Boolean(busy)} onClick={() => setConfirm("")}>Voltar</button>
            <button type="button" className="nvu-senior-mini" data-tone="accent" disabled={Boolean(busy)} onClick={() => void act(order.id, () => competitionService.confirmPixOrder(order.id), "Pix confirmado. O passe foi creditado.")}>{busy === order.id ? "Confirmando…" : `Recebi ${formatMoneyCents(order.totalCents)}`}</button>
          </> : <>
            <button type="button" className="nvu-senior-mini" data-tone="danger" disabled={Boolean(busy)} onClick={() => void act(order.id, () => competitionService.cancelOrder(order.id, "pix_not_found"), "Pedido recusado. O comprador foi avisado.")}>Não recebi</button>
            <button type="button" className="nvu-senior-mini" data-tone="accent" disabled={Boolean(busy)} onClick={() => setConfirm(order.id)}>Confirmar recebimento</button>
          </>}
        </div>
      </div>)}
      {failed ? <p className="nvu-senior-error" role="alert">Não foi possível carregar os pedidos agora.</p> : null}
      {loaded && !rows.length && !failed ? <div className="nvu-senior-empty">Nenhum Pix aguardando conferência.</div> : null}
      {!loaded ? <div className="nvu-senior-empty">Carregando…</div> : null}
    </div>
  </section>;
}

/** Painel Sênior › Opções › Pagamentos da Arena. */
export function ArenaPaymentsManagerModal({ onClose }: { onClose: () => void }) {
  const [settings, setSettings] = useState<Settings | null>(null), [receiver, setReceiver] = useState<Receiver | null>(null), [ready, setReady] = useState(false);
  useEffect(() => competitionService.subscribeSettings({ onData: value => setSettings(value), onError: () => undefined }), []);
  useEffect(() => { let alive = true; competitionService.loadPixReceiver().then(value => { if (alive) { setReceiver(value); setReady(true); } }, () => { if (alive) setReady(true); }); return () => { alive = false; }; }, []);
  return <ManagementDialog title="Pagamentos da Arena" variant="sheet" onClose={onClose}>
    <div className="nvu-senior-sheet" data-testid="senior-arena-payments-sheet">
      {ready ? <PixAccount receiver={receiver} onSaved={setReceiver} /> : <div className="nvu-senior-empty">Carregando…</div>}
      <PriceAndMode settings={settings} pixReady={Boolean(receiver) || settings?.pixReady === true} />
      <OrdersToConfirm />
    </div>
  </ManagementDialog>;
}
