import React from "react";
import { Check, Crosshair, ImagePlus, Minus, Plus } from "lucide-react";
import { PageBack } from "../../common/BackStep";
import type { GuideEdit } from "./stage";
import type { GuideFormat } from "./stage";

type Point = { x: number; y: number };
type Gesture = { mode: "pan"; last: Point } | { mode: "pinch"; far: number; zoom: number; mid: Point } | null;

/**
 * Ajuste da foto antes de virar o plano de fundo: a própria tela é a prévia. A pessoa arrasta e aproxima a foto vendo a área que fica
 * visível, com o nome da operação no lugar; nada é salvo até "Aplicar". O mapa mostra que parte da foto inteira está aparecendo.
 */
export function GuideAdjust({ edit, format, src, ratio, fresh, opening, error, onApply, onCancel, onOther }: {
  edit: GuideEdit; format: GuideFormat; src: string; ratio: number;
  /** Foto recém-escolhida (ainda não salva), e não a que já está no veículo. */
  fresh: boolean; opening: boolean; error?: string; onApply: () => void; onCancel: () => void; onOther: () => void;
}) {
  const [seen, setSeen] = React.useState(() => edit.read()), [moving, setMoving] = React.useState(false);
  const area = React.useRef<HTMLDivElement>(null), pointers = React.useRef(new Map<number, Point>()), gesture = React.useRef<Gesture>(null), frame = React.useRef(0), calm = React.useRef(0);
  const refresh = React.useCallback(() => { frame.current ||= requestAnimationFrame(() => { frame.current = 0; setSeen(edit.read()); }); }, [edit]);
  /** Enquanto a foto anda, os textos dão lugar à grade; param de andar, a tela volta a ser como vai ficar. */
  const stir = React.useCallback((hold = false) => { setMoving(true); window.clearTimeout(calm.current); if (!hold) calm.current = window.setTimeout(() => setMoving(false), 450); }, []);
  React.useLayoutEffect(() => { setSeen(edit.read()); area.current?.focus({ preventScroll: true }); const stop = edit.watch(refresh); return () => { stop(); cancelAnimationFrame(frame.current); frame.current = 0; window.clearTimeout(calm.current); }; }, [edit, refresh]);
  React.useEffect(() => {
    const element = area.current!;
    // Não passivo: a roda do mouse aproxima a foto em vez de rolar a página.
    const wheel = (event: WheelEvent) => { event.preventDefault(); edit.zoom(edit.read().zoom * Math.exp(-event.deltaY * .0015), event.clientX, event.clientY); stir(); };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [edit, stir]);

  const begin = () => {
    const [a, b] = [...pointers.current.values()];
    gesture.current = a && b ? { mode: "pinch", far: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), zoom: edit.read().zoom, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } } : a ? { mode: "pan", last: a } : null;
  };
  const down = (event: React.PointerEvent<HTMLDivElement>) => {
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* o ponteiro já saiu */ }
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY }); begin(); stir(true);
  };
  const move = (event: React.PointerEvent) => {
    const now = gesture.current;
    if (!now || !pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (now.mode === "pan") { edit.move(event.clientX - now.last.x, event.clientY - now.last.y); now.last = { x: event.clientX, y: event.clientY }; }
    else {
      const [a, b] = [...pointers.current.values()];
      if (!a || !b) return;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      edit.move(mid.x - now.mid.x, mid.y - now.mid.y); now.mid = mid;
      edit.zoom(now.zoom * Math.hypot(a.x - b.x, a.y - b.y) / now.far, mid.x, mid.y);
    }
  };
  // Um dedo sai da pinça: o outro continua arrastando de onde está.
  const up = (event: React.PointerEvent) => { if (pointers.current.delete(event.pointerId)) { begin(); if (!pointers.current.size) stir(); } };
  const step = (factor: number) => { edit.zoom(edit.read().zoom * factor); stir(); };
  const key = (event: React.KeyboardEvent) => {
    const way = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[event.key];
    if (way) edit.move(way[0] * 16, way[1] * 16); else if (event.key === "+" || event.key === "=") edit.zoom(edit.read().zoom * 1.1); else if (event.key === "-") edit.zoom(edit.read().zoom / 1.1); else return;
    event.preventDefault(); stir();
  };

  const [x, y, w, h] = seen.free, part = seen.seen.map(value => `${(value * 100).toFixed(2)}%`), percent = Math.round(seen.zoom * 100);
  return <div className="lg-aj" role="dialog" aria-label="Ajustar a foto do plano de fundo" data-moving={moving || undefined} data-testid="photo-adjust" onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); onCancel(); } }}>
    <PageBack onBack={onCancel} />
    <div ref={area} className="lg-aj-area" tabIndex={0} role="group" aria-label="Foto do veículo: arraste para mover, use dois dedos ou a roda do mouse para aproximar" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key} data-testid="photo-adjust-area" />
    <div className="lg-aj-marca" style={{ left: x, top: y, width: w, height: h }} aria-hidden="true" data-testid="photo-adjust-mark"><b>Área visível</b><i /></div>
    <div className="lg-aj-pn">
      <div className="lg-aj-cb">
        <span className="lg-aj-mapa" style={{ aspectRatio: String(ratio) }} aria-hidden="true"><img src={src} alt="" decoding="async" /><i style={{ left: part[0], top: part[1], width: part[2], height: part[3] }} data-testid="photo-adjust-map" /></span>
        <div><b>Ajuste a foto</b><p role={error ? "alert" : undefined}>{error ? error : format === "d" ? "Arraste para mover e use a roda do mouse para aproximar." : "Arraste para mover. Use dois dedos para aproximar."}</p></div>
      </div>
      <div className="lg-aj-zoom">
        <button type="button" aria-label="Afastar" disabled={seen.zoom <= seen.low + .001} onClick={() => step(1 / 1.15)}><Minus aria-hidden="true" /></button>
        <input type="range" aria-label="Zoom da foto" aria-valuetext={`${percent}%`} min={seen.low} max={seen.high} step="any" value={seen.zoom} style={{ "--v": `${(seen.zoom - seen.low) / (seen.high - seen.low) * 100}%` } as React.CSSProperties} onChange={event => { edit.zoom(Number(event.target.value)); stir(); }} />
        <button type="button" aria-label="Aproximar" disabled={seen.zoom >= seen.high - .001} onClick={() => step(1.15)}><Plus aria-hidden="true" /></button>
      </div>
      <div className="lg-aj-op">
        <button type="button" onClick={() => { edit.auto(); stir(); }}><Crosshair aria-hidden="true" />Centralizar</button>
        <button type="button" disabled={opening} onClick={onOther}><ImagePlus aria-hidden="true" />{opening ? "Abrindo…" : "Outra foto"}</button>
      </div>
      <div className="lg-aj-bt">
        <button type="button" onClick={onCancel}>Cancelar</button>
        <button type="button" className="lg-go" disabled={opening} onClick={onApply} data-testid="photo-adjust-apply"><Check aria-hidden="true" />{fresh ? "Aplicar foto" : "Aplicar"}</button>
      </div>
    </div>
  </div>;
}
