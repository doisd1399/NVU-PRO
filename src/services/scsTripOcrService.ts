import { withTimeout } from "../lib/asyncTimeout";
const LOCAL_TESSDATA_PATH = "/tessdata";
const REFERENCE_ASPECT_RATIO = 16 / 9;

export interface ScsTripOcrResult {
  origin: string | null;
  destination: string | null;
  distanceKm: number | null;
  value: string | null;
  sourceDistanceUnit: "km" | "mi" | null;
}

interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

interface CropRegion {
  x: number;
  y: number;
  width: number;
  height: number;
  targetWidth: number;
  minScale: number;
  maxScale: number;
}

interface ReferenceViewport {
  x: number;
  y: number;
  width: number;
  height: number;
}

// ATS and ETS2 share the SCS delivery-summary layout. These crops are based on
// the centered 16:9 game viewport instead of the raw screenshot width, so the
// same regions also remain usable when a wider monitor adds side space.
const ROUTE_CROP: CropRegion = {
  x: 0.19,
  y: 0.19,
  width: 0.62,
  height: 0.075,
  targetWidth: 2200,
  minScale: 2,
  maxScale: 3.2,
};

// Desktop SCS installations can use a different UI scale from screenshots
// transferred to a phone. The reward table is bottom-anchored (which is why
// value OCR kept working), while the route/status block can move vertically.
// Keep the proven mobile crop above and add a wider desktop-safe candidate.
const ROUTE_DESKTOP_CROP: CropRegion = {
  x: 0.14,
  y: 0.15,
  width: 0.72,
  height: 0.16,
  targetWidth: 2300,
  minScale: 1.8,
  maxScale: 3.2,
};

// Only the value side of the distance row is read. Keeping the label and the
// time row out of this crop materially reduces 1/7 OCR confusion in SCS fonts.
const DISTANCE_CROP: CropRegion = {
  x: 0.599,
  y: 0.249,
  width: 0.117,
  height: 0.049,
  targetWidth: 1080,
  minScale: 4,
  maxScale: 6,
};

// Wider fallback that includes the distance label and value. This is used only
// when the narrow crop misses because the desktop UI scale shifted the row.
const DISTANCE_DESKTOP_CROP: CropRegion = {
  x: 0.30,
  y: 0.20,
  width: 0.46,
  height: 0.16,
  targetWidth: 1900,
  minScale: 2,
  maxScale: 4,
};

// ATS/ETS2 repeat the driven distance in the first row of the reward table.
// Keep a dedicated confirmation crop for that row. Distance is never accepted
// from a broad summary block: the number must be read from a real distance
// field, which prevents unrelated strokes/text from becoming a leading digit.
const DISTANCE_REWARD_CROP: CropRegion = {
  x: 0.39,
  y: 0.45,
  width: 0.16,
  height: 0.045,
  targetWidth: 1100,
  minScale: 3,
  maxScale: 5.5,
};

// Last-resort read of the upper summary area. It is intentionally excluded
// from the normal path so mobile performance remains unchanged.
const SUMMARY_FALLBACK_CROP: CropRegion = {
  x: 0.10,
  y: 0.12,
  width: 0.80,
  height: 0.30,
  targetWidth: 2400,
  minScale: 1.6,
  maxScale: 3,
};

// Only the monetary column of the final Total row is read. The XP column is
// intentionally excluded so it cannot be mistaken for the trip earnings.
const VALUE_CROP: CropRegion = {
  x: 0.535,
  y: 0.715,
  width: 0.13,
  height: 0.07,
  targetWidth: 1100,
  minScale: 3,
  maxScale: 5.5,
};

const replaceLikelyDigitConfusions = (value: string): string =>
  value
    .replace(/[OoQ]/g, "0")
    .replace(/[Il|!]/g, "1")
    .replace(/[Ss]/g, "5")
    .replace(/[Bb]/g, "8");

const cleanOcrLine = (value: string): string =>
  value
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s|:;,_-]+|[\s|:;,_-]+$/g, "")
    .trim();

const cleanCityName = (value: string): string | null => {
  const cleaned = value
    .replace(/^[\s:;,.|_\-–—]+|[\s:;,.|_\-–—]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.length < 2 || cleaned.length > 80) return null;
  if (!/[A-Za-zÀ-ÿ]/.test(cleaned)) return null;

  return cleaned;
};

const extractRouteFromText = (
  rawText: string,
): { origin: string | null; destination: string | null } => {
  const text = cleanOcrLine(rawText);
  if (!text) return { origin: null, destination: null };

  const routePatterns = [
    /transportad[ao]\s+de\s+(.+?)\s+para\s+(.+?)(?=\s+(?:dist[âa]ncia|tempo|combust[ií]vel|recompensa|$)|[.!?])/i,
    /(?:entrega|carga|frete).*?\bde\s+(.+?)\s+para\s+(.+?)(?=\s+(?:dist[âa]ncia|tempo|combust[ií]vel|recompensa|$)|[.!?])/i,
    /(?:transported|delivered|hauled)\s+from\s+(.+?)\s+to\s+(.+?)(?=\s+(?:driven\s+distance|distance|time|fuel|reward|$)|[.!?])/i,
    /(?:delivery|cargo|job).*?\bfrom\s+(.+?)\s+to\s+(.+?)(?=\s+(?:driven\s+distance|distance|time|fuel|reward|$)|[.!?])/i,
  ];

  for (const pattern of routePatterns) {
    const match = text.match(pattern);
    if (!match) continue;

    const origin = cleanCityName(match[1] || "");
    const destination = cleanCityName(match[2] || "");

    if (origin && destination) {
      return { origin, destination };
    }
  }

  return { origin: null, destination: null };
};

const parseIntegerLikeGameNumber = (value: string): number | null => {
  const corrected = replaceLikelyDigitConfusions(value);
  const digits = corrected.replace(/\D/g, "");
  if (!digits) return null;

  const parsed = Number(digits);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;

  return parsed;
};

const DISTANCE_NUMBER_TOKEN =
  "[0-9OoQIl|!SsBb]+(?:[.,][0-9OoQIl|!SsBb]+)*";
const DISTANCE_UNIT_TOKEN = "km|kms|kilometers?|kilometres?|mi|miles?";

const extractDistanceFromText = (
  rawText: string,
): { distanceKm: number | null; sourceDistanceUnit: "km" | "mi" | null } => {
  const text = cleanOcrLine(rawText);
  if (!text) return { distanceKm: null, sourceDistanceUnit: null };

  // Important: do not allow arbitrary whitespace inside the numeric token.
  // The previous expression accepted strings such as "4 117 km" and then
  // parseIntegerLikeGameNumber removed the space, silently turning 117 into
  // 4117. A stray glyph generated by OCR must remain a separate token.
  const directPattern = new RegExp(
    `(${DISTANCE_NUMBER_TOKEN})\\s*(${DISTANCE_UNIT_TOKEN})\\b`,
    "i",
  );
  const directMatch = text.match(directPattern);

  // A wider desktop crop may preserve the distance label but lose unrelated
  // surrounding text. The unit remains mandatory: ATS and ETS2 can both be
  // configured with different measurement systems, so the simulator name is
  // not a safe source for deciding whether an OCR number is km or miles.
  const labelledPattern = new RegExp(
    `(?:dist[âa]ncia\\s+(?:percorrida|dirigida)|driven\\s+distance|distance\\s+driven)\\s*[:\\-]?\\s*(${DISTANCE_NUMBER_TOKEN})\\s*(${DISTANCE_UNIT_TOKEN})\\b`,
    "i",
  );
  const labelledMatch = text.match(labelledPattern);

  const match = labelledMatch || directMatch;
  if (!match) return { distanceKm: null, sourceDistanceUnit: null };

  const amount = parseIntegerLikeGameNumber(match[1]);
  if (!amount || amount > 100000) {
    return { distanceKm: null, sourceDistanceUnit: null };
  }

  const unit = match[2].toLowerCase();
  if (unit === "mi" || unit.startsWith("mile")) {
    const converted = Math.round(amount * 1.609344 * 100) / 100;
    return { distanceKm: converted, sourceDistanceUnit: "mi" };
  }

  return { distanceKm: amount, sourceDistanceUnit: "km" };
};

