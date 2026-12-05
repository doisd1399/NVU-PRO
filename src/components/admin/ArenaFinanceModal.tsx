import React, { useEffect, useMemo, useState } from "react";
import { getDownloadURL, ref } from "firebase/storage";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { storage } from "../../lib/firebase";
import { competitionService, type LedgerRow, type PayoutRow } from "../../services/competitionService";
import { competitionErrorMessage } from "../../lib/competitions";
import { PAYMENT_STATE_TEXT, percentText, reais, type MoneySettingsFull, type PaymentView } from "../../lib/competitionMoney";
import { PIX_LABEL, parseMoneyToCents, type PixType } from "../../lib/partnerships";
import { copyText } from "../rewards/PaymentParts";
import { fmtDateTime } from "../partnerships/shared";
import { ManagementDialog } from "./management/ManagementDialog";
import "./management/ManagementDashboard.css";
import "./management/OperationInfoSheet.css";
import "./management/SeniorSheets.css";
import "./ArenaEventsManager.css";

type Tab = "recebimentos" | "retidos" | "saques" | "parametros" | "relatorio";
const TABS: [Tab, string][] = [["recebimentos", "Recebimentos"], ["retidos", "Retidos"], ["saques", "Saques"], ["parametros", "Parâmetros"], ["relatorio", "Relatório"]];
type Env = "test" | "live";
const envText = (env: Env) => env === "live" ? "Real" : "Testes";

/** Fila de comprovantes: a organização confere o Pix no extrato (valor e código do pedido) e confirma ou recusa com motivo. Nada é confirmado sozinho. */
function Receipts({ review, recent }: { review: PaymentView[]; recent: PaymentView[] }) {
  const [busy, setBusy] = useState(""), [confirm, setConfirm] = useState(""), [reject, setReject] = useState(""), [reason, setReason] = useState("");
  const open = recent.filter(p => p.provider === "pix" && p.environment === "live" && p.state === "awaiting_payment");
  const act = async (id: string, work: () => Promise<unknown>, done: string) => {
    setBusy(id);
    try { await work(); toast.success(done); setConfirm(""); setReject(""); setReason(""); } catch (e) { toast.error(competitionErrorMessage(e)); } finally { setBusy(""); }
  };
  const view = async (p: PaymentView) => {
    if (!p.proof) return;
    try { window.open(await getDownloadURL(ref(storage, p.proof.storagePath)), "_blank", "noopener"); } catch { toast.error("Não foi possível abrir o comprovante."); }
  };
  return <section className="nvu-senior-form" aria-label="Comprovantes para conferir" data-testid="finance-receipts">
    <h3>Comprovantes para conferir{review.length ? ` · ${review.length}` : ""}</h3>
    <p>Confira no extrato o valor e o código do pedido antes de confirmar. Comprovante repetido aparece com aviso.</p>
    <div className="nvu-senior-guides">
      {review.map(p => <div className="nvu-senior-guide" key={p.id} data-payment={p.id}>
        <div><strong>{p.ownerName || "Motorista"} · {reais(p.amountCents)}</strong>
          <small>{p.purpose === "stake" ? "Valor de desafio" : "Inscrição de evento"} · pedido {p.pix?.reference || p.id.slice(0, 12)} · enviado {fmtDateTime(p.proof?.sentAtMs || p.createdAtMs)}</small>
          {p.proof?.e2eId ? <small>Transação informada: {p.proof.e2eId}</small> : null}
          {p.checks.duplicateHash ? <small className="nvu-senior-error" role="alert">Atenção: este arquivo já foi enviado em outro pagamento.</small> : null}
          {p.checks.duplicateTransaction ? <small className="nvu-senior-error" role="alert">Atenção: esta transação já aparece em outro pagamento.</small> : null}</div>
        <div className="nvu-senior-guide-actions" data-wrap="1">
          <button type="button" className="nvu-senior-mini" onClick={() => void view(p)}>Ver comprovante</button>
          {reject === p.id ? <>
            <input className="nvu-senior-input" aria-label="Motivo da recusa" placeholder="Motivo (obrigatório)" value={reason} maxLength={200} onChange={e => setReason(e.target.value)} />
            <button type="button" className="nvu-senior-mini" disabled={Boolean(busy)} onClick={() => { setReject(""); setReason(""); }}>Voltar</button>
            <button type="button" className="nvu-senior-mini" data-tone="danger" disabled={Boolean(busy) || reason.trim().length < 3} onClick={() => void act(p.id, () => competitionService.reviewPayment(p.id, "reject", reason.trim()), "Pagamento recusado. A pessoa foi avisada.")}>{busy === p.id ? "Recusando…" : "Recusar pagamento"}</button>
          </> : confirm === p.id ? <>
            <button type="button" className="nvu-senior-mini" disabled={Boolean(busy)} onClick={() => setConfirm("")}>Voltar</button>
            <button type="button" className="nvu-senior-mini" data-tone="accent" disabled={Boolean(busy)} onClick={() => void act(p.id, () => competitionService.reviewPayment(p.id, "confirm"), "Pagamento confirmado. A pessoa foi avisada.")}>{busy === p.id ? "Confirmando…" : `Recebi ${reais(p.amountCents)}`}</button>
          </> : <>
            <button type="button" className="nvu-senior-mini" data-tone="danger" disabled={Boolean(busy)} onClick={() => setReject(p.id)}>Não recebi</button>
            <button type="button" className="nvu-senior-mini" data-tone="accent" disabled={Boolean(busy)} onClick={() => setConfirm(p.id)}>Confirmar recebimento</button>
          </>}
        </div>
      </div>)}
      {!review.length ? <div className="nvu-senior-empty">Nenhum comprovante aguardando conferência.</div> : null}
    </div>
    {open.length ? <p className="nvu-senior-note" data-testid="finance-open">{open.length} {open.length === 1 ? "Pix gerado ainda sem comprovante" : "Pix gerados ainda sem comprovante"}: {open.slice(0, 5).map(p => `${p.ownerName || "Motorista"} ${reais(p.amountCents)}`).join(" · ")}{open.length > 5 ? "…" : ""}</p> : null}
  </section>;
}

