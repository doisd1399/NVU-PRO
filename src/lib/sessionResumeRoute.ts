const SESSION_RESUME_PREFIX = "nvu.auth.resume-route.v1";
const SESSION_RESUME_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type SessionResumeRoute = {
  pathname: string;
  search: string;
  savedAt: number;
  /** Quando o app foi para segundo plano estando nesta tela (só existe após sair do app). */
  hiddenAt?: number;
  /** Aba do painel do motorista (fica no estado da navegação, não no endereço). */
  profileTab?: string;
};

const PROFILE_TAB_PATTERN = /^[a-z][a-z-]{0,23}$/;
const safeProfileTab = (value: unknown): string | undefined =>
  typeof value === "string" && PROFILE_TAB_PATTERN.test(value) ? value : undefined;


/**
 * Janela em que a reabertura conta como "voltar ao app" e não como um início novo.
 * Fora dela o app abre normalmente (Portal → perfil), como antes.
 */
export const BACKGROUND_RESUME_WINDOW_MS = 30 * 60 * 1000;

const allowedRoute = (pathname: string): boolean =>
  pathname === "/select-profile" ||
  pathname === "/pending-applications" ||
  pathname === "/status" ||
  pathname === "/diagnostics" ||
  pathname === "/ranking" ||
  pathname.startsWith("/admin/") ||
  pathname.startsWith("/driver/");

const keyForUid = (uid: string): string => `${SESSION_RESUME_PREFIX}.${uid}`;

const safeStorage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

export const canResumeRoute = (pathname: string): boolean => {
  const normalized = String(pathname || "").trim();
  return normalized.startsWith("/") && !normalized.includes("//") && allowedRoute(normalized);
};

export const writeSessionResumeRoute = (
  uid: string | null | undefined,
  pathname: string,
  search = "",
  profileTab?: unknown,
): void => {
  const normalizedUid = String(uid || "").trim();
  const normalizedPath = String(pathname || "").trim();
  if (!normalizedUid || !canResumeRoute(normalizedPath)) return;
  const storage = safeStorage();
  if (!storage) return;
  try {
    const tab = safeProfileTab(profileTab);
    const value: SessionResumeRoute = {
      pathname: normalizedPath,
      search: String(search || "").slice(0, 512),
      savedAt: Date.now(),
      ...(tab ? { profileTab: tab } : {}),
    };
    storage.setItem(keyForUid(normalizedUid), JSON.stringify(value));
  } catch {
    // Session restoration is an acceleration only; Auth remains authoritative.
  }
};

export const readSessionResumeRoute = (
  uid: string | null | undefined,
): SessionResumeRoute | null => {
  const normalizedUid = String(uid || "").trim();
  if (!normalizedUid) return null;
  const storage = safeStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(keyForUid(normalizedUid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SessionResumeRoute>;
    if (
      typeof parsed.pathname !== "string" ||
      !canResumeRoute(parsed.pathname) ||
      typeof parsed.search !== "string" ||
      typeof parsed.savedAt !== "number" ||
      !Number.isFinite(parsed.savedAt) ||
      Date.now() - parsed.savedAt > SESSION_RESUME_TTL_MS
    ) {
      storage.removeItem(keyForUid(normalizedUid));
      return null;
    }
    return {
      pathname: parsed.pathname,
      search: parsed.search.slice(0, 512),
      savedAt: parsed.savedAt,
      ...(typeof parsed.hiddenAt === "number" && Number.isFinite(parsed.hiddenAt)
        ? { hiddenAt: parsed.hiddenAt }
        : {}),
      ...(safeProfileTab(parsed.profileTab) ? { profileTab: parsed.profileTab } : {}),
    };
  } catch {
    return null;
  }
};

/**
 * Registra que o app saiu para segundo plano na tela gravada. Só marca o registro
 * que já existe para o mesmo usuário; nunca cria uma rota nova.
 */
export const markSessionResumeHidden = (
  uid: string | null | undefined,
  now = Date.now(),
): void => {
  const normalizedUid = String(uid || "").trim();
  if (!normalizedUid) return;
  const route = readSessionResumeRoute(normalizedUid);
  const storage = safeStorage();
  if (!route || !storage) return;
  try {
    storage.setItem(keyForUid(normalizedUid), JSON.stringify({ ...route, hiddenAt: now }));
  } catch {
    // Aceleração apenas; sem espaço o app abre normalmente.
  }
};

const workspaceOf = (pathname: string): "driver" | "admin" | null => {
  if (pathname.startsWith("/driver/")) return "driver";
  // O Painel Sênior exige o desbloqueio da própria sessão; nunca é retomado.
  if (pathname.startsWith("/admin/senior")) return null;
  if (pathname.startsWith("/admin/")) return "admin";
  return null;
};

/**
 * Volta para a última tela SOMENTE quando o Android encerrou o app em segundo plano e ele
 * reabriu pouco depois. Regras (todas obrigatórias):
 *  - mesma conta (o registro é por UID) e o app saiu para segundo plano nesta tela há até 30 min;
 *  - a tela pertence ao mesmo espaço (motorista/gestão) do perfil que já estava em uso (`destination`).
 * Não escolhe perfil por ninguém: sem perfil em uso, o seletor aparece como antes. O ProtectedRoute segue
 * como a autorização da rota. A marca é desfeita ao voltar com o app vivo ou ao navegar.
 */
export type BackgroundResumeTarget = { path: string; profileTab?: string };

export const resolveBackgroundResumeTarget = ({
  uid,
  destination,
  now = Date.now(),
}: {
  uid: string | null | undefined;
  destination: string;
  now?: number;
}): BackgroundResumeTarget | null => {
  const route = readSessionResumeRoute(uid);
  if (!route || typeof route.hiddenAt !== "number") return null;
  const elapsed = now - route.hiddenAt;
  if (elapsed < 0 || elapsed > BACKGROUND_RESUME_WINDOW_MS) return null;
  const workspace = workspaceOf(route.pathname);
  if (!workspace || workspace !== workspaceOf(String(destination || ""))) return null;
  const path = `${route.pathname}${route.search.startsWith("?") ? route.search : ""}`;
  const profileTab = route.profileTab;
  // Mesma tela e aba inicial que o perfil já abriria: nada a restaurar.
  if (path === destination && (!profileTab || profileTab === "dashboard")) return null;
  return profileTab ? { path, profileTab } : { path };
};

export const clearSessionResumeRoute = (uid: string | null | undefined): void => {
  const normalizedUid = String(uid || "").trim();
  if (!normalizedUid) return;
  const storage = safeStorage();
  if (!storage) return;
  try {
    storage.removeItem(keyForUid(normalizedUid));
  } catch {
    // Best-effort cleanup.
  }
};
