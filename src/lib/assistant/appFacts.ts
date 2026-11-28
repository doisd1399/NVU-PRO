/**
 * Adaptadores: dados já carregados pelo app → fatos do assistente. Funções puras, sem rede e sem estado.
 * Regra geral: valor ausente, ainda carregando ou inválido vira `null`/`undefined` (desconhecido), nunca zero nem "sem pendências".
 */
export type Row = Record<string, any>;
export const RUNNING = ['active', 'delayed', 'awaiting_completion'] as const;
export const isRunning = (status: unknown): boolean => (RUNNING as readonly string[]).includes(String(status ?? '').trim().toLowerCase());

export const toMs = (v: any): number | null => {
  if (v == null || v === '') return null;
  try {
    const n = typeof v?.toMillis === 'function' ? v.toMillis() : typeof v?.seconds === 'number' ? v.seconds * 1000 : typeof v === 'number' ? v : Date.parse(String(v));
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch { return null; }
};

/** Mesmas referências dos cards: em andamento = início real; resultado = designação. O vencimento é o explícito do trabalho. */
export function workTiming(job: Row) {
  const startedMs = toMs(job.startedAt) ?? toMs(job.assignedAt) ?? toMs(job.createdAt);
  const dueMs = toMs(job.dueAt) ?? toMs(job.deadlineDate);
  const completedMs = toMs(job.completedAt);
  return { startedMs, dueMs, completedMs };
}

/** Percentual oficial: viagens confirmadas ÷ meta de viagens do trabalho. Sem meta válida ou sem contador, é desconhecido. */
export function progressPercentOf(job: Row): number | null {
  const total = Number(job.totalDeliveries ?? job.contractSnapshot?.totalDeliveries);
  const done = Number(job.progress);
  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(done) || done < 0) return null;
  return Math.min(100, Math.round((done / total) * 1000) / 10);
}

/** Tempo consumido do prazo (pode passar de 100). Exige início e vencimento válidos; senão não compara. */
export function elapsedPercentOf(job: Row, now: number): number | null {
  const { startedMs, dueMs } = workTiming(job);
  if (startedMs == null || dueMs == null || dueMs <= startedMs) return null;
  return Math.max(0, Math.round(((now - startedMs) / (dueMs - startedMs)) * 1000) / 10);
}

/** Resultado oficial de prazo (mesma comparação do resumo do resultado). null = não comparável. */
export function completedOnTimeOf(job: Row): boolean | null {
  const { dueMs, completedMs } = workTiming(job);
  return dueMs != null && completedMs != null ? completedMs <= dueMs : null;
}

/** Janela sem avanço: 15% da duração total, entre 15 minutos e 24 horas. Sem duração válida, não existe regra de inatividade. */
export function stallThresholdMs(job: Row): number | null {
  const { startedMs, dueMs } = workTiming(job);
  if (startedMs == null || dueMs == null || dueMs <= startedMs) return null;
  return Math.min(24 * 3_600_000, Math.max(15 * 60_000, (dueMs - startedMs) * 0.15));
}

/**
 * Pagamento de RECOMPENSA ligado a UM trabalho: pagamento → itens → oferta → trabalho.
 * Só existe quando todos os elos estão carregados; vários pagamentos com estados diferentes para o mesmo trabalho = desconhecido.
 */
export function paymentForWork(workId: string, offers: Row[] | null, payments: Row[] | null): { workId: string; state: 'pending' | 'recorded_paid' } | null {
  if (!offers || !payments || !workId) return null;
  const offerIds = new Set(offers.filter(o => o.jobId === workId).map(o => String(o.id)));
  if (!offerIds.size) return null;
  const rows = payments.filter(p => Array.isArray(p.items) && p.items.some((i: Row) => offerIds.has(String(i.offerId))));
  if (!rows.length) return null;
  const states = new Set(rows.map(p => p.status === 'pending' ? 'pending' : p.status === 'paid' || p.status === 'received' ? 'recorded_paid' : 'unknown'));
  if (states.size !== 1 || states.has('unknown')) return null;
  return { workId, state: [...states][0] as 'pending' | 'recorded_paid' };
}

// ───────────────────────── Regras oficiais de classificação (UMA só, para empresa e motorista) ─────────────────────────
/** Trabalho em curso: em andamento, atrasado ou aguardando finalização (não conta "recebido, ainda não iniciado"). */
export const isOpenWork = (job: Row): boolean => isRunning(job.status) && job.status !== 'pending';
/**
 * Prazo vencido: trabalho em curso, prazo válido já passado e meta ainda não atingida. Vale igual para quem acompanha a empresa e para
 * o motorista; uma prorrogação (novo prazo) muda o resultado na hora, e um trabalho concluído/cancelado nunca é "vencido".
 * O percentual de tempo consumido (ex.: 254,4%) é só interno e nunca aparece como texto para a pessoa.
 */
export const isOverdueWork = (job: Row, now: number): boolean => {
  if (!isOpenWork(job)) return false;
  const { dueMs } = workTiming(job);
  return dueMs != null && now > dueMs && progressPercentOf(job) !== 100;
};
/** Meta atingida aguardando finalização (a conclusão só vale depois de finalizar). */
export const isReadyWork = (job: Row): boolean => isOpenWork(job) && job.status === 'awaiting_completion';

// ───────────────────────── Texto em português (números, plural, formato) ─────────────────────────
const NUMBER = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
/** 41,7 · 7 · 1.250 (vírgula decimal; sem casas inúteis). */
export const fmtNumber = (n: number): string => NUMBER.format(n);
/** "41,7%". Desconhecido vira texto neutro, nunca zero. */
export const fmtPercent = (n: number | null): string => n == null ? 'não confirmado' : `${fmtNumber(n)}%`;
export const plural = (n: number, one: string, many: string): string => n === 1 ? one : many;
/** "1 trabalho" · "7 trabalhos" · "0 trabalhos". */
export const countOf = (n: number, one: string, many: string): string => `${fmtNumber(n)} ${plural(n, one, many)}`;
/** "5 de 12 viagens confirmadas" · "0 de 1 viagem confirmada". */
export const tripsDone = (done: number, total: number): string => `${fmtNumber(done)} de ${fmtNumber(total)} ${total === 1 ? 'viagem confirmada' : 'viagens confirmadas'}`;
/** "faltam 7" · "falta 1" · "meta atingida". */
export const tripsLeft = (left: number): string => left <= 0 ? 'meta atingida' : left === 1 ? 'falta 1' : `faltam ${fmtNumber(left)}`;
/** Viagens de um trabalho: total da meta, confirmadas e o que falta; null se não houver meta válida. */
export function tripsOf(job: Row): { done: number; total: number; left: number } | null {
  const total = Number(job.totalDeliveries ?? job.contractSnapshot?.totalDeliveries), done = Number(job.progress);
  return Number.isFinite(total) && total > 0 && Number.isFinite(done) && done >= 0 ? { done, total, left: Math.max(0, total - done) } : null;
}
/** "5 de 12 viagens confirmadas; faltam 7." */
export const tripsSentence = (job: Row): string | null => { const t = tripsOf(job); return t ? `${tripsDone(t.done, t.total)}; ${tripsLeft(t.left)}.` : null; };
