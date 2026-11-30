/**
 * Competições — regras PURAS (sem banco, sem relógio global). O servidor as aplica dentro de transações; a interface só as lê.
 *
 * Escopo desta versão: desafios (motorista × motorista, dupla × dupla, 2 a 4 empresas com um representante cada) e eventos oficiais de
 * 5 ou 10 participantes. Critério de vitória: MAIOR NÚMERO DE VIAGENS VÁLIDAS no período (empate fica registrado como empate).
 * Não há XP, moedas, medalhas, temporadas nem outras modalidades.
 */
import { createHash } from "node:crypto";
import { fail } from "./operationalCommandPolicy";

export const COMPETITIONS = "competitions";
export const COMPETITION_PROGRESS = "competition_progress";
export const COMPETITION_TRIP_LEDGER = "competition_trip_ledger";
export const COMPETITION_PASSES = "competition_passes";
export const COMPETITION_PASS_ORDERS = "competition_pass_orders";
export const COMPETITION_REFUNDS = "competition_refund_requests";
export const COMPETITION_PROFILES = "competition_profiles";
export const COMPETITION_STATS_LEDGER = "competition_stats_ledger";
export const COMPETITION_WALLET = "competition_wallet_entries";
export const COMPETITION_PAYOUTS = "competition_payouts";
export const COMPETITION_SETTINGS = "competition_settings";
export const COMPETITION_INVITE_QUOTA = "competition_invite_quota";
export const SETTINGS_DOC = "global";

export type Modality = "duel" | "pairs" | "companies" | "event";
export type Kind = "challenge" | "event";
/**
 * draft      evento ainda não publicado (só a organização vê)
 * invited    aguardando o aceite de todos (desafio) ou inscrições abertas (evento)
 * confirmed  todos aceitaram a versão vigente; faltam as presenças e o horário
 * live       começou (passe consumido)
 * preliminary  encerrado, resultado preliminar publicado, contestação aberta por 24 h
 * review     janela de contestação encerrada (ou contestado): aguardando homologação
 * completed  resultado homologado (entra no histórico e nas estatísticas)
 * cancelled | declined | expired  não começou (o passe volta a ficar disponível)
 */
export type Status = "draft" | "invited" | "confirmed" | "live" | "preliminary" | "review" | "completed" | "cancelled" | "declined" | "expired";
export const PRE_START: readonly Status[] = ["invited", "confirmed"];
export const FINISHED: readonly Status[] = ["completed", "cancelled", "declined", "expired"];

export const LIMITS = {
  maxTripGoal: 500, minLeadMs: 10 * 60_000, minDurationMs: 60 * 60_000, maxDurationMs: 30 * 86_400_000,
  inviteTtlMs: 72 * 3_600_000, presenceGraceMs: 15 * 60_000, contestWindowMs: 24 * 3_600_000, maxFavorites: 3,
  maxVehicleModels: 10, maxPassesPerOrder: 10, minPayoutCents: 2001, recentResults: 10,
} as const;

/** Convites: no máximo 5 motoristas a cada 30 minutos por pessoa (janela deslizante). Recusa, expiração ou cancelamento não devolvem a cota. */
export const INVITE_QUOTA = { drivers: 5, windowMs: 30 * 60_000 } as const;
export type InviteEntry = { atMs: number; count: number };
export type InviteQuotaResult = { ok: true; entries: InviteEntry[]; used: number } | { ok: false; used: number; retryAtMs: number };
export function inviteQuota(entries: unknown, now: number, add: number): InviteQuotaResult {
  const live: InviteEntry[] = (Array.isArray(entries) ? entries : []).map((e: any) => ({ atMs: Number(e?.atMs), count: Number(e?.count) }))
    .filter(e => Number.isFinite(e.atMs) && Number.isInteger(e.count) && e.count > 0 && e.atMs > now - INVITE_QUOTA.windowMs && e.atMs <= now + 60_000).sort((a, b) => a.atMs - b.atMs);
  const used = live.reduce((total, e) => total + e.count, 0);
  if (used + add <= INVITE_QUOTA.drivers) return { ok: true, entries: [...live, { atMs: now, count: add }].slice(-20), used: used + add };
  let freed = 0, retryAtMs = now + INVITE_QUOTA.windowMs;
  for (const e of live) { freed += e.count; if (used - freed + add <= INVITE_QUOTA.drivers) { retryAtMs = e.atMs + INVITE_QUOTA.windowMs; break; } }
  return { ok: false, used, retryAtMs };
}
/** Mensagem da recusa por excesso de convites (diz quanto falta para poder convidar de novo). */
export const inviteLimitMessage = (used: number, retryAtMs: number, now: number): string =>
  `INVITE_LIMIT: Você já convidou ${used} ${used === 1 ? "motorista" : "motoristas"} nos últimos 30 minutos (o limite é ${INVITE_QUOTA.drivers}). Tente de novo em ${Math.max(1, Math.ceil((retryAtMs - now) / 60_000))} min.`;

