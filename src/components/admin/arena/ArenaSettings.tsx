import React, { useEffect, useState } from "react";
import { Landmark } from "lucide-react";
import { toast } from "sonner";
import { competitionService } from "../../../services/competitionService";
import { competitionErrorMessage, finishMoneyInput, maskMoneyInput, type Settings } from "../../../lib/competitions";
import { PIX_LABEL, normalizePixKey, parseMoneyToCents, type PixType } from "../../../lib/partnerships";
import { formatPixKey } from "../../../lib/rewardPayments";
import { percentText, reais, type MoneySettingsFull } from "../../../lib/competitionMoney";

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


const centsText = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
const pctText = (bps: number) => String(bps / 100).replace(".", ",");
const numbers = (text: string): number[] => text.split(/[;,\s]+/).map(x => x.trim()).filter(Boolean).map(x => Number(x.replace(",", ".")));
type Form = {
  enabled: boolean; pilot: string; tiers: { id: string; label: string; stake: string }[]; dFee: string; durations: string; entries: string; eFee: string; min: string; cap: string; brackets: { from: string; to: string; shares: string }[];
  saque: string; daily: string; pairPerDay: string; pairGap: string;
};
const formOf = (s: MoneySettingsFull): Form => ({
  enabled: s.enabled, pilot: s.pilotUids.join("\n"), tiers: s.desafio.tiers.map(t => ({ id: t.id, label: t.label, stake: centsText(t.stakeCents) })), dFee: pctText(s.desafio.feeBps), durations: s.desafio.durationsMin.join(", "),
  entries: s.evento.entryCents.map(centsText).join("; "), eFee: pctText(s.evento.feeBps), min: String(s.evento.minParticipants), cap: String(s.evento.capacity), brackets: s.evento.brackets.map(b => ({ from: String(b.from), to: String(b.to), shares: b.shares.join(", ") })),
  saque: centsText(s.saque.minCents), daily: centsText(s.limites.dailyCents), pairPerDay: String(s.limites.pairPerDay), pairGap: String(s.limites.pairGapMin),
});
const settingsOf = (f: Form): MoneySettingsFull => {
  const cents = (text: string, what: string) => { const v = parseMoneyToCents(text); if (v == null) throw new Error(`Valor inválido em ${what}.`); return v; };
  const bps = (text: string, what: string) => { const v = Math.round(Number(text.replace(",", ".")) * 100); if (!Number.isFinite(v)) throw new Error(`Percentual inválido em ${what}.`); return v; };
  return {
    enabled: f.enabled, pilotUids: f.pilot.split(/[\s,;]+/).map(x => x.trim()).filter(Boolean),
    desafio: { tiers: f.tiers.map(t => ({ id: t.id, label: t.label.trim(), stakeCents: cents(t.stake, `nível ${t.label}`) })), feeBps: bps(f.dFee, "taxa dos desafios"), durationsMin: numbers(f.durations) },
    evento: { entryCents: f.entries.split(/[;\s]+/).map(x => x.replace(/^,+|,+$/g, "")).filter(Boolean).map(x => cents(x, "inscrições")), feeBps: bps(f.eFee, "taxa dos eventos"), minParticipants: Number(f.min), capacity: Number(f.cap), brackets: f.brackets.map(b => ({ from: Number(b.from), to: Number(b.to), shares: numbers(b.shares) })) },
    saque: { minCents: cents(f.saque, "saque mínimo") }, limites: { dailyCents: cents(f.daily, "limite diário"), pairPerDay: Number(f.pairPerDay), pairGapMin: Number(f.pairGap) },
  };
};

