import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTheme } from "../../hooks/useTheme";
import { entryFrame, type EntryFrame, type EntryView } from "./layout";
import { enterWorld, type EntryWorld } from "./world";
import "./entry.css";

type Safe = { top: number; bottom: number; left: number; right: number };
type Place = { frame: EntryFrame; safe: Safe };
const measure = (host: HTMLElement | null, probe: HTMLElement | null): Place => {
  const frame = entryFrame(host?.clientWidth || window.innerWidth, host?.clientHeight || window.innerHeight), s = probe && getComputedStyle(probe);
  const px = (value?: string) => (parseFloat(value || "0") || 0) / frame.z;
  return { frame, safe: { top: px(s?.paddingTop), bottom: px(s?.paddingBottom), left: px(s?.paddingLeft), right: px(s?.paddingRight) } };
};

/** Quadro das telas de entrada: o ambiente vivo atrás e a tela, em HTML, na frente. */
export function EntryStage({ view, children, onPlace }: {
  view: EntryView; onPlace?: (place: Place) => void;
  children: React.ReactNode;
}) {
  const { theme } = useTheme();
  const host = useRef<HTMLDivElement>(null), probe = useRef<HTMLDivElement>(null), slot = useRef<HTMLDivElement>(null), world = useRef<EntryWorld | null>(null);
  const [place, setPlace] = useState<Place>(() => measure(null, null)), latest = useRef(place), shown = useRef(view);
  shown.current = view;

  useLayoutEffect(() => {
    const read = () => {
      const next = measure(host.current, probe.current), key = (p: Place) => JSON.stringify(p);
      if (key(next) === key(latest.current)) return;
      latest.current = next; setPlace(next); world.current?.resize(next.frame);
    };
    read();
    world.current = enterWorld(slot.current!, latest.current.frame, shown.current);
    const watch = new ResizeObserver(read); watch.observe(host.current!);
    return () => { watch.disconnect(); world.current?.leave(); world.current = null; };
  }, []);
  useLayoutEffect(() => { onPlace?.(place); }, [place, onPlace]);

  const key = JSON.stringify(view), first = useRef(key);
  // Antes da pintura: a escolha de um perfil já parte para a cena mesmo que a página seguinte abra no mesmo instante.
  useLayoutEffect(() => { if (first.current !== key) { first.current = key; world.current?.show(shown.current); } }, [key]);
  const turns = view.options;
  const before = useRef(turns);
  useEffect(() => { if (turns && !before.current) world.current?.spin(.25); before.current = turns; }, [turns]);

  // Barra de status do Android: o alto da cena é escuro nos dois temas.
  const upright = place.frame.format === "v";
  useLayoutEffect(() => {
    const root = document.documentElement; root.dataset.nvuAcesso = upright ? "v" : "h";
    return () => { delete root.dataset.nvuAcesso; };
  }, [upright]);

  const { frame, safe } = place;
  const style = useMemo(() => ({ width: frame.w, height: frame.h, transform: frame.z === 1 ? undefined : `scale(${frame.z})`,
    "--st": `${safe.top}px`, "--sb": `${safe.bottom}px`, "--sl": `${safe.left}px`, "--sr": `${safe.right}px` }) as React.CSSProperties, [frame, safe]);
  const point = (event: React.PointerEvent): [number, number] => { const r = host.current!.getBoundingClientRect(); return [(event.clientX - r.left) / frame.z, (event.clientY - r.top) / frame.z - (event.pointerType === "touch" ? 40 : 0)]; };
  const held = useRef(false);
  const scenery = view.screen === "acesso" ? {
    onPointerDown: (event: React.PointerEvent) => { if ((event.target as HTMLElement).closest("button")) return; held.current = true; world.current?.touch(point(event)); try { host.current!.setPointerCapture(event.pointerId); } catch { /* ponteiro já solto */ } },
    onPointerMove: (event: React.PointerEvent) => { if (held.current) world.current?.touch(point(event)); },
    onPointerUp: () => { held.current = false; world.current?.touch(null); }, onPointerCancel: () => { held.current = false; world.current?.touch(null); },
  } : {};
  return <div ref={host} className={`en${theme === "dark" ? "" : " dia"}`} data-f={frame.format} data-tela={view.screen === "acesso" ? "acesso" : "perfis"} {...scenery}>
    <div ref={probe} className="en-margem" aria-hidden="true" />
    <div className="en-quadro" style={style}><div ref={slot} className="en-fundo" aria-hidden="true" /><div className="en-veu" aria-hidden="true" />{children}</div>
  </div>;
}
