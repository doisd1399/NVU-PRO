import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CINEMATIC_OVERLAY_QUERY, useHeaderOverlay } from "./ArenaCinematicHero";
import type { Competition, Member } from "../../lib/competitions";
import type { CinematicScene } from "./arenaCinematicCatalog";
import { createCinematicEngine } from "./arenaCinematicEngine";
import { useArenaPhotos, useSimulatorGuesses, type PhotoRef } from "./useArenaPhotos";
import baia from "../../assets/arena/baia-galpao.webp";

/**
 * Capa do desafio com as fotos REAIS dos veículos (as publicadas na Garagem de cada um).
 *  - Sala aguardando adversário: só o veículo de quem criou.
 *  - Adversário confirmado: a foto do desafiante e a do adversário se alternam a cada 5 s, com o mesmo crossfade e a mesma
 *    aproximação lenta da capa do início da Arena (`arenaCinematicEngine`). Para em segundo plano e fora da tela.
 * Sobre a foto fica o papel (Desafiante / Adversário) e o nome do veículo. Quem não tem foto aparece sobre uma baia neutra, sem caminhão
 * (nunca a cena de outro veículo, que parecia ser o dele), com "sem foto" no rótulo. As fotos vêm do cofre do aparelho: visita repetida
 * mostra na hora e sem conexão continua aparecendo (`services/arenaPhotoCache.ts`).
 */

export type PhotoSource = { userId: string; vehicleId: string; /** simulador da prova / do servidor: só uma pista (a foto é achada por dono + veículo) */ simulatorIds: string[] };
export type VehicleSlide = { key: string; role: string; name: string; side: "challenger" | "opponent"; source: PhotoSource | null };

/**
 * Onde está a foto do veículo de um participante: o veículo confirmado na presença ou, antes disso, o escolhido na Garagem. Desde a
 * 1.0.665 o servidor grava de quem é a foto e em qual simulador; nos desafios antigos vale o próprio participante e o simulador da prova
 * (sem leitura extra de perfil numa lista).
 */
export function memberPhotoSource(m: Member, simulatorId: string): PhotoSource | null {
  const confirmed = m.vehicle, chosen = m.preferredVehicle, vehicleId = confirmed?.vehicleId || chosen?.vehicleId || "";
  if (!vehicleId) return null;
  const same = chosen?.vehicleId === vehicleId ? chosen : null;
  const owner = same?.photoOwnerId || m.uid;
  return owner ? { userId: owner, vehicleId, simulatorIds: [same?.simulatorId || "", confirmed?.simulatorId || "", simulatorId].filter(Boolean) } : null;
}
const vehicleNameOf = (m: Member) => m.vehicle?.name || m.preferredVehicle?.name || "";

/** Quem aparece na capa: quem criou e quem já aceitou (convite pendente não entra), alternando os lados, até 4 fotos. */
export function challengeSlides(c: Competition): VehicleSlide[] {
  const members = Object.values(c.members).filter(m => m.uid === c.createdBy || m.response === "accepted");
  const creator = c.members[c.createdBy] || members[0];
  if (!creator) return [];
  const mine = (m: Member) => c.modality === "pairs" ? m.team === creator.team : c.modality === "companies" ? m.companyId === creator.companyId : m.uid === creator.uid;
  const left = members.filter(mine).sort((a, b) => Number(b.uid === creator.uid) - Number(a.uid === creator.uid)), right = members.filter(m => !mine(m));
  const order: { m: Member; challenger: boolean }[] = [];
  for (let i = 0; i < Math.max(left.length, right.length); i++) { if (left[i]) order.push({ m: left[i], challenger: true }); if (right[i]) order.push({ m: right[i], challenger: false }); }
  const roleOf = (m: Member, challenger: boolean) => c.modality === "pairs" ? (challenger ? "Dupla desafiante" : "Dupla adversária")
    : c.modality === "companies" && m.companyName ? m.companyName : challenger ? "Desafiante" : "Adversário";
  return order.filter(({ m }) => vehicleNameOf(m)).slice(0, 4).map(({ m, challenger }) => ({
    key: m.uid, role: roleOf(m, challenger), name: vehicleNameOf(m), side: challenger ? "challenger" : "opponent", source: memberPhotoSource(m, c.terms.simulatorId),
  }));
}

type Shown = VehicleSlide & { src: string; real: boolean };

