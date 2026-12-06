/**
 * Competições — tipos e regras de EXIBIÇÃO no aplicativo. O servidor é quem decide (identidade, permissão, passe, resultado, dinheiro);
 * aqui só se lê o que ele gravou e se decide quais botões aparecer. A classificação espelha `functions/src/competitionPolicy.ts` (um teste
 * compara os dois), para que progresso, classificação provisória e resultado nunca divirjam.
 */
import { normalizeMoney, normalizeProjection, type MoneyInfo, type MoneyProjection } from "./competitionMoney";

export type Modality = "duel" | "pairs" | "companies" | "event";
export type Status = "draft" | "invited" | "confirmed" | "live" | "preliminary" | "review" | "completed" | "cancelled" | "declined" | "expired";
export type Outcome = "win" | "loss" | "draw";
export type TrailerRule = "any" | "required" | "none";

/** Como se vence: mais viagens no período, corrida (quem chega primeiro às N viagens) ou maior faturamento. */
export type ScoringMode = "trips" | "race" | "revenue";
/** Categoria do veículo da Garagem: o adversário pode usar outro veículo, desde que da mesma categoria. */
export type VehicleCategory = "truck" | "carreta" | "bus";
export const VEHICLE_CATEGORIES: readonly VehicleCategory[] = ["truck", "carreta", "bus"];
export const VEHICLE_CATEGORY_LABEL: Record<VehicleCategory, string> = { truck: "Truck", carreta: "Carreta", bus: "Ônibus" };
export const isVehicleCategory = (value: unknown): value is VehicleCategory => typeof value === "string" && (VEHICLE_CATEGORIES as readonly string[]).includes(value);
export type Terms = {
  simulatorId: string; tripGoal: number; startsAtMs: number; endsAtMs: number;
  mode: ScoringMode; /** viagem acima deste valor (centavos da moeda do jogo) não conta; null = sem teto (só desafios criados antes do valor mínimo) */ valueCapCents: number | null;
  /** viagem abaixo deste valor (centavos da moeda do jogo) não conta; null = sem mínimo */ minValueCents: number | null;
  transport: { cargoType: string; notes: string; trailerRule: TrailerRule };
  vehicles: { mode: "any" | "models"; models: string[] };
  /** Categoria exigida de todos (do veículo da Garagem de quem criou); "" = desafio antigo, sem categoria */ vehicleCategory: VehicleCategory | "";
};
export type VehicleRef = { vehicleId: string; companyId: string; name: string; plate: string; simulatorId: string; registeredAtMs: number };
export type Member = {
  uid: string; name: string; photoURL: string; companyId: string; companyName: string; team: "" | "A" | "B"; representative: boolean;
  response: "pending" | "accepted" | "declined"; acceptedVersion: number; presenceVersion: number; presenceAtMs: number; vehicle: VehicleRef | null;
  /** veículo da Garagem escolhido ao criar/aceitar (a presença registra o definitivo) */ preferredVehicle?: {
    vehicleId: string; name: string; category: VehicleCategory;
    /** de quem é a foto publicada na Garagem e em qual simulador (desde a 1.0.665; nos desafios antigos fica sem) */ photoOwnerId?: string; simulatorId?: string;
  } | null;
};
export type StandingEntry = { id: string; kind: "driver" | "team" | "company"; label: string; valid: number; valueCents?: number; finishedAtMs?: number; position: number; outcome: Outcome; contributions?: { uid: string; name: string; valid: number; valueCents?: number }[] };
export type ResultDoc = {
  status: "preliminary" | "final"; computedAtMs: number; publishedAtMs: number; contestUntilMs: number; standing: StandingEntry[]; tie: boolean; winnerIds: string[];
  contests: { id: string; byUid: string; atMs: number; reason: string; status: "open" | "resolved"; decision?: string }[]; homologatedBy?: string; homologatedAtMs?: number;
};
export type Proposal = { id: string; version: number; proposedBy: string; atMs: number; terms: Terms; aspects: string[]; replace: { from: string; to: string; member: Member }[]; acceptances: Record<string, boolean> };
export type EventInfo = { capacity: number; mode: "fee" | "sponsored" | "pot"; /** evento com pote: valor da inscrição em centavos (0 nos demais) */ entryCents: number; title: string; description: string; prize: { totalCents: number; shares: number[]; sponsorName: string; funded: boolean } | null; feeCents: number | null; sponsorName: string; /** cartaz do evento (imagem publicada pela organização); vazio quando não há */ posterUrl: string };
export type Competition = {
  id: string; kind: "challenge" | "event"; modality: Modality; status: Status; title: string; createdBy: string; createdAtMs: number; updatedAtMs: number; version: number; terms: Terms;
  members: Record<string, Member>; participantIds: string[]; invitedIds: string[]; companyIds: string[]; companyAuth: Record<string, { status: "pending" | "authorized" | "denied"; byUid: string; atMs: number; version: number }>;
  proposal: Proposal | null; passes: Record<string, string>; event: EventInfo | null; startedAtMs: number; endedAtMs: number; closedReason: string; result: ResultDoc | null; resultByUid: Record<string, Outcome>;
  acceptedVersions: { version: number; atMs: number; acceptedBy: string[] }[];
  /** Dinheiro (desafio com valor ou evento com pote): retrato gravado no nascimento, retenções por pessoa e liquidação. null = sem dinheiro. */
  money: MoneyInfo | null; /** prévia do que cada pessoa recebe com o resultado atual (só com dinheiro) */ moneyProjection: MoneyProjection | null;
  /** Sala aberta: o desafio ainda procura adversário entre motoristas reais (some da busca quando a vaga é preenchida). */ open: boolean;
};
/** Viagem que contou (Modo PRO validada): é o que a sala mostra por participante. Sem valores em dinheiro. */
export type TripRecord = { tripId: string; atMs: number; origin: string; destination: string; km: number | null; vehicleName: string; plate: string };
export type ProgressRow = { valid: number; awaiting: number; lastTripAtMs: number; updatedAtMs: number; valueCents: number; times: number[]; trips: TripRecord[] };
export type Progress = { members: Record<string, ProgressRow>; updatedAtMs: number; frozen: boolean };

