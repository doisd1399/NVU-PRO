/**
 * Assistente contextual: observa as MESMAS fontes já carregadas pelo app (trabalhos, candidaturas, vínculos, parcerias,
 * ofertas, pagamentos e ranking), detecta mudanças reais depois de uma primeira carga silenciosa e escolhe a frase
 * completa certa do catálogo. Não abre assinaturas, não consulta periodicamente e não toca áudio: devolve candidatos
 * que o controlador único de voz revalida e reproduz.
 */
import { CURRENT_WORK_PATH } from '../driverWork';
import { CONTEXT_CATALOG, contextVariants, isContextCue, type ContextCueId } from './contextCatalog';
import { AssistantMemory, type MemoryScope } from './memory';
import { MILESTONES, isReady, rankScopeKey, selectBusiness, selectDriver, selectRanking, type BusinessFacts, type DriverFacts, type RankFacts } from './selector';
import { ALL_CATEGORIES_ON, categoryOfCue, type VoiceCategories, type VoiceCategory } from './categories';
import { buildAdminCards, buildDigest, buildDriverCards, forecastOf, type Digest, type ProgressStamp, type Situation, type SituationCard } from './situation';
import { buildBriefing, reconcilePendings, type BriefInput, type BriefKind, type Briefing } from './briefing';
import { eventsFromRows, mergeEvents, type JournalEvent } from './journal';
import { buildOverview, WAITING_START_MS, type Overview } from './overview';
import { buildTips, TIP_COOLDOWN_MS, type Tip } from './tips';
import { Row, completedOnTimeOf, elapsedPercentOf, fmtPercent, isOverdueWork, isReadyWork, isRunning, paymentForWork, progressPercentOf, stallThresholdMs, toMs, workTiming } from './appFacts';

export type SourceName = 'jobs' | 'offers' | 'payments' | 'candidates' | 'members' | 'partnerships' | 'ranking' | 'achievements';
export type SourcePayload = { loaded: boolean; rows: Row[]; /** false = há registros locais pendentes ou sem conexão; impede conclusões de inatividade. */ synchronized?: boolean };
export type ActionRef = { path: string; state?: Record<string, unknown> };
export type Candidate = { key: string; cue: ContextCueId; factIds: string[]; priority: number; ttlMs: number; at: number; action: ActionRef;
  /** Estado lógico que originou a frase (ex.: grupo de variações ou nível de prazo). */ logical?: string;
  /** Segunda frase do mesmo boletim (situação + ação). */ next?: Candidate };
/** Boletim do empresário: a frase que diz o que fazer (uma, ou a versão "vários" quando há mais de um item). */
const DIRECTIVE: Readonly<Record<string, { one: ContextCueId; many: ContextCueId | null }>> = {
  ctx_admin_next_finish: { one: 'ctx_admin_ready_to_finish', many: 'ctx_admin_ready_to_finish_many' },
  ctx_admin_next_overdue: { one: 'ctx_admin_work_overdue', many: 'ctx_admin_work_overdue_many' },
  ctx_admin_next_short: { one: 'ctx_admin_short_low_progress', many: 'ctx_admin_short_low_progress_many' },
  ctx_admin_next_waiting: { one: 'ctx_admin_work_waiting_start', many: 'ctx_admin_work_waiting_start_many' },
  ctx_admin_next_risk: { one: 'ctx_admin_risk_late', many: 'ctx_admin_risk_late_many' },
  ctx_admin_next_stalled: { one: 'ctx_admin_work_stalled', many: 'ctx_admin_work_stalled_many' },
  ctx_admin_next_assign: { one: 'ctx_admin_drivers_without_work', many: null },
  ctx_admin_next_proposals: { one: 'ctx_partner_offer_pending', many: 'ctx_partner_offers_many' },
  ctx_admin_next_candidates: { one: 'ctx_rh_candidates_pending', many: 'ctx_rh_candidates_many' },
  ctx_admin_next_payments: { one: 'ctx_wallet_payable_pending', many: 'ctx_wallet_payable_many' },
};
export type BulletinResult = { status: 'ready'; candidate: Candidate } | { status: 'wait' | 'skip' };
export type SummaryKind = 'work' | 'company' | 'ranking' | 'attention';
export type SummaryItem = { cue: ContextCueId; factIds: string[]; title: string; details: string[]; action: ActionRef; seconds: number };
export type Summary = { kind: SummaryKind; status: 'ok' | 'loading' | 'empty' | 'unavailable'; items: SummaryItem[]; note?: string; totalSeconds: number };
export type EngineDeps = { now: () => number; online: () => boolean; pendingSync: (jobId: string) => number; dispatch: (c: Candidate) => void;
  /** Há MP3 das duas vozes para a frase? (padrão: o que o catálogo gerado informa; os testes simulam áudio novo). */ hasAudio?: (id: ContextCueId) => boolean;
  /** O simulador gravado no registro é o mesmo da empresa? Apelidos e ids antigos valem o mesmo simulador (a tela resolve pelo catálogo). Sem isso, só a igualdade do texto. */ sameSimulator?: (rowSimulator: string) => boolean;
  /** Mudanças de interface para a tela de detalhes. */ changed?: () => void;
  /** Categorias que a pessoa deixou ligadas para o que é FALADO (padrão: todas). */ categories?: () => VoiceCategories;
  /** Nome curto de um usuário (motorista/candidato) já carregado pelo app. */ name?: (userId: string) => string };

const ROUTES: Record<'work' | 'ranking' | 'ops' | 'hr' | 'team' | 'partners' | 'wallet', ActionRef> = { work: { path: CURRENT_WORK_PATH }, ranking: { path: '/ranking' },
  ops: { path: '/admin/trabalhos-ativos' }, hr: { path: '/admin/fleet', state: { activeTab: 'hr' } }, team: { path: '/admin/fleet', state: { activeTab: 'fleet', activeFleetTab: 'drivers' } },
  partners: { path: '/admin/parcerias' }, wallet: { path: '/admin/parcerias', state: { tab: 'carteira' } } };
const ACTION_ROUTE: Record<string, ActionRef> = { trabalho_atual: ROUTES.work, operacoes: ROUTES.ops, rh: ROUTES.hr, parcerias: ROUTES.partners, carteira: ROUTES.wallet, ranking: ROUTES.ranking };
const FRESH_MS = 10 * 60_000, RESOLVED_TTL = 20_000, EVENT_TTL = 90_000, RANK_RECENT_MS = 10 * 60_000, STATE_GAP_MS = 30 * 60_000;
export const LEVEL_CUES: ReadonlySet<string> = new Set(['ctx_driver_deadline_near_ontrack', 'ctx_driver_deadline_short', 'ctx_driver_deadline_critical', 'ctx_driver_deadline_passed', 'ctx_driver_half_time_low_progress',
  'ctx_driver_time_ahead_of_progress', 'ctx_driver_underhalf_final_deadline', 'ctx_driver_nearfinish_short_deadline', 'ctx_driver_stalled_short_deadline',
  'ctx_driver_progress_stalled', 'ctx_driver_resumed_short_deadline', 'ctx_driver_progress_resumed']);
const ATTENTION_ADMIN: ReadonlySet<string> = new Set(['ctx_admin_work_overdue', 'ctx_admin_short_low_progress', 'ctx_admin_ready_to_finish', 'ctx_admin_work_stalled', 'ctx_admin_declined_unassigned']);
/** Estados em que o trabalho vai bem (só então "deu andamento" e frases de incentivo fazem sentido). */
const POSITIVE: ReadonlySet<string> = new Set(['ctx_driver_current_zero', 'ctx_driver_current_early', 'ctx_driver_current_quarter', 'ctx_driver_current_middle', 'ctx_driver_current_advanced',
  'ctx_driver_current_final', 'ctx_driver_half_time_available', 'ctx_driver_status_ahead', 'ctx_driver_status_ontrack']);
/** Frase original mais burocrática → variação nova (quando a gravação existe). A original continua como reserva. */
const UPGRADE: Readonly<Record<string, string>> = { ctx_driver_progress_stalled: 'ctx_driver_stalled_nudge', ctx_driver_progress_resumed: 'ctx_driver_resumed_warm', ctx_driver_completed_no_deadline: 'ctx_driver_done_nodeadline' };
const MIN = 60_000, MADE_GAP_MS = 30 * MIN, BULLETIN_WAIT_MS = 8_000;
const hash = (ids: string[]) => [...ids].sort().join(',');
const pct = (n: number | null) => n == null ? 'desconhecido' : fmtPercent(n);
const day = (ms: number | null) => ms ? new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(ms)) : 'sem prazo definido';

/** Quais campos de fatos cada frase já cobre: o montador de resumo os remove antes de escolher a próxima informação. */
const COVERS: Record<string, (keyof BusinessFacts)[]> = {
  ctx_admin_work_overdue: ['overdueWorkIds'], ctx_admin_short_low_progress: ['shortLowProgressWorkIds'], ctx_admin_ready_to_finish: ['readyToFinishWorkIds'], ctx_admin_work_stalled: ['stalledWorkIds'],
  ctx_admin_declined_unassigned: ['declinedWorkIds', 'unassignedDriverIds'], ctx_admin_previous_risks_resolved: ['previouslyAlertedWorkIds'],
  ctx_admin_since_completed_partner: ['newCompletedWorkIds', 'newPartnerOfferIds'], ctx_admin_since_progress_short: ['newProgressWorkIds', 'shortDeadlineWorkIds'],
  ctx_wallet_payable_pending: ['payableEntryIds'], ctx_partner_offer_pending: ['pendingPartnerOfferIds'], ctx_rh_candidates_pending: ['pendingCandidateIds'], ctx_admin_drivers_without_work: ['unassignedDriverIds'],
  ctx_admin_majority_final: ['finalPhaseWorkCount', 'activeWorkCount'], ctx_admin_no_active_work: ['activeWorkCount'],
};

