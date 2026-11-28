import { GREETING_IDS, VOICE_CATALOG, type VoiceCueId } from './voiceCatalog';
import { CONTEXT_CATALOG, isContextCue, type ContextCueId } from './assistant/contextCatalog';
import { ALL_CATEGORIES_ON, CATEGORY_LABEL, VOICE_CATEGORIES, categoryOfCue, normalizeCategories, type VoiceCategories, type VoiceCategory } from './assistant/categories';

/** Qualquer gravação tocável: as originais (saudações/Modo Pro/eventos) e as 174 contextuais (ctx_*). */
export type AnyVoiceCue = VoiceCueId | ContextCueId;
type ClipInfo = { kind: 'greeting' | 'event' | 'context'; important: boolean };
/** Frases contextuais de prioridade >= 80 (prazo crítico, atraso, falta de avanço, finalização) são "importantes": passam no modo Discreto. */
export const clipInfo = (cue: AnyVoiceCue): ClipInfo | null => {
  if (isContextCue(cue)) return { kind: 'context', important: CONTEXT_CATALOG[cue].priority >= 80 };
  const clip = (VOICE_CATALOG as Record<string, { kind: 'greeting' | 'event'; important: boolean }>)[cue];
  return clip ? { kind: clip.kind, important: clip.important } : null;
};
/** Prioridade do roteiro (25–90) → prioridade do canal (1–4). */
export const channelPriority = (cue: ContextCueId): number => { const p = CONTEXT_CATALOG[cue].priority; return p >= 85 ? 4 : p >= 60 ? 3 : p >= 40 ? 2 : 1; };

export type AssistantVoice = 'male' | 'female';
export type AssistantRole = 'driver' | 'admin';
/** Interativo: fala durante o uso do app (saudação, boletim, avisos e acompanhamento). De consulta: só fala quando a pessoa pede, na página do assistente. */
export type AssistantType = 'interactive' | 'query';
export type VoiceSettings = { enabled: boolean; voice: AssistantVoice; volume: number; mode: 'complete' | 'quiet'; categories: VoiceCategories;
  /** Tipo de assistente (interativo × consulta). As confirmações do Modo Pro continuam falando nos dois. */ assistant: AssistantType;
  /** Acompanhamento contextual (trabalho, prazo, empresa, ranking). Desligado, só tocam as falas originais. */ context: boolean;
  /** Teto: o volume nunca passa deste valor (0,1–1), seja qual for o controle. */ maxVolume: number;
  /** Horário de silêncio (minutos desde 00:00): nele só falam os avisos críticos e as confirmações do Modo Pro; o resto fica só na tela. */ quietHours: QuietHours;
  /** Android: não falar em chamada; no silencioso/vibrar/Não perturbe só falam as confirmações essenciais. */ respectPhone: boolean;
  /** Máximo de falas AUTOMÁTICAS por hora (0 = sem limite). Pedidos seus, exemplo e confirmações essenciais não contam. */ hourlyLimit: number;
  /** Multiplicador do volume por categoria (0,25–1). */ categoryVolume: Record<VoiceCategory, number> };
export type QuietHours = { enabled: boolean; from: number; to: number };
export type VoiceScope = { userId: string; role: AssistantRole; companyId: string; simulatorId: string; route: string;
  /** Derived from already-loaded scoped jobs; never triggers a network query. */
  greetingState?: 'idle' | 'pending' | 'active' | 'calm' | 'news';
  /** Delay the one-per-session greeting until authoritative jobs are loaded. */
  greetingReady?: boolean;
};
export type VoicePlay = { cue: AnyVoiceCue; voice: AssistantVoice; volume: number; token: string; expiresAt: number; priority: number; dedupeKey?: string;
  /** Crítica ou confirmação do Modo Pro: passa pelo silêncio do aparelho e pelo horário de silêncio. */ essential?: boolean;
  /** Parte de um resumo em sequência: sem o intervalo mínimo entre falas automáticas. */ chain?: boolean; onStart: () => void };
export interface VoiceTransport {
  play(request: VoicePlay): Promise<'played' | 'blocked' | 'failed' | 'skipped'>;
  stop(): void;
  configure?(settings: VoiceSettings, userId: string): void;
}
type StoragePort = Pick<Storage, 'getItem' | 'setItem'>;
type Timer = ReturnType<typeof setTimeout> | number;
type Session = { id: string; lastActivity: number; lastFinished: number; lastNavigation: number; navigationTimes: number[]; greeted: string[]; pages: string[]; events: string[] };
export type ContextualPlayback = { onStart?: () => void; onDrop?: (reason: 'invalid' | 'blocked' | 'failed' | 'stopped' | 'expired') => void;
  /** Reavaliação feita imediatamente antes de tocar: false = o fato deixou de ser verdadeiro e o aviso é descartado. */ revalidate?: () => boolean;
  /** Uma fala que COMEÇOU terminou: `completed` = tocou até o fim; `interrupted` = foi parada, substituída ou falhou no meio. Chamado uma vez. */ onEnd?: (state: 'completed' | 'interrupted') => void };