const num = (value: unknown, fallback = 0): number => typeof value === "number" && Number.isFinite(value) ? value : fallback;
const str = (value: unknown): string => typeof value === "string" ? value : "";

const normalizeTerms = (raw: unknown): Terms => { const t = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>; return { simulatorId: str(t.simulatorId), tripGoal: num(t.tripGoal), startsAtMs: num(t.startsAtMs), endsAtMs: num(t.endsAtMs), mode: t.mode === "race" || t.mode === "revenue" ? t.mode : "trips", valueCapCents: typeof t.valueCapCents === "number" && t.valueCapCents > 0 ? t.valueCapCents : null, minValueCents: typeof t.minValueCents === "number" && t.minValueCents > 0 ? t.minValueCents : null, transport: { cargoType: str(t.transport?.cargoType), notes: str(t.transport?.notes), trailerRule: t.transport?.trailerRule || "any" }, vehicles: { mode: t.vehicles?.mode === "models" ? "models" : "any", models: Array.isArray(t.vehicles?.models) ? t.vehicles.models.map(String) : [] }, vehicleCategory: isVehicleCategory(t.vehicleCategory) ? t.vehicleCategory : "" } as Terms; };
const list = <T,>(value: unknown): T[] => Array.isArray(value) ? value as T[] : [];
/** Proposta gravada (inclusive as antigas, sem `replace`, `aspects` ou `acceptances`): sempre com listas e mapa, para a sala não quebrar. */
function normalizeProposal(raw: unknown, base: Terms): Proposal | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, any>;
  return { ...p, id: str(p.id), version: num(p.version, 1), proposedBy: str(p.proposedBy), atMs: num(p.atMs), terms: p.terms ? normalizeTerms(p.terms) : base, aspects: list<string>(p.aspects).map(String),
    replace: list<Record<string, any>>(p.replace).filter(r => r && typeof r === "object" && r.member && typeof r.member === "object"), acceptances: p.acceptances && typeof p.acceptances === "object" ? p.acceptances : {} } as Proposal;
}
/** Resultado gravado (inclusive os antigos, sem `contests`, `standing` ou `winnerIds`). */
function normalizeResult(raw: unknown): ResultDoc | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, any>;
  return { ...r, status: r.status === "final" ? "final" : "preliminary", computedAtMs: num(r.computedAtMs), publishedAtMs: num(r.publishedAtMs), contestUntilMs: num(r.contestUntilMs), tie: r.tie === true,
    standing: list<StandingEntry>(r.standing).filter(x => x && typeof x === "object"), winnerIds: list<string>(r.winnerIds).map(String),
    contests: list<ResultDoc["contests"][number]>(r.contests).filter(x => x && typeof x === "object") } as ResultDoc;
}

