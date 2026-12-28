/**
 * Runtime do assistente contextual: único ponto que liga o motor (fatos/memória) ao canal de voz do app.
 * - Recebe as fontes já carregadas (nada de consultas novas) e entrega candidatos ao controlador, que revalida antes de tocar.
 * - Mantém o que a interface mostra: detalhes da última consulta e do último aviso automático.
 * - Troca de conta/papel/empresa/simulador descarta o motor, a memória em uso e a fala em andamento.
 */
import { voiceAssistant } from '../voiceAssistant';
import type { VoiceAssistantController } from '../voiceAssistantCore';
import { CONTEXT_CATALOG, type ContextCueId } from './contextCatalog';
import { ContextualAssistant, type ActionRef, type Candidate, type SourceName, type SourcePayload, type Summary, type SummaryKind } from './engine';
import { AssistantMemory, type MemoryScope } from './memory';
import type { VoiceCategory } from './categories';
import type { Digest, Situation, SituationCard } from './situation';
import { cardActionsOf } from './cardActions';
import type { BriefItem, BriefKind, Briefing, Revalidation } from './briefing';
import { FIRST_USE_NOTE, revalidateAction } from './briefing';
import type { JournalEvent } from './journal';
import type { Tip } from './tips';
import { shownItems, allItems, MANY_CUE, GROUP_ITEM_IDS, type Overview, type OverviewItem } from './overview';

type StoragePort = Pick<Storage, 'getItem' | 'setItem'>;
/** Continuidade entre aparelhos: leitura e gravação da parte durável da memória (injetadas para o runtime não depender do Firebase). */
export type MemorySyncPort = { pull: (memory: AssistantMemory) => Promise<boolean>; push: (memory: AssistantMemory) => Promise<boolean> };
/** Aviso de uma frase aprovada que ainda não tem gravação: aparece só como texto (a tela decide como mostrar). Nunca é falado por outra voz. */
export type TextNotice = { cue: string; key: string; text: string; action: ActionRef };
export type RuntimeDeps = { online?: () => boolean; pendingSync?: (jobId: string) => number; storage?: () => StoragePort | null; now?: () => number; hasAudio?: (id: ContextCueId) => boolean; sync?: MemorySyncPort | null; sameSimulator?: (rowSimulator: string) => boolean;
  textNotice?: ((notice: TextNotice) => void) | null };
/** Frases que SEMPRE aparecem também na tela e, sem gravação, viram aviso de texto em vez de ficarem mudas (as demais seguem a regra de reserva do motor). */
export const TEXT_NOTICE_WITHOUT_AUDIO: ReadonlySet<string> = new Set(['ctx_achievement_unlocked']);
const PUSH_DELAY_MS = 4_000;
export type LastNotice = { cue: string; text: string; at: number; action: ActionRef };
export type RuntimeSnapshot = { version: number; active: boolean; summaries: Partial<Record<SummaryKind, Summary>>; lastNotice: LastNotice | null; lastRequest: { kind: SummaryKind; at: number; result: 'started' | 'busy' | 'disabled' | 'paused' | 'stale' | 'empty' | 'unavailable' | 'loading' } | null };

/** Falas originais cuja informação passou a ser coberta por uma frase contextual (fonte necessária para ela existir). */
export const LEGACY_COVERED: Readonly<Record<string, SourceName>> = {
  event_new_job: 'jobs', event_job_started: 'jobs', event_job_cancelled: 'jobs', event_half_done: 'jobs', event_last_trip: 'jobs',
  event_deadline_near: 'jobs', event_deadline_goal_risk: 'jobs', event_deadline_passed: 'jobs', event_job_completed: 'jobs',
  admin_late: 'jobs', admin_driver_completed: 'jobs', admin_job_declined: 'offers', admin_payment_received: 'partnerships',
  admin_new_candidate: 'candidates', admin_partnership_offer: 'partnerships',
};
/** Confirmações essenciais do Modo Pro e demais falas originais que NUNCA são substituídas ou filtradas. */
export const PRO_ESSENTIAL_CUES: readonly string[] = ['event_pro_ready', 'event_trip_detected', 'event_trip_saved', 'event_trip_saved_b', 'event_trip_saved_c', 'event_pause_needed', 'event_trip_failed', 'event_offline', 'event_back_online'];

