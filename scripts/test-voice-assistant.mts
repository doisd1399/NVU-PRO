import assert from 'node:assert/strict';
import test from 'node:test';
import { VoiceAssistantController, normalizeVoiceSettings, voiceGain, DEFAULT_VOLUME, effectiveVolume, inQuietHours, VOICE_DEFAULTS, type VoicePlay, type VoiceScope, type VoiceTransport } from '../src/lib/voiceAssistantCore';
import { VOICE_CATALOG, GREETING_IDS } from '../src/lib/voiceCatalog';

class Clock {
  now = 1_000_000;
  next = 0;
  timers = new Map<number, { at: number; fn: () => void }>();
  set = (fn: () => void, ms: number) => { const id = ++this.next; this.timers.set(id, { at: this.now + ms, fn }); return id; };
  clear = (id: any) => { this.timers.delete(Number(id)); };
  async tick(ms: number) {
    const target = this.now + ms;
    for (;;) {
      const entry = [...this.timers].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
      if (!entry) break;
      this.now = entry[1].at; this.timers.delete(entry[0]); entry[1].fn();
      await flush();
    }
    this.now = target; await flush();
  }
}
const flush = async () => { for (let n = 0; n < 6; n++) await Promise.resolve(); };
class Transport implements VoiceTransport {
  plays: VoicePlay[] = [];
  active: { request: VoicePlay; done: (result: 'played' | 'skipped') => void } | null = null;
  blocked = false; stops = 0; configs: any[] = [];
  play(request: VoicePlay): ReturnType<VoiceTransport['play']> {
    assert.equal(this.active, null, 'another clip cannot start while speech is playing');
    this.plays.push(request);
    if (this.blocked) return Promise.resolve('blocked');
    request.onStart();
    return new Promise(done => { this.active = { request, done }; });
  }
  finish() { const old = this.active; this.active = null; old?.done('played'); }
  stop() { this.stops++; const old = this.active; this.active = null; old?.done('skipped'); }
  configure(settings: any, uid: string) { this.configs.push({ ...settings, uid }); }
}
const scope = (role: 'driver' | 'admin' = 'driver', companyId = 'company-a'): VoiceScope => ({ userId: 'driver-a', role, companyId, simulatorId: 'gto', route: `/${role}` });
function harness() {
  const clock = new Clock(), transport = new Transport(), store = new Map<string, string>();
  const create = () => new VoiceAssistantController({ transport, storage: () => ({ getItem: key => store.get(key) ?? null, setItem: (key, value) => { store.set(key, value); } }),
    now: () => clock.now, random: () => .31, setTimer: clock.set, clearTimer: clock.clear });
  const controller = create();
  const ready = async (role: 'driver' | 'admin' = 'driver') => { controller.setContext(scope(role)); await clock.tick(900); transport.finish(); await flush(); };
  return { clock, transport, store, create, controller, ready };
}