const STRICT_DISTANCE_NUMBER_TOKEN = "[0-9]+(?:[.,][0-9]+)*";

/**
 * Distance autofill uses a deliberately stricter parser than the generic OCR
 * helpers. It accepts only digits that Tesseract actually returned. Letter-to-
 * digit substitutions (I->1, S->5, etc.) are not allowed here because those
 * substitutions can manufacture a number that is not visible in the image.
 */
const extractStrictDistanceFromText = (
  rawText: string,
): { distanceKm: number | null; sourceDistanceUnit: "km" | "mi" | null } => {
  const text = cleanOcrLine(rawText);
  if (!text) return { distanceKm: null, sourceDistanceUnit: null };

  const pattern = new RegExp(
    `(?:^|[^A-Za-z0-9])(${STRICT_DISTANCE_NUMBER_TOKEN})\\s*(${DISTANCE_UNIT_TOKEN})\\b`,
    "i",
  );
  const match = text.match(pattern);
  if (!match) return { distanceKm: null, sourceDistanceUnit: null };

  // Do not silently drop a separate digit immediately before the token.
  // Example: if OCR returns "4 117 km", treating only the trailing "117" as
  // authoritative would also be a guess. The multi-read resolver will use a
  // clean independent read instead, or leave the field empty.
  const matchIndex = match.index ?? 0;
  const prefix = text.slice(0, matchIndex + (match[0].length - match[0].trimStart().length));
  if (/\d\s*$/.test(prefix)) {
    return { distanceKm: null, sourceDistanceUnit: null };
  }

  const rawAmount = match[1];
  const digits = rawAmount.replace(/[.,]/g, "");
  if (!digits || !/^\d+$/.test(digits)) {
    return { distanceKm: null, sourceDistanceUnit: null };
  }

  const amount = Number(digits);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100000) {
    return { distanceKm: null, sourceDistanceUnit: null };
  }

  const unit = match[2].toLowerCase();
  if (unit === "mi" || unit.startsWith("mile")) {
    return {
      distanceKm: Math.round(amount * 1.609344 * 100) / 100,
      sourceDistanceUnit: "mi",
    };
  }

  return { distanceKm: amount, sourceDistanceUnit: "km" };
};

type StrictDistanceReading = {
  distanceKm: number | null;
  sourceDistanceUnit: "km" | "mi" | null;
};

const strictDistanceKey = (reading: StrictDistanceReading): string | null => {
  if (!reading.distanceKm || !reading.sourceDistanceUnit) return null;
  return `${reading.sourceDistanceUnit}:${reading.distanceKm.toFixed(2)}`;
};

/**
 * Resolve distance only from dedicated distance fields. We run two segmentation
 * modes on the upper row and two on the duplicated reward row. A value is used
 * only when independent reads agree. If OCR disagrees, autofill is skipped
 * instead of guessing or adding/removing digits.
 */
const resolveStrictDistanceReadings = (
  primarySingleText: string,
  primarySparseText: string,
  rewardSingleText: string,
  rewardSparseText: string,
): StrictDistanceReading => {
  const primary = [primarySingleText, primarySparseText]
    .map(extractStrictDistanceFromText)
    .filter((item) => Boolean(strictDistanceKey(item)));
  const reward = [rewardSingleText, rewardSparseText]
    .map(extractStrictDistanceFromText)
    .filter((item) => Boolean(strictDistanceKey(item)));

  const countByKey = (items: StrictDistanceReading[]) => {
    const counts = new Map<string, { count: number; reading: StrictDistanceReading }>();
    for (const item of items) {
      const key = strictDistanceKey(item);
      if (!key) continue;
      const current = counts.get(key);
      counts.set(key, { count: (current?.count || 0) + 1, reading: item });
    }
    return counts;
  };

  const primaryCounts = countByKey(primary);
  const rewardCounts = countByKey(reward);
  const allKeys = new Set([...primaryCounts.keys(), ...rewardCounts.keys()]);

  // When both real distance locations are readable, a candidate must appear in
  // both. Among those candidates, use only a unique best-supported value. If
  // two different numbers have equal support, there is no safe automatic fill.
  if (primary.length > 0 && reward.length > 0) {
    const candidates = [...allKeys]
      .filter((key) => primaryCounts.has(key) && rewardCounts.has(key))
      .map((key) => ({
        key,
        count: (primaryCounts.get(key)?.count || 0) + (rewardCounts.get(key)?.count || 0),
        reading: primaryCounts.get(key)!.reading,
      }))
      .sort((left, right) => right.count - left.count);

    if (candidates.length > 0) {
      const top = candidates[0];
      const tied = candidates.length > 1 && candidates[1].count === top.count;
      if (!tied) return top.reading;
    }
  }

  // If one screen location cannot be read at all, two identical segmentation
  // reads from the other location are required and that location itself must
  // not contain a competing numeric candidate.
  if (reward.length === 0 && primaryCounts.size === 1) {
    const only = [...primaryCounts.values()][0];
    if (only.count >= 2) return only.reading;
  }
  if (primary.length === 0 && rewardCounts.size === 1) {
    const only = [...rewardCounts.values()][0];
    if (only.count >= 2) return only.reading;
  }

  console.warn("[NVU SCS OCR] distance OCR disagreement; autofill skipped", {
    primarySingle: cleanOcrLine(primarySingleText),
    primarySparse: cleanOcrLine(primarySparseText),
    rewardSingle: cleanOcrLine(rewardSingleText),
    rewardSparse: cleanOcrLine(rewardSparseText),
  });
  return { distanceKm: null, sourceDistanceUnit: null };
};

const formatCurrencyInput = (integerAmount: number): string =>
  integerAmount.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const extractValueFromText = (rawText: string): string | null => {
  const text = cleanOcrLine(rawText);
  if (!text) return null;

  const corrected = replaceLikelyDigitConfusions(text);
  // The SCS payout is an integer amount. Read only the first contiguous
  // numeric token so a nearby XP value can never be appended to the earnings.
  const currencyAwareMatch = corrected.match(
    /(?:[$€£]\s*)?([0-9][0-9.,]{0,18})/,
  );

  if (!currencyAwareMatch?.[1]) return null;

  const amount = parseIntegerLikeGameNumber(currencyAwareMatch[1]);
  if (!amount || amount > 1_000_000_000) return null;

  return formatCurrencyInput(amount);
};

/** Palavra lida pelo OCR, com posição no print original (px) e confiança (0–100). */
export interface ScsOcrWord {
  text: string;
  conf: number;
  x: number;
  y: number;
  /** Largura e altura da palavra no print original (px); usadas para reler só aquele número. */
  w?: number;
  h?: number;
}

