import { withTimeout } from "../lib/asyncTimeout";
import { contextualGtoAmounts, hasAppliedGtoBonus, readGtoPrintEvidence, type GtoPrintEvidence } from "../../functions/src/gtoPrintEvidence";

const LOCAL_TESSDATA_PATH = "/tessdata";
const LOCAL_TESSERACT_WORKER_PATH = "/tesseract/worker.min.js";
const LOCAL_TESSERACT_CORE_PATH = "/tesseract/core";
const VALUE_CROP = {
  x: 0.28,
  y: 0.35,
  width: 0.44,
  height: 0.23,
};

// Primary GTO landscape ROI: isolate the "Valor a receber" line from the
// buttons/HUD. The previous broad modal crop could repeatedly OCR unrelated
// three-digit UI tokens and, with implicit cents enabled, promote e.g. 108 to
// R$ 1,08. Coordinates are normalized so the ROI survives resolution changes.
const LANDSCAPE_AMOUNT_CROP = {
  x: 0.38,
  y: 0.335,
  width: 0.30,
  height: 0.085,
};

// Android users often upload the complete portrait screen instead of a crop of
// the landscape GTO modal. In that layout the received amount sits in the
// lower half of the image preview, so the old centered crop never reached it.
const PORTRAIT_VALUE_CROP = {
  x: 0.08,
  y: 0.28,
  width: 0.84,
  height: 0.56,
};

// Additional regions cover a landscape result embedded in a portrait screenshot
// and the lower portion of a compact modal. They are fallbacks only.
const LANDSCAPE_NESTED_CROP = { x: 0.20, y: 0.29, width: 0.60, height: 0.40 };
const PORTRAIT_PREVIEW_CROP = { x: 0.12, y: 0.48, width: 0.76, height: 0.36 };

const RESULT_ANALYSIS_CROP = {
  x: 0.12,
  y: 0.10,
  width: 0.76,
  height: 0.80,
};

export interface GtoReceiptAnalysis {
  value: string | null;
  doubledByAd: boolean;
  evidence: string[];
  analysisOk: boolean;
  rawText: string;
  printEvidence?: GtoPrintEvidence;
  validationReason?: string;
}

export interface GtoReceiptAnalysisOptions {
  onValueDetected?: (value: string) => void;
}

interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

const MONEY_TOKEN_PATTERN =
  /[0-9OoQIl|!SsBb][0-9OoQIl|!SsBb.,\s]{1,32}[0-9OoQIl|!SsBb]/g;

// Digits-only integer part (with optional thousands separators) followed by two
// decimals; the cents may carry a look-alike letter (0→O, 5→S, 8→B...).
const STRICT_AMOUNT_PATTERN =
  /(?<!\d)(?:\d{1,3}(?:[., ]\d{3})+|\d+)[.,][0-9OoQIl|!SsBb]{2}(?!\d)/;

const replaceLikelyDigitConfusions = (value: string): string =>
  value
    .replace(/[OoQ]/g, "0")
    .replace(/[Il|!]/g, "1")
    .replace(/[Ss]/g, "5")
    .replace(/[Bb]/g, "8");

const formatDigitsAsBrl = (digits: string): string | null => {
      const normalizedDigits = digits.replace(/\D/g, "");

  if (normalizedDigits.length < 3) return null;

  const cents = normalizedDigits.slice(-2);
  const integerDigits = normalizedDigits.slice(0, -2).replace(/^0+(?=\d)/, "");
  if (!integerDigits) return null;

  const integerPart = Number(integerDigits);
  if (!Number.isFinite(integerPart) || integerPart < 0) return null;

  // A positive amount is valid regardless of magnitude. Truncation is checked
  // against the result label/evidence, never against an arbitrary price floor.
  if (integerPart === 0 && Number(cents) === 0) return null;
  return `${integerPart.toLocaleString("pt-BR")},${cents}`;
};