export function normalizeCompetition(id: string, data: Record<string, any>): Competition {
  const t = data.terms || {};
  return {
    id, kind: data.kind === "event" ? "event" : "challenge", modality: data.modality || "duel", status: data.status || "invited", title: str(data.title) || "Competição", createdBy: str(data.createdBy),
    createdAtMs: num(data.createdAtMs), updatedAtMs: num(data.updatedAtMs), version: num(data.version, 1),
    terms: normalizeTerms(t),
    members: data.members && typeof data.members === "object" ? data.members : {}, participantIds: Array.isArray(data.participantIds) ? data.participantIds : [], invitedIds: Array.isArray(data.invitedIds) ? data.invitedIds : [], companyIds: Array.isArray(data.companyIds) ? data.companyIds : [],
    companyAuth: data.companyAuth || {}, proposal: normalizeProposal(data.proposal, normalizeTerms(t)), passes: data.passes || {}, event: data.event ? { ...data.event, entryCents: num(data.event.entryCents), posterUrl: str(data.event.posterUrl) } : null,
    startedAtMs: num(data.startedAtMs), endedAtMs: num(data.endedAtMs), closedReason: str(data.closedReason), result: normalizeResult(data.result), resultByUid: data.resultByUid || {}, acceptedVersions: Array.isArray(data.acceptedVersions) ? data.acceptedVersions : [],
    money: normalizeMoney(data.money), moneyProjection: normalizeProjection(data.moneyProjection), open: data.open === true,
  };
}
export function normalizeProgress(data: Record<string, any> | undefined): Progress {
  const members: Record<string, ProgressRow> = {};
  for (const [uid, row] of Object.entries((data?.members || {}) as Record<string, any>)) members[uid] = {
    valid: num(row.valid), awaiting: num(row.awaiting), lastTripAtMs: num(row.lastTripAtMs), updatedAtMs: num(row.updatedAtMs), valueCents: num(row.valueCents), times: (Array.isArray(row.times) ? row.times : []).map(Number).filter(Number.isFinite),
    trips: (Array.isArray(row.trips) ? row.trips : []).filter((t: any) => t && typeof t === "object").map((t: any): TripRecord => ({ tripId: str(t.tripId), atMs: num(t.atMs), origin: str(t.origin), destination: str(t.destination), km: typeof t.km === "number" && Number.isFinite(t.km) ? t.km : null, vehicleName: str(t.vehicleName), plate: str(t.plate) })).sort((a: TripRecord, b: TripRecord) => a.atMs - b.atMs),
  };
  return { members, updatedAtMs: num(data?.updatedAtMs), frozen: num(data?.frozenAtMs) > 0 };
}

// ───────────────────────── Rótulos ─────────────────────────
export const MODALITY_LABEL: Record<Modality, string> = { duel: "Motorista × motorista", pairs: "Dupla × dupla", companies: "Empresas", event: "Evento oficial" };
export const STATUS_LABEL: Record<Status, { text: string; tone: "good" | "warn" | "muted" | "info" }> = {
  draft: { text: "Rascunho", tone: "muted" }, invited: { text: "Aguardando aceites", tone: "warn" }, confirmed: { text: "Confirmado", tone: "info" }, live: { text: "Em andamento", tone: "good" },
  preliminary: { text: "Resultado preliminar", tone: "info" }, review: { text: "Aguardando homologação", tone: "info" }, completed: { text: "Concluído", tone: "good" },
  cancelled: { text: "Cancelado", tone: "muted" }, declined: { text: "Recusado", tone: "muted" }, expired: { text: "Expirado", tone: "muted" },
};
export const OUTCOME_LABEL: Record<Outcome, string> = { win: "Vitória", loss: "Derrota", draw: "Empate" };
export const ACTIVE_STATUSES: Status[] = ["invited", "confirmed", "live", "preliminary", "review"];
export const FINISHED_STATUSES: Status[] = ["completed", "cancelled", "declined", "expired"];
export const EVENT_VISIBLE_STATUSES: Status[] = ["invited", "confirmed", "live", "preliminary", "review", "completed"];
/** Quanto tempo um convite de desafio espera resposta (espelha `LIMITS.inviteTtlMs` do servidor; um teste compara os dois). */
export const INVITE_TTL_MS = 72 * 3_600_000;
/** Até quando o convidado pode responder: o menor entre o prazo do convite e o início do desafio. */
export const inviteDeadlineMs = (c: Pick<Competition, "createdAtMs" | "terms">): number => Math.min(c.createdAtMs + INVITE_TTL_MS, c.terms.startsAtMs);
export const REPOS = { notInformed: "Não informado" } as const;
export const orNotInformed = (value: string | null | undefined): string => { const t = (value || "").trim(); return !t || /^[-–—\s]+$/.test(t) ? REPOS.notInformed : t; };
export const shortName = (value: string): string => { const words = String(value || "").trim().split(/\s+/).filter(Boolean); return words.length > 2 ? `${words[0]} ${words[words.length - 1]}` : words.join(" "); };
export const initialsOf = (name: string): string => String(name || "").split(/\s+/).map(word => word[0]).filter(Boolean).slice(0, 2).join("").toUpperCase() || "?";
export const formatMoneyCents = (cents: number): string => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format((cents || 0) / 100);