export interface ScsKmRead {
  location: "header" | "reward";
  km: number;
  unit: "km" | "mi";
  conf: number;
  box: { x: number; y: number; w: number; h: number } | null;
}

export interface ScsMoneyCell {
  role: "row" | "total";
  index: number;
  amount: number;
  box: { x: number; y: number; w: number; h: number } | null;
}

export interface ScsMoneyTable {
  total: ScsMoneyCell;
  rows: ScsMoneyCell[];
}

export interface ScsSummaryReading {
  origin: string | null;
  destination: string | null;
  distanceKm: number | null;
  sourceDistanceUnit: "km" | "mi" | null;
  value: string | null;
  /** Leituras de km desta passada (as duas posições), para a votação com releituras. */
  kmReads?: ScsKmRead[];
  /** Tabela de dinheiro lida quando a soma NÃO fechou: permite reler célula por célula e votar. */
  moneyTable?: ScsMoneyTable;
}

const MONEY_WORD = /^[+\-]?[€$£]?\d[\d.,]*$/;
const CURRENCY_ONLY = /^[+\-]?[€$£]$/;
const XP_WORD = /^(?:exp|xp)$/i;

/** Agrupa palavras na mesma linha visual (mesma altura, com folga de meia linha). */
const groupWordsIntoLines = (words: ScsOcrWord[], frameWidth = 1280): ScsOcrWord[][] => {
  const sorted = [...words].sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: ScsOcrWord[][] = [];
  // Folga de ~0,55% da largura (6–7 px em 720p, ~11 px em 1080p): a altura das linhas cresce com a imagem.
  const tolerance = Math.max(6, Math.round(frameWidth * 0.0055));
  for (const word of sorted) {
    const line = lines.find((candidate) => Math.abs(candidate[0].y - word.y) <= tolerance);
    if (line) line.push(word);
    else lines.push([word]);
  }
  for (const line of lines) line.sort((a, b) => a.x - b.x);
  return lines.sort((a, b) => a[0].y - b[0].y).map(mergeThousandsGroups);
};

/**
 * Em resoluções menores o OCR separa "10.595" em "10" e "595". Junta número + grupo de exatamente 3 dígitos
 * que estão lado a lado (e não são "EXP"/"km"), para o milhar não se perder.
 */
const mergeThousandsGroups = (line: ScsOcrWord[]): ScsOcrWord[] => {
  const merged: ScsOcrWord[] = [];
  for (const word of line) {
    const previous = merged[merged.length - 1];
    const gap = previous && previous.w !== undefined ? word.x - (previous.x + previous.w) : 0;
    const closeEnough = !previous || previous.h === undefined || gap <= previous.h * 1.2;
    if (previous && /^\d{1,3}$/.test(previous.text.replace(/^[+\-]?[€$£]/, "")) && /^\d{3}$/.test(word.text) && closeEnough) {
      merged[merged.length - 1] = {
        ...previous,
        text: `${previous.text}${word.text}`,
        conf: Math.min(previous.conf, word.conf),
        w: previous.w !== undefined && word.w !== undefined ? word.x + word.w - previous.x : previous.w,
      };
    } else {
      merged.push(word);
    }
  }
  return merged;
};

const wordsToText = (line: ScsOcrWord[]): string => line.map((word) => word.text).join(" ");

const digitsOnly = (value: string): number | null => {
  const digits = value.replace(/\D/g, "");
  if (!digits) return null;
  const parsed = Number(digits);
  return Number.isFinite(parsed) ? parsed : null;
};

/** Célula de dinheiro de uma linha da tabela: o primeiro valor perto da coluna do Total (com sua caixa). */
const boxOfWords = (words: ScsOcrWord[]): ScsMoneyCell["box"] => {
  if (!words.length || !words.every((word) => word.w && word.h)) return null;
  const x = Math.min(...words.map((word) => word.x));
  const y = Math.min(...words.map((word) => word.y));
  return { x, y, w: Math.max(...words.map((word) => word.x + (word.w || 0))) - x, h: Math.max(...words.map((word) => word.h || 0)) };
};

const moneyCellInColumn = (line: ScsOcrWord[], columnX: number, tolerance: number): { amount: number; box: ScsMoneyCell["box"] } | null => {
  const boxOf = boxOfWords;
  for (let index = 0; index < line.length; index += 1) {
    const word = line[index];
    if (Math.abs(word.x - columnX) > tolerance) continue;
    if (CURRENCY_ONLY.test(word.text)) {
      const next = line[index + 1];
      const amount = next && MONEY_WORD.test(next.text) ? digitsOnly(next.text) : null;
      if (next && amount !== null) return { amount, box: boxOf([word, next]) };
      continue;
    }
    if (MONEY_WORD.test(word.text) && !XP_WORD.test(line[index + 1]?.text || "")) {
      const amount = digitsOnly(word.text);
      if (amount !== null) return { amount, box: boxOf([word]) };
    }
  }
  return null;
};

const moneyInColumn = (line: ScsOcrWord[], columnX: number, tolerance: number): number | null =>
  moneyCellInColumn(line, columnX, tolerance)?.amount ?? null;

/**
 * Decide o valor a partir das leituras de cada célula de dinheiro (linhas e Total), a original e as releituras.
 * 1) Se cada célula tem uma leitura mais votada (2+ votos, sem empate) e a soma das linhas bate com o Total: aceita.
 * 2) Senão procura combinações de leituras cuja soma bate com o Total e só aceita se houver UMA ÚNICA combinação
 *    (a soma é um teste forte: um dígito errado quase nunca fecha a conta) e o Total tiver 2+ votos.
 * Qualquer ambiguidade deixa o campo vazio.
 */
export const resolveMoneyVotes = (table: ScsMoneyTable, rereads: Record<string, number[]>): string | null => {
  const votesOf = (cell: ScsMoneyCell) => {
    const counts = new Map<number, number>();
    for (const amount of [cell.amount, ...(rereads[`${cell.role}:${cell.index}`] || [])]) {
      if (Number.isFinite(amount) && amount >= 0 && amount <= 1_000_000_000) counts.set(amount, (counts.get(amount) || 0) + 1);
    }
    return counts;
  };
  if (!table.rows.length || table.rows.length > 8) return null;
  const totalVotes = votesOf(table.total);
  const rowVotes = table.rows.map(votesOf);

  const leader = (counts: Map<number, number>): number | null => {
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    if (!ranked.length || ranked[0][1] < 2 || (ranked[1] && ranked[1][1] === ranked[0][1])) return null;
    return ranked[0][0];
  };
  const leaders = [leader(totalVotes), ...rowVotes.map(leader)];
  if (leaders.every((amount) => amount !== null)) {
    const sum = (leaders.slice(1) as number[]).reduce((acc, amount) => acc + amount, 0);
    if (sum === leaders[0] && (leaders[0] as number) > 0) return formatCurrencyInput(leaders[0] as number);
  }

  const solutions = new Set<string>();
  for (const [total, votes] of totalVotes) {
    if (total <= 0 || votes < 2) continue;
    const walk = (index: number, remaining: number, chosen: number[]) => {
      if (solutions.size > 1) return;
      if (index === rowVotes.length) {
        if (remaining === 0) solutions.add(`${total}|${chosen.join(",")}`);
        return;
      }
      for (const amount of rowVotes[index].keys()) {
        if (amount <= remaining) walk(index + 1, remaining - amount, [...chosen, amount]);
      }
    };
    walk(0, total, []);
  }
  if (solutions.size !== 1) return null;
  return formatCurrencyInput(Number([...solutions][0].split("|")[0]));
};

