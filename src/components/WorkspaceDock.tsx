import React, { useEffect } from "react";
import { useWorkspaceNavigation } from "../hooks/useWorkspaceNavigation";
import type { WorkspaceDockRole } from "../lib/workspaceDock";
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
let railSideUsers = 0, stopRailSide: (() => void) | null = null;
function useRailSide() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    // Uma escolha da janela inteira: um único leitor para todas as docks. O Ranking abre a própria dock sobre a
    // página; ler as margens de novo a cada abertura recalculava o estilo da página inteira (~100 ms com CPU lenta).
    if (railSideUsers++ === 0) stopRailSide = watchRailSide();
    return () => { if (--railSideUsers === 0) { stopRailSide?.(); stopRailSide = null; } };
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

export function WorkspaceDock({ role: requestedRole }: { role?: WorkspaceDockRole }) {
  const { currentUser, role, active, prepare, select } = useWorkspaceNavigation(requestedRole);
  useRailSide();
  if (!currentUser || !active) return null;
  return <>
    <div className="nvu-workspace-dock-space" aria-hidden="true" />
    <div className="nvu-workspace-dock-region" data-nvu-swipe-ignore>
      <DriverDock active={active} variant={role === "admin" ? "company" : "driver"} onIntent={prepare} onSelect={select} />
    </div>
  </>;
}
