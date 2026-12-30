/**
 * Apresentação das três consultas: UM resumo compacto, UMA recomendação principal, até DUAS pendências secundárias e o resto atrás de
 * "ver mais". Funções puras sobre os mesmos dados já carregados (nenhuma leitura nova).
 *
 * Duas camadas, de propósito:
 *  - a lógica interna (fatos, motivo da prioridade, condição de resolução, regras acionadas) fica em `reason`/`resolves` e só aparece
 *    em "Detalhes";
 *  - o que a pessoa lê é uma frase natural, específica e curta ("BLS - 30 está com o prazo vencido." + "5 de 12 viagens confirmadas;
 *    faltam 7.") montada com o estado real. Percentuais de tempo consumido (ex.: 254,4%) nunca viram texto.
 *
 * Cada consulta seleciona conteúdo PRÓPRIO:
 *  Empresa    — "O que aconteceu?" (mudanças desde a última consulta válida) · "Como está a empresa?" (situação atual: trabalhos,
 *               progresso e prazos; resultados do período separados) · "O que precisa de mim?" (decisões por prioridade).
 *  Motorista  — "Novidades do trabalho" · "Andamento atual" · "Próxima ação".
 * Honestidade: adiar um aviso muda só o aviso, nunca a situação (o resumo continua contando o que está adiado); dado carregando é
 * sinalizado à parte ("atualizando…"), nunca dentro de uma frase de resultado.
 */
import { CURRENT_WORK_PATH } from '../driverWork';
import { completedOnTimeOf, countOf, fmtPercent, isOpenWork, plural, progressPercentOf, toMs, tripsOf, tripsSentence, tripsDone, tripsLeft, workTiming, type Row } from './appFacts';
import { buildHappened, FIRST_USE_NOTE, type ActionRef, type BriefInput, type BriefItem, type BriefKind, type BriefState, type Guard } from './briefing';
import type { ContextCueId } from './contextCatalog';
import { forecastOf, formatSpan, type SituationCard } from './situation';
import { formatPace, paceNeededMs, paceObservedMs } from './pace';

export type Tone = 'urgent' | 'attention' | 'info' | 'good';
/** Linha alinhada de informação ("Responsável · Caio Lima"): a tela desenha rótulo e valor em colunas, sem frase corrida. */
export type Fact = { label: string; value: string; tone?: Tone };
export type Progress = { done: number; total: number; pct: number };
/** Indicador do painel da empresa. */
export type Tile = { id: string; label: string; value: string; tone: Tone };
/** Cartão da operação atual do motorista. */
export type Hero = { title: string; progress: Progress | null; statusLine: string; dueLabel: string | null; dueTone: Tone; paceLine: string | null; tone: Tone };
export type OverviewItem = {
  id: string; kind: string; tone: Tone;
  /** Frase natural e curta (a que a pessoa lê). */ title: string;
  /** Segunda linha: progresso, prazo ou o que fazer. */ detail: string | null;
  /** Linha pequena: responsável, há quanto tempo, quando aconteceu. */ meta: string | null;
  actionLabel: string; action: ActionRef; guard: Guard; state: BriefState;
  /** Frase aprovada do catálogo (id lógico: o motor escolhe a variação tocável) ou null = só texto. */ cue: ContextCueId | null;
  priority: number; at: number | null; entityId: string | null; syncNote: string | null;
  /** Rótulo curto da situação ("Prazo vencido", "Meta atingida"…). */ badge: string; facts: Fact[]; progress: Progress | null;
  /** Interno, só em "Detalhes": por que está nesta posição e quando conta como resolvido. */ reason: string; resolves: string;
};
export type Overview = {
  kind: BriefKind; title: string; status: 'ok' | 'loading' | 'empty' | 'unavailable';
  /** O resumo compacto (uma linha). */ headline: string; headlineTone: Tone;
  primary: OverviewItem | null; secondary: OverviewItem[]; more: OverviewItem[];
  /** Áreas ainda atualizando (mostradas à parte, nunca dentro de uma frase de resultado). */ updating: string[];
  /** Avisos discretos (sem conexão, dados sem confirmação). */ notes: string[];
  /** Referência da consulta: "Desde a última consulta (22/11 às 08:50)" ou "Situação neste momento". */ scopeNote: string | null;
  /** Resultados por período, separados da situação atual. */ period: { label: string; lines: string[] } | null;
  /** Painel da empresa (só no andamento). */ tiles: Tile[]; /** Operação atual do motorista (só no andamento). */ hero: Hero | null;
  resolvedRecent: OverviewItem[]; firstUse: boolean; emptyText: string | null; coverage: string | null; generatedAt: number;
};

export const CONSULT_TITLES = {
  admin: { happened: 'O que aconteceu?', status: 'Como está a empresa?', next: 'O que precisa de mim?' },
  driver: { happened: 'Novidades do trabalho', status: 'Andamento atual', next: 'Próxima ação' },
} as const;

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
/** Trabalho recebido há mais que isto sem ser iniciado merece conferência (parâmetro inicial de homologação). */
export const WAITING_START_MS = 2 * HOUR;
const when = (ms: number) => new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
const clock = (ms: number) => new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();
const dayMonth = (ms: number) => new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(new Date(ms));
const whenShort = (ms: number, now: number) => sameDay(ms, now) ? `hoje às ${clock(ms)}` : `${dayMonth(ms)} às ${clock(ms)}`;
const workName = (j: Row) => String(j.contractName || j.contractNameSnapshot || j.contractSnapshot?.name || j.name || `Trabalho ${String(j.id).slice(0, 6)}`);
const first = (name: string) => (name.split(' ')[0] || '').trim();

