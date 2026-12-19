import { CachedImage } from "./common/CachedImage";
import React from "react";
import { ImagePlus, Move } from "lucide-react";

// O banner legado mantém 13:10; a nova capa usa 8:3; a foto de perfil é quadrada. A prévia mede a largura
// real disponível para o gesto e o bitmap exportado usarem o mesmo recorte.
const EXPORT_SCALE = 4;
const MAX_EXPORT_WIDTH = 2048;
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;

export type BannerPhotoCropHandle = {
  /** Gera a imagem com o enquadramento atual. Chamado pelo botão Salvar da tela que contém o recorte. */
  exportFile: () => Promise<File>;
};

type Point = { x: number; y: number };

/** Mantém a imagem cobrindo a janela: o deslocamento nunca passa do que sobra de cada lado. */
export function clampCropOffset(offset: Point, limits: Point): Point {
  return {
    x: Math.max(-limits.x, Math.min(limits.x, offset.x)),
    y: Math.max(-limits.y, Math.min(limits.y, offset.y)),
  };
}

/**
 * Zoom ancorado em um ponto da janela (a barra usa o centro; a pinça, o ponto entre os dois dedos): o pedaço da imagem que
 * estava sob `focal` continua sob ele. `focal` e os deslocamentos são relativos ao centro da janela.
 */
export function zoomOffsetAround(offset: Point, focal: Point, fromZoom: number, toZoom: number): Point {
  const ratio = toZoom / fromZoom;
  return { x: focal.x - (focal.x - offset.x) * ratio, y: focal.y - (focal.y - offset.y) * ratio };
}

/**
 * Enquadramento da imagem: arrastar com um dedo, pinça com dois dedos (ou a roda do mouse) e a barra de zoom.
 * Não tem botões de confirmar/cancelar: quem usa o componente pede o resultado por `ref.exportFile()` ao salvar.
 */