export const MODALITY_SIZE: Record<Modality, { min: number; max: number }> = { duel: { min: 2, max: 2 }, pairs: { min: 4, max: 4 }, companies: { min: 2, max: 4 }, event: { min: 5, max: 10 } };

export const digest = (value: unknown): string => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const text = (value: unknown, max = 200): string => typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
const num = (value: unknown): number => typeof value === "number" && Number.isFinite(value) ? value : NaN;

/** Nome sem acento, caixa ou pontuação: é assim que o modelo permitido é comparado com o nome do veículo da frota. */
export const foldName = (value: unknown): string => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// ───────────────────────── Condições (versão dos termos) ─────────────────────────
export type TrailerRule = "any" | "required" | "none";
export type Terms = {
  simulatorId: string; tripGoal: number; startsAtMs: number; endsAtMs: number;
  transport: { cargoType: string; notes: string; trailerRule: TrailerRule };
  /** any = qualquer veículo da frota; models = só os modelos listados (comparados pelo nome do veículo, sem acento nem caixa). */
  vehicles: { mode: "any" | "models"; models: string[] };
};

/** Valida e normaliza as condições. `partial` permite que uma remarcação traga só o que mudou (o resto vem dos termos atuais). */
export function normalizeTerms(input: unknown, nowMs: number, base?: Terms): Terms {
  const raw = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, any> : {};
  const pick = <T,>(value: T | undefined, fallback: T | undefined): T | undefined => value !== undefined ? value : fallback;
  const simulatorId = text(pick(raw.simulatorId, base?.simulatorId), 120);
  if (!simulatorId) fail("invalid-argument", "Escolha o simulador da competição.");
  const goal = num(pick(raw.tripGoal, base?.tripGoal));
  if (!Number.isInteger(goal) || goal < 1 || goal > LIMITS.maxTripGoal) fail("invalid-argument", `A meta de viagens deve ficar entre 1 e ${LIMITS.maxTripGoal}.`);
  const startsAtMs = num(pick(raw.startsAtMs, base?.startsAtMs)), endsAtMs = num(pick(raw.endsAtMs, base?.endsAtMs));
  if (!Number.isFinite(startsAtMs) || !Number.isFinite(endsAtMs)) fail("invalid-argument", "Informe o início e o fim da competição.");
  if (startsAtMs < nowMs + LIMITS.minLeadMs) fail("invalid-argument", "O início precisa ser pelo menos 10 minutos depois de agora.");
  if (endsAtMs - startsAtMs < LIMITS.minDurationMs) fail("invalid-argument", "O período precisa ter pelo menos 1 hora.");
  if (endsAtMs - startsAtMs > LIMITS.maxDurationMs) fail("invalid-argument", "O período pode ter no máximo 30 dias.");
  const t = raw.transport && typeof raw.transport === "object" ? raw.transport as Record<string, any> : {};
  const rule = text(pick(t.trailerRule, base?.transport.trailerRule), 12) as TrailerRule;
  if (!["any", "required", "none"].includes(rule)) fail("invalid-argument", "Escolha a regra de reboque (qualquer, com reboque ou sem reboque).");
  const v = raw.vehicles && typeof raw.vehicles === "object" ? raw.vehicles as Record<string, any> : {};
  const modeText = text(pick(v.mode, base?.vehicles.mode), 8);
  if (modeText !== "any" && modeText !== "models") fail("invalid-argument", "Escolha se qualquer veículo é permitido ou só alguns modelos.");
  const mode: "any" | "models" = modeText === "models" ? "models" : "any";
  const models = [...new Set((Array.isArray(v.models) ? v.models : base?.vehicles.models || []).map((x: unknown) => text(x, 60)).filter(Boolean))];
  if (mode === "models" && (!models.length || models.length > LIMITS.maxVehicleModels)) fail("invalid-argument", `Informe de 1 a ${LIMITS.maxVehicleModels} modelos de veículo permitidos.`);
  return {
    simulatorId, tripGoal: goal, startsAtMs, endsAtMs,
    transport: { cargoType: text(pick(t.cargoType, base?.transport.cargoType), 80), notes: text(pick(t.notes, base?.transport.notes), 200), trailerRule: rule },
    vehicles: { mode, models: mode === "models" ? models : [] },
  };
}
/** Impressão digital dos termos: duas versões com a mesma impressão são a mesma versão. */
export const termsFingerprint = (terms: Terms): string => digest([terms.simulatorId, terms.tripGoal, terms.startsAtMs, terms.endsAtMs, terms.transport, terms.vehicles.mode, [...terms.vehicles.models].map(foldName).sort()]);
/** O que mudou entre duas versões: horário, participantes e/ou condições (qualquer uma exige novo aceite de todos). */
export function changedAspects(a: Terms, b: Terms): string[] {
  const out: string[] = [];
  if (a.startsAtMs !== b.startsAtMs || a.endsAtMs !== b.endsAtMs) out.push("horário");
  if (a.simulatorId !== b.simulatorId || a.tripGoal !== b.tripGoal || digest(a.transport) !== digest(b.transport) || digest([a.vehicles.mode, [...a.vehicles.models].map(foldName).sort()]) !== digest([b.vehicles.mode, [...b.vehicles.models].map(foldName).sort()])) out.push("condições");
  return out;
}

