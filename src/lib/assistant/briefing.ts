/**
 * As três consultas do assistente — "O que aconteceu?", "Como está o andamento?" e "O que faço agora?" — como funções puras.
 * Cada item mostra: FATO confirmado, MOTIVO da prioridade, AÇÃO direta (revalidada ao abrir) e a CONDIÇÃO que confirma a resolução.
 * Regras de honestidade: dado carregando, em cache ou com registro local pendente nunca vira "tudo certo" nem "sem avanço";
 * faixas de prazo/progresso são referências de homologação, não previsão de atraso; resolver = os dados oficiais confirmaram.
 */
import { CURRENT_WORK_PATH } from '../driverWork';
import { elapsedPercentOf, isRunning, progressPercentOf, toMs, workTiming, type Row } from './appFacts';
import { actionOfEvent, coverageNote, describeEvent, selectHappened, type JournalEvent } from './journal';
import type { PendingRecord } from './memory';
import { formatSpan, type Situation, type SituationCard } from './situation';

export type BriefKind = 'happened' | 'status' | 'next';
export type ActionRef = { path: string; state?: Record<string, unknown> };
export type BriefState = 'new' | 'active' | 'snoozed' | 'resolved' | 'superseded';
/** O que é revalidado ao abrir a ação. `card` = o cartão ainda existe na situação atual; `work` = o trabalho existe e é do contexto. */
export type Guard = { type: 'card'; cardId: string } | { type: 'work'; workId: string } | { type: 'list' } | { type: 'none' };
export type BriefItem = {
  id: string; kind: string; fact: string; reason: string; action: ActionRef; guard: Guard; resolves: string; evidence: string[];
  at: number | null; state: BriefState; severity: 1 | 2 | 3; cue: string | null; group: number; syncNote?: string; actionLabel: string;
};
export type Briefing = {
  kind: BriefKind; status: 'ok' | 'loading' | 'empty' | 'unavailable'; title: string; items: BriefItem[]; more: BriefItem[]; note?: string; coverage?: string | null;
  firstUse?: boolean; resolvedRecent: BriefItem[]; generatedAt: number;
};
export type BriefInput = {
  role: 'admin' | 'driver'; uid: string; companyId: string; now: number;
  jobsLoaded: boolean; synchronized: boolean; online: boolean; jobs: Row[]; situation: Situation;
  events: JournalEvent[]; eventsLoaded: boolean; coverageSinceMs: number | null;
  referenceAt: number | null; presented: Record<string, number>; registry: Record<string, PendingRecord>;
  name: (id: string) => string; pendingSync: (jobId: string) => number;
  /** Fontes de gestão (empresário): `null` = ainda não carregou. */
  members: Row[] | null; candidates: Row[] | null; partnerships: Row[] | null;
  /** Estado da última consulta (candidaturas, propostas, vínculos), para o que não tem diário durável. */
  snapshot: { candidateIds: string[]; partnerOfferIds: string[]; memberIds: string[] } | null;
};

export const FIRST_USE_NOTE = 'Primeira consulta: a partir de agora acompanho as novidades e mostro o que mudar. Não invento o que aconteceu antes.';
const DAY = 86_400_000;
const TITLE: Record<BriefKind, string> = { happened: 'O que aconteceu?', status: 'Como está o andamento?', next: 'O que faço agora?' };
const syncNoteOf = (i: BriefInput): string | undefined => !i.online ? 'Sem conexão no momento.' : !i.synchronized ? 'Há dados ainda sem confirmação do servidor.' : undefined;