/** Duas camadas e o motor da capa do início: troca a cada 5 s. Só começa a carregar quando a capa chega perto da tela. */
function Rotator({ shown, onShow }: { shown: Shown[]; onShow: (index: number) => void }) {
  const root = useRef<HTMLDivElement>(null), a = useRef<HTMLImageElement>(null), b = useRef<HTMLImageElement>(null), show = useRef(onShow);
  show.current = onShow;
  const srcKey = shown.map(s => s.src).join("\n");
  const scenes = useMemo<CinematicScene[]>(() => shown.map((s, i) => ({ id: `${i}:${s.key}`, src: s.src, focus: "50% 50%", motion: "center" })), [srcKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = root.current, layerA = a.current, layerB = b.current;
    if (!el || !layerA || !layerB) return;
    const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let engine: ReturnType<typeof createCinematicEngine> | null = null, offscreen = false;
    const begin = () => { if (!engine) engine = createCinematicEngine({ root: el, layers: [layerA, layerB], scenes, reducedMotion: reduced, onShow: index => show.current(index) }); };
    const sync = () => { if (!engine) return; if (document.hidden || offscreen) engine.pause(); else engine.resume(); };
    const io = typeof IntersectionObserver === "function" ? new IntersectionObserver(entries => {
      offscreen = !entries[0]?.isIntersecting;
      if (!offscreen) begin();
      sync();
    }, { rootMargin: "240px 0px" }) : null;
    if (io) io.observe(el); else begin();
    document.addEventListener("visibilitychange", sync);
    return () => { document.removeEventListener("visibilitychange", sync); io?.disconnect(); engine?.destroy(); };
  }, [scenes]);
  return <div className="arena-vcov-media" ref={root} data-ready="0" data-fallback="0" aria-hidden="true">
    <img ref={a} className="arena-cine-layer" alt="" decoding="async" draggable={false} />
    <img ref={b} className="arena-cine-layer" alt="" decoding="async" draggable={false} />
  </div>;
}

