import type { RoadMode } from "./traffic";

/**
 * Imagem de abertura do tráfego: os mesmos veículos 3D, já na estrada, no instante em que a cena ao vivo começa. A página abre com
 * eles à vista e, quando a cena fica pronta, eles partem de onde estão. Feita por scripts/build-traffic-poster.mjs; mudar os
 * modelos, as faixas ou estes instantes pede imagens novas.
 *   start: segundo do trânsito;  box: lugar na paisagem (esquerda, alto, largura e altura, de 0 a 1).
 */
export const TRAFFIC_STILL: Record<RoadMode, { src: string; start: number; box: [number, number, number, number] }> = {
  v: { src: "/assets/traffic/trafego-v.webp", start: 14, box: [24 / 1080, 968 / 2280, 1056 / 1080, 1312 / 2280] },
  h: { src: "/assets/traffic/trafego-h.webp", start: 78, box: [956 / 2414, 700 / 1391, 1192 / 2414, 691 / 1391] },
};

/** Relógio do trânsito: parado na imagem de abertura até a cena aparecer, e daí sai devagar, como quem arranca. */
export function trafficClock() {
  let mode: RoadMode | "" = "", at = 0, moving = 0;
  return {
    now(next: RoadMode, dt: number, run: boolean) {
      if (next !== mode) { mode = next; at = TRAFFIC_STILL[next].start; moving = 0; }
      if (run) { moving = Math.min(1, moving + dt / .9); at += dt * moving; }
      return at;
    },
    /** A imagem de abertura voltou à tela. */
    reset() { mode = ""; },
  };
}