export const SCORING_LABEL: Record<ScoringMode, { name: string; short: string; rule: string }> = {
  trips: { name: "Mais viagens", short: "Mais viagens", rule: "Vence quem fizer mais viagens válidas no período." },
  race: { name: "Corrida", short: "Corrida", rule: "Vence quem chegar primeiro ao número de viagens da corrida; a ordem de chegada define as posições." },
  revenue: { name: "Faturamento", short: "Faturamento", rule: "Vence quem faturar mais no período: soma do valor lido de cada viagem válida." },
};
/** "Meta 12", "Corrida até 5" ou "Faturamento": o resumo curto do que decide a disputa. */
/** Tem número de viagens como meta? Só a corrida (e desafios antigos de "Mais viagens" que guardaram uma meta). */
export const hasGoal = (terms: Pick<Terms, "mode" | "tripGoal">): boolean => terms.mode !== "revenue" && terms.tripGoal > 0;
export const goalLabel = (terms: Pick<Terms, "mode" | "tripGoal">): string => terms.mode === "revenue" ? "Faturamento" : terms.mode === "race" ? `Corrida até ${terms.tripGoal}` : terms.tripGoal > 0 ? `Meta ${terms.tripGoal}` : "Mais viagens";
/** Máscara de valor ao digitar: milhar com ponto e centavos com vírgula ("25000" → "25.000"; "25000,5" → "25.000,5"). */
export function maskMoneyInput(input: string): string {
  const raw = String(input || "").replace(/[^\d,]/g, "");
  const comma = raw.indexOf(",");
  const intPart = (comma >= 0 ? raw.slice(0, comma) : raw).replace(/^0+(?=\d)/, "").slice(0, 10);
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  if (comma < 0) return grouped;
  return `${grouped || "0"},${raw.slice(comma + 1).replace(/,/g, "").slice(0, 2)}`;
}
/** Ao sair do campo: "25.000" vira "25.000,00" e "25.000,5" vira "25.000,50". */
export function finishMoneyInput(input: string): string {
  const masked = maskMoneyInput(input);
  if (!masked) return "";
  const [whole, cents = ""] = masked.split(",");
  return `${whole || "0"},${cents.padEnd(2, "0")}`;
}
/** Valor mínimo digitado ("10.000,00") em centavos; vazio = sem mínimo; texto inválido devolve erro para o formulário. */
export function minValueFromInput(text: string, parse: (input: string) => number | null): { cents: number | null; error: string } {
  if (!text.trim()) return { cents: null, error: "" };
  const cents = parse(text);
  return cents === null || cents < 100 || cents > 1_000_000_000 ? { cents: null, error: "Informe um valor mínimo válido (ex.: 10000,00) ou deixe em branco." } : { cents, error: "" };
}
/** Valor de centavos para o campo de digitação ("10.000,00"); sem valor devolve vazio. */
export function centsToMoneyInput(cents: number | null | undefined): string {
  if (!cents || cents <= 0) return "";
  const whole = Math.floor(cents / 100), rest = String(cents % 100).padStart(2, "0");
  return `${String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${rest}`;
}
/** Pontuação de uma linha da classificação, conforme o modo: viagens, "x de N" (corrida) ou o total faturado. Nunca mostra o valor de cada viagem. */
export function scoreText(entry: Pick<StandingEntry, "valid" | "valueCents">, terms: Pick<Terms, "mode" | "tripGoal">, money: (cents: number) => string): string {
  return terms.mode === "revenue" ? money(entry.valueCents ?? 0) : terms.mode === "race" ? `${Math.min(entry.valid, terms.tripGoal)}/${terms.tripGoal}` : String(entry.valid);
}
export function conditionLines(terms: Terms, simulatorLabel: string, currencyOf?: (cents: number) => string): string[] {
  const lines = [`Simulador: ${simulatorLabel || REPOS.notInformed}`, `Como vence: ${SCORING_LABEL[terms.mode].name}`];
  if (terms.mode === "race") lines.push(`Corrida até: ${terms.tripGoal} ${terms.tripGoal === 1 ? "viagem" : "viagens"}`);
  else if (terms.mode === "trips" && terms.tripGoal > 0) lines.push(`Meta: ${terms.tripGoal} ${terms.tripGoal === 1 ? "viagem" : "viagens"}`);
  if (terms.minValueCents) lines.push(`Valor mínimo por viagem: ${currencyOf ? currencyOf(terms.minValueCents) : (terms.minValueCents / 100).toFixed(2).replace(".", ",")} (abaixo disso a viagem não conta)`);
  if (terms.valueCapCents) lines.push(`Valor máximo por viagem: ${currencyOf ? currencyOf(terms.valueCapCents) : (terms.valueCapCents / 100).toFixed(2).replace(".", ",")} (acima disso a viagem não conta)`);
  if (terms.vehicleCategory) lines.push(`Categoria do veículo: ${VEHICLE_CATEGORY_LABEL[terms.vehicleCategory]} (cada um usa um veículo da própria Garagem)`);
  lines.push(`Transporte: ${orNotInformed(terms.transport.cargoType)}`);
  // desafios antigos podem ter regra de reboque e modelos permitidos: continuam valendo e aparecem; os novos não pedem isso
  if (terms.transport.trailerRule === "required") lines.push("Reboque: obrigatório"); else if (terms.transport.trailerRule === "none") lines.push("Reboque: não permitido");
  if (terms.vehicles.mode === "models") lines.push(`Veículos: só ${terms.vehicles.models.join(", ")}`);
  if (terms.transport.notes) lines.push(`Observações: ${terms.transport.notes}`);
  return lines;
}

