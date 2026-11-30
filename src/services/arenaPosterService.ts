import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { storage } from "../lib/firebase";
import { convertFileToBase64, compressImage } from "../lib/utils";
import { posterFileProblem } from "../lib/arenaEvent";

const MAX_UPLOAD_BYTES = 1_900_000;   // a regra do Storage aceita menos de 2 MB
/** Cartaz em retrato: cabe em 1280 × 1600 e vira JPEG leve. Reduz a qualidade até caber no limite. */
async function preparePoster(file: File): Promise<Uint8Array> {
  const source = await convertFileToBase64(file);
  for (const quality of [0.86, 0.76, 0.66, 0.56]) {
    const jpeg = await compressImage(source, 1280, 1600, quality);
    const bytes = Uint8Array.from(atob(jpeg.slice(jpeg.indexOf(",") + 1)), ch => ch.charCodeAt(0));
    if (bytes.byteLength <= MAX_UPLOAD_BYTES) return bytes;
  }
  throw new Error("Não foi possível reduzir a imagem o bastante. Escolha outra imagem.");
}

/** Painel Sênior: envia o cartaz do evento para `arena-posters/{uid}/…` (nome novo a cada envio) e devolve o endereço público. */
export async function uploadArenaPoster(file: File, uid: string): Promise<string> {
  const problem = posterFileProblem(file);
  if (problem) throw new Error(problem);
  if (!uid) throw new Error("Entre novamente para enviar o cartaz.");
  const bytes = await preparePoster(file);
  const objectRef = ref(storage, `arena-posters/${uid}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.jpg`);
  await uploadBytes(objectRef, bytes, { contentType: "image/jpeg", cacheControl: "public, max-age=86400" });
  return getDownloadURL(objectRef);
}
