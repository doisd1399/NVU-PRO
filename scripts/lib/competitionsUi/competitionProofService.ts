// Dublê do envio de comprovante para os testes de interface: não toca no Storage nem no OCR; registra a chamada e repete o aviso ao servidor (declareOrderPaid / submitPaymentProof).
import { competitionService } from "./competitionService";
export const proofFileProblem = (file: { type: string; size: number }): string => file.type.startsWith("image/") || file.type === "application/pdf" ? "" : "Envie uma foto, captura de tela ou PDF do comprovante.";
export const sendOrderProof = async (file: File, uid: string, orderId: string, e2eId = ""): Promise<{ autoApproved: boolean; reasons: string[] }> => {
  const result = await competitionService.declareOrderPaid(orderId, { storagePath: `competition_proofs/${uid}/${orderId}.jpg`, sha256: "f".repeat(64), ocrText: file.name.startsWith("lido") ? "texto lido" : "", ...(e2eId ? { e2eId } : {}) }) as { autoApproved?: boolean; reasons?: string[] } | undefined;
  return { autoApproved: result?.autoApproved === true, reasons: result?.reasons || [] };
};
export const sendPaymentProof = async (file: File, uid: string, paymentId: string, e2eId = ""): Promise<void> => {
  await competitionService.submitPaymentProof({ paymentId, storagePath: `competition_proofs/${uid}/${paymentId}.jpg`, sha256: "f".repeat(64), ...(e2eId ? { e2eId } : {}) });
};
