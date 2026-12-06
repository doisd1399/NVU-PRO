import React, { useEffect, useMemo, useRef, useState } from "react";
import { db } from "../../lib/firebase";
import { readRemoteVehiclePhoto } from "../../services/vehiclePhotoRepository";
import type { Competition, Member } from "../../lib/competitions";
import type { CinematicScene } from "./arenaCinematicCatalog";
import { createCinematicEngine } from "./arenaCinematicEngine";

/**
 * Capa do desafio com as fotos REAIS dos veículos (as publicadas na Garagem de cada um).
 *  - Sala aguardando adversário: só o veículo de quem criou.
 *  - Adversário confirmado: a foto do desafiante e a do adversário se alternam a cada 5 s, com o mesmo crossfade e a mesma
 *    aproximação lenta da capa do início da Arena (`arenaCinematicEngine`). Para em segundo plano e fora da tela.
 * Sobre a foto fica o papel (Desafiante / Adversário) e o nome do veículo. Sem nenhuma foto publicada, a capa é a cena da prova
 * de sempre (`fallback`); quem não publicou foto aparece sobre a cena com "sem foto", para nunca dar a entender que é o veículo dele.
 */

export type PhotoSource = { userId: string; simulatorId: string; vehicleId: string };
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
  const owner = same?.photoOwnerId || m.uid, simulator = same?.simulatorId || confirmed?.simulatorId || simulatorId;
  return owner && simulator ? { userId: owner, simulatorId: simulator, vehicleId } : null;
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

/** Fotos publicadas de cada capa (null = sem foto). `null` no todo enquanto a consulta não termina. */
function useSlidePhotos(slides: VehicleSlide[], viewerId: string): (string | null)[] | null {
  const key = JSON.stringify(slides.map(s => s.source ? [s.source.userId, s.source.simulatorId, s.source.vehicleId, s.name] : null));
  const [state, setState] = useState<{ key: string; photos: (string | null)[] } | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.all(slides.map(s => s.source ? readRemoteVehiclePhoto(db, { ...s.source, vehicleName: s.name }, viewerId).catch(() => null) : Promise.resolve(null)))
      .then(photos => { if (live) setState({ key, photos: photos.map(url => url || null) }); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, viewerId]);
  return state && state.key === key ? state.photos : null;
}

type Shown = VehicleSlide & { src: string; real: boolean };

/** Duas camadas e o motor da capa do início: troca a cada 5 s. Só começa a carregar quando a capa chega perto da tela. */
function Rotator({ shown, fallback, onShow }: { shown: Shown[]; fallback: string; onShow: (index: number) => void }) {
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
  return <div className="arena-vcov-media" ref={root} data-ready="0" data-fallback="0" style={{ "--vcov-fallback": `url("${fallback}")` } as React.CSSProperties} aria-hidden="true">
    <img ref={a} className="arena-cine-layer" alt="" decoding="async" draggable={false} />
    <img ref={b} className="arena-cine-layer" alt="" decoding="async" draggable={false} />
  </div>;
}

function Single({ src, fallback }: { src: string; fallback: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return <img className="arena-vcov-single" src={failed ? fallback : src} alt="" loading="lazy" decoding="async" onError={() => { if (!failed) setFailed(true); }} />;
}

/** Capa com o título e a linha de apoio ABAIXO da imagem (como `Cover … below`): sobre a foto ficam só o papel e o nome do veículo. */
export function VehicleCover({ slides, fallback, viewerId, ratio = "2-1", tag, title, sub, onClick, testId = "vehicle-cover" }: {
  slides: VehicleSlide[]; /** cena da prova: capa sem nenhuma foto e fundo de quem não publicou foto */ fallback: string; viewerId: string;
  ratio?: "16-10" | "2-1"; tag?: string; title?: string; sub?: string; onClick?: () => void; testId?: string;
}) {
  const photos = useSlidePhotos(slides, viewerId), [index, setIndex] = useState(0);
  const shown: Shown[] = photos && photos.some(Boolean) ? slides.map((s, i) => ({ ...s, src: photos[i] || fallback, real: Boolean(photos[i]) })) : [];
  const current = shown[Math.min(index, shown.length - 1)];
  useEffect(() => setIndex(0), [shown.length]);
  const mode = !photos ? "loading" : !shown.length ? "scene" : shown.length === 1 ? "single" : "rotate";
  const media = mode === "loading" ? null : mode === "scene" ? <img className="arena-vcov-single" src={fallback} alt="" loading="lazy" decoding="async" />
    : mode === "single" ? <Single src={shown[0].src} fallback={fallback} />
    : <Rotator shown={shown} fallback={fallback} onShow={setIndex} />;
  const label = current ? <span className="arena-vcov-label" key={`${index}:${current.key}`} data-side={current.side} data-testid="vehicle-cover-label">
    <small>{current.role}{current.real ? "" : " · sem foto"}</small><b>{current.name}</b></span> : null;
  const dots = shown.length > 1 ? <span className="arena-vcov-dots" aria-hidden="true">{shown.map((s, i) => <i key={s.key} data-on={i === index ? "1" : "0"} />)}</span> : null;
  const body = <>{media}{current ? <span className="arena-vcov-shade" aria-hidden="true" /> : null}{label}{dots}{tag ? <span className="arena-cover-tag">{tag}</span> : null}</>;
  const vehicles = shown.length ? shown.map(s => `${s.role}: ${s.name}`).join("; ") : "";
  const attrs = { className: "arena-cover arena-vcov", "data-r": ratio, "data-plain": "1", "data-mode": mode, "data-count": shown.length, "data-testid": testId };
  return <div className="arena-cover-wrap">
    {onClick ? <button type="button" {...attrs} onClick={onClick} aria-label={vehicles ? `${title || "Desafio"}. ${vehicles}` : title}>{body}</button>
      : <div {...attrs} role={vehicles ? "img" : undefined} aria-label={vehicles || undefined}>{body}</div>}
    {title || sub ? <div className="arena-cover-cap">{title ? <strong>{title}</strong> : null}{sub ? <small>{sub}</small> : null}</div> : null}
  </div>;
}
