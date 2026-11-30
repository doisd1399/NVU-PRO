/**
 * Competições — tipos e regras de EXIBIÇÃO no aplicativo. O servidor é quem decide (identidade, permissão, passe, resultado, dinheiro);
 * aqui só se lê o que ele gravou e se decide quais botões aparecer. A classificação espelha `functions/src/competitionPolicy.ts` (um teste
 * compara os dois), para que progresso, classificação provisória e resultado nunca divirjam.
 */
export type Modality = "duel" | "pairs" | "companies" | "event";
export type Status = "draft" | "invited" | "confirmed" | "live" | "preliminary" | "review" | "completed" | "cancelled" | "declined" | "expired";
export type Outcome = "win" | "loss" | "draw";
export type TrailerRule = "any" | "required" | "none";

export type Terms = {
  simulatorId: string; tripGoal: number; startsAtMs: number; endsAtMs: number;
  transport: { cargoType: string; notes: string; trailerRule: TrailerRule };
  vehicles: { mode: "any" | "models"; models: string[] };
};
export type VehicleRef = { vehicleId: string; companyId: string; name: string; plate: string; simulatorId: string; registeredAtMs: number };
export type Member = {
  uid: string; name: string; photoURL: string; companyId: string; companyName: string; team: "" | "A" | "B"; representative: boolean;
  response: "pending" | "accepted" | "declined"; acceptedVersion: number; presenceVersion: number; presenceAtMs: number; vehicle: VehicleRef | null;
};
export type StandingEntry = { id: string; kind: "driver" | "team" | "company"; label: string; valid: number; position: number; outcome: Outcome; contributions?: { uid: string; name: string; valid: number }[] };
export type ResultDoc = {
  status: "preliminary" | "final"; computedAtMs: number; publishedAtMs: number; contestUntilMs: number; standing: StandingEntry[]; tie: boolean; winnerIds: string[];
  contests: { id: string; byUid: string; atMs: number; reason: string; status: "open" | "resolved"; decision?: string }[]; homologatedBy?: string; homologatedAtMs?: number;
};
export type Proposal = { id: string; version: number; proposedBy: string; atMs: number; terms: Terms; aspects: string[]; replace: { from: string; to: string; member: Member }[]; acceptances: Record<string, boolean> };
export type EventInfo = { capacity: number; mode: "fee" | "sponsored"; title: string; description: string; prize: { totalCents: number; shares: number[]; sponsorName: string; funded: boolean } | null; feeCents: number | null; sponsorName: string; /** cartaz do evento (imagem publicada pela organização); vazio quando não há */ posterUrl: string };
export type Competition = {
  id: string; kind: "challenge" | "event"; modality: Modality; status: Status; title: string; createdBy: string; createdAtMs: number; updatedAtMs: number; version: number; terms: Terms;
  members: Record<string, Member>; participantIds: string[]; invitedIds: string[]; companyIds: string[]; companyAuth: Record<string, { status: "pending" | "authorized" | "denied"; byUid: string; atMs: number; version: number }>;
  proposal: Proposal | null; passes: Record<string, string>; event: EventInfo | null; startedAtMs: number; endedAtMs: number; closedReason: string; result: ResultDoc | null; resultByUid: Record<string, Outcome>;
  acceptedVersions: { version: number; atMs: number; acceptedBy: string[] }[];
};
/** Viagem que contou (Modo PRO validada): é o que a sala mostra por participante. Sem valores em dinheiro. */
export type TripRecord = { tripId: string; atMs: number; origin: string; destination: string; km: number | null; vehicleName: string; plate: string };
export type ProgressRow = { valid: number; awaiting: number; lastTripAtMs: number; updatedAtMs: number; trips: TripRecord[] };
export type Progress = { members: Record<string, ProgressRow>; updatedAtMs: number; frozen: boolean };

const num = (value: unknown, fallback = 0): number => typeof value === "number" && Number.isFinite(value) ? value : fallback;
const str = (value: unknown): string => typeof value === "string" ? value : "";

