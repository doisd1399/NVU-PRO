import React, { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { GripVertical } from "lucide-react";
import "./Sortable.css";

/** Quanto falta para a borda da tela para a lista começar a rolar sozinha, e o passo máximo por quadro. */
const EDGE = 110, MAX_SCROLL = 16, SETTLE_MS = 170;
const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function scrollerOf(node: HTMLElement): HTMLElement {
  for (let p: HTMLElement | null = node; p && p !== document.body; p = p.parentElement)
    if (p.scrollHeight > p.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  return (document.scrollingElement || document.documentElement) as HTMLElement;
}

/**
 * Lista que se reorganiza arrastando: pela alça (toque e mouse) ou, com o mouse, pela linha inteira.
 * Durante o gesto só os `transform` mudam, direto no DOM: o React entra uma única vez, ao soltar. As medidas das linhas
 * são lidas uma vez, no começo, então o custo por quadro não cresce com o tamanho da lista (missões têm até 450 operações).
 * Cada filho direto é uma linha; a alça é `<SortHandle />`, que também aceita as setas do teclado.
 */
export function Sortable({ onMove, label, className = "", disabled = false, children }: {
  onMove: (from: number, to: number) => void; label: string; className?: string; disabled?: boolean; children: React.ReactNode;
}) {
  const list = useRef<HTMLOListElement>(null), latest = useRef(onMove), [said, say] = useState("");
  latest.current = onMove;

  useEffect(() => {
    const ol = list.current;
    if (!ol || disabled) return;
    let abort: (() => void) | null = null;
    const down = (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      const handle = target.closest<HTMLElement>("[data-sort-handle]");
      if (abort || e.button !== 0 || !e.isPrimary || ol.closest("fieldset:disabled")) return;
      if (!handle && (e.pointerType !== "mouse" || target.closest("button,a,input,select,textarea,label,summary"))) return;
      const rows = Array.from(ol.children) as HTMLElement[], from = rows.findIndex((row) => row.contains(target));
      if (from < 0 || rows.length < 2) return;
      abort = begin(ol, rows, from, e, handle, (to) => {
        abort = null;
        if (to === null || !ol.isConnected || ol.children.length !== rows.length) return;
        flushSync(() => latest.current(from, to));
        say(`Posição ${to + 1} de ${rows.length}`);
      });
    };
    ol.addEventListener("pointerdown", down);
    return () => { ol.removeEventListener("pointerdown", down); abort?.(); };
  }, [disabled]);

  const keys = (e: React.KeyboardEvent) => {
    const handle = (e.target as HTMLElement).closest<HTMLElement>("[data-sort-handle]"), ol = list.current;
    if (!handle || !ol || disabled) return;
    const total = ol.children.length, from = Array.from(ol.children).findIndex((row) => row.contains(handle));
    const to = e.key === "ArrowUp" ? from - 1 : e.key === "ArrowDown" ? from + 1 : e.key === "Home" ? 0 : e.key === "End" ? total - 1 : -1;
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    if (to < 0 || to >= total || to === from) return;
    flushSync(() => latest.current(from, to));
    const next = ol.children[to] as HTMLElement | undefined;
    next?.querySelector<HTMLElement>("[data-sort-handle]")?.focus();
    next?.scrollIntoView({ block: "nearest" });
    say(`Posição ${to + 1} de ${total}`);
  };
  return <><ol ref={list} aria-label={label} className={`nvu-sortable${disabled ? "" : " is-ready"} ${className}`.trim()} onKeyDown={keys}>{children}</ol>
    <span className="sr-only" role="status">{said}</span></>;
}

/** Alça de 44 px. Fica fora do arraste entre páginas da dock e não rola a tela enquanto o dedo está nela. */
export function SortHandle({ name }: { name: string }) {
  return <button type="button" className="nvu-sort-handle" data-sort-handle="" data-nvu-swipe-ignore="" aria-label={`Arrastar ${name}`} title="Arraste para mudar a ordem">
    <GripVertical size={20} aria-hidden="true" /></button>;
}

function begin(ol: HTMLElement, rows: HTMLElement[], from: number, start: PointerEvent, handle: HTMLElement | null, done: (to: number | null) => void) {
  const row = rows[from], motion = !reduced();
  /** Topo do conteúdo da lista na tela (a própria lista pode ser quem rola). */
  const listTop = () => ol.getBoundingClientRect().top - ol.scrollTop;
  const origin = listTop(), grabbed = start.clientY - origin;
  let y = start.clientY, active = false, frame = 0, to = from, edge = EDGE;
  let tops: number[] = [], heights: number[] = [], shifts: number[] = [], step = 0, view = { top: 0, bottom: 0 }, scroller: HTMLElement | null = null;

  const pickUp = () => {
    active = true;
    const boxes = rows.map((r) => r.getBoundingClientRect()), top = listTop();
    tops = boxes.map((b) => b.top - top); heights = boxes.map((b) => b.height); shifts = rows.map(() => 0);
    // Quanto a vizinha anda: a altura da linha mais o respiro entre linhas.
    const gap = rows.length > 1 ? Math.max(0, tops[1] - tops[0] - heights[0]) : 0;
    step = heights[from] + gap;
    scroller = scrollerOf(ol);
    const box = scroller.getBoundingClientRect(), whole = scroller === document.scrollingElement;
    view = { top: whole ? 0 : Math.max(0, box.top), bottom: whole ? innerHeight : Math.min(innerHeight, box.bottom) };
    // Cabeçalho preso no alto (informado pela página em `scroll-margin-top`): a área visível começa abaixo dele.
    view.top = Math.min(view.bottom, view.top + (parseFloat(getComputedStyle(row).scrollMarginTop) || 0)); edge = Math.min(EDGE, (view.bottom - view.top) / 4);
    ol.classList.add("is-sorting"); row.classList.add("is-lifted");
    document.documentElement.classList.add("nvu-sorting");
    getSelection()?.removeAllRanges();
  };
  const paint = () => {
    frame = 0;
    if (!active) return;
    const speed = y < view.top + edge ? (y - view.top - edge) / edge : y > view.bottom - edge ? (y - view.bottom + edge) / edge : 0;
    if (speed && scroller) scroller.scrollTop += Math.max(-1, Math.min(1, speed)) * MAX_SCROLL;
    const last = rows.length - 1, height = heights[from];
    const wanted = y - listTop() - grabbed;
    const shift = Math.max(-tops[from], Math.min(tops[last] + heights[last] - tops[from] - height, wanted));
    row.style.transform = `translate3d(0,${shift}px,0)`;
    const top = tops[from] + shift, bottom = top + height;
    to = from;
    for (let i = 0; i < rows.length; i++) {
      if (i === from) continue;
      const middle = tops[i] + heights[i] / 2;
      const move = i < from && top < middle ? step : i > from && bottom > middle ? -step : 0;
      if (move > 0) to = Math.min(to, i); else if (move < 0) to = Math.max(to, i);
      if (move !== shifts[i]) { shifts[i] = move; rows[i].style.transform = move ? `translate3d(0,${move}px,0)` : ""; }
    }
    if (speed) schedule();
  };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(paint); };
  const move = (e: PointerEvent) => {
    if (e.pointerId !== start.pointerId) return;
    y = e.clientY;
    if (!active) { if (Math.abs(y - start.clientY) < 4) return; pickUp(); }
    if (e.cancelable) e.preventDefault();
    schedule();
  };
  const clear = () => {
    ol.classList.remove("is-sorting"); document.documentElement.classList.remove("nvu-sorting");
    rows.forEach((r) => { r.style.transform = ""; r.classList.remove("is-lifted", "is-settling"); });
  };
  const finish = (cancelled: boolean) => {
    release();
    if (!active) return done(null);
    if (frame) { cancelAnimationFrame(frame); frame = 0; if (!cancelled) paint(); }
    active = false;
    const target = cancelled ? from : to;
    const settle = () => { clear(); done(target === from ? null : target); };
    if (!motion) return settle();
    if (cancelled) rows.forEach((r, i) => { if (i !== from) r.style.transform = ""; });
    // A linha termina o caminho até o lugar novo; só então a ordem muda, no mesmo quadro em que os deslocamentos somem.
    row.classList.add("is-settling");
    row.style.transform = `translate3d(0,${target === from ? 0 : target > from ? tops[target] + heights[target] - tops[from] - heights[from] : tops[target] - tops[from]}px,0)`;
    window.setTimeout(settle, SETTLE_MS);
  };
  const up = (e: PointerEvent) => { if (e.pointerId === start.pointerId) finish(e.type === "pointercancel"); };
  const key = (e: KeyboardEvent) => { if (e.key === "Escape" && active) { e.preventDefault(); e.stopPropagation(); finish(true); } };
  /** Com o mouse, soltar em cima de um botão da linha não pode virar clique. */
  const swallow = (e: MouseEvent) => { if (active || row.classList.contains("is-settling")) { e.preventDefault(); e.stopPropagation(); } };
  const release = () => {
    window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up);
    window.removeEventListener("keydown", key, true); window.setTimeout(() => window.removeEventListener("click", swallow, true));
    if (handle?.hasPointerCapture?.(start.pointerId)) handle.releasePointerCapture(start.pointerId);
  };
  try { handle?.setPointerCapture(start.pointerId); } catch { /* ponteiro já solto */ }
  window.addEventListener("pointermove", move, { passive: false }); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
  window.addEventListener("keydown", key, true); window.addEventListener("click", swallow, true);
  return () => { release(); if (frame) cancelAnimationFrame(frame); active = false; clear(); };
}
