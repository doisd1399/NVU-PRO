import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Send } from "lucide-react";
import { Sheet } from "../AssistantPanels";
import { chatService } from "../../services/chatService";
import { warmCallableOnIntent } from "../../lib/warmCallables";
import { assistantRuntime } from "../../lib/assistant/runtime";
import { CHAT_MAX_TEXT } from "../../lib/chat";
import type { SituationCard } from "../../lib/assistant/situation";

/** Mensagem do empresário ao motorista sobre um trabalho (vinda de "Situação agora"): texto sugerido, editável, enviado no chat. */
export function MessageComposer({ card, onClose }: { card: SituationCard; onClose: () => void }) {
  const navigate = useNavigate();
  const nudge = card.nudge!, companyId = assistantRuntime.scope()?.companyId ?? "";
  const [text, setText] = useState(nudge.message), [sending, setSending] = useState(false), [error, setError] = useState("");
  useEffect(() => { warmCallableOnIntent("sendChatMessage"); }, []);
  const send = async () => {
    if (sending || !text.trim() || !companyId) return;
    setSending(true); setError("");
    const result = await chatService.send({ kind: "company_driver", companyId, driverId: nudge.driverId, text: text.trim(), jobId: nudge.workId });
    setSending(false);
    if (!result.ok) { setError(result.message); return; }
    assistantRuntime.recordNudge(nudge.workId);
    onClose();
    toast.success("Mensagem enviada ao motorista.", { action: { label: "Ver conversa", onClick: () => navigate(`/admin/chat/${result.threadId}`) } });
  };
  return <Sheet title="Mensagem ao motorista" subtitle={`${nudge.driverName} · ${nudge.workName}`} onClose={onClose}>
    <div className="nvu-chat-compose-sheet">
      <label className="nvu-chat-field"><span>Mensagem</span>
        <textarea value={text} maxLength={CHAT_MAX_TEXT} rows={6} onChange={event => setText(event.target.value)} aria-label="Mensagem ao motorista" /></label>
      <small className="nvu-chat-count">{text.length}/{CHAT_MAX_TEXT} · o motorista vê esta mensagem no chat e recebe um aviso</small>
      {error && <p className="nvu-chat-error" role="alert">{error}</p>}
      <div className="nvu-chat-sheet-actions">
        <button type="button" className="nvu-chat-btn is-quiet" onClick={onClose}>Cancelar</button>
        <button type="button" className="nvu-chat-btn" disabled={sending || !text.trim()} onClick={send}><Send size={15} />{sending ? "Enviando…" : "Enviar"}</button>
      </div>
    </div>
  </Sheet>;
}
