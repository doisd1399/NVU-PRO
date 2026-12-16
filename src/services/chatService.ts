import { collection, doc, limit, onSnapshot as firestoreOnSnapshot, orderBy, query, updateDoc, type Unsubscribe } from "firebase/firestore";
import { auth, db, functions } from "../lib/firebase";
import { httpsCallable } from "../lib/regionalCallable";
import { normalizeInboxThread, normalizeMessage, type ChatMessage, type InboxThread } from "../lib/chat";
import { openSavedRows } from "../lib/savedRows";
import { subscribeAfterBoot } from "../lib/bootScheduler";

/** Na abertura do app esta escuta espera a primeira tela (ver bootScheduler); a última lista salva aparece na hora. */
const onSnapshot: typeof firestoreOnSnapshot = ((...args: unknown[]) =>
  subscribeAfterBoot("chat", () => (firestoreOnSnapshot as (...a: unknown[]) => () => void)(...args))) as unknown as typeof firestoreOnSnapshot;

export type SendChatInput = { kind: "company_driver" | "company_company" | "driver_driver"; companyId?: string; driverId?: string; otherCompanyId?: string; targetUserId?: string; text: string; jobId?: string };
export type SendChatResult = { ok: boolean; threadId: string; message: string; code: string };

export const chatService = {
  /** Caixa de entrada do usuário (últimas 40 conversas). Só a própria caixa é lida. */
  subscribeInbox(userId: string, onData: (rows: InboxThread[]) => void, onError: (error: unknown) => void): Unsubscribe {
    const saved = openSavedRows<InboxThread[]>(auth.currentUser?.uid === userId ? userId : null, "chat-inbox", userId, onData);
    return onSnapshot(query(collection(db, "chat_inbox", userId, "threads"), orderBy("lastMessageAt", "desc"), limit(40)),
      snapshot => saved.accept(snapshot.docs.map(row => normalizeInboxThread(row.id, row.data())).filter((row): row is InboxThread => row !== null), snapshot.metadata.fromCache), onError);
  },
  /** Últimas 60 mensagens da conversa (só existe depois da primeira mensagem). */
  subscribeMessages(threadId: string, onData: (rows: ChatMessage[]) => void, onError: (error: unknown) => void): Unsubscribe {
    const saved = openSavedRows<ChatMessage[]>(auth.currentUser?.uid, "chat-messages", threadId, onData);
    return onSnapshot(query(collection(db, "chat_threads", threadId, "messages"), orderBy("createdAt", "desc"), limit(60)),
      snapshot => saved.accept(snapshot.docs.filter(row => !row.metadata.hasPendingWrites || row.get("createdAt")).map(row => normalizeMessage(row.id, row.data())).filter((row): row is ChatMessage => row !== null), snapshot.metadata.fromCache), onError);
  },
  /** Zera o contador de não lidas da própria caixa (a única escrita que o cliente faz). */
  async markRead(threadId: string): Promise<void> {
    const uid = auth.currentUser?.uid; if (!uid) return;
    try { await updateDoc(doc(db, "chat_inbox", uid, "threads", threadId), { unread: 0 }); } catch { /* a conversa pode não existir ainda */ }
    // O aviso da conversa (sino) também deixa de ser "não lido" ao abrir a conversa.
    try { await updateDoc(doc(db, "notifications", `CHAT_${threadId}_${uid}`), { read: true, lida: true }); } catch { /* sem aviso ainda */ }
  },
  async send(input: SendChatInput): Promise<SendChatResult> {
    try {
      const result = await httpsCallable<SendChatInput, { success: boolean; threadId: string }>(functions, "sendChatMessage", { timeout: 20_000 })(input);
      return { ok: true, threadId: result.data.threadId, message: "", code: "" };
    } catch (error) {
      const e = error as { code?: string; message?: string }, code = String(e.code || "");
      if (code.includes("not-found") && /404/.test(String(e.message))) return { ok: false, threadId: "", code: "unavailable", message: "O chat ainda não está disponível. Atualize o app mais tarde." };
      if (code.includes("resource-exhausted") || code.includes("permission-denied") || code.includes("failed-precondition") || code.includes("invalid-argument")) return { ok: false, threadId: "", code, message: e.message || "Não foi possível enviar." };
      return { ok: false, threadId: "", code: "unavailable", message: "Não foi possível enviar agora. Verifique a conexão e tente de novo." };
    }
  },
};

/** Uma assinatura da caixa de entrada para todo o app (menu e página de chat compartilham a mesma leitura). */
type InboxState = { ready: boolean; threads: InboxThread[]; error: boolean };
let state: InboxState = { ready: false, threads: [], error: false };
let stop: Unsubscribe | null = null, owner = "", users = 0;
const listeners = new Set<() => void>();
const emit = (next: InboxState) => { state = next; listeners.forEach(fn => fn()); };
export const chatInbox = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  getSnapshot: (): InboxState => state,
  /** Liga a assinatura (contada): a última pessoa a sair a encerra. Trocar de conta reinicia. */
  retain(userId: string): () => void {
    users++;
    if (owner !== userId) { stop?.(); stop = null; owner = userId; emit({ ready: false, threads: [], error: false }); }
    if (!stop && userId) stop = chatService.subscribeInbox(userId, threads => emit({ ready: true, threads, error: false }), () => emit({ ready: true, threads: state.threads, error: true }));
    let released = false;
    return () => { if (released) return; released = true; users--; if (users <= 0) { stop?.(); stop = null; owner = ""; users = 0; emit({ ready: false, threads: [], error: false }); } };
  },
};