/** Exportada para os testes montarem um runtime com controlador e relógio simulados. */
export class AssistantRuntime {
  private engine: ContextualAssistant | null = null;
  /** Boletim por abertura: contexto informado pela interface (rota elegível e id da sessão) e controle do que já foi tentado. */
  private bulletinCtx: { eligible: boolean; sessionId: string } = { eligible: false, sessionId: '' };
  private bulletinTried = new Set<string>(); private bulletinSince = new Map<string, number>(); private bulletinTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<() => void>();
  /** Nomes curtos já carregados pelo app (motoristas). Só para a tela: o áudio nunca fala nomes. */
  private directory = new Map<string, string>(); private directorySignature = '';
  /** Diário durável já buscado (servidor) para o contexto atual, e quando. */
  private journal: { events: JournalEvent[]; loaded: boolean; coverageSinceMs: number | null; loadedAt: number } = { events: [], loaded: false, coverageSinceMs: null, loadedAt: 0 };
  private firstUse = new WeakSet<AssistantMemory>();
  private pushTimer: ReturnType<typeof setTimeout> | null = null; private syncing = false;
  private snap: RuntimeSnapshot = { version: 0, active: false, summaries: {}, lastNotice: null, lastRequest: null };
  private deps: RuntimeDeps & Required<Omit<RuntimeDeps, 'hasAudio' | 'textNotice' | 'sameSimulator'>> = { online: () => typeof navigator === 'undefined' || navigator.onLine !== false, pendingSync: () => 0,
    storage: () => { try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; } }, now: Date.now, sync: null };

  constructor(private readonly voice: Pick<VoiceAssistantController, 'setLegacyFilter' | 'getSnapshot' | 'contextual' | 'speakSummary' | 'stop'> = voiceAssistant) { this.voice.setLegacyFilter(cue => this.covers(cue)); }
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getSnapshot = (): RuntimeSnapshot => this.snap;
  private publish(patch: Partial<RuntimeSnapshot> = {}) { this.snap = { ...this.snap, ...patch, version: this.snap.version + 1, active: this.engine !== null }; this.listeners.forEach(fn => fn()); }

  configure(scope: MemoryScope | null, deps: RuntimeDeps = {}): void {
    this.deps = { ...this.deps, ...deps };
    const same = this.engine && scope && JSON.stringify([this.engine.scope.accountId, this.engine.scope.role, this.engine.scope.companyId, this.engine.scope.simulatorKey]) === JSON.stringify([scope.accountId, scope.role, scope.companyId, scope.simulatorKey]);
    if (same) return;
    // Outro contexto: o motor anterior e tudo que ele tinha na fila deixam de existir (o controlador também limpa a fala/fila).
    this.engine = null; this.bulletinTried.clear(); this.bulletinSince.clear();
    this.journal = { events: [], loaded: false, coverageSinceMs: null, loadedAt: 0 };
    if (this.pushTimer) { clearTimeout(this.pushTimer); this.pushTimer = null; }
    if (this.bulletinTimer) { clearTimeout(this.bulletinTimer); this.bulletinTimer = null; }
    if (scope && scope.accountId && scope.companyId) {
      const memory = new AssistantMemory(scope, this.deps.storage, this.deps.now);
      this.engine = new ContextualAssistant(scope, memory, { now: this.deps.now, online: this.deps.online, pendingSync: id => this.deps.pendingSync(id), hasAudio: this.deps.hasAudio,
        dispatch: c => this.dispatch(c), changed: () => this.publish(), sameSimulator: value => this.deps.sameSimulator?.(value) === true, categories: () => this.voice.getSnapshot().settings.categories, name: id => this.directory.get(id) ?? '' });
    }
    this.snap = { version: this.snap.version, active: false, summaries: {}, lastNotice: null, lastRequest: null };
    this.publish();
    if (this.engine) this.attachSync();
  }
  /** Liga a memória à sincronização: puxa a cópia dos outros aparelhos uma vez e agenda o envio depois de cada gravação. */
  private attachSync(): void {
    const engine = this.engine, sync = this.deps.sync; if (!engine || !sync) return;
    const memory = engine.memory;
    memory.onSave = () => { if (this.syncing || this.pushTimer) return; this.pushTimer = setTimeout(() => { this.pushTimer = null; if (this.engine?.memory === memory && this.deps.online()) { this.syncing = true; void sync.push(memory).finally(() => { this.syncing = false; this.publish(); }); } }, PUSH_DELAY_MS); };
    void this.pullMemory();
  }
  /** Puxa a memória de outros aparelhos (também chamado ao abrir a página do assistente). Falha nunca atrapalha. */
  async pullMemory(): Promise<void> {
    const engine = this.engine, sync = this.deps.sync; if (!engine || !sync || !this.deps.online()) return;
    const memory = engine.memory; this.syncing = true;
    try { if (await sync.pull(memory) && this.engine?.memory === memory) this.publish(); } catch { /* continua com a cópia local */ } finally { this.syncing = false; }
  }
  /** O diário durável buscado pela interface (servidor). Só vale para o contexto atual. */
  setJournal(events: JournalEvent[], coverageSinceMs: number | null): void { this.journal = { events, loaded: true, coverageSinceMs, loadedAt: this.deps.now() }; this.publish(); }
  journalLoaded(): boolean { return this.journal.loaded; }
  /** Referência do "O que aconteceu?" (null = primeiro acesso). */
  reference(): number | null { return this.engine?.memory.reference() ?? null; }
  scope(): MemoryScope | null { return this.engine?.scope ?? null; }
  /** A interface informa os nomes já carregados (id → nome curto). Só republica quando algo mudou. */
  setDirectory(entries: Iterable<[string, string]>): void {
    const next = new Map<string, string>(); for (const [id, name] of entries) if (id && name) next.set(id, name);
    const signature = [...next].map(([id, name]) => `${id}=${name}`).sort().join('|');
    if (signature === this.directorySignature) return;
    this.directory = next; this.directorySignature = signature; this.publish();
  }
  /** Cartões específicos da tela "Situação agora" (sem áudio). */
  situation(): Situation | null { return this.engine?.situation() ?? null; }
  digest(period: 'day' | 'week'): Digest | null { return this.engine?.digest(period) ?? null; }
  /** "Já estou ciente" (24 h) e "lembrar mais tarde" (1 h). */
  acknowledge(category: VoiceCategory, entityId: string): void { this.engine?.snooze(category, entityId, 24 * 3_600_000); }
  remindLater(category: VoiceCategory, entityId: string): void { this.engine?.snooze(category, entityId, 3_600_000); }
  restore(category: VoiceCategory, entityId: string): void { this.engine?.unsnooze(category, entityId); }
  /** Adiar com sentido para o tipo do cartão (ex.: "até avançar" nos trabalhos). */
  snoozeCard(card: SituationCard): void {
    const engine = this.engine; if (!engine || !card.category) return;
    const spec = cardActionsOf(card, engine.scope.role === 'admin' ? 'admin' : 'driver').snooze; if (!spec) return;
    if (spec.mode === 'progress') engine.snoozeUntilProgress(card.category, card.entityId, spec.ms); else engine.snooze(card.category, card.entityId, spec.ms);
  }
  /** Uma cobrança foi enviada ao motorista sobre este trabalho. */
  recordNudge(workId: string): void { this.engine?.recordNudge(workId); }
  /** Quando o motorista foi cobrado por este trabalho pela última vez (null = nunca). */
  nudgedAt(workId: string): number | null { return this.engine?.memory.nudge(workId)?.at ?? null; }
  ingest(name: SourceName, payload: SourcePayload): void { this.engine?.ingest(name, payload); this.maybeBulletin(); }
  tick(): void { this.engine?.tick(); this.maybeBulletin(); }
  /** A interface diz se a pessoa está na área do boletim (Central do empresário / painel do motorista) e qual é a abertura atual. */
  setBulletinContext(eligible: boolean, sessionId: string): void {
    const changed = this.bulletinCtx.eligible !== eligible || this.bulletinCtx.sessionId !== sessionId;
    this.bulletinCtx = { eligible, sessionId }; if (changed) this.maybeBulletin();
  }
  /** Fala o boletim UMA vez por abertura. Faltando fontes, espera um pouco; se ainda faltar, só fala o que for verdadeiro com o que existe. */
  private maybeBulletin(): void {
    const engine = this.engine, { eligible, sessionId } = this.bulletinCtx;
    if (!engine || !eligible || !sessionId) return;
    const key = `bulletin|${engine.scope.role}|${sessionId}`;
    if (this.bulletinTried.has(key) || engine.memory.wasCommunicated(key)) return;
    const now = this.deps.now(), since = this.bulletinSince.get(key) ?? now; this.bulletinSince.set(key, since);
    const waited = now - since >= 8_000, result = engine.bulletinCandidate(sessionId, waited);
    if (result.status === 'wait') { if (!this.bulletinTimer) this.bulletinTimer = setTimeout(() => { this.bulletinTimer = null; this.maybeBulletin(); }, 8_500); return; }
    this.bulletinTried.add(key);
    if (result.status === 'ready') this.dispatch(result.candidate, true);
  }
  /** Há acompanhamento contextual ativo para a fala original? (só então a original é descartada). */
  covers(cue: string): boolean {
    const source = LEGACY_COVERED[cue];
    if (!source || !this.engine || !this.voice.getSnapshot().settings.context) return false;
    return this.engine.isBaselined(source);
  }

  private dispatch(c: Candidate, bulletin = false): void {
    const engine = this.engine; if (!engine) return;
    const playable = this.deps.hasAudio ? this.deps.hasAudio(c.cue as ContextCueId) : CONTEXT_CATALOG[c.cue].audio;
    if (!playable && TEXT_NOTICE_WITHOUT_AUDIO.has(c.cue)) {
      // Sem gravação: o aviso aparece como texto e conta como comunicado (não repete). A voz só fala quando o MP3 existir.
      // Assistente ou acompanhamento desligado: nada aparece (e nada é marcado, para o aviso vencer sozinho em vez de surgir depois).
      const settings = this.voice.getSnapshot().settings; if (!settings.enabled || settings.context === false) return;
      const text = CONTEXT_CATALOG[c.cue].text;
      engine.onStarted(c);
      this.publish({ lastNotice: { cue: c.cue, text, at: this.deps.now(), action: c.action } });
      this.deps.textNotice?.({ cue: c.cue, key: c.key, text, action: c.action });
      return;
    }
    // Marco de progresso (25/50/75/100%) e conclusão: mesma chave de repetição do Modo Pro nativo, para falar uma vez só.
    const milestoneOf = (key: string): { jobId: string; percent: number } | undefined => {
      const [type, id = '', extra = ''] = key.split('|');
      if (type === 'd-ms' && id && Number(extra) > 0) return { jobId: id, percent: Number(extra) };
      if ((type === 'd-ready' || type === 'd-done') && id) return { jobId: id, percent: 100 };
      return undefined;
    };
    const part = (x: Candidate) => ({ cue: x.cue, key: x.key, ttlMs: x.ttlMs, noGap: bulletin, milestone: milestoneOf(x.key),
      onStart: () => { engine.onStarted(x); this.publish({ lastNotice: { cue: x.cue, text: CONTEXT_CATALOG[x.cue].text, at: this.deps.now(), action: x.action } });
        if (TEXT_NOTICE_WITHOUT_AUDIO.has(x.cue)) this.deps.textNotice?.({ cue: x.cue, key: x.key, text: CONTEXT_CATALOG[x.cue].text, action: x.action }); },
      revalidate: () => engine.build(x.key)?.cue === x.cue });
    const ok = this.voice.contextual({ ...part(c), ...(c.next ? { next: part(c.next) } : {}) });
    void ok;
  }

  /** Detalhes na tela sem tocar áudio (usado pelo painel e pelo "O que precisa de atenção"). */
  peek(kind: SummaryKind): Summary | null {
    const engine = this.engine; if (!engine) return null;
    const voice = this.voice.getSnapshot().settings.voice;
    return engine.summary(kind, 3, 25, voice, false);
  }
  /** Botões "Ouvir …": monta o resumo com fatos confirmados, mostra os detalhes e toca até três frases em sequência. */
  request(kind: SummaryKind): { summary: Summary; result: NonNullable<RuntimeSnapshot['lastRequest']>['result'] } {
    const engine = this.engine;
    if (!engine) { const summary: Summary = { kind, status: 'unavailable', items: [], totalSeconds: 0, note: 'Entre em uma conta e empresa para usar o assistente.' }; return { summary, result: 'unavailable' }; }
    const summary = this.peek(kind) as Summary;
    let result: NonNullable<RuntimeSnapshot['lastRequest']>['result'] = summary.status === 'loading' ? 'loading' : summary.status === 'ok' ? 'empty' : summary.status === 'unavailable' ? 'unavailable' : 'empty';
    if (summary.status === 'ok') {
      // Cada frase é revalidada antes de tocar: se o fato mudou durante a fala anterior, ela é descartada.
      result = this.voice.speakSummary(summary.items.map(it => ({ cue: it.cue, revalidate: () => { const fresh = engine.summary(kind, 3, 25, 'male', false); return fresh.items.some(x => x.cue === it.cue); } })));
    }
    this.publish({ summaries: { ...this.snap.summaries, [kind]: summary }, lastRequest: { kind, at: this.deps.now(), result } });
    return { summary, result };
  }
  // ───────────────────────── As três consultas ─────────────────────────
  /** Monta a consulta (sem tocar áudio e sem consumir novidades). Primeiro acesso cria a referência agora. */
  briefing(kind: BriefKind): Briefing {
    const engine = this.engine;
    if (!engine) return { kind, status: 'unavailable', title: kind, items: [], more: [], note: 'Entre em uma conta e empresa para usar o assistente.', resolvedRecent: [], generatedAt: this.deps.now() };
    const extra = { events: this.journal.events, eventsLoaded: this.journal.loaded, coverageSinceMs: this.journal.coverageSinceMs };
    if (kind !== 'happened') return engine.briefing(kind, extra);
    // Primeiro acesso: mostra a mensagem de início e só então cria a referência (sem inventar o que aconteceu antes). A mensagem fica durante a sessão.
    const memory = engine.memory, wasFirst = memory.reference() == null, result = engine.briefing(kind, extra);
    if (wasFirst && result.firstUse) { this.firstUse.add(memory); engine.ensureReference(); return result; }
    if (this.firstUse.has(memory) && result.status === 'empty' && result.items.length === 0) return { ...result, firstUse: true, note: FIRST_USE_NOTE };
    return result;
  }
  /** O que a tela de fato MOSTROU: só esses itens viram "apresentados"; o resto continua disponível e a referência não avança por ele. */
  present(briefing: Briefing): void {
    const engine = this.engine; if (!engine || briefing.status !== 'ok') return;
    const ids = briefing.items.map(item => item.id);
    if (briefing.kind === 'happened') engine.commitHappened(ids, briefing.more.length); else engine.memory.markPresented(ids);
    this.publish();
  }
  /** Conferência ao abrir a ação: estado e permissão de novo. */
  revalidate(item: Pick<BriefItem, 'guard' | 'action'>): Revalidation {
    const engine = this.engine;
    if (!engine) return { ok: false, reason: 'permission', message: 'Contexto indisponível.' };
    const input = engine.briefInput({ events: this.journal.events, eventsLoaded: this.journal.loaded });
    return revalidateAction(item, { role: input.role, uid: input.uid, companyId: input.companyId, jobsLoaded: input.jobsLoaded, synchronized: input.synchronized, jobs: input.jobs, cards: input.situation.status === 'ok' ? input.situation.cards : null });
  }
  /** Ouvir a consulta: só itens com frase aprovada no catálogo (e MP3 das duas vozes); o resto fica no cartão. Cada fala é revalidada antes de tocar. */
  listen(briefing: Briefing): 'started' | 'busy' | 'disabled' | 'paused' | 'stale' | 'empty' | 'nocoverage' {
    const engine = this.engine; if (!engine) return 'disabled';
    const speakable = briefing.items.filter(it => it.cue && it.cue in CONTEXT_CATALOG && this.deps.hasAudio?.(it.cue as ContextCueId) !== false && (CONTEXT_CATALOG[it.cue as ContextCueId] as { audio: boolean }).audio !== false);
    if (!speakable.length) return 'nocoverage';
    const result = this.voice.speakSummary(speakable.slice(0, 3).map(it => ({ cue: it.cue as ContextCueId,
      revalidate: () => briefing.kind === 'happened' ? true : (() => { const fresh = engine.briefing(briefing.kind, { events: this.journal.events, eventsLoaded: this.journal.loaded, coverageSinceMs: this.journal.coverageSinceMs }); return [...fresh.items, ...fresh.more].some(x => x.id === it.id); })(),
      onEnd: state => { engine.memory.recordAudio(it.id, state); this.publish(); },
      onDrop: () => { engine.memory.recordAudio(it.id, 'interrupted'); this.publish(); } })));
    return result;
  }

  // ───────────────────────── Consultas no formato da tela ─────────────────────────
  /** A consulta pronta para a tela. Primeiro acesso cria a referência agora (sem inventar o que aconteceu antes). */
  overview(kind: BriefKind): Overview {
    const engine = this.engine, now = this.deps.now();
    if (!engine) return { kind, title: kind, status: 'unavailable', headline: 'Entre em uma conta e empresa para usar o assistente.', headlineTone: 'info', primary: null, secondary: [], more: [], updating: [], notes: [], scopeNote: null, period: null, tiles: [], hero: null, resolvedRecent: [], firstUse: false, emptyText: null, coverage: null, generatedAt: now };
    const extra = { events: this.journal.events, eventsLoaded: this.journal.loaded, coverageSinceMs: this.journal.coverageSinceMs };
    if (kind !== 'happened') return engine.overview(kind, extra);
    const memory = engine.memory, wasFirst = memory.reference() == null, result = engine.overview(kind, extra);
    if (wasFirst && result.firstUse) { this.firstUse.add(memory); engine.ensureReference(); return result; }
    if (this.firstUse.has(memory) && result.status === 'empty' && !result.primary) return { ...result, firstUse: true, headline: 'Primeira consulta', emptyText: FIRST_USE_NOTE, scopeNote: null };
    return result;
  }
  /** O que a tela MOSTROU (principal + secundárias): só isso vira apresentado; o resto continua disponível e a referência não avança por ele. */
  presentOverview(ov: Overview): void {
    const engine = this.engine; if (!engine || ov.status !== 'ok') return;
    const ids = shownItems(ov).map(x => x.id);
    if (ov.kind === 'happened') engine.commitHappened(ids, ov.more.length); else engine.memory.markPresented(ids);
    this.publish();
  }
  /**
   * Ouvir: situação → frase aprovada → MP3 da voz escolhida. Até três frases DISTINTAS em fila única (várias pendências do mesmo tipo
   * falam uma vez). Itens sem gravação compatível ficam só no texto e são listados em `uncovered`; nada é falado por outro TTS.
   * Cada frase é revalidada antes de tocar (o fato mudou durante a fala anterior → descartada) e não repete o que acabou de ser falado.
   */
  listenOverview(ov: Overview): { status: 'started' | 'busy' | 'disabled' | 'paused' | 'stale' | 'empty' | 'nocoverage'; phrases: number; uncovered: string[] } {
    const engine = this.engine; if (!engine) return { status: 'disabled', phrases: 0, uncovered: [] };
    const uncovered: string[] = [], picked: { cue: ContextCueId; logical: string; item: OverviewItem }[] = [], seen = new Set<string>();
    // Vários itens da mesma situação: uma frase só, que diz que são vários e por onde começar (mais clara que repetir "há um trabalho…").
    const open = allItems(ov).filter(x => x.cue && x.state !== 'snoozed');
    const many = (item: OverviewItem): ContextCueId | null => {
      const group = item.cue ? MANY_CUE[item.cue] : undefined; if (!group) return null;
      return GROUP_ITEM_IDS.has(item.id) || open.filter(x => MANY_CUE[x.cue as string] === group).length >= 2 ? group : null;
    };
    for (const item of shownItems(ov)) {
      if (!item.cue) { uncovered.push(item.kind); continue; }
      const plural = many(item);
      const found = plural ? engine.playable(plural, null) : null;
      const specific = found && (!this.deps.hasAudio || this.deps.hasAudio(found)) ? found : null;   // sem o áudio da frase "vários", cai na frase de um item
      const cue = specific ?? ((CONTEXT_CATALOG as Record<string, unknown>)[item.cue] ? engine.playable(item.cue, null) : null);
      if (!cue || (this.deps.hasAudio && !this.deps.hasAudio(cue))) { uncovered.push(item.kind); continue; }
      if (seen.has(cue)) continue;   // pedido da pessoa: pode ouvir de novo quantas vezes quiser (só não repete a mesma frase dentro do mesmo resumo)
      seen.add(cue); picked.push({ cue, logical: item.cue, item });
      if (picked.length === 3) break;
    }
    if (!shownItems(ov).length) return { status: 'empty', phrases: 0, uncovered };
    if (!picked.length) return { status: 'nocoverage', phrases: 0, uncovered };
    const fresh = () => engine.overview(ov.kind, { events: this.journal.events, eventsLoaded: this.journal.loaded, coverageSinceMs: this.journal.coverageSinceMs });
    const status = this.voice.speakSummary(picked.map(({ cue, logical, item }) => ({ cue,
      // Vale enquanto o MESMO item continuar na consulta (mesma pendência e mesma frase). Adiar o aviso não o invalida: a pessoa o está vendo e pediu para ouvir.
      revalidate: () => ov.kind === 'happened' ? true : allItems(fresh()).some(x => x.id === item.id && x.cue === logical),
      onEnd: state => { engine.memory.recordAudio(item.id, state); this.publish(); },
      onDrop: () => { engine.memory.recordAudio(item.id, 'interrupted'); this.publish(); } })));
    return { status, phrases: picked.length, uncovered };
  }
  /** Dicas úteis agora para o papel atual (pode ser vazio). */
  tips(): Tip[] { return this.engine?.tips() ?? []; }
  dismissTip(id: string): void { this.engine?.dismissTip(id); this.publish(); }
  audioOutcome(id: string) { return this.engine?.memory.audioOutcome(id); }
  stopSpeaking(): void { this.voice.stop(); this.publish(); }
}
export const assistantRuntime = new AssistantRuntime();
