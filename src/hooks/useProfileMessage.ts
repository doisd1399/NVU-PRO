import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { resolveTarget, type ChatTarget } from "../lib/chat";

/** "Mensagem" de qualquer perfil/card: abre a conversa certa (mesma regra do servidor) e volta para onde estava. */
export function useProfileMessage(viewer: { role: "admin" | "driver"; companyId: string; userId: string }, returnTo: { url: string; state?: unknown }) {
  const navigate = useNavigate();
  const resolver = (target: ChatTarget) => resolveTarget(viewer, target);
  const base = viewer.role === "admin" ? "/admin" : "/driver";
  const canMessage = useCallback((target: ChatTarget) => resolveTarget(viewer, target).ok, [viewer.role, viewer.companyId, viewer.userId]);
  const openChat = useCallback((target: ChatTarget) => {
    const resolved = resolveTarget(viewer, target);
    if (resolved.ok) navigate(`${base}/chat/${resolved.threadId}`, { state: { target, returnUrl: returnTo.url, returnState: returnTo.state } });
  }, [viewer.role, viewer.companyId, viewer.userId, base, returnTo.url, navigate]);
  return { canMessage, openChat, resolver };
}