/** Uma foto só (parada). Se ela não abrir (arquivo apagado, sem rede e sem cópia), cai na baia neutra. */
function Single({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return <img className="arena-vcov-single" src={failed ? baia : src} alt="" loading="lazy" decoding="async" onError={() => { if (!failed) setFailed(true); }} />;
}

/** Estado comum da capa (cartão e topo da sala): fotos achadas, modo (carregando / baia / uma foto / alternando), rótulo e marcadores. */
function useCover(slides: VehicleSlide[]) {
  const guess = useSimulatorGuesses();
  const refs = slides.map((s): PhotoRef | null => s.source ? { userId: s.source.userId, vehicleId: s.source.vehicleId, simulatorIds: guess(...s.source.simulatorIds), name: s.name } : null);
  const { srcs, ready } = useArenaPhotos(refs), [index, setIndex] = useState(0);
  // enquanto as fotos carregam não aparece nada de "outro veículo": só o fundo neutro do cartão
  const shown: Shown[] = ready ? slides.map((s, i) => ({ ...s, src: srcs[i] || baia, real: Boolean(srcs[i]) })) : [];
  const anyReal = shown.some(s => s.real);
  const current = shown[Math.min(index, shown.length - 1)];
  useEffect(() => setIndex(0), [shown.length]);
  const mode = !ready ? "loading" : !slides.length ? "scene" : !anyReal ? "scene" : shown.length === 1 ? "single" : "rotate";
  const media = mode === "loading" ? null : mode === "scene" ? <img className="arena-vcov-single" src={baia} alt="" loading="lazy" decoding="async" />
    : mode === "single" ? <Single src={shown[0].src} />
    : <Rotator shown={shown} onShow={setIndex} />;
  // sem nenhuma foto, o rótulo mostra o veículo de quem criou (sobre a baia) para a capa ainda dizer quem é quem
  const label = mode === "scene" ? shown[0] : current;
  const labelNode = label && ready ? <span className="arena-vcov-label" key={`${index}:${label.key}`} data-side={label.side} data-testid="vehicle-cover-label">
    <small>{label.role}{label.real ? "" : " · sem foto"}</small><b>{label.name}</b></span> : null;
  const dots = mode === "rotate" ? <span className="arena-vcov-dots" aria-hidden="true">{shown.map((s, i) => <i key={s.key} data-on={i === index ? "1" : "0"} />)}</span> : null;
  const vehicles = shown.length ? shown.map(s => `${s.role}: ${s.name}`).join("; ") : "";
  return { mode, shown, media, labelNode, dots, vehicles, label: ready ? label : undefined, index };
}

/** Capa com o título e a linha de apoio ABAIXO da imagem (como `Cover … below`): sobre a foto ficam só o papel e o nome do veículo. */
export function VehicleCover({ slides, viewerId: _viewerId, ratio = "2-1", tag, title, sub, onClick, testId = "vehicle-cover" }: {
  slides: VehicleSlide[]; viewerId?: string; ratio?: "16-10" | "2-1"; tag?: string; title?: string; sub?: string; onClick?: () => void; testId?: string;
}) {
  const { mode, shown, media, labelNode, dots, vehicles } = useCover(slides);
  const body = <>{media}{labelNode ? <span className="arena-vcov-shade" aria-hidden="true" /> : null}{labelNode}{dots}{tag ? <span className="arena-cover-tag">{tag}</span> : null}</>;
  const attrs = { className: "arena-cover arena-vcov", "data-r": ratio, "data-plain": "1", "data-mode": mode, "data-count": shown.length, "data-testid": testId };
  return <div className="arena-cover-wrap">
    {onClick ? <button type="button" {...attrs} onClick={onClick} aria-label={vehicles ? `${title || "Desafio"}. ${vehicles}` : title}>{body}</button>
      : <div {...attrs} role={vehicles ? "img" : undefined} aria-label={vehicles || undefined}>{body}</div>}
    {title || sub ? <div className="arena-cover-cap">{title ? <strong>{title}</strong> : null}{sub ? <small>{sub}</small> : null}</div> : null}
  </div>;
}

/** Proporção da primeira foto real (largura ÷ altura), para a capa do topo mostrar a foto INTEIRA. Sem foto: 16:9. */
function useNaturalRatio(src: string): number {
  const [ratio, setRatio] = useState(16 / 9);
  useEffect(() => {
    if (!src || typeof Image === "undefined") return;
    let alive = true;
    const img = new Image();
    img.onload = () => { if (alive && img.naturalWidth > 0 && img.naturalHeight > 0) setRatio(Math.min(2.6, Math.max(1.1, img.naturalWidth / img.naturalHeight))); };
    img.src = src;
    return () => { alive = false; };
  }, [src]);
  return ratio;
}

/**
 * Topo da sala do desafio: a foto do veículo de PONTA A PONTA e POR TRÁS do cabeçalho do app (que fica transparente, com ícones brancos,
 * como no início da Arena e no perfil competitivo); ao rolar para baixo da foto o cabeçalho volta a ser sólido. A altura segue a proporção
 * da foto, para ela aparecer inteira como na Garagem. Nada além do papel e do nome do veículo fica sobre a imagem: o botão de voltar (a barra
 * "← Desafio" do ArenaShell), o título e a linha de apoio ficam na página, logo abaixo da foto.
 */
export function VehicleHero({ slides, title, testId = "room-cover" }: {
  slides: VehicleSlide[]; /** só para a leitura de tela: o título visível fica logo abaixo da foto, na página */ title?: string; testId?: string;
}) {
  const { mode, shown, media, label, index, vehicles } = useCover(slides);
  // Pista NVU (1.0.670): o papel e o veículo numa placa compacta no canto (troca junto com a foto), as faixas à direita marcam qual foto
  // está na tela (paradas em sequência quando há uma só) e o trilho turquesa/âmbar fecha a base da foto.
  const plate = label ? <span className="pn-plate" key={`${index}:${label.key}`} data-side={label.side} data-testid="vehicle-cover-label"><i className="pn-plate-sh" aria-hidden="true" />
    <span className="pn-tag">{label.role}{label.real ? "" : " · sem foto"}</span><b>{label.name}</b></span> : null;
  const rotating = mode === "rotate", bars = mode === "loading" ? null : <span className="pn-bars" data-chase={rotating ? "0" : "1"} aria-hidden="true">{(rotating ? shown.map(s => s.key) : ["a", "b", "c"]).map((key, i) => <i key={key} data-on={rotating && i === index ? "1" : "0"} />)}</span>;
  const rootRef = useRef<HTMLElement>(null), ratio = useNaturalRatio(shown.find(s => s.real)?.src || "");
  useHeaderOverlay(rootRef, true);
  // distância do topo da tela até a base do cabeçalho (só no celular, onde a foto passa por trás dele)
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || typeof window === "undefined") return;
    const mq = typeof window.matchMedia === "function" ? window.matchMedia(CINEMATIC_OVERLAY_QUERY) : null;
    const measure = () => {
      const header = document.querySelector<HTMLElement>(".nvu-native-header, .nvu-admin-header");
      const top = mq?.matches && header ? Math.round(header.getBoundingClientRect().bottom) : 0;
      root.style.setProperty("--pb-top", `${Math.max(0, top)}px`);
    };
    measure();
    window.addEventListener("resize", measure, { passive: true });
    mq?.addEventListener?.("change", measure);
    return () => { window.removeEventListener("resize", measure); mq?.removeEventListener?.("change", measure); };
  }, []);
  return <section className="arena-vhero arena-vcov" ref={rootRef} style={{ "--vh-r": ratio.toFixed(4) } as React.CSSProperties} data-mode={mode} data-count={shown.length} data-testid={testId}
    aria-label={vehicles ? `${title || "Desafio"}. ${vehicles}` : title || "Desafio"}>
      {media}
      <span className="arena-vhero-shade" aria-hidden="true" />
      {plate}{bars}<span className="pn-rail" aria-hidden="true" />
    </section>;
}
