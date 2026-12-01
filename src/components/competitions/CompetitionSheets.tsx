import React, { useState } from "react";
import { toast } from "sonner";
import { Sheet } from "../AssistantPanels";
import { competitionService } from "../../services/competitionService";
import { SANDBOX_PASS_PRICE_CENTS, competitionErrorMessage, effectivePassPrice, financeEnvironment, formatMoneyCents, type Pass, type Settings } from "../../lib/competitions";
import { TestEnvironmentBanner } from "./CompetitionParts";
import { parseMoneyToCents } from "../../lib/partnerships";
import type { PassObtainedInfo } from "./PassObtained";

/** Data e hora digitadas valem no horário de Brasília (o mesmo que o app mostra). */
export const brtToMs = (value: string): number => value ? Date.parse(`${value}:00-03:00`) : NaN;
export const msToBrtInput = (ms: number): string => ms ? new Date(ms - 3 * 3_600_000).toISOString().slice(0, 16) : "";

/**
 * Compra de passes. O preço vem da organização; enquanto ela não define, o ambiente de TESTES usa um preço simulado (nenhum dinheiro real).
 * Em testes o próprio comprador conclui a compra simulada em um toque; pagamento real só é creditado pelo provedor, depois de confirmado.
 */
export function BuyPassesSheet({ settings, isOrganization, onClose, passes, onObtained }: { settings: Settings | null; isOrganization: boolean; onClose: () => void; passes: Pass[]; /** Quando informado, a confirmação da compra abre a tela "Você ganhou um novo passe!" no lugar do aviso simples. */ onObtained?: (info: PassObtainedInfo) => void }) {
  const [quantity, setQuantity] = useState(1), [busy, setBusy] = useState(false), [order, setOrder] = useState<{ id: string; environment: "test" | "live" } | null>(null), [error, setError] = useState("");
  const { cents: price, simulated } = effectivePassPrice(settings), environment = settings ? financeEnvironment(settings) : "test";
  /** Compra de teste confirmada pelo servidor: mostra a tela do passe (ou o aviso simples, sem o painel que a abre). */
  const obtained = (credited: number) => { onClose(); if (onObtained) onObtained({ count: Math.max(1, credited), environment: "test" }); else toast.success(`${credited} ${credited === 1 ? "passe creditado" : "passes creditados"} (teste).`); };
  const buy = async () => {
    setBusy(true); setError("");
    try {
      const result = await competitionService.buyPasses(quantity);
      setOrder({ id: result.orderId, environment: result.environment });
      if (result.environment === "test") { const done = await competitionService.confirmSandboxOrder(result.orderId); obtained(done.credited); }
    } catch (e) { setError(competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  const confirmTest = async () => {
    if (!order) return; setBusy(true); setError("");
    try { const r = await competitionService.confirmSandboxOrder(order.id); obtained(r.credited); }
    catch (e) { setError(competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  const available = passes.filter(p => p.state === "available").length;
  return <Sheet title="Passes de organização" subtitle="O passe remunera o serviço de organizar um desafio. Convidados não precisam de passe." onClose={onClose}>
    <div className="cmp-form">
      {environment === "test" ? <TestEnvironmentBanner /> : null}
      <p className="cmp-note">Você tem <b>{available}</b> {available === 1 ? "passe disponível" : "passes disponíveis"}. Ele fica <b>reservado</b> ao enviar os convites e só é <b>utilizado</b> quando o desafio começa. Recusa, expiração ou cancelamento antes do início devolvem o passe; remarcar mantém a reserva.</p>
      {price == null ? <p className="cmp-note" data-tone="warn">A organização ainda não configurou o preço do passe. A compra não está disponível por enquanto.</p> : <>
        <label className="cmp-field"><span>Quantidade (1 a 10)</span><input className="cmp-input" type="number" min={1} max={10} inputMode="numeric" value={quantity} onChange={event => setQuantity(Math.max(1, Math.min(10, Number(event.target.value) || 1)))} /></label>
        <p className="cmp-note">Preço de cada passe: <b>{formatMoneyCents(price)}</b>{simulated && !settings?.passPriceCents ? " (preço de teste)" : ""} · Total: <b>{formatMoneyCents(price * quantity)}</b></p>
        {!order || order.environment === "live" ? <button type="button" className="b2p-btn" data-v="primary" data-block="1" disabled={busy || Boolean(order)} onClick={() => void buy()}>{busy ? "Processando…" : environment === "test" ? `Obter ${quantity === 1 ? "passe" : "passes"} (teste)` : "Pagar"}</button> : null}
        {order && order.environment === "live" ? <p className="cmp-note">Pedido criado. Os passes só são creditados depois que o pagamento for <b>confirmado</b> pelo provedor.</p> : null}
        {order && order.environment === "test" && error ? <button type="button" className="b2p-btn" data-v="ghost" data-block="1" disabled={busy} onClick={() => void confirmTest()}>Tentar concluir a compra de teste de novo</button> : null}
      </>}
      {error ? <p className="cmp-note" data-tone="bad" role="alert">{error}</p> : null}
      {isOrganization ? <p className="cmp-note">Organização: defina o preço real em Configurar. Sem preço definido, o ambiente de testes usa {formatMoneyCents(SANDBOX_PASS_PRICE_CENTS)} simulados.</p> : null}
      <p className="cmp-note">Reembolso: passe disponível pode ser pedido a qualquer momento; passe já utilizado (serviço prestado) é analisado caso a caso, preservando seus direitos.</p>
    </div>
  </Sheet>;
}

/** Configurações da organização: preço do passe, contato oficial de patrocínio e modo financeiro. */
export function SettingsSheet({ settings, onClose }: { settings: Settings | null; onClose: () => void }) {
  const [price, setPrice] = useState(settings?.passPriceCents != null ? (settings.passPriceCents / 100).toFixed(2).replace(".", ",") : "");
  const [kind, setKind] = useState<"whatsapp" | "email" | "url">(settings?.sponsorContact?.kind || "email");
  const [value, setValue] = useState(settings?.sponsorContact?.value || ""), [label, setLabel] = useState(settings?.sponsorContact?.label || "Contato oficial NVU");
  const [mode, setMode] = useState<"test" | "live">(settings?.financeMode || "test"), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const save = async () => {
    setBusy(true); setError("");
    try {
      const cents = price.trim() ? parseMoneyToCents(price) : null;
      await competitionService.saveSettings({ passPriceCents: cents, financeMode: mode, sponsorContact: value.trim() ? { label, kind, value: value.trim() } : null });
      toast.success("Configurações salvas."); onClose();
    } catch (e) { setError(competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  return <Sheet title="Configurações da organização" subtitle="Só a organização da NVU altera estes dados." onClose={onClose}>
    <div className="cmp-form">
      <label className="cmp-field"><span>Preço de cada passe (R$) — vazio usa o preço de teste (R$ 10,00 simulados)</span><input className="cmp-input" inputMode="decimal" placeholder="Ex.: 15,00" value={price} onChange={event => setPrice(event.target.value)} /></label>
      <div className="cmp-field"><span>Contato oficial para patrocínio</span>
        <div className="cmp-seg" role="radiogroup" aria-label="Tipo de contato">{([["email", "E-mail"], ["whatsapp", "WhatsApp"], ["url", "Link"]] as const).map(([id, text]) => <button type="button" role="radio" aria-checked={kind === id} key={id} data-on={kind === id ? "1" : "0"} onClick={() => setKind(id)}>{text}</button>)}</div>
        <input className="cmp-input" value={value} onChange={event => setValue(event.target.value)} placeholder={kind === "email" ? "contato@…" : kind === "whatsapp" ? "+55 21 90000-0000" : "https://…"} aria-label="Contato oficial" />
        <input className="cmp-input" value={label} onChange={event => setLabel(event.target.value)} aria-label="Nome do contato" /></div>
      <div className="cmp-field"><span>Pagamentos</span>
        <div className="cmp-seg" role="radiogroup" aria-label="Modo financeiro">{([["test", "Testes"], ["live", "Real"]] as const).map(([id, text]) => <button type="button" role="radio" aria-checked={mode === id} key={id} data-on={mode === id ? "1" : "0"} onClick={() => setMode(id)}>{text}</button>)}</div>
        <p className="cmp-note">Pagamento real só vale com o provedor aprovado e configurado no servidor. Sem isso, mesmo em “Real” tudo continua em ambiente de testes.</p></div>
      {error ? <p className="cmp-note" data-tone="bad" role="alert">{error}</p> : null}
      <button type="button" className="b2p-btn" data-v="primary" data-block="1" disabled={busy} onClick={() => void save()}>{busy ? "Salvando…" : "Salvar"}</button>
    </div>
  </Sheet>;
}