export class ContextualAssistant {
  private src: Partial<Record<SourceName, SourcePayload & { at: number }>> = {};
  private prev: Partial<Record<SourceName, Map<string, Row>>> = {};
  private baselined = new Set<SourceName>();
  private dispatched = new Map<string, number>();
  private rankUpAt = 0; private rankUpKey = ''; private lastStateAt = 0; private lastStateKey = '';
  private snapshotVersion = 0;
  constructor(readonly scope: MemoryScope, readonly memory: AssistantMemory, private deps: EngineDeps) {}

  /** Destino do toque no aviso. Conquistas abrem o perfil público de quem está usando (motorista: o dele; empresa: o da empresa). */
  private routeOf(action: string): ActionRef | undefined {
    if (action === 'conquistas') return this.role === 'driver' ? { path: `/motorista/${this.uid}` } : { path: `/empresa/${this.scope.companyId}` };
    return ACTION_ROUTE[action];
  }
  private get role() { return this.scope.role; }
  private get uid() { return this.scope.accountId; }
  private get now() { return this.deps.now(); }
  version = () => this.snapshotVersion;
  isBaselined = (name: SourceName) => this.baselined.has(name);
  private bump() { this.snapshotVersion++; this.deps.changed?.(); }

  // ───────────────────────── Entrada de dados ─────────────────────────
  ingest(name: SourceName, payload: SourcePayload): void {
    const at = this.now;
    this.src[name] = { ...payload, rows: payload.rows ?? [], at };
    if (!payload.loaded) { this.bump(); return; }
    const rows = this.scoped(name, payload.rows ?? []);
    const before = this.prev[name];
    const first = !this.baselined.has(name);
    this.prev[name] = new Map(rows.filter(r => r.id).map(r => [String(r.id), { ...r }]));
    if (first) { this.baselined.add(name); this.baseline(name, rows); }
    else if (before) this.detect(name, rows, before);
    this.scan();
    this.bump();
    this.evaluate();
  }
  /** Relógio local: reavalia prazos e inatividade com os dados já em memória (sem consulta nova). */
  tick(): void { if (!this.baselined.has('jobs')) return; this.scan(); this.evaluate(); this.reconcile(); this.bump(); }

  private scoped(name: SourceName, rows: Row[]): Row[] {
    const { companyId, simulatorKey } = this.scope;
    const sim = (r: Row) => !r.simulatorId || !simulatorKey || String(r.simulatorId).trim().toLowerCase() === simulatorKey.trim().toLowerCase() || this.deps.sameSimulator?.(String(r.simulatorId)) === true;
    if (name === 'jobs') return rows.filter(r => r.companyId === companyId && sim(r) && !r.deleted && (this.role === 'admin' || r.driverId === this.uid));
    if (name === 'offers') return rows.filter(r => r.companyId === companyId && (this.role === 'admin' || r.driverId === this.uid));
    if (name === 'payments') return rows.filter(r => r.companyId === companyId && (this.role === 'admin' || r.driverId === this.uid));
    if (name === 'candidates') return this.role === 'admin' ? rows.filter(r => r.companyId === companyId) : [];
    if (name === 'members') return this.role === 'admin' ? rows.filter(r => r.companyId === companyId) : [];
    if (name === 'partnerships') return rows.filter(r => this.role === 'admin' ? [r.contractorCompanyId, r.executorCompanyId].includes(companyId) : r.executorCompanyId === companyId && r.driverId === this.uid);
    return rows;
  }

  // ───────────────────────── Primeira carga: referência silenciosa ─────────────────────────
  private baseline(name: SourceName, rows: Row[]): void {
    const m = this.memory, now = this.now;
    if (name === 'jobs') {
      for (const job of rows) {
        if (!job.id) continue;
        const id = String(job.id), p = progressPercentOf(job), old = m.work(id);
        // Marcos já ultrapassados entram como "anunciados" sem tocar: a primeira carga não narra histórico.
        const done = p == null ? [] : MILESTONES.filter(x => p >= x);
        m.setWork(id, { percent: p, status: String(job.status), dueMs: workTiming(job).dueMs, changedAt: old?.percent === p && old.changedAt ? old.changedAt : (toMs(job.progressUpdatedAt) ?? now),
          milestones: [...new Set([...(old?.milestones ?? []), ...done])], level: old?.level ?? this.levelCue(job, now) });
      }
    }
    if (name === 'jobs' && this.role === 'admin') {
      // Situação de atenção já existente na abertura = referência silenciosa; só uma mudança de conjunto vira aviso automático.
      const f = this.businessFacts(false), cue = f ? selectBusiness(f) : null;
      const ids = f ? [...(f.overdueWorkIds ?? []), ...(f.shortLowProgressWorkIds ?? []), ...(f.readyToFinishWorkIds ?? []), ...(f.stalledWorkIds ?? []), ...(f.declinedWorkIds ?? [])] : [];
      this.lastStateKey = cue && ATTENTION_ADMIN.has(cue) && ids.length ? `a-state|${cue}|${hash(ids)}` : '';
    }
    // Ranking: a 1ª observação desta abertura compara com a última posição conhecida do MESMO escopo (até 72 h); sem referência não há direção.
    if (name === 'ranking') this.detectRank(rows, (k, c, w) => m.addPending(k, { cue: c, at: now, workId: w }), false, 72 * 3_600_000);
    if (name === 'candidates') m.setSeen('candidates', rows.filter(r => r.status === 'pending').map(r => String(r.id)));
    if (name === 'members') m.setSeen('members', rows.filter(r => r.status === 'active' || !r.status).map(r => String(r.userId || r.id)));
    if (name === 'partnerships' || name === 'offers' || name === 'payments') m.setSeen(name, rows.map(r => `${r.id}|${r.status}|${r.payment?.status ?? ''}`));
    m.save();
  }

  // ───────────────────────── Detecção de mudanças reais ─────────────────────────
  private detect(name: SourceName, rows: Row[], before: Map<string, Row>): void {
    const m = this.memory, now = this.now, add = (key: string, cue: string, workId?: string) => m.addPending(key, { cue, at: now, workId });
    const fresh = (v: any) => { const t = toMs(v); return t != null && t <= now + 1000 && now - t <= FRESH_MS; };
    if (name === 'jobs') {
      for (const job of rows) {
        if (!job.id || job.operationSyncState) continue; // estado local de operação ainda não confirmado pelo servidor
        const id = String(job.id), b = before.get(id), p = progressPercentOf(job), wm = m.work(id);
        if (!b) { if (this.role === 'driver' && job.status === 'pending' && fresh(job.assignedAt || job.createdAt)) add(`d-offer|${id}`, 'offer', id); continue; }
        if (this.role === 'driver') {
          if (!isRunning(b.status) && isRunning(job.status) && job.status !== 'pending') add(`d-started|${id}`, 'started', id);
          if (b.status !== 'cancelled' && job.status === 'cancelled' && job.cancelledBy && job.cancelledBy !== this.uid) add(`d-cancelled|${id}`, 'cancelled', id);
          const d0 = workTiming(b).dueMs, d1 = workTiming(job).dueMs;
          if (d0 != null && d1 != null && Math.abs(d1 - d0) > 60_000 && job.status !== 'completed' && job.status !== 'cancelled') add(`d-due|${id}|${d1}`, 'due', id);
        }
        if (b.status !== 'completed' && job.status === 'completed') add(`${this.role === 'driver' ? 'd' : 'a'}-done|${id}`, 'done', id);
        const stamp = toMs(job.progressUpdatedAt);
        if (stamp != null && wm && stamp > wm.changedAt) m.setWork(id, { changedAt: stamp });
        const old = progressPercentOf(b);
        if (p != null && old != null && p !== old) {
          // Qualquer mudança de percentual é um avanço observado: zera a contagem de inatividade e registra a retomada se havia aviso.
          const resumed = (wm?.stalledAnnouncedAt ?? 0) > 0 && p > old;
          m.setWork(id, { percent: p, changedAt: toMs(job.progressUpdatedAt) ?? now, ...(resumed ? { resumedPercent: p, stalledAnnouncedAt: 0 } : {}) });
          if (this.role === 'driver' && p > old && isRunning(job.status)) {
            let said = false;
            for (const ms of MILESTONES) if (old < ms && p >= ms && !(wm?.milestones ?? []).includes(ms)) { add(`d-ms|${id}|${ms}`, 'milestone', id); said = true; }
            if (p === 100 && old < 100) { add(`d-ready|${id}`, 'ready', id); said = true; }
            // Sem marco no mesmo momento: vale um "deu andamento" (no máximo um a cada 30 min, conferido ao montar).
            if (!said) add(`d-made|${id}|${p}`, 'made', id);
          }
          if (resumed && this.role === 'driver') add(`d-resumed|${id}|${p}`, 'resumed', id);
        } else if (p === 100 && job.status === 'awaiting_completion' && b.status !== 'awaiting_completion' && this.role === 'driver') add(`d-ready|${id}`, 'ready', id);
        else m.setWork(id, { status: String(job.status), dueMs: workTiming(job).dueMs });
        m.setWork(id, { status: String(job.status), dueMs: workTiming(job).dueMs, percent: p ?? wm?.percent ?? null });
      }
    }
    // Conquista nova (um nível novo desbloqueado AGORA). O histórico importado (retroativo) e o que já existia na abertura nunca são anunciados.
    if (name === 'achievements') {
      for (const row of rows) {
        const id = String(row.id ?? '');
        if (!id || before.has(id) || row.retroactive === true) continue;
        if (fresh(row.createdAtMs)) add(`ach|${id}`, 'achievement');
      }
    }
    if (this.role === 'admin') this.detectAdmin(name, rows, before, add, fresh);
    if (name === 'ranking') this.detectRank(rows, add);
    m.save();
  }