// ───────────────────────── Frases aprovadas (situação → id lógico do catálogo) ─────────────────────────
/** Situações sem gravação compatível ficam `null`: o texto continua na tela e o áudio não é inventado. */
export const CUE_BY_KIND: Record<'admin' | 'driver', Record<string, ContextCueId | null>> = {
  admin: { overdue: 'ctx_admin_work_overdue', stalled: 'ctx_admin_work_stalled', short: 'ctx_admin_short_low_progress', ready: 'ctx_admin_ready_to_finish',
    unassigned: 'ctx_admin_drivers_without_work', candidate: 'ctx_rh_candidates_pending', proposal: 'ctx_partner_offer_pending', payment: 'ctx_wallet_payable_pending',
    risk: 'ctx_admin_risk_late', waiting: 'ctx_admin_work_waiting_start', work_ok: null, ranking: null },
  driver: { overdue: 'ctx_driver_deadline_passed', ready: 'ctx_driver_ready_to_finish', stalled: 'ctx_driver_progress_stalled', short: 'ctx_driver_deadline_short',
    received: 'ctx_driver_offer', risk: 'ctx_driver_risk_late', my_work: null, ranking: null },
};
/** Mais de um dia sem novos registros: frase mais específica (cobrar/retomar), no lugar da genérica de "sem novos avanços". */
const STALLED_LONG_MS = 24 * 3_600_000;
/** Quando há VÁRIOS itens da mesma situação, o áudio diz que são vários e aponta por onde começar (uma fala só, sem repetir por item). */
export const MANY_CUE: Readonly<Record<string, ContextCueId>> = {
  ctx_admin_work_overdue: 'ctx_admin_work_overdue_many', ctx_admin_short_low_progress: 'ctx_admin_short_low_progress_many', ctx_admin_work_stalled: 'ctx_admin_work_stalled_many', ctx_admin_work_stalled_long: 'ctx_admin_work_stalled_many',
  ctx_admin_ready_to_finish: 'ctx_admin_ready_to_finish_many', ctx_admin_risk_late: 'ctx_admin_risk_late_many', ctx_admin_work_waiting_start: 'ctx_admin_work_waiting_start_many',
  ctx_rh_candidates_pending: 'ctx_rh_candidates_many', ctx_partner_offer_pending: 'ctx_partner_offers_many', ctx_wallet_payable_pending: 'ctx_wallet_payable_many',
  ctx_driver_offer: 'ctx_driver_offers_many' };
/** Itens que já representam um grupo (ex.: "3 candidaturas aguardando análise"). */
export const GROUP_ITEM_IDS: ReadonlySet<string> = new Set(['candidate|group']);
/** Estado atual do trabalho do motorista em frase de progresso (mesmas faixas do boletim): usado no "Andamento atual". */
export const tierCueOf = (p: number | null): ContextCueId => p == null || p <= 0 ? 'ctx_driver_current_zero' : p < 25 ? 'ctx_driver_current_early' : p < 50 ? 'ctx_driver_current_quarter' : p < 75 ? 'ctx_driver_current_middle' : p < 90 ? 'ctx_driver_current_advanced' : 'ctx_driver_current_final';

// ───────────────────────── Peças de texto ─────────────────────────
const syncNoteOf = (i: BriefInput): string | null => !i.online ? 'Sem conexão no momento.' : !i.synchronized ? 'Há dados ainda sem confirmação do servidor.' : null;
const dueMeta = (job: Row, now: number): string | null => { const { dueMs } = workTiming(job); return dueMs == null ? null : now > dueMs ? `Venceu há ${formatSpan(now - dueMs)}` : `Prazo em ${formatSpan(dueMs - now)}`; };
/** "Prazo · em 3 h" / "Prazo · vencido há 6 d". */
const dueFactOf = (job: Row, now: number): Fact | null => { const { dueMs } = workTiming(job); return dueMs == null ? null : now > dueMs ? { label: 'Prazo', value: `vencido há ${formatSpan(now - dueMs)}`, tone: 'urgent' } : { label: 'Prazo', value: `em ${formatSpan(dueMs - now)}` }; };
const joinMeta = (...parts: (string | null | undefined | false)[]) => { const out = parts.filter(Boolean).join(' · '); return out || null; };
const TONE_BY_SEVERITY: Record<1 | 2 | 3, Tone> = { 3: 'urgent', 2: 'attention', 1: 'info' };
/** Ordem de prioridade (1 = decidir já): prazo vencido → finalização → o que espera resposta → sem avanço/prazo curto → o resto. */
const PRIORITY: Record<string, number> = { overdue: 1, ready: 2, proposal: 2, payment: 3, unassigned: 3, received: 3, stalled: 4, short: 4, waiting: 4, risk: 5, candidate: 5, my_work: 6, work_ok: 7, ranking: 9 };
const REASON: Record<string, string> = {
  overdue: 'O prazo válido passou e o trabalho continua aberto sem a meta atingida.',
  ready: 'A meta foi atingida e o trabalho aguarda a finalização (a conclusão só vale depois de finalizar).',
  proposal: 'Uma proposta de parceria aguarda a resposta da empresa.', payment: 'Há acerto ou pagamento pendente nos registros financeiros.',
  unassigned: 'Há motorista ativo sem trabalho em andamento.', received: 'Trabalho recebido só começa quando o motorista inicia.',
  stalled: 'Sem novos registros confirmados além do intervalo esperado para a duração do trabalho (não é previsão de abandono).',
  short: 'O prazo está na faixa final com a meta pendente (faixa inicial de homologação, não previsão de atraso).',
  waiting: 'Trabalho designado ainda não iniciado além do tempo de conferência.', risk: 'No ritmo registrado a meta pode passar do prazo (estimativa aritmética, não garantia).',
  candidate: 'Candidaturas aguardam análise do RH (sem urgência operacional).', my_work: 'Este é o trabalho atual.', work_ok: 'Trabalho em andamento sem pendência.', ranking: 'Posição oficial no período e simulador atuais (informativo).',
};
const RESOLVES: Record<string, string> = {
  overdue: 'Resolve quando o trabalho for concluído, cancelado ou o prazo for atualizado nos registros oficiais.', ready: 'Resolve quando o trabalho passar ao estado concluído.',
  proposal: 'Resolve quando a proposta for aceita, recusada ou expirar.', payment: 'Resolve quando o acerto for registrado como pago.', unassigned: 'Resolve quando o motorista receber um trabalho.',
  received: 'Resolve quando o trabalho for iniciado ou cancelado.', stalled: 'Resolve quando um novo registro de viagem for confirmado.', short: 'Resolve quando a meta for atingida ou o prazo mudar.',
  waiting: 'Resolve quando o trabalho for iniciado, reatribuído ou cancelado.', risk: 'Resolve quando o ritmo voltar a comportar o prazo, a meta for atingida ou o prazo mudar.',
  candidate: 'Resolve quando a candidatura for aprovada ou recusada.', my_work: 'Informativo: muda com o progresso confirmado.', work_ok: 'Informativo.', ranking: 'Informativo.',
};
const BADGE: Record<string, string> = { overdue: 'Prazo vencido', ready: 'Meta atingida', stalled: 'Sem avanço', short: 'Prazo curto', risk: 'Pode atrasar', waiting: 'Aguarda início', work_ok: 'Em dia', my_work: 'Em andamento',
  candidate: 'RH', proposal: 'Parceria', payment: 'Acerto', unassigned: 'Equipe', received: 'Recebido', ranking: 'Ranking' };
