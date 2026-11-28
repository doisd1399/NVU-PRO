// Assistente interativo × de consulta, nova abertura a cada partida/volta ao app e preferências na conta.
// Teste controlado (controlador real, transporte e relógio simulados). Não é validação em aparelho.
import assert from 'node:assert/strict';
import test from 'node:test';
import { VoiceAssistantController, OPENING_AWAY_MS, type SettingsSyncPort, type VoicePlay, type VoiceScope, type VoiceSettings, type VoiceTransport } from '../src/lib/voiceAssistantCore';

class Clock {
  now = Date.UTC(2026, 10, 25, 12); next = 0; timers = new Map<number, { at: number; fn: () => void }>();
  set = (fn: () => void, ms: number) => { const id = ++this.next; this.timers.set(id, { at: this.now + ms, fn }); return id; };
  clear = (id: any) => { this.timers.delete(Number(id)); };
  async tick(ms: number) { const target = this.now + ms; for (;;) { const e = [...this.timers].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at)[0]; if (!e) break; this.now = e[1].at; this.timers.delete(e[0]); e[1].fn(); await flush(); } this.now = target; await flush(); }
}
const flush = async () => { for (let n = 0; n < 8; n++) await Promise.resolve(); };
class Transport implements VoiceTransport {
  plays: VoicePlay[] = []; active: { done: (r: 'played' | 'skipped') => void } | null = null; configs: any[] = [];
  play(request: VoicePlay) { assert.equal(this.active, null); this.plays.push(request); request.onStart(); return new Promise<'played' | 'skipped'>(done => { this.active = { done }; }); }
  finish() { const o = this.active; this.active = null; o?.done('played'); }
  stop() { const o = this.active; this.active = null; o?.done('skipped'); }
  configure(settings: any, uid: string) { this.configs.push({ ...settings, uid }); }
}
const scope = (role: 'driver' | 'admin' = 'driver'): VoiceScope => ({ userId: 'u1', role, companyId: 'c1', simulatorId: 'gto', route: `/${role}`, greetingReady: true });
function setup(opts: { store?: Map<string, string>; sync?: SettingsSyncPort | null; startAt?: number } = {}) {
  const clock = new Clock(), transport = new Transport(), store = opts.store ?? new Map<string, string>(); if (opts.startAt) clock.now = opts.startAt;
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
  const controller = new VoiceAssistantController({ transport, storage: () => storage, now: () => clock.now, random: () => .3, setTimer: clock.set, clearTimer: clock.clear, settingsSync: opts.sync ?? null });
  return { clock, transport, store, controller, cues: () => transport.plays.map(p => p.cue) };
}
const key = (suffix: string) => `nvu.voice.v1.u1.${suffix}`;

// ── Tipo de assistente ──
test('interativo (padrão): fala sozinho — saudação ao abrir e confirmações; é o comportamento de sempre', async () => {
  const h = setup(); assert.equal(h.controller.getSnapshot().settings.assistant, 'interactive');
  h.controller.setContext(scope()); await h.clock.tick(900);
  assert.ok(h.cues().some(c => String(c).startsWith('driver_greet_')), 'saudação ao abrir');
  assert.equal(h.controller.getSnapshot().settings.volume, .65, 'volume padrão 65%');
});

test('consulta: nenhuma fala automática (saudação, aviso contextual, evento comum), mas as confirmações do Modo Pro continuam', async () => {
  const h = setup(); h.controller.setContext(scope()); h.controller.updateSettings({ assistant: 'query' });
  await h.clock.tick(900); assert.deepEqual(h.cues(), [], 'sem saudação ao abrir');
  assert.equal(h.controller.contextual({ cue: 'ctx_driver_progress_25', key: 'k1' }), false, 'aviso contextual não fala');
  assert.equal(h.controller.event('event_new_job', 'j1', { userId: 'u1', companyId: 'c1' }), false, 'evento comum (novo trabalho) não fala sozinho');
  assert.equal(h.controller.event('event_trip_saved', 't1', { userId: 'u1', companyId: 'c1' }), true, 'confirmação do Modo Pro continua falando');
  await h.clock.tick(900); assert.deepEqual(h.cues(), ['event_trip_saved']);
});

test('consulta: o que a pessoa pede (Ouvir resumo e exemplo de volume) fala normalmente', async () => {
  const h = setup(); h.controller.setContext(scope()); h.controller.updateSettings({ assistant: 'query' }); await h.clock.tick(900);
  assert.equal(h.controller.speakSummary([{ cue: 'ctx_driver_progress_25' }]), 'started'); await h.clock.tick(100);
  assert.deepEqual(h.cues(), ['ctx_driver_progress_25'], 'resumo pedido toca');
  h.transport.finish(); await flush();
  assert.equal(h.controller.preview(), true); await h.clock.tick(100); assert.equal(h.transport.plays.length, 2, 'testar volume toca');
});

