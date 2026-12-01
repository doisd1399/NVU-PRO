import React, { useEffect, useLayoutEffect, useRef } from "react";
import { ARENA_CINEMATIC_SCENES, type CinematicScene } from "./arenaCinematicCatalog";
import { createCinematicEngine } from "./arenaCinematicEngine";

/** Largura em que o cabeçalho do app fica transparente sobre a foto (celular). Acima disso o cabeçalho segue sólido. */
export const CINEMATIC_OVERLAY_QUERY = "(max-width: 767px)";
const HEADER_SELECTOR = ".nvu-native-header, .nvu-admin-header";

/**
 * Enquanto a área cinematográfica está na tela, marca o <html> com `data-nvu-arena-hero`:
 *  - "photo": celular, foto atrás do cabeçalho (cabeçalho transparente, ícones claros, barra de status com ícones claros);
 *  - "solid": celular, rolou para baixo da foto (cabeçalho volta a ser sólido);
 *  - "inline": telas largas (cabeçalho sólido de sempre; a foto ocupa toda a largura do conteúdo).
 * Ao sair da Arena a marca é removida: nenhuma outra tela é afetada.
 */
function useHeaderOverlay(rootRef: React.RefObject<HTMLElement | null>, enabled: boolean) {
  useLayoutEffect(() => {
    const html = document.documentElement, root = rootRef.current;
    if (!enabled || !root) return;
    const mq = typeof window.matchMedia === "function" ? window.matchMedia(CINEMATIC_OVERLAY_QUERY) : null;
    let frame = 0;
    const update = () => {
      frame = 0;
      if (!mq?.matches) { html.dataset.nvuArenaHero = "inline"; return; }
      const header = document.querySelector<HTMLElement>(HEADER_SELECTOR);
      const headerHeight = header?.getBoundingClientRect().height || 56;
      const next = root.getBoundingClientRect().bottom > headerHeight + 28 ? "photo" : "solid";
      if (html.dataset.nvuArenaHero !== next) html.dataset.nvuArenaHero = next;
    };
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    mq?.addEventListener?.("change", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      mq?.removeEventListener?.("change", schedule);
      if (frame) window.cancelAnimationFrame(frame);
      delete html.dataset.nvuArenaHero;
    };
  }, [rootRef, enabled]);
}

/**
 * Área cinematográfica da Arena: fotografias locais em movimento (troca a cada 5 s, crossfade real entre duas camadas),
 * de ponta a ponta e por trás do cabeçalho do app. Só o fundo se move: o conteúdo (`children`) fica parado.
 */
export function ArenaCinematicHero({ scenes = ARENA_CINEMATIC_SCENES, overlayHeader = true, children, label = "Arena NVU" }: {
  scenes?: readonly CinematicScene[]; overlayHeader?: boolean; children: React.ReactNode; label?: string;
}) {
  const rootRef = useRef<HTMLElement>(null), a = useRef<HTMLImageElement>(null), b = useRef<HTMLImageElement>(null);
  useHeaderOverlay(rootRef, overlayHeader);

  useEffect(() => {
    const root = rootRef.current, layerA = a.current, layerB = b.current;
    if (!root || !layerA || !layerB) return;
    const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    root.dataset.motion = reduced ? "reduced" : "full";
    const engine = createCinematicEngine({ root, layers: [layerA, layerB], scenes, reducedMotion: reduced });
    let offscreen = false;
    const sync = () => { if (document.hidden || offscreen) engine.pause(); else engine.resume(); };
    document.addEventListener("visibilitychange", sync);
    const io = typeof IntersectionObserver === "function" ? new IntersectionObserver(entries => { offscreen = !entries[0]?.isIntersecting; sync(); }, { threshold: 0 }) : null;
    io?.observe(root);
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(() => engine.reframe()) : null;
    ro?.observe(root);
    sync();
    return () => { document.removeEventListener("visibilitychange", sync); io?.disconnect(); ro?.disconnect(); engine.destroy(); };
  }, [scenes]);

  return <section className="arena-cine" ref={rootRef} aria-label={label} data-ready="0" data-fallback="0" data-testid="arena-cinematic-hero">
    <div className="arena-cine-media" aria-hidden="true">
      <img ref={a} className="arena-cine-layer" alt="" decoding="async" draggable={false} fetchPriority="high" />
      <img ref={b} className="arena-cine-layer" alt="" decoding="async" draggable={false} />
    </div>
    <div className="arena-cine-shade" aria-hidden="true" />
    <div className="arena-cine-body">{children}</div>
  </section>;
}