// ───────────────────────── O que faço agora? ─────────────────────────
/** Classe de prioridade (1 = exige intervenção … 5 = informação). A urgência vem antes da novidade; nada rotineiro encobre uma finalização. */
const CLASS: Record<string, number> = { overdue: 1, ready: 2, proposal: 2, unassigned: 2, stalled: 3, short: 3, risk: 3, candidate: 4, payment: 4, my_work: 5, ranking: 5 };
const REASON: Record<string, string> = {
  overdue: 'O prazo venceu e a meta ainda não foi concluída.',
  ready: 'A meta foi atingida e o trabalho aguarda a finalização (a conclusão só vale depois de finalizar).',
  proposal: 'Uma proposta de parceria aguarda a sua resposta.',
  unassigned: 'Há motorista ativo sem trabalho designado.',
  stalled: 'Sem novos registros confirmados além do intervalo esperado para a duração do trabalho (não é previsão de abandono).',
  short: 'O prazo está na faixa final com a meta pendente (faixa inicial de homologação, não previsão de atraso).',
  risk: 'No ritmo registrado, a meta pode passar do prazo (estimativa aritmética, não garantia).',
  candidate: 'Há candidaturas aguardando análise (sem urgência operacional).',
  payment: 'Há pagamento pendente nos registros financeiros.',
  my_work: 'Este é o seu trabalho atual.',
  ranking: 'Posição oficial no período e simulador atuais.',
};
const RESOLVES: Record<string, string> = {
  overdue: 'Resolve quando o trabalho for concluído, cancelado ou o prazo for atualizado nos registros oficiais.',
  ready: 'Resolve quando o trabalho passar ao estado concluído.',
  proposal: 'Resolve quando a proposta for aceita, recusada ou expirar.',
  unassigned: 'Resolve quando o motorista receber um trabalho.',
  stalled: 'Resolve quando um novo registro de viagem for confirmado (o progresso oficial mudar).',
  short: 'Resolve quando a meta for atingida ou o prazo for atualizado.',
  risk: 'Resolve quando o ritmo voltar a comportar o prazo, a meta for atingida ou o prazo mudar.',
  candidate: 'Resolve quando a candidatura for aprovada ou recusada.',
  payment: 'Resolve quando o pagamento for registrado como pago.',
  my_work: 'Informativo: muda conforme o progresso confirmado.',
  ranking: 'Informativo: muda com o período e a classificação.',
};
const ACTION_LABEL: Record<string, string> = { ready: 'Finalizar trabalho', proposal: 'Analisar proposta', unassigned: 'Designar trabalho', candidate: 'Analisar candidaturas', payment: 'Ver pagamentos', ranking: 'Ver ranking' };

/** Fatos do mesmo trabalho viram UMA orientação (a mais grave manda; os motivos se somam). */
function groupCards(cards: SituationCard[]): { primary: SituationCard; all: SituationCard[] }[] {
  const jobKinds = new Set(['overdue', 'stalled', 'short', 'risk', 'ready', 'my_work']);
  const byWork = new Map<string, SituationCard[]>(), out: { primary: SituationCard; all: SituationCard[] }[] = [];
  for (const c of cards) { if (jobKinds.has(c.kind)) byWork.set(c.entityId, [...(byWork.get(c.entityId) ?? []), c]); else out.push({ primary: c, all: [c] }); }
  for (const list of byWork.values()) {
    const sorted = [...list].sort((a, b) => (CLASS[a.kind] ?? 9) - (CLASS[b.kind] ?? 9) || b.severity - a.severity);
    out.push({ primary: sorted[0], all: sorted });
  }
  return out;
}