// ───────────────────────── Classificação (espelha o servidor) ─────────────────────────
export function standingOf(c: Pick<Competition, "modality" | "members"> & { terms?: Pick<Terms, "mode" | "tripGoal"> }, progress: Record<string, { valid: number; valueCents?: number; times?: number[]; lastTripAtMs?: number } | undefined>): StandingEntry[] {
  const mode: ScoringMode = c.terms?.mode ?? "trips", goal = c.terms?.tripGoal ?? 0;
  const valid = (uid: string) => progress[uid]?.valid ?? 0, value = (uid: string) => progress[uid]?.valueCents ?? 0, members = Object.values(c.members);
  const finishOf = (uids: string[]): number => {
    if (mode !== "race" || goal < 1) return 0;
    const times = uids.flatMap(uid => progress[uid]?.times ?? []).sort((a, b) => a - b);
    return times.length >= goal ? times[goal - 1] : 0;
  };
  const lastOf = (uids: string[]): number => Math.max(0, ...uids.map(uid => progress[uid]?.lastTripAtMs ?? 0));
  type Unit = Omit<StandingEntry, "position" | "outcome"> & { valid: number; valueCents: number; finishedAtMs: number; lastTripAtMs: number };
  const unit = (id: string, kind: Unit["kind"], label: string, uids: string[], contributions?: Unit["contributions"]): Unit => ({
    id, kind, label, valid: uids.reduce((sum, uid) => sum + valid(uid), 0), valueCents: uids.reduce((sum, uid) => sum + value(uid), 0), finishedAtMs: finishOf(uids), lastTripAtMs: lastOf(uids),
    ...(contributions ? { contributions } : {}),
  });
  const contribution = (m: Member) => ({ uid: m.uid, name: m.name, valid: valid(m.uid), valueCents: value(m.uid) });
  let units: Unit[] = [];
  if (c.modality === "pairs") {
    for (const team of ["A", "B"] as const) {
      const mine = members.filter(m => m.team === team);
      units.push(unit(`team_${team}`, "team", `Dupla ${team}`, mine.map(m => m.uid), mine.map(contribution).sort((a, b) => b.valid - a.valid || b.valueCents - a.valueCents || a.uid.localeCompare(b.uid))));
    }
  } else if (c.modality === "companies") units = members.map(m => unit(m.companyId, "company", m.companyName || "Empresa", [m.uid], [contribution(m)]));
  else units = members.map(m => unit(m.uid, "driver", m.name || "Motorista", [m.uid]));
  const key = (u: Unit): number[] => mode === "revenue" ? [u.valueCents] : mode === "race" ? (u.finishedAtMs > 0 ? [1, -u.finishedAtMs] : [0, u.valid, -u.lastTripAtMs]) : [u.valid];
  const compare = (a: Unit, b: Unit): number => { const x = key(a), y = key(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i]; return 0; };
  const scored = (u: Unit): boolean => mode === "revenue" ? u.valueCents > 0 : mode === "race" ? u.finishedAtMs > 0 || u.valid > 0 : u.valid > 0;
  units.sort((a, b) => compare(a, b) || a.id.localeCompare(b.id));
  const top = units[0], leaders = top ? units.filter(u => compare(u, top) === 0) : [];
  const out: StandingEntry[] = [];
  units.forEach((u, index) => {
    const position = index > 0 && compare(units[index - 1], u) === 0 ? out[index - 1].position : index + 1;
    const { lastTripAtMs: _last, ...entry } = u;
    out.push({ ...entry, position, outcome: compare(u, top) === 0 ? (!scored(top) || leaders.length > 1 ? "draw" : "win") : "loss" });
  });
  return out;
}
export const progressPercent = (valid: number, goal: number): number => goal > 0 ? Math.min(100, Math.round((valid / goal) * 100)) : 0;