const normalizeMonetaryCandidate = (
  candidate: string,
  allowImplicitCents = false,
): string | null => {
  const corrected = replaceLikelyDigitConfusions(candidate)
    .replace(/\s+/g, "")
    .replace(/[^0-9.,]/g, "");

  if (!corrected) return null;

  const lastComma = corrected.lastIndexOf(",");
  const lastDot = corrected.lastIndexOf(".");
  const decimalSeparatorIndex = Math.max(lastComma, lastDot);

  if (decimalSeparatorIndex < 0) {
    return allowImplicitCents ? formatDigitsAsBrl(corrected) : null;
  }

  const decimalDigits = corrected
    .slice(decimalSeparatorIndex + 1)
    .replace(/\D/g, "");

  if (decimalDigits.length !== 2) return null;

  return formatDigitsAsBrl(corrected);
};

type ValueExtractionOptions = {
  allowImplicitCentsInGeneric?: boolean;
};

type OcrValueCandidate = {
  value: string;
  text: string;
  crop: string;
  contextual: boolean;
};

const selectValidatedValueCandidate = (numericCandidates: OcrValueCandidate[]): string | null => {
  if (!numericCandidates.length) return null;
  const contextual = numericCandidates.filter((item) => item.contextual);
  const pool = contextual.length ? contextual : numericCandidates;
  const groups = new Map<string, { votes: number; crops: Set<string>; contextualVotes: number }>();
  for (const item of pool) {
    const group = groups.get(item.value) || { votes: 0, crops: new Set<string>(), contextualVotes: 0 };
    group.votes += 1;
    group.crops.add(item.crop);
    if (item.contextual) group.contextualVotes += 1;
    groups.set(item.value, group);
  }
  const ranked = [...groups.entries()].sort((a, b) => {
    const ac = a[1].contextualVotes > 0 ? 1 : 0;
    const bc = b[1].contextualVotes > 0 ? 1 : 0;
    return bc - ac || b[1].crops.size - a[1].crops.size || b[1].votes - a[1].votes;
  });
  if (!ranked.length) return null;
  const [winner, evidence] = ranked[0];
  const runner = ranked[1];
  if (evidence.contextualVotes > 0) {
    if (runner && runner[1].contextualVotes > 0
        && runner[1].crops.size >= evidence.crops.size
        && runner[1].votes >= evidence.votes) return null;
    return winner;
  }
  if (evidence.crops.size < 2) return null;
  if (runner && runner[1].crops.size >= evidence.crops.size) return null;
  return winner;
};

const extractValueFromText = (
  rawText: string,
  options: ValueExtractionOptions = {},
): string | null => {
  const text = rawText.replace(/\s+/g, " ").trim();
  if (!text) return null;

  const contextualMatch = text.match(
    /(?:valor\s*(?:a\s*)?receber|receber)(.{0,100})/i,
  );

  if (contextualMatch?.[1]) {
    const amountContext = contextualMatch[1].replace(
      /^\s*[:=\-]?\s*(?:r\s*[$s5]?|rs)?\s*/i,
      "",
    );
    // A well-formed amount right after the label wins over the loose token
    // pattern. The loose pattern also accepts O/B/S as digit look-alikes, so in
    // "R$ 10.656,00 obrar valor" it swallowed the trailing "ob" of the next word
    // ("10.656,0008") and a perfectly read amount was thrown away.
    const strictAmount = amountContext.match(STRICT_AMOUNT_PATTERN);
    if (strictAmount) {
      const strictValue = normalizeMonetaryCandidate(strictAmount[0], true);
      if (strictValue) return strictValue;
    }
    const contextualCandidates = amountContext.match(MONEY_TOKEN_PATTERN);

    for (const candidate of contextualCandidates || []) {
      const normalized = normalizeMonetaryCandidate(candidate, true);
      if (normalized) return normalized;
    }
  }

  const targetedPatterns = [
    /(?:valor\s*(?:a\s*)?receber|receber)[^0-9]{0,40}([0-9][0-9OoQIl|!SsBb\s.,]{2,}[0-9OoQIl|!SsBb])/i,
    /(?:r\s*[$s5]|rs)[^0-9]{0,12}([0-9][0-9OoQIl|!SsBb\s.,]{2,}[0-9OoQIl|!SsBb])/i,
  ];

  for (const pattern of targetedPatterns) {
    const match = text.match(pattern);
    const normalized = match?.[1]
      ? normalizeMonetaryCandidate(match[1], true)
      : null;
    if (normalized) return normalized;
  }

  const genericCandidates = text.match(MONEY_TOKEN_PATTERN);

  if (!genericCandidates) return null;

  for (const candidate of genericCandidates) {
          const normalized = normalizeMonetaryCandidate(
        candidate,
        Boolean(options.allowImplicitCentsInGeneric),
      );

    if (normalized) return normalized;
  }

  return null;
};


