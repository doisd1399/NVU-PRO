/** Regras puras do chat no cliente: tipos, identificadores (iguais aos do servidor), formatação e agrupamento. */
export const CHAT_MAX_TEXT = 1000;
/** company_driver: empresa ↔ pessoa; company_company: empresa ↔ empresa; driver_driver: pessoa ↔ pessoa (quem age como motorista). */
export type ChatKind = "company_driver" | "company_company" | "driver_driver";
export type ChatPeer = { kind: "driver" | "company"; id: string };
export type InboxThread = {
  threadId: string; kind: ChatKind; title: string; subtitle: string; photoURL: string; companyId: string; peer: ChatPeer;
  lastMessage: { text: string; senderId: string; senderName: string } | null; lastMessageAtMs: number; unread: number;
};
export type ChatMessage = {
  id: string; senderId: string; senderName: string; senderCompanyId: string; senderRole: "manager" | "driver"; text: string;
  kind: "text" | "work"; jobId?: string; workName?: string; createdAtMs: number;
};
export type ChatTarget = { kind: "driver" | "company"; id: string; name: string; photoURL?: string; subtitle?: string };

export const threadIdCompanyDriver = (companyId: string, driverId: string) => `cd_${companyId}_${driverId}`;
export const threadIdCompanyCompany = (a: string, b: string) => { const [x, y] = [a, b].sort(); return `cc_${x}_${y}`; };
export const threadIdDriverDriver = (a: string, b: string) => { const [x, y] = [a, b].sort(); return `dd_${x}_${y}`; };

const ms = (value: any): number => {
  try { const n = typeof value?.toMillis === "function" ? value.toMillis() : typeof value?.seconds === "number" ? value.seconds * 1000 : typeof value === "number" ? value : Date.parse(String(value)); return Number.isFinite(n) ? n : 0; } catch { return 0; }
};
export function normalizeInboxThread(id: string, data: Record<string, any>): InboxThread | null {
  const kind = data.kind === "company_company" ? "company_company" : data.kind === "company_driver" ? "company_driver" : data.kind === "driver_driver" ? "driver_driver" : null;
  const peer = data.peer && (data.peer.kind === "driver" || data.peer.kind === "company") && typeof data.peer.id === "string" ? { kind: data.peer.kind as ChatPeer["kind"], id: data.peer.id } : null;
  if (!kind || !peer) return null;
  const last = data.lastMessage && typeof data.lastMessage.text === "string" ? { text: String(data.lastMessage.text), senderId: String(data.lastMessage.senderId || ""), senderName: String(data.lastMessage.senderName || "") } : null;
  return { threadId: id, kind, title: String(data.title || "Conversa"), subtitle: String(data.subtitle || ""), photoURL: String(data.photoURL || ""), companyId: String(data.companyId || ""), peer, lastMessage: last,
    lastMessageAtMs: ms(data.lastMessageAt), unread: Math.max(0, Math.trunc(Number(data.unread) || 0)) };
}
export function normalizeMessage(id: string, data: Record<string, any>): ChatMessage | null {
  if (typeof data.text !== "string" || !data.senderId) return null;
  return { id, senderId: String(data.senderId), senderName: String(data.senderName || ""), senderCompanyId: String(data.senderCompanyId || ""), senderRole: data.senderRole === "driver" ? "driver" : "manager", text: data.text,
    kind: data.kind === "work" ? "work" : "text", ...(data.jobId ? { jobId: String(data.jobId), workName: String(data.workName || "Trabalho") } : {}), createdAtMs: ms(data.createdAt) || Date.now() };
}

export type SendPayload = { kind: ChatKind; companyId?: string; driverId?: string; otherCompanyId?: string; targetUserId?: string };
export type ResolvedChatTarget = { ok: true; kind: ChatKind; threadId: string; send: SendPayload } | { ok: false; reason: string };

/**
 * Qual conversa abrir ao tocar em "Mensagem", e com que dados enviar (mesma regra do servidor).
 * Todos podem falar com todos; a identidade segue o perfil ativo: no perfil de empresário fala-se COMO a empresa ativa; no de
 * motorista, COMO pessoa. Só não há conversa consigo mesmo (a própria conta ou a própria empresa).
 */