/**
 * Decide o km por votação entre leituras independentes (as duas posições do print, em
 * passadas e releituras diferentes). Aceita só com 3+ votos iguais, vencedor único e, quando
 * as duas posições foram lidas, presente em ambas. Divergência sem maioria deixa o campo vazio.
 */
export const resolveKmVotes = (reads: ScsKmRead[]): { km: number; unit: "km" | "mi" } | null => {
  const groups = new Map<string, { km: number; unit: "km" | "mi"; votes: number; locations: Set<string> }>();
  for (const read of reads) {
    const key = `${read.unit}:${read.km}`;
    const group = groups.get(key) || { km: read.km, unit: read.unit, votes: 0, locations: new Set<string>() };
    group.votes += 1;
    group.locations.add(read.location);
    groups.set(key, group);
  }
  const ranked = [...groups.values()].sort((a, b) => b.votes - a.votes);
  if (!ranked.length) return null;
  const [winner, runner] = ranked;
  const locations = new Set(reads.map((read) => read.location));
  if (winner.votes < 3 || (runner && runner.votes === winner.votes)) return null;
  if (locations.size > 1 && winner.locations.size < locations.size) return null;
  return { km: winner.km, unit: winner.unit };
};

/**
 * Leitura do resumo "Trabalho concluído" por PALAVRAS e posições, para telas que a leitura
 * por recortes fixos não alcança (ônibus, cores verde/laranja, outra escala de interface).
 * Segue a mesma regra rígida de antes: km só com duas leituras que concordam (ou uma bem
 * confiável) e valor só se a soma das linhas da coluna Dinheiro bater com o Total.
 */
export const parseScsSummaryWords = (words: ScsOcrWord[], frameWidth: number): ScsSummaryReading => {
  const empty: ScsSummaryReading = { origin: null, destination: null, distanceKm: null, sourceDistanceUnit: null, value: null };
  if (!words.length) return empty;
  const lines = groupWordsIntoLines(words.filter((word) => word.text.trim()), frameWidth);
  const result = { ...empty };

  // Rota: "66 passageiros transportados na rota de Porto para Gijón." ou o texto do caminhão.
  for (const line of lines) {
    const text = cleanOcrLine(wordsToText(line));
    const bus = text.match(/transportad[ao]s?\s+na\s+rota\s+de\s+(.+?)\s+para\s+(.+?)\.?$/i);
    const found = bus
      ? { origin: cleanCityName(bus[1]), destination: cleanCityName(bus[2]) }
      : extractRouteFromText(text);
    if (found.origin && found.destination) {
      result.origin = found.origin;
      result.destination = found.destination;
      break;
    }
  }

  // Distância: linha "618 km percorridos" e primeira linha da tabela "Recompensa base ... 618 km".
  const readKm = (line: ScsOcrWord[]) => {
    for (let index = 0; index < line.length - 1; index += 1) {
      const number = line[index];
      const unit = line[index + 1];
      if (!/^\d[\d.,]*$/.test(number.text) || !/^(?:km|kms|mi|miles?)$/i.test(unit.text)) continue;
      const amount = digitsOnly(number.text);
      if (!amount || amount > 100000) continue;
      const isMiles = /^(?:mi|miles?)$/i.test(unit.text);
      const right = Math.max(number.x + (number.w ?? 0), unit.x + (unit.w ?? 0));
      const bottom = Math.max(number.y + (number.h ?? 0), unit.y + (unit.h ?? 0));
      return {
        km: isMiles ? Math.round(amount * 1.609344 * 100) / 100 : amount,
        unit: (isMiles ? "mi" : "km") as "km" | "mi",
        conf: Math.min(number.conf, unit.conf),
        box: number.w && number.h ? { x: number.x, y: number.y, w: right - number.x, h: bottom - number.y } : null,
      };
    }
    return null;
  };
  // Por palavra-chave (PT/EN) e, se faltar, pela ESTRUTURA da tela, que não depende do idioma do jogo:
  // a linha de km que tem dinheiro ao lado é a "recompensa base" da tabela; a de km sem dinheiro, acima da
  // tabela, é a distância percorrida.
  const lineHasMoney = (line: ScsOcrWord[]) => line.some((word) => /[€$£]/.test(word.text));
  const firstMoneyLine = lines.findIndex(lineHasMoney);
  const kmLines = lines.map((line, index) => ({ line, index, km: readKm(line) })).filter((item) => item.km);
  const headerKm =
    lines.filter((line) => /percorrid|driven|dist[âa]ncia|distance/i.test(wordsToText(line))).map(readKm).find(Boolean) ||
    kmLines.find((item) => !lineHasMoney(item.line) && (firstMoneyLine < 0 || item.index < firstMoneyLine))?.km ||
    null;
  const rewardKm =
    lines.filter((line) => /recompensa\s+base|base\s+reward/i.test(wordsToText(line))).map(readKm).find(Boolean) ||
    kmLines.find((item) => lineHasMoney(item.line))?.km ||
    null;
  result.kmReads = [
    ...(headerKm ? [{ location: "header" as const, km: headerKm.km, unit: headerKm.unit, conf: headerKm.conf, box: headerKm.box }] : []),
    ...(rewardKm ? [{ location: "reward" as const, km: rewardKm.km, unit: rewardKm.unit, conf: rewardKm.conf, box: rewardKm.box }] : []),
  ];
  if (headerKm && rewardKm) {
    if (headerKm.km === rewardKm.km && headerKm.unit === rewardKm.unit) {
      result.distanceKm = headerKm.km;
      result.sourceDistanceUnit = headerKm.unit;
    }
  } else {
    const single = headerKm || rewardKm;
    if (single && single.conf >= 90) {
      result.distanceKm = single.km;
      result.sourceDistanceUnit = single.unit;
    }
  }

  // Valor: linha "Total  € 10.595  1.026 EXP". A coluna de XP nunca entra, e a soma das linhas de dinheiro
  // acima precisa bater com o Total. Sem o rótulo "Total" (outro idioma), vale a última linha de dinheiro
  // cuja quantia é exatamente a soma das linhas anteriores da mesma coluna.
  const TOTAL_LABEL = /^(?:total|totale|totaal|gesamt|summa|razem|celkem|toplam|[öo]sszesen)$/i;
  const tolerance = Math.max(24, frameWidth * 0.045);
  const readTotalLine = (line: ScsOcrWord[], skip: ScsOcrWord | null) => {
    const tail = skip ? line.filter((word) => word !== skip) : line;
    const moneyIndex = tail.findIndex((word, index) => MONEY_WORD.test(word.text) && !XP_WORD.test(tail[index + 1]?.text || ""));
    const numberWord = moneyIndex >= 0 ? tail[moneyIndex] : null;
    const symbolWord = numberWord && moneyIndex > 0 && CURRENCY_ONLY.test(tail[moneyIndex - 1].text) ? tail[moneyIndex - 1] : null;
    const total = numberWord ? digitsOnly(numberWord.text) : null;
    if (!numberWord || !total || total > 1_000_000_000) return null;
    return {
      total,
      columnX: (symbolWord || numberWord).x,
      conf: Math.min(numberWord.conf, symbolWord?.conf ?? 100),
      box: boxOfWords(symbolWord ? [symbolWord, numberWord] : [numberWord]),
    };
  };
  const rowCells = (fromIndex: number, toIndex: number, columnX: number): ScsMoneyCell[] => {
    const cells: ScsMoneyCell[] = [];
    lines.slice(fromIndex, toIndex).forEach((line) => {
      const cell = moneyCellInColumn(line, columnX, tolerance);
      if (cell) cells.push({ role: "row", index: cells.length, amount: cell.amount, box: cell.box });
    });
    return cells;
  };
  const tableStart = (toIndex: number) => {
    const headerIndex = lines.findIndex((line, index) => index < toIndex && /recompensa|reward|dinheiro|money|cash/i.test(wordsToText(line)) && /dinheiro|money|cash|geld|argent|dinero/i.test(wordsToText(line)));
    if (headerIndex >= 0) return headerIndex + 1;
    return firstMoneyLine >= 0 ? firstMoneyLine : 0;
  };
  // Confere o Total contra a soma das linhas. Se a soma não fecha, guarda a tabela lida para a releitura por célula.
  const judgeTotal = (reading: NonNullable<ReturnType<typeof readTotalLine>>, fromIndex: number, toIndex: number, minRows: number) => {
    const rows = rowCells(fromIndex, toIndex, reading.columnX);
    const sum = rows.reduce((acc, cell) => acc + cell.amount, 0);
    if ((rows.length >= minRows && rows.length > 0 && sum === reading.total) || (rows.length === 0 && minRows === 0 && reading.conf >= 90)) {
      result.value = formatCurrencyInput(reading.total);
    } else if (rows.length >= Math.max(1, minRows)) {
      result.moneyTable = { total: { role: "total", index: 0, amount: reading.total, box: reading.box }, rows };
    }
  };
  const totalIndex = lines.findIndex((line) => TOTAL_LABEL.test(line[0].text.replace(/[^A-Za-z\u00C0-\u017F]/g, "")));
  if (totalIndex >= 0) {
    const reading = readTotalLine(lines[totalIndex], lines[totalIndex][0]);
    if (reading) judgeTotal(reading, tableStart(totalIndex), totalIndex, 0);
  }
  if (!result.value && !result.moneyTable) {
    // Sem o rótulo exigimos ao menos 2 linhas de dinheiro somando o total (evita coincidência de 1 linha).
    for (let index = lines.length - 1; index > firstMoneyLine && firstMoneyLine >= 0; index -= 1) {
      if (!lineHasMoney(lines[index])) continue;
      const reading = readTotalLine(lines[index], null);
      if (!reading) continue;
      judgeTotal(reading, firstMoneyLine, index, 2);
      break;
    }
  }
  return result;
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
      console.warn("[NVU SCS OCR] createImageBitmap fallback", error);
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

const resolveReferenceViewport = (
  width: number,
  height: number,
): ReferenceViewport => {
  const aspectRatio = width / Math.max(1, height);

  if (aspectRatio > REFERENCE_ASPECT_RATIO) {
    const viewportWidth = height * REFERENCE_ASPECT_RATIO;
    return {
      x: (width - viewportWidth) / 2,
      y: 0,
      width: viewportWidth,
      height,
    };
  }

  // Do not vertically crop 16:10 / 4:3 desktop screenshots. SCS renders its
  // delivery UI across the real game viewport in those aspect ratios; treating
  // the extra height as letterboxing shifts the route/distance rows downward.
  // This was the reason the same image worked on 16:9 mobile captures but the
  // desktop OCR could read the reward while missing or misreading distance.
  return { x: 0, y: 0, width, height };
};

const percentile = (
  histogram: Uint32Array,
  total: number,
  ratio: number,
): number => {
  const target = Math.max(1, Math.floor(total * ratio));
  let accumulated = 0;

  for (let index = 0; index < histogram.length; index += 1) {
    accumulated += histogram[index];
    if (accumulated >= target) return index;
  }

  return 255;
};

const buildPreparedCrop = (
  decoded: DecodedImage,
  region: CropRegion,
): HTMLCanvasElement => {
  const viewport = resolveReferenceViewport(decoded.width, decoded.height);

  const sourceX = Math.round(viewport.x + viewport.width * region.x);
  const sourceY = Math.round(viewport.y + viewport.height * region.y);
  const sourceWidth = Math.max(1, Math.round(viewport.width * region.width));
  const sourceHeight = Math.max(1, Math.round(viewport.height * region.height));

  const requestedScale = region.targetWidth / sourceWidth;
  const scale = Math.min(
    region.maxScale,
    Math.max(region.minScale, requestedScale),
  );
  const border = 28;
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
    210,
    Math.max(160, percentile(histogram, totalPixels, 0.9)),
  );

  // SCS summary screens use bright text over gray/dark rows. Convert only the
  // bright glyphs to black and everything else to white for a clean OCR line.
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
};

