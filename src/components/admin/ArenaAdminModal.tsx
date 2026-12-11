import { ArenaBetaAccessTab } from "./arena/ArenaBetaAccessTab";
import React, { useEffect, useState } from "react";
import { competitionService, type LedgerRow, type PayoutRow } from "../../services/competitionService";
import type { PassOrder } from "../../lib/competitions";
import type { PaymentView } from "../../lib/competitionMoney";
import { ManagementDialog } from "./management/ManagementDialog";
import { PayoutsQueue, PixInbox } from "./arena/ArenaInbox";
import { ArenaEventsTab } from "./arena/ArenaEvents";
import { ArenaSummaryTab } from "./arena/ArenaSummary";
import { ArenaSettingsTab } from "./arena/ArenaSettings";
import "./management/ManagementDashboard.css";
import "./management/OperationInfoSheet.css";
import "./management/SeniorSheets.css";
import "./ArenaEventsManager.css";
import "./SeniorRota.css";

type Tab = "conferir" | "eventos" | "resumo" | "ajustes" | "acesso";
const TABS: [Tab, string][] = [["conferir", "Conferir"], ["eventos", "Eventos"], ["resumo", "Resumo"], ["ajustes", "Ajustes"], ["acesso", "Acesso Beta"]];

/**
 * Painel Sênior › Arena NVU. Cinco abas: Conferir, Eventos, Resumo, Ajustes (dinheiro, conta Pix e passes de participação) e Acesso Beta (liberação independente de empresas e motoristas). A aba de abertura é Conferir quando há algo esperando, senão Eventos.
 */
export function ArenaAdminModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab | null>(null), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const [orders, setOrders] = useState<PassOrder[]>([]), [review, setReview] = useState<PaymentView[]>([]), [recent, setRecent] = useState<PaymentView[]>([]), [ledger, setLedger] = useState<LedgerRow[]>([]), [payouts, setPayouts] = useState<PayoutRow[]>([]);
  const [ready, setReady] = useState({ orders: false, review: false, payouts: false });
  useEffect(() => {
    const onError = () => setFailed(true);
    const stops = [
      competitionService.subscribePixOrdersToConfirm({ onData: rows => { setOrders(rows); setReady(r => ({ ...r, orders: true })); }, onError }),
      competitionService.subscribePaymentsToReview({ onData: rows => { setReview(rows); setReady(r => ({ ...r, review: true })); setFailed(false); }, onError }),
      competitionService.subscribePaymentsRecent({ onData: setRecent, onError }),
      competitionService.subscribeLedger({ onData: setLedger, onError }),
      competitionService.subscribePayouts({ onData: rows => { setPayouts(rows); setReady(r => ({ ...r, payouts: true })); }, onError }),
    ];
    return () => stops.forEach(stop => stop());
  }, []);
  const pixWaiting = orders.filter(o => o.provider === "pix" && o.environment === "live" && o.status === "pending" && (o.proof || o.buyerDeclaredAtMs > 0)).length + review.length;
  const waiting = pixWaiting + payouts.filter(p => p.state === "requested").length;
  const loaded = ready.orders && ready.review && ready.payouts;
  // Abre onde há trabalho; depois que o usuário escolhe uma aba, ela não muda sozinha.
  const current: Tab = tab ?? (loaded && waiting > 0 ? "conferir" : "eventos");
  const badge = (id: Tab) => id === "conferir" ? waiting : 0;
  return <ManagementDialog title="Arena NVU" variant="sheet" skin="rota" busy={busy} onClose={onClose}>
    <div className="nvu-senior-sheet nvu-arena-sheet" data-testid="senior-arena-sheet">
      <div className="nvu-arena-seg" role="tablist" aria-label="Arena NVU">{TABS.map(([id, label]) => <button type="button" role="tab" aria-selected={current === id} data-on={current === id ? "1" : "0"} key={id} onClick={() => setTab(id)}>{label}{badge(id) ? ` · ${badge(id)}` : ""}</button>)}</div>
      {failed ? <p className="nvu-senior-error" role="alert">Não foi possível carregar alguns dados agora.</p> : null}
      {current === "conferir" ? <><PixInbox orders={orders} review={review} recent={recent} /><PayoutsQueue rows={payouts} /></> : null}
      {current === "eventos" ? <ArenaEventsTab onBusy={setBusy} /> : null}
      {current === "resumo" ? <ArenaSummaryTab ledger={ledger} payouts={payouts} payments={recent} /> : null}
      {current === "ajustes" ? <ArenaSettingsTab /> : null}
      {current === "acesso" ? <ArenaBetaAccessTab onBusy={setBusy} /> : null}
    </div>
  </ManagementDialog>;
}