  private detectAdmin(name: SourceName, rows: Row[], before: Map<string, Row>, add: (k: string, c: string, w?: string) => void, fresh: (v: any) => boolean): void {
    const co = this.scope.companyId;
    for (const row of rows) {
      const id = String(row.id ?? ''), b = before.get(id);
      if (name === 'offers' && b && b.status !== row.status && fresh(row.respondedAt || row.updatedAt || row.acceptedAtMs)) {
        if (row.status === 'accepted') add(`a-oacc|${id}`, 'accepted'); if (row.status === 'declined') add(`a-odec|${id}`, 'declined');
      }
      if (name === 'candidates' && !b && row.status === 'pending' && fresh(row.createdAt)) add(`a-cand|${id}`, 'candidate');
      if (name === 'members') {
        const mid = String(row.userId || row.id), was = this.memory.seen('members');
        if (!b && (row.status === 'active' || !row.status) && !was.has(mid)) add(`a-memb+|${mid}`, 'member-added');
        if (b && (b.status === 'active' || !b.status) && row.status && row.status !== 'active') add(`a-memb-|${mid}`, 'member-left');
      }
      if (name === 'partnerships') {
        const mine = row.executorCompanyId === co ? 'executor' : row.contractorCompanyId === co ? 'contractor' : '';
        if (!mine || !fresh(row.updatedAtMs || row.createdAtMs)) continue;
        if (!b && mine === 'executor' && row.status === 'pending') add(`a-poffer|${id}`, 'partner-offer');
        if (b && mine === 'contractor' && b.status === 'pending' && row.status === 'accepted') add(`a-pacc|${id}`, 'partner-accepted');
        if (b && mine === 'contractor' && b.status === 'pending' && row.status === 'declined') add(`a-pdec|${id}`, 'partner-declined');
        if (b && b.status !== 'completed' && row.status === 'completed') add(`a-pdone|${id}`, 'partner-done');
        if (b && mine === 'executor' && b.payment?.status !== 'settled' && row.payment?.status === 'settled') add(`a-wcredit|${id}`, 'credit');
        if (b && mine === 'contractor' && b.payment?.status === 'pending' && ['paid', 'settled'].includes(row.payment?.status)) add(`a-wpaid|${id}`, 'paid');
        const f0 = Number(b?.settlement?.finalCents), f1 = Number(row.settlement?.finalCents);
        if (b && Number.isFinite(f0) && Number.isFinite(f1) && f0 !== f1 && f0 > 0) add(`a-wadj|${id}|${f1}`, 'adjusted');
      }
      if (name === 'payments' && b && b.status === 'pending' && row.status === 'paid') add(`a-rpaid|${id}`, 'paid');
    }
  }

  private detectRank(rows: Row[], add: (k: string, c: string, w?: string) => void, silent = false, maxAgeMs = Infinity): void {
    for (const obs of rows) {
      const cur = this.rankFactsOf(obs), key = cur ? rankScopeKey(cur) : null;
      if (!cur || !key) continue;
      const stored = this.memory.rank(key), old = stored && this.now - stored.at <= maxAgeMs ? stored : undefined, score = Number.isFinite(obs.score) ? Number(obs.score) : null;
      const previous: RankFacts | null = old ? { ...cur, ranked: old.ranked, position: old.position } : null;
      const cue = !silent && previous && cur.rankFinal ? selectRanking(cur, previous, 'event') : null;
      // Empate: se a pontuação não mudou, a troca de posição vem só do desempate e não é subida nem queda.
      const tieOnly = old != null && old.score != null && score != null && old.score === score && old.position !== cur.position;
      if (cue && !tieOnly) { add(`rank|${key}|${old!.position}>${cur.position}`, 'rank'); if (cur.position! < old!.position) { this.rankUpAt = this.now; this.rankUpKey = `rank|${key}|${old!.position}>${cur.position}`; } }
      if (cur.rankFinal) this.memory.setRank(key, { position: cur.position ?? 0, score, ranked: cur.ranked === true, at: this.now });
    }
  }

  // ───────────────────────── Fatos oficiais ─────────────────────────
  private synchronized(): boolean { const s = this.src.jobs; return Boolean(s?.loaded) && s?.synchronized !== false && this.deps.online(); }
  private jobsNow(): Row[] { const s = this.src.jobs; return s?.loaded ? this.scoped('jobs', s.rows) : []; }
  currentJob(): Row | null {
    const running = this.jobsNow().filter(j => isRunning(j.status) && j.status !== 'pending');
    return running.sort((a, b) => (toMs(b.startedAt) ?? 0) - (toMs(a.startedAt) ?? 0))[0] ?? null;
  }
  private latestCompleted(): Row | null {
    return this.jobsNow().filter(j => j.status === 'completed' && toMs(j.completedAt)).sort((a, b) => (toMs(b.completedAt) ?? 0) - (toMs(a.completedAt) ?? 0))[0] ?? null;
  }
  driverFacts(job: Row | null): DriverFacts | null {
    if (!job?.id) return null;
    const id = String(job.id), now = this.now, wm = this.memory.work(id), p = progressPercentOf(job), pending = this.deps.pendingSync(id);
    const th = stallThresholdMs(job), changed = wm?.changedAt ?? now;
    const running = isRunning(job.status) && job.status !== 'pending';
    const stalled = running && p != null && p < 100 && th != null && this.synchronized() && pending === 0 && now - changed >= th && (wm?.stalledAnnouncedAt ?? 0) === 0;
    const { dueMs, completedMs } = workTiming(job);
    const completedAt = job.status === 'completed' ? completedMs : null;
    const payment = this.src.offers?.loaded && this.src.payments?.loaded ? paymentForWork(id, this.scoped('offers', this.src.offers.rows), this.scoped('payments', this.src.payments.rows)) : null;
    return {
      contextValid: true, complete: Boolean(this.src.jobs?.loaded), synchronized: this.synchronized(), pendingSyncCount: pending,
      workId: id, status: job.status === 'cancelled' ? 'canceled' : String(job.status), progressPercent: p, elapsedPercent: running ? elapsedPercentOf(job, now) : null,
      deadlinePassed: running && dueMs != null && now > dueMs, canFinalize: job.status === 'awaiting_completion', completedOnTime: job.status === 'completed' ? completedOnTimeOf(job) : null,
      stalledVerified: stalled, resumedAfterReminder: wm?.resumedPercent != null && wm.resumedPercent === p && running,
      payment, rankUpVerified: completedAt != null && this.rankUpAt > 0 && Math.abs(this.rankUpAt - completedAt) <= RANK_RECENT_MS && now - this.rankUpAt <= RANK_RECENT_MS && !this.memory.wasCommunicated(this.rankUpKey),
    };
  }
  private tierCue(p: number | null): ContextCueId {
    return p == null || p <= 0 ? 'ctx_driver_current_zero' : p < 25 ? 'ctx_driver_current_early' : p < 50 ? 'ctx_driver_current_quarter' : p < 75 ? 'ctx_driver_current_middle' : p < 90 ? 'ctx_driver_current_advanced' : 'ctx_driver_current_final';
  }
  /**
   * Frase TOCÁVEL para um estado lógico (id do catálogo ou grupo de variações): prefere a gravação nova, alterna as variações
   * (a próxima só avança quando uma tocou de fato) e usa a reserva enquanto o áudio novo ainda não existe. null = silêncio.
   */
  playable(logical: string, p: number | null): ContextCueId | null {
    const has = (id: ContextCueId) => this.deps.hasAudio ? this.deps.hasAudio(id) : CONTEXT_CATALOG[id].audio;
    for (const l of [UPGRADE[logical], logical]) {
      if (!l) continue;
      const variants = contextVariants(l);
      const pool = variants.length ? variants.filter(has) : (isContextCue(l) && has(l) ? [l] : []);
      if (pool.length) return variants.length ? pool[this.memory.rotationIndex(l) % pool.length] : pool[0];
    }
    const first = isContextCue(logical) ? logical : contextVariants(logical)[0];
    const fb = first ? CONTEXT_CATALOG[first].fallback : null;
    if (fb === 'progress_tier') return this.tierCue(p);
    return fb && isContextCue(fb) && has(fb) ? fb : null;
  }
  /** Situação qualitativa do trabalho (sem números): positiva, próxima do prazo, atrasada, parada… Desconhecido nunca vira "no prazo". */
  private statusLogical(job: Row): string | null {
    const f = this.driverFacts(job), base = f ? selectDriver(f) : null; if (!f || !base) return null;
    const t = f.elapsedPercent ?? null, p = f.progressPercent ?? null;
    if (base === 'ctx_driver_deadline_short' && t != null && p != null && t < 90 && p >= t - 10) return 'ctx_driver_deadline_near_ontrack';
    if (POSITIVE.has(base) && t != null && p != null && p > 0) { if (p - t >= 20) return 'ctx_driver_status_ahead'; if (p - t > -20) return 'ctx_driver_status_ontrack'; }
    return base;
  }
  private isEarly(job: Row): boolean {
    const { startedMs, dueMs, completedMs } = workTiming(job);
    return dueMs != null && startedMs != null && completedMs != null && dueMs > startedMs && dueMs - completedMs >= 0.25 * (dueMs - startedMs);
  }
  private levelCue(job: Row, now: number): string {
    void now; const c = this.statusLogical(job);
    return c && LEVEL_CUES.has(c) ? c : '';
  }
  rankFactsOf(obs: Row): RankFacts | null {
    const wantKind = this.role === 'admin' ? 'company' : 'driver';
    const subject = wantKind === 'company' ? this.scope.companyId : this.uid;
    if (obs.subjectKind !== wantKind || obs.subjectId !== subject || !obs.rankingType || !obs.periodId || !obs.simulatorKey) return null;
    if (String(obs.simulatorKey).toLowerCase() !== this.scope.simulatorKey.toLowerCase() || obs.complete !== true) return null;
    const ranked = Number.isInteger(obs.position) && obs.position > 0;
    return { contextValid: true, complete: true, synchronized: this.deps.online(), pendingSyncCount: 0, rankFinal: obs.final === true, ranked, position: ranked ? obs.position : null,
      accountId: this.uid, subjectId: String(obs.subjectId), role: this.role, companyId: this.scope.companyId, simulatorKey: this.scope.simulatorKey.toLowerCase(), rankingType: String(obs.rankingType), periodId: String(obs.periodId) };
  }
  /** Melhor observação de ranking atual do contexto ativo (a mais recente do mesmo escopo). */
  currentRank(): { facts: RankFacts; obs: Row } | null {
    const rows = this.src.ranking?.loaded ? this.src.ranking.rows : [];
    const list = rows.map(o => ({ o, f: this.rankFactsOf(o) })).filter((x): x is { o: Row; f: RankFacts } => x.f !== null && x.f.rankFinal === true);
    list.sort((a, b) => (b.o.at ?? 0) - (a.o.at ?? 0));
    return list[0] ? { facts: list[0].f, obs: list[0].o } : null;
  }

