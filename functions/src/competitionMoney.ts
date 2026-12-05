/**
 * Competições — contas do dinheiro da Arena (PURAS: sem banco, sem relógio). Níveis dos desafios, taxa, pote e divisão dos eventos,
 * liquidação (vencedor / empate / devolução) e a conferência do livro-razão. Tudo em centavos inteiros.
 *
 * Regras de negócio aprovadas em `docs/PLANO-ARENA-DINHEIRO.md`; o plano técnico está em `docs/PLANO-IMPLEMENTACAO-ARENA-DINHEIRO.md`.
 * Os VALORES (níveis, taxas, vagas, divisão) são parâmetros da organização (`competition_settings/money`) e são GRAVADOS em cada
 * competição quando ela nasce: mudar um parâmetro nunca altera uma disputa em andamento.
 */
import { LIMITS, splitPrize, type Member, type Status } from "./competitionPolicy";
import { fail } from "./operationalCommandPolicy";

export const MONEY_SETTINGS_DOC = "money";
export const COMPETITION_PAYMENTS = "competition_payments";
export const COMPETITION_LEDGER = "competition_ledger";
export const COMPETITION_AUDIT = "competition_audit";
export const COMPETITION_MONEY_PAIRS = "competition_money_pairs";

export type Tier = { id: string; label: string; stakeCents: number };
export type Bracket = { from: number; to: number; shares: number[] };
export type MoneySettings = {
  /** Chave geral: desligada por padrão. Com ela desligada nada muda para ninguém. */
  enabled: boolean;
  /** Pessoas liberadas para o piloto quando a chave geral está desligada. */
  pilotUids: string[];
  desafio: { tiers: Tier[]; feeBps: number; durationsMin: number[] };
  evento: { entryCents: number[]; feeBps: number; minParticipants: number; capacity: number; brackets: Bracket[] };
  /** Valor mínimo do saque. Um saque por semana por pessoa: garantido pelo id fixo da solicitação (`uid__semana`). */
  saque: { minCents: number };
  /** `dailyCents`: total que uma pessoa pode colocar em disputas por dia (pagamentos das últimas 24 h). `pairPerDay`/`pairGapMin`: desafios com valor entre as mesmas duas pessoas (conluio). */
  limites: { dailyCents: number; pairPerDay: number; pairGapMin: number };
};

export const DEFAULT_MONEY_SETTINGS: MoneySettings = {
  enabled: false,
  pilotUids: [],
  desafio: {
    tiers: [{ id: "eco", label: "Econômico", stakeCents: 1000 }, { id: "mid", label: "Mediano", stakeCents: 1500 }, { id: "pro", label: "Lucrativo", stakeCents: 2000 }],
    feeBps: 1500, durationsMin: [40, 60, 90],
  },
  evento: {
    entryCents: [1000, 1500, 2000], feeBps: 2500, minParticipants: 5, capacity: 20,
    brackets: [{ from: 5, to: 9, shares: [65, 35] }, { from: 10, to: 14, shares: [50, 30, 20] }, { from: 15, to: 20, shares: [35, 25, 18, 12, 10] }],
  },
  saque: { minCents: 2000 },
  limites: { dailyCents: 10_000, pairPerDay: 3, pairGapMin: 10 },
};