type Held = { competitionId: string; hold: number; prize: number; refund: number; fee: number; env: Env };
const groupLedger = (rows: LedgerRow[]): Held[] => {
  const map = new Map<string, Held>();
  for (const row of rows) {
    const key = `${row.competitionId}|${row.environment}`, item = map.get(key) || { competitionId: row.competitionId, hold: 0, prize: 0, refund: 0, fee: 0, env: row.environment };
    if (row.type === "hold") item.hold += row.amountCents; else if (row.type === "prize") item.prize += row.amountCents; else if (row.type === "refund") item.refund += row.amountCents; else if (row.type === "fee") item.fee += row.amountCents;
    map.set(key, item);
  }
  return [...map.values()];
};
const heldOf = (item: Held) => item.hold - item.prize - item.refund - item.fee;

function EnvChips({ env, onChange }: { env: Env; onChange: (env: Env) => void }) {
  return <div className="nvu-arena-seg" role="radiogroup" aria-label="Ambiente">{(["live", "test"] as Env[]).map(item => <button type="button" role="radio" aria-checked={env === item} data-on={env === item ? "1" : "0"} key={item} onClick={() => onChange(item)}>{envText(item)}</button>)}</div>;
}

/** Valores retidos agora (aguardando o resultado) por disputa, e os totais de prêmios, devoluções e taxas. */
function HeldTab({ ledger, env, onEnv }: { ledger: LedgerRow[]; env: Env; onEnv: (env: Env) => void }) {
  const rows = useMemo(() => groupLedger(ledger).filter(item => item.env === env), [ledger, env]);
  const open = rows.filter(item => heldOf(item) > 0).sort((a, b) => heldOf(b) - heldOf(a));
  const total = open.reduce((sum, item) => sum + heldOf(item), 0), sum = (key: "prize" | "refund" | "fee") => rows.reduce((acc, item) => acc + item[key], 0);
  return <section className="nvu-senior-form" aria-label="Valores retidos" data-testid="finance-held">
    <h3>Valores retidos</h3><EnvChips env={env} onChange={onEnv} />
    <p><b data-testid="held-total">{reais(total)}</b> retidos em {open.length} {open.length === 1 ? "disputa" : "disputas"} aguardando o resultado.</p>
    <div className="nvu-senior-guides">
      {open.map(item => <div className="nvu-senior-guide" key={item.competitionId}><div><strong>{reais(heldOf(item))} retidos</strong><small>Disputa {item.competitionId.slice(0, 14)}… · colocado {reais(item.hold)}</small></div></div>)}
      {!open.length ? <div className="nvu-senior-empty">Nada retido agora.</div> : null}
    </div>
    <p className="nvu-senior-note">Já liquidado ({envText(env)}): prêmios {reais(sum("prize"))} · devoluções {reais(sum("refund"))} · taxas da NVU {reais(sum("fee"))}. Baseado nos últimos lançamentos do livro-razão.</p>
  </section>;
}