export function buildNext(i: BriefInput, maxItems = 3): Briefing {
  const base = { kind: 'next' as const, title: TITLE.next, generatedAt: i.now, resolvedRecent: resolvedRecently(i), coverage: null };
  if (i.situation.status === 'loading' || !i.jobsLoaded) return { ...base, status: 'loading', items: [], more: [], note: 'Os dados ainda estão carregando; não concluo nada antes disso.' };
  if (i.situation.status !== 'ok') return { ...base, status: 'unavailable', items: [], more: [], note: i.situation.note };
  const seen = i.registry, items: BriefItem[] = groupCards(i.situation.cards).map(({ primary, all }) => {
    const known = seen[primary.id], isNew = !known || (i.now - known.firstSeenAt < 60 * 60_000 && !(primary.id in i.presented));
    const reasons = [...new Set(all.map(c => REASON[c.kind]).filter(Boolean))], evidence = [...new Set(all.flatMap(c => c.lines))];
    return { id: primary.id, kind: primary.kind, fact: `${primary.tag}: ${primary.title}`, reason: reasons.join(' '), action: primary.action, guard: { type: 'card', cardId: primary.id } as Guard,
      resolves: RESOLVES[primary.kind] ?? 'Resolve quando os dados oficiais confirmarem a mudança.', evidence, at: primary.sinceMs != null ? i.now - primary.sinceMs : null,
      state: (isNew ? 'new' : 'active') as BriefState, severity: primary.severity, cue: null, group: all.length, syncNote: syncNoteOf(i),
      actionLabel: ACTION_LABEL[primary.kind] ?? 'Abrir' };
  });
  const rank = (b: BriefItem) => (CLASS[b.kind] ?? 9);
  items.sort((a, b) => rank(a) - rank(b) || b.severity - a.severity || (a.state === 'new' ? 0 : 1) - (b.state === 'new' ? 0 : 1) || (a.at ?? Infinity) - (b.at ?? Infinity) || (a.id < b.id ? -1 : 1));
  if (!items.length) return { ...base, status: 'empty', items: [], more: [], note: i.synchronized ? 'Nenhuma pendência comprovada nos dados carregados.' : 'Sem pendências nos dados que tenho, mas há dados ainda sem confirmação do servidor: não afirmo que está tudo certo.' };
  return { ...base, status: 'ok', items: items.slice(0, maxItems), more: items.slice(maxItems) };
}

// ───────────────────────── Como está o andamento? ─────────────────────────
const pct = (n: number | null) => n == null ? 'não confirmado' : `${Number.isInteger(n) ? n : n.toFixed(1)}%`;
const when = (ms: number) => new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
const workName = (j: Row) => String(j.contractName || j.contractNameSnapshot || j.contractSnapshot?.name || j.name || `Trabalho ${String(j.id).slice(0, 6)}`);
const left = (j: Row) => { const total = Number(j.totalDeliveries ?? j.contractSnapshot?.totalDeliveries), done = Number(j.progress); return Number.isFinite(total) && total > 0 && Number.isFinite(done) && done >= 0 ? { done, total, left: Math.max(0, total - done) } : null; };