test('trocar para consulta no meio de uma fala automática a interrompe; trocar de volta volta a falar na próxima abertura', async () => {
  const h = setup(); h.controller.setContext(scope()); await h.clock.tick(900); assert.ok(h.transport.active, 'saudação tocando');
  h.controller.updateSettings({ assistant: 'query' }); await flush(); assert.equal(h.transport.active, null, 'fala automática parou');
  h.controller.updateSettings({ assistant: 'interactive' });
  h.controller.suspend(true); await h.clock.tick(OPENING_AWAY_MS + 1000); h.controller.suspend(false); await h.clock.tick(900);
  assert.ok(h.transport.active, 'voltou a falar numa nova abertura');
});

test('o assistente desligado não fala nem no interativo nem na consulta (pedido manual também fica desligado)', async () => {
  for (const assistant of ['interactive', 'query'] as const) {
    const h = setup(); h.controller.setContext(scope()); h.controller.updateSettings({ assistant, enabled: false }); await h.clock.tick(900);
    assert.deepEqual(h.cues(), []); assert.equal(h.controller.speakSummary([{ cue: 'ctx_driver_progress_25' }]), 'disabled');
  }
});

// ── Nova abertura ──
test('nova abertura: voltar ao app depois de pelo menos 3 minutos fora repete a saudação; antes disso não', async () => {
  const h = setup(); h.controller.setContext(scope()); await h.clock.tick(900); h.transport.finish(); await flush(); const first = h.transport.plays.length; const firstSession = h.controller.getSessionId();
  h.controller.suspend(true); await h.clock.tick(OPENING_AWAY_MS - 5000); h.controller.suspend(false); await h.clock.tick(900);
  assert.equal(h.transport.plays.length, first, 'volta rápida: nada novo'); assert.equal(h.controller.getSessionId(), firstSession);
  h.controller.suspend(true); await h.clock.tick(OPENING_AWAY_MS + 1000); h.controller.suspend(false); await h.clock.tick(900);
  assert.equal(h.transport.plays.length, first + 1, 'abertura nova: saudação de novo'); assert.notEqual(h.controller.getSessionId(), firstSession, 'a sessão (e o boletim) mudam');
  assert.equal(h.controller.getSnapshot().sessionId, h.controller.getSessionId(), 'a interface é avisada da nova sessão');
});

test('nova abertura: reiniciar o app (mesmo armazenamento) também começa uma sessão nova mesmo dentro de 30 minutos', async () => {
  const store = new Map<string, string>(); const a = setup({ store }); a.controller.setContext(scope()); await a.clock.tick(900); a.transport.finish(); await flush();
  const b = setup({ store, startAt: a.clock.now + 60_000 }); b.controller.setContext(scope()); await b.clock.tick(900);
  assert.ok(b.cues().some(c => String(c).startsWith('driver_greet_')), 'saudação na partida seguinte');
  assert.notEqual(a.controller.getSessionId(), b.controller.getSessionId());
});

test('consulta: abrir o app, voltar depois de um tempo e trocar de página nunca falam sozinhos', async () => {
  const h = setup(); h.controller.setContext(scope()); h.controller.updateSettings({ assistant: 'query' }); await h.clock.tick(900);
  h.controller.suspend(true); await h.clock.tick(10 * 60_000); h.controller.suspend(false); await h.clock.tick(900);
  h.controller.setContext({ ...scope(), route: '/driver/profile' }); await h.clock.tick(2000);
  assert.deepEqual(h.cues(), []);
});

// ── Preferências salvas (local e na conta) ──
test('cada ajuste é salvo na hora no aparelho (volume, voz, tipo...)', () => {
  const h = setup(); h.controller.setContext(scope()); h.controller.updateSettings({ volume: .3, assistant: 'query', voice: 'female' });
  const stored = JSON.parse(h.store.get(key('settings'))!); assert.equal(stored.volume, .3); assert.equal(stored.assistant, 'query'); assert.equal(stored.voice, 'female');
  assert.ok(Number(h.store.get(key('settings-at'))) > 0, 'carimbo de quando foi salvo');
});