/** Texto curto sem caracteres de controle. */
const short = (value: unknown, max: number): string => typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
const intIn = (value: unknown, min: number, max: number, message: string): number => {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) fail("invalid-argument", message);
  return n;
};
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Valida e completa os parâmetros. Campo ausente usa o padrão; campo inválido é recusado com a mensagem do que está errado. */
export function normalizeMoneySettings(input: unknown): MoneySettings {
  const raw = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, any> : {};
  const base = clone(DEFAULT_MONEY_SETTINGS);
  const d = raw.desafio && typeof raw.desafio === "object" ? raw.desafio as Record<string, any> : {};
  const e = raw.evento && typeof raw.evento === "object" ? raw.evento as Record<string, any> : {};
  const s = raw.saque && typeof raw.saque === "object" ? raw.saque as Record<string, any> : {};
  const l = raw.limites && typeof raw.limites === "object" ? raw.limites as Record<string, any> : {};

  let tiers = base.desafio.tiers;
  if (Array.isArray(d.tiers)) {
    if (d.tiers.length < 1 || d.tiers.length > 5) fail("invalid-argument", "Informe de 1 a 5 níveis de desafio.");
    const seen = new Set<string>();
    tiers = d.tiers.map((item: any, index: number) => {
      const id = short(item?.id, 20).toLowerCase().replace(/[^a-z0-9_-]/g, "");
      if (!id || seen.has(id)) fail("invalid-argument", `O nível ${index + 1} precisa de um código único (letras e números).`);
      seen.add(id);
      const label = short(item?.label, 30);
      if (!label) fail("invalid-argument", `Dê um nome ao nível ${index + 1}.`);
      return { id, label, stakeCents: intIn(item?.stakeCents, 100, 100_000, `O valor do nível "${label}" precisa ficar entre R$ 1,00 e R$ 1.000,00.`) };
    });
  }
  const feeBps = d.feeBps === undefined ? base.desafio.feeBps : intIn(d.feeBps, 0, 5000, "A taxa dos desafios precisa ficar entre 0% e 50%.");
  const durations = d.durationsMin === undefined ? base.desafio.durationsMin : (Array.isArray(d.durationsMin) ? d.durationsMin : []).map((x: unknown) => intIn(x, 10, 24 * 60, "As durações sugeridas precisam ficar entre 10 minutos e 24 horas."));
  if (!durations.length || durations.length > 6) fail("invalid-argument", "Informe de 1 a 6 durações sugeridas.");

  const entryCents = e.entryCents === undefined ? base.evento.entryCents : (Array.isArray(e.entryCents) ? e.entryCents : []).map((x: unknown) => intIn(x, 100, 100_000, "A inscrição precisa ficar entre R$ 1,00 e R$ 1.000,00."));
  if (!entryCents.length || entryCents.length > 5) fail("invalid-argument", "Informe de 1 a 5 valores de inscrição.");
  const eventFee = e.feeBps === undefined ? base.evento.feeBps : intIn(e.feeBps, 0, 5000, "A taxa dos eventos precisa ficar entre 0% e 50%.");
  const minParticipants = e.minParticipants === undefined ? base.evento.minParticipants : intIn(e.minParticipants, 2, 50, "O mínimo de inscritos precisa ficar entre 2 e 50.");
  const capacity = e.capacity === undefined ? base.evento.capacity : intIn(e.capacity, minParticipants, 50, "As vagas precisam ser pelo menos o mínimo de inscritos (e no máximo 50).");
  let brackets = base.evento.brackets;
  if (Array.isArray(e.brackets)) {
    brackets = e.brackets.map((item: any) => ({ from: Number(item?.from), to: Number(item?.to), shares: (Array.isArray(item?.shares) ? item.shares : []).map(Number) }));
  } else if (e.minParticipants !== undefined || e.capacity !== undefined) {
    // Mudou o mínimo ou as vagas sem trazer a divisão: ajusta a primeira e a última faixa para continuar cobrindo todos os números de inscritos.
    brackets = base.evento.brackets.filter(b => b.to >= minParticipants && b.from <= capacity).map(b => ({ ...b, shares: [...b.shares] }));
    if (brackets.length) { brackets[0].from = minParticipants; brackets[brackets.length - 1].to = capacity; }
  }
  validateBrackets(brackets, minParticipants, capacity);

  const minCents = s.minCents === undefined ? base.saque.minCents : intIn(s.minCents, 100, 1_000_000, "O saque mínimo precisa ficar entre R$ 1,00 e R$ 10.000,00.");
  const dailyCents = l.dailyCents === undefined ? base.limites.dailyCents : intIn(l.dailyCents, 100, 10_000_000, "O limite diário por pessoa precisa ficar entre R$ 1,00 e R$ 100.000,00.");
  const pairPerDay = l.pairPerDay === undefined ? base.limites.pairPerDay : intIn(l.pairPerDay, 1, 20, "O limite de desafios com valor entre as mesmas duas pessoas precisa ficar entre 1 e 20 por dia.");
  const pairGapMin = l.pairGapMin === undefined ? base.limites.pairGapMin : intIn(l.pairGapMin, 0, 24 * 60, "O intervalo entre desafios com valor das mesmas duas pessoas precisa ficar entre 0 e 1440 minutos.");
  const pilot = Array.isArray(raw.pilotUids) ? [...new Set(raw.pilotUids.map((x: unknown) => short(x, 128)).filter(Boolean))].slice(0, 200) as string[] : base.pilotUids;
  return {
    enabled: raw.enabled === true, pilotUids: pilot,
    desafio: { tiers, feeBps, durationsMin: [...new Set(durations as number[])].sort((a, b) => a - b) },
    evento: { entryCents: [...new Set(entryCents as number[])].sort((a, b) => a - b), feeBps: eventFee, minParticipants, capacity, brackets },
    saque: { minCents }, limites: { dailyCents, pairPerDay, pairGapMin },
  };
}

