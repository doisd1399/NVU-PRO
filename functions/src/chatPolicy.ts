/** Regras puras do chat: identificadores, texto, prévia e limite de frequência (sem Firestore). */
export const CHAT_MAX_TEXT = 1000;
export const CHAT_RATE_WINDOW_MS = 60_000;
export const CHAT_RATE_MAX = 20;
export const CHAT_MAX_RECIPIENTS = 20;
export type ChatKind = "company_driver" | "company_company" | "driver_driver";
/** Conversas NOVAS por pessoa: até 15 por hora (mensagens dentro de conversas existentes só contam no limite por minuto). */
export const CHAT_NEW_THREAD_MAX = 15;
export const CHAT_NEW_THREAD_WINDOW_MS = 3_600_000;

export const threadIdCompanyDriver = (companyId: string, driverId: string) => `cd_${companyId}_${driverId}`;
export const threadIdDriverDriver = (a: string, b: string) => { const [x, y] = [a, b].sort(); return `dd_${x}_${y}`; };
export const threadIdCompanyCompany = (a: string, b: string) => { const [x, y] = [a, b].sort(); return `cc_${x}_${y}`; };

/** Texto limpo ou null (vazio/longo demais). Remove controles, normaliza quebras e limita linhas em branco seguidas. */
export function cleanChatText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁦-⁩]/g, "").replace(/\n{3,}/g, "\n\n").trim();
  return text.length > 0 && text.length <= CHAT_MAX_TEXT ? text : null;
}
export const previewOf = (text: string) => { const one = text.replace(/\s+/g, " ").trim(); return one.length > 160 ? `${one.slice(0, 157)}…` : one; };

/** Janela fixa de 60 s: até 20 mensagens por pessoa. Devolve o novo estado e, se negado, quanto falta. */
export function rateDecision(state: { windowStartMs?: number; count?: number } | undefined, nowMs: number): { allowed: boolean; next: { windowStartMs: number; count: number }; retryAfterMs: number } {
  const start = Number(state?.windowStartMs) || 0, count = Number(state?.count) || 0;
  if (!start || nowMs - start >= CHAT_RATE_WINDOW_MS || nowMs < start) return { allowed: true, next: { windowStartMs: nowMs, count: 1 }, retryAfterMs: 0 };
  if (count >= CHAT_RATE_MAX) return { allowed: false, next: { windowStartMs: start, count }, retryAfterMs: CHAT_RATE_WINDOW_MS - (nowMs - start) };
  return { allowed: true, next: { windowStartMs: start, count: count + 1 }, retryAfterMs: 0 };
}

/** Nome curto (primeiro + último). */
export function shortName(value: unknown, fallback = "Usuário"): string {
  const parts = String(value || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return fallback;
  const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  return parts.length === 1 ? cap(parts[0]) : `${cap(parts[0])} ${cap(parts[parts.length - 1])}`;
}

/** Janela fixa de 1 h para abrir conversas novas. */
export function newThreadDecision(state: { newWindowStartMs?: number; newCount?: number } | undefined, nowMs: number): { allowed: boolean; next: { newWindowStartMs: number; newCount: number }; retryAfterMs: number } {
  const start = Number(state?.newWindowStartMs) || 0, count = Number(state?.newCount) || 0;
  if (!start || nowMs - start >= CHAT_NEW_THREAD_WINDOW_MS || nowMs < start) return { allowed: true, next: { newWindowStartMs: nowMs, newCount: 1 }, retryAfterMs: 0 };
  if (count >= CHAT_NEW_THREAD_MAX) return { allowed: false, next: { newWindowStartMs: start, newCount: count }, retryAfterMs: CHAT_NEW_THREAD_WINDOW_MS - (nowMs - start) };
  return { allowed: true, next: { newWindowStartMs: start, newCount: count + 1 }, retryAfterMs: 0 };
}

/**
 * Chaves de busca por nome (diretório do chat): prefixos de 2 a 10 letras de cada palavra, sem acento e em minúsculas.
 * Permite achar "mur" → "Murilo Santos" e "san" → "Murilo Santos" com UMA consulta `array-contains`.
 */
export function nameSearchKeys(name: unknown): string[] {
  const words = String(name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter(word => word.length >= 2).slice(0, 6);
  const keys = new Set<string>();
  for (const word of words) for (let size = 2; size <= Math.min(10, word.length); size++) keys.add(word.slice(0, size));
  return [...keys].slice(0, 60);
}
