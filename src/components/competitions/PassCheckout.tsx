import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, CalendarCheck2, Check, Clock3, Copy, Landmark, Minus, Plus, RotateCcw, Swords, Upload, Wallet } from "lucide-react";
import { registerOptionModal } from "../../lib/optionModalStack";
import { PASS_TIERS, competitionErrorMessage, financeEnvironment, formatMoneyCents, passTierOf, type Pass, type PassOrder, type PassTierId, type Settings } from "../../lib/competitions";
import { competitionService } from "../../services/competitionService";
import { proofFileProblem, sendOrderProof } from "../../services/competitionProofService";
import { useSessionStore } from "../../context/AppContext";
import { reais, tierPreview } from "../../lib/competitionMoney";
import { useMoneyConfig } from "../../pages/competitions/useMoneyConfig";
import { PixQr, copyText } from "../rewards/PaymentParts";
import { Ticket, type PassObtainedInfo } from "./PassObtained";

const MAX = 10;
type Step = "choose" | "pix" | "waiting";
type Live = { orderId: string; totalCents: number; quantity: number; pix: PassOrder["pix"]; environment: "test" | "live" };

/**
 * Obter passe: escolher a quantidade, pagar por Pix na conta da NVU (ou com o saldo da carteira, se houver) e receber o passe.
 * Pix real: o código vem pronto do servidor (chave cadastrada no Painel Sênior, valor exato e código do pedido); a pessoa paga no banco e ENVIA O
 * COMPROVANTE; o passe só é creditado quando a NVU confere o recebimento; esta tela acompanha o pedido em tempo real. Ambiente de testes: nenhum código real, pagamento simulado.
 */