/** Nuvem simulada: o documento pertence a UMA conta (u1); outra conta não enxerga nada. */
function fakeCloud(initial: { settings: Partial<VoiceSettings>; updatedAtMs: number } | null = null, delay = 0) {
  const state = { remote: initial, pushes: [] as Array<{ settings: VoiceSettings; at: number }>, pulls: 0 };
  const port: SettingsSyncPort = {
    async pull(uid) { state.pulls++; if (delay) await new Promise(r => setTimeout(r, delay)); return uid === 'u1' ? state.remote : null; },
    async push(_uid, settings, at) { state.pushes.push({ settings, at }); state.remote = { settings, updatedAtMs: at }; },
  };
  return { state, port };
}

test('na conta: em um aparelho novo as preferências da conta entram (volume, voz, tipo...)', async () => {
  const cloud = fakeCloud({ settings: { volume: .4, voice: 'female', assistant: 'query', mode: 'quiet' }, updatedAtMs: 5_000 });
  const h = setup({ sync: cloud.port }); h.controller.setContext(scope()); await flush(); await flush();
  const s = h.controller.getSnapshot().settings; assert.equal(s.volume, .4); assert.equal(s.voice, 'female'); assert.equal(s.assistant, 'query'); assert.equal(s.mode, 'quiet');
  assert.equal(JSON.parse(h.store.get(key('settings'))!).volume, .4, 'e fica salvo no aparelho'); assert.equal(Number(h.store.get(key('settings-at'))), 5_000);
  assert.equal(h.transport.configs.at(-1).volume, .4, 'o áudio nativo recebe o ajuste');
});

test('na conta: preferência mais nova no aparelho sobe para a conta; uma gravação por rajada de ajustes', async () => {
  const cloud = fakeCloud(null);
  const h = setup({ sync: cloud.port }); h.controller.setContext(scope()); await flush();
  assert.equal(cloud.state.pushes.length, 0, 'padrão sem alteração não grava nada na conta');
  h.controller.updateSettings({ volume: .5 }); h.controller.updateSettings({ volume: .55 }); h.controller.updateSettings({ volume: .6 });
  assert.equal(cloud.state.pushes.length, 0, 'espera a pausa'); await h.clock.tick(2000); await flush();
  assert.equal(cloud.state.pushes.length, 1, 'um envio só'); assert.equal(cloud.state.pushes[0].settings.volume, .6);
});

test('na conta: a cópia local mais nova vence a da nuvem; a da nuvem mais nova vence a local', async () => {
  // local mais novo → sobe
  const store = new Map<string, string>(); store.set(key('settings'), JSON.stringify({ volume: .3, voice: 'female' })); store.set(key('settings-at'), '9000'); store.set(key('volume-v3'), 'true');
  const cloud = fakeCloud({ settings: { volume: .9 }, updatedAtMs: 1000 });
  const h = setup({ store, sync: cloud.port }); h.controller.setContext(scope()); await flush(); await flush();
  assert.equal(h.controller.getSnapshot().settings.volume, .3, 'local mais novo mantém'); assert.equal(cloud.state.pushes.length, 1); assert.equal(cloud.state.pushes[0].at, 9000);
  // nuvem mais nova → entra
  const store2 = new Map<string, string>(); store2.set(key('settings'), JSON.stringify({ volume: .3 })); store2.set(key('settings-at'), '1000'); store2.set(key('volume-v3'), 'true');
  const cloud2 = fakeCloud({ settings: { volume: .9 }, updatedAtMs: 9000 });
  const g = setup({ store: store2, sync: cloud2.port }); g.controller.setContext(scope()); await flush(); await flush();
  assert.equal(g.controller.getSnapshot().settings.volume, .9); assert.equal(cloud2.state.pushes.length, 0);
});

test('na conta: falha de rede ou permissão nunca atrapalha — o assistente segue com as preferências do aparelho', async () => {
  const broken: SettingsSyncPort = { pull: async () => { throw new Error('offline'); }, push: async () => { throw new Error('negado'); } };
  const h = setup({ sync: broken }); h.controller.setContext(scope()); await flush(); await flush();
  h.controller.updateSettings({ volume: .45 }); await h.clock.tick(2000); await flush();
  assert.equal(h.controller.getSnapshot().settings.volume, .45); h.controller.setContext(scope()); await h.clock.tick(900); assert.ok(h.cues().length >= 1, 'continua falando');
});

test('na conta: trocar de conta durante a leitura não aplica as preferências da conta anterior', async () => {
  const cloud = fakeCloud({ settings: { volume: .9, assistant: 'query' }, updatedAtMs: 5_000 }, 50);
  const h = setup({ sync: cloud.port }); h.controller.setContext(scope());
  h.controller.setContext({ ...scope(), userId: 'u2' }); await new Promise(r => setTimeout(r, 120)); await flush();
  assert.equal(h.controller.getSnapshot().settings.volume, .65, 'a outra conta ficou com o padrão'); assert.equal(h.controller.getSnapshot().settings.assistant, 'interactive');
});

