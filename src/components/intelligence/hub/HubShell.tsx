import React, { useContext, useEffect, useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { switchPage } from "../../../lib/pageOpening";
import { ArrowLeft, Settings, Square, Volume2 } from "lucide-react";
import type { Transport } from "../../../../functions/src/intelligenceModel";
import { useDesktopLayout, useHorizontalLayout } from "../../../hooks/useLandscapeWorkspace";
import { GestaoThemeMarker, gxRoot } from "../../common/GestaoThemeMarker";
import { PageBack } from "../../common/BackStep";
import { NightSheets } from "../../common/nightSheets";
import { Vehicle3D } from "../../fleet/VehicleType";
import { WorkspacePageHiddenContext } from "../../common/workspacePageVisibility";
import { createScene, type Camera, type Light, type Scene, type StarState } from "../scene/engine";
import "../../../styles/NvuKit.css";
import "../Intelligence.css";
import "./Hub.css";

export const STAR_WORDS: Record<StarState, string> = { ok: "Monitorando", think: "Analisando", talk: "Falando", run: "Executando", warn: "Atenção necessária", done: "Concluído" };
export type HubTab<T extends string = string> = { id: T; label: string };
export type HubPin = { text: string; onClick: () => void } | null;
export type HubFrame = {
  /** de quem é este Intelligence */ role?: "Empresa" | "Motorista";
  tabs: HubTab[]; area: string; onArea: (id: string) => void; star: StarState; companyName: string; simulator: string;
  /** título da página; sem ele, o do NVU Intelligence */ title?: string; speaking: boolean; canListen: boolean; onListen?: () => void; onSettings?: () => void; /** folha aberta: a cena descansa */ covered?: boolean; /** página de dentro de uma área: motorista ou opções da missão */ onBack?: () => void;
};

/** Cabeçalho do app transparente sobre a cena enquanto o conteúdo não encosta nele; escuro depois (os ícones ficam sempre brancos). */
function useSceneHeader(root: React.RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const html = document.documentElement; let frame = 0;
    const update = () => {
      frame = 0; const next = window.scrollY > 14 ? "solid" : "top"; if (html.dataset.nvuIntel !== next) html.dataset.nvuIntel = next;
      const header = document.querySelector<HTMLElement>("header.nvu-native-header, header.nvu-admin-header"), h = header?.getBoundingClientRect().height || 0;
      root.current?.style.setProperty("--iw-head", `${Math.round(h)}px`);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    update(); window.addEventListener("scroll", schedule, { passive: true }); window.addEventListener("resize", schedule, { passive: true });
    return () => { window.removeEventListener("scroll", schedule); window.removeEventListener("resize", schedule); if (frame) cancelAnimationFrame(frame); delete html.dataset.nvuIntel; };
  }, [root]);
}

/** Sombra do celular em pé: o mesmo degradê aprovado, numa imagem de 2 × 256 pontos esticada pela placa de vídeo, em vez de uma tela inteira guardada. */
const SHADE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAEACAYAAACZCaebAAAASklEQVR42mPk5OZJY2BgYGBhYGD4SxbjD2Xah5qlTAxQMMoYZdCawQLFqAxm3FKjigerYuyRy0iyFIXaB5ulg9bkoRjOo24m1VIAOUok5Hgf4UMAAAAASUVORK5CYII=";

/**
 * Moldura do NVU Intelligence: a cena de fundo, a estrela, o título com o estado dela, o botão Ouvir e as áreas. O conteúdo é de cada página.
 * `detail`: etapa em tela cheia (criar missão, tipos dos veículos), com o próprio cabeçalho; a estrela sai de cena.
 */