const base = (i: BriefInput) => ({ tiles: [] as Tile[], hero: null as Hero | null, generatedAt: i.now, resolvedRecent: [] as OverviewItem[], firstUse: false, emptyText: null as string | null, coverage: null as string | null, scopeNote: null as string | null, period: null as { label: string; lines: string[] } | null });
const split = (items: OverviewItem[]) => ({ primary: items[0] ?? null, secondary: items.slice(1, 3), more: items.slice(3) });

function item(i: BriefInput, kind: string, id: string, f: { tone: Tone; title: string; detail?: string | null; meta?: string | null; label: string; action: ActionRef; guard: Guard; severity?: 1 | 2 | 3; at?: number | null; entityId?: string | null; state?: BriefState; reasonExtra?: string; facts?: Fact[]; progress?: Progress | null; badge?: string }): OverviewItem {
  const role = i.role, known = i.registry[id];
  const state: BriefState = f.state ?? (known && known.status === 'active' && !(i.now - known.firstSeenAt < HOUR && !(id in i.presented)) ? 'active' : 'new');
  return { id, kind, tone: f.tone, title: f.title, detail: f.detail ?? null, meta: f.meta ?? null, actionLabel: f.label, action: f.action, guard: f.guard, state,
    cue: CUE_BY_KIND[role][kind] ?? null, priority: PRIORITY[kind] ?? 8, at: f.at ?? null, entityId: f.entityId ?? null, syncNote: syncNoteOf(i),
    badge: f.badge ?? BADGE[kind] ?? '', facts: f.facts ?? [], progress: f.progress ?? null, reason: [REASON[kind], f.reasonExtra].filter(Boolean).join(' '), resolves: RESOLVES[kind] ?? 'Resolve quando os dados oficiais confirmarem a mudança.' };
}