// Janela do resumo inteiro (rota, km, tabela de recompensas e Total) para a leitura por palavras.
const SUMMARY_WORDS_CROP: CropRegion = {
  x: 0.20,
  y: 0.15,
  width: 0.60,
  height: 0.70,
  targetWidth: 1800,
  minScale: 2,
  maxScale: 4,
};

/**
 * Binariza pelo canal MAIS FORTE da cor (não pelo brilho). O resumo usa texto verde
 * (dinheiro), laranja (km, nível) e branco sobre cinza escuro; o brilho do verde fica
 * abaixo do limite do recorte padrão e o texto sumia, deixando a leitura toda vazia.
 */
const buildWordsCanvas = (
  decoded: DecodedImage,
  region: CropRegion,
  threshold: number,
): { canvas: HTMLCanvasElement; sourceX: number; sourceY: number; scale: number; border: number; frameWidth: number; usedThreshold: number } => {
  const viewport = resolveReferenceViewport(decoded.width, decoded.height);
  const sourceX = Math.round(viewport.x + viewport.width * region.x);
  const sourceY = Math.round(viewport.y + viewport.height * region.y);
  const sourceWidth = Math.max(1, Math.round(viewport.width * region.width));
  const sourceHeight = Math.max(1, Math.round(viewport.height * region.height));
  const scale = Math.min(region.maxScale, Math.max(region.minScale, region.targetWidth / sourceWidth));
  const border = 28;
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
  context.drawImage(decoded.source, sourceX, sourceY, sourceWidth, sourceHeight, border, border, targetWidth, targetHeight);

  const imageData = context.getImageData(border, border, targetWidth, targetHeight);
  let usedThreshold = threshold;
  if (threshold <= 0) {
    // Limite por imagem (Otsu sobre o canal mais forte). Um valor fixo falha em prints mais escuros,
    // mais claros ou muito comprimidos; mantido dentro de uma faixa segura para não virar ruído.
    const histogram = new Uint32Array(256);
    for (let index = 0; index < imageData.data.length; index += 4) {
      histogram[Math.max(imageData.data[index], imageData.data[index + 1], imageData.data[index + 2])] += 1;
    }
    const total = targetWidth * targetHeight;
    let sumAll = 0;
    for (let level = 0; level < 256; level += 1) sumAll += level * histogram[level];
    let weightBackground = 0;
    let sumBackground = 0;
    let bestVariance = -1;
    let best = 120;
    for (let level = 0; level < 256; level += 1) {
      weightBackground += histogram[level];
      if (!weightBackground) continue;
      const weightForeground = total - weightBackground;
      if (!weightForeground) break;
      sumBackground += level * histogram[level];
      const meanBackground = sumBackground / weightBackground;
      const meanForeground = (sumAll - sumBackground) / weightForeground;
      const variance = weightBackground * weightForeground * (meanBackground - meanForeground) ** 2;
      if (variance > bestVariance) { bestVariance = variance; best = level; }
    }
    usedThreshold = Math.min(175, Math.max(85, best));
  }
  for (let index = 0; index < imageData.data.length; index += 4) {
    const strongest = Math.max(imageData.data[index], imageData.data[index + 1], imageData.data[index + 2]);
    const output = strongest >= usedThreshold ? 0 : 255;
    imageData.data[index] = output;
    imageData.data[index + 1] = output;
    imageData.data[index + 2] = output;
    imageData.data[index + 3] = 255;
  }
  context.putImageData(imageData, border, border);
  return { canvas, sourceX, sourceY, scale, border, frameWidth: viewport.width, usedThreshold };
};