function driverStatus(i: BriefInput): BriefItem[] {
  const items: BriefItem[] = [], sync = syncNoteOf(i);
  const mine = i.jobs.filter(j => j.driverId === i.uid);
  const running = mine.filter(j => isRunning(j.status) && j.status !== 'pending').sort((a, b) => (toMs(b.startedAt) ?? 0) - (toMs(a.startedAt) ?? 0))[0];
  const act: ActionRef = { path: CURRENT_WORK_PATH };
  if (running) {
    const p = progressPercentOf(running), t = elapsedPercentOf(running, i.now), { dueMs } = workTiming(running), r = left(running), pend = i.pendingSync(String(running.id));
    const finishing = running.status === 'awaiting_completion' || (p != null && p >= 100);
    const ev = [r ? `${r.done} de ${r.total} viagens confirmadas · faltam ${r.left}` : 'Meta de viagens não confirmada', dueMs ? `Prazo: ${when(dueMs)}${t != null ? ` (${pct(t)} do tempo consumido)` : ''}` : 'Prazo não definido', ...(pend > 0 ? [`${pend} registro(s) ainda não confirmado(s) pelo servidor`] : [])];
    const compare = p != null && t != null ? (t >= p + 20 && t >= 50 ? 'O tempo consumido está bem acima do progresso confirmado (referência de acompanhamento, não previsão).' : 'O progresso confirmado acompanha o tempo consumido.') : 'Sem início ou prazo confiável para comparar progresso e tempo.';
    items.push({ id: `status|work|${running.id}`, kind: 'my_work', fact: `${workName(running)}: ${pct(p)} concluído${r ? `, faltam ${r.left} viagem(ns)` : ''}.`, reason: finishing ? 'A meta foi atingida: falta finalizar o trabalho.' : compare,
      action: act, guard: { type: 'work', workId: String(running.id) }, resolves: finishing ? 'Resolve quando o trabalho passar ao estado concluído.' : 'Informativo: muda com o progresso confirmado.', evidence: ev, at: toMs(running.startedAt), state: 'active', severity: finishing ? 3 : 1,
      cue: null, group: 1, syncNote: sync, actionLabel: finishing ? 'Finalizar trabalho' : 'Abrir trabalho' });
  } else if (i.jobsLoaded) {
    items.push({ id: 'status|no-work', kind: 'info', fact: 'Você não tem trabalho em andamento.', reason: 'Nenhum trabalho iniciado nos registros carregados.', action: act, guard: { type: 'none' }, resolves: 'Informativo.', evidence: [], at: null, state: 'active', severity: 1, cue: null, group: 1, syncNote: sync, actionLabel: 'Abrir painel' });
  }
  const received = mine.filter(j => j.status === 'pending');
  if (received.length) items.push({ id: 'status|received', kind: 'info', fact: `${received.length} trabalho(s) recebido(s) aguardando início.`, reason: 'Trabalho recebido só começa quando você inicia.', action: { path: '/driver/profile' }, guard: { type: 'list' },
    resolves: 'Resolve quando você iniciar o trabalho (ou ele for cancelado).', evidence: received.slice(0, 3).map(workName), at: null, state: 'active', severity: 2, cue: null, group: received.length, syncNote: sync, actionLabel: 'Ver trabalhos' });
  const last = mine.filter(j => j.status === 'completed' && toMs(j.completedAt) != null && i.now - (toMs(j.completedAt) as number) <= DAY).sort((a, b) => (toMs(b.completedAt) ?? 0) - (toMs(a.completedAt) ?? 0))[0];
  if (last) items.push({ id: `status|done|${last.id}`, kind: 'info', fact: `${workName(last)} foi concluído nas últimas 24 h.`, reason: 'Resultado confirmado nos registros oficiais.', action: { path: '/driver/history' }, guard: { type: 'work', workId: String(last.id) }, resolves: 'Informativo.', evidence: [`Concluído em ${when(toMs(last.completedAt) as number)}`], at: toMs(last.completedAt), state: 'active', severity: 1, cue: null, group: 1, syncNote: sync, actionLabel: 'Ver resultado' });
  return items;
}