test('opens with one role-specific greeting after a stable 900ms, not on render', async () => {
  const h = harness(); h.controller.setContext(scope('admin')); await h.clock.tick(899); assert.equal(h.transport.plays.length, 0);
  await h.clock.tick(1); assert(h.transport.plays[0].cue.startsWith('admin_greet_'));
  assert.equal(h.controller.getSnapshot().busy, true);
});
test('new v2 catalog is selected by period, role and confirmed work state', async () => {
  for (const [role, state, hour, expected] of [
    ['driver', 'active', 8, 'driver_greet_morning_active'],
    ['driver', 'pending', 16, 'driver_greet_afternoon_job'],
    ['driver', 'idle', 22, 'driver_greet_night_idle'],
    ['admin', 'active', 8, 'admin_greet_morning_active'],
    ['admin', 'news', 16, 'admin_greet_afternoon_news'],
    ['admin', 'calm', 22, 'admin_greet_night_calm'],
  ] as const) {
    const h = harness(); h.clock.now = new Date(2026, 10, 13, hour, 0, 0).getTime();
    h.controller.setContext({ ...scope(role), greetingState: state, greetingReady: true });
    await h.clock.tick(900); assert.equal(h.transport.plays[0].cue, expected);
  }
});
test('pending work snapshot defers greeting until jobs become ready', async () => {
  const h = harness(); h.controller.setContext({ ...scope(), greetingReady: false });
  await h.clock.tick(900); assert.equal(h.transport.plays.length, 0);
  h.controller.setContext({ ...scope(), greetingReady: true, greetingState: 'pending' });
  await h.clock.tick(900); assert.equal(h.transport.plays.length, 1);
});
test('cada partida do app é uma nova abertura (a saudação toca de novo); voltar em poucos minutos não', async () => {
  const h = harness(); await h.ready(); const count = h.transport.plays.length;
  // Volta rápida (menos de 3 minutos fora): mesma sessão, sem nova saudação.
  h.controller.suspend(true); await h.clock.tick(2 * 60_000); h.controller.suspend(false); await h.clock.tick(900);
  assert.equal(h.transport.plays.length, count, 'voltar em 2 minutos não repete a saudação');
  // Reiniciar o app (outra instância com o mesmo armazenamento): nova abertura, a saudação toca de novo.
  h.controller.stop(); const restored = h.create(); restored.setContext(scope()); await h.clock.tick(900);
  assert.equal(h.transport.plays.length, count + 1, 'partida nova = abertura nova');
});
test('resuming after 30 minutes starts a new greeting session', async () => {
  const h = harness(); await h.ready(); h.controller.suspend(true); await h.clock.tick(30 * 60_000 + 1);
  h.controller.suspend(false); await h.clock.tick(900); assert.equal(h.transport.plays.length, 2);
});
test('admin and driver greeting pools are independent, never simultaneous', async () => {
  const h = harness(); await h.ready(); await h.clock.tick(8000);
  h.controller.setContext(scope('admin')); await h.clock.tick(900);
  assert(h.transport.plays.at(-1)!.cue.startsWith('admin_greet_')); assert.equal(h.transport.plays.length, 2);
});
test('page navigation no longer produces speech or queues behind a clip', async () => {
  const h = harness(); await h.ready('admin'); await h.clock.tick(61_000);
  h.controller.setContext({ ...scope('admin'), route: '/admin/assign' }, undefined);
  await h.clock.tick(900); assert.equal(h.transport.plays.length, 1);
});
test('a confirmed event waits for completion and the 8-second silence gap', async () => {
  const h = harness(); await h.ready(); await h.clock.tick(8000); h.controller.preview();
  h.controller.event('event_trip_saved', 'trip-a', { userId: 'driver-a', companyId: 'company-a' });
  assert.equal(h.transport.plays.length, 2); h.transport.finish(); await flush(); await h.clock.tick(7999);
  assert.equal(h.transport.plays.length, 2); await h.clock.tick(1); assert.equal(h.transport.plays.at(-1)!.cue, 'event_trip_saved');
});
test('same confirmed event is deduplicated across calls and remount', async () => {
  const h = harness(); await h.ready(); await h.clock.tick(8000);
  const event = () => h.controller.event('event_trip_saved', 'trip-a', { userId: 'driver-a', companyId: 'company-a' });
  assert.equal(event(), true); assert.equal(event(), false); h.transport.finish(); await flush(); await h.clock.tick(8000);
  assert.equal(event(), false); h.controller.stop(); const c = h.create(); c.setContext(scope()); await h.clock.tick(900);
  assert.equal(c.event('event_trip_saved', 'trip-a', { userId: 'driver-a', companyId: 'company-a' }), false);
});
test('only one pending event is kept and higher priority replaces it without interrupting', async () => {
  const h = harness(); await h.ready(); await h.clock.tick(8000); h.controller.preview();
  const current = h.transport.active;
  h.controller.event('event_new_job', 'job-a', scope()); h.controller.event('event_trip_failed', 'trip-a', scope());
  assert.equal(h.transport.active, current); h.transport.finish(); await flush(); await h.clock.tick(8000);
  assert.equal(h.transport.plays.at(-1)!.cue, 'event_trip_failed'); assert.equal(h.transport.plays.length, 3);
});
test('expired pending confirmations are discarded instead of replayed later', async () => {
  const h = harness(); await h.ready(); await h.clock.tick(8000); h.controller.preview();
  h.controller.event('event_trip_saved', 'old-trip', scope()); await h.clock.tick(21_000);
  h.transport.finish(); await flush(); await h.clock.tick(8000); assert.equal(h.transport.plays.length, 2);
});
test('changing company interrupts the current clip and discards stale pending speech', async () => {
  const h = harness(); await h.ready(); await h.clock.tick(8000); h.controller.preview(); const current = h.transport.active;
  assert.ok(current);
  h.controller.event('event_trip_saved', 'trip-a', scope()); h.controller.setContext(scope('driver', 'company-b'));
  assert.equal(h.transport.active, null, 'a fala da empresa anterior é interrompida'); await flush(); await h.clock.tick(10_000);
  assert.equal(h.transport.plays.length, 2, 'nada da fila anterior toca no novo contexto');
});
test('voice changes affect the next clip and leave the current voice playing', async () => {
  const h = harness(); await h.ready(); await h.clock.tick(8000); h.controller.preview(); const current = h.transport.active;
  h.controller.updateSettings({ voice: 'female' }); assert.equal(h.transport.active, current); assert.equal(current!.request.voice, 'male');
  h.transport.finish(); await flush(); h.controller.preview(); assert.equal(h.transport.plays.at(-1)!.voice, 'female');
});
test('mute stops playback, clears pending speech and prevents automatic and preview audio', async () => {
  const h = harness(); h.controller.setContext(scope()); await h.clock.tick(900);
  h.controller.event('event_trip_saved', 'trip-a', scope()); h.controller.updateSettings({ enabled: false });
  assert.equal(h.transport.active, null); await h.clock.tick(25_000); assert.equal(h.transport.plays.length, 1);
  assert.equal(h.controller.preview(), false); assert.equal(h.controller.event('event_trip_saved', 'trip-b', scope()), false);
});
test('logout and account switching stop and isolate preferences', async () => {
  const h = harness(); await h.ready(); h.controller.updateSettings({ voice: 'female', volume: .35 });
  h.controller.preview(); h.controller.setContext(null); assert.equal(h.transport.active, null);
  h.controller.setContext({ ...scope(), userId: 'driver-b' }); assert.equal(h.controller.getSnapshot().settings.voice, 'male');
  h.controller.setContext(scope()); assert.equal(h.controller.getSnapshot().settings.voice, 'female'); assert.equal(h.controller.getSnapshot().settings.volume, .35);
});
test('a browser autoplay block consumes no greeting and a gesture can retry it', async () => {
  const h = harness(); h.transport.blocked = true; h.controller.setContext(scope()); await h.clock.tick(900);
  assert.equal(h.controller.getSnapshot().needsInteraction, true); const cue = h.transport.plays[0].cue;
  h.transport.blocked = false; h.controller.onGesture(); await flush(); assert.equal(h.transport.plays[1].cue, cue);
});
test('quiet mode skips optional clips but keeps essential confirmed events', async () => {
  const h = harness(); await h.ready(); h.controller.updateSettings({ mode: 'quiet' }); await h.clock.tick(61_000);
  assert.equal(h.controller.event('event_trip_saved_b', 'trip-a', scope()), false);
  assert.equal(h.transport.plays.length, 1);
  assert.equal(h.controller.event('event_trip_saved', 'trip-a', scope()), true);
  assert.equal(h.transport.plays.length, 2);
});
test('route changes never cause narration in the v2 catalog', async () => {
  const h = harness(); await h.ready('admin'); await h.clock.tick(61_000);
  for (const [i, route] of ['/admin/assign', '/admin/fleet', '/driver/history', '/admin/parcerias'].entries()) {
    h.controller.setContext({ ...scope('admin'), route }, undefined); await h.clock.tick(900);
  }
  assert.equal(h.transport.plays.length, 1);
});
test('an external native clip occupies the same logical voice channel', async () => {
  const h = harness(); await h.ready(); await h.clock.tick(8000); h.controller.setExternalBusy(true);
  assert.equal(h.controller.preview(), false); h.controller.event('event_trip_saved', 'trip-a', scope());
  assert.equal(h.transport.plays.length, 1); h.controller.setExternalBusy(false); assert.equal(h.transport.plays.length, 2);
});
test('another user/company event cannot speak in the current session', async () => {
  const h = harness(); await h.ready(); await h.clock.tick(8000);
  assert.equal(h.controller.event('event_trip_saved', 'trip-a', { userId: 'driver-b', companyId: 'company-a' }), false);
  assert.equal(h.controller.event('event_trip_saved', 'trip-a', { userId: 'driver-a', companyId: 'company-b' }), false);
});
test('unavailable storage does not block startup or the operational interface', async () => {
  const clock = new Clock(), transport = new Transport();
  const c = new VoiceAssistantController({ transport, storage: () => { throw Error('quota'); }, now: () => clock.now, setTimer: clock.set, clearTimer: clock.clear });
  c.setContext(scope()); await clock.tick(900); assert.equal(transport.plays.length, 1); c.updateSettings({ volume: .4 });
});
test('settings validation and the full male/female greeting catalog are explicit', () => {
  assert.deepEqual(normalizeVoiceSettings({ enabled: false, voice: 'unknown' as any, volume: 10, mode: 'bad' as any }), { enabled: false, voice: 'male', volume: 1, mode: 'complete', context: true, assistant: 'interactive', categories: { deadline: true, stalled: true, hr: true, payments: true, ranking: true, achievements: true },
    maxVolume: 1, quietHours: { enabled: false, from: 22 * 60, to: 7 * 60 }, respectPhone: true, hourlyLimit: 12, categoryVolume: { deadline: 1, stalled: 1, hr: 1, payments: 1, ranking: 1, achievements: 1 } });
  // Padrão novo: 65% de volume e todas as categorias ligadas; categoria inválida volta a ligada, só `false` desliga.
  assert.equal(normalizeVoiceSettings({}).volume, .65);
  assert.deepEqual(normalizeVoiceSettings({ categories: { hr: false, ranking: 'x' as any } as any }).categories, { deadline: true, stalled: true, hr: false, payments: true, ranking: true, achievements: true });
  assert.equal(GREETING_IDS.admin.length, 9); assert.equal(GREETING_IDS.driver.length, 9); assert.equal(Object.keys(VOICE_CATALOG).length, 49);
});
test('public screens stay silent without disabling the persisted Pro voice preference', async () => {
  const h = harness(); h.controller.setContext(null);
  assert.equal(h.transport.configs.length, 0, 'initial unauthenticated render must not overwrite the Pro preference');
  h.controller.setContext({ ...scope(), route: '/help' }, undefined, false); await h.clock.tick(900);
  assert.equal(h.transport.plays.length, 0); assert.equal(h.transport.configs.at(-1).enabled, true);
  assert.equal(h.controller.event('event_trip_saved', 'trip-a', scope()), false);
  assert.equal(h.controller.preview(), true, 'an explicit preview remains possible for a signed-in user');
});