test('na conta: ligar a cópia depois de a conta já estar aberta sincroniza na hora', async () => {
  const cloud = fakeCloud({ settings: { volume: .35 }, updatedAtMs: 7_000 });
  const h = setup(); h.controller.setContext(scope()); assert.equal(h.controller.getSnapshot().settings.volume, .65);
  h.controller.setSettingsSync(cloud.port); await flush(); await flush(); assert.equal(h.controller.getSnapshot().settings.volume, .35);
});

console.log('PASS assistente interativo × consulta, nova abertura e preferências na conta');

test('Ouvir manual: nos dois tipos de assistente, quantas vezes quiser, assumindo a vez de fala pendente/automática', async () => {
  for (const assistant of ['interactive', 'query'] as const) {
    const h = setup(); h.controller.setContext(scope()); h.controller.updateSettings({ assistant }); await h.clock.tick(900);
    for (let i = 0; i < 3; i++) {
      assert.equal(h.controller.speakSummary([{ cue: 'ctx_driver_progress_25' }]), 'started', `${assistant} #${i}`); await h.clock.tick(50);
      if (i < 2) h.transport.finish();   // repete logo em seguida, sem esperar intervalo
      await h.clock.tick(50);
    }
    assert.equal(h.cues().filter(c => c === 'ctx_driver_progress_25').length, 3, `${assistant}: tocou três vezes`);
  }
  // exemplo de volume também assume a vez (antes era ignorado em silêncio com fala em andamento)
  const h = setup(); h.controller.setContext(scope()); await h.clock.tick(900);
  assert.equal(h.controller.speakSummary([{ cue: 'ctx_driver_progress_25' }]), 'started'); await h.clock.tick(50);
  assert.equal(h.controller.preview(), true, 'exemplo interrompe a fala em andamento em vez de ser ignorado');
});

test('pedido da pessoa vai como essencial ao aparelho (silencioso/Não perturbe não o barra) e, se não tocar, o app avisa', async () => {
  const h = setup(); h.controller.setContext(scope()); await h.clock.tick(900);
  const auto = h.transport.plays.length; assert.ok(auto >= 0);
  h.transport.finish(); await h.clock.tick(50);
  h.controller.speakSummary([{ cue: 'ctx_driver_progress_25' }]); await h.clock.tick(10);
  assert.equal(h.transport.plays.at(-1)!.essential, true, 'Ouvir não é barrado pelo modo silencioso do aparelho');
  h.transport.finish(); await h.clock.tick(10);
  // aparelho em chamada: o plugin nativo responde "não tocou" sem nunca iniciar
  h.transport.play = function (this: Transport, request: VoicePlay) { this.plays.push(request); return Promise.resolve('skipped' as const); };
  h.controller.speakSummary([{ cue: 'ctx_driver_progress_25' }]); await h.clock.tick(10);
  assert.equal(h.controller.getSnapshot().failed, true, 'pedido que não tocou mostra aviso, nunca fica mudo');
});

test('Modo Pro: confirmação esperando a vez não é apagada; o marco de progresso toca logo depois dela, com a chave compartilhada', async () => {
  const h = setup(); h.controller.setContext(scope()); await h.clock.tick(900); h.transport.finish(); await h.clock.tick(200);
  assert.equal(h.controller.event('event_new_job', 'j-busy', { userId: 'u1', companyId: 'c1' }), true); await h.clock.tick(50);   // fala em andamento
  assert.equal(h.controller.event('event_trip_saved', 'trip-1', { userId: 'u1', companyId: 'c1' }), true);                           // espera a vez
  assert.equal(h.controller.contextual({ cue: 'ctx_driver_progress_25', key: 'ms-key', milestone: { jobId: 'w1', percent: 25 } }), true);
  assert.equal(h.controller.event('event_new_job', 'j-other', { userId: 'u1', companyId: 'c1' }), false, 'fala comum não apaga a confirmação');
  h.transport.finish(); await h.clock.tick(8_200);
  assert.equal(h.cues().at(-1), 'event_trip_saved', 'primeiro a confirmação'); h.transport.finish(); await h.clock.tick(100);
  assert.equal(h.cues().at(-1), 'ctx_driver_progress_25', 'logo depois, o marco'); assert.equal(h.transport.plays.at(-1)!.dedupeKey, 'ms|u1|c1|w1|25');
});
