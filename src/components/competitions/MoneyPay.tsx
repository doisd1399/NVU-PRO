import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Check, Clock3, Copy, Landmark, Upload, Wallet } from "lucide-react";
import { registerOptionModal } from "../../lib/optionModalStack";
import { competitionErrorMessage } from "../../lib/competitions";
import { PAYMENT_STATE_TEXT, TERMS_TEXT, reais, type MoneyConfig, type PaymentView } from "../../lib/competitionMoney";
import { competitionService } from "../../services/competitionService";
import { proofFileProblem, sendPaymentProof } from "../../services/competitionProofService";
import { PixQr, copyText } from "../rewards/PaymentParts";

export type PayRequest = {
  purpose: "stake" | "event_entry"; tierId?: string; entryCents?: number; amountCents: number;
  /** "Desafio Mediano", "Inscrição no evento X" */ label: string; /** o que acontece com o valor ("fica retido até o resultado…") */ detail: string;
};

/** Pagamento já feito (ou em andamento) que combina com o pedido: a pessoa retoma em vez de pagar de novo. */
export const resumablePayment = (payments: PaymentView[], request: PayRequest): PaymentView | undefined => payments.find(p => !p.competitionId && p.purpose === request.purpose && p.amountCents === request.amountCents
  && (request.purpose === "event_entry" || p.tierId === request.tierId) && ["awaiting_payment", "proof_sent", "confirmed"].includes(p.state));

/**
 * Pagar o valor de um desafio ou a inscrição de um evento. Carteira (saldo da Arena), Pix real (código copia e cola + comprovante, a NVU confere)
 * ou simulado no ambiente de testes. O valor vem do servidor (nível/inscrição permitidos): esta tela só mostra e envia a escolha.
 * `onPaid` recebe o pagamento CONFIRMADO; quem chamou então o anexa ao desafio/evento (o servidor confere de novo).
 */
