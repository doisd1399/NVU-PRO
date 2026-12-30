/**
 * Enquadramento da foto do veículo no fundo do Trabalho atual: que ponto da foto fica no centro da área visível e quanto ela está
 * aproximada. A foto continua inteira (Ranking, perfil e Arena não mudam) e pode ser ajustada de novo sem perder qualidade.
 *
 * Cada formato de tela tem a própria área visível, então cada um guarda o seu ajuste: `v` em pé, `h` deitado, `d` computador.
 * Vai junto com a revisão da foto ("<revisão>~v0.42,0.5,1.3"): acompanha a foto em todos os aparelhos e uma foto nova começa sem ele.
 */
export type PhotoFrame = { x: number; y: number; z: number };
export type PhotoFormat = "v" | "h" | "d";
export type PhotoFrames = Partial<Record<PhotoFormat, PhotoFrame>>;

const MARK = "~", LIMIT = 9;
const round = (value: number) => Math.round(value * 1e4) / 1e4;
const valid = (frame: PhotoFrame | undefined): frame is PhotoFrame => Boolean(frame
  && [frame.x, frame.y, frame.z].every(Number.isFinite) && Math.abs(frame.x) <= LIMIT && Math.abs(frame.y) <= LIMIT && frame.z > 0 && frame.z <= LIMIT);

/** A revisão sem o enquadramento: identifica os bytes da foto. */
export const photoRevisionBase = (revision?: string | null) => String(revision || "").split(MARK)[0];

export function readPhotoFrames(revision?: string | null): PhotoFrames {
  const frames: PhotoFrames = {};
  for (const part of String(revision || "").split(MARK).slice(1)) {
    const format = part[0] as PhotoFormat, [x, y, z, ...rest] = part.slice(1).split(",").map(value => value.trim() ? Number(value) : NaN), frame = { x, y, z };
    if ((format === "v" || format === "h" || format === "d") && !rest.length && valid(frame)) frames[format] = frame;
  }
  return frames;
}

export function withPhotoFrames(revision: string, frames: PhotoFrames): string {
  const parts = (["v", "h", "d"] as const).flatMap(format => {
    const frame = frames[format];
    return valid(frame) ? [`${format}${round(frame.x)},${round(frame.y)},${round(frame.z)}`] : [];
  });
  return [photoRevisionBase(revision), ...parts].join(MARK);
}