/** Fila de saques: a organização paga o Pix pela chave inteira da pessoa e informa o código da transação; recusa pede o motivo. */
function Payouts({ rows }: { rows: PayoutRow[] }) {
  const [busy, setBusy] = useState(""), [codes, setCodes] = useState<Record<string, string>>({}), [reject, setReject] = useState(""), [reason, setReason] = useState("");
  const open = rows.filter(r => r.state === "requested"), done = rows.filter(r => r.state !== "requested").slice(0, 30);
  const act = async (id: string, work: () => Promise<unknown>, text: string) => {
    setBusy(id);
    try { await work(); toast.success(text); setReject(""); setReason(""); } catch (e) { toast.error(competitionErrorMessage(e)); } finally { setBusy(""); }
  };
  const copyKey = async (key: string) => { const ok = await copyText(key); toast[ok ? "success" : "error"](ok ? "Chave Pix copiada." : "Não foi possível copiar."); };
  return <section className="nvu-senior-form" aria-label="Saques" data-testid="finance-payouts">
    <h3>Saques pedidos{open.length ? ` · ${open.length}` : ""}</h3>
    <p>Pague pelo Pix na chave da pessoa e informe o código da transação. Cada pessoa pode pedir um saque por semana, a partir do valor mínimo.</p>
    <div className="nvu-senior-guides">
      {open.map(r => { const live = r.environment === "live", code = (codes[r.id] || "").trim();
        return <div className="nvu-senior-guide" key={r.id} data-payout={r.id}>
          <div><strong>{r.userName || "Motorista"} · {reais(r.amountCents)}</strong>
            <small>Semana de {r.weekKey.split("-").reverse().slice(0, 2).join("/")} · {envText(r.environment)} · pedido {fmtDateTime(r.requestedAtMs)}</small>
            <small>{PIX_LABEL[r.pixType as PixType] || "Chave"} · {live ? (r.pixKey || r.pixMasked) : r.pixMasked}</small></div>
          <div className="nvu-senior-guide-actions" data-wrap="1">
            {live && r.pixKey ? <button type="button" className="nvu-senior-mini" aria-label="Copiar chave Pix" onClick={() => void copyKey(r.pixKey)}><Copy size={14} aria-hidden="true" />Copiar chave</button> : null}
            {reject === r.id ? <>
              <input className="nvu-senior-input" aria-label="Motivo da recusa" placeholder="Motivo da falha" value={reason} maxLength={200} onChange={e => setReason(e.target.value)} />
              <button type="button" className="nvu-senior-mini" disabled={Boolean(busy)} onClick={() => { setReject(""); setReason(""); }}>Voltar</button>
              <button type="button" className="nvu-senior-mini" data-tone="danger" disabled={Boolean(busy) || (live && reason.trim().length < 3)} onClick={() => void act(r.id, () => competitionService.settlePayout(r.id, "failed", { reason: reason.trim() }), "Saque marcado como não pago. O valor voltou para a carteira.")}>Confirmar falha</button>
            </> : <>
              {live ? <input className="nvu-senior-input" aria-label="Código da transação Pix" placeholder="Código da transação (mín. 6)" value={codes[r.id] || ""} maxLength={80} onChange={e => setCodes(c => ({ ...c, [r.id]: e.target.value }))} /> : null}
              <button type="button" className="nvu-senior-mini" data-tone="danger" disabled={Boolean(busy)} onClick={() => setReject(r.id)}>{live ? "Não consegui pagar" : "Simular falha"}</button>
              <button type="button" className="nvu-senior-mini" data-tone="accent" disabled={Boolean(busy) || (live && code.length < 6)} onClick={() => void act(r.id, () => competitionService.settlePayout(r.id, "paid", live ? { reference: code } : undefined), "Saque marcado como pago. A pessoa foi avisada.")}>{busy === r.id ? "Salvando…" : live ? "Marcar como pago" : "Simular pago"}</button>
            </>}
          </div>
        </div>; })}
      {!open.length ? <div className="nvu-senior-empty">Nenhum saque pedido.</div> : null}
    </div>
    {done.length ? <><h3>Histórico</h3><div className="nvu-senior-guides">{done.map(r => <div className="nvu-senior-guide" key={r.id}><div><strong>{r.userName || "Motorista"} · {reais(r.amountCents)} · {r.state === "paid" ? "Pago" : "Não pago"}</strong><small>{envText(r.environment)} · {fmtDateTime(r.requestedAtMs)}{r.reference ? ` · código ${r.reference}` : ""}{r.failReason ? ` · ${r.failReason}` : ""}</small></div></div>)}</div></> : null}
  </section>;
}