/** Faixas contíguas cobrindo de `min` a `capacity`; cada divisão soma 100% e não tem mais cotas que o menor número de inscritos da faixa. */
export function validateBrackets(brackets: Bracket[], min: number, capacity: number): void {
  if (!brackets.length || brackets.length > 6) fail("invalid-argument", "Informe de 1 a 6 faixas de divisão do pote.");
  let expectedFrom = min;
  for (const b of brackets) {
    if (!Number.isInteger(b.from) || !Number.isInteger(b.to) || b.from !== expectedFrom || b.to < b.from) fail("invalid-argument", `As faixas precisam ser contínuas, começando em ${min} inscritos.`);
    if (!b.shares.length || b.shares.length > 10 || b.shares.some(x => !Number.isInteger(x) || x < 1 || x > 100) || b.shares.reduce((a, c) => a + c, 0) !== 100) fail("invalid-argument", `A divisão da faixa ${b.from}–${b.to} precisa somar 100%.`);
    if (b.shares.length > b.from) fail("invalid-argument", `A faixa ${b.from}–${b.to} não pode premiar mais pessoas do que o mínimo de inscritos dela.`);
    expectedFrom = b.to + 1;
  }
  if (expectedFrom - 1 !== capacity) fail("invalid-argument", `As faixas precisam terminar nas ${capacity} vagas.`);
}

// ───────────────────────── Contas ─────────────────────────
/** Taxa em centavos: meia unidade para cima ("3,00", "4,50", "6,00" nos três níveis). */
export const feeCents = (grossCents: number, feeBps: number): number => Math.floor((grossCents * feeBps + 5000) / 10_000);

export const tierOf = (settings: MoneySettings, tierId: string): Tier | undefined => settings.desafio.tiers.find(t => t.id === tierId);

/** Quanto cada lado recebe se vencer, perde ou empatar — para a tela mostrar antes de aceitar. `participants` é o total de pessoas que colocam o valor. */
export function tierPreview(stakeCents: number, feeBps: number, participants = 2, winners = 1) {
  const gross = stakeCents * participants, fee = feeCents(gross, feeBps), net = gross - fee, win = Math.floor(net / winners);
  const profit = win - stakeCents;
  // Ponto de equilíbrio: fração das disputas que é preciso vencer para sair no zero (valor colocado ÷ valor recebido).
  return { grossCents: gross, feeCents: fee, winCents: win, profitCents: profit, profitPct: stakeCents ? Math.round((profit / stakeCents) * 100) : 0, lossCents: -stakeCents, breakEvenPct: win ? Math.round((stakeCents / win) * 100) : 0 };
}

export type MoneyLine = { kind: "prize" | "refund"; amountCents: number };
export type Settlement = { entries: Record<string, MoneyLine>; feeCents: number; grossCents: number; reason: "winner" | "draw" | "refund_all" };

/**
 * Liquidação de um desafio com valor. `outcomes` é o resultado de cada pessoa ("win" | "loss" | "draw") e `order` a ordem estável usada para
 * o centavo que sobra da divisão entre vencedores. Empate (ou qualquer resultado que não seja vencedores × perdedores) devolve tudo, sem taxa.
 */
