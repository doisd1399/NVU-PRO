import { BackClose } from "./common/BackStep";
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, X } from "lucide-react";
import { createPortal } from "react-dom";
import { cn } from "../lib/utils";
import "./SimulatorSelectionModal.css";

export type SimulatorSelectionItem = {
  id: string;
  label: string;
};

type Props = {
  open: boolean;
  items: SimulatorSelectionItem[];
  selectedId: string;
  onSelect: (id: string) => void;
  onClose: () => void;
  description?: string;
  /** Botão que abriu o seletor. Sem ele, o seletor usa o chip de simulador tocado por último (ver abaixo). */
  anchor?: HTMLElement | null;
};

/* B163: o seletor abre preso ao chip que o chamou (logo abaixo, alinhado pela direita), como um menu, e não mais como uma
   janela no meio da tela. Para não mudar a assinatura de cada cabeçalho, o próprio seletor guarda o último chip de simulador
   tocado; se nenhum chip foi tocado há pouco (aberto por código, por exemplo), cai na janela de antes. */
const TRIGGER_SELECTOR = [
  "[data-nvu-simulator-trigger]",
  ".nvu-driver-simulator",
  ".nvu-operation-simulator",
  ".nvu-cover-simulator",
  ".nvu-central-simulator",
  ".nvu-gamer-simulator",
].join(",");
const TRIGGER_MEMORY_MS = 1500;
let lastTrigger: { element: HTMLElement; at: number } | null = null;

if (typeof document !== "undefined") {
  const remember = (event: Event) => {
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>(TRIGGER_SELECTOR) : null;
    if (target) lastTrigger = { element: target, at: Date.now() };
  };
  document.addEventListener("pointerdown", remember, { capture: true, passive: true });
  document.addEventListener("click", remember, { capture: true, passive: true });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") remember(event);
  }, { capture: true, passive: true });
}

function resolveAnchor(explicit?: HTMLElement | null): HTMLElement | null {
  if (explicit?.isConnected) return explicit;
  const recent = lastTrigger && Date.now() - lastTrigger.at <= TRIGGER_MEMORY_MS ? lastTrigger.element : null;
  if (recent?.isConnected) return recent;
  const focused = typeof document !== "undefined" ? document.activeElement : null;
  return focused instanceof HTMLElement && focused.matches(TRIGGER_SELECTOR) ? focused : null;
}

type PopoverPlacement = { top?: number; bottom?: number; right: number; width: number; maxHeight: number; above: boolean };

const EDGE = 12;
const GAP = 6;

function placePopover(anchor: HTMLElement): PopoverPlacement | null {
  const rect = anchor.getBoundingClientRect();
  if (!rect.width && !rect.height) return null;
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  if (rect.bottom < 0 || rect.top > viewportHeight) return null;
  const width = Math.min(300, Math.max(232, rect.width), viewportWidth - EDGE * 2);
  /* alinhado pela direita do chip, sem sair da tela */
  const rightEdge = Math.min(viewportWidth - EDGE, Math.max(rect.right, EDGE + width));
  const right = Math.max(EDGE, viewportWidth - rightEdge);
  /* a dock embaixo não cobre o menu: o espaço útil termina acima dela quando ela está sob a coluna do menu */
  let floor = viewportHeight - EDGE;
  const left = viewportWidth - right - width;
  document.querySelectorAll<HTMLElement>(".nvu-workspace-dock-region").forEach((dock) => {
    const dockRect = dock.getBoundingClientRect();
    const overlaps = dockRect.width > 0 && dockRect.height > 0 && dockRect.left < left + width && dockRect.right > left && dockRect.top > rect.bottom;
    if (overlaps) floor = Math.min(floor, dockRect.top - GAP);
  });
  const below = floor - (rect.bottom + GAP);
  const aboveSpace = rect.top - GAP - EDGE;
  if (below >= 180 || below >= aboveSpace) {
    return { top: Math.round(rect.bottom + GAP), right: Math.round(right), width: Math.round(width), maxHeight: Math.max(0, Math.floor(below)), above: false };
  }
  return { bottom: Math.round(viewportHeight - rect.top + GAP), right: Math.round(right), width: Math.round(width), maxHeight: Math.max(0, Math.floor(aboveSpace)), above: true };
}

