import React from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Wallet } from "lucide-react";
import { useSessionStore } from "../../context/AppContext";
import { useDriverPayments, useDriverRewards } from "../../hooks/useRewards";
import { formatMoney } from "../../lib/partnerships";

/** Entrada da Carteira. No Trabalho atual (`guide`) ela é o caminho para a página e aparece sempre; nos outros lugares, só quando há o que ver. */
export function DriverRewardsEntry({ look }: { look?: "guide" } = {}) {
  const { currentUser } = useSessionStore();
  const { offers, ready } = useDriverRewards(currentUser?.id), { payments, ready: paymentsReady } = useDriverPayments(currentUser?.id), toConfirm = payments.filter(item => item.status === "paid").length;
  const now = Date.now(), pending = offers.filter(offer => offer.status === "pending" && offer.endMs >= now).length, accepted = offers.filter(offer => offer.status === "accepted" && offer.endMs >= now - 7 * 86_400_000);
  const empty = !pending && !accepted.length && !toConfirm;
  if (empty && look !== "guide") return null;
  const total = accepted.reduce((sum, offer) => sum + offer.totalCents, 0);
  // Luz-guia: o cartão NVU no rodapé do Trabalho atual, com o mesmo conteúdo.
  if (look === "guide") return <Link to="/driver/recompensas" className="lg-cart" data-testid="driver-rewards-entry">
    <span className="lg-cartao" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 1l2.700 8.300L23 12l-8.300 2.700L12 23l-2.700-8.300L1 12l8.300-2.700z" fill="currentColor" /></svg></span>
    <span className="lg-tx"><small>Carteira{empty || toConfirm || pending ? null : <span className="lg-largo">, você já ganhou</span>}</small>
      {toConfirm ? <b className="is-frase">{toConfirm} {toConfirm === 1 ? "pagamento" : "pagamentos"} a confirmar</b>
        : pending ? <b className="is-frase">{pending} {pending === 1 ? "oferta nova" : "ofertas novas"}<span className="lg-largo"> para responder</span></b>
        : empty ? <b className="is-frase is-calma">{ready && paymentsReady ? "Ganhos e ofertas" : "\u00a0"}</b>
        : <b className="is-valor">{formatMoney(total)}</b>}</span>
  </Link>;
  return <Link to="/driver/recompensas" className="order-2 mb-3 flex items-center gap-3 rounded-2xl border border-[var(--nvu-line)] bg-[var(--nvu-surface,#fff)] px-4 py-3 text-left no-underline" data-testid="driver-rewards-entry">
    <Wallet size={22} aria-hidden="true" />
    <span className="flex-1 min-w-0"><strong className="block text-[14px]">Carteira</strong><small className="block text-[12px] opacity-70">{toConfirm ? `${toConfirm} ${toConfirm === 1 ? "pagamento" : "pagamentos"} para confirmar` : pending ? `${pending} ${pending === 1 ? "oferta nova" : "ofertas novas"} para responder` : `Você já ganhou ${formatMoney(total)}`}</small></span>
    <ChevronRight size={18} aria-hidden="true" />
  </Link>;
}