  // ───────────────────────── Varredura de estados (níveis de prazo/ritmo, atenção da empresa) ─────────────────────────
  private scan(): void {
    const m = this.memory, now = this.now;
    if (!this.src.jobs?.loaded || !this.baselined.has('jobs')) return;
    if (this.role === 'driver') {
      for (const job of this.jobsNow()) {
        if (!isRunning(job.status) || !job.id) continue;
        const id = String(job.id), cue = this.levelCue(job, now), wm = m.work(id);
        if (cue && wm && wm.level !== cue) {
          const episode = cue.includes('stalled') ? `|${wm.changedAt}` : '';
          m.addPending(`d-level|${id}|${cue}${episode}`, { cue, at: now, workId: id });
        }
      }
    } else {
      const f = this.businessFacts(false);
      const cue = f ? selectBusiness(f) : null, ids = f ? [...(f.overdueWorkIds ?? []), ...(f.shortLowProgressWorkIds ?? []), ...(f.readyToFinishWorkIds ?? []), ...(f.stalledWorkIds ?? []), ...(f.declinedWorkIds ?? [])] : [];
      if (cue && ATTENTION_ADMIN.has(cue) && ids.length) {
        const key = `a-state|${cue}|${hash(ids)}`;
        if (key !== this.lastStateKey && now - this.lastStateAt >= STATE_GAP_MS) { m.addPending(key, { cue, at: now }); }
      }
    }
  }

  /** `raw`: sem filtro de categorias desligadas nem de itens adiados (a tela "Situação agora" mostra tudo e marca o que está adiado). */
  businessFacts(explicit: boolean, raw = false): BusinessFacts | null {
    if (this.role !== 'admin' || !this.src.jobs?.loaded) return null;
    const now = this.now, m = this.memory, jobs = this.jobsNow(), running = jobs.filter(j => isRunning(j.status) && j.status !== 'pending');
    const synced = this.synchronized(), ids = (rows: Row[]) => rows.map(r => String(r.id));
    const T = (j: Row) => elapsedPercentOf(j, now), P = (j: Row) => progressPercentOf(j);
    const f: BusinessFacts = { contextValid: true, complete: true, synchronized: synced, pendingSyncCount: 0, explicitSummary: explicit };
    f.overdueWorkIds = ids(running.filter(j => isOverdueWork(j, now)));   // regra oficial única (appFacts)
    f.shortLowProgressWorkIds = ids(running.filter(j => (T(j) ?? -1) >= 75 && (T(j) ?? 0) <= 100 && (P(j) ?? 100) < 50));
    f.readyToFinishWorkIds = ids(running.filter(j => isReadyWork(j)));
    f.stalledWorkIds = ids(running.filter(j => { const th = stallThresholdMs(j), wm = m.work(String(j.id)); return synced && th != null && wm != null && (P(j) ?? 100) < 100 && now - wm.changedAt >= th && this.deps.pendingSync(String(j.id)) === 0; }));
    // Mesmas regras dos cartões da tela de Situação (Pode atrasar e Aguarda início): o que a tela mostra, o boletim falado também considera.
    const alreadyFlagged = new Set([...f.overdueWorkIds, ...f.shortLowProgressWorkIds, ...f.readyToFinishWorkIds, ...f.stalledWorkIds]);
    f.riskWorkIds = ids(running.filter(j => { if (!synced || alreadyFlagged.has(String(j.id))) return false; const fc = forecastOf(j, now), due = workTiming(j).dueMs; return fc != null && fc.lateByMs != null && fc.lateByMs > 0 && due != null && now <= due; }));
    f.waitingStartWorkIds = ids(jobs.filter(j => { if (j.status !== 'pending' || !j.driverId) return false; const since = toMs(j.assignedAt) ?? toMs(j.createdAt); return since != null && now - since >= WAITING_START_MS; }));
    f.activeWorkCount = running.length;
    f.finalPhaseWorkCount = running.filter(j => (P(j) ?? 0) >= 75).length;
    f.completedWorkIds = ids(jobs.filter(j => j.status === 'completed'));
    f.previouslyAlertedWorkIds = m.data.alertedWorkIds.filter(id => jobs.some(j => String(j.id) === id));
    f.currentAlertWorkIds = [...new Set([...f.overdueWorkIds, ...f.shortLowProgressWorkIds, ...f.readyToFinishWorkIds, ...f.stalledWorkIds])];
    const members = this.src.members?.loaded ? this.scoped('members', this.src.members.rows) : null;
    if (members) {
      // Motorista com trabalho em andamento ou já designado (ainda não iniciado) não está sem trabalho: a pendência dele é iniciar, não receber outra designação.
      const busy = new Set(jobs.filter(j => isRunning(j.status) || (j.status === 'pending' && j.driverId)).map(j => j.driverId));
      f.unassignedDriverIds = members.filter(r => (r.status === 'active' || !r.status) && (r.role === 'driver' || (Array.isArray(r.roles) && r.roles.includes('driver')) || r.role === undefined) && !busy.has(r.userId || r.id)).map(r => String(r.userId || r.id));
    }
    const cands = this.src.candidates?.loaded ? this.scoped('candidates', this.src.candidates.rows) : null;
    if (cands) f.pendingCandidateIds = ids(cands.filter(r => r.status === 'pending'));
    const parts = this.src.partnerships?.loaded ? this.scoped('partnerships', this.src.partnerships.rows) : null;
    const co = this.scope.companyId;
    if (parts) {
      f.pendingPartnerOfferIds = ids(parts.filter(p => p.status === 'pending' && p.executorCompanyId === co));
      f.payableEntryIds = [...parts.filter(p => p.contractorCompanyId === co && p.status === 'completed' && p.payment?.status === 'pending' && Number(p.settlement?.finalCents) > 0).map(p => String(p.id))];
    }
    const pays = this.src.payments?.loaded ? this.scoped('payments', this.src.payments.rows) : null;
    if (pays) f.payableEntryIds = [...new Set([...(f.payableEntryIds ?? []), ...ids(pays.filter(p => p.status === 'pending' && Number(p.amountCents) > 0))])];
    if (!raw) this.applyPreferences(f);
    const c = m.data.consult, valid = Boolean(c && c.at > 0 && c.at <= now);
    f.deltaReferenceValid = valid;
    if (valid && c) {
      f.newCompletedWorkIds = ids(jobs.filter(j => j.status === 'completed' && !c.completedWorkIds.includes(String(j.id))));
      f.newProgressWorkIds = ids(running.filter(j => { const p = P(j), q = c.progress[String(j.id)]; return p != null && q != null && p > q; }));
      f.shortDeadlineWorkIds = ids(running.filter(j => (T(j) ?? -1) >= 75));
      if (parts) f.newPartnerOfferIds = (f.pendingPartnerOfferIds ?? []).filter(id => !c.partnerOfferIds.includes(id));
    }
    f.declinedWorkIds = []; // recusas chegam por evento confirmado (ofertas); o resumo só as cita quando comprovadas na consulta
    return f;
  }

  private categoryOn(category: VoiceCategory): boolean { return (this.deps.categories?.() ?? ALL_CATEGORIES_ON)[category] !== false; }
  /** Só o FALADO é filtrado aqui: categoria desligada e itens com "já estou ciente" saem dos fatos. O que sobra escondido é contado. */
  private applyPreferences(f: BusinessFacts): void {
    let hidden = 0;
    const keep = (category: VoiceCategory, ids: string[] | undefined): string[] | undefined => {
      if (!ids) return ids;
      const on = this.categoryOn(category), shown = on ? ids.filter(id => !this.memory.isSnoozed(category, id)) : [];
      hidden += ids.length - shown.length; return shown;
    };
    f.overdueWorkIds = keep('deadline', f.overdueWorkIds); f.shortLowProgressWorkIds = keep('deadline', f.shortLowProgressWorkIds); f.readyToFinishWorkIds = keep('deadline', f.readyToFinishWorkIds);
    f.stalledWorkIds = keep('stalled', f.stalledWorkIds); f.unassignedDriverIds = keep('stalled', f.unassignedDriverIds);
    f.riskWorkIds = keep('deadline', f.riskWorkIds); f.waitingStartWorkIds = keep('stalled', f.waitingStartWorkIds);
    f.pendingCandidateIds = keep('hr', f.pendingCandidateIds); f.pendingPartnerOfferIds = keep('payments', f.pendingPartnerOfferIds); f.payableEntryIds = keep('payments', f.payableEntryIds);
    f.currentAlertWorkIds = [...new Set([...(f.overdueWorkIds ?? []), ...(f.shortLowProgressWorkIds ?? []), ...(f.readyToFinishWorkIds ?? []), ...(f.stalledWorkIds ?? [])])];
    f.hiddenByPreference = hidden;
  }
  /** Fala permitida? Categoria desligada ou item adiado nunca toca (o que é só tela continua visível). */
  private allows(c: Candidate): boolean {
    const category = categoryOfCue(c.cue); if (!category) return true;
    if (!this.categoryOn(category)) return false;
    return !c.factIds.some(f => f.startsWith('work:') && this.memory.isSnoozed(category, f.slice(5)));
  }