// ───────────────────────── Participantes e respostas ─────────────────────────
export type VehicleRef = { vehicleId: string; companyId: string; name: string; plate: string; simulatorId: string; registeredAtMs: number };
export type Member = {
  uid: string; name: string; photoURL: string; companyId: string; companyName: string; team: "" | "A" | "B"; representative: boolean;
  response: "pending" | "accepted" | "declined"; acceptedVersion: number; presenceVersion: number; presenceAtMs: number; vehicle: VehicleRef | null;
};
export type CompanyAuth = { status: "pending" | "authorized" | "denied"; byUid: string; atMs: number; version: number };
export type CompetitionLike = {
  modality: Modality; status: Status; version: number; members: Record<string, Member>; companyAuth: Record<string, CompanyAuth>; terms: Terms;
  /** Evento oficial: só começa com todas as vagas preenchidas (5 ou 10). */ capacity?: number;
};

export function assertModalitySize(modality: Modality, count: number): void {
  const size = MODALITY_SIZE[modality];
  if (count < size.min || count > size.max) fail("invalid-argument", size.min === size.max ? `Esta modalidade precisa de exatamente ${size.min} participantes.` : `Esta modalidade precisa de ${size.min} a ${size.max} participantes.`);
}

export const memberList = (c: Pick<CompetitionLike, "members">): Member[] => Object.values(c.members);
/** O mesmo motorista ou empresa não pode aparecer duas vezes. */
export function assertDistinct(uids: string[], companyIds: string[], modality: Modality): void {
  if (new Set(uids).size !== uids.length) fail("invalid-argument", "A mesma pessoa aparece mais de uma vez.");
  if (modality === "companies" && new Set(companyIds).size !== companyIds.length) fail("invalid-argument", "A mesma empresa aparece mais de uma vez.");
}

/** Todos aceitaram a versão VIGENTE (e, no confronto de empresas, cada gestor autorizou a representação). */
export function allAccepted(c: CompetitionLike): boolean {
  const ms = memberList(c);
  if (!ms.length) return false;
  if (c.capacity && ms.length !== c.capacity) return false;
  if (!ms.every(m => m.response === "accepted" && m.acceptedVersion === c.version)) return false;
  if (c.modality === "companies") {
    const companies = new Set(ms.map(m => m.companyId));
    return [...companies].every(id => c.companyAuth[id]?.status === "authorized" && c.companyAuth[id].version === c.version);
  }
  return true;
}
/** Presença confirmada na versão vigente e veículo registrado e dentro do regulamento. */
export function allPresent(c: CompetitionLike): boolean {
  return memberList(c).length > 0 && memberList(c).every(m => m.presenceVersion === c.version && m.presenceAtMs > 0 && m.vehicle !== null);
}
export function vehicleAllowed(terms: Terms, vehicle: Pick<VehicleRef, "vehicleId" | "simulatorId"> & { name?: string }, participantSimulatorId: string): string | null {
  if (participantSimulatorId !== terms.simulatorId) return "O simulador da sua empresa não é o da competição.";
  if (vehicle.simulatorId && vehicle.simulatorId !== terms.simulatorId) return "O veículo não é do simulador da competição.";
  if (terms.vehicles.mode === "models") {
    const name = foldName(vehicle.name);
    if (!name || !terms.vehicles.models.some(model => { const wanted = foldName(model); return wanted && (name === wanted || name.includes(wanted)); })) return "Este veículo não é um dos modelos permitidos pelo regulamento.";
  }
  return null;
}