test('volume padrão 65% para todos e migração única de quem ainda estava num padrão anterior (20% ou 75%)', () => {
  const store = new Map<string, string>(); const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
  const key = (u: string, s: string) => `nvu.voice.v1.${encodeURIComponent(u)}.${s}`;
  const open = (userId: string) => { const clock = new Clock(), transport = new Transport(), c = new VoiceAssistantController({ transport, storage: () => storage, now: () => clock.now, setTimer: clock.set, clearTimer: clock.clear }); c.setContext({ ...scope(), userId }); return c; };
  assert.equal(DEFAULT_VOLUME, .65);
  // conta nova: 65%
  assert.equal(open('novo').getSnapshot().settings.volume, .65);
  // quem estava no padrão de 75% ou de 20% (sem nunca ter mexido): passa para 65% uma vez, mantendo o resto
  store.set(key('antigo', 'settings'), JSON.stringify({ enabled: true, voice: 'female', volume: .75, mode: 'quiet', context: true }));
  const migrated = open('antigo').getSnapshot().settings; assert.equal(migrated.volume, .65); assert.equal(migrated.voice, 'female'); assert.equal(migrated.mode, 'quiet');
  store.set(key('vinte', 'settings'), JSON.stringify({ enabled: true, voice: 'male', volume: .2, mode: 'complete', context: true }));
  assert.equal(open('vinte').getSnapshot().settings.volume, .65, 'o padrão anterior de 20% também vira 65%');
  // depois da migração o volume é da pessoa: escolher 20% ou 75% de propósito vale e é salvo
  const c = open('antigo'); c.updateSettings({ volume: .2 }); assert.equal(open('antigo').getSnapshot().settings.volume, .2, 'escolha da pessoa não é revertida');
  c.updateSettings({ volume: .75 }); assert.equal(open('antigo').getSnapshot().settings.volume, .75);
  // volume que a pessoa já tinha ajustado (qualquer outro valor) nunca é alterado
  store.set(key('ajustou', 'settings'), JSON.stringify({ enabled: true, voice: 'male', volume: .55, mode: 'complete', context: true }));
  assert.equal(open('ajustou').getSnapshot().settings.volume, .55);
});
test('o ajuste de volume e as demais preferências ficam salvos e voltam na próxima abertura', () => {
  const store = new Map<string, string>(); const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
  const open = (userId: string) => { const clock = new Clock(), transport = new Transport(), c = new VoiceAssistantController({ transport, storage: () => storage, now: () => clock.now, setTimer: clock.set, clearTimer: clock.clear }); c.setContext({ ...scope(), userId }); return c; };
  const first = open('pessoa'); first.updateSettings({ volume: .4, voice: 'female', mode: 'quiet', maxVolume: .7, hourlyLimit: 6, respectPhone: false, assistant: 'query',
    quietHours: { enabled: true, from: 21 * 60, to: 6 * 60 }, categories: { deadline: false, stalled: true, hr: true, payments: true, ranking: true, achievements: true } });
  const again = open('pessoa').getSnapshot().settings;
  assert.equal(again.volume, .4); assert.equal(again.voice, 'female'); assert.equal(again.mode, 'quiet'); assert.equal(again.maxVolume, .7); assert.equal(again.hourlyLimit, 6);
  assert.equal(again.respectPhone, false); assert.equal(again.assistant, 'query'); assert.deepEqual(again.quietHours, { enabled: true, from: 21 * 60, to: 6 * 60 }); assert.equal(again.categories.deadline, false);
  assert.equal(open('outra').getSnapshot().settings.volume, .65, 'cada conta tem as suas preferências');
});
test('volume escolhido segue curva perceptual: 20% fica bem mais baixo que amplitude linear, 100% continua no máximo', () => {
  assert.equal(voiceGain(1), 1); assert.equal(voiceGain(0), 0);
  assert.ok(Math.abs(voiceGain(.2) - .04) < 1e-9, '20% = 4% de amplitude (≈ -28 dB)');
  assert.ok(Math.abs(voiceGain(.5) - .25) < 1e-9);
  for (const value of [0, .05, .1, .2, .35, .5, .75, 1]) assert.ok(voiceGain(value) <= value + 1e-12, 'nunca mais alto que o valor escolhido');
  let previous = -1; for (let step = 0; step <= 20; step++) { const gain = voiceGain(step / 20); assert.ok(gain >= previous, 'sobe sempre com o controle'); previous = gain; }
  assert.equal(voiceGain(NaN), voiceGain(DEFAULT_VOLUME)); assert.ok(Math.abs(voiceGain(.65) - .4225) < 1e-9, '65% = 42,25% de amplitude'); assert.equal(voiceGain(7), 1); assert.equal(voiceGain(-3), 0);
});