// ───────────────────────── Modo PRO e tempo das viagens ─────────────────────────
/** Texto único da regra (mostrado ao criar, convidar, na sala e no regulamento). */
export const PRO_MODE_RULE = {
  short: "Só contam viagens registradas pelo Modo PRO.",
  /** Uma linha, para telas que já têm o restante das condições (convite, sala). */
  brief: "Só contam viagens do Modo PRO (o Modo Print não vale).",
  long: "As viagens que contam para eventos e desafios são registradas exclusivamente pelo Modo PRO, que valida o registro com mais segurança. O Modo Print não pode ser usado: viagens registradas por ele não somam no progresso nem na classificação.",
} as const;
export type TripLine = TripRecord & { number: number; elapsedMs: number };
/**
 * Linha do tempo das viagens que contaram. O NVU guarda o HORÁRIO DE CONCLUSÃO de cada viagem (não o de saída), então o tempo mostrado é o
 * intervalo desde a viagem anterior (ou desde o início da competição, na primeira): é uma estimativa, e a tela deixa isso claro.
 */
export function tripTimeline(trips: TripRecord[], startedAtMs: number): TripLine[] {
  let previous = startedAtMs;
  return [...trips].sort((a, b) => a.atMs - b.atMs || a.tripId.localeCompare(b.tripId)).map((trip, index) => {
    const elapsedMs = startedAtMs > 0 && trip.atMs > 0 ? Math.max(0, trip.atMs - previous) : 0;
    previous = Math.max(previous, trip.atMs);
    return { ...trip, number: index + 1, elapsedMs };
  });
}
/** Contador: "05:12:33" (ou "2 d 03:12:45" quando falta mais de um dia). */
export function countdownText(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(total / 86_400), h = Math.floor((total % 86_400) / 3600), m = Math.floor((total % 3600) / 60), sec = total % 60, pad = (n: number) => String(n).padStart(2, "0");
  return `${d ? `${d} d ` : ""}${pad(h)}:${pad(m)}:${pad(sec)}`;
}
/** "42 min", "1 h 05 min", "2 d 3 h" — curto e sem segundos. */
export function durationText(ms: number): string {
  const minutes = Math.round(Math.max(0, ms) / 60_000);
  if (minutes < 1) return "menos de 1 min";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
  return `${Math.floor(minutes / 1440)} d ${Math.floor((minutes % 1440) / 60)} h`;
}

// ───────────────────────── O que o visitante pode fazer (a tela decide só o que MOSTRAR; o servidor decide se vale) ─────────────────────────
export type Viewer = {
  member: Member | null; isCreator: boolean; pending: boolean; canRespond: boolean; canPropose: boolean; canConfirmPresence: boolean; presenceDone: boolean; canCancel: boolean;
  needsProposalAnswer: boolean; canContest: boolean; contestedByMe: boolean; managerAuthCompanyIds: string[];
};
export function viewerOf(c: Competition, uid: string, managedCompanyIds: string[], nowMs: number): Viewer {
  const member = c.members[uid] || null, preStart = c.status === "invited" || c.status === "confirmed", challenge = c.kind === "challenge";
  const proposal = c.proposal;
  const required = proposal ? [...Object.keys(c.members).filter(k => !proposal.replace.some(r => r.from === k)), ...proposal.replace.map(r => r.to)] : [];
  const needsProposalAnswer = Boolean(proposal && required.includes(uid) && !proposal.acceptances[uid]);
  const myAuthNeeded = c.modality === "companies" && preStart ? managedCompanyIds.filter(id => c.companyIds.includes(id) && c.companyAuth[id]?.status !== "authorized") : [];
  const result = c.result;
  return {
    member, isCreator: c.createdBy === uid, pending: Boolean(member && member.response === "pending"),
    canRespond: Boolean(member && challenge && preStart && !proposal && member.response === "pending"),
    canPropose: Boolean(member && challenge && preStart && !proposal),
    canConfirmPresence: Boolean(member && c.status === "confirmed" && member.acceptedVersion === c.version),
    presenceDone: Boolean(member && member.presenceVersion === c.version && member.vehicle),
    canCancel: Boolean(challenge && preStart && c.createdBy === uid), needsProposalAnswer,
    canContest: Boolean(member && c.status === "preliminary" && result && nowMs < result.contestUntilMs && !result.contests.some(x => x.byUid === uid && x.status === "open")),
    contestedByMe: Boolean(result?.contests.some(x => x.byUid === uid && x.status === "open")), managerAuthCompanyIds: myAuthNeeded,
  };
}

