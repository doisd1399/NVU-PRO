/**
 * Leitura do comprovante de Pix (texto lido por OCR no aparelho de quem pagou). Este módulo NÃO confia no aparelho: recebe só o texto e
 * refaz aqui todas as contas. O passe só é liberado sozinho quando TUDO confere; qualquer dúvida cai na conferência manual da NVU.
 *
 * O que precisa bater:
 *  - valor: o valor do pedido aparece no comprovante;
 *  - destinatário: o nome do titular (ou a chave inteira) da conta Pix da NVU aparece no comprovante;
 *  - código da transação (E2E, 32 caracteres) legível, com data/hora (UTC) dentro da janela do pedido: comprovante antigo não serve;
 *  - (fora daqui) o arquivo e o código da transação nunca foram usados em outro pagamento, e há um teto por valor e por dia.
 */

export type ReceiptReading = { amountsCents: number[]; e2eId: string; e2eAtMs: number };
export type ReceiptVerdict = { ok: boolean; amount: boolean; recipient: boolean; time: boolean; e2e: boolean; reasons: string[] };
export type ReceiptReceiver = { type: string; key: string; holder: string };

/** Teto de um passe liberado sozinho e quantos por pessoa em 24 h; acima disso a NVU confere. */
export const AUTO_MAX_CENTS = 30_000, AUTO_MAX_PER_DAY = 3;
/** Janela do horário do Pix (E2E, UTC) em relação ao pedido: um pouco antes (relógios) até um pouco depois de agora. */
export const WINDOW_BEFORE_MS = 5 * 60_000, WINDOW_AFTER_MS = 10 * 60_000;

const strip = (value: string): string => value.normalize("NFKD").replace(/[̀-ͯ]/g, "");
const DIGIT_FIX: Record<string, string> = { O: "0", o: "0", l: "1", I: "1", S: "5", B: "8" };

/** Valores em reais (formato 1.234,56), códigos E2E e o horário embutido no código. */
export function readPixReceipt(raw: string): ReceiptReading {
  const text = strip(String(raw || "")).slice(0, 8000);
  const amounts = new Set<number>();
  for (const match of text.matchAll(/(\d{1,3}(?:\.\d{3})+|\d{1,6}),(\d{2})(?!\d)/g)) {
    const cents = Number(match[1].replace(/\./g, "")) * 100 + Number(match[2]);
    if (Number.isSafeInteger(cents) && cents > 0) amounts.add(cents);
  }
  const compact = text.replace(/[\s\-_.:]/g, "");
  let e2eId = "", e2eAtMs = NaN;
  for (const match of compact.matchAll(/E([0-9OolIS]{20})([A-Za-z0-9]{11})/g)) {
    const digits = [...match[1]].map(ch => DIGIT_FIX[ch] ?? ch).join("");
    if (!/^\d{20}$/.test(digits)) continue;
    const stamp = digits.slice(8), year = Number(stamp.slice(0, 4)), month = Number(stamp.slice(4, 6)), day = Number(stamp.slice(6, 8)), hour = Number(stamp.slice(8, 10)), minute = Number(stamp.slice(10, 12));
    if (year < 2020 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) continue;
    e2eId = `E${digits}${match[2]}`; e2eAtMs = Date.UTC(year, month - 1, day, hour, minute); break;
  }
  return { amountsCents: [...amounts], e2eId, e2eAtMs };
}

const NAME_NOISE = new Set(["LTDA", "ME", "EPP", "EIRELI", "SA", "S", "A", "DE", "DA", "DO", "DAS", "DOS", "E", "CIA", "MEI"]);
const upper = (value: string): string => strip(value).toUpperCase();

/** O destinatário do comprovante é a conta Pix da NVU: nome do titular (quase todas as palavras) ou a chave inteira. */
export function receiverMatches(text: string, receiver: ReceiptReceiver | null): boolean {
  if (!receiver) return false;
  const haystack = upper(text), letters = haystack.replace(/[^A-Z0-9@]/g, "");
  const key = upper(receiver.key).replace(/[^A-Z0-9@]/g, "");
  if ((receiver.type === "email" || receiver.type === "random") && key.length >= 8 && letters.includes(key)) return true;
  const tokens = upper(receiver.holder).split(/[^A-Z0-9]+/).filter(token => token.length >= 3 && !NAME_NOISE.has(token));
  if (!tokens.length) return false;
  const words = new Set(haystack.split(/[^A-Z0-9]+/).filter(Boolean));
  const found = tokens.filter(token => words.has(token) || letters.includes(token) && token.length >= 5).length;
  return found >= Math.min(tokens.length, Math.max(1, Math.ceil(tokens.length * 0.67)));
}

/** Decide se o comprovante confere com o pedido. `reasons` explica (em português curto) o que não bateu. */
export function judgePassReceipt(rawText: string, order: { totalCents: number; createdAtMs: number }, receiver: ReceiptReceiver | null, nowMs: number): ReceiptVerdict & { reading: ReceiptReading } {
  const reading = readPixReceipt(rawText), reasons: string[] = [];
  const amount = reading.amountsCents.includes(order.totalCents);
  const e2e = Boolean(reading.e2eId);
  const time = e2e && reading.e2eAtMs >= order.createdAtMs - WINDOW_BEFORE_MS && reading.e2eAtMs <= nowMs + WINDOW_AFTER_MS;
  const recipient = receiverMatches(rawText, receiver);
  if (!String(rawText || "").trim()) reasons.push("Comprovante não pôde ser lido");
  else {
    if (!amount) reasons.push("Valor do comprovante não confere");
    if (!recipient) reasons.push("Destinatário não confere");
    if (!e2e) reasons.push("Código da transação não encontrado");
    else if (!time) reasons.push("Horário do Pix fora da janela do pedido");
  }
  return { ok: amount && recipient && time && e2e, amount, recipient, time, e2e, reasons, reading };
}