// ───────── v107: teto, volume por categoria, horário de silêncio, limite por hora, histórico ─────────
test('configurações novas: padrões seguros e valores inválidos voltam ao padrão', () => {
  const d = normalizeVoiceSettings({});
  assert.deepEqual([d.maxVolume, d.respectPhone, d.hourlyLimit, d.quietHours.enabled, d.quietHours.from, d.quietHours.to], [1, true, 12, false, 22 * 60, 7 * 60]);
  assert.deepEqual(Object.values(d.categoryVolume), [1, 1, 1, 1, 1, 1]);
  const bad = normalizeVoiceSettings({ maxVolume: 5, hourlyLimit: 7, categoryVolume: { deadline: 0 } as any, quietHours: { enabled: true, from: 99999, to: -4 } });
  assert.equal(bad.maxVolume, 1); assert.equal(bad.hourlyLimit, 12, 'limite fora da lista volta ao padrão'); assert.equal(bad.categoryVolume.deadline, .25, 'categoria nunca fica muda por engano: mínimo 25%');
  assert.deepEqual(bad.quietHours, { enabled: true, from: 1439, to: 0 });
  assert.equal(normalizeVoiceSettings({ maxVolume: .02 }).maxVolume, .1);
});
test('volume efetivo: teto vale sobre o controle e a categoria multiplica', () => {
  const base = { ...VOICE_DEFAULTS, volume: .8, maxVolume: .5, categoryVolume: { ...VOICE_DEFAULTS.categoryVolume, ranking: .5, deadline: 1 } };
  assert.equal(effectiveVolume(base, 'ctx_rank_up' as any), .25, 'teto 50% e ranking 50%: 0,5 × 0,5');
  assert.equal(effectiveVolume({ ...base, maxVolume: 1 }, 'ctx_rank_up' as any), .4);
  assert.equal(effectiveVolume(base, 'driver_greeting_1' as any), .5, 'fala sem categoria só sofre o teto');
});
test('horário de silêncio: faixa simples, virada de dia e desligado', () => {
  const at = (h: number, m = 0) => new Date(2026, 10, 16, h, m).getTime();
  const night = { enabled: true, from: 22 * 60, to: 7 * 60 };
  assert.equal(inQuietHours(night, at(23)), true); assert.equal(inQuietHours(night, at(3)), true); assert.equal(inQuietHours(night, at(7)), false); assert.equal(inQuietHours(night, at(12)), false); assert.equal(inQuietHours(night, at(21, 59)), false); assert.equal(inQuietHours(night, at(22)), true);
  const lunch = { enabled: true, from: 12 * 60, to: 13 * 60 }; assert.equal(inQuietHours(lunch, at(12, 30)), true); assert.equal(inQuietHours(lunch, at(13)), false);
  assert.equal(inQuietHours({ ...night, enabled: false }, at(23)), false); assert.equal(inQuietHours({ enabled: true, from: 600, to: 600 }, at(10)), false, 'início = fim não silencia o dia todo');
});
test('silêncio: a fala automática some, mas o exemplo, o pedido do usuário e as confirmações do Modo Pro continuam', async () => {
  const h = harness(); h.clock.now = new Date(2026, 10, 16, 23, 0, 0).getTime();
  h.controller.setContext(scope('driver')); h.controller.updateSettings({ quietHours: { enabled: true, from: 22 * 60, to: 7 * 60 } });
  await h.clock.tick(900); assert.equal(h.transport.plays.length, 0, 'saudação automática não toca no horário de silêncio');
  assert.equal(h.controller.preview(), true, 'exemplo pedido pelo usuário toca'); h.transport.finish(); await flush();
  await h.clock.tick(9_000);
  assert.equal(h.controller.event('event_trip_saved', 'trip-1', { userId: 'driver-a', companyId: 'company-a', simulatorId: 'gto' }), true, 'confirmação do Modo Pro é essencial');
  assert.equal(h.transport.plays.at(-1)!.essential, true); h.transport.finish(); await flush();
  await h.clock.tick(9_000);
  assert.equal(h.controller.event('event_new_job', 'job-1', { userId: 'driver-a', companyId: 'company-a', simulatorId: 'gto' }), false, 'aviso comum fica só na tela');
  h.controller.updateSettings({ quietHours: { enabled: false, from: 0, to: 0 } }); await h.clock.tick(9_000);
  assert.equal(h.controller.event('event_new_job', 'job-2', { userId: 'driver-a', companyId: 'company-a', simulatorId: 'gto' }), true, 'fora do silêncio volta a falar');
});
test('limite por hora: só as falas automáticas contam e a janela é de 60 minutos', async () => {
  const h = harness(); h.controller.setContext(scope('driver')); h.controller.updateSettings({ hourlyLimit: 6 });
  await h.clock.tick(900); h.transport.finish(); await flush(); // saudação conta 1
  const scopeArg = { userId: 'driver-a', companyId: 'company-a', simulatorId: 'gto' };
  let spoken = 1;
  for (let i = 0; i < 10; i++) {
    await h.clock.tick(9_000);
    if (h.controller.event('event_new_job', `job-${i}`, scopeArg)) { spoken++; h.transport.finish(); await flush(); }
  }
  assert.equal(spoken, 6, 'no máximo 6 falas automáticas na hora');
  await h.clock.tick(9_000);
  assert.equal(h.controller.event('event_trip_saved', 'trip-x', scopeArg), true, 'confirmação essencial passa mesmo com o limite estourado'); h.transport.finish(); await flush();
  assert.equal(h.controller.preview(), true, 'exemplo também'); h.transport.finish(); await flush();
  await h.clock.tick(61 * 60_000);
  assert.equal(h.controller.event('event_new_job', 'job-late', scopeArg), true, 'passada a hora, volta a falar');
});
test('sem limite (0): nunca bloqueia por quantidade', async () => {
  const h = harness(); h.controller.setContext(scope('driver')); h.controller.updateSettings({ hourlyLimit: 0 }); await h.clock.tick(900); h.transport.finish(); await flush();
  let spoken = 0; for (let i = 0; i < 25; i++) { await h.clock.tick(9_000); if (h.controller.event('event_new_job', `j-${i}`, { userId: 'driver-a', companyId: 'company-a', simulatorId: 'gto' })) { spoken++; h.transport.finish(); await flush(); } }
  assert.equal(spoken, 25);
});
test('cada fala toca com o volume efetivo (teto e categoria) e vai para o histórico com o motivo', async () => {
  const h = harness(); h.controller.setContext(scope('driver')); h.controller.updateSettings({ volume: .8, maxVolume: .5 });
  await h.clock.tick(900); assert.equal(h.transport.plays[0].volume, .5, 'teto de 50% vale na saudação'); h.transport.finish(); await flush();
  h.controller.preview(); h.transport.finish(); await flush();
  const history = h.controller.getHistory(); assert.equal(history.length, 2);
  assert.equal(history[0].reason, 'Exemplo que você pediu'); assert.equal(history[1].reason, 'Saudação'); assert.ok(history[0].at >= history[1].at, 'mais recente primeiro');
  const again = h.create(); again.setContext(scope('driver')); assert.equal(again.getHistory().length, 2, 'o histórico sobrevive a reabrir o app');
  for (let i = 0; i < 30; i++) { h.controller.preview(); h.transport.finish(); await flush(); }
  assert.equal(h.controller.getHistory().length, 20, 'guarda só as últimas 20');
});

test('v108: pedido do usuário (resumo/exemplo) e boletim logo após a saudação seguem sem o intervalo de 8 s também no Android (chain)', async () => {
  const h = harness(); await h.ready(); await h.clock.tick(500);
  assert.equal(h.controller.preview(), true);
  assert.equal(h.transport.plays.at(-1)!.chain, true, 'exemplo pedido não espera o intervalo mínimo no Android');
  h.transport.finish(); await flush();
  const result = h.controller.speakSummary([{ cue: 'ctx_summary_quiet' as any }]);
  if (result === 'started') assert.equal(h.transport.plays.at(-1)!.chain, true, 'resumo pedido não espera o intervalo mínimo no Android');
});
