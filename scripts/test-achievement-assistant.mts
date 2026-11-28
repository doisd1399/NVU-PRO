// O assistente avisa quando uma conquista é desbloqueada: referência silenciosa na abertura, só desbloqueio NOVO e confirmado,
// uma vez, sem retroativos, sem repetir, respeitando a categoria. A frase tem gravação (voz masculina e feminina); se o áudio faltar, vira aviso de texto
// (nunca outra voz).
// Teste controlado (runtime + controlador reais, transporte e relógio simulados). Não é validação em aparelho.
import assert from 'node:assert/strict';
import test from 'node:test';
import { VoiceAssistantController, type VoicePlay, type VoiceScope, type VoiceTransport } from '../src/lib/voiceAssistantCore.ts';
import { AssistantRuntime, type TextNotice } from '../src/lib/assistant/runtime.ts';
import { CONTEXT_CATALOG } from '../src/lib/assistant/contextCatalog.ts';
import { categoryOfCue } from '../src/lib/assistant/categories.ts';

const MIN = 60_000;
class Clock {
  now = Date.UTC(2026, 10, 24, 12); next = 0; timers = new Map<number, { at: number; fn: () => void }>();
  set = (fn: () => void, ms: number) => { const id = ++this.next; this.timers.set(id, { at: this.now + ms, fn }); return id; };
  clear = (id: any) => { this.timers.delete(Number(id)); };
  async tick(ms: number) { const target = this.now + ms; for (;;) { const e = [...this.timers].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at)[0]; if (!e) break; this.now = e[1].at; this.timers.delete(e[0]); e[1].fn(); await flush(); } this.now = target; await flush(); }
}
const flush = async () => { for (let n = 0; n < 8; n++) await Promise.resolve(); };
class Transport implements VoiceTransport {
  plays: VoicePlay[] = []; active: { done: (r: 'played' | 'skipped') => void } | null = null;
  play(request: VoicePlay) { this.plays.push(request); request.onStart(); return new Promise<'played' | 'skipped'>(done => { this.active = { done }; }); }
  finish() { const o = this.active; this.active = null; o?.done('played'); }
  stop() { const o = this.active; this.active = null; o?.done('skipped'); }
}
function setup(role: 'driver' | 'admin' = 'driver', opts: { noAudio?: boolean; store?: Map<string, string>; startAt?: number } = {}) {
  const clock = new Clock(), transport = new Transport(), store = opts.store ?? new Map<string, string>(); if (opts.startAt) clock.now = opts.startAt;
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
  const voice = new VoiceAssistantController({ transport, storage: () => storage, now: () => clock.now, random: () => .3, setTimer: clock.set, clearTimer: clock.clear });
  const runtime = new AssistantRuntime(voice); const notices: TextNotice[] = [];
  const ctx: VoiceScope = { userId: 'u1', role, companyId: 'c1', simulatorId: 'gto', route: `/${role}`, greetingReady: false };
  voice.setContext(ctx);
  runtime.configure({ accountId: 'u1', role, companyId: 'c1', simulatorKey: 'gto' },
    { now: () => clock.now, storage: () => storage, online: () => true, pendingSync: () => 0, textNotice: n => notices.push(n), ...(opts.noAudio ? { hasAudio: () => false } : {}) });
  const row = (id: string, patch: Record<string, any> = {}) => ({ id, achievementId: id.replace(/_\d+$/, ''), tier: Number(id.split('_').pop()), unlockedAtMs: clock.now, createdAtMs: clock.now, retroactive: false, ...patch });
  const ingest = (rows: any[]) => runtime.ingest('achievements', { loaded: true, rows });
  return { clock, transport, voice, runtime, notices, row, ingest, store, cues: () => transport.plays.map(p => p.cue) };
}
const TEXT = 'Confira, você desbloqueou uma nova conquista.';

test('catálogo: frase aprovada, categoria Conquistas, ambos os papéis, com as duas gravações', () => {
  const c = CONTEXT_CATALOG.ctx_achievement_unlocked;
  assert.equal(c.text, TEXT); assert.equal(c.role, 'both'); assert.equal(c.audio, true, 'MP3 das duas vozes integrado'); assert.equal(c.action, 'conquistas');
  assert.equal(categoryOfCue('ctx_achievement_unlocked'), 'achievements');
});

test('abertura do app: conquistas que já existem (mesmo recentes) são só referência, sem aviso', async () => {
  const h = setup(); h.ingest([h.row('d_trips_1'), h.row('d_trips_2')]); await flush(); await h.clock.tick(5 * MIN);
  assert.deepEqual(h.notices, []); assert.deepEqual(h.cues(), []); assert.equal(h.runtime.getSnapshot().lastNotice, null);
});

test('desbloqueio novo depois da abertura: fala UMA vez e mostra o aviso na tela', async () => {
  const h = setup(); h.ingest([h.row('d_trips_1')]); await flush();
  h.clock.now += 30_000; h.ingest([h.row('d_trips_2'), h.row('d_trips_1')]); await flush(); await h.clock.tick(2000);
  assert.deepEqual(h.cues(), ['ctx_achievement_unlocked']); assert.ok(String(h.transport.plays[0].dedupeKey ?? h.transport.plays[0].token).includes('ach|d_trips_2'), 'a fala é a do desbloqueio novo');
  assert.equal(h.notices.length, 1); assert.equal(h.notices[0].text, TEXT); assert.equal(h.notices[0].cue, 'ctx_achievement_unlocked'); assert.equal(h.notices[0].key, 'ach|d_trips_2');
  assert.equal(h.runtime.getSnapshot().lastNotice?.cue, 'ctx_achievement_unlocked'); assert.equal(h.runtime.getSnapshot().lastNotice?.text, TEXT);
  // Reabrir/reler o mesmo conjunto não repete.
  h.transport.finish(); await flush(); h.ingest([h.row('d_trips_2'), h.row('d_trips_1')]); await flush(); await h.clock.tick(10 * MIN);
  assert.equal(h.notices.length, 1); assert.equal(h.cues().length, 1);
});