// ───────────────────────── Trabalhos: um item por situação, empresa e motorista com a mesma regra ─────────────────────────
type JobKind = 'overdue' | 'ready' | 'stalled' | 'short' | 'risk' | 'my_work' | 'work_ok';
function jobItem(i: BriefInput, kind: JobKind, job: Row, card: SituationCard | null, snoozed: boolean): OverviewItem {
  const admin = i.role === 'admin', name = workName(job), id = card?.id ?? `${kind}|${job.id}`, driver = admin ? (i.name(String(job.driverId || '')) || 'o motorista') : '';
  const own = admin && String(job.driverId || '') === i.uid;
  const trips = tripsSentence(job), t = tripsOf(job), now = i.now;
  const pend = i.pendingSync(String(job.id)), forecast = forecastOf(job, now);
  const who = admin ? (own ? 'Responsável: você' : `Responsável: ${driver}`) : null;
  const pendingNote = pend > 0 ? `${pend} ${plural(pend, 'registro ainda não enviado', 'registros ainda não enviados')} deste aparelho` : null;
  const open: ActionRef = admin ? { path: '/admin/trabalhos-ativos', state: { filterIds: [String(job.id)] } } : { path: CURRENT_WORK_PATH };
  const guard: Guard = card ? { type: 'card', cardId: card.id } : { type: 'work', workId: String(job.id) };
  const stalledFor = card?.sinceMs != null ? formatSpan(card.sinceMs) : null;
  const dueFact = dueFactOf(job, now);
  const facts: Fact[] = [...(admin ? [{ label: 'Responsável', value: own ? 'você' : driver }] : []), ...(dueFact ? [dueFact] : []),
    ...(kind === 'risk' && forecast?.lateByMs != null && forecast.lateByMs > 0 ? [{ label: 'Previsão', value: `termina ${formatSpan(forecast.lateByMs)} depois do prazo`, tone: 'attention' as Tone }] : []),
    ...(pend > 0 ? [{ label: 'Envio', value: `${pend} ${plural(pend, 'registro', 'registros')} deste aparelho`, tone: 'attention' as Tone }] : [])];
  const progress: Progress | null = t ? { done: t.done, total: t.total, pct: Math.min(100, Math.round((t.done / t.total) * 1000) / 10) } : null;
  const mk = (tone: Tone, title: string, detail: string | null, label: string, meta: string | null, severity: 1 | 2 | 3): OverviewItem => {
    const built = item(i, kind, id, { tone, title, detail, meta: joinMeta(meta, pendingNote), facts, progress, label, action: card?.action ?? open, guard, severity, at: card?.sinceMs != null ? now - card.sinceMs : null, entityId: String(job.id), state: snoozed ? 'snoozed' : undefined });
    return kind === 'stalled' && card?.sinceMs != null && card.sinceMs >= STALLED_LONG_MS ? { ...built, cue: admin ? 'ctx_admin_work_stalled_long' : 'ctx_driver_stalled_long' } : built;
  };
  switch (kind) {
    case 'overdue': return mk('urgent', `${name} está com o prazo vencido.`, trips, admin ? `Revisar ${name}` : `Abrir ${name}`, joinMeta(who, dueMeta(job, now)), 3);
    case 'ready': return admin
      ? mk('attention', `${name} atingiu a meta e aguarda finalização.`, t ? `${tripsDone(t.done, t.total)}.` : null, 'Acompanhar finalização', joinMeta(who, dueMeta(job, now)), 2)
      : mk('attention', `${name} atingiu a meta.`, 'Falta finalizar o trabalho.', `Finalizar ${name}`, dueMeta(job, now), 2);
    case 'stalled': return mk('urgent', `${name} está sem novos registros${stalledFor ? ` há ${stalledFor}` : ''}.`, trips, admin ? `Acompanhar ${name}` : `Abrir ${name}`, joinMeta(who, dueMeta(job, now)), 3);
    case 'short': return mk('attention', admin ? `${name} está perto do prazo e com pouco avanço.` : `O prazo de ${name} está curto.`, trips, admin ? `Acompanhar ${name}` : `Abrir ${name}`, joinMeta(who, dueMeta(job, now)), 2);
    case 'risk': return mk('attention', `${name} pode atrasar no ritmo atual.`, trips, admin ? `Acompanhar ${name}` : `Abrir ${name}`,
      joinMeta(who, forecast?.lateByMs != null && forecast.lateByMs > 0 ? `Pelo ritmo, termina ${formatSpan(forecast.lateByMs)} depois do prazo` : null, dueMeta(job, now)), 2);
    case 'my_work': return mk('info', `${name} está em andamento.`, trips, `Abrir ${name}`, dueMeta(job, now), 1);
    default: return mk('info', `${name} está em andamento.`, trips, `Ver ${name}`, joinMeta(who, dueMeta(job, now)), 1);
  }
}
const JOB_KINDS = new Set(['overdue', 'ready', 'stalled', 'short', 'risk', 'my_work']);
/** Cartões ativos + adiados (adiar muda o aviso, não a situação). Um item por trabalho: o mais grave manda. */
function allCards(i: BriefInput): { card: SituationCard; snoozed: boolean }[] {
  if (i.situation.status !== 'ok') return [];
  return [...i.situation.cards.map(card => ({ card, snoozed: false })), ...i.situation.snoozed.flatMap(s => s.card ? [{ card: s.card, snoozed: true }] : [])];
}
function jobItems(i: BriefInput): OverviewItem[] {
  const byWork = new Map<string, { card: SituationCard; snoozed: boolean }[]>();
  for (const entry of allCards(i)) if (JOB_KINDS.has(entry.card.kind)) byWork.set(entry.card.entityId, [...(byWork.get(entry.card.entityId) ?? []), entry]);
  const out: OverviewItem[] = [];
  for (const [workId, list] of byWork) {
    const job = i.jobs.find(j => String(j.id) === workId); if (!job) continue;
    const sorted = [...list].sort((a, b) => (PRIORITY[a.card.kind] ?? 9) - (PRIORITY[b.card.kind] ?? 9) || b.card.severity - a.card.severity);
    const top = sorted[0], reasons = [...new Set(sorted.map(x => REASON[x.card.kind]).filter(Boolean))];
    // Se o aviso mais grave foi adiado mas outro do mesmo trabalho não, vale o que NÃO foi adiado (o adiamento cobre só o adiado).
    const visible = sorted.find(x => !x.snoozed) ?? top;
    const it = jobItem(i, visible.card.kind as JobKind, job, visible.card, visible.snoozed);
    out.push({ ...it, reason: reasons.join(' ') || it.reason });
  }
  return out;
}

