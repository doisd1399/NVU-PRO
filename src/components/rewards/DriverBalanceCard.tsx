import React from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { formatMoney } from "../../lib/partnerships";
import { COMPANY_PAYMENT_LABEL, dateTimeText, type RewardPayment } from "../../lib/rewardPayments";
import type { DriverBalance } from "../../lib/rewardWeeks";
import { DriverAvatar } from "./DriverAvatar";

/** As três contas do saldo: o que foi ganho nesta semana, o que ficou de semanas anteriores e tudo o que falta pagar. */
export const BalanceFigures = ({ row }: { row: Pick<DriverBalance, "week" | "carried" | "total"> }) => <dl className="b2p-bal-sum">
  <div><dt>Esta semana</dt><dd>{formatMoney(row.week)}</dd></div>
  <div><dt>Acumulado</dt><dd>{formatMoney(row.carried)}</dd></div>
  <div data-total=""><dt>Total pendente</dt><dd>{formatMoney(row.total)}</dd></div>
</dl>;

/** Semana a semana: quanto rendeu e quanto ainda falta. */
export function BalanceWeeks({ row }: { row: DriverBalance }) {
  return <div className="b2p-bal-weeks">
    {row.weeks.map((week) => <div key={week.key}><span>{week.label}</span><b>{formatMoney(week.earned)}</b><em data-done={week.pending ? undefined : ""}>{!week.pending ? "Pago" : week.pending === week.earned ? "Pendente" : `Falta ${formatMoney(week.pending)}`}</em></div>)}
    {row.waiting.map((item) => <div key={item.id} data-wait=""><span>{item.name}</span><b>{formatMoney(item.cents)}</b><em>{item.of ? `Ao concluir, ${item.trips} de ${item.of}` : "Ao concluir"}</em></div>)}
  </div>;
}

/** Folha da empresa: um motorista com o saldo dele, os pagamentos abertos e as semanas. */
export function DriverBalanceCard({ row, onOpen }: { row: DriverBalance; onOpen: (payment: RewardPayment) => void }) {
  const [more, setMore] = React.useState(false), lines = row.weeks.length + row.waiting.length;
  const note = [row.monthly ? `${formatMoney(row.monthly)} do mês em andamento` : "", row.confirming ? `${formatMoney(row.confirming)} pago, aguardando confirmação` : ""].filter(Boolean);
  return <article className="b2p-bal" data-testid="driver-balance">
    <header><DriverAvatar id={row.driverId} name={row.driverName} size={40} /><h3>{row.driverName}</h3></header>
    <BalanceFigures row={row} />
    {note.map((text) => <p key={text} className="b2p-hint">{text}</p>)}
    {row.open.map((payment) => <button type="button" className="b2p-bal-pay" key={payment.id} onClick={() => onOpen(payment)} aria-label={`${payment.driverName}, ${formatMoney(payment.amountCents)}, ${COMPANY_PAYMENT_LABEL[payment.status]}`}>
      <span><b>{payment.status === "contested" ? "Resolver" : "Pagar"} {formatMoney(payment.amountCents)}</b><small data-tone={payment.status === "contested" || !payment.pixKey ? "warn" : undefined}>{payment.status === "contested" ? "Contestado pelo motorista" : payment.pixKey ? `Folha de ${dateTimeText(payment.payrollAtMs).slice(0, 10)}` : "Sem chave Pix"}</small></span><ChevronRight size={18} aria-hidden="true" /></button>)}
    {lines > 0 && <button type="button" className="b2p-bal-more" aria-expanded={more} onClick={() => setMore(!more)}>{more ? "Ocultar semanas" : "Ver por semana"}<ChevronDown size={16} aria-hidden="true" /></button>}
    {more && <BalanceWeeks row={row} />}
  </article>;
}