type Intent = { cue: AnyVoiceCue; key: string; scope: string; route?: string; expiresAt: number; priority: number; eventId?: string; preview?: boolean;
  explicit?: boolean; chain?: boolean; /** sem o intervalo mínimo após a fala anterior (ex.: boletim logo depois da saudação) */ noGap?: boolean;
  /** Falas que seguem a esta, sem intervalo, se esta realmente tocar. */ after?: Intent[]; hooks?: ContextualPlayback;
  /** Marco de progresso do trabalho: a mesma chave de repetição do canal nativo do Modo Pro (o marco nunca toca duas vezes). */ milestone?: { jobId: string; percent: number } };
export type ContextualRequest = ContextualPlayback & { cue: ContextCueId; key: string; ttlMs?: number; noGap?: boolean; milestone?: { jobId: string; percent: number };
  /** Segunda frase do mesmo boletim: toca logo depois, se a primeira tocou e ela ainda for verdadeira. */ next?: Omit<ContextualRequest, 'next'> };
export type VoiceSnapshot = { settings: VoiceSettings; busy: boolean; waiting: boolean; needsInteraction: boolean; failed: boolean;
  /** Abertura atual do app (muda a cada nova abertura): o boletim e a saudação valem de novo. */ sessionId: string };
/** Cópia das preferências na conta da pessoa (nuvem). Falha de rede ou permissão nunca atrapalha o assistente: a cópia local continua valendo. */
export type SettingsSyncPort = {
  pull(userId: string): Promise<{ settings: Partial<VoiceSettings>; updatedAtMs: number } | null>;
  push(userId: string, settings: VoiceSettings, updatedAtMs: number): Promise<void>;
};
/** Volume padrão do assistente: 65% para todos. Quem ainda estava num padrão anterior (20% ou 75%) passa uma única vez para este; depois disso o volume é só da pessoa. */
export const DEFAULT_VOLUME = 0.65;
export const PREVIOUS_DEFAULT_VOLUMES: readonly number[] = [0.2, 0.75];
/** Fora do app por este tempo, voltar é uma NOVA ABERTURA: a saudação e o boletim tocam de novo (no assistente interativo). */
export const OPENING_AWAY_MS = 3 * 60_000;
/** Pausa antes de enviar as preferências à nuvem (vários ajustes seguidos viram uma gravação). */
const SETTINGS_PUSH_DELAY_MS = 1_500;
/**
 * O volume que a pessoa escolhe (0–100%) é percebido, não amplitude: o ouvido responde ao nível em escala logarítmica, então
 * 20% linear ainda soava muito alto nos áudios (já gravados em nível alto). A amplitude real é o quadrado do valor escolhido:
 * 20% → 4% (≈ -28 dB), 50% → 25% (≈ -12 dB), 100% → 100%. O controle e o valor salvo continuam em 0–1.
 */
export const voiceGain = (volume: number) => { const level = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : DEFAULT_VOLUME; return level * level; };
export const DEFAULT_QUIET_HOURS: QuietHours = { enabled: false, from: 22 * 60, to: 7 * 60 };
export const HOURLY_LIMITS = [0, 6, 12, 20] as const, DEFAULT_HOURLY_LIMIT = 12;
const ALL_CATEGORY_VOLUMES: Record<VoiceCategory, number> = { deadline: 1, stalled: 1, hr: 1, payments: 1, ranking: 1, achievements: 1 };
export const VOICE_DEFAULTS: VoiceSettings = { enabled: true, voice: 'male', volume: DEFAULT_VOLUME, mode: 'complete', context: true, assistant: 'interactive', categories: { ...ALL_CATEGORIES_ON },
  maxVolume: 1, quietHours: { ...DEFAULT_QUIET_HOURS }, respectPhone: true, hourlyLimit: DEFAULT_HOURLY_LIMIT, categoryVolume: { ...ALL_CATEGORY_VOLUMES } };
