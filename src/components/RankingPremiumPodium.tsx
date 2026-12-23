import React, { memo, useId } from "react";
import { StableImage } from "./common/StableImage";
import { GamerCrown, rankingMetal } from "./RankingGamerDecor";
import { rankingCompanyDisplayName, rankingDisplayName } from "../lib/rankingDisplayName";
import "./RankingPremiumPodium.css";
import "./RankingPodiumStage.css";
import { RankingVehicleSpotlight } from "./RankingVehicleSpotlight";
import type { PodiumPhoto } from "../hooks/useRankingVehiclePhotoPrefetch";

export interface RankingPodiumItem {
  id: string;
  name: string;
  logo?: string;
  trips: number;
  [key: string]: unknown;
}
interface RankingPremiumPodiumProps {
  items: RankingPodiumItem[];
  photos?: ReadonlyMap<string, PodiumPhoto>;
  scopeKey?: string;
  suspended?: boolean;
  viewerId?: string;
  assetType: "driver" | "company";
  formatCurrency: (item: RankingPodiumItem) => string;
  onOpen: (item: RankingPodiumItem, rank: number) => void;
}
// Decodifica o fundo do pódio junto com o módulo do Ranking: ele aparece pronto, sem surgir depois das molduras.
if (typeof Image !== "undefined") {
  const dark = document.documentElement.classList.contains("dark");
  for (const src of dark ? ["/assets/ranking-podium/backdrop-dark.webp", "/assets/ranking-podium/wall-dark.webp"] : ["/assets/ranking-podium/backdrop-light.webp"]) {
    const image = new Image();
    image.decoding = "async";
    image.src = src;
  }
}
const slots = [
  { rank: 2, index: 1 },
  { rank: 1, index: 0 },
  { rank: 3, index: 2 },
] as const;

/** One sculpted silhouette for every place, including the raised number seat. */
function PodiumPlinth() {
  const id = useId().replace(/:/g, "");
  return <span className="nvu-podium-plinth" aria-hidden="true">
    <svg viewBox="0 0 200 100" preserveAspectRatio="none" focusable="false">
      <defs>
        <linearGradient id={`${id}-front`} x1="0" x2="1">
          <stop offset="0" stopColor="var(--podium-edge)" />
          <stop offset=".16" stopColor="var(--podium-front)" />
          <stop offset=".5" stopColor="var(--podium-center)" />
          <stop offset=".84" stopColor="var(--podium-front)" />
          <stop offset="1" stopColor="var(--podium-edge)" />
        </linearGradient>
        <linearGradient id={`${id}-deck`} x2="0" y2="1">
          <stop stopColor="var(--podium-deck)" />
          <stop offset="1" stopColor="var(--podium-edge)" />
        </linearGradient>
      </defs>
      {/* 1.0.714: a borda de cima do bloco segue a elipse da tampa (antes ficava abaixo dela nas laterais). */}
      <ellipse cx="100" cy="21" rx="99" ry="20" fill={`url(#${id}-deck)`} />
      <path className="nvu-podium-front" d="M1 21 L4 25.9 L8 28.4 L12 30.2 L17 31.9 L22 33.3 L28 34.7 L34 35.9 L40 36.9 L46 37.8 L52 38.5 C62 38.8 61 25 79 24 Q100 21 121 24 C139 25 138 38.8 148 38.5 L154 37.8 L160 36.9 L166 35.9 L172 34.7 L178 33.3 L183 31.9 L188 30.2 L192 28.4 L196 25.9 L199 21 L199 78 Q199 98 165 98 L35 98 Q1 98 1 78 Z" fill={`url(#${id}-front)`} />
      <path d="M1 21 L4 25.9 L8 28.4 L12 30.2 L17 31.9 L22 33.3 L28 34.7 L34 35.9 L40 36.9 L46 37.8 L52 38.5 C62 38.8 61 25 79 24 Q100 21 121 24 C139 25 138 38.8 148 38.5 L154 37.8 L160 36.9 L166 35.9 L172 34.7 L178 33.3 L183 31.9 L188 30.2 L192 28.4 L196 25.9 L199 21" fill="none" stroke="var(--podium-rim)" strokeWidth="1.2" />
    </svg>
  </span>;
}

/** Theme-aware sculpted bases and live participant images, with the original three positions. */
const RankingPremiumPodium = memo(function RankingPremiumPodium({
  items, viewerId, assetType, formatCurrency, onOpen, photos, scopeKey, suspended,
}: RankingPremiumPodiumProps) {
  return (
    // 1.0.716: motoristas e empresas usam a mesma cena do pódio (fundo, pedestais e apresentação de fotos).
    <div className="nvu-premium-podium" data-asset={assetType} data-podium-stage="" data-testid="ranking-premium-podium" role="group" aria-label="Pódio do ranking">
      <div className="nvu-podium-scene">
        <div className="nvu-podium-backdrop" aria-hidden="true"><i /><i /><i /></div>
        {slots.map(({ rank, index }) => {
          const item = items[index];
          const fullName = String(item?.name || "");
          const name = assetType === "company" ? rankingCompanyDisplayName(fullName) : rankingDisplayName(fullName);
          return (
            <div key={rank} className={`nvu-podium-slot nvu-podium-${rankingMetal(rank)} nvu-metal-${rankingMetal(rank)}`}>
              <button
                type="button"
                className="nvu-podium-participant"
                data-testid={`podium-place-${rank}`}
                data-participant-id={item?.id}
                disabled={!item}
                aria-label={item ? `${rank}º lugar: ${fullName}, ${formatCurrency(item)}, ${item.trips} viagens. Ver perfil.` : `${rank}º lugar: sem classificação`}
                onClick={() => item && onOpen(item, rank)}
              >
                <PodiumPlinth />
                {rank === 1 && item && <span className="nvu-podium-crown"><GamerCrown /></span>}
                {item ? <>
                  <span className="nvu-podium-portrait-shell">
                  <StableImage
                    src={item.logo}
                    persistentViewerId={viewerId}
                    persistentAssetId={`${assetType}:${item.id}`}
                    alt={fullName}
                    loading="eager"
                    decoding="async"
                    fetchPriority="high"
                    preload
                    hideFallbackWhenCached
                    hideFallbackWhileLoading
                    wrapperClassName="nvu-podium-photo"
                    className={assetType === "company" ? "object-cover nvu-company-asset" : "object-cover"}
                    fallback={<span className="nvu-podium-initials">{name.substring(0, 2).toUpperCase() || "NV"}</span>}
                  />
                  </span>
                  <span className="nvu-podium-place" aria-hidden="true">{rank}<sup>º</sup></span>
                  <span className="nvu-podium-name" title={fullName}>{name}</span>
                </> : <>
                  <span className="nvu-podium-portrait-shell"><span className="nvu-podium-photo nvu-podium-vacancy-photo" aria-hidden="true">—</span></span>
                  <span className="nvu-podium-place" aria-hidden="true">{rank}<sup>º</sup></span>
                  <span className="nvu-podium-name nvu-podium-vacancy">Sem classificação</span>
                </>}
              </button>
            </div>
          );
        })}
      </div>
      {!suspended && (
        <RankingVehicleSpotlight
          key={JSON.stringify([assetType, scopeKey, viewerId, ...items.slice(0, 3).map(item => [item.id, item.companyId])])}
          items={items} photos={photos} viewerId={viewerId} onOpen={onOpen} assetType={assetType}
        />
      )}
    </div>
  );
});
export default RankingPremiumPodium;
