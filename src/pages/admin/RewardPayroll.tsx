import React, { useMemo, useState } from "react";
import { toast } from "sonner";
import { ChevronRight } from "lucide-react";
import { rewardService } from "../../services/rewardService";
import { formatMoney } from "../../lib/partnerships";
import { COMPANY_PAYMENT_LABEL, PAYMENT_TONE, WEEKDAYS, dateTimeText, nextPayDayText, type RewardPayment } from "../../lib/rewardPayments";
import type { RewardOffer } from "../../lib/rewards";
import { rewardErrorMessage } from "../../lib/rewards";
import { BackLink, Section } from "../../components/partnerships/shared";
import { PixPayPanel, ReceiptCard, Row } from "../../components/rewards/PaymentParts";
import { ReceiptAttach } from "../../components/rewards/ReceiptAttach";
import { DriverAvatar } from "../../components/rewards/DriverAvatar";
import { DriverBalanceCard } from "../../components/rewards/DriverBalanceCard";
import { driverBalances, type DriverBalance } from "../../lib/rewardWeeks";

const Pill = ({ status }: { status: RewardPayment["status"] }) => <span className="b2p-pill" data-tone={PAYMENT_TONE[status]} style={{ padding: "1px 9px", fontSize: 11 }}><i aria-hidden="true" />{COMPANY_PAYMENT_LABEL[status]}</span>;
const PaymentRow = ({ payment, onOpen, showDate }: { payment: RewardPayment; onOpen: () => void; showDate?: boolean }) => <button type="button" className="b2p-wrow" onClick={onOpen} aria-label={`${payment.driverName}, ${formatMoney(payment.amountCents)}, ${COMPANY_PAYMENT_LABEL[payment.status]}`} style={{ width: "100%", textAlign: "left" }}>
  <DriverAvatar id={payment.driverId} name={payment.driverName} />
  <div><b>{payment.driverName}</b><small>{showDate ? dateTimeText(payment.paidAtMs || payment.payrollAtMs) : payment.status === "contested" ? "Contestado pelo motorista" : payment.pixKey ? "Chave Pix cadastrada" : "Sem chave Pix"}</small></div>
  <span className="b2p-amt"><strong data-k="x">{formatMoney(payment.amountCents)}</strong><Pill status={payment.status} /></span>
  <ChevronRight className="b2p-row-chev" size={16} aria-hidden="true" /></button>;