function adminStatus(i: BriefInput): BriefItem[] {
  const sync = syncNoteOf(i), items: BriefItem[] = [];
  const jobs = i.jobs, running = jobs.filter(j => isRunning(j.status) && j.status !== 'pending'), pending = jobs.filter(j => j.status === 'pending');
  const done24 = jobs.filter(j => j.status === 'completed' && toMs(j.completedAt) != null && i.now - (toMs(j.completedAt) as number) <= DAY);
  items.push({ id: 'status|works', kind: 'info', fact: `${running.length} em andamento · ${pending.length} aguardando início · ${done24.length} concluído(s) nas últimas 24 h.`, reason: 'Contagem pelos estados oficiais dos trabalhos da empresa e simulador atuais.', action: { path: '/admin/trabalhos-ativos' }, guard: { type: 'list' },
    resolves: 'Informativo.', evidence: running.slice(0, 3).map(j => `${workName(j)} · ${pct(progressPercentOf(j))}`), at: null, state: 'active', severity: 1, cue: null, group: running.length, syncNote: sync, actionLabel: 'Ver trabalhos' });
  const attention = i.situation.status === 'ok' ? i.situation.cards.filter(c => ['overdue', 'stalled', 'short', 'risk', 'ready'].includes(c.kind)) : null;
  if (attention) {
    const ids = [...new Set(attention.map(c => c.entityId))];
    items.push({ id: 'status|attention', kind: 'info', fact: ids.length ? `${ids.length} trabalho(s) em atenção.` : 'Nenhum trabalho em atenção nos dados carregados.', reason: ids.length ? 'Prazo, ritmo ou finalização pedem uma decisão (veja "O que faço agora?").' : (i.synchronized ? 'Nenhuma regra de atenção foi acionada.' : 'Há dados ainda sem confirmação: não afirmo que está tudo certo.'),
      action: ids.length ? { path: '/admin/trabalhos-ativos', state: { filterIds: ids.slice(0, 20) } } : { path: '/admin/trabalhos-ativos' }, guard: ids.length ? { type: 'card', cardId: attention[0].id } : { type: 'list' },
      resolves: ids.length ? 'Cada item resolve conforme sua condição (veja "O que faço agora?").' : 'Informativo.', evidence: attention.slice(0, 3).map(c => c.title), at: null, state: 'active', severity: ids.length ? 2 : 1, cue: null, group: ids.length, syncNote: sync, actionLabel: 'Ver em atenção' });
  } else items.push({ id: 'status|attention', kind: 'info', fact: 'Os dados de atenção ainda estão carregando.', reason: 'Não concluo nada antes de carregar.', action: { path: '/admin/trabalhos-ativos' }, guard: { type: 'list' }, resolves: 'Informativo.', evidence: [], at: null, state: 'active', severity: 1, cue: null, group: 0, syncNote: sync, actionLabel: 'Ver trabalhos' });
  const cand = i.candidates?.filter(r => r.status === 'pending').length, prop = i.partnerships?.filter(p => p.status === 'pending' && p.executorCompanyId === i.companyId).length;
  const parts = [cand == null ? 'candidaturas carregando' : `${cand} candidatura(s)`, prop == null ? 'propostas carregando' : `${prop} proposta(s)`];
  items.push({ id: 'status|management', kind: 'info', fact: `Gestão: ${parts.join(' · ')} aguardando.`, reason: 'Pendências de RH e parcerias dependem de decisão da empresa.', action: { path: '/admin/fleet', state: { activeTab: 'hr' } }, guard: { type: 'list' }, resolves: 'Cada item resolve ao ser decidido.', evidence: [], at: null, state: 'active', severity: (cand || prop) ? 2 : 1, cue: null, group: (cand ?? 0) + (prop ?? 0), syncNote: sync, actionLabel: 'Abrir gestão' });
  return items;
}

export function buildStatus(i: BriefInput, maxItems = 3): Briefing {
  const base = { kind: 'status' as const, title: TITLE.status, generatedAt: i.now, resolvedRecent: resolvedRecently(i), coverage: null };
  if (!i.jobsLoaded) return { ...base, status: 'loading', items: [], more: [], note: 'Os trabalhos ainda estão carregando.' };
  const items = i.role === 'driver' ? driverStatus(i) : adminStatus(i);
  if (!items.length) return { ...base, status: 'empty', items: [], more: [] };
  return { ...base, status: 'ok', items: items.slice(0, maxItems), more: items.slice(maxItems) };
}