/** Confirmações do Modo Pro e estados que nunca ficam sem voz por horário de silêncio, limite por hora ou silencioso do aparelho. */
export const ESSENTIAL_CUES: ReadonlySet<string> = new Set(['event_pro_ready', 'event_trip_detected', 'event_trip_saved', 'event_trip_saved_b', 'event_trip_saved_c', 'event_pause_needed', 'event_trip_failed', 'event_offline', 'event_back_online']);
const clamp = (value: unknown, min: number, max: number, fallback: number) => Number.isFinite(value) ? Math.max(min, Math.min(max, Number(value))) : fallback;
/** Volume do controle (já com teto e volume da categoria) para tocar esta fala; ainda em 0–1 percebido (a curva fica por conta do transporte). */
export function effectiveVolume(settings: Pick<VoiceSettings, 'volume' | 'maxVolume' | 'categoryVolume'>, cue: AnyVoiceCue): number {
  const category = categoryOfCue(cue as string), mult = category ? clamp(settings.categoryVolume?.[category], 0.25, 1, 1) : 1;
  return Math.min(clamp(settings.volume, 0, 1, DEFAULT_VOLUME), clamp(settings.maxVolume, 0.1, 1, 1)) * mult;
}
/** Dentro do horário de silêncio (aceita virada de dia: 22:00 → 07:00). */
export function inQuietHours(quiet: QuietHours | undefined, nowMs: number): boolean {
  if (!quiet?.enabled || quiet.from === quiet.to) return false;
  const date = new Date(nowMs), minutes = date.getHours() * 60 + date.getMinutes();
  return quiet.from < quiet.to ? minutes >= quiet.from && minutes < quiet.to : minutes >= quiet.from || minutes < quiet.to;
}
export type SpokenRecord = { cue: string; at: number; reason: string; category: string | null };
const SESSION_MS = 30 * 60_000;
const GAP_MS = 8_000;
const keyFor = (uid: string, suffix: string) => `nvu.voice.v1.${encodeURIComponent(uid)}.${suffix}`;
const strings = (v: unknown, max = 200): string[] => Array.isArray(v) ? v.filter(x => typeof x === 'string').slice(-max) : [];
export function normalizeVoiceSettings(value: Partial<VoiceSettings> = {}): VoiceSettings {
  return { enabled: typeof value.enabled === 'boolean' ? value.enabled : true,
    voice: value.voice === 'female' ? 'female' : 'male',
    volume: Number.isFinite(value.volume) ? Math.max(0, Math.min(1, Number(value.volume))) : DEFAULT_VOLUME,
    mode: value.mode === 'quiet' ? 'quiet' : 'complete', context: value.context !== false, assistant: value.assistant === 'query' ? 'query' : 'interactive', categories: normalizeCategories(value.categories),
    maxVolume: clamp(value.maxVolume, 0.1, 1, 1),
    quietHours: { enabled: value.quietHours?.enabled === true, from: Math.round(clamp(value.quietHours?.from, 0, 1439, DEFAULT_QUIET_HOURS.from)), to: Math.round(clamp(value.quietHours?.to, 0, 1439, DEFAULT_QUIET_HOURS.to)) },
    respectPhone: value.respectPhone !== false,
    hourlyLimit: (HOURLY_LIMITS as readonly number[]).includes(Number(value.hourlyLimit)) ? Number(value.hourlyLimit) : DEFAULT_HOURLY_LIMIT,
    categoryVolume: Object.fromEntries(VOICE_CATEGORIES.map(category => [category, clamp(value.categoryVolume?.[category], 0.25, 1, 1)])) as Record<VoiceCategory, number> };
}