// ───────────────────────── Empresa ─────────────────────────
function adminDecisions(i: BriefInput): OverviewItem[] {
  const items = jobItems(i).filter(it => it.kind !== 'my_work');
  const sync = syncNoteOf(i);
  const cards = allCards(i);
  // Trabalhos designados e ainda não iniciados além do tempo de conferência.
  for (const job of i.jobs.filter(j => j.status === 'pending' && j.driverId)) {
    const since = toMs(job.assignedAt) ?? toMs(job.createdAt); if (since == null || i.now - since < WAITING_START_MS) continue;
    const driver = i.name(String(job.driverId)), name = workName(job);
    items.push(item(i, 'waiting', `waiting|${job.id}`, { tone: 'attention', title: `${name} ainda não foi iniciado.`, detail: 'Confira a designação e o responsável.', meta: joinMeta(driver ? `Responsável: ${driver}` : null, `designado há ${formatSpan(i.now - since)}`), label: `Conferir ${name}`,
      action: { path: '/admin/trabalhos-ativos', state: { filterIds: [String(job.id)] } }, guard: { type: 'work', workId: String(job.id) }, entityId: String(job.id), at: since }));
  }
  // Motoristas sem designação: uma linha só; a fila só entra quando os dados provam que existe trabalho sem responsável.
  const free = cards.filter(x => x.card.kind === 'unassigned'), queued = i.jobs.filter(j => j.status === 'pending' && !j.driverId).length;
  if (free.length) {
    const names = free.slice(0, 2).map(x => first(x.card.title)).filter(x => x && x !== 'Motorista'), n = free.length;
    const queue = queued > 0 ? `Há ${countOf(queued, 'trabalho na fila', 'trabalhos na fila')}: confira a compatibilidade antes de designar.` : (n === 1 ? 'Designe um trabalho para ele.' : 'Designe trabalho para eles.');
    const allSnoozed = free.every(x => x.snoozed);
    items.push(item(i, 'unassigned', free.length === 1 ? free[0].card.id : 'unassigned|group', { tone: 'attention', title: n === 1 ? `${names[0] || 'Um motorista'} está sem designação.` : `${n} motoristas estão sem designação.`,
      detail: n === 1 ? queue : `${names.length ? `${names.join(' e ')}${n > names.length ? ` e mais ${n - names.length}` : ''}. ` : ''}${queue}`, label: 'Designar trabalho',
      action: n === 1 ? free[0].card.action : { path: '/admin/assign' }, guard: n === 1 ? { type: 'card', cardId: free[0].card.id } : { type: 'list' }, state: allSnoozed ? 'snoozed' : undefined, entityId: n === 1 ? free[0].card.entityId : null }));
  }
  for (const { card, snoozed } of cards.filter(x => x.card.kind === 'proposal')) {
    const p = i.partnerships?.find(x => String(x.id) === card.entityId);
    const expires = Number(p?.expiresAtMs) || toMs(p?.expiresAt) || null, left = expires != null ? expires - i.now : null;
    const near = left != null && left > 0 && left <= DAY;
    items.push(item(i, 'proposal', card.id, { tone: near ? 'urgent' : 'attention', title: near ? `A proposta de ${String(p?.contractorName || 'uma empresa')} vence em ${formatSpan(left!)}.` : `${String(p?.contractorName || 'Uma empresa')} propôs ${String(card.title)}.`,
      detail: near ? 'Revise as condições antes do vencimento.' : (Number(p?.totalTrips) > 0 ? `${countOf(Number(p?.totalTrips), 'viagem', 'viagens')} · aguarda sua resposta.` : 'Aguarda sua resposta.'), label: 'Revisar proposta', action: card.action, guard: { type: 'card', cardId: card.id },
      state: snoozed ? 'snoozed' : undefined, entityId: card.entityId, at: card.sinceMs != null ? i.now - card.sinceMs : null, reasonExtra: near ? 'A proposta está a menos de 24 h do vencimento informado nos registros.' : undefined }));
  }
  for (const { card, snoozed } of cards.filter(x => x.card.kind === 'payment')) {
    const partnership = i.partnerships?.some(x => String(x.id) === card.entityId);
    items.push(item(i, 'payment', card.id, { tone: 'attention', title: partnership ? `${String(card.title)} foi concluída e o acerto está pendente.` : `Há pagamento pendente para ${String(card.title)}.`, detail: card.lines.filter(Boolean).slice(0, 2).join(' · ') || null,
      label: partnership ? 'Abrir acerto' : 'Ver pagamento', action: card.action, guard: { type: 'card', cardId: card.id }, state: snoozed ? 'snoozed' : undefined, entityId: card.entityId }));
  }
  const cand = cards.filter(x => x.card.kind === 'candidate');
  if (cand.length) {
    const n = cand.length;
    items.push(item(i, 'candidate', n === 1 ? cand[0].card.id : 'candidate|group', { tone: 'info', title: `${countOf(n, 'candidatura aguardando análise', 'candidaturas aguardando análise')}.`, detail: n === 1 ? String(cand[0].card.title) : null, label: n === 1 ? 'Analisar candidatura' : 'Analisar candidaturas',
      action: { path: '/admin/fleet', state: { activeTab: 'hr' } }, guard: { type: 'list' }, state: cand.every(x => x.snoozed) ? 'snoozed' : undefined, entityId: null }));
  }
  void sync;
  return items;
}
const byPriority = (a: OverviewItem, b: OverviewItem) => (a.state === 'snoozed' ? 1 : 0) - (b.state === 'snoozed' ? 1 : 0) || a.priority - b.priority || (a.state === 'new' ? 0 : 1) - (b.state === 'new' ? 0 : 1) || (a.at ?? Infinity) - (b.at ?? Infinity) || (a.id < b.id ? -1 : 1);

function updatingAreas(i: BriefInput): string[] {
  if (i.role !== 'admin') return [];
  return [i.candidates == null ? 'candidaturas' : '', i.partnerships == null ? 'propostas' : ''].filter(Boolean);
}
function notesOf(i: BriefInput): string[] { const s = syncNoteOf(i); return s ? [s] : []; }

function adminNext(i: BriefInput): Overview {
  const common = { ...base(i), scopeNote: 'Decisões disponíveis agora, por prioridade.', updating: updatingAreas(i), notes: notesOf(i) };
  const all = adminDecisions(i).sort(byPriority), active = all.filter(x => x.state !== 'snoozed');
  const snoozedCount = all.length - active.length;
  const attention = active.some(x => x.tone === 'urgent' || x.tone === 'attention');
  const headline = active.length ? `${countOf(active.length, 'decisão pendente', 'decisões pendentes')}${snoozedCount ? ` · ${snoozedCount} ${plural(snoozedCount, 'adiada', 'adiadas')}` : ''}`
    : snoozedCount ? `Nenhuma decisão nova · ${snoozedCount} ${plural(snoozedCount, 'adiada', 'adiadas')}` : i.synchronized && !updatingAreas(i).length ? 'Nenhuma decisão pendente' : 'Nenhuma decisão pendente nos dados confirmados';
  const tone: Tone = active.some(x => x.tone === 'urgent') ? 'urgent' : attention ? 'attention' : 'good';
  const shown = split(active), rest = all.filter(x => x.state === 'snoozed');
  return { ...common, kind: 'next', title: CONSULT_TITLES.admin.next, status: all.length ? 'ok' : 'empty', headline, headlineTone: tone, ...shown, more: [...shown.more, ...rest],
    emptyText: all.length ? null : 'Nada precisa da sua decisão agora.' };
}