// ───────────────────────── O que aconteceu? ─────────────────────────
/** Itens do que não tem diário durável (candidaturas, propostas, vínculos): comparados com o estado da última consulta. Cobertura: estado atual. */
function derivedItems(i: BriefInput, referenceAt: number): BriefItem[] {
  if (i.role !== 'admin' || !i.snapshot) return [];
  const sync = syncNoteOf(i), out: BriefItem[] = [];
  const candNew = (i.candidates ?? []).filter(r => r.status === 'pending' && !i.snapshot!.candidateIds.includes(String(r.id)));
  for (const r of candNew) out.push({ id: `derived|candidate|${r.id}`, kind: 'candidate', fact: `Nova candidatura recebida${r.name || r.fullName ? ` de ${String(r.name || r.fullName).split(' ')[0]}` : ''}.`, reason: 'Candidatura aguardando análise do RH.', action: { path: '/admin/fleet', state: { activeTab: 'hr' } }, guard: { type: 'list' },
    resolves: 'Resolve quando a candidatura for aprovada ou recusada.', evidence: [], at: toMs(r.createdAt), state: 'new', severity: 1, cue: 'ctx_rh_candidate_received', group: 1, syncNote: sync, actionLabel: 'Analisar candidaturas' });
  const offNew = (i.partnerships ?? []).filter(p => p.status === 'pending' && p.executorCompanyId === i.companyId && !i.snapshot!.partnerOfferIds.includes(String(p.id)));
  for (const p of offNew) out.push({ id: `derived|proposal|${p.id}`, kind: 'proposal', fact: 'Nova proposta de parceria recebida.', reason: 'Proposta aguardando a sua resposta.', action: { path: '/admin/parcerias' }, guard: { type: 'list' },
    resolves: 'Resolve quando a proposta for aceita, recusada ou expirar.', evidence: [], at: toMs(p.createdAtMs ?? p.createdAt), state: 'new', severity: 2, cue: 'ctx_partner_offer_received', group: 1, syncNote: sync, actionLabel: 'Analisar proposta' });
  void referenceAt;
  return out;
}

export function buildHappened(i: BriefInput, maxItems = 3): Briefing {
  const base = { kind: 'happened' as const, title: TITLE.happened, generatedAt: i.now, resolvedRecent: resolvedRecently(i) };
  if (!i.jobsLoaded) return { ...base, status: 'loading', items: [], more: [], note: 'Os dados ainda estão carregando.', coverage: null };
  if (i.referenceAt == null) return { ...base, status: 'empty', items: [], more: [], firstUse: true, coverage: null, note: FIRST_USE_NOTE };
  const sel = selectHappened({ events: i.events, referenceAt: i.referenceAt, presented: i.presented, role: i.role, uid: i.uid, maxItems: 500 });
  const evItems: BriefItem[] = sel.shown.map(e => {
    const t = describeEvent(e, i.role, i.name), job = i.jobs.find(j => String(j.id) === e.workId);
    return { id: e.id, kind: e.type, fact: t.fact, reason: t.why, action: actionOfEvent(e, i.role), guard: (job || e.type === 'work_cancelled' ? { type: 'work', workId: e.workId } : { type: 'work', workId: e.workId }) as Guard, resolves: t.resolves,
      evidence: [`Ocorreu em ${when(e.at)}`, e.source === 'server' ? 'Registro durável' : 'Derivado dos registros carregados'], at: e.at, state: 'new' as BriefState, severity: e.type === 'work_cancelled' || e.type === 'work_declined' ? 3 : e.type === 'work_due_changed' ? 2 : 1,
      cue: t.cue, group: 1, syncNote: syncNoteOf(i), actionLabel: i.role === 'driver' ? 'Abrir trabalho' : 'Ver trabalho' };
  });
  const derived = derivedItems(i, i.referenceAt).filter(d => !(d.id in i.presented));
  const all = [...evItems, ...derived].sort((a, b) => (b.severity - a.severity) || ((b.at ?? 0) - (a.at ?? 0)) || (a.id < b.id ? -1 : 1));
  const note = i.eventsLoaded ? undefined : 'O diário durável ainda não carregou: mostro o que os registros atuais comprovam.';
  const coverage = coverageNote(i.referenceAt, i.coverageSinceMs, i.now);
  if (!all.length) return { ...base, status: 'empty', items: [], more: [], coverage, note: note ?? 'Nada novo desde a última consulta.' };
  return { ...base, status: 'ok', items: all.slice(0, maxItems), more: all.slice(maxItems), coverage, note };
}