/** Lê o resumo por palavras (com posição) e devolve só o que passou nas regras rígidas. */
const readSummaryByWords = async (
  worker: any,
  decoded: DecodedImage,
  need: { route: boolean; distance: boolean; value: boolean },
  shouldStop: () => boolean = () => false,
): Promise<ScsSummaryReading> => {
  const tesseractModule: any = await import("tesseract.js");
  const Tesseract: any = tesseractModule.default || tesseractModule;
  const PSM = Tesseract.PSM || tesseractModule.PSM || {};
  const merged: ScsSummaryReading = { origin: null, destination: null, distanceKm: null, sourceDistanceUnit: null, value: null };
  const kmReads: ScsKmRead[] = [];
  let moneyTable: ScsMoneyTable | null = null;

  // 1ª passada com o limite automático; as seguintes só rodam se faltar campo, em torno desse limite.
  let baseThreshold = 0;
  for (const offset of [0, 35, -30]) {
    if (shouldStop()) break;
    const requested = offset === 0 ? 0 : Math.min(190, Math.max(70, baseThreshold + offset));
    const { canvas, sourceX, sourceY, scale, border, frameWidth, usedThreshold: threshold } = buildWordsCanvas(decoded, SUMMARY_WORDS_CROP, requested);
    if (offset === 0) baseThreshold = threshold;
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SINGLE_BLOCK ?? "6",
      tessedit_char_whitelist: "",
      preserve_interword_spaces: "1",
      user_defined_dpi: "300",
    });
    const result = await withTimeout<any>(worker.recognize(canvas, {}, { blocks: true }), OCR_WORDS_TIMEOUT_MS, OCR_STEP_TIMEOUT_MESSAGE);
    const words: ScsOcrWord[] = [];
    for (const block of result?.data?.blocks || []) {
      for (const paragraph of block.paragraphs || []) {
        for (const line of paragraph.lines || []) {
          for (const word of line.words || []) {
            words.push({
              text: String(word.text || "").trim(),
              conf: Number(word.confidence) || 0,
              x: Math.round(sourceX + (word.bbox.x0 - border) / scale),
              y: Math.round(sourceY + (word.bbox.y0 - border) / scale),
              w: Math.round((word.bbox.x1 - word.bbox.x0) / scale),
              h: Math.round((word.bbox.y1 - word.bbox.y0) / scale),
            });
          }
        }
      }
    }
    const reading = parseScsSummaryWords(words, frameWidth);
    if ((globalThis as { __NVU_OCR_DEBUG?: boolean }).__NVU_OCR_DEBUG) console.log("[NVU SCS OCR] words dump", JSON.stringify(words.map((w) => [w.text, w.conf, w.x, w.y])));
    if (!merged.origin && reading.origin) { merged.origin = reading.origin; merged.destination = reading.destination; }
    if (!merged.distanceKm && reading.distanceKm) { merged.distanceKm = reading.distanceKm; merged.sourceDistanceUnit = reading.sourceDistanceUnit; }
    if (!merged.value && reading.value) merged.value = reading.value;
    kmReads.push(...(reading.kmReads || []));
    if (reading.moneyTable) moneyTable = reading.moneyTable;
    console.log("[NVU SCS OCR] words pass", { threshold, words: words.length, ...reading });
    const done = (!need.route || merged.origin) && (!need.distance || merged.distanceKm) && (!need.value || merged.value);
    if (done) break;
  }

  // Km: se as duas posições divergiram (ex.: 618 no topo e 616 na tabela), relê só aqueles
  // números, bem ampliados, e decide por votação. Nunca inventa dígito: empate = campo vazio.
  if (need.distance && !merged.distanceKm && kmReads.length) {
    const viewport = resolveReferenceViewport(decoded.width, decoded.height);
    const votes: ScsKmRead[] = [...kmReads];
    const seen = new Set<string>();
    for (const read of kmReads) {
      if (!read.box) continue;
      const boxKey = `${read.location}:${read.box.x}:${read.box.y}`;
      if (seen.has(boxKey)) continue;
      seen.add(boxKey);
      const pad = Math.max(3, Math.round(read.box.h * 0.35));
      const region: CropRegion = {
        x: (read.box.x - pad - viewport.x) / viewport.width,
        y: (read.box.y - pad - viewport.y) / viewport.height,
        width: (read.box.w + pad * 2) / viewport.width,
        height: (read.box.h + pad * 2) / viewport.height,
        targetWidth: 900,
        minScale: 4,
        maxScale: 8,
      };
      for (const threshold of [baseThreshold, baseThreshold + 30, Math.max(70, baseThreshold - 20)]) {
        if (shouldStop()) break;
        const crop = buildWordsCanvas(decoded, region, threshold);
        await worker.setParameters({
          tessedit_pageseg_mode: PSM.SINGLE_LINE ?? "7",
          tessedit_char_whitelist: "0123456789., kmKMilesILES",
          preserve_interword_spaces: "1",
          user_defined_dpi: "300",
        });
        const text = (await withTimeout<any>(worker.recognize(crop.canvas), OCR_STEP_TIMEOUT_MS, OCR_STEP_TIMEOUT_MESSAGE))?.data?.text || "";
        const strict = extractStrictDistanceFromText(text);
        if (strict.distanceKm && strict.sourceDistanceUnit) {
          votes.push({ location: read.location, km: strict.distanceKm, unit: strict.sourceDistanceUnit, conf: 100, box: read.box });
        }
      }
    }
    const decided = resolveKmVotes(votes);
    console.log("[NVU SCS OCR] km votes", votes.map((v) => `${v.location}:${v.km}${v.unit}`), decided);
    if (decided) { merged.distanceKm = decided.km; merged.sourceDistanceUnit = decided.unit; }
  }

  // Valor: se a soma das linhas não fechou (um dígito mal lido), relê cada célula de dinheiro, bem ampliada, e
  // decide por votação por célula. Só aceita se todas têm maioria clara e a soma bate com o Total.
  if (need.value && !merged.value && moneyTable && !shouldStop()) {
    const table: ScsMoneyTable = moneyTable;
    const viewport = resolveReferenceViewport(decoded.width, decoded.height);
    const rereads: Record<string, number[]> = {};
    for (const cell of [table.total, ...table.rows]) {
      if (!cell.box || shouldStop()) continue;
      const pad = Math.max(3, Math.round(cell.box.h * 0.35));
      const region: CropRegion = {
        x: (cell.box.x - pad - viewport.x) / viewport.width,
        y: (cell.box.y - pad - viewport.y) / viewport.height,
        width: (cell.box.w + pad * 2) / viewport.width,
        height: (cell.box.h + pad * 2) / viewport.height,
        targetWidth: 700,
        minScale: 4,
        maxScale: 8,
      };
      const key = `${cell.role}:${cell.index}`;
      rereads[key] = [];
      for (const threshold of [baseThreshold, baseThreshold + 30, Math.max(70, baseThreshold - 20)]) {
        if (shouldStop()) break;
        const crop = buildWordsCanvas(decoded, region, threshold);
        await worker.setParameters({
          tessedit_pageseg_mode: PSM.SINGLE_LINE ?? "7",
          tessedit_char_whitelist: "0123456789.,+-€$£ ",
          preserve_interword_spaces: "1",
          user_defined_dpi: "300",
        });
        const text: string = (await withTimeout<any>(worker.recognize(crop.canvas), OCR_STEP_TIMEOUT_MS, OCR_STEP_TIMEOUT_MESSAGE))?.data?.text || "";
        const token = text.replace(/(\d)\s+(\d{3})\b/g, "$1$2").match(/\d[\d.,]*/)?.[0];
        const amount = token ? digitsOnly(token) : null;
        if (amount !== null) rereads[key].push(amount);
      }
    }
    const decided = resolveMoneyVotes(table, rereads);
    console.log("[NVU SCS OCR] money votes", JSON.stringify({ total: table.total.amount, rows: table.rows.map((row) => row.amount), rereads, decided }));
    if (decided) merged.value = decided;
  }
  return merged;
};