const normalizeEvidenceText = (rawText: string): string =>
  rawText
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

const detectDoubledByAdEvidence = (
  rawText: string,
): { detected: boolean; evidence: string[] } => {
  const normalized = normalizeEvidenceText(rawText);
  if (!normalized) return { detected: false, evidence: [] };
  if (!hasAppliedGtoBonus(rawText)) return { detected: false, evidence: [] };

  const evidence: string[] = [];
  const pushEvidence = (label: string) => {
    if (!evidence.includes(label)) evidence.push(label);
  };

  // Strong confirmation phrases. Intentionally do not treat the normal
  // "Dobrar valor / ADS" button as proof that the driver watched an ad.
  if (/\bvalor (?:foi |ja )?dobrad[oa]\b/.test(normalized)) {
    pushEvidence("valor-dobrado");
  }
  if (/\bganh(?:o|os) (?:foi |foram |ja )?dobrad[oa]s?\b/.test(normalized)) {
    pushEvidence("ganho-dobrado");
  }
  if (/\b(?:anuncio|video)\b.{0,45}\b(?:assistid|concluid|finalizad)[oa]s?\b/.test(normalized)
      || /\b(?:assistid|concluid|finalizad)[oa]s?\b.{0,45}\b(?:anuncio|video)\b/.test(normalized)) {
    pushEvidence("midia-assistida");
  }
  if (/\b(?:bonus|recompensa)\b.{0,45}\b(?:recebid|aplicad|concedid|creditad)[oa]s?\b/.test(normalized)
      || /\b(?:recebid|aplicad|concedid|creditad)[oa]s?\b.{0,45}\b(?:bonus|recompensa)\b/.test(normalized)) {
    pushEvidence("recompensa-recebida");
  }

  const doubledMarker =
    /\bdobrad[oa]s?\b/.test(normalized)
    || /\b(?:2x|x2|valor x ?2)\b/.test(normalized);
  const completedAdMarker =
    /\b(?:anuncio|video)\b.{0,45}\b(?:assistid|concluid|finalizad)[oa]s?\b/.test(normalized)
    || /\b(?:assistid|concluid|finalizad)[oa]s?\b.{0,45}\b(?:anuncio|video)\b/.test(normalized)
    || /\b(?:bonus|recompensa)\b.{0,45}\b(?:recebid|aplicad|concedid|creditad)[oa]s?\b/.test(normalized);

  if (doubledMarker && completedAdMarker) {
    pushEvidence("dobro-confirmado-com-anuncio");
  }

  return {
    detected: true,
    evidence: evidence.length ? evidence : ["bonus-ads-positivo"],
  };
};

const detectResultScreenEvidence = (
  rawText: string,
  value: string | null,
): { valid: boolean; evidence: string[] } => {
  const normalized = normalizeEvidenceText(rawText);
  if (!normalized) return { valid: false, evidence: [] };

  const evidence: string[] = [];
  const push = (label: string) => {
    if (!evidence.includes(label)) evidence.push(label);
  };

  if (/\b(?:concluido|concluida|finalizado|finalizada)\b/.test(normalized)) {
    push("tela-conclusao");
  }
  if (/\bvalor.{0,18}(?:a )?receber\b/.test(normalized) || /\breceber\b/.test(normalized)) {
    push("contexto-recebimento");
  }
  if (/\bdobrar valor\b/.test(normalized) || /\bads?\b/.test(normalized)) {
    push("acao-resultado");
  }
  if (value) push("valor-monetario");

  // Require multiple independent clues. This rejects random HUD text while
  // remaining tolerant when OCR misses one field on slower/blurrier devices.
  return {
    valid: evidence.length >= 2,
    evidence,
  };
};