export function normalizeCompetition(id: string, data: Record<string, any>): Competition {
  const t = data.terms || {};
  return {
    id, kind: data.kind === "event" ? "event" : "challenge", modality: data.modality || "duel", status: data.status || "invited", title: str(data.title) || "Competição", createdBy: str(data.createdBy),
    createdAtMs: num(data.createdAtMs), updatedAtMs: num(data.updatedAtMs), version: num(data.version, 1),
    terms: { simulatorId: str(t.simulatorId), tripGoal: num(t.tripGoal), startsAtMs: num(t.startsAtMs), endsAtMs: num(t.endsAtMs), transport: { cargoType: str(t.transport?.cargoType), notes: str(t.transport?.notes), trailerRule: t.transport?.trailerRule || "any" }, vehicles: { mode: t.vehicles?.mode === "models" ? "models" : "any", models: Array.isArray(t.vehicles?.models) ? t.vehicles.models.map(String) : [] } },
    members: data.members && typeof data.members === "object" ? data.members : {}, participantIds: Array.isArray(data.participantIds) ? data.participantIds : [], invitedIds: Array.isArray(data.invitedIds) ? data.invitedIds : [], companyIds: Array.isArray(data.companyIds) ? data.companyIds : [],
    companyAuth: data.companyAuth || {}, proposal: data.proposal || null, passes: data.passes || {}, event: data.event ? { ...data.event, posterUrl: str(data.event.posterUrl) } : null,
    startedAtMs: num(data.startedAtMs), endedAtMs: num(data.endedAtMs), closedReason: str(data.closedReason), result: data.result || null, resultByUid: data.resultByUid || {}, acceptedVersions: Array.isArray(data.acceptedVersions) ? data.acceptedVersions : [],
  };
}
export function normalizeProgress(data: Record<string, any> | undefined): Progress {
  const members: Record<string, ProgressRow> = {};
  for (const [uid, row] of Object.entries((data?.members || {}) as Record<string, any>)) members[uid] = {
    valid: num(row.valid), awaiting: num(row.awaiting), lastTripAtMs: num(row.lastTripAtMs), updatedAtMs: num(row.updatedAtMs),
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
export const REPOS = { notInformed: "Não informado" } as const;
export const orNotInformed = (value: string | null | undefined): string => { const t = (value || "").trim(); return !t || /^[-–—\s]+$/.test(t) ? REPOS.notInformed : t; };
export const shortName = (value: string): string => { const words = String(value || "").trim().split(/\s+/).filter(Boolean); return words.length > 2 ? `${words[0]} ${words[words.length - 1]}` : words.join(" "); };
export const initialsOf = (name: string): string => String(name || "").split(/\s+/).map(word => word[0]).filter(Boolean).slice(0, 2).join("").toUpperCase() || "?";
export const formatMoneyCents = (cents: number): string => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format((cents || 0) / 100);

export function conditionLines(terms: Terms, simulatorLabel: string): string[] {
  const lines = [`Simulador: ${simulatorLabel || REPOS.notInformed}`, `Meta: ${terms.tripGoal} ${terms.tripGoal === 1 ? "viagem" : "viagens"}`];
  lines.push(terms.transport.trailerRule === "required" ? "Reboque: obrigatório" : terms.transport.trailerRule === "none" ? "Reboque: não permitido" : "Reboque: qualquer");
  lines.push(`Carga: ${orNotInformed(terms.transport.cargoType)}`);
  lines.push(terms.vehicles.mode === "models" ? `Veículos: só ${terms.vehicles.models.join(", ")}` : "Veículos: qualquer da frota");
  if (terms.transport.notes) lines.push(`Observações: ${terms.transport.notes}`);
  return lines;
}

// ───────────────────────── Classificação (espelha o servidor) ─────────────────────────
export function standingOf(c: Pick<Competition, "modality" | "members">, progress: Record<string, { valid: number } | undefined>): StandingEntry[] {
  const valid = (uid: string) => progress[uid]?.valid ?? 0, members = Object.values(c.members);
  let units: Omit<StandingEntry, "position" | "outcome">[] = [];
  if (c.modality === "pairs") {
    for (const team of ["A", "B"] as const) {
      const mine = members.filter(m => m.team === team);
      units.push({ id: `team_${team}`, kind: "team", label: `Dupla ${team}`, valid: mine.reduce((sum, m) => sum + valid(m.uid), 0), contributions: mine.map(m => ({ uid: m.uid, name: m.name, valid: valid(m.uid) })).sort((a, b) => b.valid - a.valid || a.uid.localeCompare(b.uid)) });
    }
  } else if (c.modality === "companies") units = members.map(m => ({ id: m.companyId, kind: "company" as const, label: m.companyName || "Empresa", valid: valid(m.uid), contributions: [{ uid: m.uid, name: m.name, valid: valid(m.uid) }] }));
  else units = members.map(m => ({ id: m.uid, kind: "driver" as const, label: m.name || "Motorista", valid: valid(m.uid) }));
  units.sort((a, b) => b.valid - a.valid || a.id.localeCompare(b.id));
  const top = units.length ? units[0].valid : 0, leaders = units.filter(u => u.valid === top);
  const out: StandingEntry[] = [];
  units.forEach((u, index) => {
    const position = index > 0 && units[index - 1].valid === u.valid ? out[index - 1].position : index + 1;
    out.push({ ...u, position, outcome: u.valid === top ? (top === 0 || leaders.length > 1 ? "draw" : "win") : "loss" });
  });
  return out;
}
export const progressPercent = (valid: number, goal: number): number => goal > 0 ? Math.min(100, Math.round((valid / goal) * 100)) : 0;

// ───────────────────────── Modo PRO e tempo das viagens ─────────────────────────
/** Texto único da regra (mostrado ao criar, convidar, na sala e no regulamento). */
export const PRO_MODE_RULE = {
  short: "Só contam viagens registradas pelo Modo PRO.",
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
export type Pass = { id: string; state: "available" | "reserved" | "used"; competitionId: string | null; environment: string; createdAtMs: number };
export const passCounts = (passes: Pass[]) => ({ available: passes.filter(p => p.state === "available").length, reserved: passes.filter(p => p.state === "reserved").length, used: passes.filter(p => p.state === "used").length });
export type WalletEntry = { id: string; competitionId: string; amountCents: number; state: "pending" | "available" | "in_payment" | "paid" | "void"; payoutId: string | null };
export const WALLET_STATE_LABEL: Record<WalletEntry["state"], string> = { pending: "Pendente (aguardando homologação)", available: "Disponível", in_payment: "Em pagamento", paid: "Pago", void: "Anulado" };
export const walletTotals = (entries: Pick<WalletEntry, "amountCents" | "state">[]) => entries.reduce((t, e) => {
  if (e.state === "pending") t.pendingCents += e.amountCents; else if (e.state === "available") t.availableCents += e.amountCents; else if (e.state === "in_payment") t.inPaymentCents += e.amountCents; else if (e.state === "paid") t.paidCents += e.amountCents;
  return t;
}, { pendingCents: 0, availableCents: 0, inPaymentCents: 0, paidCents: 0 });
export const MIN_PAYOUT_CENTS = 2001;
export type Settings = { passPriceCents: number | null; financeMode: "test" | "live"; providerConfigured: boolean; sponsorContact: { label: string; kind: "whatsapp" | "email" | "url"; value: string } | null };
export const financeEnvironment = (s: Pick<Settings, "financeMode" | "providerConfigured">): "test" | "live" => s.financeMode === "live" && s.providerConfigured ? "live" : "test";
/** Preço de teste (simulado): usado SÓ em ambiente de testes enquanto a organização não define o preço. Espelha o servidor. */
export const SANDBOX_PASS_PRICE_CENTS = 1000;
export const effectivePassPrice = (s: Pick<Settings, "passPriceCents" | "financeMode" | "providerConfigured"> | null): { cents: number | null; simulated: boolean } => {
  const settings = s ?? { passPriceCents: null, financeMode: "test" as const, providerConfigured: false };
  if (settings.passPriceCents != null) return { cents: settings.passPriceCents, simulated: financeEnvironment(settings) === "test" };
  return financeEnvironment(settings) === "test" ? { cents: SANDBOX_PASS_PRICE_CENTS, simulated: true } : { cents: null, simulated: false };
};
export function normalizeSettings(data: Record<string, any> | undefined): Settings {
  const c = data?.sponsorContact;
  return { passPriceCents: typeof data?.passPriceCents === "number" ? data.passPriceCents : null, financeMode: data?.financeMode === "live" ? "live" : "test", providerConfigured: data?.providerConfigured === true,
    sponsorContact: c && typeof c.value === "string" && c.value ? { label: str(c.label) || "Contato oficial NVU", kind: c.kind, value: c.value } : null };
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
