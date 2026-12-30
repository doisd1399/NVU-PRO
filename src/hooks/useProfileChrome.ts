import { isRendered } from "../lib/rendered";
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { UNSAFE_LocationContext } from "react-router-dom";

/** Animate only the header's CSS property; scrolling must not rerender a whole workspace. */
export function useProfileChrome(enabled: boolean) {
  const headerRef = useRef<HTMLElement>(null);
  const [settled, setSettled] = useState(false);
  const settledRef = useRef(false);
  const scheduleRef = useRef<(() => void) | null>(null);
  // Read the route without requiring a Router (useLocation throws outside one): a new location re-finds the hero.
  const locationKey = useContext(UNSAFE_LocationContext)?.location?.key;
  useLayoutEffect(() => {
    if (!enabled) {
      if (settledRef.current) { settledRef.current = false; setSettled(false); }
      return;
    }
    let frame = 0;
    let previous = -1;
    let lastHero: HTMLElement | null = null;
    let missing = 0;
    const update = () => {
      frame = 0;
      const hero = Array.from(document.querySelectorAll<HTMLElement>(".nvu-lg, .nvu-profile-hero, .nvu-cover-hero")).find(node => isRendered(node));
      if (!hero || !headerRef.current) {
        // 1.0.716: o perfil ainda não montou (rota carregando) ou acabou de voltar a aparecer: tenta de novo nos próximos
        // quadros, em vez de deixar o cabeçalho com a transparência de antes até a primeira rolagem.
        if (missing++ < 45) frame = window.requestAnimationFrame(update);
        return;
      }
      missing = 0;
      // Outro perfil (ou a mesma página retida que voltou): recalcula do zero.
      if (hero !== lastHero) { lastHero = hero; previous = -1; }
      const progress = Math.max(0, Math.min(1, (168 - hero.getBoundingClientRect().bottom) / 120));
      if (Math.abs(progress - previous) < .015) return;
      previous = progress;
      headerRef.current.style.setProperty("--nvu-chrome-progress", String(progress));
      const next = progress >= .55;
      headerRef.current.dataset.nvuHeroChrome = next ? "settled" : "active";
      if (settledRef.current !== next) { settledRef.current = next; setSettled(next); }
    };
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(update); };
    // B162: a primeira leitura vai para o quadro de animação (antes da pintura deste mesmo quadro). Feita aqui, no
    // efeito de layout, ela forçava o estilo e o layout do documento no meio do commit sempre que o perfil voltava a
    // aparecer (Activity), e o commit ainda mudava o documento depois.
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    // A página retida volta a aparecer sem evento de rolagem (com a rolagem restaurada): confere o cabeçalho nesses casos.
    window.addEventListener("pageshow", schedule);
    scheduleRef.current = () => { missing = 0; schedule(); };
    // Trabalho atual (Luz-guia) abriu ou fechou: a cena toma o lugar da capa sob o cabeçalho.
    const swapped = () => scheduleRef.current?.();
    window.addEventListener("nvu:profile-chrome", swapped);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("pageshow", schedule);
      window.removeEventListener("nvu:profile-chrome", swapped);
      scheduleRef.current = null;
      if (frame) window.cancelAnimationFrame(frame);
      headerRef.current?.style.removeProperty("--nvu-chrome-progress");
    };
  }, [enabled]);
  // Ao voltar para o perfil (página retida, rolagem restaurada) não há evento de rolagem: confere na troca de rota.
  useEffect(() => { scheduleRef.current?.(); }, [locationKey]);
  return { headerRef, heroChromeActive: enabled && !settled };
}
