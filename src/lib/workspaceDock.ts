import { isProfileViewPath } from "./profileCover";

export type WorkspaceDockRole = "driver" | "admin";
export type WorkspaceDockId = "dashboard" | "activity" | "results" | "news" | "ranking" | "profile";
export type WorkspaceDockLocation = { pathname: string; state?: Record<string, unknown> };

const ids: readonly string[] = ["dashboard", "activity", "results", "news", "ranking", "profile"];
const stateRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? value as Record<string, unknown> : {};

/** Route state is only a navigation preference; authorization stays in the route guards. */
export function workspaceDockRole(pathname: string, state: unknown, activeRole: unknown): WorkspaceDockRole {
  if (pathname.startsWith("/admin/")) return "admin";
  if (pathname.startsWith("/driver/")) return "driver";
  const requested = stateRecord(state).workspaceDockRole;
  return requested === "admin" || requested === "driver" ? requested : activeRole === "admin" ? "admin" : "driver";
}

/** Páginas filhas de um item da dock (não são a raiz dele): tocar no item ativo volta para a raiz. */
export function isWorkspaceSubpage(pathname: string, role: WorkspaceDockRole): boolean {
  const prefix = role === "admin" ? "/admin" : "/driver";
  // Perfil de outra pessoa/empresa também é página filha: tocar no item ativo da dock leva à raiz dele.
  return isProfileViewPath(pathname) || pathname === `${prefix}/recompensas` || (role === "admin" && (pathname === "/admin/parcerias" || pathname.startsWith("/admin/parcerias/") || pathname === "/admin/trabalhos-ativos"));
}

/** Ferramentas da Central (Operações, Equipes, Frota, Recursos Humanos) abertas dentro de /admin/fleet:
 * a dock destaca "Gestão", e tocar nela volta para a Central (antes o toque era ignorado). */
export function isCentralToolView(pathname: string, state: unknown, role: WorkspaceDockRole): boolean {
  const tab = stateRecord(state).activeTab;
  return role === "admin" && pathname === "/admin/fleet" && (tab === "fleet" || tab === "hr" || ["drivers", "contracts", "vehicles", "trailers"].includes(String(tab)));
}

export function workspaceDockActive(pathname: string, state: unknown, role: WorkspaceDockRole): WorkspaceDockId | null {
  if (pathname === "/ranking") return "ranking";
  const prefix = role === "admin" ? "/admin" : "/driver";
  if (pathname === `${prefix}/news`) return "news";
  if (pathname === `${prefix}/history`) return "activity";
  if (pathname === `${prefix}/reports`) return "results";
  // Perfil de outra pessoa/empresa: a dock continua visível; vindo do ranking destaca o Ranking, nos demais casos o Perfil.
  if (isProfileViewPath(pathname)) return stateRecord(state).returnUrl === "/ranking" ? "ranking" : "profile";
  // Subpáginas da Central/painel (Parcerias, Pagamentos): a dock continua visível e destaca "Trabalho/Gestão".
  if (isWorkspaceSubpage(pathname, role)) return "dashboard";
  const routeState = stateRecord(state);
  if (role === "admin" && pathname === "/admin/fleet") {
    if (routeState.activeTab === "company") return "profile";
    if (routeState.activeTab === "history") return "activity";
    if (routeState.activeTab === "reports") return "results";
    return "dashboard";
  }
  if (role === "driver" && pathname === "/driver/profile") {
    const tab = routeState.profileTab;
    if (tab === "operations") return "activity";
    return ["dashboard", "activity", "results", "profile"].includes(String(tab)) ? tab as WorkspaceDockId : "dashboard";
  }
  return null;
}

export function workspaceDockTarget(role: WorkspaceDockRole, id: string): WorkspaceDockLocation | null {
  if (!ids.includes(id)) return null;
  if (id === "ranking") return { pathname: "/ranking" };
  if (id === "news") return { pathname: role === "admin" ? "/admin/news" : "/driver/news" };
  if (role === "driver") return { pathname: "/driver/profile", state: { profileTab: id } };
  if (id === "activity") return { pathname: "/admin/history" };
  if (id === "results") return { pathname: "/admin/reports" };
  return { pathname: "/admin/fleet", state: { activeTab: id === "profile" ? "company" : "operations" } };
}
