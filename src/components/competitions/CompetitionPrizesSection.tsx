import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { useSessionStore } from "../../context/AppContext";
import { competitionService } from "../../services/competitionService";
import { MIN_PAYOUT_CENTS, competitionErrorMessage, financeEnvironment, formatMoneyCents, walletTotals, weekKeyBRT, type Settings, type WalletEntry } from "../../lib/competitions";
import { ArenaButton, Note, Section, Tile, Tiles } from "./ArenaParts";
import { TestEnvironmentBanner, isOnlineNow, useOnline, walletStateText } from "./CompetitionParts";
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
    <Tiles><Tile value={formatMoneyCents(totals.pendingCents)} label="Pendente (aguarda homologação)" /><Tile value={formatMoneyCents(totals.availableCents)} label="Disponível" /><Tile value={formatMoneyCents(totals.inPaymentCents)} label="Em pagamento" /><Tile value={formatMoneyCents(totals.paidCents)} label="Pago" /></Tiles>
    <Note>Prêmios em dinheiro existem apenas em eventos gratuitos patrocinados aprovados. Uma solicitação de pagamento por semana (segunda a domingo, horário de Brasília), a partir de {formatMoneyCents(MIN_PAYOUT_CENTS)}, na sua chave Pix cadastrada.</Note>
    <ArenaButton variant="solid" icon="none" disabled={busy || !online || totals.availableCents < MIN_PAYOUT_CENTS} onClick={() => void request()}>{totals.availableCents < MIN_PAYOUT_CENTS ? `Saldo disponível abaixo do mínimo` : `Solicitar pagamento da semana de ${week}`}</ArenaButton>
    {entries.length ? <div className="arena-rows">{entries.map(entry => <div className="arena-row" key={entry.id}><span>{walletStateText(entry.state)}</span><span>{formatMoneyCents(entry.amountCents)}</span></div>)}</div> : <Note>Nenhum prêmio ainda.</Note>}
  </Section>;
}
