/**
 * Posição do participante no agregado OFICIAL de ranking (lógica pura, sem Firestore).
 *
 * Espelha a ordenação do app (valor desc, viagens desc, nome pt-BR, id) e a regra de moeda do agregado v5:
 * só há valor comparável quando todos os participantes têm UMA moeda, sem valores faltando nem viagens sem moeda.
 * Fora disso o valor é 0 para todos e a ordem cai para viagens/nome — igual à tela.
 *
 * Limite assumido (documentado): o agregado já vem filtrado por empresa elegível na última reconciliação, mas a tela ainda
 * refiltra com os vínculos e nomes ao vivo. Por isso este resumo serve para o assistente de voz (que fala só de forma
 * qualitativa) e nunca substitui a tela de Ranking.
 */
export const RANKING_STANDING_SCHEMA_VERSION = 5;
/** Posição lida de um agregado mais velho que isto não é "atual": o assistente fica em silêncio sobre o ranking. */
export const RANKING_STANDING_MAX_AGE_MS = 6 * 60 * 60 * 1000;

export type StandingSubjectKind = "driver" | "company";
export type StandingStatus = "ready" | "missing" | "stale" | "unsupported";

type Stat = {
  trips?: unknown; val?: unknown; name?: unknown;
  currencyTotals?: unknown; currencyTripCounts?: unknown;
  currencyMissingValueTrips?: unknown; currencyUnresolvedTrips?: unknown;
};
export type StandingAggregate = {
  schemaVersion?: unknown; complete?: unknown; periodTimeZone?: unknown; periodPolicy?: unknown;
  companies?: unknown; drivers?: unknown;
};

export type StandingResult = {
  status: StandingStatus;
  position: number | null;
  total: number;
  ranked: boolean;
};

const num = (value: unknown): number => { const n = Number(value); return Number.isFinite(n) && n > 0 ? n : 0; };
const map = (value: unknown): Record<string, number> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([key]) => key).map(([key, raw]) => [key, num(raw)]));
};
const stats = (value: unknown): Array<[string, Stat]> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  return Object.entries(value as Record<string, unknown>).filter((entry): entry is [string, Stat] =>
    Boolean(entry[0]) && Boolean(entry[1]) && typeof entry[1] === "object");
};

type Row = { id: string; name: string; trips: number; val: number };

function rank(entries: Array<[string, Stat]>): Row[] {
  const currencies = new Set<string>();
  let unresolved = 0, missing = 0;
  entries.forEach(([, stat]) => {
    Object.keys(map(stat.currencyTotals)).forEach(code => currencies.add(code));
    Object.keys(map(stat.currencyTripCounts)).forEach(code => currencies.add(code));
    unresolved += num(stat.currencyUnresolvedTrips); missing += num(stat.currencyMissingValueTrips);
  });
  const comparable = currencies.size === 1 && unresolved === 0 && missing === 0 ? [...currencies][0] : "";
  return entries.map(([id, stat]) => ({
    id, name: typeof stat.name === "string" ? stat.name : "", trips: Math.trunc(num(stat.trips)),
    val: comparable ? map(stat.currencyTotals)[comparable] || 0 : 0,
  })).sort((left, right) => {
    if (right.val !== left.val) return right.val - left.val;
    if (right.trips !== left.trips) return right.trips - left.trips;
    const byName = left.name.localeCompare(right.name, "pt-BR", { sensitivity: "base", numeric: true });
    return byName || left.id.localeCompare(right.id);
  });
}

/** Idade (ms) do agregado a partir dos carimbos do documento; 0/ausente = desconhecida. */
export function aggregateAgeMs(nowMs: number, ...stampsMs: number[]): number | null {
  const newest = Math.max(0, ...stampsMs.filter(value => Number.isFinite(value) && value > 0));
  return newest > 0 ? Math.max(0, nowMs - newest) : null;
}

/**
 * `ageMs` nulo (sem carimbo) conta como velho: nunca se afirma posição de um agregado de idade desconhecida.
 * Participante ausente de um agregado completo = `ranked:false` (não apareceu no período), nunca uma posição inventada.
 */
export function computeStanding(doc: StandingAggregate | null | undefined, kind: StandingSubjectKind, subjectId: string,
  ageMs: number | null, maxAgeMs = RANKING_STANDING_MAX_AGE_MS): StandingResult {
  const none = (status: StandingStatus): StandingResult => ({ status, position: null, total: 0, ranked: false });
  if (!doc) return none("missing");
  if (doc.schemaVersion !== RANKING_STANDING_SCHEMA_VERSION || doc.complete !== true) return none("unsupported");
  if (ageMs === null || ageMs > maxAgeMs) return none("stale");
  const rows = rank(stats(kind === "driver" ? doc.drivers : doc.companies));
  if (rows.length === 0) return none("missing");
  const index = rows.findIndex(row => row.id === subjectId);
  return { status: "ready", position: index >= 0 ? index + 1 : null, total: rows.length, ranked: index >= 0 };
}

/**
 * Participantes do agregado na ordem oficial (para premiar posições de um período JÁ FECHADO). Só devolve algo de um agregado
 * completo e do schema atual; sem isso, não há classificação confirmada.
 */
export function rankedParticipants(doc: StandingAggregate | null | undefined, kind: StandingSubjectKind): Array<{ id: string; trips: number; val: number }> | null {
  if (!doc || doc.schemaVersion !== RANKING_STANDING_SCHEMA_VERSION || doc.complete !== true) return null;
  return rank(stats(kind === "driver" ? doc.drivers : doc.companies)).filter(row => row.trips > 0).map(({ id, trips, val }) => ({ id, trips, val }));
}