const ocrLogger = (message: { status: string; progress?: number }) => {
  if (message.status === "recognizing text") {
    console.log(
      "[NVU SCS OCR] progress",
      Math.round((message.progress || 0) * 100),
    );
  }
};

// O motor e o modelo de idioma vão empacotados no app (public/tesseract e public/tessdata), como no
// GTO. Sem isso o Tesseract baixava worker e núcleo (vários MB) do CDN a cada leitura: lento no 4G e
// impossível offline.
// Cada leitura tem limite próprio e a leitura inteira tem um orçamento (ver extractScsTripData): o app
// nunca fica esperando o OCR indefinidamente; o que já foi lido é aproveitado e o resto fica manual.
const OCR_STEP_TIMEOUT_MS = 15_000;
const OCR_WORDS_TIMEOUT_MS = 25_000;
const OCR_STEP_TIMEOUT_MESSAGE = "A leitura do print demorou demais neste aparelho.";

const LOCAL_TESSERACT_WORKER_PATH = "/tesseract/worker.min.js";
const LOCAL_TESSERACT_CORE_PATH = "/tesseract/core";

const createLocalWorker = async () => {
  const tesseractModule: any = await withTimeout(
    import("tesseract.js"),
    8_000,
    "O mecanismo de leitura demorou para iniciar.",
  );
  const Tesseract: any = tesseractModule.default || tesseractModule;
  const createWorker = Tesseract.createWorker || tesseractModule.createWorker;

  if (typeof createWorker !== "function") {
    throw new Error("Worker OCR indisponível.");
  }

  try {
    return await withTimeout(
      createWorker("eng", 1, {
        workerPath: LOCAL_TESSERACT_WORKER_PATH,
        corePath: LOCAL_TESSERACT_CORE_PATH,
        langPath: LOCAL_TESSDATA_PATH,
        gzip: false,
        logger: ocrLogger,
      }),
      15_000,
      "O modelo OCR local demorou para carregar.",
    );
  } catch (localModelError) {
    // Compatibilidade: só se os arquivos locais falharem. Cai para o padrão do Tesseract.
    console.warn("[NVU SCS OCR] local model fallback", localModelError);
    return withTimeout(createWorker("eng", 1, { logger: ocrLogger }), 20_000, "O modelo OCR demorou para carregar.");
  }
};

const recognizeSingleLine = async (
  worker: any,
  image: HTMLCanvasElement,
  whitelist = "",
): Promise<string> => {
  const tesseractModule: any = await import("tesseract.js");
  const Tesseract: any = tesseractModule.default || tesseractModule;
  const PSM = Tesseract.PSM || tesseractModule.PSM || {};

  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SINGLE_LINE ?? "7",
    tessedit_char_whitelist: whitelist,
    preserve_interword_spaces: "1",
    user_defined_dpi: "300",
  });

  const result = await withTimeout<any>(worker.recognize(image), OCR_STEP_TIMEOUT_MS, OCR_STEP_TIMEOUT_MESSAGE);
  return result?.data?.text || "";
};

const recognizeSparseDistance = async (
  worker: any,
  image: HTMLCanvasElement,
): Promise<string> => {
  const tesseractModule: any = await import("tesseract.js");
  const Tesseract: any = tesseractModule.default || tesseractModule;
  const PSM = Tesseract.PSM || tesseractModule.PSM || {};

  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SPARSE_TEXT ?? "11",
    // Do not offer letter aliases for the numeric part. If a digit cannot be
    // recognized as a digit, that read must not be used for automatic fill.
    tessedit_char_whitelist: "0123456789., kmKMilesILES",
    preserve_interword_spaces: "1",
    user_defined_dpi: "300",
  });

  const result = await withTimeout<any>(worker.recognize(image), OCR_STEP_TIMEOUT_MS, OCR_STEP_TIMEOUT_MESSAGE);
  return result?.data?.text || "";
};

const recognizeTextBlock = async (
  worker: any,
  image: HTMLCanvasElement,
): Promise<string> => {
  const tesseractModule: any = await import("tesseract.js");
  const Tesseract: any = tesseractModule.default || tesseractModule;
  const PSM = Tesseract.PSM || tesseractModule.PSM || {};

  await worker.setParameters({
    tessedit_pageseg_mode: PSM.SPARSE_TEXT ?? PSM.AUTO ?? "11",
    tessedit_char_whitelist: "",
    preserve_interword_spaces: "1",
    user_defined_dpi: "300",
  });

  const result = await withTimeout<any>(worker.recognize(image), OCR_STEP_TIMEOUT_MS, OCR_STEP_TIMEOUT_MESSAGE);
  return result?.data?.text || "";
};

export interface ScsOcrOptions {
  /** Cancela a leitura (troca de imagem, duplicada, envio manual). O que já foi lido é descartado. */
  signal?: AbortSignal;
  /** Orçamento total de tempo; passado dele devolve só o que já foi confirmado. */
  deadlineMs?: number;
}

const DEFAULT_SCS_OCR_DEADLINE_MS = 40_000;