  // ───────────────────────── Situação na tela ─────────────────────────
  /** Cartões específicos para a tela "Situação agora". Nunca toca áudio; adiados saem da lista e voltam em `snoozed`. */
  situation(): Situation {
    const m = this.memory, now = this.now;
    if (!this.src.jobs?.loaded) return { status: 'loading', cards: [], snoozed: [], note: 'Os dados ainda estão carregando.' };
    const name = (id: string) => this.deps.name?.(id) || 'Motorista', synced = this.synchronized(), isSnoozed = (c: VoiceCategory, id: string) => m.isSnoozed(c, id);
    const lastProgressAt = (id: string) => m.work(id)?.changedAt ?? null;
    const lastProgress = (job: Row): ProgressStamp | null => { const server = toMs(job.progressUpdatedAt), wm = m.work(String(job.id)); return server != null ? { at: server, trusted: true } : wm ? { at: wm.changedAt, trusted: false } : null; };
    let built: { cards: SituationCard[]; snoozed: Situation['snoozed'] }, note: string | undefined;
    if (this.role === 'driver') {
      built = buildDriverCards({ now, jobs: this.jobsNow(), synchronized: synced, pendingSync: id => this.deps.pendingSync(id), lastProgress, isSnoozed,
        isStalled: id => { const j = this.jobsNow().find(x => String(x.id) === id), th = j ? stallThresholdMs(j) : null, wm = m.work(id); return th != null && wm != null && (progressPercentOf(j!) ?? 100) < 100 && now - wm.changedAt >= th; } });
    } else {
      const f = this.businessFacts(false, true); if (!f) return { status: 'loading', cards: [], snoozed: [], note: 'Os dados ainda estão carregando.' };
      const missing = (['members', 'candidates', 'partnerships', 'payments'] as SourceName[]).filter(n => !this.src[n]?.loaded);
      if (missing.length) note = 'Algumas informações ainda estão carregando.';
      const rows = (n: SourceName) => this.src[n]?.loaded ? this.scoped(n, this.src[n]!.rows) : null;
      built = buildAdminCards({ now, companyId: this.scope.companyId, jobs: this.jobsNow(), synchronized: synced,
        facts: { overdue: f.overdueWorkIds ?? [], shortLow: f.shortLowProgressWorkIds ?? [], ready: f.readyToFinishWorkIds ?? [], stalled: f.stalledWorkIds ?? [], unassigned: f.unassignedDriverIds ?? null,
          candidates: f.pendingCandidateIds ?? null, proposals: f.pendingPartnerOfferIds ?? null, payable: f.payableEntryIds ?? null },
        members: rows('members'), candidates: rows('candidates'), partnerships: rows('partnerships'), payments: rows('payments'), lastProgress, name, isSnoozed,
        selfId: this.uid, nudgeInfo: id => { const n = m.nudge(id); return n ? { at: n.at, count: n.count, progressedSince: (m.work(id)?.changedAt ?? 0) > n.at } : null; } });
    }
    const cards = built.cards.slice();
    const rank = this.currentRank();
    if (rank && this.categoryOn('ranking')) cards.push({ id: `ranking|${rank.facts.rankingType}`, kind: 'ranking', category: null, entityId: String(rank.facts.rankingType), severity: 1, tag: 'Ranking',
      title: String(rank.obs.typeLabel ?? 'Ranking'), lines: [rank.obs.position ? `Posição ${rank.obs.position}${rank.obs.total ? ` de ${rank.obs.total}` : ''}` : 'Fora da classificação neste período', String(rank.obs.periodLabel ?? '')].filter(Boolean),
      action: ROUTES.ranking, sinceMs: null });
    const snoozed = built.snoozed.map(s => { const key = `${s.category}|${s.entityId}`; return { ...s, until: m.data.snoozed?.[key] ?? m.data.progressSnooze?.[key]?.until ?? 0 }; });
    return { status: 'ok', cards, snoozed, note };
  }
  /** Resumo do dia/semana (só empresário). */
  digest(period: 'day' | 'week'): Digest | null {
    if (this.role !== 'admin' || !this.src.jobs?.loaded) return null;
    const f = this.businessFacts(false, true); if (!f) return null;
    return buildDigest({ jobs: this.jobsNow(), now: this.now, period, name: id => this.deps.name?.(id) || 'Motorista', overdueIds: f.overdueWorkIds ?? [], stalledIds: f.stalledWorkIds ?? [], lastProgressAt: id => this.memory.work(id)?.changedAt ?? null });
  }
  /** "Já estou ciente" (24 h) / "lembrar mais tarde" (1 h): o item sai da fala e da lista até o prazo. */
  snooze(category: VoiceCategory, entityId: string, ms: number): void { this.memory.snooze(category, entityId, ms); this.bump(); }
  unsnooze(category: VoiceCategory, entityId: string): void { this.memory.unsnooze(category, entityId); this.bump(); }
  /** Adia até o progresso do trabalho mudar (limite `maxMs`). */
  snoozeUntilProgress(category: VoiceCategory, entityId: string, maxMs: number): void { this.memory.snoozeUntilProgress(category, entityId, maxMs); this.bump(); }
  /** Registra uma cobrança enviada ao motorista sobre o trabalho (para "Cobrado há …" e para sugerir reatribuir). */
  recordNudge(workId: string): void { this.memory.recordNudge(workId); this.bump(); }

