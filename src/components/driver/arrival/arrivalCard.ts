import { Capacitor, registerPlugin } from "@capacitor/core";
import { cacheDisplayImage, displayImageViewer } from "../../../services/displayImageStore";
import { isWindowsDesktop } from "../../../lib/windowsAutomation";
import type { PhotoFrame } from "../../../lib/vehiclePhotoFrame";
import { frameBox } from "../guide/framing";

/** O cartão que a pessoa compartilha: uma imagem com a foto do veículo e o resultado da operação. */
export type ArrivalCard = {
  square: boolean; late: boolean; title: string; name: string; vehicle: string; person: string; money: string;
  trips: number; duration: string; segments: boolean[]; photo: HTMLImageElement | null; frame: PhotoFrame | null; star: CanvasImageSource | null;
};
const NEWS = "Saira NVU", UI = "Urbanist";
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);

export async function loadCardPhoto(source: string): Promise<HTMLImageElement | null> {
  const url = await cacheDisplayImage(displayImageViewer(), source).catch(() => "") || source, image = new Image();
  if (/^https?:/i.test(url)) image.crossOrigin = "anonymous";
  image.src = url;
  return image.decode().then(() => image, () => null);
}
/** A estrela em imagem na cor do resultado: laranja fora do prazo, com a mesma conta da cena. */
export async function loadStar(source: string, late: boolean): Promise<HTMLCanvasElement | null> {
  const image = new Image(); image.src = source;
  if (!await image.decode().then(() => true, () => false)) return null;
  const canvas = document.createElement("canvas"); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
  const g = canvas.getContext("2d")!; g.drawImage(image, 0, 0);
  if (!late) return canvas;
  const data = g.getImageData(0, 0, canvas.width, canvas.height), p = data.data;
  for (let n = 0; n < p.length; n += 4) {
    const r = (p[n] / 255) ** 2, a = (p[n + 1] / 255) ** 2, b = (p[n + 2] / 255) ** 2;
    p[n] = Math.sqrt(Math.max(a, b)) * 255; p[n + 1] = Math.sqrt(r + ((a + b) / 2 - r) * .3) * 255; p[n + 2] = Math.sqrt(r * .8) * 255;
  }
  g.putImageData(data, 0, 0);
  return canvas;
}

export async function paintCard(canvas: HTMLCanvasElement, card: ArrivalCard) {
  await Promise.all([`italic 800 100px "${NEWS}"`, `600 40px ${UI}`, `800 40px ${UI}`].map(font => document.fonts.load(font))).catch(() => { /* a letra do aparelho serve */ });
  const q = card.square, W = canvas.width = 1080, H = canvas.height = q ? 1080 : 1920, g = canvas.getContext("2d")!, x = 72;
  g.fillStyle = "#0d1011"; g.fillRect(0, 0, W, H);
  const fh = q ? 640 : 860, fy = q ? 0 : 190;
  if (card.photo) {
    // Foto larga, com o alto e o pé dissolvidos no fundo; o enquadramento escolhido pela pessoa vale aqui também.
    const r = card.photo.naturalWidth / card.photo.naturalHeight, own = card.frame ? frameBox([0, fy, W, fh], r, card.frame, false) : null, fw = Math.max(W, fh * r);
    const [px, py, pw, ph] = own || [r > 1.3 ? Math.min(0, Math.max(W - fw, W / 2 - fw * .62)) : (W - fw) / 2, fy + (fh - fw / r) / 2, fw, fw / r];
    g.save(); g.beginPath(); g.rect(0, fy, W, fh); g.clip(); g.drawImage(card.photo, px, py, pw, ph); g.fillStyle = "rgba(0,0,0,.1)"; g.fillRect(0, fy, W, fh); g.restore();
  }
  const fade = (y0: number, y1: number, a: number, b: number) => {
    const l = g.createLinearGradient(0, y0, 0, y1);
    for (let n = 0; n <= 8; n++) l.addColorStop(n / 8, `rgba(13,16,17,${lerp(a, b, smooth(n / 8))})`);
    g.fillStyle = l; g.fillRect(0, y0 - 1, W, y1 - y0 + 2);
  };
  fade(fy, fy + (q ? 200 : 330), q ? .85 : 1, 0); fade(fy + fh - (q ? 360 : 380), fy + fh, 0, 1);
  const news = (size: number) => { g.font = `italic 800 ${size}px "${NEWS}", sans-serif`; if ("fontStretch" in g) g.fontStretch = "condensed"; };
  const ui = (weight: number, size: number) => { g.font = `${weight} ${size}px ${UI}, sans-serif`; if ("fontStretch" in g) g.fontStretch = "normal"; };
  /** Texto comprido diminui até caber; se nem assim, termina em reticências. */
  const write = (text: string, at: number, y: number, room: number, face: (size: number) => void, size: number) => {
    face(size); let s = size;
    while (s > size * .5 && g.measureText(text).width > room) face(--s);
    let shown = text; while (shown.length > 1 && g.measureText(shown).width > room) shown = `${shown.replace(/…$/, "").slice(0, -1)}…`;
    g.fillText(shown, at, y);
    return g.measureText(shown).width;
  };
  g.textBaseline = "alphabetic"; g.fillStyle = "#eef2f2"; news(76); g.fillText("NVU", x, q ? 122 : 172);
  if (card.person) { g.textAlign = "right"; write(card.person, W - x, q ? 116 : 164, 640, size => ui(700, size), 38); g.textAlign = "left"; }
  let y = q ? 640 : 1070;
  const t = q ? 200 : 270, room = W - 2 * x;
  g.fillStyle = card.late ? "#ffa85c" : "#19e3dc"; write(card.title, x, y, room, size => ui(700, size), 42);
  g.fillStyle = "#fff"; y += q ? 136 : 186; write(card.name.toUpperCase(), x - 4, y, room - t + 20, news, q ? 150 : 200);
  if (card.star) g.drawImage(card.star, W - x - t + 30, y - t * .82, t, t);
  g.fillStyle = "#aab3b4"; y += q ? 58 : 74; write(card.vehicle, x, y, room, size => ui(600, size), 42);
  y += q ? 36 : 56;
  const n = card.segments.length, gap = Math.min(14, 90 / n), bw = (room - gap * (n - 1)) / n;
  card.segments.forEach((late, k) => { const bx = x + k * (bw + gap); g.fillStyle = late ? "#ffa85c" : "#19e3dc"; g.beginPath(); g.moveTo(bx + 9, y); g.lineTo(bx + bw + 9, y); g.lineTo(bx + bw, y + 20); g.lineTo(bx, y + 20); g.fill(); });
  y += q ? 112 : 190;
  const trips = `${card.trips} ${card.trips === 1 ? "viagem" : "viagens"}`;
  if (card.money) {
    if (!q) { ui(600, 42); g.fillStyle = "#aab3b4"; g.fillText("Ganhos no jogo", x, y - 62); y += 66; }
    g.fillStyle = "#b4d957"; write(card.money, x - 2, y, q ? 610 : room, news, q ? 92 : 140);
  }
  if (q) {
    ui(700, 38); g.fillStyle = "#eef2f2"; g.textAlign = card.money ? "right" : "left";
    g.fillText(trips, card.money ? W - x : x, y - 40); if (card.duration) g.fillText(card.duration, card.money ? W - x : x + 260, y + (card.money ? 8 : -40)); g.textAlign = "left";
  } else {
    y = card.money ? y + 130 : y - 20;
    [["Viagens", String(card.trips)], ...(card.duration ? [["Execução", card.duration]] : [])].forEach(([label, value], k) => {
      ui(600, 40); g.fillStyle = "#aab3b4"; g.fillText(label, x + k * 300, y); ui(800, 54); g.fillStyle = "#eef2f2"; g.fillText(value, x + k * 300, y + 62);
    });
  }
}

