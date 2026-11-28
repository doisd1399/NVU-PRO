import { useEffect, useSyncExternalStore } from "react";
import { auth } from "../lib/firebase";
import { chatInbox } from "../services/chatService";
import { visibleThreads } from "../lib/chat";

/** Caixa de entrada do chat (uma assinatura compartilhada no app). `enabled=false` não abre assinatura. */
export function useChatInbox(userId: string | undefined, enabled = true, scope?: { role: "admin" | "driver"; companyId: string }) {
  const snapshot = useSyncExternalStore(chatInbox.subscribe, chatInbox.getSnapshot, chatInbox.getSnapshot);
  useEffect(() => {
    if (!enabled || !userId || auth.currentUser?.uid !== userId) return;
    return chatInbox.retain(userId);
  }, [userId, enabled]);
  const threads = scope ? visibleThreads(snapshot.threads, scope.role, scope.companyId) : snapshot.threads;
  const unread = threads.reduce((sum, thread) => sum + thread.unread, 0);
  return { ...snapshot, threads, unread };
}
