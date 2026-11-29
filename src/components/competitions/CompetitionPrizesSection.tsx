import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { useSessionStore } from "../../context/AppContext";
import { competitionService } from "../../services/competitionService";
import { MIN_PAYOUT_CENTS, competitionErrorMessage, financeEnvironment, formatMoneyCents, walletTotals, weekKeyBRT, type Settings, type WalletEntry } from "../../lib/competitions";
import { Section } from "../partnerships/shared";
import { TestEnvironmentBanner, WalletSummary, isOnlineNow, useOnline, walletStateText } from "./CompetitionParts";
import "./Competitions.css";

/**
 * Prêmios de competições na carteira: pendente (aguarda homologação), disponível, em pagamento e pago. Prêmio em dinheiro existe SÓ em evento
 * gratuito patrocinado aprovado. Uma solicitação por semana (segunda a domingo, Brasília), a partir de R$ 20,01, na chave Pix já cadastrada.
 * Sem provedor de pagamento aprovado e configurado, tudo isto roda em ambiente de TESTES, claramente identificado.
 */
export function CompetitionPrizesSection() {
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
  return <Section title="Prêmios de competições">
    {environment === "test" ? <TestEnvironmentBanner /> : null}
    <WalletSummary entries={entries} />
    <p className="cmp-note">Prêmios em dinheiro existem apenas em eventos gratuitos patrocinados aprovados. Uma solicitação de pagamento por semana (segunda a domingo, horário de Brasília), a partir de {formatMoneyCents(MIN_PAYOUT_CENTS)}, na sua chave Pix cadastrada.</p>
    <button type="button" className="b2p-btn" data-v="primary" data-block="1" disabled={busy || !online || totals.availableCents < MIN_PAYOUT_CENTS} onClick={() => void request()}>{totals.availableCents < MIN_PAYOUT_CENTS ? "Saldo disponível abaixo do mínimo" : `Solicitar pagamento da semana de ${week}`}</button>
    {entries.length ? <div>{entries.map(entry => <div className="cmp-search-hit" key={entry.id}><div /><div className="cmp-person-id"><strong>{formatMoneyCents(entry.amountCents)}</strong><small>{walletStateText(entry.state)}</small></div><span /></div>)}</div> : <p className="cmp-note">Nenhum prêmio ainda.</p>}
  </Section>;
}