/** Folha: o saldo de cada motorista (semana, acumulado e total pendente), os pagamentos abertos e a geração da folha, no dia combinado ou antes. */
export function PayrollTab({ companyId, payments, offers, payDay, ready, now, onOpen }: { companyId: string; payments: RewardPayment[]; offers: RewardOffer[]; payDay: number | null; ready: boolean; now: number; onOpen: (id: string) => void }) {
  const [busy, setBusy] = useState(false), [month, setMonth] = useState(false), [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const rows = useMemo(() => driverBalances(offers, payments, now), [offers, payments, now]), sum = (pick: (row: DriverBalance) => number) => rows.reduce((total, row) => total + pick(row), 0);
  const total = sum(row => row.total), open = sum(row => row.open.reduce((cents, item) => cents + item.amountCents, 0)), unfiled = sum(row => row.ready), monthly = sum(row => row.monthly), owed = rows.filter(row => row.total > 0).length;
  const today = payDay !== null && nextPayDayText(payDay, now) === "hoje", next = unfiled + (month ? monthly : 0);
  const run = async (task: () => Promise<void>, fallback: string) => { setBusy(true); try { await task(); } catch (reason) { toast.error(rewardErrorMessage(reason, fallback)); } finally { setBusy(false); } };
  const generate = () => run(async () => {
    const result = await rewardService.generatePayroll(companyId, requestId, month); setRequestId(crypto.randomUUID());
    if (month && !result.advance) toast.message("O servidor ainda não antecipa o ganho do mês. Ele entra na folha depois do fechamento.");
    if (result.payments || !month || result.advance) toast.success(result.payments ? `Folha gerada: ${formatMoney(result.totalCents)} para ${result.payments} ${result.payments === 1 ? "motorista" : "motoristas"}.` : "Não há valores novos para a folha.");
    if (result.partial) toast.message("Ainda há valores pendentes. Gere outra folha para incluir o restante.");
    setMonth(false);
  }, "Não foi possível gerar a folha.");
  return <>
    <section className="nvu-central-section b2p-sec">
      <div className="b2p-sec-head"><h2>Folha de pagamento</h2></div>
      <div className="b2p-sum"><div><small>Total pendente</small><b>{formatMoney(total)}</b><em>{owed} {owed === 1 ? "motorista a pagar" : "motoristas a pagar"}</em></div><div><small>Ainda fora da folha</small><b>{formatMoney(unfiled + monthly)}</b><em>{open ? `${formatMoney(open)} já em folha` : "nada em folha"}</em></div></div>
      <div className="b2p-form">
        <div className="b2p-field"><span className="b2p-label">Dia do pagamento</span>
          <div className="b2p-input"><select value={payDay ?? ""} aria-label="Dia da semana do pagamento" disabled={busy} onChange={event => { const day = Number(event.target.value); void run(async () => { await rewardService.setPayDay(companyId, day); toast.success(`Pagamento toda ${WEEKDAYS[day].toLowerCase()}${day === 0 || day === 6 ? "" : "-feira"}.`); }, "Não foi possível salvar o dia."); }}>
            <option value="" disabled>Escolha o dia</option>{WEEKDAYS.map((label, index) => <option key={label} value={index}>{label}</option>)}</select></div>
          <span className="b2p-hint">{payDay === null ? "Escolha o dia da folha. Você pode gerar antes, quando quiser." : today ? "Hoje é dia de pagamento. Gere a qualquer hora." : `Próxima folha: ${nextPayDayText(payDay, now)}. Gere antes, se quiser.`}</span></div>
        {monthly > 0 && <button type="button" className="b2p-check" role="switch" aria-checked={month} disabled={busy} onClick={() => setMonth(!month)}><span>Antecipar ganhos do mês, {formatMoney(monthly)}</span><i aria-hidden="true" /></button>}
        <div className="b2p-actions"><button type="button" className="b2p-btn" data-v="primary" disabled={busy || !next} onClick={() => void generate()}>{busy ? "Gerando…" : !next ? "Nada novo para a folha" : `${payDay === null || today ? "Gerar folha" : "Antecipar folha"} de ${formatMoney(next)}`}</button></div>
      </div>
    </section>
    <Section title="Motoristas" count={rows.length}>
      {rows.length ? <div className="b2p-bal-list">{rows.map(row => <DriverBalanceCard key={row.driverId} row={row} onOpen={payment => onOpen(payment.id)} />)}</div>
        : <p className="b2p-empty">{ready ? "Nenhum ganho pendente." : "Carregando a folha…"}</p>}
    </Section>
  </>;
}

/** Transferências: pagamentos já feitos pela empresa (com comprovante) e a confirmação do motorista. */
export function TransfersTab({ payments, ready, onOpen }: { payments: RewardPayment[]; ready: boolean; onOpen: (id: string) => void }) {
  const done = payments.filter(item => item.status === "paid" || item.status === "received").sort((a, b) => b.paidAtMs - a.paidAtMs);
  const total = done.reduce((sum, item) => sum + item.amountCents, 0), confirmed = done.filter(item => item.status === "received").reduce((sum, item) => sum + item.amountCents, 0);
  return <>
    <section className="nvu-central-section b2p-sec">
      <div className="b2p-sec-head"><h2>Transferências</h2></div>
      <div className="b2p-sum"><div><small>Total pago</small><b>{formatMoney(total)}</b><em>{done.length} {done.length === 1 ? "transferência" : "transferências"}</em></div><div><small>Confirmado pelos motoristas</small><b>{formatMoney(confirmed)}</b><em>{done.filter(item => item.status === "paid").length} aguardando confirmação</em></div></div>
    </section>
    <Section title="Pagamentos feitos" count={done.length}>
      {done.length ? done.map(payment => <PaymentRow key={payment.id} payment={payment} showDate onOpen={() => onOpen(payment.id)} />) : <p className="b2p-empty">{ready ? "Nenhuma transferência ainda." : "Carregando…"}</p>}
      <p className="b2p-hint">O dinheiro não passa pelo NVU.</p>
    </Section>
  </>;
}

/** Um pagamento: Pix para pagar (pendente/contestado) ou comprovante (pago/recebido). */
export function PaymentDetail({ payment, onBack, backLabel }: { payment: RewardPayment | undefined; onBack: () => void; backLabel: string }) {
  const [busy, setBusy] = useState(false), [e2e, setE2e] = useState("");
  if (!payment) return <><BackLink label={backLabel} onClick={onBack} /><p className="b2p-empty">Este pagamento não está mais disponível.</p></>;
  const run = async (task: () => Promise<unknown>, fallback: string, done: string) => { setBusy(true); try { await task(); toast.success(done); } catch (reason) { toast.error(rewardErrorMessage(reason, fallback)); } finally { setBusy(false); } };
  const needsPayment = payment.status === "pending" || payment.status === "contested";
  return <>
    <BackLink label={backLabel} onClick={onBack} />
    <section className="nvu-central-section b2p-sec">
      <div className="b2p-sec-head"><h2 style={{ display: "flex", gap: 10, alignItems: "center" }}><DriverAvatar id={payment.driverId} name={payment.driverName} size={40} />{payment.driverName}</h2><Pill status={payment.status} /></div>
      <div className="b2p-sum"><div><small>Valor</small><b>{formatMoney(payment.amountCents)}</b><em>folha de {dateTimeText(payment.payrollAtMs)}</em></div></div>
      <div className="b2p-settle">{payment.items.map(item => <Row key={item.offerId} label={item.campaignName} value={formatMoney(item.cents)} />)}<Row label="Total" value={formatMoney(payment.amountCents)} strong /></div>
      {payment.status === "contested" ? <p className="b2p-note-box" data-tone="warn" role="alert"><b>Contestado:</b> {payment.contestReason}</p> : null}
      {payment.status === "paid" ? <p className="b2p-note-box" role="note">Aguardando confirmação do motorista.</p> : null}
    </section>
    {needsPayment ? <>
      <PixPayPanel payment={payment} />
      <section className="nvu-central-section b2p-sec"><div className="b2p-form">
        <div className="b2p-field"><span className="b2p-label">Código da transação Pix (opcional)</span><div className="b2p-input"><input value={e2e} maxLength={40} autoComplete="off" placeholder="Ex.: E1234567890…" onChange={event => setE2e(event.target.value)} /></div><span className="b2p-hint">Aparece no comprovante do banco.</span></div>
        <ReceiptAttach scope="reward-receipt" refId={payment.id} expectedCents={payment.amountCents} busy={busy}
          onConfirm={proof => run(() => rewardService.markPaid(payment.id, proof, e2e), "Não foi possível marcar como pago.", "Marcado como pago. O motorista foi avisado.")} />
        <div className="b2p-actions"><button type="button" className="b2p-btn" data-v="danger" disabled={busy} onClick={() => { if (window.confirm("Cancelar este pagamento? O valor volta para a próxima folha.")) void run(() => rewardService.cancelPayment(payment.id), "Não foi possível cancelar.", "Pagamento cancelado."); }}>Cancelar pagamento</button></div>
      </div></section>
    </> : <ReceiptCard payment={payment} />}
  </>;
}