  // ───────────────────────── Candidatos ─────────────────────────
  /** Reconstrói o candidato a partir da chave do fato. Devolve null quando o fato deixou de ser verdadeiro (descartado antes de tocar). */
  build(key: string): Candidate | null {
    const [type, id = '', extra = ''] = key.split('|'), now = this.now, m = this.memory;
    const mk = (cue: ContextCueId, factIds: string[], ttl = EVENT_TTL, action?: ActionRef, k = key): Candidate | null => {
      const c = CONTEXT_CATALOG[cue]; if (c.role !== 'both' && c.role !== (this.role === 'driver' ? 'driver' : 'admin')) return null;
      return { key: k, cue, factIds, priority: c.priority, ttlMs: ttl, at: now, action: action ?? this.routeOf(c.action) ?? ROUTES.work };
    };
    const job = this.jobsNow().find(j => String(j.id) === id);
    const mkp = (logical: string, factIds: string[], p: number | null, ttl = EVENT_TTL): Candidate | null => { const cue = this.playable(logical, p); return cue ? { ...(mk(cue, factIds, ttl) as Candidate), logical } : null; };
    if (type === 'bulletin') { const plan = this.bulletinCandidate(extra, true); const c = plan.status === 'ready' ? plan.candidate : null; return key.split('|')[3] === '2' ? (c?.next ?? null) : c; }
    if (type === 'd-made' && job && isRunning(job.status) && job.status !== 'awaiting_completion') {
      const p = progressPercentOf(job); if (p == null || p < Number(extra) || now - (m.data.lastMadeAt || 0) < MADE_GAP_MS) return null;
      if (Object.keys(m.data.pending).some(k => k.startsWith(`d-ms|${id}|`) || k.startsWith(`d-ready|${id}`))) return null;
      const lg = this.statusLogical(job); return lg && POSITIVE.has(lg) ? mkp('ctx_driver_progress_made', [`work:${id}`, `made:${id}:${extra}`], p, 60_000) : null;
    }
    if (type === 'd-offer') return job?.status === 'pending' ? mk('ctx_driver_offer', [`work:${id}`]) : null;
    if (type === 'd-started') return job && isRunning(job.status) && job.status !== 'pending' ? mk('ctx_driver_started', [`work:${id}`]) : null;
    if (type === 'd-cancelled') return job?.status === 'cancelled' ? mk('ctx_driver_cancelled', [`work:${id}`]) : null;
    if (type === 'd-due') return job && job.status !== 'completed' && job.status !== 'cancelled' && workTiming(job).dueMs === Number(extra) ? mk('ctx_driver_deadline_changed', [`work:${id}`, `due:${extra}`]) : null;
    if (type === 'd-ready') { const p = job ? progressPercentOf(job) : null; return job && p === 100 && job.status === 'awaiting_completion' ? mk('ctx_driver_ready_to_finish', [`work:${id}`]) : null; }
    if (type === 'd-ms' && job && isRunning(job.status)) {
      const p = progressPercentOf(job), wm = m.work(id), mile = Number(extra);
      if (p == null || p < mile || wm?.milestones.includes(mile)) return null;
      // Um salto de 20% para 80% fala só o marco de 75%: existe marco mais alto ainda não falado?
      if (MILESTONES.some(x => x > mile && p >= x && !wm?.milestones.includes(x) && m.data.pending[`d-ms|${id}|${x}`])) return null;
      const t = elapsedPercentOf(job, now);
      const cue: ContextCueId = mile === 25 ? 'ctx_driver_progress_25' : mile === 50 ? (t != null && t < 50 ? 'ctx_driver_half_time_available' : 'ctx_driver_progress_50')
        : mile === 75 ? 'ctx_driver_progress_75' : (t != null && t >= 75 ? 'ctx_driver_nearfinish_short_deadline' : 'ctx_driver_progress_90');
      return mk(cue, [`work:${id}`, `milestone:${id}:${mile}`]);
    }
    if (type === 'd-level' && job && isRunning(job.status)) { const lg = this.levelCue(job, now); return lg && lg === extra.split('|')[0] ? mkp(lg, [`work:${id}`, `level:${id}`], progressPercentOf(job), 120_000) : null; }
    if (type === 'd-resumed' && job && isRunning(job.status)) { const f = this.driverFacts(job); const cue = f ? selectDriver(f) : null; return cue === 'ctx_driver_progress_resumed' ? mkp(cue, [`work:${id}`, `resumed:${id}`], progressPercentOf(job)) : cue === 'ctx_driver_resumed_short_deadline' ? mk(cue, [`work:${id}`, `resumed:${id}`]) : null; }
    if (type === 'd-done' || type === 'a-done') {
      if (job?.status !== 'completed') return null;
      if (type === 'a-done') { const ok = completedOnTimeOf(job); return mk(ok === false ? 'ctx_admin_completed_late' : 'ctx_admin_completed_ontime', [`work:${id}`]); }
      const f = this.driverFacts(job), base = f ? selectDriver(f) : null;
      const ids = [`work:${id}`]; if (f?.payment) ids.push(`payment:${id}:${f.payment.state}`);
      if (f?.rankUpVerified) { const r = this.currentRank(); if (r) ids.push(`rank:${rankScopeKey(r.facts)}`); }
      // Resultado da operação em uma frase de incentivo (antes do prazo / no prazo / fora do prazo / sem prazo comparável);
      // as combinadas (pagamento do MESMO trabalho, subida comprovada no ranking) continuam quando confirmadas.
      const logical = base === 'ctx_driver_completed_ontime' ? (this.isEarly(job) ? 'ctx_driver_done_early' : 'ctx_driver_done_ontime')
        : base === 'ctx_driver_completed_late' ? 'ctx_driver_done_late' : base === 'ctx_driver_completed_no_deadline' ? 'ctx_driver_done_nodeadline'
        : base ?? 'ctx_driver_done_generic';
      return mkp(logical, ids, progressPercentOf(job));
    }
    if (type === 'rank') {
      const r = this.currentRank(); if (!r) return null;
      const sk = rankScopeKey(r.facts), [from, to] = extra.split('>').map(Number);
      if (sk !== id || r.facts.position !== to) return null;
      const prev = { ...r.facts, position: from, ranked: true } as RankFacts, cue = selectRanking(r.facts, prev, 'event');
      return cue ? mk(cue, [`rank:${sk}`]) : null;
    }
    if (type === 'a-state') {
      const f = this.businessFacts(false), cue = f ? selectBusiness(f) : null;
      return cue && cue === id && ATTENTION_ADMIN.has(cue) ? mk(cue, [`state:${extra}`], 120_000) : null;
    }
    const byId = (n: SourceName) => this.scoped(n, this.src[n]?.rows ?? []).find(r => String(r.id) === id);
    if (type === 'ach') { const row = byId('achievements'); return row && row.retroactive !== true ? mk('ctx_achievement_unlocked', [`achievement:${id}`], 120_000) : null; }
    if (type === 'a-oacc') return byId('offers')?.status === 'accepted' ? mk('ctx_admin_work_accepted', [`offer:${id}`]) : null;
    if (type === 'a-odec') {
      if (byId('offers')?.status !== 'declined') return null;
      const f = this.businessFacts(false), un = f?.unassignedDriverIds ?? [];
      return un.length ? mk('ctx_admin_declined_unassigned', [`offer:${id}`, ...un.map(u => `driver:${u}`)]) : mk('ctx_admin_work_declined', [`offer:${id}`]);
    }
    if (type === 'a-cand') return byId('candidates')?.status === 'pending' ? mk('ctx_rh_candidate_received', [`candidate:${id}`]) : null;
    if (type === 'a-memb+') return mk('ctx_rh_member_added', [`member:${id}`]);
    if (type === 'a-memb-') return mk('ctx_rh_member_left', [`member:${id}`]);
    const p = byId('partnerships');
    if (type === 'a-poffer') return p?.status === 'pending' ? mk('ctx_partner_offer_received', [`partnership:${id}`]) : null;
    if (type === 'a-pacc') return p && ['accepted', 'active', 'completed'].includes(p.status) ? mk('ctx_partner_offer_accepted', [`partnership:${id}`]) : null;
    if (type === 'a-pdec') return p?.status === 'declined' ? mk('ctx_partner_offer_declined', [`partnership:${id}`]) : null;
    if (type === 'a-pdone') return p?.status === 'completed' ? mk('ctx_partner_service_completed', [`partnership:${id}`]) : null;
    if (type === 'a-wcredit') return p?.payment?.status === 'settled' ? mk('ctx_wallet_credit_recorded', [`wallet:${id}`]) : null;
    if (type === 'a-wpaid') return p && ['paid', 'settled'].includes(p.payment?.status) ? mk('ctx_wallet_payment_recorded', [`wallet:${id}`]) : null;
    if (type === 'a-wadj') return p && Number(p.settlement?.finalCents) === Number(extra) ? mk('ctx_wallet_entry_adjusted', [`wallet:${id}`, `final:${extra}`]) : null;
    if (type === 'a-rpaid') { const r = byId('payments'); return r && ['paid', 'received'].includes(r.status) ? mk('ctx_wallet_payment_recorded', [`wallet:${id}`]) : null; }
    return null;
  }

  /** Reavalia tudo que está pendente e envia ao canal de voz o que ainda é verdadeiro e não foi falado. */
  evaluate(): Candidate[] {
    const m = this.memory, now = this.now, out: Candidate[] = [];
    for (const [key, fact] of m.livePending()) {
      if (m.wasCommunicated(key)) { m.dropPending(key); continue; }
      const c = this.build(key);
      if (!c) { if (now - fact.at > RESOLVED_TTL) m.dropPending(key); continue; } // resolvido ou desatualizado: nunca toca
      out.push({ ...c, at: fact.at });
    }
    // Mensagem combinada substitui só avisos dos MESMOS fatos (todos os fatos do aviso coberto estão no combinado).
    const kept = out.filter(a => !out.some(b => b !== a && (CONTEXT_CATALOG[b.cue].supersedes as readonly string[]).includes(a.cue) && a.factIds.every(f => b.factIds.includes(f))));
    kept.sort((a, b) => b.priority - a.priority || a.at - b.at);
    // Vários desbloqueios ao mesmo tempo (ex.: primeira viagem) viram UM aviso: os demais são registrados como comunicados, sem repetir a frase.
    for (const extra of kept.filter(k => k.cue === 'ctx_achievement_unlocked').slice(1)) { m.markCommunicated(extra.key); kept.splice(kept.indexOf(extra), 1); }
    for (const c of kept) {
      const last = this.dispatched.get(c.key);
      if (last && now - last < c.ttlMs) continue;
      if (!this.allows(c)) { m.dropPending(c.key); continue; }
      this.dispatched.set(c.key, now); this.deps.dispatch(c);
    }
    return kept;
  }

