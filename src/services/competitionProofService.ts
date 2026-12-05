import { getBytes, ref, uploadBytes } from "firebase/storage";
import { storage } from "../lib/firebase";
import { convertFileToBase64, compressImage } from "../lib/utils";
import { competitionService } from "./competitionService";

const MAX_BYTES = 4_500_000;   // a regra do Storage aceita menos de 5 MB
const sha256Hex = async (bytes: Uint8Array): Promise<string> => {
  const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as BufferSource);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
};
/** Problema do arquivo escolhido como comprovante (vazio = pode enviar). Só imagem ou PDF. */
export function proofFileProblem(file: { type: string; size: number }): string {
  if (!(file.type.startsWith("image/") || file.type === "application/pdf")) return "Envie uma foto, captura de tela ou PDF do comprovante.";
  if (file.size <= 0) return "O arquivo está vazio.";
  if (file.type === "application/pdf" && file.size > MAX_BYTES) return "O PDF passa de 4,5 MB. Envie uma captura de tela do comprovante.";
  return "";
}
/** Foto grande vira JPEG de até 2000 px (legível e leve); PDF segue como está. */
async function prepare(file: File): Promise<{ bytes: Uint8Array; ext: "jpg" | "pdf"; contentType: string }> {
  if (file.type === "application/pdf") return { bytes: new Uint8Array(await file.arrayBuffer()), ext: "pdf", contentType: "application/pdf" };
  const source = await convertFileToBase64(file);
  for (const quality of [0.85, 0.75, 0.6]) {
    const jpeg = await compressImage(source, 2000, 2000, quality);
    const bytes = Uint8Array.from(atob(jpeg.slice(jpeg.indexOf(",") + 1)), ch => ch.charCodeAt(0));
    if (bytes.byteLength <= MAX_BYTES) return { bytes, ext: "jpg", contentType: "image/jpeg" };
  }
  throw new Error("Não foi possível reduzir a imagem o bastante. Envie outra captura.");
}
/**
 * Envia o comprovante do Pix para `competition_proofs/{uid}/{paymentId}.ext` (a regra do Storage só aceita a pasta do próprio usuário e o
 * pagamento em aberto dele) e avisa o servidor com o hash do arquivo. O servidor marca duplicidade e AVISA os gestores; nada é confirmado aqui.
 */
export async function sendPaymentProof(file: File, uid: string, paymentId: string, e2eId = ""): Promise<void> {
  const problem = proofFileProblem(file);
  if (problem) throw new Error(problem);
  if (!uid) throw new Error("Entre novamente para enviar o comprovante.");
  const { bytes, ext, contentType } = await prepare(file);
  const storagePath = `competition_proofs/${uid}/${paymentId}.${ext}`, objectRef = ref(storage, storagePath);
  const submit = async (data: Uint8Array) => competitionService.submitPaymentProof({ paymentId, storagePath, sha256: await sha256Hex(data), ...(e2eId.trim() ? { e2eId: e2eId.trim().slice(0, 64) } : {}) });
  try { await uploadBytes(objectRef, bytes, { contentType }); }
  catch (error) {
    // O arquivo já foi enviado numa tentativa anterior (a regra não permite sobrescrever): usa o que já está lá e só avisa o servidor de novo.
    let existing: Uint8Array | null = null;
    try { existing = new Uint8Array(await getBytes(objectRef, MAX_BYTES + 1)); } catch { existing = null; }
    if (!existing) throw error;
    await submit(existing); return;
  }
  await submit(bytes);
}
