/**
 * Cópia local dos perfis públicos (empresa e motorista) já vistos neste aparelho.
 * Só guarda o que qualquer usuário autenticado já pode ler (`public_companies` / `public_users`): serve para abrir o perfil
 * na hora (cache primeiro) enquanto o servidor confirma em segundo plano. Limitado, com expiração, tolerante a falhas.
 */
export type PublicProfileKind = "company" | "user";
type Entry = { at: number; data: Record<string, unknown> };

const PREFIX = "nvu.public-profile.v1:";
const INDEX_KEY = `${PREFIX}index`;
export const PUBLIC_PROFILE_TTL_MS = 14 * 24 * 3_600_000;
export const PUBLIC_PROFILE_MAX_ENTRIES = 80;
const memory = new Map<string, Entry>();

const keyOf = (kind: PublicProfileKind, id: string) => `${PREFIX}${kind}:${id}`;
const storage = (): Storage | null => { try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; } };

function readIndex(store: Storage): string[] {
  try { const raw = JSON.parse(store.getItem(INDEX_KEY) || "[]"); return Array.isArray(raw) ? raw.filter((value): value is string => typeof value === "string") : []; } catch { return []; }
}

export function readPublicProfile(kind: PublicProfileKind, id: string, now = Date.now()): Record<string, unknown> | null {
  if (!id) return null;
  const key = keyOf(kind, id);
  const cached = memory.get(key);
  if (cached && now - cached.at <= PUBLIC_PROFILE_TTL_MS) return cached.data;
  const store = storage();
  if (!store) return null;
  try {
    const entry = JSON.parse(store.getItem(key) || "null") as Entry | null;
    if (!entry || typeof entry.at !== "number" || !entry.data || now - entry.at > PUBLIC_PROFILE_TTL_MS) return null;
    memory.set(key, entry);
    return entry.data;
  } catch { return null; }
}

/** Grava (ou renova) o perfil. Só guarda valores simples (sem timestamps do Firestore) e mantém no máximo `MAX_ENTRIES` perfis. */
export function writePublicProfile(kind: PublicProfileKind, id: string, data: Record<string, unknown>, now = Date.now()) {
  if (!id) return;
  const key = keyOf(kind, id), entry: Entry = { at: now, data: plain(data) };
  memory.set(key, entry);
  const store = storage();
  if (!store) return;
  try {
    store.setItem(key, JSON.stringify(entry));
    const index = [key, ...readIndex(store).filter(item => item !== key)];
    for (const old of index.slice(PUBLIC_PROFILE_MAX_ENTRIES)) { store.removeItem(old); memory.delete(old); }
    store.setItem(INDEX_KEY, JSON.stringify(index.slice(0, PUBLIC_PROFILE_MAX_ENTRIES)));
  } catch { /* quota cheia ou armazenamento bloqueado: a memória continua valendo */ }
}

export function clearPublicProfileCache() {
  memory.clear();
  const store = storage();
  if (!store) return;
  try { for (const key of readIndex(store)) store.removeItem(key); store.removeItem(INDEX_KEY); } catch { /* ignore */ }
}

/** JSON puro: Timestamps viram milissegundos, funções e valores inválidos saem. */
function plain(value: unknown, depth = 0): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!value || typeof value !== "object" || depth > 4) return out;
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (raw === undefined || typeof raw === "function") continue;
    if (raw && typeof raw === "object" && typeof (raw as { toMillis?: unknown }).toMillis === "function") out[key] = (raw as { toMillis: () => number }).toMillis();
    else if (Array.isArray(raw)) out[key] = raw.slice(0, 50).map(item => (item && typeof item === "object" ? plain(item, depth + 1) : item));
    else if (raw && typeof raw === "object") out[key] = plain(raw, depth + 1);
    else out[key] = raw;
  }
  return out;
}