  // ───────────────────────── Boletim de abertura ─────────────────────────
  /**
   * Boletim falado uma vez por abertura do app (a sessão é a do canal de voz: 30 min sem atividade = nova abertura).
   * Motorista: o ESTADO do trabalho em andamento, em uma frase qualitativa. Empresário: situação da empresa + UMA ação prioritária.
   * 'wait' = ainda faltam fontes (tenta de novo); 'skip' = não há nada verdadeiro a dizer.
   */
  bulletinCandidate(sessionId: string, waited: boolean): BulletinResult {
    const key = `bulletin|${this.role}|${sessionId}`, now = this.now;
    const make = (first: ContextCueId, second: ContextCueId | null, factIds: string[], action: ActionRef, logical?: string): BulletinResult => {
      const one = (cue: ContextCueId, k: string): Candidate => ({ key: k, cue, factIds, priority: CONTEXT_CATALOG[cue].priority, ttlMs: 120_000, at: now, action, logical });
      const c = one(first, key); if (second) c.next = one(second, `${key}|2`);
      return { status: 'ready', candidate: c };
    };
    if (!this.src.jobs?.loaded) return { status: 'wait' };
    if (this.role === 'driver') {
      if (!this.synchronized()) return { status: 'wait' };
      const job = this.currentJob(); if (!job) return { status: 'skip' };
      const lg = this.statusLogical(job); if (!lg) return { status: 'skip' };
      const cue = this.playable(lg, progressPercentOf(job)); return cue ? make(cue, null, [`work:${job.id}`], ROUTES.work, lg) : { status: 'skip' };
    }
    const f = this.businessFacts(false); if (!f) return { status: 'wait' };
    const loaded = (n: SourceName) => Boolean(this.src[n]?.loaded);
    const missing = (['members', 'candidates', 'partnerships', 'payments'] as SourceName[]).filter(n => !loaded(n));
    // Ordem de prioridade das ações do empresário.
    const items: { cue: string; ids?: string[]; needs?: SourceName; route: ActionRef }[] = [
      { cue: 'ctx_admin_next_finish', ids: f.readyToFinishWorkIds, route: ROUTES.ops }, { cue: 'ctx_admin_next_overdue', ids: f.overdueWorkIds, route: ROUTES.ops },
      { cue: 'ctx_admin_next_short', ids: f.shortLowProgressWorkIds, route: ROUTES.ops },
      { cue: 'ctx_admin_next_stalled', ids: f.stalledWorkIds, route: ROUTES.ops }, { cue: 'ctx_admin_next_waiting', ids: f.waitingStartWorkIds, route: ROUTES.ops },
      { cue: 'ctx_admin_next_assign', ids: f.unassignedDriverIds, needs: 'members', route: ROUTES.team },
      { cue: 'ctx_admin_next_proposals', ids: f.pendingPartnerOfferIds, needs: 'partnerships', route: ROUTES.partners },
      { cue: 'ctx_admin_next_candidates', ids: f.pendingCandidateIds, needs: 'candidates', route: ROUTES.hr },
      { cue: 'ctx_admin_next_risk', ids: f.riskWorkIds, route: ROUTES.ops },
      { cue: 'ctx_admin_next_payments', ids: f.payableEntryIds, needs: 'payments', route: ROUTES.wallet }];
    const idx = items.findIndex(i => Array.isArray(i.ids) && i.ids.length > 0);
    if (idx < 0) {
      // "Em ordem" só com TODAS as fontes carregadas e nada encontrado; fonte ainda carregando nunca vira "sem pendências".
      if (missing.length) return waited ? { status: 'skip' } : { status: 'wait' };
      if ((f.hiddenByPreference ?? 0) > 0) return { status: 'skip' }; // há itens silenciados pela pessoa: dizer "em ordem" seria falso
      const ok = this.playable('ctx_admin_status_ok', null); return ok ? make(ok, null, ['company:ok'], ROUTES.ops, 'ctx_admin_status_ok') : { status: 'skip' };
    }
    // Uma fonte de maior prioridade ainda carregando poderia trazer uma ação mais importante: espera um pouco.
    if (!waited && items.slice(0, idx).some(i => i.needs && missing.includes(i.needs))) return { status: 'wait' };
    const top = items[idx], action = this.playable(top.cue, null), opener = this.playable('ctx_admin_status_attention', null);
    const route: ActionRef = top.ids?.length ? { path: top.route.path, state: { ...(top.route.state ?? {}), filterIds: top.ids.slice(0, 20) } } : top.route;
    const ids = (top.ids ?? []).map(x => `${top.cue}:${x}`);
    // Direto ao ponto: em vez de "há pontos de atenção, veja o que precisa de ação", o boletim diz O QUE fazer e ONDE (as duas ações mais importantes).
    const spoken = items.filter(i => Array.isArray(i.ids) && i.ids.length > 0).slice(0, 2).map(i => ({ item: i, cue: this.playable((i.ids!.length >= 2 ? DIRECTIVE[i.cue]?.many : null) ?? DIRECTIVE[i.cue]?.one ?? '', null) }))
      .filter((x): x is { item: typeof items[number]; cue: ContextCueId } => x.cue != null);
    if (spoken.length) return make(spoken[0].cue, spoken[1]?.cue ?? null, spoken.flatMap(x => (x.item.ids ?? []).map(id => `${x.item.cue}:${id}`)), route, 'ctx_admin_do');
    if (opener && action) return make(opener, action, ids, route, 'ctx_admin_status_attention');
    const only = action ?? opener; return only ? make(only, null, ids, route, 'ctx_admin_status_attention') : { status: 'skip' };
  }

  /** O áudio realmente começou: só agora o fato conta como comunicado. */
  onStarted(c: Candidate): void {
    const m = this.memory;
    m.markCommunicated(c.key);
    const [type, id = '', extra = ''] = c.key.split('|');
    if (type === 'd-ms') { const wm = m.work(id), mile = Number(extra); m.setWork(id, { milestones: [...new Set([...(wm?.milestones ?? []), ...MILESTONES.filter(x => x <= mile)])] }); for (const x of MILESTONES) if (x <= mile) m.dropPending(`d-ms|${id}|${x}`); }
    // A próxima variação só avança quando uma tocou DE FATO.
    const group = CONTEXT_CATALOG[c.cue].group; if (group) m.advanceRotation(group);
    if (type === 'd-made') m.data.lastMadeAt = this.now;
    if (type === 'd-level') { m.setWork(id, { level: extra, ...(extra.includes('stalled') ? { stalledAnnouncedAt: this.now, resumedPercent: null } : {}) }); }
    if (type === 'bulletin' && c.logical && this.role === 'driver') {
      // O boletim já disse o estado atual: ele não é repetido como "mudança de estado" logo depois.
      const wid = c.factIds.find(f => f.startsWith('work:'))?.slice(5);
      if (wid && LEVEL_CUES.has(c.logical)) m.setWork(wid, { level: c.logical, ...(c.logical.includes('stalled') ? { stalledAnnouncedAt: this.now, resumedPercent: null } : {}) });
    }
    if (type === 'd-resumed') m.setWork(id, { level: '', resumedPercent: null });
    if (type === 'a-state') { this.lastStateAt = this.now; this.lastStateKey = c.key; for (const w of c.factIds) void w; const f = this.businessFacts(false); if (f) m.data.alertedWorkIds = [...new Set([...m.data.alertedWorkIds, ...(f.currentAlertWorkIds ?? [])])]; }
    // Combinada comunicada: os avisos individuais dos MESMOS fatos deixam de ser pendentes (não tocam depois).
    const sup = CONTEXT_CATALOG[c.cue].supersedes as readonly string[];
    if (sup.length) for (const [key] of m.livePending()) {
      if (key === c.key) continue; const o = this.build(key);
      if (o && sup.includes(o.cue) && o.factIds.every(f => c.factIds.includes(f))) m.markCommunicated(key);
    }
    m.save();
  }
  /** Registra fatos de memória adicionais: ranking comunicado e referência de consulta. */
  stampConsult(): void {
    const jobs = this.jobsNow(), m = this.memory;
    if (!this.src.jobs?.loaded) return;
    const progress: Record<string, number> = {};
    for (const j of jobs) { const p = progressPercentOf(j); if (p != null) progress[String(j.id)] = p; }
    const parts = this.src.partnerships?.loaded ? this.scoped('partnerships', this.src.partnerships.rows) : [];
    m.setConsult({ at: this.now, completedWorkIds: jobs.filter(j => j.status === 'completed').map(j => String(j.id)), progress,
      partnerOfferIds: parts.filter(p => p.status === 'pending' && p.executorCompanyId === this.scope.companyId).map(p => String(p.id)),
      candidateIds: this.scoped('candidates', this.src.candidates?.rows ?? []).filter(r => r.status === 'pending').map(r => String(r.id)),
      memberIds: this.scoped('members', this.src.members?.rows ?? []).map(r => String(r.userId || r.id)) });
  }

  // ───────────────────────── As três consultas (briefing) ─────────────────────────
  /** Entrada das consultas: SÓ dados já carregados (nenhuma leitura nova). `events` = diário durável já buscado (se houver). */
  briefInput(extra: { events?: JournalEvent[]; eventsLoaded?: boolean; coverageSinceMs?: number | null } = {}): BriefInput {
    const m = this.memory, loaded = Boolean(this.src.jobs?.loaded), jobs = this.jobsNow();
    const rows = (n: SourceName) => this.src[n]?.loaded ? this.scoped(n, this.src[n]!.rows) : null;
    const snap = m.data.consult;
    // O diário vem do servidor e também dos registros já carregados (trabalho criado e concluído na ausência aparece mesmo sem diário).
    const events = mergeEvents(extra.events ?? [], eventsFromRows(jobs));
    return { role: this.role, uid: this.uid, companyId: this.scope.companyId, now: this.now, jobsLoaded: loaded, synchronized: this.synchronized(), online: this.deps.online(), jobs,
      situation: this.situation(), events, eventsLoaded: extra.eventsLoaded ?? false, coverageSinceMs: extra.coverageSinceMs ?? null, referenceAt: m.reference(), presented: m.presentedIds(), registry: m.registry(),
      name: id => this.deps.name?.(id) || '', pendingSync: id => this.deps.pendingSync(id), members: rows('members'), candidates: rows('candidates'), partnerships: rows('partnerships'),
      snapshot: snap ? { candidateIds: snap.candidateIds, partnerOfferIds: snap.partnerOfferIds, memberIds: snap.memberIds } : null };
  }
  /** Atualiza o ciclo das pendências (ativa/resolvida/substituída) com a situação atual. Só conclui resolução com dados confirmados. */
  reconcile(): void {
    if (!this.src.jobs?.loaded) return;
    const input = this.briefInput();
    // Adiar um aviso muda só o aviso: o cartão adiado continua sendo uma pendência ATIVA (não pode virar "resolvida").
    const cards = input.situation.status === 'ok' ? [...input.situation.cards, ...input.situation.snoozed.flatMap(s => s.card ? [s.card] : [])] : null;
    const loaded = (n: SourceName) => Boolean(this.src[n]?.loaded);
    const changes = reconcilePendings(this.memory.registry(), { cards, jobs: input.jobs, loaded: input.jobsLoaded, synchronized: input.synchronized, now: this.now,
      sources: { candidate: loaded('candidates'), proposal: loaded('partnerships'), payment: loaded('partnerships') || loaded('payments'), unassigned: loaded('members') } });
    if (changes.length) { this.memory.putRegistry(changes); this.bump(); }
  }
  briefing(kind: BriefKind, extra: { events?: JournalEvent[]; eventsLoaded?: boolean; coverageSinceMs?: number | null } = {}): Briefing { this.reconcile(); return buildBriefing(kind, this.briefInput(extra)); }
  /** Dicas aplicáveis agora (as dispensadas ficam fora). */
  tips(): Tip[] { return buildTips(this.briefInput()).filter(t => !this.memory.tipHidden(t.id, t.permanent ? null : TIP_COOLDOWN_MS)); }
  dismissTip(id: string): void { this.memory.dismissTip(id); this.bump(); }
  /** A mesma consulta, já no formato da tela (resumo + principal + secundárias + mais). */
  overview(kind: BriefKind, extra: { events?: JournalEvent[]; eventsLoaded?: boolean; coverageSinceMs?: number | null } = {}): Overview { this.reconcile(); return buildOverview(kind, this.briefInput(extra)); }
  /** Primeiro acesso: cria a referência (sem inventar acontecimentos). Só numa consulta pedida. */
  ensureReference(): boolean { if (this.memory.reference() != null || !this.src.jobs?.loaded) return false; this.memory.setReference(this.now); this.stampConsult(); return true; }
  /** Marca como apresentados SÓ os itens mostrados; a referência só avança quando nada ficou sem apresentar. */
  commitHappened(shownIds: string[], remaining: number): void {
    this.memory.markPresented(shownIds);
    if (remaining === 0 && this.src.jobs?.loaded) { this.memory.setReference(this.now); this.stampConsult(); }
    this.bump();
  }