export function challengeSettlement(input: { stakeCents: number; feeBps: number; holders: string[]; outcomes: Record<string, string> }): Settlement {
  const holders = [...new Set(input.holders)].sort();
  const gross = input.stakeCents * holders.length;
  const refundAll = (reason: Settlement["reason"]): Settlement => ({ entries: Object.fromEntries(holders.map(uid => [uid, { kind: "refund" as const, amountCents: input.stakeCents }])), feeCents: 0, grossCents: gross, reason });
  const winners = holders.filter(uid => input.outcomes[uid] === "win"), losers = holders.filter(uid => input.outcomes[uid] === "loss");
  if (!winners.length) return refundAll("draw");
  if (!losers.length || winners.length + losers.length !== holders.length) return refundAll("refund_all");
  const fee = feeCents(gross, input.feeBps), net = gross - fee;
  const base = Math.floor(net / winners.length);
  let rest = net - base * winners.length;
  const entries: Record<string, MoneyLine> = {};
  for (const uid of winners) { entries[uid] = { kind: "prize", amountCents: base + (rest > 0 ? 1 : 0) }; if (rest > 0) rest -= 1; }
  return { entries, feeCents: fee, grossCents: gross, reason: "winner" };
}

/** Faixa do evento para o número de inscritos (null = abaixo do mínimo ou acima das vagas). */
export const bracketFor = (settings: Pick<MoneySettings, "evento">, count: number): Bracket | null => settings.evento.brackets.find(b => count >= b.from && count <= b.to) || null;

/** Pote de um evento: inscrições retidas menos a taxa da NVU. */
export function eventPot(entryCents: number, count: number, feeBps: number) {
  const gross = entryCents * count, fee = feeCents(gross, feeBps);
  return { grossCents: gross, feeCents: fee, potCents: gross - fee };
}

/**
 * Liquidação de um evento com pote. Só PONTUA quem fez ao menos uma viagem válida: sem pontuação não há prêmio. Premiados seguem a faixa
 * travada pelo número de inscritos; centavos para baixo e a sobra vai ao 1º (a regra do `splitPrize`).
 * Devolve tudo, sem taxa, quando (a) ninguém pontuou (o evento não aconteceu) ou (b) o empate é tão grande que algum premiado receberia
 * MENOS do que pagou — a regra do plano é que todo premiado sai com mais do que colocou.
 */
export function eventSettlement(input: { entryCents: number; feeBps: number; holders: string[]; shares: number[]; standing: { id: string; position: number; valid: number }[] }): Settlement {
  const holders = [...new Set(input.holders)].sort();
  const refundAll = (reason: Settlement["reason"]): Settlement => ({ entries: Object.fromEntries(holders.map(uid => [uid, { kind: "refund" as const, amountCents: input.entryCents }])), feeCents: 0, grossCents: input.entryCents * holders.length, reason });
  const scored = input.standing.filter(s => holders.includes(s.id) && s.valid > 0);
  if (!holders.length || !input.shares.length || !scored.length) return refundAll("refund_all");
  const pot = eventPot(input.entryCents, holders.length, input.feeBps);
  const split = splitPrize({ totalCents: pot.potCents, shares: input.shares }, scored.map(s => ({ id: s.id, position: s.position })));
  let distributed = Object.values(split).reduce((a, b) => a + b, 0);
  const first = [...scored].sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : 1))[0];
  // Defesa: a soma distribuída fecha SEMPRE com o pote (a diferença, se houver, vai ao 1º colocado).
  if (distributed !== pot.potCents) { split[first.id] = (split[first.id] || 0) + (pot.potCents - distributed); distributed = pot.potCents; }
  if (Object.values(split).some(cents => cents > 0 && cents <= input.entryCents)) return refundAll("draw");
  const entries: Record<string, MoneyLine> = {};
  for (const [uid, cents] of Object.entries(split)) if (cents > 0) entries[uid] = { kind: "prize", amountCents: cents };
  return { entries, feeCents: pot.feeCents, grossCents: pot.grossCents, reason: "winner" };
}

