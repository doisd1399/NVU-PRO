import { PLATE } from "../../entry/layout";
import { PLACES } from "../../entry/serra/places";
import { EXTRA_SKY } from "../../entry/serra/size";

/**
 * A estrada da Serra do Mar na imagem da paisagem (com o céu a mais), calculada da mesma câmera da entrada: o acostamento onde pisca quem
 * está parado e as duas mãos. Cada ponto: [x, y, pontos por metro, visível], tudo em partes da imagem, de metro em metro.
 */
type Mode = "v" | "h";
export type LanePoint = [number, number, number, boolean];
/** Trecho à vista do acostamento, em metros: antes e depois dele o relevo ou a borda tapam. */
const SEEN: Record<Mode, { side: 1 | -1; from: number; to: number }> = { v: { side: 1, from: 79, to: 250 }, h: { side: -1, from: 40, to: 126 } };
const project = (mode: Mode, metre: number, across: number): LanePoint => {
  const { vp, x, z, y0 } = PLACES[mode], i = Math.min(x.length - 2, Math.max(1, metre - y0)), lean = (x[i + 1] - x[i - 1]) / 2, k = 1 / Math.hypot(1, lean), p = [x[i] + across * k, metre - across * lean * k, z[i] + .1];
  const on = (j: number) => vp[j] * p[0] + vp[4 + j] * p[1] + vp[8 + j] * p[2] + vp[12 + j], w = on(3), e = EXTRA_SKY[mode], { from, to } = SEEN[mode];
  return [on(0) / w * .5 + .5, (.5 - on(1) / w * .5 + e) / (1 + e), Math.hypot(vp[0], vp[4], vp[8]) / 2 / w, metre >= from && metre <= to];
};
export const FIRST = 20, LAST = 260;
const lane = (mode: Mode, across: number) => Array.from({ length: LAST - FIRST + 1 }, (_, i) => project(mode, FIRST + i, across * SEEN[mode].side));
const map = (mode: Mode) => ({ ratio: PLATE[mode].w / (PLATE[mode].h * (1 + EXTRA_SKY[mode])), horizon: (PLATE[mode].horizon + EXTRA_SKY[mode]) / (1 + EXTRA_SKY[mode]), /** onde a estrela mora em relação ao horizonte, em alturas da tela */ rise: mode === "v" ? .085 : .195, shoulder: lane(mode, 3.5), lane: lane(mode, 1.8) });
export const SCENE_MAP = { v: map("v"), h: map("h") };