/** Situação atual: todos os trabalhos em andamento (inclusive os sem pendência), com progresso e prazo. Adiar um aviso não esconde o trabalho. */
function adminStatus(i: BriefInput): Overview {
  const common = { ...base(i), updating: updatingAreas(i), notes: notesOf(i), scopeNote: 'Situação neste momento.' };
  const open = i.jobs.filter(isOpenWork), waiting = i.jobs.filter(j => j.status === 'pending');
  const problems = jobItems(i).filter(it => it.kind !== 'my_work'), problemIds = new Set(problems.map(p => p.entityId));
  const healthy = open.filter(j => !problemIds.has(String(j.id))).map(j => jobItem(i, 'work_ok', j, null, false));
  const fresh = waiting.filter(j => { const since = toMs(j.assignedAt) ?? toMs(j.createdAt); return !j.driverId || since == null || i.now - since < WAITING_START_MS; }).map(j => item(i, 'waiting', `waiting|${j.id}`, { tone: 'info', title: `${workName(j)} aguarda início.`, detail: tripsSentence(j) ?? null, meta: joinMeta(i.name(String(j.driverId || '')) ? `Responsável: ${i.name(String(j.driverId))}` : null, dueMeta(j, i.now)), label: `Ver ${workName(j)}`, action: { path: '/admin/trabalhos-ativos', state: { filterIds: [String(j.id)] } }, guard: { type: 'work', workId: String(j.id) }, entityId: String(j.id) }));
  const works = [...problems, ...healthy, ...fresh].sort((a, b) => a.priority - b.priority || ((dueOf(i, a) ?? Infinity) - (dueOf(i, b) ?? Infinity)) || (a.id < b.id ? -1 : 1));
  const cnt = (k: string) => problems.filter(p => p.kind === k).length;
  const rank = allCards(i).find(x => x.card.kind === 'ranking');
  const decisions = adminDecisions(i).filter(x => x.state !== 'snoozed').length;
  const parts = [open.length ? countOf(open.length, 'trabalho em andamento', 'trabalhos em andamento') : 'Nenhum trabalho em andamento', waiting.length ? `${waiting.length} ${plural(waiting.length, 'aguardando início', 'aguardando início')}` : '',
    cnt('overdue') ? `${cnt('overdue')} com prazo vencido` : '', cnt('ready') ? `${cnt('ready')} ${plural(cnt('ready'), 'aguardando finalização', 'aguardando finalização')}` : '', cnt('stalled') ? `${cnt('stalled')} sem avanço` : ''].filter(Boolean);
  const clean = !problems.length && i.synchronized && !updatingAreas(i).length;
  const headline = parts.join(' · ') + (decisions ? ` · ${countOf(decisions, 'decisão pendente', 'decisões pendentes')}` : '');
  const tone: Tone = cnt('overdue') || cnt('stalled') ? 'urgent' : problems.length ? 'attention' : clean && open.length ? 'good' : 'info';
  const items = works.slice();
  if (rank && !problems.length) items.push(item(i, 'ranking', rank.card.id, { tone: 'info', title: `${rank.card.lines[0] ?? 'Posição no ranking'} no ${rank.card.title}.`, meta: rank.card.lines[1] || null, label: 'Ver ranking', action: rank.card.action, guard: { type: 'none' }, entityId: null }));
  // Resultados por período: separados da situação atual e com o período dito (não é "desde a última consulta").
  const done = i.jobs.filter(j => j.status === 'completed' && toMs(j.completedAt) != null && i.now - (toMs(j.completedAt) as number) <= DAY);
  let onTime = 0, late = 0;
  for (const j of done) { const r = completedOnTimeOf(j); if (r === true) onTime++; else if (r === false) late++; }
  const period = { label: 'Resultados das últimas 24 h', lines: [done.length ? `${countOf(done.length, 'trabalho concluído', 'trabalhos concluídos')}${onTime || late ? ` (${onTime} no prazo, ${late} fora do prazo)` : ''}.` : 'Nenhum trabalho concluído neste período.', 'Janela fixa de 24 h: não equivale a "desde a última consulta".'] };
  const shown = split(items);
  const tiles: Tile[] = [{ id: 'running', label: 'Em andamento', value: String(open.length), tone: 'info' }, { id: 'waiting', label: 'Aguardando início', value: String(waiting.length), tone: 'info' },
    { id: 'overdue', label: 'Prazo vencido', value: String(cnt('overdue')), tone: cnt('overdue') ? 'urgent' : 'info' }, { id: 'decisions', label: 'Decisões', value: String(decisions), tone: decisions ? 'attention' : 'info' }];
  return { ...common, kind: 'status', title: CONSULT_TITLES.admin.status, status: open.length || waiting.length || rank ? 'ok' : 'empty', headline: headline || 'Sem trabalhos em andamento', headlineTone: tone, ...shown, tiles, period,
    emptyText: open.length ? null : 'Nenhum trabalho em andamento neste momento.' };
}
const dueOf = (i: BriefInput, it: OverviewItem) => { const job = i.jobs.find(j => String(j.id) === it.entityId); return job ? workTiming(job).dueMs : null; };