// ───────────────────────── Estado a partir das respostas ─────────────────────────
export type Transition = { status: Status; reason: string };
/** Calcula o estado "natural" antes do início. Quem decide cancelar/recusar já gravou `declined`/`cancelled` antes. */
export function preStartTransition(c: CompetitionLike, nowMs: number, createdAtMs: number, opts: { ignoreInviteTtl?: boolean } = {}): Transition {
  if (!PRE_START.includes(c.status)) return { status: c.status, reason: "" };
  if (memberList(c).some(m => m.response === "declined")) return { status: "declined", reason: "participant_declined" };
  const deadline = opts.ignoreInviteTtl ? c.terms.startsAtMs : Math.min(c.terms.startsAtMs, createdAtMs + LIMITS.inviteTtlMs);
  if (!allAccepted(c)) return nowMs >= deadline ? { status: "expired", reason: "invites_expired" } : { status: "invited", reason: "" };
  if (nowMs >= c.terms.startsAtMs && allPresent(c)) return { status: "live", reason: "" };
  if (nowMs >= c.terms.startsAtMs + LIMITS.presenceGraceMs) return { status: "cancelled", reason: "presence_missing" };
  return { status: "confirmed", reason: "" };
}

// ───────────────────────── Passe de organização ─────────────────────────
export type PassState = "available" | "reserved" | "used";
export type PassLike = { state: PassState; competitionId: string | null };
export type PassMove = { next: PassLike; changed: boolean };
const passFail = (message: string): never => fail("failed-precondition", message);

/** Reserva para UM desafio. Repetir a mesma reserva não muda nada; reservar um passe já reservado/usado para outro desafio é recusado. */
export function reservePass(pass: PassLike, competitionId: string): PassMove {
  if (pass.state === "available") return { next: { state: "reserved", competitionId }, changed: true };
  if (pass.state === "reserved" && pass.competitionId === competitionId) return { next: pass, changed: false };
  return passFail(pass.state === "used" ? "Este passe já foi utilizado." : "Este passe já está reservado para outro desafio.");
}
/** Consome SOMENTE quando o desafio começa. Repetir o comando não consome duas vezes. */
export function consumePass(pass: PassLike, competitionId: string): PassMove {
  if (pass.state === "reserved" && pass.competitionId === competitionId) return { next: { state: "used", competitionId }, changed: true };
  if (pass.state === "used" && pass.competitionId === competitionId) return { next: pass, changed: false };
  return passFail("O passe não está reservado para este desafio.");
}
/** Libera antes do início (recusa, expiração, cancelamento). Um passe já utilizado não volta (o serviço foi prestado). */
export function releasePass(pass: PassLike, competitionId: string): PassMove {
  if (pass.state === "reserved" && pass.competitionId === competitionId) return { next: { state: "available", competitionId: null }, changed: true };
  if (pass.state === "available") return { next: pass, changed: false };
  if (pass.state === "reserved") return passFail("O passe está reservado para outro desafio.");
  return passFail("O passe já foi utilizado: o serviço de organização foi prestado.");
}
/** Passes creditados por um pedido: ids fixos (pedido + posição), então confirmar duas vezes o mesmo pagamento não cria passes novos. */
export const passIdsForOrder = (orderId: string, quantity: number): string[] => Array.from({ length: quantity }, (_, i) => `${orderId}_${i + 1}`);