// ───────────────────────── Pendências: ciclo de vida ─────────────────────────
/** Pendências resolvidas nas últimas 24 h (para a consulta de andamento dizer o que já foi resolvido, sem atribuir mérito a ninguém). */
const INFO_KINDS: ReadonlySet<string> = new Set(['ranking', 'my_work']);
const JOB_PENDING: ReadonlySet<string> = new Set(['overdue', 'ready', 'stalled', 'short', 'risk']);
const SOURCE_OF: Readonly<Record<string, 'candidate' | 'proposal' | 'payment' | 'unassigned'>> = { candidate: 'candidate', proposal: 'proposal', payment: 'payment', unassigned: 'unassigned' };
function resolvedRecently(i: BriefInput): BriefItem[] {
  return Object.values(i.registry).filter(r => r.status === 'resolved' && !INFO_KINDS.has(r.kind) && r.resolvedAt != null && i.now - r.resolvedAt <= DAY).sort((a, b) => (b.resolvedAt ?? 0) - (a.resolvedAt ?? 0)).slice(0, 5)
    .map(r => ({ id: r.id, kind: r.kind, fact: r.fact, reason: r.resolution ?? 'Os dados oficiais confirmaram a mudança.', action: { path: i.role === 'driver' ? CURRENT_WORK_PATH : '/admin/trabalhos-ativos' }, guard: { type: 'none' } as Guard, resolves: 'Resolvida.', evidence: [], at: r.resolvedAt ?? null,
      state: 'resolved' as BriefState, severity: 1 as const, cue: null, group: 1, actionLabel: 'Abrir' }));
}

/**
 * Atualiza o registro de pendências a partir da situação ATUAL. Regras:
 *  - cartão presente → ativa (cria ou renova);
 *  - cartão ausente SÓ vira "resolvida" quando há dados completos e confirmados (carregados, sincronizados, online): senão fica como está;
 *  - se outro cartão do MESMO trabalho existe, a antiga foi "substituída" por uma orientação mais atual (não resolvida);
 *  - o motivo da resolução vem do estado oficial do trabalho (concluído, cancelado, progresso/prazo mudou).
 */
export function reconcilePendings(registry: Record<string, PendingRecord>, input: { cards: SituationCard[] | null; jobs: Row[]; loaded: boolean; synchronized: boolean; now: number; sources?: Partial<Record<'candidate' | 'proposal' | 'payment' | 'unassigned', boolean>> }): PendingRecord[] {
  const { cards, jobs, loaded, synchronized, now, sources } = input, changes: PendingRecord[] = [];
  if (!cards || !loaded) return changes;
  const present = new Map(cards.map(c => [c.id, c]));
  // Ranking e "trabalho atual" são informação, não pendência: não entram no ciclo ativa → resolvida.
  for (const c of cards) {
    if (INFO_KINDS.has(c.kind)) continue;
    const old = registry[c.id], fact = `${c.tag}: ${c.title}`;
    if (!old || old.status !== 'active') changes.push({ id: c.id, kind: c.kind, entityId: c.entityId, status: 'active', firstSeenAt: old?.status === 'active' ? old.firstSeenAt : now, lastSeenAt: now, updatedAt: now, fact });
    else if (now - old.lastSeenAt >= 60_000 || old.fact !== fact) changes.push({ ...old, lastSeenAt: now, updatedAt: now, fact });
  }
  if (!synchronized) return changes;   // sem confirmação do servidor não se conclui resolução
  for (const r of Object.values(registry)) {
    if (r.status !== 'active' || present.has(r.id) || INFO_KINDS.has(r.kind)) continue;
    const successor = cards.find(c => c.entityId === r.entityId && c.kind !== r.kind && ['overdue', 'stalled', 'short', 'risk', 'ready', 'my_work'].includes(c.kind) && ['overdue', 'stalled', 'short', 'risk', 'ready', 'my_work'].includes(r.kind));
    if (successor) { changes.push({ ...r, status: 'superseded', supersededBy: successor.id, updatedAt: now, resolution: 'Substituída por uma orientação mais atual do mesmo trabalho.' }); continue; }
    const job = jobs.find(j => String(j.id) === r.entityId);
    // Desaparecer dos dados NÃO comprova resolução: de trabalho só se conclui com o registro oficial presente (concluído, cancelado, prazo/progresso
    // mudou); de candidatura/proposta/pagamento/motorista livre só quando a fonte correspondente está carregada.
    if (JOB_PENDING.has(r.kind) && !job) continue;
    const needed = SOURCE_OF[r.kind]; if (needed && sources && sources[needed] !== true) continue;
    const resolution = job ? (job.status === 'completed' ? 'Trabalho concluído nos registros oficiais.' : job.status === 'cancelled' ? 'Trabalho cancelado nos registros oficiais.' : r.kind === 'stalled' ? 'Um novo registro de viagem foi confirmado.' : r.kind === 'overdue' || r.kind === 'short' || r.kind === 'risk' ? 'Prazo ou progresso mudaram e a condição deixou de existir.' : 'Os dados oficiais deixaram de indicar a pendência.')
      : r.kind === 'candidate' ? 'A candidatura foi decidida.' : r.kind === 'proposal' ? 'A proposta foi respondida ou expirou.' : r.kind === 'payment' ? 'O pagamento foi registrado.' : r.kind === 'unassigned' ? 'O motorista recebeu trabalho ou saiu da lista.' : 'Os dados oficiais deixaram de indicar a pendência.';
    changes.push({ ...r, status: 'resolved', resolvedAt: now, updatedAt: now, resolution });
  }
  return changes;
}

