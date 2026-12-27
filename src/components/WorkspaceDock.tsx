import React, { useContext, useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import { useLocation } from "react-router-dom";
import { useDesktopLayout } from "../hooks/useLandscapeWorkspace";
import { useWorkspaceNavigation } from "../hooks/useWorkspaceNavigation";
import type { WorkspaceDockRole } from "../lib/workspaceDock";
import { RankingOverlayDockContext } from "../lib/realLocation";
import { DriverDock } from "./driver/DriverDock";
import "./driver/DriverWorkspace.css";
import "./WorkspaceDock.css";

/** Reads the display cutout insets the WebView reports (env(safe-area-inset-left/right)). */
function readSideInsets(): { left: number; right: number } {
  const probe = document.createElement("div");
  probe.setAttribute("aria-hidden", "true");
  probe.style.cssText = "position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;"
    + "padding-left:env(safe-area-inset-left,0px);padding-right:env(safe-area-inset-right,0px)";
  document.body.appendChild(probe);
  const style = getComputedStyle(probe);
  const insets = { left: parseFloat(style.paddingLeft) || 0, right: parseFloat(style.paddingRight) || 0 };
  probe.remove();
  return insets;
}

/**
 * Phones lying down show the dock as a lateral rail (WorkspaceDock.css). When the camera cutout is on the left edge, the rail
 * moves to the right edge, so it never sits beside the camera; html[data-nvu-rail-side] carries that choice to the stylesheet.
 */
let railSideUsers = 0, stopRailSide: (() => void) | null = null, railSideStopTimer = 0;
function useRailSide() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    // Uma escolha da janela inteira: um único leitor para todas as docks. O Ranking abre a própria dock sobre a
    // página; ler as margens de novo a cada abertura recalculava o estilo da página inteira (~100 ms com CPU lenta).
    window.clearTimeout(railSideStopTimer);
    railSideUsers++;
    if (!stopRailSide) stopRailSide = watchRailSide();
    // B171: na troca de perfil uma dock sai e a outra entra: o leitor continua, sem ler as margens outra vez.
    return () => {
      if (--railSideUsers > 0) return;
      railSideStopTimer = window.setTimeout(() => { if (!railSideUsers) { stopRailSide?.(); stopRailSide = null; } }, 2_000);
    };
  }, []);
}

function watchRailSide() {
  const root = document.documentElement;
  const update = () => {
    const { left, right } = readSideInsets();
    if (left > right + 4) root.dataset.nvuRailSide = "right";
    else delete root.dataset.nvuRailSide;
  };
  let timer = 0;
  // After a rotation the WebView reports the new insets a moment later, so read them again shortly after.
  const schedule = () => { update(); window.clearTimeout(timer); timer = window.setTimeout(update, 300); };
  update();
  window.addEventListener("resize", schedule);
  window.addEventListener("orientationchange", schedule);
  return () => {
    window.clearTimeout(timer);
    window.removeEventListener("resize", schedule);
    window.removeEventListener("orientationchange", schedule);
  };
}

// Docks dos layouts (motorista/empresa) montadas e visíveis. Enquanto houver uma, ela é a dock única do app.
let hostDocks = 0, shownHostDocks = 0, hostNoticeQueued = false;
const hostListeners = new Set<() => void>();
// B171: o aviso sai uma vez, depois do commit e antes da pintura. Na troca de perfil (uma dock sai, a outra entra) o total
// não muda e nada é redesenhado.
const noticeHosts = () => {
  if (hostNoticeQueued) return;
  hostNoticeQueued = true;
  queueMicrotask(() => {
    hostNoticeQueued = false;
    if (shownHostDocks === hostDocks) return;
    shownHostDocks = hostDocks;
    hostListeners.forEach(listener => listener());
  });
};
const subscribeHosts = (listener: () => void) => { hostListeners.add(listener); return () => { hostListeners.delete(listener); }; };
const readHosts = () => shownHostDocks;
/** Quantas docks de layout estão visíveis (com uma, o layout também mostra o cabeçalho único do app). */
export const useHostDockCount = () => useSyncExternalStore(subscribeHosts, readHosts, readHosts);
function useHostDock(enabled: boolean) {
  useLayoutEffect(() => {
    if (!enabled) return;
    hostDocks += 1; noticeHosts();
    return () => { hostDocks -= 1; noticeHosts(); };
  }, [enabled]);
}

export function WorkspaceDock({ role: requestedRole }: { role?: WorkspaceDockRole }) {
  const { currentUser, role, active: current, prepare, select } = useWorkspaceNavigation(requestedRole);
  // Computador: a dock lateral acompanha todas as páginas (sem item marcado nas que não pertencem a nenhum). A Arena tem a dela.
  const desktop = useDesktopLayout(), { pathname } = useLocation();
  const active = current ?? (desktop && !pathname.includes("/competicoes") ? "" : null);
  const inRankingOverlay = useContext(RankingOverlayDockContext);
  const hosts = useHostDockCount();
  useRailSide();
  useHostDock(!inRankingOverlay && Boolean(currentUser && active !== null));
  if (!currentUser || active === null) return null;
  // Ranking sobre uma página com dock: a dock do layout continua sendo a única (fica por cima do Ranking);
  // aqui só o espaço reservado, para o fim da lista não ficar sob ela.
  if (inRankingOverlay && hosts > 0) return <div className="nvu-workspace-dock-space" aria-hidden="true" />;
  return <>
    <div className="nvu-workspace-dock-space" aria-hidden="true" />
    <div className="nvu-workspace-dock-region" data-nvu-swipe-ignore>
      <DriverDock active={active} variant={role === "admin" ? "company" : "driver"} onIntent={prepare} onSelect={select} />
    </div>
  </>;
}
