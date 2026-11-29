import React, { useState } from "react";
import { toast } from "sonner";
import { Sheet } from "../AssistantPanels";
import { competitionService } from "../../services/competitionService";
import { useOperationalStore } from "../../context/AppContext";
import { SANDBOX_PASS_PRICE_CENTS, competitionErrorMessage, effectivePassPrice, financeEnvironment, formatMoneyCents, type Competition, type Pass, type Settings } from "../../lib/competitions";
import { TestEnvironmentBanner } from "./CompetitionParts";
import { parseMoneyToCents } from "../../lib/partnerships";

/** Data e hora digitadas valem no horário de Brasília (o mesmo que o app mostra). */
export const brtToMs = (value: string): number => value ? Date.parse(`${value}:00-03:00`) : NaN;
export const msToBrtInput = (ms: number): string => ms ? new Date(ms - 3 * 3_600_000).toISOString().slice(0, 16) : "";

/**
 * Compra de passes. O preço vem da organização; enquanto ela não define, o ambiente de TESTES usa um preço simulado (nenhum dinheiro real).
 * Em testes o próprio comprador conclui a compra simulada em um toque; pagamento real só é creditado pelo provedor, depois de confirmado.
 */
export function BuyPassesSheet({ settings, isOrganization, onClose, passes }: { settings: Settings | null; isOrganization: boolean; onClose: () => void; passes: Pass[] }) {
  const [quantity, setQuantity] = useState(1), [busy, setBusy] = useState(false), [order, setOrder] = useState<{ id: string; environment: "test" | "live" } | null>(null), [error, setError] = useState("");
  const { cents: price, simulated } = effectivePassPrice(settings), environment = settings ? financeEnvironment(settings) : "test";
  const buy = async () => {
    setBusy(true); setError("");
    try {
      const result = await competitionService.buyPasses(quantity);
      setOrder({ id: result.orderId, environment: result.environment });
      if (result.environment === "test") { const done = await competitionService.confirmSandboxOrder(result.orderId); toast.success(`${done.credited} ${done.credited === 1 ? "passe creditado" : "passes creditados"} (teste).`); onClose(); }
    } catch (e) { setError(competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  const confirmTest = async () => {
    if (!order) return; setBusy(true); setError("");
    try { const r = await competitionService.confirmSandboxOrder(order.id); toast.success(`${r.credited} ${r.credited === 1 ? "passe creditado" : "passes creditados"} (teste).`); onClose(); }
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

/** Evento oficial (organização): rascunho → publicar. Com taxa (um passe por participante, sem prêmio) ou gratuito patrocinado (prêmio já financiado). */
export function EventEditorSheet({ event, onClose }: { event?: Competition; onClose: () => void }) {
  const { simulators } = useOperationalStore();
  const base = event?.terms;
  const [title, setTitle] = useState(event?.title || ""), [description, setDescription] = useState(event?.event?.description || ""), [capacity, setCapacity] = useState<5 | 10>((event?.event?.capacity as 5 | 10) || 5);
  const [mode, setMode] = useState<"fee" | "sponsored">(event?.event?.mode || "fee"), [simulatorId, setSimulatorId] = useState(base?.simulatorId || String((simulators as { id?: string }[])[0]?.id || ""));
  const [starts, setStarts] = useState(msToBrtInput(base?.startsAtMs || 0)), [ends, setEnds] = useState(msToBrtInput(base?.endsAtMs || 0)), [goal, setGoal] = useState(String(base?.tripGoal || 10));
  const [trailer, setTrailer] = useState<"any" | "required" | "none">(base?.transport.trailerRule || "any"), [cargo, setCargo] = useState(base?.transport.cargoType || "");
  const [prize, setPrize] = useState(event?.event?.prize ? (event.event.prize.totalCents / 100).toFixed(2).replace(".", ",") : ""), [split, setSplit] = useState<"100" | "60,30,10">(event?.event?.prize?.shares.length === 3 ? "60,30,10" : "100");
  const [sponsor, setSponsor] = useState(event?.event?.prize?.sponsorName || ""), [funded, setFunded] = useState(Boolean(event?.event?.prize?.funded)), [fundingRef, setFundingRef] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const build = () => ({
    ...(event ? { eventId: event.id } : {}), title, description, capacity, mode, simulatorId,
    terms: { tripGoal: Number(goal), startsAtMs: brtToMs(starts), endsAtMs: brtToMs(ends), transport: { cargoType: cargo, notes: "", trailerRule: trailer }, vehicles: { mode: "any", models: [] } },
    ...(mode === "sponsored" ? { prize: { totalCents: parseMoneyToCents(prize), shares: split === "100" ? [100] : [60, 30, 10], sponsorName: sponsor, funded, fundingRef } } : {}),
  });
  const run = async (publish: boolean) => {
    setBusy(true); setError("");
    try {
      const saved = await competitionService.saveEvent(build());
      if (publish) await competitionService.publishEvent(saved.eventId);
      toast.success(publish ? "Evento publicado. As inscrições estão abertas." : "Rascunho salvo."); onClose();
    } catch (e) { setError(competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  return <Sheet title={event ? "Editar evento" : "Novo evento oficial"} subtitle="Evento de 5 ou 10 participantes. Vence quem tiver mais viagens válidas." onClose={onClose}>
    <div className="cmp-form">
      <label className="cmp-field"><span>Título</span><input className="cmp-input" value={title} maxLength={80} onChange={e => setTitle(e.target.value)} /></label>
      <label className="cmp-field"><span>Descrição</span><textarea className="cmp-textarea" value={description} maxLength={400} onChange={e => setDescription(e.target.value)} /></label>
      <div className="cmp-field"><span>Participantes</span><div className="cmp-seg">{([5, 10] as const).map(n => <button type="button" key={n} data-on={capacity === n ? "1" : "0"} onClick={() => setCapacity(n)}>{n} participantes</button>)}</div></div>
      <div className="cmp-field"><span>Formato</span><div className="cmp-seg">{([["fee", "Com taxa pelo serviço"], ["sponsored", "Gratuito patrocinado"]] as const).map(([id, text]) => <button type="button" key={id} data-on={mode === id ? "1" : "0"} onClick={() => setMode(id)}>{text}</button>)}</div>
        <p className="cmp-note">{mode === "fee" ? "Cada participante usa um passe. A taxa remunera a organização e NÃO vira prêmio em dinheiro." : "Participar não exige passe. O prêmio é fixo e precisa estar financiado antes de publicar."}</p></div>
      <label className="cmp-field"><span>Simulador</span><select className="cmp-select" value={simulatorId} onChange={e => setSimulatorId(e.target.value)}>{(simulators as { id?: string; name?: string }[]).map(s => <option key={String(s.id)} value={String(s.id)}>{String(s.name || s.id)}</option>)}</select></label>
      <div className="cmp-two cmp-dates"><label className="cmp-field"><span>Início (Brasília)</span><input className="cmp-input" type="datetime-local" value={starts} onChange={e => setStarts(e.target.value)} /></label><label className="cmp-field"><span>Fim (Brasília)</span><input className="cmp-input" type="datetime-local" value={ends} onChange={e => setEnds(e.target.value)} /></label></div>
      <div className="cmp-two"><label className="cmp-field"><span>Meta de viagens</span><input className="cmp-input" type="number" min={1} max={500} value={goal} onChange={e => setGoal(e.target.value)} /></label>
        <label className="cmp-field"><span>Reboque</span><select className="cmp-select" value={trailer} onChange={e => setTrailer(e.target.value as typeof trailer)}><option value="any">Qualquer</option><option value="required">Obrigatório</option><option value="none">Não permitido</option></select></label></div>
      <label className="cmp-field"><span>Tipo de carga (opcional)</span><input className="cmp-input" value={cargo} maxLength={80} onChange={e => setCargo(e.target.value)} /></label>
      {mode === "sponsored" ? <>
        <div className="cmp-two"><label className="cmp-field"><span>Prêmio total (R$)</span><input className="cmp-input" inputMode="decimal" value={prize} onChange={e => setPrize(e.target.value)} /></label>
          <label className="cmp-field"><span>Divisão</span><select className="cmp-select" value={split} onChange={e => setSplit(e.target.value as typeof split)}><option value="100">1º leva tudo</option><option value="60,30,10">60% / 30% / 10%</option></select></label></div>
        <label className="cmp-field"><span>Patrocinador</span><input className="cmp-input" value={sponsor} maxLength={80} onChange={e => setSponsor(e.target.value)} /></label>
        <label className="cmp-field"><span>Referência do financiamento (comprovante/contrato)</span><input className="cmp-input" value={fundingRef} maxLength={120} onChange={e => setFundingRef(e.target.value)} /></label>
        <label className="cmp-note"><input type="checkbox" checked={funded} onChange={e => setFunded(e.target.checked)} /> Confirmo que o prêmio já foi financiado pelo patrocinador</label>
      </> : null}
      {error ? <p className="cmp-note" data-tone="bad" role="alert">{error}</p> : null}
      <div className="cmp-actions"><button type="button" className="b2p-btn" data-v="ghost" disabled={busy} onClick={() => void run(false)}>Salvar rascunho</button><button type="button" className="b2p-btn" data-v="primary" disabled={busy} onClick={() => void run(true)}>{busy ? "Enviando…" : "Publicar"}</button></div>
    </div>
  </Sheet>;
}
