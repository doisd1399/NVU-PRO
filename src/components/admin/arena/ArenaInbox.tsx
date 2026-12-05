import React, { useMemo, useState } from "react";
import { getDownloadURL, ref } from "firebase/storage";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { storage } from "../../../lib/firebase";
import { competitionService, type PayoutRow } from "../../../services/competitionService";
import { competitionErrorMessage, type PassOrder } from "../../../lib/competitions";
import { PIX_LABEL, type PixType } from "../../../lib/partnerships";
import { reais, type PaymentView } from "../../../lib/competitionMoney";
import { copyText } from "../../rewards/PaymentParts";
import { fmtDateTime } from "../../partnerships/shared";

/** Motivos prontos para recusar: um toque recusa (a pessoa recebe o motivo no aviso). */
const REASONS = ["Não recebi o Pix", "Valor diferente", "Comprovante inválido"] as const;

/** Tudo que espera a NVU conferir um Pix, com o mesmo formato: passe, valor de desafio ou inscrição de evento. */
type Item = { key: string; kind: "pass" | "stake" | "event"; id: string; who: string; cents: number; what: string; reference: string; sentAtMs: number; proofPath: string; e2eId: string; warns: string[]; noProof: boolean; hint: string };

/** O que a leitura do comprovante não conseguiu confirmar (só passes têm leitura); vazio quando nada a dizer. */
const hintOf = (reading: { amount: boolean; recipient: boolean; time: boolean; e2e: boolean } | null | undefined): string => {
  if (!reading) return "";
  const miss = [!reading.amount && "valor", !reading.recipient && "destinatário", !reading.e2e ? "código da transação" : !reading.time && "horário"].filter(Boolean);
  return miss.length ? `Leitura automática não confirmou: ${miss.join(", ")}.` : "";
};
const warnsOf = (checks: { duplicateHash: boolean; duplicateTransaction: boolean }): string[] => [
  ...(checks.duplicateHash ? ["Atenção: este arquivo já foi enviado em outro pagamento."] : []),
  ...(checks.duplicateTransaction ? ["Atenção: esta transação já aparece em outro pagamento."] : []),
];
const fromOrder = (o: PassOrder): Item => ({ key: `o:${o.id}`, kind: "pass", id: o.id, who: o.ownerName || "Motorista", cents: o.totalCents, what: o.quantity === 1 ? "Compra de 1 passe" : `Compra de ${o.quantity} passes`,
  reference: o.pix?.reference || o.id, sentAtMs: o.proof?.sentAtMs || o.buyerDeclaredAtMs, proofPath: o.proof?.storagePath || "", e2eId: o.proof?.e2eId || "", warns: warnsOf(o.checks), noProof: !o.proof, hint: hintOf(o.proof?.reading) });
const fromPayment = (p: PaymentView): Item => ({ key: `p:${p.id}`, kind: p.purpose === "stake" ? "stake" : "event", id: p.id, who: p.ownerName || "Motorista", cents: p.amountCents, what: p.purpose === "stake" ? "Valor de desafio" : "Inscrição de evento",
  reference: p.pix?.reference || p.id.slice(0, 12), sentAtMs: p.proof?.sentAtMs || p.createdAtMs, proofPath: p.proof?.storagePath || "", e2eId: p.proof?.e2eId || "", warns: warnsOf(p.checks), noProof: !p.proof, hint: "" });

/**
 * Pix para conferir: UMA lista para tudo (passes, desafios e eventos). Cada cartão traz quem pagou, o quê, o valor e o comprovante.
 * Aprovar entrega na hora (passe creditado, pagamento liberado); recusar pede só um motivo pronto. Nada é aprovado sozinho.
 */