export function resolveTarget(viewer: { role: "admin" | "driver"; companyId: string; userId: string }, target: ChatTarget): ResolvedChatTarget {
  if (!target.id) return { ok: false, reason: "Contato inválido." };
  if (viewer.role === "admin") {
    if (!viewer.companyId) return { ok: false, reason: "Selecione uma empresa." };
    if (target.kind === "driver") {
      if (target.id === viewer.userId) return { ok: false, reason: "Esta é a sua conta." };
      return { ok: true, kind: "company_driver", threadId: threadIdCompanyDriver(viewer.companyId, target.id), send: { kind: "company_driver", companyId: viewer.companyId, driverId: target.id } };
    }
    if (target.id === viewer.companyId) return { ok: false, reason: "Esta é a sua empresa." };
    return { ok: true, kind: "company_company", threadId: threadIdCompanyCompany(viewer.companyId, target.id), send: { kind: "company_company", companyId: viewer.companyId, otherCompanyId: target.id } };
  }
  if (!viewer.userId) return { ok: false, reason: "Entre na sua conta." };
  if (target.kind === "driver") {
    if (target.id === viewer.userId) return { ok: false, reason: "Esta é a sua conta." };
    return { ok: true, kind: "driver_driver", threadId: threadIdDriverDriver(viewer.userId, target.id), send: { kind: "driver_driver", targetUserId: target.id } };
  }
  return { ok: true, kind: "company_driver", threadId: threadIdCompanyDriver(target.id, viewer.userId), send: { kind: "company_driver", companyId: target.id } };
}

export const initialOf = (name: string) => (name.trim().charAt(0) || "?").toUpperCase();
const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();
const time = (n: number) => new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(new Date(n));
/** Hora (hoje), "Ontem" ou dd/mm. */
export function listTime(at: number, now = Date.now()): string {
  if (!at) return "";
  if (sameDay(at, now)) return time(at);
  if (sameDay(at, now - 86_400_000)) return "Ontem";
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" }).format(new Date(at));
}
export function dayLabel(at: number, now = Date.now()): string {
  if (sameDay(at, now)) return "Hoje";
  if (sameDay(at, now - 86_400_000)) return "Ontem";
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "long" }).format(new Date(at));
}
export const clockOf = time;
/** Mensagens em ordem cronológica, com um separador por dia. */
export function withDaySeparators(messages: ChatMessage[], now = Date.now()): Array<{ type: "day"; key: string; label: string } | { type: "message"; key: string; message: ChatMessage }> {
  const out: Array<{ type: "day"; key: string; label: string } | { type: "message"; key: string; message: ChatMessage }> = [];
  let last = 0;
  for (const message of [...messages].sort((a, b) => a.createdAtMs - b.createdAtMs || a.id.localeCompare(b.id))) {
    if (!last || !sameDay(last, message.createdAtMs)) out.push({ type: "day", key: `day-${message.createdAtMs}`, label: dayLabel(message.createdAtMs, now) });
    out.push({ type: "message", key: message.id, message }); last = message.createdAtMs;
  }
  return out;
}
export const previewLine = (thread: InboxThread, myId: string) => thread.lastMessage ? `${thread.lastMessage.senderId === myId ? "Você: " : ""}${thread.lastMessage.text}` : "Sem mensagens";

/** Página de perfil de quem está na conversa/lista/ranking: a MESMA página do perfil real (capa, Resumo, Estatísticas), para qualquer pessoa ou empresa. */
export function profilePath(viewerRole: "admin" | "driver", target: { kind: "driver" | "company"; id: string }): string | null {
  if (!target.id) return null;
  const base = viewerRole === "admin" ? "/admin" : "/driver";
  return `${base}/${target.kind === "driver" ? "motorista" : "empresa"}/${encodeURIComponent(target.id)}`;
}

/**
 * Conversas do perfil ativo: quem age como EMPRESA (empresário) vê as conversas da empresa ativa; quem age como PESSOA
 * (motorista) vê as suas conversas pessoais e com empresas. Os avisos e o contador seguem a mesma separação.
 */
export function visibleThreads(threads: InboxThread[], role: "admin" | "driver", companyId: string): InboxThread[] {
  return threads.filter(thread => {
    if (thread.kind === "company_company") return role === "admin" && (!companyId || !thread.companyId || thread.companyId === companyId);
    if (thread.kind === "driver_driver") return role === "driver";
    return role === "admin" ? thread.peer.kind === "driver" && (!companyId || !thread.companyId || thread.companyId === companyId) : thread.peer.kind === "company";
  });
}