/** Parâmetros do dinheiro: níveis, taxas, inscrições, vagas, faixas, saque e limites. Salvar vale para disputas NOVAS (as que já existem guardam os valores do nascimento). */
function RulesForm({ loaded, onLoaded }: { loaded: MoneySettingsFull; onLoaded: (settings: MoneySettingsFull) => void }) {
  const [form, setForm] = useState<Form>(() => formOf(loaded)), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { setForm(formOf(loaded)); }, [loaded]);
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm(current => ({ ...current, [key]: value }));
  const save = async () => {
    setError(""); setBusy(true);
    try {
      const result = await competitionService.saveMoneySettings({ ...settingsOf(form), enabled: loaded.enabled });
      onLoaded(result.settings); toast.success("Regras salvas. Valem para as próximas disputas.");
    } catch (e) { setError(e instanceof Error && !("code" in e) ? e.message : competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  return <div className="nvu-senior-form" data-testid="finance-params">
    <label className="nvu-senior-field"><span>Pessoas do piloto (IDs de usuário, uma por linha) — usam o dinheiro mesmo com a chave desligada</span><textarea rows={3} value={form.pilot} onChange={e => set("pilot", e.target.value)} /></label>

    <h3>Desafios</h3>
    {form.tiers.map((t, i) => <div className="nvu-arena-two" key={t.id}>
      <label className="nvu-senior-field"><span>Nível {i + 1}</span><input value={t.label} maxLength={30} onChange={e => set("tiers", form.tiers.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} /></label>
      <label className="nvu-senior-field"><span>Valor de cada lado (R$)</span><input inputMode="decimal" value={t.stake} onChange={e => set("tiers", form.tiers.map((x, j) => j === i ? { ...x, stake: e.target.value } : x))} /></label>
    </div>)}
    <div className="nvu-arena-two">
      <label className="nvu-senior-field"><span>Taxa da NVU (%)</span><input inputMode="decimal" value={form.dFee} onChange={e => set("dFee", e.target.value)} /></label>
      <label className="nvu-senior-field"><span>Durações sugeridas (min)</span><input value={form.durations} onChange={e => set("durations", e.target.value)} /></label>
    </div>

    <h3>Eventos com pote</h3>
    <div className="nvu-arena-two">
      <label className="nvu-senior-field"><span>Inscrições permitidas (R$)</span><input value={form.entries} onChange={e => set("entries", e.target.value)} /></label>
      <label className="nvu-senior-field"><span>Taxa da NVU (%)</span><input inputMode="decimal" value={form.eFee} onChange={e => set("eFee", e.target.value)} /></label>
    </div>
    <div className="nvu-arena-two">
      <label className="nvu-senior-field"><span>Mínimo de inscritos</span><input inputMode="numeric" value={form.min} onChange={e => set("min", e.target.value)} /></label>
      <label className="nvu-senior-field"><span>Máximo de vagas</span><input inputMode="numeric" value={form.cap} onChange={e => set("cap", e.target.value)} /></label>
    </div>
    {form.brackets.map((b, i) => <div className="nvu-arena-two" key={i}>
      <div className="nvu-arena-two">
        <label className="nvu-senior-field"><span>Faixa de</span><input inputMode="numeric" value={b.from} onChange={e => set("brackets", form.brackets.map((x, j) => j === i ? { ...x, from: e.target.value } : x))} /></label>
        <label className="nvu-senior-field"><span>até</span><input inputMode="numeric" value={b.to} onChange={e => set("brackets", form.brackets.map((x, j) => j === i ? { ...x, to: e.target.value } : x))} /></label>
      </div>
      <label className="nvu-senior-field"><span>Divisão % (1º, 2º…)</span><input value={b.shares} onChange={e => set("brackets", form.brackets.map((x, j) => j === i ? { ...x, shares: e.target.value } : x))} /></label>
    </div>)}

    <h3>Saque e limites</h3>
    <div className="nvu-arena-two">
      <label className="nvu-senior-field"><span>Saque mínimo (R$)</span><input inputMode="decimal" value={form.saque} onChange={e => set("saque", e.target.value)} /></label>
      <label className="nvu-senior-field"><span>Limite diário por pessoa (R$)</span><input inputMode="decimal" value={form.daily} onChange={e => set("daily", e.target.value)} /></label>
    </div>
    <div className="nvu-arena-two">
      <label className="nvu-senior-field"><span>Desafios por dia entre o mesmo par</span><input inputMode="numeric" value={form.pairPerDay} onChange={e => set("pairPerDay", e.target.value)} /></label>
      <label className="nvu-senior-field"><span>Intervalo entre eles (min)</span><input inputMode="numeric" value={form.pairGap} onChange={e => set("pairGap", e.target.value)} /></label>
    </div>
    {error ? <p className="nvu-senior-error" role="alert">{error}</p> : null}
    <button type="button" className="nvu-senior-mini" data-tone="accent" disabled={busy} onClick={() => void save()}>{busy ? "Salvando…" : "Salvar regras"}</button>
  </div>;
}

/** Padrão pronto: o resumo das regras vigentes. Só abre o formulário quem precisa mudar um valor. */
function RulesCard({ settings, onLoaded }: { settings: MoneySettingsFull | null; onLoaded: (settings: MoneySettingsFull) => void }) {
  const [open, setOpen] = useState(false);
  return <section className="nvu-senior-form" aria-label="Regras do dinheiro" data-testid="arena-rules">
    <h3>Regras do dinheiro</h3>
    {settings ? <>
      <p data-testid="rules-summary">Desafios: {settings.desafio.tiers.map(t => reais(t.stakeCents)).join(" · ")} de cada lado, taxa {percentText(settings.desafio.feeBps)}.<br />
        Eventos: inscrição {settings.evento.entryCents.map(reais).join(" · ")}, de {settings.evento.minParticipants} a {settings.evento.capacity} inscritos, taxa {percentText(settings.evento.feeBps)}.<br />
        Saque a partir de {reais(settings.saque.minCents)}.</p>
      <button type="button" className="nvu-arena-more" aria-expanded={open} onClick={() => setOpen(v => !v)}>{open ? "Fechar edição" : "Mudar valores"}</button>
      {open ? <RulesForm loaded={settings} onLoaded={onLoaded} /> : null}
    </> : <div className="nvu-senior-empty">Carregando…</div>}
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
    <p data-testid="arena-pay-state">{live ? "Passes pagos por Pix na conta da NVU: o comprador envia o comprovante e você aprova em Conferir." : mode === "live" ? "Cadastre a conta Pix acima para a cobrança real começar. Até lá, tudo é teste." : "Modo de testes: nenhum pagamento real."}</p>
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
      ? `Ligado: desafios com valor e eventos com pote liberados para todos. ${passLive ? "Pagamentos reais por Pix com comprovante." : "Pagamentos simulados (a cobrança dos passes está em testes)."}`
      : "Desligado: ninguém paga nem recebe valores em disputas, e eventos com pote não podem ser publicados."}</p>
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
    <RulesCard settings={money} onLoaded={setMoney} />
  </>;
}
