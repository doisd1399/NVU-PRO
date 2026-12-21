import { useContext } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { RealLocationContext } from "../lib/realLocation";
import { commitNavigation } from "../lib/navigationTransition";
import { useSessionStore } from "../context/AppContext";
import { preloadFleetPanel, preloadRoute } from "../lib/routePreload";
import { isCentralToolView, isWorkspaceSubpage, workspaceDockActive, workspaceDockRole, workspaceDockTarget, type WorkspaceDockRole } from "../lib/workspaceDock";

export function useWorkspaceNavigation(requestedRole?: WorkspaceDockRole) {
  const { currentUser, activeRole } = useSessionStore();
  // Local real (com o Ranking aberto as rotas desenham o fundo): a dock única marca o Ranking como ativo.
  const routed = useLocation(), real = useContext(RealLocationContext), navigate = useNavigate();
  const location = real ?? routed;
  const role = requestedRole || workspaceDockRole(location.pathname, location.state, activeRole);
  const active = workspaceDockActive(location.pathname, location.state, role);
  // Estando numa subpágina (ou numa ferramenta da Central), o item ativo leva de volta à raiz dele.
  const subpage = isWorkspaceSubpage(location.pathname, role) || isCentralToolView(location.pathname, location.state, role);
  const prepare = (id: string) => {
    const target = workspaceDockTarget(role, id);
    if (!target || (id === active && !subpage)) return;
    void preloadRoute(target.pathname).catch(() => undefined);
    if (role === "admin" && id === "profile") void preloadFleetPanel("company").catch(() => undefined);
  };
  const select = (id: string) => {
    if (!currentUser || (id === active && !subpage)) return;
    const target = workspaceDockTarget(role, id);
    if (!target) return;
    const state = id === "ranking" ? { backgroundLocation: location, workspaceDockRole: role } : target.state;
    commitNavigation(() => navigate(target.pathname, { state, replace: location.pathname === "/ranking" }));
    prepare(id);
  };
  return { currentUser, role, active, prepare, select };
}