// ───────────────────────── Passes e carteira ─────────────────────────
/** Faixas fixas de preço do passe (iguais às do servidor): Econômico, Mediano e Lucrativo. O comprador escolhe a faixa na compra. */
export const PASS_TIERS = [
  { id: "economico", name: "Econômico", cents: 1000 },
  { id: "mediano", name: "Mediano", cents: 1500 },
  { id: "lucrativo", name: "Lucrativo", cents: 2000 },
] as const;
export type PassTierId = typeof PASS_TIERS[number]["id"];
export const passTierOf = (id: unknown): (typeof PASS_TIERS)[number] | null => PASS_TIERS.find(tier => tier.id === id) ?? null;
/** `tierId` vazio = passe de antes das faixas (conta como Econômico). */
export type Pass = { id: string; state: "available" | "reserved" | "used"; competitionId: string | null; environment: string; createdAtMs: number; tierId?: PassTierId | "" };
/** Faixa em que o passe conta: os sem faixa (anteriores às três faixas) valem como Econômico. */
export const passTierIdOf = (pass: Pick<Pass, "tierId">): PassTierId => passTierOf(pass.tierId)?.id ?? PASS_TIERS[0].id;
/** Quantos passes DISPONÍVEIS a pessoa tem em cada faixa (Econômico, Mediano e Lucrativo), sempre com as três faixas. */
export const passAvailableByTier = (passes: Pass[]): Record<PassTierId, number> => {
  const counts = { economico: 0, mediano: 0, lucrativo: 0 } as Record<PassTierId, number>;
  for (const pass of passes) if (pass.state === "available") counts[passTierIdOf(pass)]++;
  return counts;
};
/** Um passe disponível da faixa (o mais antigo primeiro) para reservar no desafio; `undefined` se não houver. */
export const passOfTier = (passes: Pass[], tierId: PassTierId): Pass | undefined => passes.filter(pass => pass.state === "available" && passTierIdOf(pass) === tierId).sort((a, b) => a.createdAtMs - b.createdAtMs || a.id.localeCompare(b.id))[0];
export const passCounts = (passes: Pass[]) => ({ available: passes.filter(p => p.state === "available").length, reserved: passes.filter(p => p.state === "reserved").length, used: passes.filter(p => p.state === "used").length });
export type WalletEntry = { id: string; competitionId: string; amountCents: number; state: "pending" | "available" | "in_payment" | "paid" | "void"; payoutId: string | null; /** prêmio, devolução ou gasto da carteira (pagamento de disputa) */ kind?: "prize" | "refund" | "spend" };
export const WALLET_KIND_LABEL: Record<NonNullable<WalletEntry["kind"]>, string> = { prize: "Prêmio", refund: "Devolução", spend: "Pagamento com a carteira" };
export const WALLET_STATE_LABEL: Record<WalletEntry["state"], string> = { pending: "Pendente (aguardando homologação)", available: "Disponível", in_payment: "Em pagamento", paid: "Pago", void: "Anulado" };
export const walletTotals = (entries: Pick<WalletEntry, "amountCents" | "state">[]) => entries.reduce((t, e) => {
  if (e.state === "pending") t.pendingCents += e.amountCents; else if (e.state === "available") t.availableCents += e.amountCents; else if (e.state === "in_payment") t.inPaymentCents += e.amountCents; else if (e.state === "paid") t.paidCents += e.amountCents;
  return t;
}, { pendingCents: 0, availableCents: 0, inPaymentCents: 0, paidCents: 0 });
export const MIN_PAYOUT_CENTS = 2000;
export type Settings = { passPriceCents: number | null; financeMode: "test" | "live"; providerConfigured: boolean; pixReady: boolean; sponsorContact: { label: string; kind: "whatsapp" | "email" | "url"; value: string } | null };
/** Pagamento real: modo "Real" e um meio de recebimento pronto (provedor ou conta Pix da NVU cadastrada no Painel Sênior). Espelha o servidor. */
export const financeEnvironment = (s: Pick<Settings, "financeMode" | "providerConfigured"> & { pixReady?: boolean }): "test" | "live" =>
  s.financeMode === "live" && (s.providerConfigured || s.pixReady === true) ? "live" : "test";
