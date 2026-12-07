import React, { useMemo, useState } from "react";
import type { LedgerRow, PayoutRow } from "../../../services/competitionService";
import { reais, type PaymentView } from "../../../lib/competitionMoney";
import { PIX_LABEL, type PixType } from "../../../lib/partnerships";
import { fmtDateTime } from "../../partnerships/shared";

type Env = "test" | "live";
const envText = (env: Env) => env === "live" ? "Real" : "Testes";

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
function Report({ ledger, payouts, payments, env, onEnv }: { ledger: LedgerRow[]; payouts: PayoutRow[]; payments: PaymentView[]; env: Env; onEnv: (env: Env) => void }) {
  const rows = useMemo(() => groupLedger(ledger).filter(item => item.env === env), [ledger, env]);
  const sum = (key: "hold" | "prize" | "refund" | "fee") => rows.reduce((acc, item) => acc + item[key], 0), held = rows.reduce((acc, item) => acc + Math.max(0, heldOf(item)), 0);
  const broken = rows.filter(item => heldOf(item) < 0);
  const pay = payouts.filter(p => p.environment === env), paid = pay.filter(p => p.state === "paid").reduce((a, p) => a + p.amountCents, 0), requested = pay.filter(p => p.state === "requested").reduce((a, p) => a + p.amountCents, 0);
  const confirmed = payments.filter(p => p.environment === env && ["confirmed", "spent", "refunded"].includes(p.state)).reduce((a, p) => a + p.amountCents, 0);
  return <section className="nvu-senior-form" aria-label="Relatório" data-testid="finance-report">
    <h3>Conciliação</h3><EnvChips env={env} onChange={onEnv} />
    <div className="nvu-arena-vals" data-testid="finance-values">
      {([["Pagamentos confirmados (recebidos)", confirmed], ["Colocado em disputas (retenções)", sum("hold")], ["Prêmios pagos aos vencedores", sum("prize")], ["Devoluções", sum("refund")], ["Taxas da NVU (receita)", sum("fee"), true], ["Ainda retido", held], ["Saques pagos", paid], ["Saques pedidos (em aberto)", requested]] as [string, number, boolean?][]).map(([label, cents, revenue]) =>
        <div className="nvu-arena-val" data-hl={revenue ? "1" : undefined} key={label}><b>{reais(cents)}</b><small>{label}</small></div>)}
    </div>
    {broken.length ? <p className="nvu-senior-error" role="alert" data-testid="report-broken">{broken.length} {broken.length === 1 ? "disputa" : "disputas"} com diferença no livro-razão (prêmio + devolução + taxa maior que o retido): {broken.slice(0, 3).map(item => item.competitionId.slice(0, 12)).join(", ")}. Investigue antes de pagar.</p> : <p className="nvu-senior-note">Livro-razão fechado: retido = prêmios + devoluções + taxas + ainda retido, em todas as disputas conferidas.</p>}
  </section>;
}


/** Resumo da Arena: conciliação do dinheiro (recebido, retido, prêmios, devoluções, taxas) e os últimos saques pagos. */
export function ArenaSummaryTab({ ledger, payouts, payments }: { ledger: LedgerRow[]; payouts: PayoutRow[]; payments: PaymentView[] }) {
  const [env, setEnv] = useState<Env>("live");
  const history = payouts.filter(p => p.environment === env && p.state !== "requested").slice(0, 10);
  return <>
    <Report ledger={ledger} payouts={payouts} payments={payments} env={env} onEnv={setEnv} />
    {history.length ? <section className="nvu-senior-form" aria-label="Saques recentes" data-testid="arena-payout-history">
      <h3>Saques recentes</h3>
      <div className="nvu-senior-guides">{history.map(r => <div className="nvu-senior-guide" key={r.id}>
        <div><strong>{r.userName || "Motorista"} · {reais(r.amountCents)}</strong><small>{PIX_LABEL[r.pixType as PixType] || "Chave"} · {r.state === "paid" ? "Pago" : "Não pago (devolvido à carteira)"} · {fmtDateTime(r.requestedAtMs)}</small></div>
      </div>)}</div>
    </section> : null}
  </>;
}
