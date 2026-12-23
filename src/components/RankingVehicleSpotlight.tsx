import React, { useEffect, useRef, useState } from "react";
import type { PodiumPhoto } from "../hooks/useRankingVehiclePhotoPrefetch";
import { rankingCompanyDisplayName, rankingDisplayName } from "../lib/rankingDisplayName";
import { StableImage } from "./common/StableImage";
import { GamerCrown } from "./RankingGamerDecor";
import type { RankingPodiumItem } from "./RankingPremiumPodium";
import "./RankingVehicleSpotlight.css";

interface SpotlightProps {
  items: RankingPodiumItem[];
  photos?: ReadonlyMap<string, PodiumPhoto>;
  viewerId?: string;
  /** 1.0.716: "company" mostra a capa de cada empresa do pódio no lugar da foto do veículo. */
  assetType?: "driver" | "company";
  onOpen: (item: RankingPodiumItem, rank: number) => void;
}

// 1.0.715: o pódio fica 3,2 s (na abertura, entre veículos e entre voltas); cada veículo fica 3,2 s inteiro na tela,
// com uma transição suave de 0,9 s para entrar e para sair.
// OPENING conta a partir de quando o Ranking fica visível (não de quando a foto termina de carregar).
const OPENING = 3200;
const BETWEEN = 3200;
const LOOP = 3200;
const REVEAL = 900;
const HOLD = 3200;

type Frame = { phase: "podium" | "show" | "exit"; index: number };
const initial: Frame = { phase: "podium", index: -1 };

// The podium stays mounted as the layout anchor. No timeouts or network work per frame.
export function RankingVehicleSpotlight({ items, photos, viewerId, onOpen, assetType = "driver" }: SpotlightProps) {
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [ready, setReady] = useState<Record<number, { revision: string; ratio: number }>>({});
  const [frame, setFrame] = useState(initial);
  const active = frame.phase === "podium" ? -1 : frame.index;
  const leaving = frame.phase === "exit";
  const [paused, setPaused] = useState(false);
  const drivers = items.slice(0, 3);
  const available = drivers.map((item, i) => {
    const photo = photos?.get(item.id);
    return !!photo && photo.revision === ready[i]?.revision;
  });
  const playable = useRef(available);
  playable.current = available;
  const visibleSince = useRef(0);
  const cycled = useRef(false);

  useEffect(() => {
    const node = host.current!;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce), (forced-colors: active)");
    let inView = true;
    const sync = () => setVisible(inView && !document.hidden && !motion.matches);
    const observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      sync();
    });
    observer?.observe(node);
    motion.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    sync();
    return () => {
      observer?.disconnect();
      motion.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  // Uma classificação nova (outra conta ou outro pódio) volta a mostrar o pódio por OPENING;
  // fotos que só chegam depois, para o mesmo pódio, não reiniciam a espera.
  const podiumKey = JSON.stringify([viewerId || "", drivers.map((item) => item.id)]);
  useEffect(() => {
    if (!visible) return;
    visibleSince.current = performance.now();
    cycled.current = false;
  }, [visible, podiumKey]);

  const hasPhoto = available.some(Boolean);
  const showing = visible && !!available[active];
  useEffect(() => {
    if (!visible || !hasPhoto || (active >= 0 && !showing)) {
      setFrame(initial);
      setPaused(false);
      return;
    }
    if (paused) return;
    const delay = frame.phase === "show" ? REVEAL + HOLD
      : frame.phase === "exit" ? REVEAL
      : frame.index >= 0 ? BETWEEN
      : cycled.current ? LOOP
      // A foto que fica pronta depois da abertura entra na hora, sem somar outra espera.
      : Math.max(0, OPENING - (performance.now() - visibleSince.current));
    const timer = window.setTimeout(() => {
      if (frame.phase === "show") {
        setFrame({ phase: "exit", index: frame.index });
      } else if (frame.phase === "exit") {
        const more = playable.current.slice(frame.index + 1).some(Boolean);
        if (!more) cycled.current = true;
        setFrame(more ? { phase: "podium", index: frame.index } : initial);
      } else {
        const index = playable.current.findIndex((ok, i) => ok && i > frame.index);
        setFrame(index < 0 ? initial : { phase: "show", index });
      }
    }, delay);
    return () => window.clearTimeout(timer);
  }, [visible, hasPhoto, frame, active, showing, paused]);

  useEffect(() => {
    const podium = host.current?.previousElementSibling;
    if (!showing || !(podium instanceof HTMLElement)) return;
    podium.inert = true;
    return () => { podium.inert = false; };
  }, [showing]);

  return (
    <div ref={host} className="nvu-spotlight" data-showing={showing || undefined}>
      {visible && drivers.map((item, i) => {
        const photo = photos?.get(item.id);
        if (!photo) return null;
        const current = showing && i === active;
        const name = assetType === "company" ? rankingCompanyDisplayName(item.name) : rankingDisplayName(item.name);
        return (
          <div key={JSON.stringify([item.id, photo.revision])}
            className="nvu-spotlight-slide"
            data-phase={current ? (leaving ? "exit" : "show") : "waiting"}
            data-portrait={ready[i]?.ratio < 1.15 || undefined}
            aria-hidden={!current}>
            <div className="nvu-spotlight-frame">
            <img className="nvu-spotlight-vehicle" src={photo.src} alt="" decoding="async"
              onLoad={({ currentTarget: image }) => {
                const ratio = image.naturalWidth / image.naturalHeight;
                // Só entra na apresentação depois de decodificada: a cortina nunca espera a imagem no meio do quadro.
                const mark = () => setReady(old => ({ ...old, [i]: { revision: photo.revision, ratio } }));
                if (typeof image.decode === "function") image.decode().then(mark, mark);
                else mark();
              }}
              onError={() => setReady(old => {
                const copy = { ...old };
                delete copy[i];
                return copy;
              })} />
            {current && <>
              <button type="button" className="nvu-spotlight-toggle"
                aria-label={paused ? "Retomar apresentação" : "Pausar apresentação"}
                aria-pressed={paused} onClick={() => { if (!leaving) setPaused(value => !value); }} />
              {/* Só a colocação fica no canto superior esquerdo da foto; motorista e veículo continuam embaixo. */}
              <span className="nvu-spotlight-place" aria-hidden="true">{i === 0 && <GamerCrown />}{i + 1}º lugar</span>
              <button type="button" className="nvu-spotlight-driver"
                aria-label={`${i + 1}º lugar: ${item.name}, ${photo.name}. Ver perfil.`}
                onClick={() => onOpen(item, i + 1)}>
                <StableImage src={item.logo} persistentViewerId={viewerId} persistentAssetId={`${assetType}:${item.id}`}
                  alt="" wrapperClassName="nvu-spotlight-avatar" className={assetType === "company" ? "object-cover nvu-company-asset" : "object-cover"}
                  fallback={<span>{name.slice(0, 2)}</span>} />
                <span className="nvu-spotlight-caption">
                  <strong>{name}</strong>
                  <span>{photo.name}</span>
                </span>
              </button>
            </>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