export function HubShell({ frame, page, detail, busy, lights, pin, children }: {
  frame: HubFrame; page: string; detail: boolean; busy: boolean; lights: Light[]; pin?: HubPin; children: React.ReactNode;
}) {
  const lying = useHorizontalLayout(), desktop = useDesktopLayout(), hidden = useContext(WorkspacePageHiddenContext);
  const root = useRef<HTMLDivElement>(null), scene = useRef<Scene | null>(null), land = useRef<HTMLDivElement>(null), dark = useRef<HTMLElement>(null), road = useRef<HTMLCanvasElement>(null), star = useRef<HTMLCanvasElement>(null), pinRef = useRef<HTMLButtonElement>(null);
  useSceneHeader(root);
  const stop = useRef<(() => void) | undefined>(undefined);
  useLayoutEffect(() => () => stop.current?.(), []);
  const changeArea = (id: string) => {
    stop.current?.();
    if (id === frame.area && !frame.onBack) return frame.onArea(id);
    stop.current = switchPage(() => flushSync(() => frame.onArea(id)), id === "home", root.current?.querySelector(".iw-page") ?? null);
  };
  /** começo da coluna de cartões na tela larga: o aviso da estrada não passa para trás dela */
  const side = useRef(Infinity), place = useRef(() => {});
  place.current = () => {
    const at = root.current; if (!at || !scene.current) return;
    const nest = at.querySelector("[data-iw-nest]")?.getBoundingClientRect(), slot = at.querySelector("[data-iw-slot]")?.getBoundingClientRect(), up = desktop ? 0 : window.scrollY;
    const edge = at.querySelector(".iw-side")?.getBoundingClientRect().left; side.current = desktop && edge != null ? edge : Infinity;
    scene.current.place({ mode: desktop || lying ? "h" : "v", nest: nest ? { x: nest.x, y: nest.y + up, w: nest.width, h: nest.height } : null, slot: slot ? [slot.x + 22, slot.y + slot.height / 2] : null, edge });
  };
  useEffect(() => {
    if (typeof window.createImageBitmap !== "function") return;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches, coarse = matchMedia("(pointer: coarse)").matches;
    const made = createScene({ land: land.current!, dark: dark.current!, road: road.current!, star: star.current! }, { calm, coarse, onPin: (point) => {
      const el = pinRef.current; if (!el) return; const box = el.firstElementChild as HTMLElement | null, wide = box?.offsetWidth || 0;
      // A etiqueta escorrega para a esquerda quando a borda da tela (ou a coluna do lado) chega antes do fim dela; a haste segue no acostamento.
      const over = point ? Math.max(0, point[0] - 16 + wide - Math.min(window.innerWidth - 10, side.current - 8)) : 0, on = !!point && !!el.textContent && over < wide - 34; el.dataset.on = on ? "1" : "0"; if (!point || !on) return;
      el.style.transform = `translate3d(${(point[0] - over).toFixed(1)}px,${point[1].toFixed(1)}px,0)`; el.style.setProperty("--dx", `${over.toFixed(1)}px`);
    } });
    scene.current = made; place.current(); made.scroll(window.scrollY);
    const onScroll = () => made.scroll(window.scrollY);
    const watch = new ResizeObserver(() => place.current()); watch.observe(road.current!); if (root.current) watch.observe(root.current);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { watch.disconnect(); window.removeEventListener("scroll", onScroll); made.destroy(); scene.current = null; };
  }, []);
  /** motorista aberto a partir do início: a estrela sai do centro e a cena se aproxima */
  const at = frame.area === "home" && frame.onBack ? "follow" : frame.area;
  const camera: Camera = detail ? "detail" : at === "home" || at === "missions" || at === "follow" ? at : "activity";
  useEffect(() => { scene.current?.camera(camera); const id = requestAnimationFrame(() => place.current()); return () => cancelAnimationFrame(id); }, [camera, desktop, lying, busy, !!frame.onBack]);
  // A coluna de cartões se alarga quando a equipe chega: a cena e o aviso se ajustam a ela.
  useEffect(() => { const column = root.current?.querySelector(".iw-side"); if (!column) return; const watch = new ResizeObserver(() => place.current()); watch.observe(column); return () => watch.disconnect(); }, [camera, desktop]);
  useEffect(() => { scene.current?.state(frame.star); }, [frame.star]);
  useEffect(() => { scene.current?.pause(hidden || !!frame.covered, hidden); }, [hidden, frame.covered]);
  const signature = lights.map((l) => l.id + (l.stopped ? "!" : "")).join();
  useEffect(() => { scene.current?.lights(lights); }, [signature]);   // eslint-disable-line react-hooks/exhaustive-deps

  const word = STAR_WORDS[frame.star];
  const tools = frame.onListen && <div className="iw-tools"><button type="button" className="nk-icon" aria-label={frame.speaking ? "Parar áudio" : "Ouvir o resumo"} aria-pressed={frame.speaking} disabled={!frame.canListen} onClick={frame.onListen}>{frame.speaking ? <Square size={18} /> : <Volume2 size={21} />}</button>
    <button type="button" className="nk-icon" aria-label="Ajustes do NVU Intelligence" onClick={frame.onSettings}><Settings size={21} /></button></div>;
  const title = <>{frame.onBack && <button type="button" className="nk-icon nvu-page-back iw-back" aria-label="Voltar" onClick={frame.onBack}><ArrowLeft size={22} /></button>}<i className="iw-slot" data-iw-slot="" /><div className="iw-name">{frame.title ? <h1>{frame.title}</h1> : <h1 aria-label="NVU Intelligence"><span className="iw-brand">NVU </span>Intelligence</h1>}<p><span aria-live="polite">{word}</span>{frame.role && !frame.onBack && <small>{frame.role}</small>}</p></div></>;
  return <div ref={root} className="nvu-central-page nvu-b2p nvu-ni nvu-iw nk" data-gx-root={gxRoot(!lying)} data-ni-page={page} data-area={detail ? "detail" : at} data-star={frame.star} aria-busy={busy}>
    <GestaoThemeMarker />{frame.onBack && !detail && <PageBack onBack={frame.onBack} />}
    <div className="iw-scene" aria-hidden="true"><div className="iw-land" ref={land}><img alt="" /></div>{desktop ? <i className="iw-shade" /> : <img className="iw-shade" alt="" src={SHADE} />}<i className="iw-dark" ref={dark} /><canvas ref={road} /></div>
    <div className="iw-star" aria-hidden="true" data-layer="back"><canvas ref={star} /></div>
    <button type="button" className="iw-pin" ref={pinRef} data-on="0" tabIndex={-1} onClick={pin?.onClick}>{pin ? <span>{pin.text}</span> : null}</button>
    {!detail && (desktop
      ? <header className="nvu-central-intro nvu-workspace-page-heading iw-heading"><div className="nvu-workspace-page-title">{title}</div>
          <div className="nvu-central-company-row b2p-company-row"><div className="nvu-central-company-name"><h2 title={frame.companyName}>{frame.companyName}</h2></div>{frame.simulator ? <span className="nvu-central-simulator"><span>{frame.simulator}</span></span> : null}{tools}</div></header>
      : null)}
    {!detail && <div className="iw-top">{!desktop && <header className="iw-bar">{title}{tools}</header>}
      {frame.tabs.length > 0 && <nav className="iw-tabs" aria-label="Áreas do NVU Intelligence">{frame.tabs.map((t) => <button key={t.id} type="button" aria-current={t.id === frame.area ? "page" : undefined} onClick={() => changeArea(t.id)}>{t.label}</button>)}</nav>}</div>}
    <NightSheets.Provider value={true}><div className="nvu-central-stack">{children}</div></NightSheets.Provider>
  </div>;
}