const NvuShare = registerPlugin<{ shareImage(input: { data: string; title: string }): Promise<void> }>("NvuShare");
/** No computador há dois caminhos, copiar e salvar; no celular, o menu de compartilhar do aparelho. */
export const cardDesktop = () => isWindowsDesktop() || !Capacitor.isNativePlatform() && !coarsePointer();
const coarsePointer = () => Boolean(window.matchMedia?.("(pointer: coarse)").matches);
const blobOf = (canvas: HTMLCanvasElement, type: string) => new Promise<Blob>((done, fail) => canvas.toBlob(blob => blob ? done(blob) : fail(new Error("CARD_IMAGE_FAILED")), type, .92));

/** Devolve o que dizer à pessoa; vazio quando o próprio menu do aparelho já responde. */
export async function shareCard(canvas: HTMLCanvasElement, title: string, how: "share" | "copy" | "save"): Promise<string> {
  const file = `${title.normalize("NFD").replace(/[^\w -]/g, "").trim().replace(/[\s-]+/g, "-") || "operacao"}.jpg`;
  if (isWindowsDesktop()) {
    const bridge = window.nvuWindows!;
    if (!bridge.copyImage || !bridge.saveImage) return "Atualize o NVU para Windows para usar esta imagem.";
    const image = canvas.toDataURL("image/jpeg", .92);
    if (how === "save") return await bridge.saveImage({ image, name: file }) ? "Imagem salva." : "";
    await bridge.copyImage(image);
    return "Imagem copiada. Cole no WhatsApp ou onde quiser.";
  }
  if (Capacitor.isNativePlatform()) {
    if (!Capacitor.isPluginAvailable("NvuShare")) return "Atualize o app para compartilhar a imagem.";
    await NvuShare.shareImage({ data: canvas.toDataURL("image/jpeg", .92).split(",")[1], title });
    return "";
  }
  if (how === "copy") {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blobOf(canvas, "image/png") })]);
    return "Imagem copiada. Cole no WhatsApp ou onde quiser.";
  }
  const blob = await blobOf(canvas, "image/jpeg"), shared = new File([blob], file, { type: "image/jpeg" });
  if (how === "share" && navigator.canShare?.({ files: [shared] })) {
    await navigator.share({ files: [shared], title }).catch(error => { if ((error as Error).name !== "AbortError") throw error; });
    return "";
  }
  const link = document.createElement("a"), url = URL.createObjectURL(blob);
  link.href = url; link.download = file; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return "Imagem salva.";
}