export async function extractScsTripData(
  file: File,
  simulatorCode: string,
  options: ScsOcrOptions = {},
): Promise<ScsTripOcrResult | null> {
  if (simulatorCode !== "ATS" && simulatorCode !== "ETS2") {
    return null;
  }

  let decoded: DecodedImage | null = null;
  let worker: any = null;
  const startedAt = Date.now();
  const deadline = startedAt + (options.deadlineMs ?? DEFAULT_SCS_OCR_DEADLINE_MS);
  const aborted = () => Boolean(options.signal?.aborted);
  const outOfTime = () => Date.now() > deadline;
  const shouldStop = () => aborted() || outOfTime();
  const marks: Record<string, number> = {};
  const mark = (name: string) => { marks[name] = Date.now() - startedAt; };

  try {
    console.log("[NVU SCS OCR] start", simulatorCode, file.name, file.size);
    decoded = await decodeImage(file);

    if (decoded.width < 640 || decoded.height < 360) {
      console.warn("[NVU SCS OCR] image too small", decoded.width, decoded.height);
      return null;
    }

    const routeCanvas = buildPreparedCrop(decoded, ROUTE_CROP);
    mark("decoded");
    worker = await createLocalWorker();
    mark("worker");
    if (aborted()) return null;

    const routeText = await recognizeSingleLine(worker, routeCanvas);
    mark("route");
    let route = extractRouteFromText(routeText);
    let distance: { distanceKm: number | null; sourceDistanceUnit: "km" | "mi" | null } = { distanceKm: null, sourceDistanceUnit: null };
    let value: string | null = null;
    let distanceText = "";
    let distanceSparseText = "";
    let distanceRewardText = "";
    let distanceRewardSparseText = "";
    let valueText = "";
    let desktopRouteText = "";
    let summaryFallbackText = "";

    // Leituras por recortes fixos: validadas em campo para o resumo do caminhão.
    const readFixedCrops = async (wanted: { distance: boolean; value: boolean }) => {
      if (wanted.distance && !shouldStop()) {
        const distanceCanvas = buildPreparedCrop(decoded as DecodedImage, DISTANCE_CROP);
        const rewardDistanceCanvas = buildPreparedCrop(decoded as DecodedImage, DISTANCE_REWARD_CROP);
        distanceText = await recognizeSingleLine(worker, distanceCanvas, "0123456789., kmKMilesILES");
        distanceSparseText = shouldStop() ? "" : await recognizeSparseDistance(worker, distanceCanvas);
        distanceRewardText = shouldStop() ? "" : await recognizeSingleLine(worker, rewardDistanceCanvas, "0123456789., kmKMilesILES");
        distanceRewardSparseText = shouldStop() ? "" : await recognizeSparseDistance(worker, rewardDistanceCanvas);
        // Autofill de distância continua rígido: só com leituras que concordam. Blocos amplos nunca
        // fornecem número (foi o que gerou o 117 -> 4117).
        distance = resolveStrictDistanceReadings(distanceText, distanceSparseText, distanceRewardText, distanceRewardSparseText);
        mark("distanceCrops");
      }
      if (wanted.value && !shouldStop()) {
        const valueCanvas = buildPreparedCrop(decoded as DecodedImage, VALUE_CROP);
        valueText = await recognizeSingleLine(worker, valueCanvas, "0123456789OoQIl|!SsBb.,$€£ ");
        value = extractValueFromText(valueText);
        mark("valueCrop");
      }
    };

    const routeRecognized = Boolean(route.origin && route.destination);
    if (routeRecognized) {
      // Resumo no formato conhecido (caminhão): caminho de sempre.
      await readFixedCrops({ distance: true, value: true });
    }

    // Resumo que os recortes fixos não alcançam (ônibus, texto verde/laranja, outra escala de
    // interface): leitura por palavras. Se a rota nem foi reconhecida, os recortes fixos de km e
    // valor também falhariam; vai direto às palavras e só volta a eles se algo ficar vazio.
    const needAfterFirst = () => ({
      route: !route.origin || !route.destination,
      distance: !distance.distanceKm,
      value: !value,
    });
    let need = needAfterFirst();
    if ((need.route || need.distance || need.value) && !shouldStop()) {
      try {
        const byWords = await readSummaryByWords(worker, decoded, need, shouldStop);
        if (need.route && byWords.origin && byWords.destination) route = { origin: byWords.origin, destination: byWords.destination };
        if (need.distance && byWords.distanceKm) distance = { distanceKm: byWords.distanceKm, sourceDistanceUnit: byWords.sourceDistanceUnit };
        if (need.value && byWords.value) value = byWords.value;
      } catch (wordsError) {
        console.warn("[NVU SCS OCR] words fallback failed", wordsError);
      }
      mark("words");
    }

    if (!routeRecognized) {
      need = needAfterFirst();
      // Km pelos recortes fixos continua valendo (exige duas leituras iguais). O VALOR por recorte fixo só vale
      // no layout do caminhão (rota reconhecida): em outra tela o recorte cai em outro texto e já devolveu lixo.
      if (need.distance && !shouldStop()) {
        try { await readFixedCrops({ distance: true, value: false }); }
        catch (cropError) { console.warn("[NVU SCS OCR] fixed crops fallback failed", cropError); }
      }
    }

    // Rota: blocos de texto só se ainda estiver vazia (texto livre, sem risco de número inventado).
    if ((!route.origin || !route.destination) && !shouldStop()) {
      try {
        const summaryCanvas = buildPreparedCrop(decoded, SUMMARY_FALLBACK_CROP);
        summaryFallbackText = await recognizeTextBlock(worker, summaryCanvas);
        const summaryRoute = extractRouteFromText(summaryFallbackText);
        if (summaryRoute.origin && summaryRoute.destination) route = summaryRoute;
        if ((!route.origin || !route.destination) && !shouldStop()) {
          const desktopRouteCanvas = buildPreparedCrop(decoded, ROUTE_DESKTOP_CROP);
          desktopRouteText = await recognizeTextBlock(worker, desktopRouteCanvas);
          const desktopRoute = extractRouteFromText(desktopRouteText);
          if (desktopRoute.origin && desktopRoute.destination) route = desktopRoute;
        }
      } catch (routeError) {
        console.warn("[NVU SCS OCR] route blocks failed", routeError);
      }
      mark("routeBlocks");
    }

    if (aborted()) return null;

    console.log("[NVU SCS OCR] text", {
      simulatorCode,
      route: cleanOcrLine(routeText),
      distanceSingle: cleanOcrLine(distanceText),
      distanceSparse: cleanOcrLine(distanceSparseText),
      rewardDistanceSingle: cleanOcrLine(distanceRewardText),
      rewardDistanceSparse: cleanOcrLine(distanceRewardSparseText),
      value: cleanOcrLine(valueText),
      desktopRoute: cleanOcrLine(desktopRouteText),
      summaryFallback: cleanOcrLine(summaryFallbackText),
    });
    console.log("[NVU SCS OCR] result", { ...route, ...distance, value });
    console.log("[NVU SCS OCR] timing (ms)", { ...marks, total: Date.now() - startedAt, outOfTime: outOfTime() });

    return {
      origin: route.origin,
      destination: route.destination,
      distanceKm: distance.distanceKm,
      sourceDistanceUnit: distance.sourceDistanceUnit,
      value,
    };
  } catch (error) {
    console.error("[NVU SCS OCR] error", error);
    return null;
  } finally {
    decoded?.cleanup();
    if (worker) {
      try {
        await withTimeout(worker.terminate(), 3_000, "Tempo excedido ao encerrar OCR.");
      } catch (terminateError) {
        console.warn("[NVU SCS OCR] worker terminate", terminateError);
      }
    }
  }
}

export const __scsOcrTestUtils = {
  parseScsSummaryWords,
  resolveKmVotes,
  resolveMoneyVotes,
  extractRouteFromText,
  extractDistanceFromText,
  extractStrictDistanceFromText,
  resolveStrictDistanceReadings,
  extractValueFromText,
  replaceLikelyDigitConfusions,
};