/** Single channel. UI, page changes and confirmed events never own their own players. */
export class VoiceAssistantController {
  private context: VoiceScope | null = null;
  private settings = { ...VOICE_DEFAULTS };
  private session: Session;
  private pending: Intent | null = null;
  private delivered: string[] = [];
  private active: { token: string; intent: Intent; started: boolean; ended?: boolean } | null = null;
  private deferredGreeting: Intent | null = null;
  private routeTimer: Timer | null = null;
  private pumpTimer: Timer | null = null;
  private suspended = false;
  private externalBusy = false;
  private pageCue: AnyVoiceCue | undefined;
  private group: Intent[] = [];
  private legacyFilter: ((cue: AnyVoiceCue) => boolean) | null = null;
  private automaticAllowed = true;
  private autoSpokenAt: number[] = [];
  private history: SpokenRecord[] = [];
  private serial = 0;
  private listeners = new Set<() => void>();
  private snapshot: VoiceSnapshot = { settings: this.settings, busy: false, waiting: false, needsInteraction: false, failed: false, sessionId: '' };
  private suspendedAt = 0;
  private settingsPushTimer: Timer | null = null;
  private syncPort: SettingsSyncPort | null;
  constructor(private readonly options: {
    transport: VoiceTransport; storage: () => StoragePort | null; now?: () => number; random?: () => number;
    setTimer?: (fn: () => void, ms: number) => Timer; clearTimer?: (id: Timer) => void;
    /** Preferências também na conta (opcional). */ settingsSync?: SettingsSyncPort | null;
  }) { this.session = this.newSession(); this.syncPort = options.settingsSync ?? null; }
  private now = () => this.options.now?.() ?? Date.now();
  private later = (fn: () => void, ms: number) => (this.options.setTimer ?? setTimeout)(fn, Math.max(0, ms));
  private cancel = (id: Timer | null) => { if (id !== null) (this.options.clearTimer ?? clearTimeout)(id); };
  private newSession(): Session { return { id: String(this.now()), lastActivity: this.now(), lastFinished: 0, lastNavigation: 0, navigationTimes: [], greeted: [], pages: [], events: [] }; }
  private read(key: string): any { try { return JSON.parse(this.options.storage()?.getItem(key) || 'null'); } catch { return null; } }
  private write(key: string, value: unknown) { try { this.options.storage()?.setItem(key, JSON.stringify(value)); } catch { /* Voice cannot block the app when storage is unavailable. */ } }
  private persist() { if (this.context) this.write(keyFor(this.context.userId, 'session'), this.session); }
  private scopeOf(c: VoiceScope | null) { return c ? JSON.stringify([c.userId, c.role, c.companyId, c.simulatorId]) : ''; }
  private scope() { return this.scopeOf(this.context); }
  private publish(extra: Partial<VoiceSnapshot> = {}) {
    this.snapshot = { ...this.snapshot, settings: this.settings, busy: Boolean(this.active) || this.externalBusy, waiting: Boolean(this.pending), sessionId: this.session.id, ...extra };
    this.listeners.forEach(fn => fn());
  }
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getSnapshot = () => this.snapshot;
  getSessionId = () => this.session.id;
  setContext(context: VoiceScope | null, page?: AnyVoiceCue, automaticAllowed = true) {
    this.cancel(this.routeTimer); this.routeTimer = null;
    const hadContext = Boolean(this.context);
    const changedAccount = context?.userId !== this.context?.userId;
    // Trocar conta, papel, empresa ou simulador interrompe a fala e limpa a fila anterior (inclusive resumos em sequência).
    const changedScope = hadContext && Boolean(context) && this.scopeOf(context) !== this.scope();
    if (changedAccount || !context || changedScope) this.stop();
    this.context = context; this.pageCue = page; this.automaticAllowed = automaticAllowed;
    if (!context) { if (hadContext) this.options.transport.configure?.({ ...this.settings, enabled: false }, ''); this.publish(); return; }
    if (changedAccount) {
      const stored = this.read(keyFor(context.userId, 'settings')) || {};
      // Migração única do volume: quem ainda estava num padrão anterior (20% ou 75%) passa para o padrão atual (65%); depois disso o volume é só da pessoa.
      if (this.read(keyFor(context.userId, 'volume-v3')) !== true) {
        this.write(keyFor(context.userId, 'volume-v3'), true);
        if (stored && typeof stored === 'object' && PREVIOUS_DEFAULT_VOLUMES.some(previous => Math.abs(Number((stored as { volume?: unknown }).volume) - previous) < 1e-9)) {
          (stored as { volume: number }).volume = DEFAULT_VOLUME; this.write(keyFor(context.userId, 'settings'), normalizeVoiceSettings(stored));
        }
      }
      this.settings = normalizeVoiceSettings(stored);
      this.delivered = strings(this.read(keyFor(context.userId, 'delivered')), 4096);
      const savedHistory = this.read(keyFor(context.userId, 'history'));
      this.history = Array.isArray(savedHistory) ? savedHistory.filter((r: any) => r && typeof r.cue === 'string' && Number.isFinite(r.at)).slice(-20) : [];
      this.autoSpokenAt = [];
      // Cada abertura do app é uma sessão nova: a saudação e o boletim tocam de novo (o que já foi falado como acontecimento continua em `delivered`).
      this.session = this.newSession(); this.persist();
      void this.syncSettings(context.userId);
    }
    this.touch();
    if (this.active && !this.active.started && !this.valid(this.active.intent)) this.stop();
    if (this.pending && !this.valid(this.pending)) this.pending = null;
    this.options.transport.configure?.(this.settings, context.userId);
    this.publish();
    if (this.suspended || !this.settings.enabled || !this.automaticAllowed) return;
    this.routeTimer = this.later(() => {
      this.routeTimer = null;
      if (this.context !== context || this.suspended) return;
      if (!this.session.greeted.includes(context.role) && context.greetingReady !== false) {
        this.request(this.greeting(context.role), `greeting:${context.role}`, 1, 15_000);
      }
    }, 900);
  }
  /** Liga (ou desliga) a cópia das preferências na conta. Se já houver uma conta aberta, sincroniza agora. */
  setSettingsSync(port: SettingsSyncPort | null) { this.syncPort = port; if (port && this.context) void this.syncSettings(this.context.userId); }
  /** Preferências na conta: a cópia mais recente vence (a da nuvem entra se for mais nova; a local sobe se for mais nova). Nunca atrapalha o assistente. */
  private async syncSettings(userId: string): Promise<void> {
    const port = this.syncPort; if (!port) return;
    const localAt = Number(this.read(keyFor(userId, 'settings-at'))) || 0;
    let remote: Awaited<ReturnType<SettingsSyncPort['pull']>> = null;
    try { remote = await port.pull(userId); } catch { return; }
    if (this.context?.userId !== userId) return;   // a pessoa trocou de conta durante a leitura
    if (remote && remote.updatedAtMs > localAt) {
      this.settings = normalizeVoiceSettings(remote.settings);
      this.write(keyFor(userId, 'settings'), this.settings); this.write(keyFor(userId, 'settings-at'), remote.updatedAtMs);
      this.options.transport.configure?.(this.settings, userId);
      if (!this.settings.enabled || this.settings.assistant === 'query') this.dropAutomatic();
      this.publish();
    } else if (localAt > 0 && (!remote || localAt > remote.updatedAtMs)) {
      try { await port.push(userId, this.settings, localAt); } catch { /* tenta de novo na próxima alteração ou abertura */ }
    }
  }
  private pushSettingsSoon() {
    const port = this.syncPort, context = this.context; if (!port || !context) return;
    this.cancel(this.settingsPushTimer);
    this.settingsPushTimer = this.later(() => {
      this.settingsPushTimer = null;
      if (this.context?.userId !== context.userId) return;
      const at = Number(this.read(keyFor(context.userId, 'settings-at'))) || this.now();
      void port.push(context.userId, this.settings, at).catch(() => undefined);
    }, SETTINGS_PUSH_DELAY_MS);
  }
  /** Para o que é AUTOMÁTICO (fala em andamento e fila); pedidos seus, exemplo e confirmações do Modo Pro seguem. */
  private dropAutomatic() {
    const a = this.active;
    if (a && !a.intent.preview && !a.intent.explicit && !ESSENTIAL_CUES.has(a.intent.cue as string)) this.stop();
    if (this.pending && !this.pending.preview && !this.pending.explicit && !ESSENTIAL_CUES.has(this.pending.cue as string)) { this.pending = null; this.group = []; this.publish(); }
  }
  touch() {
    if (this.now() - this.session.lastActivity >= SESSION_MS || this.now() < this.session.lastActivity) this.session = this.newSession();
    if (this.now() - this.session.lastActivity > 10_000) { this.session.lastActivity = this.now(); this.persist(); }
  }
  private greeting(role: AssistantRole): VoiceCueId {
    const hour = new Date(this.now()).getHours();
    const period = hour >= 5 && hour < 12 ? 'morning' : hour >= 12 && hour < 18 ? 'afternoon' : 'night';
    const state = role === 'driver'
      ? this.context?.greetingState === 'active' ? 'active' : this.context?.greetingState === 'pending' ? 'job' : 'idle'
      : this.context?.greetingState === 'news' ? 'news' : this.context?.greetingState === 'active' ? 'active' : 'calm';
    return `${role === 'driver' ? 'driver' : 'admin'}_greet_${period}_${state}` as VoiceCueId;
  }
  updateSettings(change: Partial<VoiceSettings>) {
    this.settings = normalizeVoiceSettings({ ...this.settings, ...change });
    if (this.context) { this.write(keyFor(this.context.userId, 'settings'), this.settings); this.write(keyFor(this.context.userId, 'settings-at'), this.now()); this.pushSettingsSoon(); }
    this.options.transport.configure?.(this.settings, this.context?.userId || '');
    if (!this.settings.enabled) this.stop(); else if (this.settings.assistant === 'query') this.dropAutomatic();
    this.publish();
  }
  setExternalBusy(value: boolean) { this.externalBusy = value; this.publish(); if (!value) this.pump(); }
  suspend(value: boolean) {
    const wasSuspended = this.suspended; this.suspended = value;
    if (value) { if (!wasSuspended) this.suspendedAt = this.now(); this.stop(); }
    else {
      // Voltar ao app depois de alguns minutos fora é uma NOVA ABERTURA: sessão nova, saudação e boletim de novo.
      const away = wasSuspended && this.suspendedAt > 0 ? this.now() - this.suspendedAt : 0;
      if (away >= OPENING_AWAY_MS) { this.session = this.newSession(); this.persist(); } else this.touch();
      this.suspendedAt = 0;
      if (wasSuspended && this.context) this.setContext({ ...this.context }, this.pageCue, this.automaticAllowed); else this.publish();
    }
  }
  onGesture() {
    this.touch();
    const greeting = this.deferredGreeting;
    this.deferredGreeting = null;
    if (greeting && this.valid(greeting) && !this.session.greeted.includes(this.context!.role)) this.offer(greeting);
  }
  preview(): boolean {
    if (!this.context || !this.settings.enabled || this.externalBusy || this.suspended) return false;
    this.cancel(this.routeTimer); this.routeTimer = null;
    if (this.active) this.stop(); else { this.pending = null; this.group = []; }   // pedido da pessoa assume a vez: nunca é ignorado em silêncio
    this.start({ cue: this.greeting(this.context.role), key: 'preview',
      scope: this.scope(), expiresAt: this.now() + 20_000, priority: 3, preview: true });
    return true;
  }
  /** O acompanhamento contextual assume certos acontecimentos: a fala original equivalente é descartada para haver UMA fala por acontecimento. */
  setLegacyFilter(filter: ((cue: AnyVoiceCue) => boolean) | null) { this.legacyFilter = filter; }
  event(cue: AnyVoiceCue, eventId: string, scope: Pick<VoiceScope, 'userId' | 'companyId'> & { simulatorId?: string }): boolean {
    if (this.legacyFilter?.(cue)) return false;
    if (!this.context || this.context.userId !== scope.userId || this.context.companyId !== scope.companyId || !eventId || (scope.simulatorId && scope.simulatorId !== this.context.simulatorId)) return false;
    const clip = !isContextCue(cue) ? (VOICE_CATALOG as Record<string, { kind: string; role: string }>)[cue] : undefined;
    if (!clip || clip.kind !== 'event' || clip.role !== this.context.role) return false;
    const urgent = cue === 'event_trip_failed' || cue === 'event_deadline_goal_risk' || cue === 'event_deadline_passed' || cue === 'admin_late';
    return this.request(cue, `event:${this.scope()}:${cue.startsWith('event_trip_saved') ? 'event_trip_saved' : cue}:${eventId}`, urgent ? 4 : cue === 'event_new_job' ? 2 : 3, 20_000, undefined, eventId);
  }
  /** Aviso contextual automático: um por acontecimento, revalidado antes de tocar; `onStart` marca como comunicado. */
  contextual(request: ContextualRequest): boolean {
    const info = clipInfo(request.cue);
    if (!this.context || !this.settings.context || !info || info.kind !== 'context') return false;
    if (this.settings.assistant === 'query') return false;   // consulta: nada de aviso automático
    const role = CONTEXT_CATALOG[request.cue].role;
    if (role !== 'both' && role !== this.context.role) return false;
    const priority = channelPriority(request.cue);
    // Avisos por eventos usam a chave do fato; nunca repetem na sessão nem entre sessões (a memória do assistente também filtra).
    if (!this.settings.enabled || this.suspended || !this.automaticAllowed) return false;
    if (this.settings.mode === 'quiet' && !info.important) return false;
    const key = `ctx:${this.scope()}:${request.key}`;
    if (this.session.events.includes(key) || this.delivered.includes(key)) return false;
    const mk = (r: Omit<ContextualRequest, 'next'>, k: string): Intent => ({ cue: r.cue, key: k, priority: channelPriority(r.cue), scope: this.scope(), expiresAt: this.now() + (r.ttlMs ?? 90_000), eventId: k,
      noGap: r.noGap, milestone: r.milestone, hooks: { onStart: r.onStart, onDrop: r.onDrop, revalidate: r.revalidate } });
    const intent = mk(request, key);
    if (request.next) intent.after = [{ ...mk(request.next, `ctx:${this.scope()}:${request.next.key}`), chain: true }];
    return this.offer(intent);
  }
  /** Resumo pedido pelo usuário: até três frases em sequência, sem intervalo mínimo; interrompe a fala automática, nunca a do Modo Pro. */
  speakSummary(items: { cue: ContextCueId; revalidate?: () => boolean; onStart?: () => void; onEnd?: (state: 'completed' | 'interrupted') => void; onDrop?: ContextualPlayback['onDrop'] }[]): 'started' | 'busy' | 'disabled' | 'paused' | 'stale' | 'empty' {
    // 'disabled' SÓ quando o assistente está de fato desligado (ou sem contexto); aviso desatualizado e app em pausa têm resposta própria.
    if (!this.context || !this.settings.enabled) return 'disabled';
    if (this.suspended) return 'paused';
    if (!items.length) return 'empty';
    if (this.externalBusy) return 'busy';
    this.cancel(this.routeTimer); this.routeTimer = null;
    if (this.active) this.stop(); else { this.pending = null; this.group = []; }
    const scope = this.scope(), expiresAt = this.now() + 90_000;
    const intents: Intent[] = items.slice(0, 3).map((it, i) => ({ cue: it.cue, key: `summary:${this.now()}:${i}`, scope, expiresAt, priority: 3, explicit: true, chain: i > 0,
      hooks: { revalidate: it.revalidate, onStart: it.onStart, onEnd: it.onEnd, onDrop: it.onDrop } }));
    this.group = intents.slice(1); this.start(intents[0]);
    return this.active ? 'started' : 'stale';   // não começou: a primeira frase deixou de valer antes de tocar (fato mudou)
  }
  private request(cue: AnyVoiceCue, key: string, priority: number, ttl: number, route?: string, eventId?: string) {
    const info = clipInfo(cue);
    if (!this.context || !this.settings.enabled || this.suspended || !this.automaticAllowed || !info) return false;
    if (this.settings.assistant === 'query' && !ESSENTIAL_CUES.has(cue as string)) return false;   // consulta: só as confirmações do Modo Pro falam sozinhas
    if (this.settings.mode === 'quiet' && !info.important) return false;
    if (info.kind !== 'greeting' && (this.session.events.includes(key) || this.delivered.includes(key))) return false;
    return this.offer({ cue, key, priority, route, eventId, scope: this.scope(), expiresAt: this.now() + ttl });
  }
  private valid(intent: Intent) {
    if (!(this.context && !this.suspended && this.settings.enabled && (this.automaticAllowed || intent.preview || intent.explicit) && intent.scope === this.scope()
      && (intent.preview || intent.explicit || this.settings.mode !== 'quiet' || clipInfo(intent.cue)?.important)
      && (!intent.route || intent.route === this.context.route) && this.now() < intent.expiresAt)) return false;
    // Assistente de consulta: a fala automática (inclusive fila já aceita) só vale para as confirmações do Modo Pro.
    if (!intent.preview && !intent.explicit && this.settings.assistant === 'query' && !ESSENTIAL_CUES.has(intent.cue as string)) return false;
    // Horário de silêncio e limite por hora valem para a fala AUTOMÁTICA; pedidos seus, exemplo e confirmações essenciais passam sempre.
    if (!intent.preview && !intent.explicit && !this.essential(intent)) {
      if (inQuietHours(this.settings.quietHours, this.now()) || this.overBudget()) return false;
    }
    // Antes de tocar, o aviso é reavaliado: fato resolvido ou desatualizado nunca é falado.
    try { return intent.hooks?.revalidate ? intent.hooks.revalidate() !== false : true; } catch { return false; }
  }
  private essential(intent: Pick<Intent, 'cue' | 'priority'>) { return intent.priority >= 4 || ESSENTIAL_CUES.has(intent.cue as string); }
  private overBudget(): boolean {
    const limit = this.settings.hourlyLimit; if (!limit) return false;
    const t = this.now(); this.autoSpokenAt = this.autoSpokenAt.filter(at => t - at < 3_600_000 && at <= t);
    return this.autoSpokenAt.length >= limit;
  }
  /** Últimas falas (mais recentes primeiro) e por que cada uma aconteceu. */
  getHistory = (): SpokenRecord[] => this.history.slice().reverse();
  private recordSpoken(intent: Intent) {
    if (!this.context) return;
    const category = categoryOfCue(intent.cue as string), kind = clipInfo(intent.cue)?.kind;
    const reason = intent.preview ? 'Exemplo que você pediu' : intent.explicit ? 'Resumo que você pediu' : /bulletin/.test(intent.key) ? 'Boletim ao abrir'
      : kind === 'greeting' ? 'Saudação' : category ? `Aviso automático · ${CATEGORY_LABEL[category].title}` : 'Aviso automático';
    this.history = [...this.history, { cue: intent.cue as string, at: this.now(), reason, category }].slice(-20);
    this.write(keyFor(this.context.userId, 'history'), this.history);
  }
  private offer(intent: Intent): boolean {
    if (!this.valid(intent) || this.pending?.key === intent.key || this.active?.intent.key === intent.key) return false;
    const blocked = Boolean(this.active) || this.externalBusy || (!intent.noGap && this.session.lastFinished > 0 && this.now() - this.session.lastFinished < GAP_MS);
    if (blocked || this.pending) {
      if (this.active && clipInfo(intent.cue)?.kind === 'greeting') return false;
      // Confirmação do Modo Pro esperando a vez nunca é apagada por outra fala: a seguinte (outra confirmação ou o marco de progresso) toca logo depois dela.
      if (this.pending && this.essential(this.pending)) {
        if (!(this.essential(intent) || intent.milestone)) return false;
        const queued = this.pending.after ?? [];
        if (queued.length < 3 && !queued.some(x => x.key === intent.key)) this.pending = { ...this.pending, after: [...queued, { ...intent, chain: true }] };
        this.publish(); return true;
      }
      if (!this.pending || intent.priority >= this.pending.priority) this.pending = intent;
      this.publish(); this.pump(); return true;
    }
    this.start(intent); return true;
  }
  private markStarted(intent: Intent) {
    if (!this.context) return;
    this.recordSpoken(intent);
    if (intent.preview) return;
    const kind = clipInfo(intent.cue)?.kind;
    if (intent.explicit) { this.session.lastActivity = this.now(); this.persist(); return; }
    if (!this.essential(intent)) this.autoSpokenAt = [...this.autoSpokenAt, this.now()].slice(-60);
    if (kind === 'greeting') {
      this.session.greeted = [...new Set([...this.session.greeted, this.context.role])];
    } else {
      this.session.events = [...this.session.events, intent.key].slice(-200);
      this.delivered = [...this.delivered, intent.key].slice(-4096);
      this.write(keyFor(this.context.userId, 'delivered'), this.delivered);
    }
    this.session.lastActivity = this.now(); this.persist();
  }
  private start(intent: Intent) {
    if (!this.valid(intent) || this.active) return;
    const token = `nvu-${this.now()}-${++this.serial}`;
    this.active = { token, intent, started: false }; this.publish({ needsInteraction: false, failed: false });
    let playback: ReturnType<VoiceTransport['play']>;
    try {
      playback = this.options.transport.play({ cue: intent.cue, voice: this.settings.voice, volume: effectiveVolume(this.settings, intent.cue),
        token, expiresAt: intent.expiresAt, priority: intent.priority,
        // Pedido da pessoa (Ouvir / exemplo) nunca é barrado pelo modo silencioso ou Não perturbe do aparelho; só chamada em andamento.
        essential: this.essential(intent) || intent.explicit === true || intent.preview === true,
        // O intervalo mínimo entre falas AUTOMÁTICAS também existe no Android: pedido do usuário, exemplo e boletim logo após a saudação não esperam por ele.
        chain: intent.chain === true || intent.explicit === true || intent.preview === true || intent.noGap === true, dedupeKey: intent.milestone ? `ms|${this.context!.userId}|${this.context!.companyId}|${intent.milestone.jobId}|${intent.milestone.percent}` : intent.eventId ? `${intent.cue.startsWith('event_trip_saved') ? 'event_trip_saved' : intent.cue}|${this.context!.userId}|${this.context!.companyId}|${intent.eventId}` : undefined, onStart: () => {
          if (this.active?.token !== token) return;
          this.active.started = true; this.markStarted(intent);
          try { intent.hooks?.onStart?.(); } catch { /* memória opcional nunca derruba o áudio */ }
        } });
    } catch { playback = Promise.resolve('failed'); }
    void playback.then(result => {
      if (this.active?.token !== token) return;
      if (result === 'blocked') {
        if (clipInfo(intent.cue)?.kind === 'greeting') this.deferredGreeting = intent;
        this.publish({ needsInteraction: true });
      } else if (result === 'failed' || (result === 'skipped' && (intent.explicit || intent.preview) && !this.active.started)) this.publish({ failed: true });   // pedido da pessoa que não tocou: avisa, nunca fica mudo
      if (result !== 'played' && !this.active.started) { try { intent.hooks?.onDrop?.(result === 'skipped' ? 'stopped' : result); } catch { /* ignore */ } }
      this.notifyEnd(result === 'played' ? 'completed' : 'interrupted');
      if (result !== 'played') this.group = [];
    }).catch(() => { if (this.active?.token === token) { this.publish({ failed: true }); this.group = []; } }).finally(() => {
      if (this.active?.token !== token) return;
      const wasStarted = this.active.started;
      if (wasStarted) { this.session.lastFinished = this.now(); this.persist(); }
      this.active = null; this.publish();
      // Resumo em sequência: a próxima parte segue sem intervalo, se ainda for válida.
      if (wasStarted && intent.after?.length) this.group = [...intent.after, ...this.group];
      const next = wasStarted ? this.group.shift() : undefined;
      if (next && this.valid(next)) this.start(next); else { this.group = []; this.pump(); }
    });
  }
  /** Avisa UMA vez como terminou a fala em andamento (só se ela chegou a começar). */
  private notifyEnd(state: 'completed' | 'interrupted') {
    const a = this.active; if (!a || !a.started || a.ended) return;
    a.ended = true;
    try { a.intent.hooks?.onEnd?.(state); } catch { /* memória opcional nunca derruba o áudio */ }
  }
  private pump() {
    this.cancel(this.pumpTimer); this.pumpTimer = null;
    if (!this.pending) return;
    if (!this.valid(this.pending)) { this.pending = null; this.publish(); return; }
    if (this.active || this.externalBusy) return;
    const delay = this.pending.noGap ? 0 : Math.max(0, this.session.lastFinished ? GAP_MS - (this.now() - this.session.lastFinished) : 0);
    if (delay > 0) { this.pumpTimer = this.later(() => this.pump(), Math.min(delay, Math.max(1, this.pending.expiresAt - this.now()))); return; }
    const next = this.pending; this.pending = null; this.publish(); this.start(next);
  }
  stop() {
    this.cancel(this.routeTimer); this.cancel(this.pumpTimer); this.routeTimer = this.pumpTimer = null;
    this.notifyEnd('interrupted');
    if (this.active?.started) { this.session.lastFinished = this.now(); this.persist(); }
    this.active = null; this.pending = null; this.group = []; this.deferredGreeting = null; ++this.serial;
    this.options.transport.stop(); this.publish();
  }
}