test('se o áudio não estiver disponível: aviso só em texto, sem nenhuma outra voz, e sem repetir', async () => {
  const h = setup('driver', { noAudio: true }); h.ingest([]); await flush();
  h.ingest([h.row('d_trips_1')]); await flush(); await h.clock.tick(2000);
  assert.deepEqual(h.cues(), [], 'nada é falado sem a gravação'); assert.equal(h.notices.length, 1); assert.equal(h.notices[0].text, TEXT);
  assert.equal(h.runtime.getSnapshot().lastNotice?.cue, 'ctx_achievement_unlocked');
  h.ingest([h.row('d_trips_1')]); await flush(); await h.clock.tick(10 * MIN); assert.equal(h.notices.length, 1, 'não repete');
});

test('toque no aviso leva ao perfil certo: motorista ao dele, empresa ao da empresa', async () => {
  const d = setup('driver'); d.ingest([]); await flush(); d.ingest([d.row('d_trips_1')]); await flush(); await d.clock.tick(2000);
  assert.deepEqual(d.notices[0].action, { path: '/motorista/u1' });
  const a = setup('admin'); a.ingest([]); await flush(); a.ingest([a.row('c_jobs_1')]); await flush(); await a.clock.tick(2000);
  assert.deepEqual(a.notices[0].action, { path: '/empresa/c1' });
});

test('histórico importado (retroativo) nunca é anunciado, nem o de outro aparelho antigo', async () => {
  const h = setup(); h.ingest([]); await flush();
  h.ingest([h.row('d_trips_5', { retroactive: true }), h.row('d_veteran_1', { retroactive: true })]); await flush(); await h.clock.tick(5 * MIN);
  assert.deepEqual(h.notices, []); assert.equal(h.runtime.getSnapshot().lastNotice, null);
  // Desbloqueio antigo que só chegou agora (criado há mais de 10 minutos): também não é "novo".
  h.ingest([h.row('d_trips_6', { createdAtMs: h.clock.now - 30 * MIN })]); await flush(); await h.clock.tick(5 * MIN); assert.deepEqual(h.notices, []);
});

test('vários desbloqueios de uma vez (ex.: primeira viagem) viram UM aviso e não voltam depois', async () => {
  const h = setup(); h.ingest([]); await flush();
  h.ingest([h.row('d_trips_1'), h.row('d_best_day_1'), h.row('d_goal_day_1')]); await flush(); await h.clock.tick(2000);
  assert.equal(h.notices.length, 1, 'uma única mensagem'); assert.equal(h.cues().length, 1, 'uma única fala');
  h.transport.finish(); await flush(); await h.clock.tick(30 * MIN); assert.equal(h.notices.length, 1, 'os demais já contam como comunicados'); assert.equal(h.cues().length, 1);
});

test('categoria Conquistas desligada: nada aparece', async () => {
  const h = setup(); h.voice.updateSettings({ categories: { deadline: true, stalled: true, hr: true, payments: true, ranking: true, achievements: false } });
  h.ingest([]); await flush(); h.ingest([h.row('d_trips_1')]); await flush(); await h.clock.tick(2000);
  assert.deepEqual(h.notices, []); assert.deepEqual(h.cues(), []); assert.equal(h.runtime.getSnapshot().lastNotice, null);
});

test('assistente desligado ou acompanhamento desligado: nada aparece agora e nada surge depois', async () => {
  for (const noAudio of [false, true]) for (const change of [{ enabled: false }, { context: false }] as const) {
    const h = setup('driver', { noAudio }); h.ingest([]); await flush(); h.voice.updateSettings(change); h.ingest([h.row('d_trips_1')]); await flush(); await h.clock.tick(2000);
    assert.deepEqual(h.notices, [], JSON.stringify({ change, noAudio })); assert.deepEqual(h.cues(), []);
  }
});

test('reinício do app com a mesma memória: não repete o aviso já dado', async () => {
  const store = new Map<string, string>(); const a = setup('driver', { store }); a.ingest([]); await flush(); a.ingest([a.row('d_trips_1')]); await flush(); await a.clock.tick(2000); assert.equal(a.notices.length, 1);
  const b = setup('driver', { store, startAt: a.clock.now + 2 * MIN }); b.ingest([b.row('d_trips_1', { createdAtMs: a.clock.now })]); await flush(); await b.clock.tick(5 * MIN);
  assert.deepEqual(b.notices, [], 'a nova instância usa a abertura como referência e a memória lembra do que já foi comunicado');
});

test('empresa e motorista são isolados: conquista de um contexto não vira aviso em outro', async () => {
  const h = setup(); h.ingest([]); await flush();
  h.runtime.configure({ accountId: 'u1', role: 'admin', companyId: 'c1', simulatorKey: 'gto' }); await flush();
  h.ingest([h.row('d_trips_1')]); await flush(); await h.clock.tick(5 * MIN); assert.deepEqual(h.notices, [], 'primeira carga do novo contexto é referência');
});

console.log('PASS assistente × conquistas');
