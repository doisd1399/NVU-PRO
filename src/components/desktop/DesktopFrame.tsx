import { useLayoutEffect } from "react";
import { useSessionStore } from "../../context/AppContext";
import { useDesktopLayout } from "../../hooks/useLandscapeWorkspace";

/** Páginas com a moldura do computador: as da empresa, as do motorista e o Ranking. Entrada, cadastro e páginas públicas não a têm. */
const hasDesktopFrame = (pathname: string) =>
  pathname === "/ranking" || ((pathname.startsWith("/admin") || pathname.startsWith("/driver")) && !pathname.startsWith("/driver/join"));

/** Computador: liga as folhas de styles/desktop (html[data-nvu-desktop]). O cabeçalho, a dock e o menu são os mesmos do celular,
 *  em outro lugar da tela: dock na lateral, menu em gaveta e título na linha do cabeçalho. */
export function DesktopFrame({ pathname }: { pathname: string }) {
  const desktop = useDesktopLayout();
  const { currentUser } = useSessionStore();
  const on = desktop && Boolean(currentUser) && hasDesktopFrame(pathname);
  useLayoutEffect(() => {
    if (!on) return;
    const root = document.documentElement;
    root.dataset.nvuDesktop = "";
    return () => { delete root.dataset.nvuDesktop; };
  }, [on]);
  return null;
}
