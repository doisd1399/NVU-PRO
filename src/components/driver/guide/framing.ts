import type { PhotoFrame } from "../../../lib/vehiclePhotoFrame";

/** Contas do enquadramento: a foto inteira (`box`) atrás da janela visível dela (`view`). Medidas [x, y, largura, altura]. */
export type Box = [number, number, number, number];
export const MAX_ZOOM = 4;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Altura em que a foto cobre a janela sem sobrar nada: é o zoom 1. */
const cover = (view: Box, aspect: number) => Math.max(view[3], view[2] / aspect);
/** Em pé dá para afastar até a foto caber inteira na largura: o alto e o pé que sobram continuam a cor da borda dela. */
export const minZoom = (view: Box, aspect: number, loose: boolean) => loose ? Math.min(1, view[2] / aspect / cover(view, aspect)) : 1;

/** Nunca sobra lado vazio: a foto cobre a janela; menor que ela (só em pé), fica inteira dentro dela. */
export function holdBox(view: Box, box: Box): Box {
  const axis = (start: number, room: number, at: number, size: number) => size >= room ? clamp(at, start + room - size, start) : clamp(at, start, start + room - size);
  return [axis(view[0], view[2], box[0], box[2]), axis(view[1], view[3], box[1], box[3]), box[2], box[3]];
}
export function frameBox(view: Box, aspect: number, frame: PhotoFrame, loose: boolean): Box {
  const h = cover(view, aspect) * clamp(frame.z, minZoom(view, aspect, loose), MAX_ZOOM), w = h * aspect;
  return holdBox(view, [view[0] + view[2] / 2 - frame.x * w, view[1] + view[3] / 2 - frame.y * h, w, h]);
}
export function boxFrame(view: Box, aspect: number, box: Box): PhotoFrame {
  return { x: (view[0] + view[2] / 2 - box[0]) / box[2], y: (view[1] + view[3] / 2 - box[1]) / box[3], z: box[3] / cover(view, aspect) };
}
/** Aproxima ou afasta em volta de um ponto: o pedaço da foto que está nele continua nele. */
export function zoomBox(view: Box, aspect: number, box: Box, zoom: number, at: [number, number], loose: boolean): Box {
  const h = cover(view, aspect) * clamp(zoom, minZoom(view, aspect, loose), MAX_ZOOM), k = h / box[3];
  return holdBox(view, [at[0] - (at[0] - box[0]) * k, at[1] - (at[1] - box[1]) * k, h * aspect, h]);
}
/** Sem ajuste da pessoa: a foto cobre a moldura do desenho, centrada na largura e um pouco abaixo do meio na altura. */
export function autoBox(view: Box, aspect: number): Box {
  const h = cover(view, aspect), w = h * aspect;
  return [view[0] - (w - view[2]) * .5, view[1] - (h - view[3]) * .58, w, h];
}
/** A parte da janela em que há foto: a faixa que se dissolve no ambiente em cima e embaixo. */
export function shownPart(view: Box, box: Box): Box {
  const top = Math.max(view[1], box[1]), end = Math.min(view[1] + view[3], box[1] + box[3]);
  return [view[0], top, view[2], Math.max(1, end - top)];
}