// ───────────────────────── Livro-razão ─────────────────────────
export type LedgerType = "hold" | "prize" | "refund" | "fee";
export type LedgerLine = { competitionId: string; userId: string; type: LedgerType; amountCents: number };
/** Id fixo por movimento: gravar duas vezes o mesmo movimento nunca soma duas vezes. */
export const ledgerId = (competitionId: string, type: LedgerType, subject: string): string => `${competitionId}__${type}__${subject}`.replace(/\//g, "_").slice(0, 300);

/**
 * Conferência de uma competição: tudo que entrou (hold) precisa ser igual ao que saiu (prize + refund + fee). Competição em andamento
 * (ainda sem liquidação) tem só `hold`: é custódia, não divergência.
 */
export function ledgerBalance(lines: LedgerLine[]) {
  const sum = (type: LedgerType) => lines.filter(l => l.type === type).reduce((a, l) => a + l.amountCents, 0);
  const held = sum("hold"), paid = sum("prize"), refunded = sum("refund"), fee = sum("fee");
  const out = paid + refunded + fee;
  return { heldCents: held, prizeCents: paid, refundCents: refunded, feeCents: fee, custodyCents: held - out, balanced: out === 0 || held === out };
}

// ───────────────────────── Limite do mesmo par (conluio) ─────────────────────────
export const pairKey = (a: string, b: string): string => [a, b].sort().join("__").replace(/\//g, "_");
export type PairEntry = { atMs: number; competitionId: string };
/**
 * Desafios com valor entre as MESMAS duas pessoas: no máximo `pairPerDay` em 24 h e com intervalo mínimo entre um e outro (Revanche incluída).
 * Devolve a lista nova (só as últimas 24 h + este) para gravar, ou a mensagem de recusa.
 */
export function pairCheck(entries: unknown, nowMs: number, competitionId: string, limits: { pairPerDay: number; pairGapMin: number }): { ok: true; entries: PairEntry[] } | { ok: false; message: string } {
  const recent = (Array.isArray(entries) ? entries : []).map((e: any) => ({ atMs: Number(e?.atMs) || 0, competitionId: String(e?.competitionId || "") })).filter(e => e.atMs > nowMs - 86_400_000);
  if (recent.some(e => e.competitionId === competitionId)) return { ok: true, entries: recent };
  const last = recent.reduce((max, e) => Math.max(max, e.atMs), 0);
  if (limits.pairGapMin > 0 && last && nowMs < last + limits.pairGapMin * 60_000) {
    const wait = Math.max(1, Math.ceil((last + limits.pairGapMin * 60_000 - nowMs) / 60_000));
    return { ok: false, message: `Aguarde ${wait} ${wait === 1 ? "minuto" : "minutos"} para desafiar esta mesma pessoa de novo com valor.` };
  }
  if (recent.length >= limits.pairPerDay) return { ok: false, message: `Limite de ${limits.pairPerDay} ${limits.pairPerDay === 1 ? "desafio" : "desafios"} com valor por dia com a mesma pessoa. Tente de novo amanhã.` };
  return { ok: true, entries: [...recent, { atMs: nowMs, competitionId }] };
}

// ───────────────────────── Evento com pote: relógio ─────────────────────────
/**
 * Estado de um evento com pote ANTES do início. Diferente do evento de vagas fixas: ele acontece com qualquer número de inscritos entre o
 * mínimo e as vagas. Antes do horário: `confirmed` quando atinge o mínimo (as inscrições continuam abertas até o início). No horário:
 * com todos presentes começa; senão espera a tolerância e começa só com quem confirmou presença (os demais saem com devolução); abaixo do
 * mínimo cancela e devolve tudo.
 */
export function potEventTransition(c: { members: Record<string, Member>; version: number; terms: { startsAtMs: number } }, minParticipants: number, nowMs: number): { status: Status; reason: string; drop: string[] } {
  const entries = Object.entries(c.members || {}), count = entries.length;
  const present = entries.filter(([, m]) => m.presenceVersion === c.version && m.presenceAtMs > 0 && m.vehicle !== null).map(([uid]) => uid);
  if (nowMs < c.terms.startsAtMs) return { status: count >= minParticipants ? "confirmed" : "invited", reason: "", drop: [] };
  if (count < minParticipants) return { status: "cancelled", reason: "below_minimum", drop: [] };
  if (present.length === count) return { status: "live", reason: "", drop: [] };
  if (nowMs < c.terms.startsAtMs + LIMITS.presenceGraceMs) return { status: "confirmed", reason: "", drop: [] };
  if (present.length < minParticipants) return { status: "cancelled", reason: "presence_missing", drop: [] };
  return { status: "live", reason: "", drop: entries.map(([uid]) => uid).filter(uid => !present.includes(uid)) };
}