/** Shared simulator picker used by the driver Panel and Ranking. */
export function SimulatorSelectionModal({
  open,
  items,
  selectedId,
  onSelect,
  onClose,
  description = "Escolha o ambiente de trabalho do motorista.",
  anchor,
}: Props) {
  const [anchorElement, setAnchorElement] = useState<HTMLElement | null>(null);
  const [placement, setPlacement] = useState<PopoverPlacement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useLayoutEffect(() => {
    if (!open) {
      setAnchorElement(null);
      setPlacement(null);
      return;
    }
    const element = resolveAnchor(anchor);
    setAnchorElement(element);
    setPlacement(element ? placePopover(element) : null);
  }, [open, anchor]);

  const reposition = useCallback(() => {
    if (!anchorElement) return;
    if (!anchorElement.isConnected) { onCloseRef.current(); return; }
    const next = placePopover(anchorElement);
    if (!next) { onCloseRef.current(); return; }
    setPlacement(next);
  }, [anchorElement]);

  useEffect(() => {
    if (!open) return;
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => { frame = 0; reposition(); });
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.stopPropagation(); onCloseRef.current(); }
    };
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, { capture: true, passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, { capture: true } as EventListenerOptions);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, reposition]);

  /* menu ancorado: o foco vai para a opção escolhida (teclado e leitor de tela) e volta ao chip ao fechar */
  useEffect(() => {
    if (!open || !anchorElement || !placement) return;
    const panel = panelRef.current;
    const selected = panel?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]') || panel?.querySelector<HTMLElement>('[role="option"]');
    selected?.focus({ preventScroll: true });
    const list = panel?.querySelector<HTMLElement>(".nvu-sim-pop-list");
    if (list && selected && list.scrollHeight > list.clientHeight) {
      const option = selected.getBoundingClientRect(), bounds = list.getBoundingClientRect();
      if (option.bottom > bounds.bottom) list.scrollTop += option.bottom - bounds.bottom + 4;
      else if (option.top < bounds.top) list.scrollTop -= bounds.top - option.top;
    }
    return () => {
      if (anchorElement.isConnected) anchorElement.focus({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, anchorElement, placement?.maxHeight, selectedId]);

  if (!open) return null;

  const options = (
    <div className="grid gap-1.5 pt-1" role="listbox" aria-label="Simuladores disponíveis">
      {items.map((item) => {
        const isSelected = item.id === selectedId;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              onSelect(item.id);
              onClose();
            }}
            className={cn(
              "flex w-full items-center justify-between rounded-2xl border px-3.5 py-3 text-left transition-colors active:scale-[0.99]",
              isSelected
                ? "border-teal-300 bg-teal-50 text-slate-900 dark:border-teal-500/40 dark:bg-teal-500/10 dark:text-white"
                : "border-transparent text-slate-600 hover:bg-slate-50 dark:text-nvu-text-soft dark:hover:bg-nvu-strip",
            )}
            role="option"
            aria-selected={isSelected}
          >
            <span className="truncate text-[13px] font-semibold">{item.label}</span>
            {isSelected && <Check size={17} className="shrink-0 text-teal-600 dark:text-teal-300" />}
          </button>
        );
      })}
      {items.length === 0 && <div className="px-3 py-4 text-center text-[12px] text-slate-500">Nenhum simulador disponível</div>}
    </div>
  );

  if (anchorElement && placement) {
    const style: React.CSSProperties = {
      top: placement.top,
      bottom: placement.bottom,
      right: placement.right,
      width: placement.width,
      maxHeight: placement.maxHeight,
    };
    return createPortal(
      <div
        className="nvu-sim-pop-layer"
        role="presentation"
        onClick={(event) => {
          /* fecha no toque completo fora do menu (no clique, não no pointerdown: assim o toque não "atravessa" e reabre o chip) */
          if (event.target === event.currentTarget) onClose();
        }}
      ><BackClose onClose={onClose} />
        <div
          ref={panelRef}
          className="nvu-sim-pop"
          data-placement={placement.above ? "above" : "below"}
          style={style}
          role="dialog"
          aria-modal="false"
          aria-label="Selecione o simulador"
          aria-describedby="nvu-sim-pop-description"
        >
          <div className="nvu-sim-pop-panel">
            <p className="nvu-sim-pop-title">Selecione o simulador</p>
            <p id="nvu-sim-pop-description" className="nvu-sim-pop-description">{description}</p>
            <div className="nvu-sim-pop-list">{options}</div>
          </div>
        </div>
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div
      className="nvu-simulator-modal-overlay nvu-simulator-modal-overlay-native fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/35 px-4 py-6 backdrop-blur-[2px]"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    ><BackClose onClose={onClose} />
      <div
        className="nvu-simulator-modal w-full max-w-[380px] max-h-[min(72vh,520px)] overflow-y-auto rounded-[28px] border border-slate-200 bg-white p-3 shadow-[0_24px_80px_rgba(17,18,19,0.30)] animate-in fade-in zoom-in-95 dark:border-nvu-line dark:bg-nvu-surface"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ranking-simulator-modal-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-3 pb-2 pt-1">
          <div>
            <p id="ranking-simulator-modal-title" className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500 dark:text-nvu-muted">Selecione o simulador</p>
            <p className="mt-1 text-[12px] text-slate-400 dark:text-nvu-muted">{description}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-nvu-strip dark:hover:text-white"
            aria-label="Fechar seletor de simulador"
          >
            <X size={18} />
          </button>
        </div>
        {options}
      </div>
    </div>,
    document.body,
  );
}