// ───────────────────────── Parâmetros ─────────────────────────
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
function Params() {
  const [loaded, setLoaded] = useState<MoneySettingsFull | null>(null), [form, setForm] = useState<Form | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false), [ack, setAck] = useState(false);
  useEffect(() => { let alive = true; competitionService.moneyConfigFull().then(r => { if (alive) { setLoaded(r.settings); setForm(formOf(r.settings)); } }, e => { if (alive) setError(competitionErrorMessage(e)); }); return () => { alive = false; }; }, []);
  if (!form || !loaded) return <section className="nvu-senior-form">{error ? <p className="nvu-senior-error" role="alert">{error}</p> : <div className="nvu-senior-empty">Carregando…</div>}</section>;
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm(current => current ? { ...current, [key]: value } : current);
  const turningOn = form.enabled && !loaded.enabled;
  const save = async () => {
    setError(""); setBusy(true);
    try {
      const settings = settingsOf(form);
      const result = await competitionService.saveMoneySettings(settings);
      setLoaded(result.settings); setForm(formOf(result.settings)); setAck(false); toast.success("Parâmetros salvos. Valem para as próximas disputas.");
    } catch (e) { setError(e instanceof Error && !("code" in e) ? e.message : competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  return <section className="nvu-senior-form" aria-label="Parâmetros do dinheiro" data-testid="finance-params">
    <h3>Chave geral</h3>
    <label className="nvu-arena-check"><input type="checkbox" checked={form.enabled} onChange={e => set("enabled", e.target.checked)} /><span>Dinheiro da Arena ligado para todos</span></label>
    {turningOn ? <label className="nvu-arena-check"><input type="checkbox" checked={ack} onChange={e => setAck(e.target.checked)} /><span>Confirmo que a validação jurídica, os termos e o meio de pagamento (Fase 0 do plano) foram concluídos.</span></label> : null}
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
    <p className="nvu-senior-note">A taxa dos desafios é {percentText(loaded.desafio.feeBps)} e a dos eventos {percentText(loaded.evento.feeBps)} hoje. Mudar valores vale só para disputas novas. Cobrança real por Pix exige a conta Pix cadastrada em “Pagamentos da Arena”.</p>
    {error ? <p className="nvu-senior-error" role="alert">{error}</p> : null}
    <button type="button" className="nvu-senior-mini" data-tone="accent" disabled={busy || (turningOn && !ack)} onClick={() => void save()}>{busy ? "Salvando…" : "Salvar parâmetros"}</button>
  </section>;
}

/** Conciliação: o que foi colocado, o que virou prêmio, devolução e taxa, o que ainda está retido e os saques. Qualquer diferença aparece em vermelho. */
function Report({ ledger, payouts, payments, env, onEnv }: { ledger: LedgerRow[]; payouts: PayoutRow[]; payments: PaymentView[]; env: Env; onEnv: (env: Env) => void }) {
  const rows = useMemo(() => groupLedger(ledger).filter(item => item.env === env), [ledger, env]);
  const sum = (key: "hold" | "prize" | "refund" | "fee") => rows.reduce((acc, item) => acc + item[key], 0), held = rows.reduce((acc, item) => acc + Math.max(0, heldOf(item)), 0);
  const broken = rows.filter(item => heldOf(item) < 0);
  const pay = payouts.filter(p => p.environment === env), paid = pay.filter(p => p.state === "paid").reduce((a, p) => a + p.amountCents, 0), requested = pay.filter(p => p.state === "requested").reduce((a, p) => a + p.amountCents, 0);
  const confirmed = payments.filter(p => p.environment === env && ["confirmed", "spent", "refunded"].includes(p.state)).reduce((a, p) => a + p.amountCents, 0);
  return <section className="nvu-senior-form" aria-label="Relatório" data-testid="finance-report">
    <h3>Conciliação</h3><EnvChips env={env} onChange={onEnv} />
    <div className="nvu-senior-guides">
      {([["Pagamentos confirmados (recebidos)", confirmed], ["Colocado em disputas (retenções)", sum("hold")], ["Prêmios pagos aos vencedores", sum("prize")], ["Devoluções", sum("refund")], ["Taxas da NVU (receita)", sum("fee")], ["Ainda retido", held], ["Saques pagos", paid], ["Saques pedidos (em aberto)", requested]] as [string, number][]).map(([label, cents]) =>
        <div className="nvu-senior-guide" key={label}><div><strong>{reais(cents)}</strong><small>{label}</small></div></div>)}
    </div>
    {broken.length ? <p className="nvu-senior-error" role="alert" data-testid="report-broken">{broken.length} {broken.length === 1 ? "disputa" : "disputas"} com diferença no livro-razão (prêmio + devolução + taxa maior que o retido): {broken.slice(0, 3).map(item => item.competitionId.slice(0, 12)).join(", ")}. Investigue antes de pagar.</p> : <p className="nvu-senior-note">Livro-razão fechado: retido = prêmios + devoluções + taxas + ainda retido, em todas as disputas conferidas.</p>}
  </section>;
}

/** Painel Sênior › Opções › Financeiro da Arena. */
export function ArenaFinanceModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("recebimentos"), [env, setEnv] = useState<Env>("live");
  const [review, setReview] = useState<PaymentView[]>([]), [recent, setRecent] = useState<PaymentView[]>([]), [ledger, setLedger] = useState<LedgerRow[]>([]), [payouts, setPayouts] = useState<PayoutRow[]>([]), [failed, setFailed] = useState(false);
  useEffect(() => {
    const onError = () => setFailed(true);
    const stops = [
      competitionService.subscribePaymentsToReview({ onData: rows => { setReview(rows); setFailed(false); }, onError }), competitionService.subscribePaymentsRecent({ onData: setRecent, onError }),
      competitionService.subscribeLedger({ onData: setLedger, onError }), competitionService.subscribePayouts({ onData: setPayouts, onError }),
    ];
    return () => stops.forEach(stop => stop());
  }, []);
  const badge = (id: Tab) => id === "recebimentos" ? review.length : id === "saques" ? payouts.filter(p => p.state === "requested").length : 0;
  return <ManagementDialog title="Financeiro da Arena" variant="sheet" onClose={onClose}>
    <div className="nvu-senior-sheet" data-testid="senior-arena-finance-sheet">
      <div className="nvu-arena-seg" role="tablist" aria-label="Financeiro da Arena">{TABS.map(([id, label]) => <button type="button" role="tab" aria-selected={tab === id} data-on={tab === id ? "1" : "0"} key={id} onClick={() => setTab(id)}>{label}{badge(id) ? ` · ${badge(id)}` : ""}</button>)}</div>
      {failed ? <p className="nvu-senior-error" role="alert">Não foi possível carregar alguns dados agora.</p> : null}
      {tab === "recebimentos" ? <Receipts review={review} recent={recent} /> : null}
      {tab === "retidos" ? <HeldTab ledger={ledger} env={env} onEnv={setEnv} /> : null}
      {tab === "saques" ? <Payouts rows={payouts} /> : null}
      {tab === "parametros" ? <Params /> : null}
      {tab === "relatorio" ? <Report ledger={ledger} payouts={payouts} payments={recent} env={env} onEnv={setEnv} /> : null}
      <p className="nvu-senior-note">Pagamentos recebidos: {recent.filter(p => p.state === "confirmed" || p.state === "spent").length} confirmados · {PAYMENT_STATE_TEXT.proof_sent.toLowerCase()}: {review.length}.</p>
    </div>
  </ManagementDialog>;
}