export const BannerPhotoCrop = React.forwardRef<BannerPhotoCropHandle, {
  file: File;
  aspectRatio?: number;
  /** Largura máxima da janela (px); a foto de perfil quadrada não precisa ocupar a tela inteira. */
  maxWidth?: number;
  title?: string;
  /** Abre a escolha de outra imagem (substituir sem sair da tela). */
  onReplace?: () => void;
  disabled?: boolean;
  /** Texto do nome do arquivo gerado. */
  exportName?: string;
}>(function BannerPhotoCrop({ file, aspectRatio = 13 / 10, maxWidth, title, onReplace, disabled = false, exportName = "banner" }, ref) {
  const [url, setUrl] = React.useState("");
  const [size, setSize] = React.useState({ width: 1, height: 1 });
  const [zoom, setZoom] = React.useState(1);
  const [offset, setOffset] = React.useState<Point>({ x: 0, y: 0 });
  const [touched, setTouched] = React.useState(false);
  const [viewportWidth, setViewportWidth] = React.useState(390);
  const imageRef = React.useRef<HTMLImageElement>(null);
  const viewportRef = React.useRef<HTMLDivElement>(null);
  const pointers = React.useRef(new Map<number, Point>());
  const gesture = React.useRef<
    | { mode: "pan"; start: Point; origin: Point }
    | { mode: "pinch"; distance: number; mid: Point; zoom: number; offset: Point }
    | null
  >(null);

  const BANNER_WIDTH = viewportWidth;
  const BANNER_HEIGHT = viewportWidth / aspectRatio;

  React.useEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    const resize = () => setViewportWidth(element.getBoundingClientRect().width || 390);
    resize();
    if (typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(resize); observer.observe(element);
    return () => observer.disconnect();
  }, []);

  React.useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setTouched(false);
    pointers.current.clear(); gesture.current = null;
    return () => URL.revokeObjectURL(next);
  }, [file]);

  const baseScale = Math.max(BANNER_WIDTH / size.width, BANNER_HEIGHT / size.height);
  const limitsAt = React.useCallback((z: number): Point => ({
    x: Math.max(0, (size.width * baseScale * z - BANNER_WIDTH) / 2),
    y: Math.max(0, (size.height * baseScale * z - BANNER_HEIGHT) / 2),
  }), [size.width, size.height, baseScale, BANNER_WIDTH, BANNER_HEIGHT]);

  const displayedWidth = size.width * baseScale * zoom;
  const displayedHeight = size.height * baseScale * zoom;
  const { x, y } = clampCropOffset(offset, limitsAt(zoom));

  const clampZoom = (value: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value));
  const centerOf = () => {
    const rect = viewportRef.current?.getBoundingClientRect();
    return rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : { x: 0, y: 0 };
  };
  /** Aplica um novo zoom ancorado em `focal` (relativo ao centro da janela) e mantém a imagem cobrindo a janela. */
  const zoomTo = (next: number, focal: Point = { x: 0, y: 0 }, fromZoom = zoom, fromOffset: Point = { x, y }) => {
    const target = clampZoom(next);
    setZoom(target);
    setOffset(clampCropOffset(zoomOffsetAround(fromOffset, focal, fromZoom, target), limitsAt(target)));
  };

  // A roda do mouse aproxima/afasta (computador). O ouvinte nativo precisa não ser passivo para segurar a rolagem do formulário.
  const zoomRef = React.useRef({ zoom, x, y, zoomTo });
  zoomRef.current = { zoom, x, y, zoomTo };
  React.useEffect(() => {
    const element = viewportRef.current;
    if (!element || disabled) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const center = centerOf(), now = zoomRef.current;
      setTouched(true);
      now.zoomTo(now.zoom * Math.exp(-event.deltaY * 0.0015), { x: event.clientX - center.x, y: event.clientY - center.y }, now.zoom, { x: now.x, y: now.y });
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [disabled]);

  // Lê o estado mais recente pelo ref: o gesto recomeça a partir de onde a imagem está agora, sem salto.
  const beginGesture = () => {
    const list = [...pointers.current.values()], now = zoomRef.current;
    if (list.length >= 2) {
      const [a, b] = list;
      const center = centerOf();
      gesture.current = { mode: "pinch", distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), mid: { x: (a.x + b.x) / 2 - center.x, y: (a.y + b.y) / 2 - center.y }, zoom: now.zoom, offset: { x: now.x, y: now.y } };
    } else if (list.length === 1) {
      gesture.current = { mode: "pan", start: list[0], origin: { x: now.x, y: now.y } };
    } else gesture.current = null;
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* o navegador pode já ter solto o ponteiro */ }
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    setTouched(true);
    beginGesture();
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId) || !gesture.current) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const current = gesture.current;
    if (current.mode === "pan") {
      setOffset(clampCropOffset({ x: current.origin.x + event.clientX - current.start.x, y: current.origin.y + event.clientY - current.start.y }, limitsAt(zoom)));
      return;
    }
    const [a, b] = [...pointers.current.values()];
    if (!a || !b) return;
    const center = centerOf();
    const target = clampZoom(current.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / current.distance));
    const mid = { x: (a.x + b.x) / 2 - center.x, y: (a.y + b.y) / 2 - center.y };
    // O ponto da imagem que estava sob os dedos acompanha o movimento dos dedos enquanto o zoom muda.
    const anchored = zoomOffsetAround(current.offset, current.mid, current.zoom, target);
    setZoom(target);
    setOffset(clampCropOffset({ x: anchored.x + (mid.x - current.mid.x), y: anchored.y + (mid.y - current.mid.y) }, limitsAt(target)));
  };
  const onPointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
    // Um dedo sai da pinça: o outro continua arrastando a partir de onde está.
    beginGesture();
  };

  React.useImperativeHandle(ref, () => ({
    async exportFile() {
      const image = imageRef.current;
      if (!image?.naturalWidth || !image.naturalHeight) throw new Error("A imagem ainda está carregando. Tente novamente.");
      // A foto quadrada também ocupa a largura da tela no painel. O tamanho do
      // editor não limita a resolução do recorte e o zoom não cria pixels.
      const profile = exportName === "perfil";
      const scale = profile
        ? Math.min(image.naturalWidth / displayedWidth, image.naturalHeight / displayedHeight, 1600 / BANNER_WIDTH)
        : Math.min(EXPORT_SCALE, MAX_EXPORT_WIDTH / Math.max(1, BANNER_WIDTH));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(BANNER_WIDTH * scale));
      canvas.height = Math.max(1, Math.round(BANNER_HEIGHT * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Não foi possível preparar a imagem.");
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      // O canvas é a geometria CSS multiplicada pela escala: desenhar em coordenadas CSS depois de `scale` mantém o recorte
      // idêntico ao que a janela mostra.
      context.scale(canvas.width / BANNER_WIDTH, canvas.height / BANNER_HEIGHT);
      context.drawImage(image, (BANNER_WIDTH - displayedWidth) / 2 + x, (BANNER_HEIGHT - displayedHeight) / 2 + y, displayedWidth, displayedHeight);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", profile ? 0.95 : 0.92));
      if (!blob) throw new Error("Não foi possível preparar a imagem.");
      return new File([blob], `${exportName}-${Date.now()}.webp`, { type: "image/webp" });
    },
  }), [BANNER_WIDTH, BANNER_HEIGHT, displayedWidth, displayedHeight, x, y, exportName]);

  return <div className="space-y-2.5" aria-label="Enquadrar imagem do banner" data-testid="photo-crop">
    {title && <p className="text-[12.5px] font-bold text-slate-800 dark:text-nvu-text">{title}</p>}
    <div
      ref={viewportRef}
      data-testid="photo-crop-viewport"
      className="relative mx-auto w-full touch-none select-none overflow-hidden rounded-2xl bg-slate-900 ring-1 ring-sky-500/60"
      style={{ aspectRatio: `${BANNER_WIDTH} / ${BANNER_HEIGHT}`, maxWidth: maxWidth ? `${maxWidth}px` : undefined, cursor: disabled ? "default" : "grab" }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
    >
      {url && <CachedImage
        ref={imageRef}
        src={url}
        alt="Prévia do enquadramento"
        draggable={false}
        onLoad={(event) => setSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
        className="pointer-events-none absolute max-w-none select-none"
        style={{
          width: displayedWidth,
          height: displayedHeight,
          left: (BANNER_WIDTH - displayedWidth) / 2 + x,
          top: (BANNER_HEIGHT - displayedHeight) / 2 + y,
        }}
      />}
      {!touched && <span className="pointer-events-none absolute inset-x-0 bottom-2 mx-auto flex w-fit items-center gap-1.5 rounded-full bg-black/60 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur" aria-hidden="true">
        <Move size={13} />Arraste · pince com dois dedos
      </span>}
    </div>
    <label className="block text-[12px] font-semibold text-slate-700 dark:text-nvu-text-soft">Aproximar ou afastar
      <input type="range" min={MIN_ZOOM} max={MAX_ZOOM} step="0.01" value={zoom} disabled={disabled} onChange={(event) => { setTouched(true); zoomTo(Number(event.target.value)); }} className="mt-1 w-full accent-sky-600" aria-label="Aproximar ou afastar" />
    </label>
    {onReplace && <button type="button" onClick={onReplace} disabled={disabled}
      className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[12px] font-bold text-sky-700 transition hover:bg-sky-50 disabled:opacity-50 dark:text-sky-300 dark:hover:bg-white/10">
      <ImagePlus size={14} aria-hidden="true" />Trocar imagem
    </button>}
  </div>;
});
