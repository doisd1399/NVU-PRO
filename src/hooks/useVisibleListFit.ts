import { isRendered } from "../lib/rendered";
import { useLayoutEffect } from "react";
import type { RefObject } from "react";
import { COMPACT_LANDSCAPE_QUERY } from "./useLandscapeWorkspace";
import { afterFontsReady } from "./useLandscapeBodyHeight";

/** Espaço livre entre o fim da lista e a barra de navegação (px). */
const DOCK_AIR = 12;
/** Mínimo de botões à vista antes de a página voltar a rolar (telas muito baixas). */
const MIN_ROWS = 3;
/** Rolagem residual da página que ainda conta como "margem" e não como conteúdo abaixo da lista (px). */
const TAIL_SLACK = 48;

function scrollerOf(node: HTMLElement): { top: number; bottom: number; offset: number; document: boolean } {
  for (let parent = node.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    const { overflowY } = getComputedStyle(parent);
    if ((overflowY === "auto" || overflowY === "scroll") && parent.scrollHeight > parent.clientHeight) {
      const rect = parent.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, offset: parent.scrollTop, document: false };
    }
  }
  return { top: 0, bottom: window.innerHeight, offset: window.scrollY, document: true };
}

/**
 * Lista de botões que cabe na área visível: com a página no topo, a lista vai até logo acima da barra de navegação
 * e rola por dentro para mostrar as demais opções. Em retrato; no celular deitado (COMPACT_LANDSCAPE_QUERY) a altura vem do CSS e aqui só entram a barra e o degradê;
 * nas janelas largas a Central tem a própria grade.
 * Telas baixas demais para três botões voltam a rolar a página, com a lista inteira.
 */