const decodeImage = async (file: File): Promise<DecodedImage> => {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch (error) {
      console.warn("[NVU GTO OCR] createImageBitmap fallback", error);
    }
  }

  const objectUrl = URL.createObjectURL(file);
  const image = new Image();
  image.decoding = "async";
  image.src = objectUrl;

  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("Não foi possível abrir a imagem."));
  });

  return {
    source: image,
    width: image.naturalWidth,
    height: image.naturalHeight,
    cleanup: () => URL.revokeObjectURL(objectUrl),
  };
};

const percentile = (histogram: Uint32Array, total: number, ratio: number): number => {
  const target = Math.max(1, Math.floor(total * ratio));
  let accumulated = 0;

  for (let index = 0; index < histogram.length; index += 1) {
    accumulated += histogram[index];
    if (accumulated >= target) return index;
  }

  return 255;
};

/**
 * GTO uses a fixed landscape result modal. Cropping the center of the image
 * removes the game HUD and makes the value line large enough for local OCR.
 */
const buildValueBandCanvas = async (
  file: File,
  crop = VALUE_CROP,
  threshold = true,
): Promise<HTMLCanvasElement> => {
  const decoded = await decodeImage(file);

  try {
    const sourceX = Math.round(decoded.width * crop.x);
    const sourceY = Math.round(decoded.height * crop.y);
    const sourceWidth = Math.max(1, Math.round(decoded.width * crop.width));
    const sourceHeight = Math.max(1, Math.round(decoded.height * crop.height));

    const scale = Math.min(4, Math.max(2, 1800 / sourceWidth));
    const border = 32;
    const targetWidth = Math.round(sourceWidth * scale);
    const targetHeight = Math.round(sourceHeight * scale);

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth + border * 2;
    canvas.height = targetHeight + border * 2;

    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Canvas OCR indisponível.");

    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(
      decoded.source,
      sourceX,
      sourceY,
      sourceWidth,
      sourceHeight,
      border,
      border,
      targetWidth,
      targetHeight,
    );

    if (!threshold) return canvas;

    const imageData = context.getImageData(border, border, targetWidth, targetHeight);
    const histogram = new Uint32Array(256);

    for (let index = 0; index < imageData.data.length; index += 4) {
      const red = imageData.data[index];
      const green = imageData.data[index + 1];
      const blue = imageData.data[index + 2];
      const luminance = Math.round(red * 0.299 + green * 0.587 + blue * 0.114);
      histogram[luminance] += 1;
    }

    const totalPixels = targetWidth * targetHeight;
    const brightTextThreshold = Math.min(
      205,
      Math.max(135, percentile(histogram, totalPixels, 0.84)),
    );

    // White text becomes black and the dark modal becomes a clean white page.
    for (let index = 0; index < imageData.data.length; index += 4) {
      const red = imageData.data[index];
      const green = imageData.data[index + 1];
      const blue = imageData.data[index + 2];
      const luminance = Math.round(red * 0.299 + green * 0.587 + blue * 0.114);
      const output = luminance >= brightTextThreshold ? 0 : 255;

      imageData.data[index] = output;
      imageData.data[index + 1] = output;
      imageData.data[index + 2] = output;
      imageData.data[index + 3] = 255;
    }

    context.putImageData(imageData, border, border);
    return canvas;
  } finally {
    decoded.cleanup();
  }
};


