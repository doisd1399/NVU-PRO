import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Send } from "lucide-react";
import { Sheet } from "../AssistantPanels";
import { chatService } from "../../services/chatService";
import { assistantRuntime } from "../../lib/assistant/runtime";
import type { SituationCard } from "../../lib/assistant/situation";

/** Quantas mensagens saem de uma vez: abaixo do limite de 20 por minuto do chat. */
export const BATCH_MAX = 15;

/** Cobrança em lote ("Cobrar todos"): uma mensagem própria para cada motorista, sobre o trabalho dele, depois de uma confirmação. */
export function BatchMessageComposer({ cards, onClose }: { cards: SituationCard[]; onClose: () => void }) {
  const navigate = useNavigate();
  const targets = cards.filter(card => card.nudge).slice(0, BATCH_MAX), companyId = assistantRuntime.scope()?.companyId ?? "";
  const [sending, setSending] = useState(false), [failed, setFailed] = useState<string[]>([]);
  const send = async () => {
    if (sending || !companyId) return;
    setSending(true); setFailed([]);
    const errors: string[] = []; let sent = 0;
    for (const card of targets) {
      const nudge = card.nudge!;
      const result = await chatService.send({ kind: "company_driver", companyId, driverId: nudge.driverId, text: nudge.message, jobId: nudge.workId });
      if (result.ok) { sent++; assistantRuntime.recordNudge(nudge.workId); } else errors.push(`${nudge.driverName}: ${result.message}`);
    }
    setSending(false);
    if (errors.length) { setFailed(errors); if (sent) toast.success(sent === 1 ? "1 mensagem enviada." : `${sent} mensagens enviadas.`); return; }
    onClose();
    toast.success(sent === 1 ? "1 mensagem enviada." : `${sent} mensagens enviadas.`, { action: { label: "Ver conversas", onClick: () => navigate("/admin/chat") } });
  };
  return <Sheet title={`Cobrar ${targets.length} ${targets.length === 1 ? "motorista" : "motoristas"}`} subtitle="Cada um recebe uma mensagem própria, sobre o seu trabalho" onClose={onClose}>
    <div className="nvu-chat-compose-sheet">
      <ul className="nvu-voice-plain" aria-label="Motoristas que serão cobrados">
        {targets.map(card => <li key={card.id}><span><strong>{card.nudge!.driverName}</strong><small>{card.nudge!.workName} · {card.tag}</small></span></li>)}
      </ul>
      {cards.length > BATCH_MAX && <small className="nvu-chat-count">Serão enviadas {BATCH_MAX} agora; as demais continuam na lista.</small>}
      <small className="nvu-chat-count">Os motoristas veem a mensagem no chat e recebem um aviso.</small>
      {failed.length > 0 && <div className="nvu-chat-error" role="alert"><strong>Não foi possível enviar para:</strong><ul>{failed.map(line => <li key={line}>{line}</li>)}</ul></div>}
      <div className="nvu-chat-sheet-actions">
        <button type="button" className="nvu-chat-btn is-quiet" onClick={onClose}>Cancelar</button>
        <button type="button" className="nvu-chat-btn" disabled={sending || targets.length === 0} onClick={send}><Send size={15} />{sending ? "Enviando…" : targets.length === 1 ? "Enviar mensagem" : `Enviar ${targets.length} mensagens`}</button>
      </div>
    </div>
  </Sheet>;
}