// ───────────────────────── Motorista ─────────────────────────
function driverJobs(i: BriefInput) {
  const mine = i.jobs.filter(j => j.driverId === i.uid), running = mine.filter(isOpenWork).sort((a, b) => (toMs(b.startedAt) ?? 0) - (toMs(a.startedAt) ?? 0));
  return { mine, running, current: running[0] ?? null, received: mine.filter(j => j.status === 'pending').sort((a, b) => (toMs(a.assignedAt ?? a.createdAt) ?? 0) - (toMs(b.assignedAt ?? b.createdAt) ?? 0)) };
}
function receivedItem(i: BriefInput, job: Row): OverviewItem {
  const name = workName(job), { dueMs } = workTiming(job), t = tripsOf(job);
  return item(i, 'received', `received|${job.id}`, { tone: 'attention', title: `Você recebeu ${name}.`, detail: joinMeta(t ? countOf(t.total, 'viagem', 'viagens') : null, dueMs ? `prazo ${when(dueMs)}` : null) ?? 'Confira os detalhes antes de iniciar.', label: `Conferir ${name}`,
    action: { path: '/driver/profile' }, guard: { type: 'work', workId: String(job.id) }, entityId: String(job.id), at: toMs(job.assignedAt) ?? toMs(job.createdAt) });
}
function currentItem(i: BriefInput, job: Row): OverviewItem {
  const card = allCards(i).find(x => x.card.entityId === String(job.id) && JOB_KINDS.has(x.card.kind));
  const sorted = allCards(i).filter(x => x.card.entityId === String(job.id) && JOB_KINDS.has(x.card.kind)).sort((a, b) => (PRIORITY[a.card.kind] ?? 9) - (PRIORITY[b.card.kind] ?? 9));
  const top = sorted.find(x => !x.snoozed) ?? sorted[0] ?? card;
  return jobItem(i, (top?.card.kind ?? 'my_work') as JobKind, job, top?.card ?? null, top?.snoozed ?? false);
}
function driverNext(i: BriefInput): Overview {
  const common = { ...base(i), notes: notesOf(i), updating: [] as string[], scopeNote: 'A ação mais útil agora.' };
  const { running, received } = driverJobs(i);
  const items = [...running.map(j => currentItem(i, j)), ...received.map(j => receivedItem(i, j))].sort(byPriority);
  const actionable = items.filter(x => x.kind !== 'my_work');
  const list = items;   // sem pendência, o trabalho atual vira a próxima ação ("acompanhar")
  const headline = actionable.length ? countOf(actionable.length, 'ação disponível', 'ações disponíveis') : running.length ? 'Nenhuma pendência: siga com o trabalho atual' : 'Nenhuma ação necessária agora';
  const tone: Tone = actionable.some(x => x.tone === 'urgent') ? 'urgent' : actionable.length ? 'attention' : 'good';
  return { ...common, kind: 'next', title: CONSULT_TITLES.driver.next, status: list.length ? 'ok' : 'empty', headline, headlineTone: tone, ...split(list), emptyText: list.length ? null : 'Você não tem trabalho em andamento nem recebido.' };
}
function driverStatus(i: BriefInput): Overview {
  const common = { ...base(i), notes: notesOf(i), updating: [] as string[], scopeNote: 'Situação neste momento.' };
  const { current, received } = driverJobs(i), items: OverviewItem[] = [];
  let headline: string, tone: Tone = 'info', hero: Hero | null = null;
  if (current) {
    const it = currentItem(i, current), p = progressPercentOf(current), t = tripsOf(current);
    // Aqui o trabalho aparece como ESTADO (andamento); a decisão/ação fica em "Próxima ação".
    const detail = t ? `${tripsDone(t.done, t.total)}; ${tripsLeft(t.left)}${p != null && t.left > 0 ? ` (${fmtPercent(p)})` : ''}.` : 'Meta de viagens ainda não confirmada.';
    items.push({ ...it, title: it.kind === 'my_work' ? `${workName(current)} está em andamento.` : it.title, detail, cue: it.kind === 'my_work' ? tierCueOf(p) : it.cue });
    const needed = paceNeededMs(current, i.now), observed = paceObservedMs(current, i.now), due = dueFactOf(current, i.now);
    hero = { title: workName(current), progress: it.progress, tone: it.tone, dueLabel: due ? `${due.label} ${due.value}` : 'Sem prazo definido', dueTone: due?.tone ?? 'info',
      statusLine: it.kind === 'overdue' ? 'Prazo vencido' : it.kind === 'ready' ? 'Meta atingida: falta finalizar' : it.kind === 'stalled' ? 'Sem novos registros' : it.kind === 'short' ? 'Prazo curto' : it.kind === 'risk' ? 'Pode atrasar no ritmo atual' : 'Em andamento',
      paceLine: needed != null ? `Para cumprir o prazo: ${formatPace(needed)}${observed != null ? ` · seu ritmo: ${formatPace(observed)}` : ''}` : null };
    headline = it.kind === 'overdue' ? 'Trabalho com o prazo vencido' : it.kind === 'ready' ? 'Meta atingida: falta finalizar' : 'Trabalho em andamento';
    tone = it.kind === 'overdue' || it.kind === 'stalled' ? 'urgent' : it.kind === 'ready' || it.kind === 'short' || it.kind === 'risk' ? 'attention' : 'good';
  } else {
    headline = 'Nenhum trabalho em andamento';
    if (i.jobsLoaded) items.push(item(i, 'my_work', 'status|no-work', { tone: 'info', title: 'Você não tem trabalho em andamento.', detail: received.length ? `${countOf(received.length, 'trabalho recebido aguardando início', 'trabalhos recebidos aguardando início')}.` : null, label: 'Abrir painel', action: { path: '/driver/profile' }, guard: { type: 'none' } }));
  }
  if (received.length) headline += ` · ${countOf(received.length, 'trabalho recebido', 'trabalhos recebidos')}`;
  const rank = allCards(i).find(x => x.card.kind === 'ranking');
  if (rank) items.push(item(i, 'ranking', rank.card.id, { tone: 'info', title: `${rank.card.lines[0] ?? 'Posição no ranking'} no ${rank.card.title}.`, meta: rank.card.lines[1] || null, label: 'Ver ranking', action: rank.card.action, guard: { type: 'none' } }));
  const done = i.jobs.filter(j => j.driverId === i.uid && j.status === 'completed' && toMs(j.completedAt) != null && i.now - (toMs(j.completedAt) as number) <= DAY).sort((a, b) => (toMs(b.completedAt) ?? 0) - (toMs(a.completedAt) ?? 0));
  const period = { label: 'Resultado das últimas 24 h', lines: [done.length ? `${workName(done[0])} foi concluído ${whenShort(toMs(done[0].completedAt) as number, i.now)}.` : 'Nenhum trabalho concluído neste período.', 'Janela fixa de 24 h: não equivale a "desde a última consulta".'] };
  return { ...common, kind: 'status', title: CONSULT_TITLES.driver.status, status: items.length ? 'ok' : 'empty', headline, headlineTone: tone, ...split(items), hero, period, emptyText: items.length ? null : 'Sem informações de trabalho nos dados carregados.' };
}