export type Settings = { passPriceCents: number | null; financeMode: "test" | "live"; providerConfigured: boolean; sponsorContact: { label: string; kind: "whatsapp" | "email" | "url"; value: string } | null };
export function normalizeSettings(input: unknown): Settings {
  const raw = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, any> : {};
  const price = raw.passPriceCents === null || raw.passPriceCents === undefined || raw.passPriceCents === "" ? null : Number(raw.passPriceCents);
  if (price !== null && (!Number.isInteger(price) || price < 1 || price > 10_000_000)) fail("invalid-argument", "Preço do passe inválido (informe em centavos, maior que zero).");
  const c = raw.sponsorContact && typeof raw.sponsorContact === "object" ? raw.sponsorContact as Record<string, any> : null;
  let sponsorContact: Settings["sponsorContact"] = null;
  if (c && text(c.value, 200)) {
    const kind = text(c.kind, 10);
    if (!["whatsapp", "email", "url"].includes(kind)) fail("invalid-argument", "Tipo de contato inválido.");
    const value = text(c.value, 200);
    if (kind === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) fail("invalid-argument", "E-mail de contato inválido.");
    if (kind === "url" && !/^https:\/\/[^\s]+$/.test(value)) fail("invalid-argument", "O link de contato precisa começar com https://.");
    if (kind === "whatsapp" && !/^\+?\d{10,15}$/.test(value.replace(/[\s()-]/g, ""))) fail("invalid-argument", "WhatsApp de contato inválido.");
    sponsorContact = { label: text(c.label, 60) || "Contato oficial NVU", kind: kind as "whatsapp" | "email" | "url", value };
  }
  const financeMode = raw.financeMode === "live" ? "live" : "test";
  return { passPriceCents: price, financeMode, providerConfigured: raw.providerConfigured === true, sponsorContact };
}
/** Pagamento real só com modo "live" E provedor configurado; caso contrário tudo é ambiente de testes. */
export const financeEnvironment = (s: Pick<Settings, "financeMode" | "providerConfigured">): "test" | "live" => s.financeMode === "live" && s.providerConfigured ? "live" : "test";
/** Preço de teste (simulado) usado SÓ em ambiente de testes quando a organização ainda não definiu o preço: nenhum dinheiro real é cobrado. */
export const SANDBOX_PASS_PRICE_CENTS = 1000;
/** Preço efetivo do passe: o configurado pela organização; sem ele, só o ambiente de TESTES usa o preço simulado (pagamento real nunca assume valor). */
export const effectivePassPrice = (s: Pick<Settings, "passPriceCents" | "financeMode" | "providerConfigured">): number | null => s.passPriceCents ?? (financeEnvironment(s) === "test" ? SANDBOX_PASS_PRICE_CENTS : null);

// ───────────────────────── Viagens: o que conta ─────────────────────────
/** Registro de uma viagem que contou: o que a tela de acompanhamento mostra (o valor em dinheiro NÃO entra). */
export type TripRecord = { tripId: string; atMs: number; origin: string; destination: string; km: number | null; vehicleName: string; plate: string };
export type TripFacts = {
  tripId: string; driverId: string; /** horário do EVENTO (conclusão/fechamento/data); nunca o horário de envio ao aplicativo. */ atMs: number | null;
  simulatorId: string; vehicleId: string; hasTrailer: boolean; validated: boolean; awaiting: boolean;
  /** Registrada pelo Modo PRO (automático). Print e lançamento manual nunca contam em desafios e eventos. */
  proMode: boolean;
  detail?: TripRecord;
};

export type RegistrationMode = "pro" | "print" | "other";
const mark = (value: unknown): string => typeof value === "string" ? value.trim() : "";
/**
 * Como a viagem foi registrada. SÓ o Modo PRO (automação do Android ou telemetria do Windows) conta em desafios e eventos: a
 * comprovação por imagem (Print) é menos segura e o lançamento manual não tem comprovação. Viagem já VALIDADA exige as marcas que
 * o servidor grava (`receiptEventKey` junto da automação/telemetria); viagem ainda aguardando validação vale pelo que o aplicativo declarou.
 */