export function PixInbox({ orders, review, recent }: { orders: PassOrder[]; review: PaymentView[]; recent: PaymentView[] }) {
  const [busy, setBusy] = useState(""), [confirm, setConfirm] = useState(""), [reject, setReject] = useState("");
  const live = orders.filter(o => o.provider === "pix" && o.environment === "live" && o.status === "pending");
  const items = useMemo(() => [...live.filter(o => o.proof || o.buyerDeclaredAtMs > 0).map(fromOrder), ...review.map(fromPayment)].sort((a, b) => a.sentAtMs - b.sentAtMs), [live, review]);
  const open = live.filter(o => !o.proof && o.buyerDeclaredAtMs <= 0).length + recent.filter(p => p.provider === "pix" && p.environment === "live" && p.state === "awaiting_payment").length;
  const act = async (id: string, work: () => Promise<unknown>, done: string) => {
    setBusy(id);
    try { await work(); toast.success(done); setConfirm(""); setReject(""); } catch (e) { toast.error(competitionErrorMessage(e)); } finally { setBusy(""); }
  };
  const view = async (path: string) => {
    try { window.open(await getDownloadURL(ref(storage, path)), "_blank", "noopener"); } catch { toast.error("Não foi possível abrir o comprovante."); }
  };
  const approve = (item: Item) => item.kind === "pass"
    ? act(item.key, () => competitionService.confirmPixOrder(item.id), "Pix confirmado. O passe foi entregue.")
    : act(item.key, () => competitionService.reviewPayment(item.id, "confirm"), "Pagamento confirmado. A pessoa foi avisada.");
  const decline = (item: Item, reason: string) => item.kind === "pass"
    ? act(item.key, () => competitionService.cancelOrder(item.id, reason), "Pedido recusado. A pessoa foi avisada.")
    : act(item.key, () => competitionService.reviewPayment(item.id, "reject", reason), "Pagamento recusado. A pessoa foi avisada.");
  return <section className="nvu-senior-form" aria-label="Pix para conferir" data-testid="arena-inbox">
    <h3>Pix para conferir{items.length ? ` · ${items.length}` : ""}</h3>
    <p>Confira o valor no extrato e aprove. O passe ou o pagamento é liberado na hora.</p>
    <div className="nvu-senior-guides">
      {items.map(item => <div className="nvu-senior-guide" key={item.key} data-item={item.id} data-kind={item.kind}>
        <div><strong>{item.who} · {reais(item.cents)}</strong>
          <small>{item.what} · pedido {item.reference} · {fmtDateTime(item.sentAtMs)}</small>
          {item.noProof ? <small>Sem comprovante: só avisou que pagou.</small> : null}
          {item.e2eId ? <small>Transação informada: {item.e2eId}</small> : null}
          {item.hint ? <small data-testid="reading-hint">{item.hint}</small> : null}
          {item.warns.map(text => <small className="nvu-senior-error" role="alert" key={text}>{text}</small>)}</div>
        <div className="nvu-senior-guide-actions" data-wrap="1">
          {item.proofPath ? <button type="button" className="nvu-senior-mini" onClick={() => void view(item.proofPath)}>Ver comprovante</button> : null}
          {reject === item.key ? <>
            {REASONS.map(reason => <button type="button" className="nvu-senior-mini" data-tone="danger" key={reason} disabled={Boolean(busy)} onClick={() => void decline(item, reason)}>{reason}</button>)}
            <button type="button" className="nvu-senior-mini" disabled={Boolean(busy)} onClick={() => setReject("")}>Voltar</button>
          </> : confirm === item.key ? <>
            <button type="button" className="nvu-senior-mini" disabled={Boolean(busy)} onClick={() => setConfirm("")}>Voltar</button>
            <button type="button" className="nvu-senior-mini" data-tone="accent" disabled={Boolean(busy)} onClick={() => void approve(item)}>{busy === item.key ? "Aprovando…" : `Confirmar ${reais(item.cents)}`}</button>
          </> : <>
            <button type="button" className="nvu-senior-mini" data-tone="danger" disabled={Boolean(busy)} onClick={() => setReject(item.key)}>Recusar</button>
            <button type="button" className="nvu-senior-mini" data-tone="accent" disabled={Boolean(busy)} onClick={() => setConfirm(item.key)}>Aprovar</button>
          </>}
        </div>
      </div>)}
      {!items.length ? <div className="nvu-senior-empty">Nada para conferir agora.</div> : null}
    </div>
    {open ? <p className="nvu-senior-note" data-testid="inbox-open">{open} {open === 1 ? "Pix gerado ainda sem comprovante" : "Pix gerados ainda sem comprovante"}.</p> : null}
  </section>;
}

const envText = (env: "test" | "live") => env === "live" ? "Real" : "Testes";

/** Saques pedidos: a NVU paga o Pix pela chave inteira da pessoa e informa o código da transação. Só aparece quando há pedido. */
export function PayoutsQueue({ rows }: { rows: PayoutRow[] }) {
  const [busy, setBusy] = useState(""), [codes, setCodes] = useState<Record<string, string>>({}), [reject, setReject] = useState(""), [reason, setReason] = useState("");
  const open = rows.filter(r => r.state === "requested");
  const act = async (id: string, work: () => Promise<unknown>, text: string) => {
    setBusy(id);
    try { await work(); toast.success(text); setReject(""); setReason(""); } catch (e) { toast.error(competitionErrorMessage(e)); } finally { setBusy(""); }
  };
  const copyKey = async (key: string) => { const ok = await copyText(key); toast[ok ? "success" : "error"](ok ? "Chave Pix copiada." : "Não foi possível copiar."); };
  if (!open.length) return null;
  return <section className="nvu-senior-form" aria-label="Saques" data-testid="arena-payouts">
    <h3>Saques pedidos · {open.length}</h3>
    <p>Pague pelo Pix na chave da pessoa e informe o código da transação.</p>
    <div className="nvu-senior-guides">
      {open.map(r => { const live = r.environment === "live", code = (codes[r.id] || "").trim();
        return <div className="nvu-senior-guide" key={r.id} data-payout={r.id}>
          <div><strong>{r.userName || "Motorista"} · {reais(r.amountCents)}</strong>
            <small>{envText(r.environment)} · pedido {fmtDateTime(r.requestedAtMs)}</small>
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
    </div>
  </section>;
}