const buildResultAnalysisCanvas = async (file: File): Promise<HTMLCanvasElement> => {
  const decoded = await decodeImage(file);

  try {
    const sourceX = Math.round(decoded.width * RESULT_ANALYSIS_CROP.x);
    const sourceY = Math.round(decoded.height * RESULT_ANALYSIS_CROP.y);
    const sourceWidth = Math.max(1, Math.round(decoded.width * RESULT_ANALYSIS_CROP.width));
    const sourceHeight = Math.max(1, Math.round(decoded.height * RESULT_ANALYSIS_CROP.height));

    // Keep the analysis reasonably small for low-end devices. The result
    // dialog text is large enough that ~1500 px width remains OCR-friendly.
    const scale = Math.min(2.4, Math.max(1, 1500 / sourceWidth));
    const border = 24;
    const targetWidth = Math.max(1, Math.round(sourceWidth * scale));
    const targetHeight = Math.max(1, Math.round(sourceHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth + border * 2;
    canvas.height = targetHeight + border * 2;

    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Canvas OCR indisponível.");

    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(
      decoded.source,
      sourceX,
      sourceY,
      sourceWidth,
      sourceHeight,
      border,
      border,
      targetWidth,
      targetHeight,
    );

    const imageData = context.getImageData(border, border, targetWidth, targetHeight);
    const histogram = new Uint32Array(256);

    for (let index = 0; index < imageData.data.length; index += 4) {
      const red = imageData.data[index];
      const green = imageData.data[index + 1];
      const blue = imageData.data[index + 2];
      const luminance = Math.round(red * 0.299 + green * 0.587 + blue * 0.114);
      histogram[luminance] += 1;
    }

    const totalPixels = targetWidth * targetHeight;
    const threshold = Math.min(
      210,
      Math.max(125, percentile(histogram, totalPixels, 0.80)),
    );

    for (let index = 0; index < imageData.data.length; index += 4) {
      const red = imageData.data[index];
      const green = imageData.data[index + 1];
      const blue = imageData.data[index + 2];
      const luminance = Math.round(red * 0.299 + green * 0.587 + blue * 0.114);
      const output = luminance >= threshold ? 0 : 255;

      imageData.data[index] = output;
      imageData.data[index + 1] = output;
      imageData.data[index + 2] = output;
      imageData.data[index + 3] = 255;
    }

    context.putImageData(imageData, border, border);
    return canvas;
  } finally {
    decoded.cleanup();
  }
};

const ocrLogger = (message: { status: string; progress?: number }) => {
  if (message.status === "recognizing text") {
    console.log(
      "[NVU GTO OCR] progress",
      Math.round((message.progress || 0) * 100),
    );
  }
};

type GtoOcrWorker = {
  recognize: (image: HTMLCanvasElement) => Promise<{ data?: { text?: string } }>;
  setParameters?: (params: Record<string, string>) => Promise<unknown>;
  terminate: () => Promise<unknown>;
};

const configureWorker = async (
  worker: GtoOcrWorker,
  params: Record<string, string>,
): Promise<void> => {
  if (typeof worker.setParameters !== "function") return;
  try {
    await worker.setParameters(params);
  } catch (error) {
    // A worker version without this optional API must still perform its
    // default OCR pass instead of turning a readable print into a hard error.
    console.warn("[NVU GTO OCR] optional worker configuration unavailable", error);
  }
};

const createLocalWorker = async (): Promise<GtoOcrWorker> => {
  const tesseractModule: any = await withTimeout(
    import("tesseract.js"),
    8_000,
    "O mecanismo de leitura demorou para iniciar.",
  );
  const api = tesseractModule.default || tesseractModule;
  const createWorker = tesseractModule.createWorker || api.createWorker;
  if (typeof createWorker !== "function") {
    throw new Error("Mecanismo OCR local indisponível.");
  }

  // The language model is bundled in public/tessdata so GTO print mode never
  // depends on a CDN or mobile network just to analyze a receipt.
  return await withTimeout(
    createWorker("eng", undefined, {
      workerPath: LOCAL_TESSERACT_WORKER_PATH,
      corePath: LOCAL_TESSERACT_CORE_PATH,
      langPath: LOCAL_TESSDATA_PATH,
      // Android/aapt2 exposes the packaged asset as eng.traineddata rather
      // than eng.traineddata.gz. Use the same uncompressed contract in Chrome
      // and WebView so the worker requests one identical local path.
      gzip: false,
      logger: ocrLogger,
    }),
    15_000,
    "O modelo OCR local demorou para carregar.",
  );
};

const recognizeWithWorker = async (
  worker: GtoOcrWorker,
  image: HTMLCanvasElement,
  timeoutMs: number,
): Promise<string> => {
  const result = await withTimeout(
    worker.recognize(image),
    timeoutMs,
    "A leitura do comprovante excedeu o tempo seguro neste aparelho.",
  );
  return result?.data?.text || "";
};

const recognizeValueBand = async (
  worker: GtoOcrWorker,
  image: HTMLCanvasElement,
): Promise<string> => {
  const tesseractModule: any = await import("tesseract.js");
  const api = tesseractModule.default || tesseractModule;
  const PSM = api.PSM || tesseractModule.PSM || {};

  await configureWorker(worker, {
    tessedit_pageseg_mode: PSM.SPARSE_TEXT ?? "11",
    // The value path is numeric by design. Restricting the alphabet prevents
    // HUD letters from being promoted as a monetary amount.
    // Keep the amount numeric-first, but retain the Portuguese label letters
    // because Android screenshots frequently OCR `Valor a receber` as context
    // instead of returning only the number. The parser still accepts a value
    // only when it passes the monetary and contextual rules below.
    tessedit_char_whitelist: "0123456789.,R$VvAaLlOoRrEeCcBbTtNnGgUuIisS ",
    preserve_interword_spaces: "1",
    user_defined_dpi: "300",
  });

  return recognizeWithWorker(worker, image, 12_000);
};

/**
 * Votes per distinct "Valor a receber" amount (one vote per transcript). When a
 * single amount leads strictly, returns the transcripts that name a different
 * amount so they can be excluded; returns an empty set on agreement or a tie.
 */
export function resolveDissentingTranscripts(transcripts: string[]): Set<string> {
  const votes = new Map<number, number>();
  const perText = transcripts.map((text) => {
    const amounts = contextualGtoAmounts(text);
    for (const amount of new Set(amounts)) votes.set(amount, (votes.get(amount) || 0) + 1);
    return { text, amounts };
  });
  if (votes.size < 2) return new Set();
  const ranked = [...votes.entries()].sort((a, b) => b[1] - a[1]);
  if (ranked[0][1] === ranked[1][1]) return new Set();
  const winner = ranked[0][0];
  const dissent = new Set<string>();
  for (const item of perText) {
    if (item.amounts.length && !item.amounts.includes(winner)) dissent.add(item.text);
  }
  return dissent;
}

function normalizeGtoPass(text: string): string {
  return text.replace(/\s+/g, " ").trim().replace(/(\d)\s*([.,])\s*(?=\d)/g, "$1$2");
}

function readPrintPasses(segments: string[], evidence: GtoPrintEvidence) {
  // A clipped label must not bind to the first number of another crop.
  const raw = segments.join("\nOCR\n");
  const reading = readGtoPrintEvidence(raw, evidence);
  const amount = reading.amountCents;
  if (amount === null) return { raw, reading };
  const labelled = segments.some(text => contextualGtoAmounts(text).includes(amount));
  // A second crop of the same HUD is not corroboration. Only use the
  // numeric fallback for isolated monetary rows, never a distance or a %.
  const isolated = new Set(evidence.crops.filter(({ text }) =>
    /^(?:R\s*[$S]|BRL|EUR|USD|US\s*\$|€|\$)?\s*(?:\d{1,3}(?:[., ]\d{3})+|\d+)[.,]\d{2}$/i.test(text)
  ).map(crop => crop.cropId));
  const unit = segments.some(text =>
    /valor\s*(?:a\s*)?receber\s*[:=]?\s*(?:r\s*[$s5]?\s*)?[\d., ]+\s*(?:%|km\b|fps\b|xp\b)/i.test(text)
  );
  if (unit || (!labelled && isolated.size < 2)) {
    return { raw, reading: { amountCents: null, reason: "INSUFFICIENT" as const } };
  }
  return { raw, reading };
}

export async function analyzeGtoTripReceipt(
  file: File,
  options: GtoReceiptAnalysisOptions = {},
): Promise<GtoReceiptAnalysis> {
  let worker: GtoOcrWorker | null = null;

  try {
    console.log("[NVU GTO OCR] receipt analysis start", file.name, file.size);
    worker = await createLocalWorker();

    const numericCandidates: Array<{
      value: string;
      text: string;
      crop: string;
      contextual: boolean;
    }> = [];
    // Every OCR transcript (value crops and the broad pass) kept separately so
    // a single misread crop (6→8, 3→8...) can be outvoted by the others.
    const segments: string[] = [];

    const hasEarningsContext = (text: string): boolean => {
      const normalized = normalizeEvidenceText(text);
      return /\bvalor.{0,22}(?:a )?receber\b/.test(normalized)
        || /\b(?:ganhos?|renda total|total recebido)\b/.test(normalized);
    };



    // Numeric OCR is the minimum required evidence and must run first.
    // Android normally supplies the complete portrait screenshot. Trying the
    // old landscape crop first made the app OCR several large, irrelevant
    // regions before reaching the amount. Select the likely layout once and
    // keep the remaining crops as fallbacks.
    const layout = await decodeImage(file);
    const isPortrait = layout.height > layout.width * 1.1;
    layout.cleanup();
    const valueCrops = isPortrait
      ? [
          { name: "portrait-screen", crop: PORTRAIT_VALUE_CROP },
          { name: "portrait-preview", crop: PORTRAIT_PREVIEW_CROP },
          { name: "landscape-nested", crop: LANDSCAPE_NESTED_CROP },
          { name: "landscape-modal", crop: VALUE_CROP },
        ]
      : [
          { name: "landscape-amount", crop: LANDSCAPE_AMOUNT_CROP },
          { name: "landscape-modal", crop: VALUE_CROP },
          { name: "landscape-nested", crop: LANDSCAPE_NESTED_CROP },
          { name: "portrait-screen", crop: PORTRAIT_VALUE_CROP },
          { name: "portrait-preview", crop: PORTRAIT_PREVIEW_CROP },
        ];
    let stopNumericScan = false;
    for (const threshold of [true, false]) {
      for (const valueCrop of valueCrops) {
        try {
          const valueCanvas = await buildValueBandCanvas(file, valueCrop.crop, threshold);
          const valueText = await recognizeValueBand(worker, valueCanvas);
          const normalizedValueText = normalizeGtoPass(valueText);
          console.log("[NVU GTO OCR] value crop raw", valueCrop.name, threshold, valueText);
          // Never invent cents for a context-free OCR token. GTO screens contain
          // many unrelated integers (HUD, FPS, counters). Implicit cents are only
          // safe inside the explicit "Valor a receber" targeted/context path.
          const candidate = extractValueFromText(normalizedValueText, {
            allowImplicitCentsInGeneric: false,
          });
          if (candidate) {
            numericCandidates.push({
              value: candidate,
              text: normalizedValueText,
              crop: valueCrop.name,
              contextual: hasEarningsContext(normalizedValueText),
            });
            // A candidate tied to “valor a receber” is already stronger than
            // a generic numeric consensus. Do not make a low-end Android wait
            // for seven more OCR passes before showing the detected value.
            if (hasEarningsContext(normalizedValueText) || selectValidatedValueCandidate(numericCandidates)) {
              stopNumericScan = true;
            }
          }
          segments.push(normalizedValueText);
        } catch (error) {
          console.warn("[NVU GTO OCR] value crop warning", valueCrop.name, threshold, error);
        }
        if (stopNumericScan) break;
      }
      if (stopNumericScan) break;
    }

    // Broad OCR is deliberately best-effort. Publish only the final reading,
    // once the contextual votes and bonus checks have finished.
    let broadText = "";
    try {
      await configureWorker(worker, {
        tessedit_pageseg_mode: "11",
        tessedit_char_whitelist: "",
        preserve_interword_spaces: "1",
        user_defined_dpi: "300",
      });
      const resultCanvas = await buildResultAnalysisCanvas(file);
      broadText = normalizeGtoPass(await recognizeWithWorker(worker, resultCanvas, 12_000));
      segments.push(broadText);
    } catch (error) {
      console.warn("[NVU GTO OCR] broad diagnostic warning", error);
    }

    // Majority vote over the "Valor a receber" readings. Evidence is submitted
    // to the server, which refuses any text set that names two different
    // amounts. A lone misread crop is therefore dropped when the other readings
    // agree on one amount; a real tie stays a conflict (never guess).
    const dissent = resolveDissentingTranscripts(segments);
    const keep = (text: string) => !dissent.has(text) || hasAppliedGtoBonus(text);
    const printEvidence: GtoPrintEvidence = {
      version: 1,
      crops: numericCandidates.filter(candidate => keep(candidate.text)).map(candidate => ({ cropId: candidate.crop, text: candidate.text })),
      resultText: keep(broadText) ? broadText : "",
    };
    // The displayed final amount and the server now use the same evidence
    // contract. A stale overlay's "Ganhos" cannot override "Valor a receber".
    const { raw: combinedText, reading } = readPrintPasses(segments.filter(keep), printEvidence);
    const value = reading.amountCents === null ? null : (reading.amountCents / 100).toLocaleString("pt-BR", {
      minimumFractionDigits: 2, maximumFractionDigits: 2,
    });
    const screenEvidence = detectResultScreenEvidence(combinedText, value);
    const finalAdEvidence = detectDoubledByAdEvidence(combinedText);
    if (value && !finalAdEvidence.detected) options.onValueDetected?.(value);

    console.log("[NVU GTO OCR] receipt text", combinedText);
    console.log("[NVU GTO OCR] receipt value", value);
    console.log(
      "[NVU GTO OCR] doubled by ad",
      finalAdEvidence.detected,
      finalAdEvidence.evidence,
    );
    console.log("[NVU GTO OCR] result evidence", screenEvidence.evidence);

    return {
      value,
      doubledByAd: finalAdEvidence.detected,
      evidence: finalAdEvidence.evidence,
      // Print mode has two independent decisions: a valid received amount is
      // enough for the normal flow; only explicit ad/doubled-value evidence
      // blocks the trip. Screen-copy evidence remains diagnostic, not a gate.
      analysisOk: Boolean(value) && !finalAdEvidence.detected,
      rawText: combinedText,
      printEvidence,
      validationReason: reading.reason,
    };
  } catch (error) {
    console.error("[NVU GTO OCR] receipt analysis error", error);
    return {
      value: null,
      doubledByAd: false,
      evidence: [],
      analysisOk: false,
      rawText: "",
    };
  } finally {
    if (worker) {
      try {
        await withTimeout(
          worker.terminate(),
          3_000,
          "Tempo excedido ao encerrar OCR.",
        );
      } catch (error) {
        console.warn("[NVU GTO OCR] worker termination warning", error);
      }
    }
  }
}

export async function extractGtoTripValue(file: File): Promise<string | null> {
  const analysis = await analyzeGtoTripReceipt(file);
  return analysis.value;
}

export const __gtoOcrTestUtils = {
  normalizeGtoPass,
  readPrintPasses,
  extractValueFromText,
  normalizeMonetaryCandidate,
  normalizeEvidenceText,
  detectDoubledByAdEvidence,
  detectResultScreenEvidence,
  selectValidatedValueCandidate,
  resolveDissentingTranscripts,
};
