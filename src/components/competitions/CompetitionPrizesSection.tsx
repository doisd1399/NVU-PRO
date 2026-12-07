import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { useSessionStore } from "../../context/AppContext";
import { competitionService } from "../../services/competitionService";
import { MIN_PAYOUT_CENTS, WALLET_KIND_LABEL, competitionErrorMessage, financeEnvironment, formatMoneyCents, walletTotals, weekKeyBRT, type Settings, type WalletEntry } from "../../lib/competitions";
import { ArenaButton, Note, Section } from "./ArenaParts";
import { isOnlineNow, useOnline, walletStateText } from "./CompetitionParts";
import "./Competitions.css";

/**
 * Prêmios de competições na carteira: pendente (aguarda homologação), disponível, em pagamento e pago. Prêmio em dinheiro existe SÓ em evento
 * gratuito patrocinado aprovado. Uma solicitação por semana (segunda a domingo, Brasília), a partir de R$ 20,00, na chave Pix já cadastrada.
 * Sem provedor de pagamento aprovado e configurado, tudo isto roda em ambiente de TESTES, claramente identificado.
 */
export function CompetitionPrizesSection({ title = "Prêmios de competições" }: { title?: string } = {}) {
  const { currentUser } = useSessionStore();
  const uid = String(currentUser?.id || "");
  const [entries, setEntries] = useState<WalletEntry[]>([]), [settings, setSettings] = useState<Settings | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!uid) return;
    const stops = [competitionService.subscribeWallet(uid, { onData: setEntries, onError: () => undefined }), competitionService.subscribeSettings({ onData: setSettings, onError: () => undefined })];
    return () => stops.forEach(stop => stop());
  }, [uid]);
  const totals = walletTotals(entries), online = useOnline(), environment = settings ? financeEnvironment(settings) : "test";
  const week = weekKeyBRT(Date.now()).split("-").reverse().slice(0, 2).join("/");
  const request = async () => {
    if (!isOnlineNow()) { toast.error("Sem conexão. O pedido NÃO foi enviado."); return; }
    setBusy(true);
    try { const r = await competitionService.requestPayout(); toast.success(r.replayed ? "Você já tem uma solicitação nesta semana." : `Pagamento solicitado: ${formatMoneyCents(r.amountCents)}${r.environment === "test" ? " (teste)" : ""}.`); }
    catch (error) { toast.error(competitionErrorMessage(error, "Não foi possível solicitar o pagamento.")); } finally { setBusy(false); }
  };
  const belowMin = totals.availableCents < MIN_PAYOUT_CENTS;
  return <Section title={title} aside={environment === "test" ? <span className="arena-env" title="Nenhum pagamento real é feito ou recebido">Ambiente de testes</span> : undefined}>
    <div className="arena-wallet" data-testid="wallet">
      <div className="arena-wallet-main"><small>Disponível para saque</small><b>{formatMoneyCents(totals.availableCents)}</b></div>
      <dl className="arena-wallet-lines">
        <div><dt>Pendente (aguarda homologação)</dt><dd>{formatMoneyCents(totals.pendingCents)}</dd></div>
        <div><dt>Em pagamento</dt><dd>{formatMoneyCents(totals.inPaymentCents)}</dd></div>
        <div><dt>Pago</dt><dd>{formatMoneyCents(totals.paidCents)}</dd></div>
      </dl>
    </div>
    {environment === "test" ? <p className="arena-note">Valores simulados: nenhum pagamento real é feito ou recebido até haver um provedor aprovado.</p> : null}
    <ArenaButton variant="solid" icon="none" disabled={busy || !online || belowMin} onClick={() => void request()}>Solicitar pagamento da semana de {week}</ArenaButton>
    {belowMin ? <p className="arena-note" data-tone="warn" role="status">Saldo disponível abaixo do mínimo para solicitar.</p> : null}
    <p className="arena-note">Um pedido por semana (segunda a domingo, horário de Brasília), a partir de {formatMoneyCents(MIN_PAYOUT_CENTS)}, na sua chave Pix cadastrada; os gestores são avisados. Prêmios e devoluções entram aqui após a homologação.</p>
    <h3 className="arena-h3">Extrato</h3>
    {entries.length ? <div className="arena-rows">{entries.map(entry => <div className="arena-row" key={entry.id}><span>{WALLET_KIND_LABEL[entry.kind || "prize"]} · {walletStateText(entry.state)}</span><span data-money="1">{formatMoneyCents(entry.amountCents)}</span></div>)}</div> : <Note>Nenhum prêmio ainda.</Note>}
  </Section>;
}