export function useVisibleListFit(ref: RefObject<HTMLElement | null>, enabled: boolean, options: { compactOnly?: boolean } = {}) {
  // compactOnly (1.0.682): áreas que só rolam por dentro no celular deitado (telas internas do Painel, Trabalho atual). Nas demais
  // telas a página rola normalmente e o hook não mexe em nada.
  const compactOnly = Boolean(options.compactOnly);
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list || !enabled || typeof window === "undefined") return;
    let frame = 0;
    // Barra de rolagem desenhada pela página (1.0.678): no Android a barra nativa das listas internas é "overlay" e some sozinha (e a emulação de
    // celular a esconde), então a pessoa não percebia que havia mais opções. Esta fica sempre visível, à direita da lista e dentro do cartão.
    const track = document.createElement("div");
    track.className = "nvu-list-scrollbar";
    track.setAttribute("aria-hidden", "true");
    track.setAttribute("data-testid", "list-scrollbar");
    track.hidden = true;
    const thumb = document.createElement("div");
    thumb.className = "nvu-list-scrollbar-thumb";
    track.appendChild(thumb);
    list.insertAdjacentElement("afterend", track);
    const place = () => {
      const overflowing = list.getAttribute("data-fit") === "true" && list.scrollHeight > list.clientHeight + 1;
      track.hidden = !overflowing;
      if (!overflowing) return;
      const parent = (track.offsetParent as HTMLElement | null) ?? document.body;
      const base = parent.getBoundingClientRect(), box = list.getBoundingClientRect();
      const height = list.clientHeight, thumbHeight = Math.min(height, Math.max(28, Math.round(height * height / list.scrollHeight)));
      const room = list.scrollHeight - height;
      track.style.top = `${box.top - base.top}px`;
      track.style.right = `${Math.max(0, base.right - box.right) + 1}px`;
      track.style.height = `${height}px`;
      thumb.style.height = `${thumbHeight}px`;
      thumb.style.transform = `translateY(${room > 0 ? Math.round((height - thumbHeight) * Math.min(1, Math.max(0, list.scrollTop / room))) : 0}px)`;
    };
    const release = () => {
      list.style.maxHeight = "";
      list.removeAttribute("data-fit");
      list.removeAttribute("data-more");
      track.hidden = true;
    };
    const mark = () => {
      if (list.getAttribute("data-fit") !== "true") { list.removeAttribute("data-more"); place(); return; }
      const more = list.scrollTop + list.clientHeight < list.scrollHeight - 2;
      list.setAttribute("data-more", more ? "true" : "false");
      place();
    };
    const fit = () => {
      frame = 0;
      if (!isRendered(list)) return;
      // Celular ou tablet pequeno deitado (1.0.681): a altura da lista vem do CSS (ela ocupa o resto da coluna e rola por
      // dentro); aqui só se liga a barra de rolagem visível e o degradê de "há mais opções" quando a lista não cabe.
      const compact = Boolean(window.matchMedia?.(COMPACT_LANDSCAPE_QUERY).matches);
      if (compactOnly && !compact) { release(); return; }
      if (compact) {
        list.style.maxHeight = "";
        if (list.scrollHeight > list.clientHeight + 1) list.setAttribute("data-fit", "true");
        else { list.removeAttribute("data-fit"); list.removeAttribute("data-more"); }
        mark();
        return;
      }
      const portrait = window.matchMedia?.("(orientation: portrait), (pointer: fine), (orientation: landscape) and (min-width: 1024px)").matches ?? window.innerHeight >= window.innerWidth;
      if (!portrait || list.closest(".nvu-landscape-central")) { release(); return; }
      const style = getComputedStyle(list);
      const card = list.parentElement;
      const cardBottom = card ? parseFloat(getComputedStyle(card).paddingBottom) + parseFloat(getComputedStyle(card).borderBottomWidth) : 0;
      const scroller = scrollerOf(list);
      const dock = document.querySelector(".nvu-workspace-dock-region > nav")?.getBoundingClientRect();
      const limit = Math.min(scroller.bottom, dock && dock.height && dock.top > window.innerHeight / 2 ? dock.top : window.innerHeight);
      // Posição da lista com a página no topo (sem a rolagem atual).
      const topAtRest = list.getBoundingClientRect().top + scroller.offset;
      const rows = [...list.children] as HTMLElement[];
      const gap = parseFloat(style.rowGap) || 0;
      const rowHeight = rows.length ? rows[0].getBoundingClientRect().height : 0;
      const minimum = rowHeight ? rowHeight * MIN_ROWS + gap * (MIN_ROWS - 1) + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) : 0;
      const available = Math.floor(limit - DOCK_AIR - cardBottom - topAtRest);
      list.style.maxHeight = "";
      const natural = list.scrollHeight;
      // Cabe (ou falta menos de meio botão: rolar a lista por tão pouco só atrapalha) ou a tela é baixa demais: lista inteira.
      if (natural - available < rowHeight / 2 || available < minimum) { release(); return; }
      list.style.maxHeight = `${available}px`;
      list.setAttribute("data-fit", "true");
      // Margens abaixo da lista (cartão, superfície) que ainda fariam a página rolar alguns pixels: a lista encolhe esse
      // tanto. Conteúdo de verdade abaixo (mais que TAIL_SLACK) continua acessível pela rolagem da página.
      const page = document.scrollingElement;
      const overflow = page && scroller.document ? page.scrollHeight - window.innerHeight : 0;
      if (overflow > 0 && overflow <= TAIL_SLACK && available - overflow >= minimum) list.style.maxHeight = `${available - overflow}px`;
      mark();
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(fit); };
    fit();
    const root = list.closest("[data-testid='driver-idle-panel'], [data-testid='management-dashboard']") || list.parentElement;
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    if (root) observer?.observe(root);
    // Deitado, o painel pode virar display: contents (sem caixa própria); a lista é observada direto.
    observer?.observe(list);
    // Avisos que aparecem acima do painel (fora dele) mudam a altura do documento e a posição da lista.
    observer?.observe(document.body);
    // A caixa tem altura fixa no deitado: conteúdo que chega depois (histórico, conquistas) muda só a altura rolável.
    const mutations = compactOnly && typeof MutationObserver !== "undefined" ? new MutationObserver(schedule) : null;
    mutations?.observe(list, { childList: true, subtree: true });
    window.addEventListener("resize", schedule);
    window.addEventListener("orientationchange", schedule);
    list.addEventListener("scroll", mark, { passive: true });
    let disposed = false;
    afterFontsReady(() => { if (!disposed) schedule(); });
    return () => {
      disposed = true;
      if (frame) cancelAnimationFrame(frame);
      observer?.disconnect();
      mutations?.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("orientationchange", schedule);
      list.removeEventListener("scroll", mark);
      release();
      track.remove();
    };
  }, [ref, enabled, compactOnly]);
}