// ───────────────────────── Ação com revalidação ─────────────────────────
export type Revalidation = { ok: true; action: ActionRef; note?: string } | { ok: false; reason: 'resolved' | 'permission' | 'missing'; message: string };
/** Ao abrir: o estado e a permissão são conferidos de novo. Dados ainda carregando não bloqueiam (a tela de destino confere). */
export function revalidateAction(item: Pick<BriefItem, 'guard' | 'action'>, ctx: { role: 'admin' | 'driver'; uid: string; companyId: string; jobsLoaded: boolean; synchronized: boolean; jobs: Row[]; cards: SituationCard[] | null }): Revalidation {
  const g = item.guard;
  if (g.type === 'none' || g.type === 'list') return { ok: true, action: item.action };
  if (!ctx.jobsLoaded) return { ok: true, action: item.action, note: 'Dados ainda carregando: a tela de destino confirma o estado.' };
  if (g.type === 'card') {
    if (!ctx.cards) return { ok: true, action: item.action };
    return ctx.cards.some(c => c.id === g.cardId) ? { ok: true, action: item.action }
      : ctx.synchronized ? { ok: false, reason: 'resolved', message: 'Esta pendência já foi resolvida ou mudou. Atualizei a lista.' } : { ok: true, action: item.action, note: 'Há dados sem confirmação do servidor: confira o estado na tela.' };
  }
  const job = ctx.jobs.find(j => String(j.id) === g.workId);
  if (!job) return ctx.synchronized ? { ok: false, reason: 'missing', message: 'Este trabalho não está mais disponível nos registros.' } : { ok: true, action: item.action, note: 'Trabalho não encontrado nos dados locais (sem confirmação do servidor).' };
  const allowed = ctx.role === 'admin' ? (job.companyId === ctx.companyId) : (job.driverId === ctx.uid && job.companyId === ctx.companyId);
  return allowed ? { ok: true, action: item.action } : { ok: false, reason: 'permission', message: 'Você não tem permissão para abrir este trabalho neste papel e empresa.' };
}

export const buildBriefing = (kind: BriefKind, i: BriefInput): Briefing => kind === 'happened' ? buildHappened(i) : kind === 'status' ? buildStatus(i) : buildNext(i);
export { formatSpan };
