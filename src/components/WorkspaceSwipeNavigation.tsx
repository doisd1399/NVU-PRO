import { useEffect, useLayoutEffect, useRef } from "react";
import { useWorkspaceNavigation } from "../hooks/useWorkspaceNavigation";
import { workspaceDockTarget, type WorkspaceDockRole } from "../lib/workspaceDock";
import { pagerEdgeResistance, pagerSettle, pagerShouldCommit, releaseVelocity, workspaceNeighbor } from "../lib/workspacePager";
import { requestWorkspacePrerender } from "./common/RetainedWorkspaceOutlet";
import { readWorkspaceScrollPosition } from "./common/WorkspaceScrollMemory";
import "./WorkspaceSwipeNavigation.css";

const hasDialog = () => Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"],[aria-modal="true"]')).some(node => node.getClientRects().length);
const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const shown = (node: Element | null): node is HTMLElement => node instanceof HTMLElement && node.getClientRects().length > 0;

function ignore(node: EventTarget | null) {
  if (!(node instanceof Element) || node.closest('input,textarea,select,[contenteditable="true"],[role="slider"],[data-nvu-swipe-ignore],.nvu-driver-dock,[role="menu"],aside')) return true;
  for (let parent: Element | null = node; parent && parent !== document.body; parent = parent.parentElement) {
    if (parent.scrollWidth > parent.clientWidth + 4 && /auto|scroll/.test(getComputedStyle(parent).overflowX)) return true;
  }
  return false;
}

/** Página visível da dock: a sobreposição do Ranking ou a entrada ativa do RetainedWorkspaceOutlet. */
// O React adia as atualizações de uma página oculta; por isso a página atual é a que está de fato visível.
const visibleOutletPage = () => Array.from(document.querySelectorAll<HTMLElement>("[data-nvu-retained-route]")).find(shown) ?? null;
function currentPage(active: string): HTMLElement | null {
  if (active !== "ranking") return visibleOutletPage();
  const overlay = document.querySelector('.nvu-ranking-overlay[data-nvu-swipe-page="ranking"]');
  return shown(overlay) ? overlay : null;
}

/** Página vizinha já pré-renderizada (oculta pelo React). */
function neighborPage(role: WorkspaceDockRole, id: string): HTMLElement | null {
  if (id === "ranking") return document.querySelector<HTMLElement>('.nvu-ranking-overlay[data-nvu-swipe-page="ranking"]');
  const target = workspaceDockTarget(role, id);
  return target ? document.querySelector<HTMLElement>(`[data-nvu-retained-route="${target.pathname}"][data-nvu-swipe-page="${id}"]`) : null;
}

type Saved = { node: HTMLElement; props: Array<[string, string, string]> };

/**
 * Navegação lateral interativa entre as páginas da dock.
 *
 * Durante o arraste a página atual e a vizinha (já pré-renderizada) acompanham o dedo 1:1, lado a lado, só com
 * `translate` (composição na GPU): nenhum render do React, nenhuma montagem e nenhuma leitura de layout por quadro.
 * Ao soltar, distância e velocidade decidem concluir ou voltar; a conclusão parte da velocidade do dedo (120–260 ms)
 * e só então a rota muda. A página que chega já está no lugar e na altura de rolagem em que vai ficar, então a troca
 * do React acontece sem salto, tela vazia ou recarga.
 */