export function PassCheckoutScreen({ settings, passes, resume, onClose, onObtained }: {
  settings: Settings | null; passes: Pass[]; resume?: PassOrder | null; onClose: () => void; onObtained: (info: PassObtainedInfo) => void;
}) {
  const titleId = useId(), root = useRef<HTMLDivElement>(null), closeRef = useRef(onClose); closeRef.current = onClose;
  const { currentUser } = useSessionStore(), uid = String(currentUser?.id || ""), [file, setFile] = useState<File | null>(null), fileProblem = file ? proofFileProblem(file) : "";
  const obtainedRef = useRef(onObtained); obtainedRef.current = onObtained;
  const environment = settings ? financeEnvironment(settings) : "test";
  // O que a pessoa recebe se vencer um desafio da faixa: os dois lados colocam o valor da faixa e a NVU fica com a taxa (a do servidor; 15% se ainda não carregou).
  const { config: money, reload: reloadMoney } = useMoneyConfig(String(useSessionStore().currentUser?.id || "")), feeBps = money.desafio?.feeBps ?? 1500;
  const winOf = (cents: number) => tierPreview(cents, feeBps).winCents;
  const [tierId, setTierId] = useState<PassTierId>(() => passTierOf(resume?.tierId)?.id ?? PASS_TIERS[0].id), price = (passTierOf(tierId) ?? PASS_TIERS[0]).cents;
  const [quantity, setQuantity] = useState(1), [busy, setBusy] = useState(false), [error, setError] = useState(""), [copied, setCopied] = useState("");
  const [reasons, setReasons] = useState<string[]>([]), [requestId] = useState(() => competitionService.newRequestId());
  const [order, setOrder] = useState<Live | null>(() => resume ? { orderId: resume.id, totalCents: resume.totalCents, quantity: resume.quantity, pix: resume.pix, environment: resume.environment } : null);
  const [step, setStep] = useState<Step>(() => resume ? (resume.buyerDeclaredAtMs > 0 ? "waiting" : "pix") : "choose");
  const available = passes.filter(p => p.state === "available").length;
  // Saldo da carteira (prêmios ganhos): com saldo, a pessoa pode pagar os passes com ele; o servidor confere o saldo de novo.
  const walletCents = Math.max(0, Number(money.walletCents) || 0), canWallet = walletCents >= price * quantity;
  const [method, setMethod] = useState<"" | "wallet" | "pix">(""), [walletRequestId] = useState(() => competitionService.newRequestId());
  const useWallet = canWallet && (method ? method === "wallet" : true);
  const test = (order?.environment || environment) === "test";

  useEffect(() => {
    const modal = registerOptionModal(() => closeRef.current());
    const timer = window.setTimeout(() => root.current?.focus(), 0);
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && modal.isTop()) { event.preventDefault(); event.stopImmediatePropagation(); closeRef.current(); } };
    document.addEventListener("keydown", onKey, true);
    return () => { window.clearTimeout(timer); document.removeEventListener("keydown", onKey, true); modal.dispose(); };
  }, []);
  useEffect(() => { if (!copied) return; const timer = window.setTimeout(() => setCopied(""), 2200); return () => window.clearTimeout(timer); }, [copied]);

  // Pix real: acompanha o pedido até a NVU confirmar (ou recusar).
  useEffect(() => {
    if (!order || order.environment !== "live") return;
    return competitionService.subscribeOrder(order.orderId, {
      onData: current => {
        if (!current) return;
        if (current.status === "paid") obtainedRef.current({ count: current.quantity, environment: "live" });
        else if (current.status === "canceled") { setError("Este pedido foi cancelado. Se você já pagou, fale com o suporte com o comprovante."); setStep("pix"); }
        else if (current.buyerDeclaredAtMs > 0) setStep("waiting");
      },
      onError: () => undefined,
    });
  }, [order?.orderId, order?.environment]);

  const pay = async () => {
    setBusy(true); setError("");
    try {
      const result = await competitionService.buyPasses(quantity, requestId, tierId);
      const live = result.environment === "live";
      if (live && !result.pix?.code) throw new Error("Não foi possível gerar o Pix. Tente de novo.");
      setOrder({ orderId: result.orderId, totalCents: Number(result.totalCents) || price * quantity, quantity, pix: live ? result.pix || null : null, environment: live ? "live" : "test" });
      setStep("pix");
    } catch (e) { setError(competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  const payWithWallet = async () => {
    setBusy(true); setError("");
    try {
      const done = await competitionService.buyPassesWithWallet(quantity, tierId, walletRequestId); reloadMoney();
      obtainedRef.current({ count: Math.max(1, Number(done.credited) || quantity), environment: done.environment === "live" ? "live" : "test" });
    } catch (e) { setError(competitionErrorMessage(e)); reloadMoney(); } finally { setBusy(false); }
  };
  const simulate = async () => {
    if (!order) return; setBusy(true); setError("");
    try { const done = await competitionService.confirmSandboxOrder(order.orderId); obtainedRef.current({ count: Math.max(1, Number(done.credited) || order.quantity), environment: "test" }); }
    catch (e) { setError(competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  const sendProof = async () => {
    if (!order || !file) return; setBusy(true); setError("");
    try {
      const result = await sendOrderProof(file, uid, order.orderId); setFile(null);
      if (result.autoApproved) { obtainedRef.current({ count: order.quantity, environment: "live" }); return; }
      setReasons(result.reasons); setStep("waiting");
    }
    catch (e) { setError(competitionErrorMessage(e, "Não foi possível enviar o comprovante.")); } finally { setBusy(false); }
  };
  const cancel = async () => {
    if (!order) return; setBusy(true); setError("");
    try { await competitionService.cancelOrder(order.orderId); closeRef.current(); }
    catch (e) { setError(competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  const copy = async (what: string, value: string) => setCopied(await copyText(value) ? what : "falhou");
  const back = () => { if (step === "pix" && test && order) { setStep("choose"); setOrder(null); setError(""); } else closeRef.current(); };

  const total = order ? order.totalCents : price * quantity, count = order ? order.quantity : quantity;
  return createPortal(<div className="arena arena-buy" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} ref={root} data-testid="pass-checkout" data-step={step}>
    <header className="buy-bar">
      <button type="button" className="buy-back" aria-label="Voltar" onClick={back}><ArrowLeft size={20} /></button>
      <h1 id={titleId}>{step === "choose" ? "Obter passe" : step === "pix" ? "Pagar com Pix" : "Pagamento enviado"}</h1>
      {test ? <span className="buy-env">Teste</span> : null}
    </header>

    {step === "choose" ? <div className="buy-body">
      <section className="buy-hero">
        <div className="buy-ticket"><Ticket count={quantity} test={test} size="sm" /></div>
        <div className="buy-hero-t">
          <small>Passe de organização</small>
          <strong data-testid="buy-price">{formatMoneyCents(price)}</strong>
          <span>cada passe · faixa {(passTierOf(tierId) ?? PASS_TIERS[0]).name}</span>
          <p className="buy-win" data-testid="buy-win">Vencendo o desafio, você recebe <b>{reais(winOf(price))}</b></p>
        </div>
      </section>
      <ul className="buy-points">
        <li><Swords size={17} aria-hidden="true" /><span>1 passe vale 1 desafio. Quem cria e quem aceita usam um passe.</span></li>
        <li><CalendarCheck2 size={17} aria-hidden="true" /><span>Só é usado quando o desafio começa.</span></li>
        <li><RotateCcw size={17} aria-hidden="true" /><span>Volta para você se o desafio não acontecer.</span></li>
      </ul>
      <div className="buy-tiers" role="radiogroup" aria-label="Faixa do passe" data-testid="buy-tiers">
        {PASS_TIERS.map(tier => <button type="button" role="radio" key={tier.id} aria-checked={tierId === tier.id} data-on={tierId === tier.id ? "1" : "0"} disabled={busy} onClick={() => setTierId(tier.id)}><b>{tier.name}</b><span>{formatMoneyCents(tier.cents)}</span><em>leva {reais(winOf(tier.cents))}</em></button>)}
      </div>
      <div className="buy-qty">
        <div><b>Quantidade</b><small>Você tem {available} {available === 1 ? "passe" : "passes"}</small></div>
        <div className="buy-step" role="group" aria-label="Quantidade de passes">
          <button type="button" aria-label="Menos um passe" disabled={quantity <= 1 || busy} onClick={() => setQuantity(q => Math.max(1, q - 1))}><Minus size={18} /></button>
          <output aria-live="polite" data-testid="buy-qty">{quantity}</output>
          <button type="button" aria-label="Mais um passe" disabled={quantity >= MAX || busy} onClick={() => setQuantity(q => Math.min(MAX, q + 1))}><Plus size={18} /></button>
        </div>
      </div>
      {walletCents > 0 ? <div className="buy-methods" role="radiogroup" aria-label="Forma de pagamento" data-testid="buy-methods">
        <button type="button" role="radio" aria-checked={useWallet} data-on={useWallet ? "1" : "0"} disabled={!canWallet || busy} data-testid="buy-method-wallet" onClick={() => setMethod("wallet")}>
          <Wallet size={18} aria-hidden="true" /><span><b>Saldo da carteira</b><small>{canWallet ? `Você tem ${reais(walletCents)}` : `Você tem ${reais(walletCents)} (insuficiente)`}</small></span></button>
        <button type="button" role="radio" aria-checked={!useWallet} data-on={!useWallet ? "1" : "0"} disabled={busy} data-testid="buy-method-pix" onClick={() => setMethod("pix")}>
          <Landmark size={18} aria-hidden="true" /><span><b>{test ? "Pix (simulado)" : "Pix"}</b><small>{test ? "Nenhum valor real" : "Pague no app do banco e envie o comprovante"}</small></span></button>
      </div> : null}
      {error ? <p className="buy-msg" data-tone="bad" role="alert">{error}</p> : null}
    </div> : null}

    {step === "pix" && order ? <div className="buy-body">
      <section className="buy-amount"><small>Valor do Pix</small><strong data-testid="buy-total">{formatMoneyCents(order.totalCents)}</strong><span>{count === 1 ? "1 passe" : `${count} passes`}</span></section>
      {order.environment === "live" && order.pix ? <>
        <div className="buy-qr"><PixQr code={order.pix.code} /></div>
        <button type="button" className="buy-cta" data-v="soft" onClick={() => void copy("codigo", order.pix!.code)}>{copied === "codigo" ? <Check size={18} /> : <Copy size={18} />}{copied === "codigo" ? "Código copiado" : "Copiar código Pix"}</button>
        <dl className="buy-facts">
          <div><dt>Recebedor</dt><dd>{order.pix.holder || "NVU"}</dd></div>
          {order.pix.keyMasked ? <div><dt>Chave</dt><dd>{order.pix.keyMasked}</dd></div> : null}
          <div><dt>Pedido</dt><dd data-testid="buy-ref">{order.pix.reference}</dd></div>
        </dl>
        <p className="buy-hint">Pague no app do banco e envie o <b>comprovante</b>. O app confere e libera seu passe na hora.</p>
        <label className="buy-file"><Upload size={18} aria-hidden="true" /><span>{file ? file.name : "Escolher o comprovante (foto, captura ou PDF)"}</span>
          <input type="file" accept="image/*,application/pdf" data-testid="pass-proof-file" onChange={e => { setFile(e.target.files?.[0] || null); setError(""); }} /></label>
        {fileProblem ? <p className="buy-msg" data-tone="bad" role="alert">{fileProblem}</p> : null}
      </> : <>
        <div className="buy-qr" data-test="1"><span>PIX DE TESTE</span><small>Nenhum valor real</small></div>
        <p className="buy-hint">Ambiente de testes: nenhum pagamento é feito. Toque em <b>Simular pagamento</b>.</p>
      </>}
      {copied === "falhou" ? <p className="buy-msg" data-tone="bad" role="alert">Não foi possível copiar. Use o QR Code.</p> : null}
      {error ? <p className="buy-msg" data-tone="bad" role="alert">{error}</p> : null}
    </div> : null}

    {step === "waiting" && order ? <div className="buy-body buy-wait">
      <span className="buy-wait-ico" aria-hidden="true"><Clock3 size={30} strokeWidth={1.6} /></span>
      <h2>Comprovante enviado</h2>
      <p>{reasons.length ? "Não deu para conferir sozinho. A NVU confere e libera seu passe; você recebe um aviso." : "A NVU confere e libera seu passe. Você recebe um aviso."}</p>
      {reasons.length ? <p className="buy-hint" data-testid="buy-reasons">{reasons.join(" · ")}</p> : null}
      <dl className="buy-facts">
        <div><dt>Valor</dt><dd>{formatMoneyCents(order.totalCents)}</dd></div>
        {order.pix ? <div><dt>Pedido</dt><dd>{order.pix.reference}</dd></div> : null}
      </dl>
      {error ? <p className="buy-msg" data-tone="bad" role="alert">{error}</p> : null}
    </div> : null}

    <footer className="buy-foot">
      {step === "choose" ? <>
        <div className="buy-total"><small>Total</small><b data-testid="buy-sum">{formatMoneyCents(total)}</b></div>
        {useWallet ? <button type="button" className="buy-cta" data-v="primary" disabled={busy} data-testid="buy-wallet" onClick={() => void payWithWallet()}>{busy ? "Pagando…" : "Pagar com saldo"}</button>
          : <button type="button" className="buy-cta" data-v="primary" disabled={busy || price == null} onClick={() => void pay()}>{busy ? "Gerando Pix…" : "Pagar com Pix"}</button>}
      </> : step === "pix" && order ? order.environment === "live" ? <>
        <button type="button" className="buy-cta" data-v="primary" data-wide="1" disabled={busy || !file || Boolean(fileProblem)} onClick={() => void sendProof()}>{busy ? "Lendo o comprovante…" : "Enviar comprovante"}</button>
        <button type="button" className="buy-link" disabled={busy} onClick={() => void cancel()}>Cancelar pedido</button>
      </> : <button type="button" className="buy-cta" data-v="primary" data-wide="1" disabled={busy} onClick={() => void simulate()}>{busy ? "Confirmando…" : "Simular pagamento"}</button>
        : <button type="button" className="buy-cta" data-v="primary" data-wide="1" onClick={() => closeRef.current()}>Voltar para a Arena</button>}
    </footer>
  </div>, document.body);
}