  // ───────────────────────── Resumos solicitados ─────────────────────────
  /** `stamp`: só a consulta pedida pelo usuário atualiza a referência de "desde sua última consulta"; a revalidação antes de tocar não. */
  summary(kind: SummaryKind, maxItems = 3, maxSeconds = 25, voice: 'male' | 'female' = 'male', stamp = true): Summary {
    const empty = (status: Summary['status'], note?: string): Summary => ({ kind, status, items: [], note, totalSeconds: 0 });
    const item = (cue: ContextCueId, factIds: string[], title: string, details: string[], action?: ActionRef): SummaryItem =>
      ({ cue, factIds, title, details, action: action ?? this.routeOf(CONTEXT_CATALOG[cue].action) ?? ROUTES.work, seconds: CONTEXT_CATALOG[cue].seconds[voice] });
    const fit = (items: SummaryItem[]): Summary => {
      const chosen: SummaryItem[] = []; let total = 0;
      for (const it of items) { if (chosen.length >= maxItems || total + it.seconds > maxSeconds) break; chosen.push(it); total += it.seconds; }
      return { kind, status: chosen.length ? 'ok' : 'empty', items: chosen, totalSeconds: Math.round(total * 10) / 10 };
    };
    const isDriver = this.role === 'driver';
    if (kind === 'ranking') {
      if (!this.src.ranking?.loaded) return empty('loading', 'Abra o Ranking para carregar a posição oficial.');
      const r = this.currentRank();
      if (!r) return empty('unavailable', 'A posição ainda não está confirmada neste período e simulador.');
      const cue = selectRanking(r.facts, null, 'summary'); if (!cue) return empty('unavailable');
      const rows: string[] = [`Posição ${r.facts.position}${r.obs.total ? ` de ${r.obs.total}` : ''}`, `Período: ${r.obs.periodLabel ?? r.facts.periodId}`, `Ranking: ${r.obs.typeLabel ?? r.facts.rankingType}`];
      return fit([item(cue, [`rank:${rankScopeKey(r.facts)}`], isDriver ? 'Seu ranking' : 'Ranking da empresa', rows, ROUTES.ranking)]);
    }
    if (!this.src.jobs?.loaded) return empty('loading', 'Os trabalhos ainda estão carregando.');
    if (kind === 'work' || (kind === 'attention' && isDriver)) {
      if (!isDriver) return empty('unavailable');
      const job = this.currentJob() ?? (kind === 'work' ? this.latestRecentCompleted() : null);
      if (!job) return empty('empty', kind === 'work' ? 'Você não tem trabalho em andamento.' : undefined);
      const f = this.driverFacts(job), cue = f ? selectDriver(f) : null;
      if (!cue) return empty('unavailable', 'O progresso deste trabalho ainda não está confirmado.');
      if (kind === 'attention' && !LEVEL_CUES.has(cue) && cue !== 'ctx_driver_ready_to_finish') return empty('empty');
      const { dueMs } = workTiming(job), p = progressPercentOf(job);
      return fit([item(cue, [`work:${job.id}`], String(job.contractName || job.name || 'Trabalho atual'),
        [`Progresso ${pct(p)}`, dueMs ? (f?.deadlinePassed ? 'Prazo vencido' : `Prazo: ${day(dueMs)}`) : 'Prazo não definido', ...(f?.payment ? [`Pagamento: ${f.payment.state === 'pending' ? 'pendente' : 'registrado como pago'}`] : [])], ROUTES.work)]);
    }
    // Empresa: monta até três informações distintas, removendo o que cada frase já cobre.
    if (!isDriver) {
      const f = this.businessFacts(true); if (!f) return empty('loading');
      const items: SummaryItem[] = [], work = { ...f };
      for (let n = 0; n < 6 && items.length < maxItems; n++) {
        const cue = selectBusiness(work); if (!cue) break;
        if (kind === 'attention' && !ATTENTION_ADMIN.has(cue) && !['ctx_wallet_payable_pending', 'ctx_partner_offer_pending', 'ctx_rh_candidates_pending', 'ctx_admin_drivers_without_work', 'ctx_admin_previous_risks_resolved'].includes(cue)) { for (const k of COVERS[cue] ?? []) (work as any)[k] = Array.isArray((work as any)[k]) ? [] : undefined; continue; }
        const ids = (COVERS[cue] ?? []).flatMap(k => { const v = (f as any)[k]; return Array.isArray(v) ? v.map((x: string) => `${String(k).replace(/Ids?$/, '')}:${x}`) : []; });
        items.push(item(cue, ids, CONTEXT_CATALOG[cue].category.split(' ')[0] === 'Empresário' ? 'Empresa' : CONTEXT_CATALOG[cue].category, this.detailsFor(cue, f), this.actionFor(cue, f)));
        for (const k of COVERS[cue] ?? []) (work as any)[k] = Array.isArray((work as any)[k]) ? [] : (k === 'activeWorkCount' ? undefined : (work as any)[k]);
        if (cue === 'ctx_admin_no_active_work') work.explicitSummary = false;
        work.deltaReferenceValid = work.deltaReferenceValid && cue !== 'ctx_admin_since_completed_partner' && cue !== 'ctx_admin_since_progress_short';
      }
      if (kind === 'company') { const r = this.currentRank(); if (r && items.length < maxItems) { const c = selectRanking(r.facts, null, 'summary'); if (c) items.push(item(c, [`rank:${rankScopeKey(r.facts)}`], 'Ranking da empresa', [`Posição ${r.facts.position}`], ROUTES.ranking)); } }
      const s = fit(items); if (s.status === 'ok' && stamp && f.deltaReferenceValid !== undefined) this.stampConsult();
      else if (s.status === 'empty' && !items.length) return { ...s, note: 'Nenhuma pendência comprovada nas fontes carregadas.' };
      return s;
    }
    return empty('unavailable');
  }
  private latestRecentCompleted(): Row | null { const j = this.latestCompleted(); return j && this.now - (toMs(j.completedAt) ?? 0) <= 24 * 3_600_000 ? j : null; }
  private actionFor(cue: ContextCueId, f: BusinessFacts): ActionRef {
    const ids = (COVERS[cue] ?? []).flatMap(k => { const v = (f as any)[k]; return Array.isArray(v) ? v : []; });
    const base = this.routeOf(CONTEXT_CATALOG[cue].action) ?? ROUTES.ops;
    return ids.length ? { path: base.path, state: { ...(base.state ?? {}), filterIds: ids.slice(0, 20) } } : base;
  }
  private detailsFor(cue: ContextCueId, f: BusinessFacts): string[] {
    const cnt = (k: keyof BusinessFacts) => { const v = f[k]; return Array.isArray(v) ? v.length : 0; };
    const names = (ids: string[] | undefined) => (ids ?? []).slice(0, 3).map(id => { const j = this.jobsNow().find(x => String(x.id) === id); return String(j?.contractName || j?.name || `Trabalho ${id.slice(0, 6)}`); }).join(', ');
    switch (cue) {
      case 'ctx_admin_work_overdue': return [`${cnt('overdueWorkIds')} trabalho(s) vencido(s)`, names(f.overdueWorkIds)];
      case 'ctx_admin_short_low_progress': return [`${cnt('shortLowProgressWorkIds')} trabalho(s) com prazo curto e pouco avanço`, names(f.shortLowProgressWorkIds)];
      case 'ctx_admin_ready_to_finish': return [`${cnt('readyToFinishWorkIds')} aguardando finalização`, names(f.readyToFinishWorkIds)];
      case 'ctx_admin_work_stalled': return [`${cnt('stalledWorkIds')} sem avanço registrado`, names(f.stalledWorkIds)];
      case 'ctx_admin_drivers_without_work': return [`${cnt('unassignedDriverIds')} motorista(s) sem designação`];
      case 'ctx_rh_candidates_pending': return [`${cnt('pendingCandidateIds')} candidatura(s) aguardando análise`];
      case 'ctx_partner_offer_pending': return [`${cnt('pendingPartnerOfferIds')} proposta(s) aguardando resposta`];
      case 'ctx_wallet_payable_pending': return [`${cnt('payableEntryIds')} pagamento(s) pendente(s)`];
      case 'ctx_admin_majority_final': return [`${f.finalPhaseWorkCount} de ${f.activeWorkCount} trabalhos com 75% ou mais`];
      case 'ctx_admin_no_active_work': return ['Nenhum trabalho em andamento'];
      default: return [CONTEXT_CATALOG[cue].text];
    }
  }
}