export function WorkspaceSwipeNavigation() {
  const navigation = useWorkspaceNavigation();
  const latest = useRef(navigation);
  latest.current = navigation;
  const pending = useRef<{ id: string; finish: () => void; timer: number } | null>(null);
  const abortGesture = useRef<(() => void) | null>(null);

  // A rota mudou (pelo arraste ou por outro caminho): o React já mostrou a página nova e ocultou a anterior neste commit;
  // tira os ajustes temporários antes da pintura (a rolagem já foi restaurada pelo WorkspaceScrollMemory).
  useLayoutEffect(() => {
    const arrival = pending.current;
    if (arrival) {
      pending.current = null;
      window.clearTimeout(arrival.timer);
      arrival.finish();
      return;
    }
    abortGesture.current?.();
  }, [navigation.active, navigation.role, navigation.currentUser?.id]);

  useEffect(() => {
    type Gesture = {
      x: number; y: number; width: number; active: string; role: WorkspaceDockRole;
      current: HTMLElement | null; surface: HTMLElement | null; recognized: boolean;
      samples: Array<{ x: number; t: number }>; dx: number;
      neighborId: string | null; neighbor: HTMLElement | null; offsetY: number; inFlow: boolean;
      saved: Saved[]; animations: Animation[]; dock: HTMLElement | null; clip: HTMLElement | null;
      guard: MutationObserver | null;
      /** Largura da área das páginas (no celular deitado a dock lateral fica fora dela). */
      area: number;
      /** Posição de arraste de cada elemento, aplicada por animação pausada: mudar o atributo `style` a cada quadro
       * reavaliaria os seletores `[style*=...]` (`:has` do layout deitado) na página inteira, ~50 ms por quadro. */
      drag: Map<HTMLElement, Animation>;
    };
    let gesture: Gesture | null = null;
    let settling: Gesture | null = null;
    let frame = 0, suppressUntil = 0;

    const save = (g: Gesture, node: HTMLElement, names: string[]) => {
      let entry = g.saved.find(item => item.node === node);
      if (!entry) { entry = { node, props: [] }; g.saved.push(entry); }
      for (const name of names) if (!entry.props.some(([saved]) => saved === name)) entry.props.push([name, node.style.getPropertyValue(name), node.style.getPropertyPriority(name)]);
    };
    const restore = (g: Gesture, keepDisplay: (node: HTMLElement) => boolean) => {
      unguard(g);
      stopDrag(g);
      for (const animation of g.animations) animation.cancel();
      g.animations = [];
      for (const { node, props } of g.saved) for (const [name, value, priority] of props) {
        // Depois do commit o React já decidiu quem fica visível; o display dele vale.
        if (name === "display" && keepDisplay(node)) continue;
        if (value) node.style.setProperty(name, value, priority); else node.style.removeProperty(name);
      }
      g.saved = []; g.clip = null;
      document.documentElement.classList.remove("nvu-pager-active", "nvu-pager-ranking");
    };

    /** Enquanto a vizinha está na tela, o React pode concluir trabalho adiado da página oculta (logo depois de outra
     * navegação) e reaplicar o `display: none` dela no meio do gesto: a vizinha sumiria e deixaria a borda vazia.
     * Até o gesto terminar, a vizinha continua visível; o React decide de novo no commit da rota. */
    const guardNeighbor = (g: Gesture, node: HTMLElement) => {
      unguard(g);
      if (typeof MutationObserver !== "function") return;
      g.guard = new MutationObserver(() => { if (node.style.display === "none") node.style.removeProperty("display"); });
      g.guard.observe(node, { attributes: true, attributeFilter: ["style"] });
    };
    // Antes de devolver o display salvo; desligar descarta também os registros pendentes.
    const unguard = (g: Gesture) => { g.guard?.disconnect(); g.guard = null; };

    /** Deslocamento de arraste sem tocar no atributo `style`: só o elemento movido recalcula, nenhum seletor da página. */
    const moveTo = (g: Gesture, node: HTMLElement, value: string) => {
      const effect = g.drag.get(node)?.effect as KeyframeEffect | null | undefined;
      if (effect) { effect.setKeyframes([{ translate: value }, { translate: value }]); return; }
      if (typeof node.animate !== "function" || typeof KeyframeEffect === "undefined") { node.style.translate = value; return; }
      const animation = node.animate([{ translate: value }, { translate: value }], { duration: 1000, fill: "both" });
      animation.pause();
      animation.currentTime = 0;
      g.drag.set(node, animation);
    };
    const stopDrag = (g: Gesture, node?: HTMLElement) => {
      for (const [target, animation] of g.drag) if (!node || target === node) { animation.cancel(); g.drag.delete(target); }
    };
    // Com o Ranking (tela cheia) a distância é a largura da tela; entre as páginas do layout, a largura da área delas.
    const span = (g: Gesture) => (g.active === "ranking" || g.neighborId === "ranking" ? g.width : g.area);

    /** As páginas fora da tela (a vizinha à direita, a atual saindo para a direita) não podem alargar o documento:
     * no Android isso aumenta a área de layout (412 → 805 px na Central) e recalcula a página inteira a cada quadro.
     * `overflow-x: clip` na área das páginas corta só o que sai pelos lados, sem criar rolagem nem afetar o sticky. */
    const clipPages = (g: Gesture, node: HTMLElement | null) => {
      if (g.clip || !node || node.closest(".nvu-ranking-overlay")) return;
      const area = node.closest<HTMLElement>("main") ?? node.parentElement;
      if (!area) return;
      save(g, area, ["overflow-x"]);
      area.style.overflowX = "clip";
      g.clip = area;
    };

    /** Mostra a vizinha ao lado da página atual, na altura de rolagem em que ela vai abrir. Uma leitura de layout por
     * gesto (no reconhecimento ou na inversão), nunca por quadro. */
    const showNeighbor = (g: Gesture, id: string): HTMLElement | null => {
      const node = neighborPage(g.role, id);
      if (!node || node === g.current) return null;
      const outletAnchor = visibleOutletPage();
      const inFlow = node === outletAnchor && g.active === "ranking";
      save(g, node, ["display", "position", "top", "left", "width", "translate", "will-change", "z-index", "visibility"]);
      node.style.removeProperty("display");
      node.style.setProperty("visibility", "visible");
      guardNeighbor(g, node);
      g.offsetY = 0;
      if (id !== "ranking" && !inFlow) {
        clipPages(g, node);
        const parent = node.parentElement;
        if (parent && getComputedStyle(parent).position === "static") { save(g, parent, ["position"]); parent.style.position = "relative"; }
        // Com o Ranking por cima, a página de fundo do layout não é a vizinha: some durante o arraste.
        const anchor = outletAnchor && outletAnchor !== node ? outletAnchor : null;
        if (anchor && g.active === "ranking") { save(g, anchor, ["visibility"]); anchor.style.visibility = "hidden"; }
        node.style.position = "absolute";
        node.style.top = (anchor ? anchor.offsetTop : parent ? parseFloat(getComputedStyle(parent).paddingTop) || 0 : 0) + "px";
        node.style.left = (anchor ? anchor.offsetLeft : 0) + "px";
        node.style.width = (anchor ? anchor.offsetWidth : parent?.clientWidth || g.width) + "px";
        node.style.zIndex = "1";
      }
      if (id !== "ranking") {
        const target = workspaceDockTarget(g.role, id);
        const saved = target ? readWorkspaceScrollPosition(target.pathname, "", target.state) : 0;
        const below = document.documentElement.scrollHeight - (inFlow || !outletAnchor ? 0 : outletAnchor.offsetHeight) + (inFlow ? 0 : node.offsetHeight);
        const opensAt = Math.max(0, Math.min(saved, below - innerHeight));
        g.offsetY = window.scrollY - opensAt;
      }
      if (id === "ranking") document.documentElement.classList.add("nvu-pager-ranking");
      node.style.willChange = "translate";
      g.inFlow = inFlow;
      return node;
    };
    const hideNeighbor = (g: Gesture) => {
      const node = g.neighbor;
      if (!node) return;
      unguard(g);
      stopDrag(g, node);
      const entry = g.saved.find(item => item.node === node);
      if (entry) {
        for (const [name, value, priority] of entry.props) if (value) node.style.setProperty(name, value, priority); else node.style.removeProperty(name);
        g.saved = g.saved.filter(item => item !== entry);
      }
      for (const item of [...g.saved]) if (item.node !== g.current && item.node !== g.surface && item.node !== node.parentElement && item.node !== g.clip) {
        for (const [name, value, priority] of item.props) if (value) item.node.style.setProperty(name, value, priority); else item.node.style.removeProperty(name);
        g.saved = g.saved.filter(saved => saved !== item);
      }
      g.neighbor = null; g.neighborId = null;
      document.documentElement.classList.remove("nvu-pager-ranking");
    };

    const position = (g: Gesture, dx: number) => {
      const surface = g.surface;
      if (!surface) return;
      moveTo(g, surface, `${dx}px 0px`);
      // Ranking saindo: a dock dele fica parada no lugar (a dock acompanha a página atual até concluir).
      if (g.dock) moveTo(g, g.dock, `${-dx}px 0px`);
      if (g.neighbor) moveTo(g, g.neighbor, `${dx + (dx < 0 ? span(g) : -span(g))}px ${g.neighborId === "ranking" ? 0 : g.offsetY}px`);
    };

    const paint = () => {
      frame = 0;
      const g = gesture;
      if (!g || !g.recognized || !g.surface) return;
      const raw = g.samples[g.samples.length - 1].x - g.x;
      const wanted = workspaceNeighbor(g.active, raw);
      if (wanted !== g.neighborId) {
        hideNeighbor(g);
        if (wanted && g.current && !reduced()) {
          const node = showNeighbor(g, wanted);
          if (node) { g.neighbor = node; g.neighborId = wanted; }
          else requestWorkspacePrerender();
        }
      }
      // Sem vizinha (primeira/última página, ou ainda não pronta): resistência curta, sem elástico exagerado.
      g.dx = g.neighbor ? Math.max(-span(g), Math.min(span(g), raw)) : pagerEdgeResistance(raw, span(g));
      position(g, g.dx);
    };

    const end = (restoreAll = true) => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      const g = gesture;
      gesture = null;
      if (g && restoreAll) restore(g, () => false);
    };
    abortGesture.current = () => end(true);

    const onStart = (event: TouchEvent) => {
      // Um toque durante a conclusão a termina na hora (a página nova assume) e não inicia outro gesto.
      if (pending.current) return;
      if (settling) { for (const animation of settling.animations) animation.finish(); return; }
      if (gesture) end(true);
      const nav = latest.current;
      if (!nav.currentUser || !nav.active || event.touches.length !== 1 || hasDialog() || ignore(event.target)) return;
      const touch = event.touches[0];
      if (touch.clientX < 20 || touch.clientX > innerWidth - 20) return;
      const current = currentPage(nav.active);
      const surface = current || Array.from(document.querySelectorAll<HTMLElement>("main")).find(node => shown(node) && !node.closest("[inert],[hidden]")) || null;
      if (!surface) return;
      gesture = {
        x: touch.clientX, y: touch.clientY, width: innerWidth, active: nav.active, role: nav.role,
        current, surface, recognized: false, samples: [{ x: touch.clientX, t: event.timeStamp }], dx: 0,
        neighborId: null, neighbor: null, offsetY: 0, inFlow: false, saved: [], animations: [], dock: null, clip: null, guard: null,
        area: innerWidth, drag: new Map(),
      };
    };

    const onMove = (event: TouchEvent) => {
      const g = gesture;
      if (!g) return;
      if (event.touches.length !== 1 || !g.surface?.isConnected) { end(true); return; }
      const touch = event.touches[0];
      const x = touch.clientX - g.x, y = Math.abs(touch.clientY - g.y);
      if (!g.recognized) {
        if (y >= 7 && y >= Math.abs(x)) { end(true); return; }
        if (Math.abs(x) < 7 || Math.abs(x) < y * 1.3) return;
        g.recognized = true;
        save(g, g.surface, ["translate", "will-change"]);
        g.surface.style.willChange = "translate";
        clipPages(g, g.surface);
        const main = g.surface.closest("main");
        if (main && main.clientWidth > 0) g.area = main.clientWidth;
        if (g.active === "ranking") {
          g.dock = g.surface.querySelector<HTMLElement>(".nvu-workspace-dock-region");
          if (g.dock) save(g, g.dock, ["translate"]);
        }
        document.documentElement.classList.add("nvu-pager-active");
      }
      if (event.cancelable) event.preventDefault();
      g.samples.push({ x: touch.clientX, t: event.timeStamp });
      if (g.samples.length > 8) g.samples.shift();
      // Uma escrita de composição por quadro; nenhum render do React durante o arraste.
      if (!frame) frame = requestAnimationFrame(paint);
    };

    const settle = (g: Gesture, commit: boolean, velocity: number) => {
      const surface = g.surface!;
      const toward = g.dx < 0 ? -1 : 1;
      const width = span(g);
      const finalX = commit ? toward * width : 0;
      const { duration, easing } = pagerSettle(finalX - g.dx, commit ? velocity : Math.sign(velocity) === -toward ? velocity : 0);
      const neighborFrom = g.neighbor ? `${g.dx - toward * width}px ${g.neighborId === "ranking" ? 0 : g.offsetY}px` : "";
      const neighborTo = g.neighbor ? `${finalX - toward * width}px ${g.neighborId === "ranking" ? 0 : g.offsetY}px` : "";
      // Daqui em diante a posição final fica no style (uma escrita por gesto) e a conclusão anima até ela.
      stopDrag(g);
      surface.style.translate = `${finalX}px 0`;
      if (g.dock) g.dock.style.translate = `${-finalX}px 0`;
      if (g.neighbor) g.neighbor.style.translate = neighborTo;
      if (duration > 0 && surface.animate && !reduced()) {
        g.animations.push(surface.animate([{ translate: `${g.dx}px 0` }, { translate: `${finalX}px 0` }], { duration, easing }));
        if (g.dock) g.animations.push(g.dock.animate([{ translate: `${-g.dx}px 0` }, { translate: `${-finalX}px 0` }], { duration, easing }));
        if (g.neighbor) g.animations.push(g.neighbor.animate([{ translate: neighborFrom }, { translate: neighborTo }], { duration, easing }));
      }
      settling = g;
      return Promise.all(g.animations.map(animation => animation.finished.catch(() => undefined))).then(() => { if (settling === g) settling = null; });
    };

    const onEnd = (event: TouchEvent) => {
      const g = gesture;
      if (!g) return;
      if (frame) { cancelAnimationFrame(frame); frame = 0; }
      if (!g.recognized || !event.changedTouches.length) { end(true); return; }
      suppressUntil = performance.now() + 120;
      paint();
      gesture = null;
      const velocity = releaseVelocity(g.samples, event.timeStamp);
      const raw = g.samples[g.samples.length - 1].x - g.x;
      const nextId = workspaceNeighbor(g.active, raw);
      const stillHere = latest.current.active === g.active && !hasDialog();
      const interactive = Boolean(g.neighbor && g.neighborId === nextId);
      const commit = Boolean(nextId) && stillHere && pagerShouldCommit({ dx: interactive ? g.dx : raw, velocity, width: span(g), hasNeighbor: true })
        && (interactive || Math.abs(raw) >= span(g) * 0.18 || Math.abs(velocity) >= 0.45);
      if (!commit || !nextId) {
        // Volta: as duas páginas retornam juntas e a vizinha é ocultada de novo.
        void settle(g, false, velocity).then(() => restore(g, () => false));
        return;
      }
      if (!interactive) {
        // Vizinha ainda não pronta: a página atual volta e a navegação segue normalmente.
        void settle(g, false, 0).then(() => restore(g, () => false));
        latest.current.select(nextId);
        return;
      }
      const finish = () => restore(g, node => node === g.neighbor || node === g.current);
      void settle(g, true, velocity).then(() => {
        if (latest.current.active !== g.active) { finish(); return; }
        pending.current = {
          id: nextId,
          finish,
          // Se a rota não mudar (permissão, sessão), devolve a tela como estava.
          timer: window.setTimeout(() => { if (pending.current?.id === nextId) { pending.current = null; restore(g, () => false); } }, 1500),
        };
        latest.current.select(nextId);
      });
    };

    const onCancel = () => {
      const g = gesture;
      if (!g) return;
      gesture = null;
      if (frame) { cancelAnimationFrame(frame); frame = 0; }
      if (g.recognized) void settle(g, false, 0).then(() => restore(g, () => false));
      else restore(g, () => false);
    };
    const onClick = (event: MouseEvent) => { if (event.detail && performance.now() < suppressUntil) { event.preventDefault(); event.stopImmediatePropagation(); } };
    const onResize = () => end(true);
    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: false });
    document.addEventListener("touchend", onEnd, { passive: true });
    document.addEventListener("touchcancel", onCancel, { passive: true });
    document.addEventListener("click", onClick, true);
    window.addEventListener("resize", onResize);
    return () => {
      end(true); abortGesture.current = null;
      document.removeEventListener("touchstart", onStart); document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd); document.removeEventListener("touchcancel", onCancel);
      document.removeEventListener("click", onClick, true); window.removeEventListener("resize", onResize);
    };
  }, []);
  return null;
}