export function MoneyPayScreen({ request, config, uid, onClose, onPaid }: { request: PayRequest; config: MoneyConfig; uid: string; onClose: () => void; onPaid: (paymentId: string) => void }) {
  const titleId = useId(), root = useRef<HTMLDivElement>(null), closeRef = useRef(onClose), paidRef = useRef(onPaid); closeRef.current = onClose; paidRef.current = onPaid;
  const test = config.environment === "test", canWallet = config.walletCents >= request.amountCents;
  const [requestId, setRequestId] = useState(() => competitionService.newRequestId());
  const [method, setMethod] = useState<"wallet" | "pix">(canWallet ? "wallet" : "pix"), [terms, setTerms] = useState(false);
  const [paymentId, setPaymentId] = useState(""), [payment, setPayment] = useState<PaymentView | null>(null), [mine, setMine] = useState<PaymentView[]>([]);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [copied, setCopied] = useState(""), [file, setFile] = useState<File | null>(null), [e2e, setE2e] = useState("");

  useEffect(() => {
    const modal = registerOptionModal(() => closeRef.current());
    const timer = window.setTimeout(() => root.current?.focus(), 0);
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && modal.isTop()) { event.preventDefault(); event.stopImmediatePropagation(); closeRef.current(); } };
    document.addEventListener("keydown", onKey, true);
    return () => { window.clearTimeout(timer); document.removeEventListener("keydown", onKey, true); modal.dispose(); };
  }, []);
  useEffect(() => { if (!copied) return; const timer = window.setTimeout(() => setCopied(""), 2200); return () => window.clearTimeout(timer); }, [copied]);
  useEffect(() => uid ? competitionService.subscribeMyPayments(uid, { onData: setMine, onError: () => undefined }) : undefined, [uid]);
  useEffect(() => paymentId ? competitionService.subscribePayment(paymentId, { onData: setPayment, onError: () => undefined }) : undefined, [paymentId]);

  const resume = useMemo(() => paymentId ? undefined : resumablePayment(mine, request), [mine, paymentId, request]);
  const state = payment?.state;
  const create = async () => {
    setBusy(true); setError("");
    try {
      const result = await competitionService.createPayment({ purpose: request.purpose, ...(request.tierId ? { tierId: request.tierId } : {}), ...(request.entryCents ? { entryCents: request.entryCents } : {}), method, acceptTerms: true, requestId });
      setPaymentId(result.paymentId);
      if (result.state === "confirmed") paidRef.current(result.paymentId);
    } catch (e) { setError(competitionErrorMessage(e, "Não foi possível iniciar o pagamento.")); } finally { setBusy(false); }
  };
  const simulate = async () => {
    if (!paymentId) return; setBusy(true); setError("");
    try { await competitionService.confirmPaymentSandbox(paymentId); paidRef.current(paymentId); } catch (e) { setError(competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  const sendProof = async () => {
    if (!paymentId || !file) return; setBusy(true); setError("");
    try { await sendPaymentProof(file, uid, paymentId, e2e); setFile(null); } catch (e) { setError(competitionErrorMessage(e, "Não foi possível enviar o comprovante.")); } finally { setBusy(false); }
  };
  const cancel = async () => {
    if (!paymentId) return; setBusy(true); setError("");
    try { await competitionService.cancelPayment(paymentId); setPaymentId(""); setPayment(null); setRequestId(competitionService.newRequestId()); } catch (e) { setError(competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  const again = () => { setPaymentId(""); setPayment(null); setError(""); setFile(null); setRequestId(competitionService.newRequestId()); };
  const copy = async (value: string) => setCopied(await copyText(value) ? "ok" : "falhou");
  const fileMessage = file ? proofFileProblem(file) : "";
  const step: "choose" | "pay" | "wait" | "rejected" | "paid" | "closed" = !paymentId ? "choose" : !payment ? "wait" : state === "confirmed" ? "paid" : state === "awaiting_payment" ? "pay" : state === "proof_sent" ? "wait" : state === "rejected" ? "rejected" : "closed";
  const limitMessage = request.amountCents > config.dailyRemainingCents ? `Seu limite diário de disputas não comporta mais ${reais(request.amountCents)} hoje.` : "";

  return createPortal(<div className="arena arena-buy" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} ref={root} data-testid="money-pay" data-step={step}>
    <header className="buy-bar">
      <button type="button" className="buy-back" aria-label="Voltar" onClick={() => closeRef.current()}><ArrowLeft size={20} /></button>
      <h1 id={titleId}>{step === "choose" ? "Pagar" : step === "pay" ? (payment?.provider === "pix" ? "Pagar com Pix" : "Pagamento de teste") : step === "paid" ? "Pagamento confirmado" : step === "wait" ? "Conferindo o pagamento" : "Pagamento"}</h1>
      {test ? <span className="buy-env">Teste</span> : null}
    </header>

    <div className="buy-body">
      <section className="buy-amount"><small>{request.label}</small><strong data-testid="money-pay-total">{reais(request.amountCents)}</strong><span>{request.detail}</span></section>

      {step === "choose" ? <>
        {resume ? <div className="buy-resume" data-testid="money-pay-resume">
          <b>{resume.state === "confirmed" ? "Você já tem este pagamento confirmado" : "Você já iniciou este pagamento"}</b>
          <small>{PAYMENT_STATE_TEXT[resume.state]} · {reais(resume.amountCents)}</small>
          <button type="button" className="buy-cta" data-v="soft" onClick={() => resume.state === "confirmed" ? paidRef.current(resume.id) : setPaymentId(resume.id)}>{resume.state === "confirmed" ? "Usar este pagamento" : "Continuar pagamento"}</button>
        </div> : null}
        <div className="buy-methods" role="radiogroup" aria-label="Forma de pagamento">
          <button type="button" role="radio" aria-checked={method === "wallet"} data-on={method === "wallet" ? "1" : "0"} disabled={!canWallet} onClick={() => setMethod("wallet")}>
            <Wallet size={18} aria-hidden="true" /><span><b>Carteira da Arena</b><small>{canWallet ? `Saldo ${reais(config.walletCents)}` : `Saldo ${reais(config.walletCents)} (insuficiente)`}</small></span></button>
          <button type="button" role="radio" aria-checked={method === "pix"} data-on={method === "pix" ? "1" : "0"} onClick={() => setMethod("pix")}>
            <Landmark size={18} aria-hidden="true" /><span><b>{test ? "Pix (simulado)" : "Pix"}</b><small>{test ? "Nenhum valor real" : "Pague no app do banco e envie o comprovante"}</small></span></button>
        </div>
        <label className="arena-check" data-testid="money-terms"><input type="checkbox" checked={terms} onChange={e => setTerms(e.target.checked)} /><span>{TERMS_TEXT}</span></label>
        {limitMessage ? <p className="buy-msg" data-tone="warn">{limitMessage}</p> : null}
        {test ? <p className="buy-hint">Ambiente de testes: nenhum pagamento real é feito ou recebido.</p> : null}
      </> : null}

      {step === "pay" && payment ? payment.provider === "pix" && payment.pix ? <>
        <div className="buy-qr"><PixQr code={payment.pix.code} /></div>
        <button type="button" className="buy-cta" data-v="soft" onClick={() => void copy(payment.pix!.code)}>{copied === "ok" ? <Check size={18} /> : <Copy size={18} />}{copied === "ok" ? "Código copiado" : "Copiar código Pix"}</button>
        <dl className="buy-facts">
          <div><dt>Recebedor</dt><dd>{payment.pix.holder || "NVU"}</dd></div>
          {payment.pix.keyMasked ? <div><dt>Chave</dt><dd>{payment.pix.keyMasked}</dd></div> : null}
          <div><dt>Código do pedido</dt><dd data-testid="money-pay-ref">{payment.pix.reference}</dd></div>
        </dl>
        <p className="buy-hint">Pague no app do banco e envie o <b>comprovante</b>. A NVU confere o valor e o código do pedido e libera.</p>
        <label className="buy-file"><Upload size={18} aria-hidden="true" /><span>{file ? file.name : "Escolher o comprovante (foto, captura ou PDF)"}</span>
          <input type="file" accept="image/*,application/pdf" data-testid="money-proof-file" onChange={e => { setFile(e.target.files?.[0] || null); setError(""); }} /></label>
        <label className="buy-field"><span>Código da transação (opcional)</span><input value={e2e} maxLength={64} onChange={e => setE2e(e.target.value)} placeholder="Ex.: E1234…" autoComplete="off" /></label>
        {fileMessage ? <p className="buy-msg" data-tone="bad" role="alert">{fileMessage}</p> : null}
      </> : <>
        <div className="buy-qr" data-test="1"><span>PAGAMENTO DE TESTE</span><small>Nenhum valor real</small></div>
        <p className="buy-hint">Ambiente de testes: toque em <b>Simular pagamento</b> para seguir.</p>
      </> : null}

      {step === "wait" ? <div className="buy-wait">
        <span className="buy-wait-ico" aria-hidden="true"><Clock3 size={30} strokeWidth={1.6} /></span>
        <h2>{payment ? "Estamos conferindo seu comprovante" : "Carregando…"}</h2>
        {payment ? <p>A NVU confere o valor e o código do pedido. Você recebe um aviso quando for confirmado e pode voltar aqui depois.</p> : null}
      </div> : null}
      {step === "paid" ? <div className="buy-wait"><span className="buy-wait-ico" aria-hidden="true"><Check size={30} strokeWidth={1.8} /></span><h2>Pagamento confirmado</h2><p>Falta só concluir. Toque em continuar.</p></div> : null}
      {step === "rejected" && payment ? <p className="buy-msg" data-tone="bad" role="alert">A NVU não conseguiu confirmar este pagamento{payment.rejectedReason ? `: ${payment.rejectedReason}` : "."} Se você já pagou, fale com o suporte com o comprovante.</p> : null}
      {step === "closed" && payment ? <p className="buy-msg" data-tone="warn">Este pagamento está “{PAYMENT_STATE_TEXT[payment.state].toLowerCase()}” e não pode mais ser usado aqui.</p> : null}
      {copied === "falhou" ? <p className="buy-msg" data-tone="bad" role="alert">Não foi possível copiar. Use o QR Code.</p> : null}
      {error ? <p className="buy-msg" data-tone="bad" role="alert">{error}</p> : null}
    </div>

    <footer className="buy-foot">
      {step === "choose" ? <button type="button" className="buy-cta" data-v="primary" data-wide="1" disabled={busy || !terms || Boolean(limitMessage) || (method === "wallet" && !canWallet)} onClick={() => void create()}>{busy ? "Aguarde…" : method === "wallet" ? `Pagar ${reais(request.amountCents)} com a carteira` : test ? "Continuar (teste)" : "Gerar Pix"}</button> : null}
      {step === "pay" && payment ? payment.provider === "pix" ? <>
        <button type="button" className="buy-cta" data-v="primary" data-wide="1" disabled={busy || !file || Boolean(fileMessage)} onClick={() => void sendProof()}>{busy ? "Enviando…" : "Enviar comprovante"}</button>
        <button type="button" className="buy-link" disabled={busy} onClick={() => void cancel()}>Cancelar pagamento</button>
      </> : <>
        <button type="button" className="buy-cta" data-v="primary" data-wide="1" disabled={busy} onClick={() => void simulate()}>{busy ? "Confirmando…" : "Simular pagamento"}</button>
        <button type="button" className="buy-link" disabled={busy} onClick={() => void cancel()}>Cancelar pagamento</button>
      </> : null}
      {step === "paid" ? <button type="button" className="buy-cta" data-v="primary" data-wide="1" onClick={() => paidRef.current(paymentId)}>Continuar</button> : null}
      {step === "wait" ? <button type="button" className="buy-cta" data-v="primary" data-wide="1" onClick={() => closeRef.current()}>Voltar</button> : null}
      {step === "rejected" || step === "closed" ? <button type="button" className="buy-cta" data-v="primary" data-wide="1" onClick={again}>Fazer um novo pagamento</button> : null}
    </footer>
  </div>, document.body);
}
