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

/** Quadro das telas de entrada: a tela, em HTML, na frente do ambiente vivo, que é o mesmo nas duas páginas. */
export function EntryStage({ view, ready = true, children, onPlace }: {
  view: EntryView; /** `false`: ainda se decide que tela é esta; a primeira abertura espera */ ready?: boolean; onPlace?: (place: Place) => void;
  children: React.ReactNode;
}) {
  const { theme } = useTheme();
  const host = useRef<HTMLDivElement>(null), probe = useRef<HTMLDivElement>(null), world = useRef<EntryWorld | null>(null);
  const [place, setPlace] = useState<Place>(() => measure(null, null)), latest = useRef(place), shown = useRef(view);
  shown.current = view;

  useLayoutEffect(() => {
    const read = () => {
      const next = measure(host.current, probe.current), key = (p: Place) => JSON.stringify(p);
      if (key(next) === key(latest.current)) return;
      latest.current = next; setPlace(next); world.current?.resize(next.frame);
    };
    read();
    world.current = enterWorld(host.current!, latest.current.frame, shown.current, ready);
    const watch = new ResizeObserver(read); watch.observe(host.current!);
    return () => { watch.disconnect(); world.current?.leave(); world.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- o ambiente acompanha a vida da página; o resto chega pelos efeitos abaixo
  }, []);
  useLayoutEffect(() => { onPlace?.(place); }, [place, onPlace]);
  useLayoutEffect(() => { world.current?.settle(ready); }, [ready]);

  const key = JSON.stringify(view), first = useRef(key);
  useLayoutEffect(() => { if (first.current !== key) { first.current = key; world.current?.show(shown.current); } }, [key]);
  const turns = view.options, before = useRef(turns);
  useEffect(() => { if (turns && !before.current) world.current?.spin(); before.current = turns; }, [turns]);

  const { frame, safe } = place;
  const style = useMemo(() => ({ width: frame.w, height: frame.h, transform: frame.z === 1 ? undefined : `scale(${frame.z})`,
    "--st": `${safe.top}px`, "--sb": `${safe.bottom}px`, "--sl": `${safe.left}px`, "--sr": `${safe.right}px` }) as React.CSSProperties, [frame, safe]);
  const point = (event: React.PointerEvent): [number, number] => { const r = host.current!.getBoundingClientRect(); return [(event.clientX - r.left) / frame.z, (event.clientY - r.top) / frame.z - (event.pointerType === "touch" ? 40 : 0)]; };
  const held = useRef(false);
  const scenery = view.screen === "acesso" || view.screen === "login" ? {
    onPointerDown: (event: React.PointerEvent) => { if ((event.target as HTMLElement).closest("button")) return; held.current = true; world.current?.touch(point(event)); try { host.current!.setPointerCapture(event.pointerId); } catch { /* ponteiro já solto */ } },
    onPointerMove: (event: React.PointerEvent) => { if (held.current) world.current?.touch(point(event)); },
    onPointerUp: () => { if (held.current) { held.current = false; world.current?.touch(null); } }, onPointerCancel: () => { if (held.current) { held.current = false; world.current?.touch(null); } },
  } : {};
  return <div ref={host} className={`en${theme === "dark" ? "" : " dia"}`} data-f={frame.format} data-tela={view.screen} {...scenery}>
    <div ref={probe} className="en-margem" aria-hidden="true" />
    <div className="en-quadro" style={style}>{children}</div>
  </div>;
}