/** Preço de teste (simulado): usado SÓ em ambiente de testes enquanto a organização não define o preço. Espelha o servidor. */
export const SANDBOX_PASS_PRICE_CENTS = 1000;
export const effectivePassPrice = (s: (Pick<Settings, "passPriceCents" | "financeMode" | "providerConfigured"> & { pixReady?: boolean }) | null): { cents: number | null; simulated: boolean } => {
  const settings = s ?? { passPriceCents: null, financeMode: "test" as const, providerConfigured: false };
  if (settings.passPriceCents != null) return { cents: settings.passPriceCents, simulated: financeEnvironment(settings) === "test" };
  return financeEnvironment(settings) === "test" ? { cents: SANDBOX_PASS_PRICE_CENTS, simulated: true } : { cents: null, simulated: false };
};
export function normalizeSettings(data: Record<string, any> | undefined): Settings {
  const c = data?.sponsorContact;
  return { passPriceCents: typeof data?.passPriceCents === "number" ? data.passPriceCents : null, financeMode: data?.financeMode === "live" ? "live" : "test", providerConfigured: data?.providerConfigured === true, pixReady: data?.pixReady === true,
    sponsorContact: c && typeof c.value === "string" && c.value ? { label: str(c.label) || "Contato oficial NVU", kind: c.kind, value: c.value } : null };
}
/** Pedido de passe. Pix real: o código copia e cola vem pronto do servidor (chave da NVU, valor exato e código do pedido). */
export type PassOrder = {
  id: string; ownerId: string; ownerName: string; quantity: number; unitCents: number; totalCents: number; tierId: PassTierId | ""; status: "pending" | "paid" | "canceled";
  environment: "test" | "live"; provider: "pix" | "provider" | "sandbox"; pix: { code: string; reference: string; holder: string; keyMasked: string } | null;
  buyerDeclaredAtMs: number; createdAtMs: number; paidAtMs: number;
  /** comprovante enviado pelo comprador (arquivo no armazenamento + conferências automáticas); null = ainda sem comprovante */ proof: { storagePath: string; e2eId: string; sentAtMs: number; reading: { amount: boolean; recipient: boolean; time: boolean; e2e: boolean } | null } | null; checks: { duplicateHash: boolean; duplicateTransaction: boolean };
};
export function normalizePassOrder(id: string, data: Record<string, any> | undefined): PassOrder {
  const d = data || {}, pix = d.pix && typeof d.pix.code === "string" && d.pix.code ? { code: d.pix.code, reference: str(d.pix.reference), holder: str(d.pix.holder), keyMasked: str(d.pix.keyMasked) } : null;
  return { id, ownerId: str(d.ownerId), ownerName: str(d.ownerName), quantity: Number(d.quantity) || 1, unitCents: Number(d.unitCents) || 0, totalCents: Number(d.totalCents) || 0, tierId: passTierOf(d.tierId)?.id ?? "",
    status: d.status === "paid" || d.status === "canceled" ? d.status : "pending", environment: d.environment === "live" ? "live" : "test",
    provider: d.provider === "pix" || d.provider === "provider" ? d.provider : "sandbox", pix, buyerDeclaredAtMs: Number(d.buyerDeclaredAtMs) || 0, createdAtMs: Number(d.createdAtMs) || 0, paidAtMs: Number(d.paidAtMs) || 0,
    proof: d.proof && typeof d.proof.storagePath === "string" && d.proof.storagePath ? { storagePath: d.proof.storagePath, e2eId: str(d.proof.e2eId), sentAtMs: Number(d.proof.sentAtMs) || 0, reading: d.proof.reading && typeof d.proof.reading === "object" ? { amount: d.proof.reading.amount === true, recipient: d.proof.reading.recipient === true, time: d.proof.reading.time === true, e2e: d.proof.reading.e2e === true } : null } : null,
    checks: { duplicateHash: d.checks?.duplicateHash === true, duplicateTransaction: d.checks?.duplicateTransaction === true } };
}
/** Link para o contato OFICIAL configurado pela organização (nunca um contato inventado). Sem configuração, null. */
export function sponsorLink(contact: Settings["sponsorContact"]): string | null {
  if (!contact) return null;
  if (contact.kind === "email") return `mailto:${contact.value}?subject=${encodeURIComponent("Quero patrocinar um evento NVU")}`;
  if (contact.kind === "whatsapp") return `https://wa.me/${contact.value.replace(/\D/g, "")}?text=${encodeURIComponent("Olá! Quero patrocinar um evento NVU.")}`;
  return /^https:\/\//.test(contact.value) ? contact.value : null;
}
/** Segunda a domingo, horário de Brasília: a mesma chave do servidor (uma solicitação de pagamento por semana). */
export function weekKeyBRT(ms: number): string {
  const local = new Date(ms - 3 * 3_600_000), day = local.getUTCDay();
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - ((day + 6) % 7))).toISOString().slice(0, 10);
}

export function competitionErrorMessage(error: unknown, fallback = "Não foi possível concluir. Tente novamente."): string {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "Sem conexão. A ação NÃO foi enviada: tente de novo quando estiver online.";
  const e = error as { message?: string; code?: string };
  const message = String(e?.message || "").replace(/^(functions|firebase)[^:]*:\s*/i, "").replace(/^[A-Z_]{4,}:\s*/, "").trim();
  if (!message || (/internal|unavailable|deadline-exceeded/i.test(String(e?.code || "")) && message.length < 4)) return fallback;
  return message;
}

/** Caminho da competição para o papel atual (avisos e botões abrem sempre a competição certa). */
export const competitionPath = (role: "admin" | "driver", id: string): string => `/${role}/competicoes/${encodeURIComponent(id)}`;