export function registrationModeOf(trip: Record<string, any> | undefined, validated: boolean): RegistrationMode {
  const t = trip || {};
  const entry = mark(t.gtoEntryMode).toLowerCase(), source = mark(t.source).toUpperCase();
  if (entry === "print" || source.includes("PRINT") || mark(t.imageHash) || mark(t.storageReceiptKey) || mark(t.comprovanteUrl)) return "print";
  const automation = t.simpleAutomation === true;
  const telemetry = t.telemetryEvidenceVersion === 1 || mark(t.automationSource).toUpperCase().startsWith("SCS_TELEMETRY") || (t.scsTelemetry != null && typeof t.scsTelemetry === "object");
  if (!automation && !telemetry) return "other";
  return validated && !mark(t.receiptEventKey) ? "other" : "pro";
}
export type Judgement = { verdict: "counted" | "awaiting" | "ignored"; reason: string };
/**
 * Uma viagem só conta se for do participante, estiver dentro do período, atender às condições, for validada pela NVU e ainda não ter sido
 * contabilizada nesta competição. Sem horário de evento não conta (o horário de envio não é o horário do percurso).
 */
export function judgeTrip(trip: TripFacts, input: { participantId: string; terms: Terms; windowStartMs: number; windowEndMs: number; alreadyCounted: boolean; participantVehicleId?: string }): Judgement {
  const { terms } = input;
  if (trip.driverId !== input.participantId) return { verdict: "ignored", reason: "wrong_driver" };
  if (input.alreadyCounted) return { verdict: "ignored", reason: "already_counted" };
  if (!trip.proMode) return { verdict: "ignored", reason: "not_pro_mode" };
  if (trip.atMs == null) return { verdict: "ignored", reason: "no_event_time" };
  if (trip.atMs < input.windowStartMs || trip.atMs > input.windowEndMs) return { verdict: "ignored", reason: "outside_period" };
  if (trip.simulatorId && trip.simulatorId !== terms.simulatorId) return { verdict: "ignored", reason: "wrong_simulator" };
  // O veículo escolhido fica registrado: viagem com OUTRO veículo não conta. Viagem sem veículo gravado não dá para conferir e conta.
  if (input.participantVehicleId && trip.vehicleId && trip.vehicleId !== input.participantVehicleId) return { verdict: "ignored", reason: "vehicle_not_registered" };
  if (terms.transport.trailerRule === "required" && !trip.hasTrailer) return { verdict: "ignored", reason: "trailer_required" };
  if (terms.transport.trailerRule === "none" && trip.hasTrailer) return { verdict: "ignored", reason: "trailer_not_allowed" };
  if (trip.validated) return { verdict: "counted", reason: "" };
  return trip.awaiting ? { verdict: "awaiting", reason: "awaiting_conference" } : { verdict: "ignored", reason: "not_validated" };
}
export const tripLedgerId = (competitionId: string, tripId: string): string => `${competitionId}__${tripId}`.replace(/\//g, "_").slice(0, 300);

// ───────────────────────── Classificação e resultado (a MESMA fonte para tudo) ─────────────────────────
export type ProgressRow = { valid: number; awaiting: number; lastTripAtMs: number; updatedAtMs: number; /** viagens que contaram (as mais recentes), para o acompanhamento ao vivo */ trips?: TripRecord[] };
export type Outcome = "win" | "loss" | "draw";
export type StandingEntry = { id: string; kind: "driver" | "team" | "company"; label: string; valid: number; position: number; outcome: Outcome; contributions?: { uid: string; name: string; valid: number }[] };

/** Unidades que disputam: motoristas (duelo e evento), duplas (soma dos dois) ou empresas (viagens do representante). */
export function standingOf(c: Pick<CompetitionLike, "modality" | "members">, progress: Record<string, ProgressRow | undefined>): StandingEntry[] {
  const valid = (uid: string) => progress[uid]?.valid ?? 0;
  let units: Omit<StandingEntry, "position" | "outcome">[] = [];
  const members = memberList(c);
  if (c.modality === "pairs") {
    for (const team of ["A", "B"] as const) {
      const mine = members.filter(m => m.team === team);
      units.push({ id: `team_${team}`, kind: "team", label: `Dupla ${team}`, valid: mine.reduce((sum, m) => sum + valid(m.uid), 0), contributions: mine.map(m => ({ uid: m.uid, name: m.name, valid: valid(m.uid) })).sort((a, b) => b.valid - a.valid || a.uid.localeCompare(b.uid)) });
    }
  } else if (c.modality === "companies") {
    units = members.map(m => ({ id: m.companyId, kind: "company" as const, label: m.companyName || "Empresa", valid: valid(m.uid), contributions: [{ uid: m.uid, name: m.name, valid: valid(m.uid) }] }));
  } else {
    units = members.map(m => ({ id: m.uid, kind: "driver" as const, label: m.name || "Motorista", valid: valid(m.uid) }));
  }
  units.sort((a, b) => b.valid - a.valid || a.id.localeCompare(b.id));
  // Classificação de competição: 1, 2, 2, 4 (empates dividem a posição).
  const top = units.length ? units[0].valid : 0;
  const leaders = units.filter(u => u.valid === top);
  const out: StandingEntry[] = [];
  units.forEach((u, index) => {
    const position = index > 0 && units[index - 1].valid === u.valid ? out[index - 1].position : index + 1;
    // Sem viagem válida de ninguém, ou liderança dividida, é empate para os líderes.
    const outcome: Outcome = u.valid === top ? (top === 0 || leaders.length > 1 ? "draw" : "win") : "loss";
    out.push({ ...u, position, outcome });
  });
  return out;
}
export const isTiedForFirst = (standing: StandingEntry[]): boolean => standing.filter(s => s.position === 1).length > 1;
/** Progresso do participante contra a meta (0–100). */
export const progressPercent = (valid: number, goal: number): number => goal > 0 ? Math.min(100, Math.round((valid / goal) * 100)) : 0;

export type ResultDoc = {
  status: "preliminary" | "final"; computedAtMs: number; publishedAtMs: number; contestUntilMs: number; standing: StandingEntry[];
  tie: boolean; winnerIds: string[]; contests: { id: string; byUid: string; atMs: number; reason: string; status: "open" | "resolved"; decision?: string }[];
  homologatedBy?: string; homologatedAtMs?: number;
};
export function buildPreliminaryResult(c: Pick<CompetitionLike, "modality" | "members">, progress: Record<string, ProgressRow | undefined>, nowMs: number): ResultDoc {
  const standing = standingOf(c, progress);
  return { status: "preliminary", computedAtMs: nowMs, publishedAtMs: nowMs, contestUntilMs: nowMs + LIMITS.contestWindowMs, standing, tie: isTiedForFirst(standing), winnerIds: standing.filter(s => s.outcome === "win").map(s => s.id), contests: [] };
}
export const contestOpen = (result: Pick<ResultDoc, "contestUntilMs">, nowMs: number): boolean => nowMs < result.contestUntilMs;

/** Conflito de interesse na homologação: participante, ligado a empresa participante, ou quem criou a competição. */
export function homologationConflict(input: { uid: string; participantIds: string[]; participantCompanyIds: string[]; userCompanyIds: string[]; createdBy: string; kind: Kind }): string | null {
  if (input.participantIds.includes(input.uid)) return "Quem participa da competição não pode homologá-la.";
  const mine = new Set(input.userCompanyIds);
  if (input.participantCompanyIds.some(id => mine.has(id))) return "Você está ligado a uma empresa participante e não pode homologar esta competição.";
  if (input.kind === "challenge" && input.createdBy === input.uid) return "Quem criou o desafio não pode homologá-lo.";
  return null;
}

// ───────────────────────── Estatísticas do perfil competitivo (só resultados homologados) ─────────────────────────
export type ProfileStats = { completed: number; wins: number; losses: number; draws: number; recent: { competitionId: string; title: string; modality: Modality; simulatorId: string; outcome: Outcome; endedAtMs: number }[] };
export const emptyStats = (): ProfileStats => ({ completed: 0, wins: 0, losses: 0, draws: 0, recent: [] });
export function applyOutcome(stats: ProfileStats | null | undefined, entry: { competitionId: string; title: string; modality: Modality; simulatorId: string; outcome: Outcome; endedAtMs: number }): ProfileStats {
  const base = stats ?? emptyStats();
  if (base.recent.some(r => r.competitionId === entry.competitionId)) return base;   // idempotente: a mesma competição não conta duas vezes
  return {
    completed: base.completed + 1, wins: base.wins + (entry.outcome === "win" ? 1 : 0), losses: base.losses + (entry.outcome === "loss" ? 1 : 0), draws: base.draws + (entry.outcome === "draw" ? 1 : 0),
    recent: [entry, ...base.recent].slice(0, LIMITS.recentResults),
  };
}
export function normalizeFavoriteIds(input: unknown): string[] {
  if (!Array.isArray(input)) fail("invalid-argument", "Informe a lista de veículos favoritos.");
  const ids = [...new Set((input as unknown[]).map(x => text(x, 180)).filter(Boolean))];
  if (ids.length > LIMITS.maxFavorites) fail("invalid-argument", `Escolha no máximo ${LIMITS.maxFavorites} veículos favoritos.`);
  return ids;
}

// ───────────────────────── Prêmio patrocinado e carteira ─────────────────────────
export type Prize = { totalCents: number; shares: number[]; sponsorName: string; funded: boolean; fundingRef: string };
export function normalizePrize(input: unknown): Prize {
  const raw = input && typeof input === "object" ? input as Record<string, any> : {};
  const total = Number(raw.totalCents);
  if (!Number.isInteger(total) || total < 1 || total > 100_000_000) fail("invalid-argument", "Informe o valor do prêmio em centavos (maior que zero).");
  const shares = (Array.isArray(raw.shares) && raw.shares.length ? raw.shares : [100]).map(Number);
  if (shares.length > 3 || shares.some(s => !Number.isInteger(s) || s < 1 || s > 100) || shares.reduce((a, b) => a + b, 0) !== 100) fail("invalid-argument", "A divisão do prêmio precisa somar 100% (no máximo 3 colocações).");
  return { totalCents: total, shares, sponsorName: text(raw.sponsorName, 80), funded: raw.funded === true, fundingRef: text(raw.fundingRef, 120) };
}
/**
 * Divide o prêmio pelas colocações. Empatados na mesma posição dividem a soma das cotas das posições que ocupam (em centavos inteiros;
 * o resto vai, um centavo por vez, para quem vem primeiro na ordem estável do ID). A soma distribuída é SEMPRE igual ao total.
 */
export function splitPrize(prize: Pick<Prize, "totalCents" | "shares">, standing: { id: string; position: number }[]): Record<string, number> {
  const out: Record<string, number> = {};
  const byPosition = new Map<number, string[]>();
  for (const s of standing) byPosition.set(s.position, [...(byPosition.get(s.position) || []), s.id]);
  const slots = prize.shares.map(share => Math.floor(prize.totalCents * share / 100));
  slots[0] += prize.totalCents - slots.reduce((a, b) => a + b, 0);   // sobra da divisão percentual vai para a primeira cota
  let slot = 0;
  for (const position of [...byPosition.keys()].sort((a, b) => a - b)) {
    const ids = (byPosition.get(position) || []).sort();
    if (slot >= slots.length) break;
    const take = Math.min(ids.length, slots.length - slot), pool = slots.slice(slot, slot + take).reduce((a, b) => a + b, 0);
    const base = Math.floor(pool / ids.length); let rest = pool - base * ids.length;
    for (const id of ids) { out[id] = (out[id] || 0) + base + (rest > 0 ? 1 : 0); if (rest > 0) rest -= 1; }
    slot += take;
  }
  return out;
}

export type WalletState = "pending" | "available" | "in_payment" | "paid" | "void";
export type WalletEntry = { amountCents: number; state: WalletState };
export const walletTotals = (entries: WalletEntry[]) => entries.reduce((t, e) => {
  if (e.state === "pending") t.pendingCents += e.amountCents; else if (e.state === "available") t.availableCents += e.amountCents;
  else if (e.state === "in_payment") t.inPaymentCents += e.amountCents; else if (e.state === "paid") t.paidCents += e.amountCents;
  return t;
}, { pendingCents: 0, availableCents: 0, inPaymentCents: 0, paidCents: 0 });

/** Semana de segunda a domingo no horário de Brasília (UTC−3). Devolve a data (AAAA-MM-DD) da segunda-feira. */
export function weekKeyBRT(ms: number): string {
  const local = new Date(ms - 3 * 3_600_000), day = local.getUTCDay();   // 0 = domingo
  const monday = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - ((day + 6) % 7)));
  return monday.toISOString().slice(0, 10);
}
export const payoutId = (uid: string, weekKey: string): string => `${uid}__${weekKey}`;
/** Valor mínimo solicitado: a partir de R$ 20,01. Uma solicitação por beneficiário por semana (o id do documento garante). */
export function assertPayoutAmount(availableCents: number): void {
  if (availableCents < LIMITS.minPayoutCents) fail("failed-precondition", "O saldo disponível precisa ser de pelo menos R$ 20,01 para solicitar o pagamento.");
}
export const isOfficialCapacity = (n: number): boolean => n === 5 || n === 10;