// ───────────────────────── "O que aconteceu?" / "Novidades" ─────────────────────────
function fromBrief(i: BriefInput, b: BriefItem): OverviewItem {
  const tone = TONE_BY_SEVERITY[b.severity];
  return { id: b.id, kind: b.kind, tone, title: b.fact, detail: null, meta: b.evidence[0] ?? null, actionLabel: b.actionLabel, action: b.action, guard: b.guard, state: b.state, cue: (b.cue as ContextCueId | null), priority: 10 - b.severity,
    at: b.at, entityId: null, syncNote: b.syncNote ?? null, badge: 'Novidade', facts: [], progress: null, reason: b.reason, resolves: b.resolves };
}
function happened(i: BriefInput): Overview {
  const admin = i.role === 'admin', titles = CONSULT_TITLES[i.role].happened;
  const b = buildHappened(i, 3), common = { ...base(i), updating: [...updatingAreas(i), ...(i.eventsLoaded ? [] : ['histórico'])], notes: notesOf(i), coverage: b.coverage ?? null };
  if (b.status === 'loading') return { ...common, kind: 'happened', title: titles, status: 'loading', headline: 'Carregando…', headlineTone: 'info', primary: null, secondary: [], more: [] };
  const reference = i.referenceAt, scope = reference != null ? `Desde a última consulta (${whenShort(reference, i.now)}).` : null;
  if (b.firstUse) return { ...common, kind: 'happened', title: titles, status: 'empty', headline: 'Primeira consulta', headlineTone: 'info', primary: null, secondary: [], more: [], firstUse: true, emptyText: FIRST_USE_NOTE, scopeNote: null };
  const mapped = [...b.items, ...b.more].map(x => fromBrief(i, x));
  const count = mapped.length, head = count ? `${countOf(count, 'novidade', 'novidades')} ${admin ? 'na empresa' : 'no seu trabalho'}` : 'Nada novo';
  const tone: Tone = mapped.some(x => x.tone === 'urgent') ? 'urgent' : mapped.some(x => x.tone === 'attention') ? 'attention' : 'info';
  return { ...common, kind: 'happened', title: titles, status: count ? 'ok' : 'empty', headline: head, headlineTone: tone, ...split(mapped), scopeNote: scope, emptyText: count ? null : 'Nada novo desde a última consulta.' };
}

/** Pendências resolvidas de verdade (nunca ranking nem trabalho atual): só depois de confirmação dos dados oficiais. */
const PENDING_KINDS = new Set(['overdue', 'ready', 'stalled', 'short', 'risk', 'unassigned', 'candidate', 'proposal', 'payment', 'waiting', 'received']);
function resolved(i: BriefInput): OverviewItem[] {
  return Object.values(i.registry).filter(r => r.status === 'resolved' && PENDING_KINDS.has(r.kind) && r.resolvedAt != null && i.now - r.resolvedAt <= DAY).sort((a, b) => (b.resolvedAt ?? 0) - (a.resolvedAt ?? 0)).slice(0, 5)
    .map(r => item(i, r.kind, r.id, { tone: 'good', title: r.fact.replace(/^[^:]+: /, ''), detail: r.resolution ?? 'Os dados oficiais confirmaram a mudança.', meta: r.resolvedAt ? `Resolvida às ${clock(r.resolvedAt)}` : null, label: 'Abrir',
      action: { path: i.role === 'driver' ? CURRENT_WORK_PATH : '/admin/trabalhos-ativos' }, guard: { type: 'none' }, state: 'resolved', at: r.resolvedAt }));
}

export function buildOverview(kind: BriefKind, i: BriefInput): Overview {
  const titles = CONSULT_TITLES[i.role][kind];
  if (!i.jobsLoaded) return { ...base(i), kind, title: titles, status: 'loading', headline: 'Carregando…', headlineTone: 'info', primary: null, secondary: [], more: [], updating: [], notes: [] };
  if (kind !== 'happened' && i.situation.status === 'loading') return { ...base(i), kind, title: titles, status: 'loading', headline: 'Carregando…', headlineTone: 'info', primary: null, secondary: [], more: [], updating: [], notes: [] };
  const ov = kind === 'happened' ? happened(i) : i.role === 'admin' ? (kind === 'status' ? adminStatus(i) : adminNext(i)) : (kind === 'status' ? driverStatus(i) : driverNext(i));
  return kind === 'happened' ? ov : { ...ov, resolvedRecent: resolved(i) };
}
export const shownItems = (ov: Overview): OverviewItem[] => [ov.primary, ...ov.secondary].filter((x): x is OverviewItem => Boolean(x));
export const allItems = (ov: Overview): OverviewItem[] => [...shownItems(ov), ...ov.more];