/** Título do início: já está na tela quando a página abre; as palavras só sobem quando ele muda depois disso. */
export function Headline({ text }: { text: string }) {
  const last = useRef(text), opened = useRef(performance.now()), late = useRef(false); if (text !== last.current) { last.current = text; late.current = performance.now() - opened.current > 1500; }
  return <h2 className="iw-h" key={text} data-first={late.current ? undefined : ""} aria-label={text}>{text.split(" ").map((word, i) => <span key={i} aria-hidden="true" style={{ "--i": i } as React.CSSProperties}><i>{word}</i></span>)}</h2>;
}
/** A mesma onda sonora da página do assistente: acende enquanto a voz do app toca. */
const WAVE = [10, 18, 12, 26, 38, 22, 30, 46, 34, 52, 40, 28, 48, 36, 52, 30, 42, 24, 36, 20, 28, 14, 20, 10];
export function VoiceWave({ text, onStop }: { text: string; onStop: () => void }) {
  return <div className="iw-voice nvu-assistant-bar" data-speaking="true" role="status"><div className="nvu-assistant-wave" aria-hidden="true">{WAVE.map((height, i) => <i key={i} style={{ height: height * .62, animationDelay: `${(i % 7) * -130}ms` }} />)}</div>
    <p>{text}</p><button type="button" className="nk-link" onClick={onStop}>Parar</button></div>;
}
/** O veículo da operação; sem tipo conhecido, nada. */
export const Vehicle = ({ kind, scale }: { kind?: Transport; scale?: number }) => (kind ? <Vehicle3D type={kind} scale={scale} /> : null);
