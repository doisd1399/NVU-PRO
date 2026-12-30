// Runtime completo (motor + memória + controlador real) com transporte e relógio simulados. Teste controlado, não validação em aparelho.
import assert from 'node:assert/strict';
import test from 'node:test';
import { VoiceAssistantController, type VoicePlay, type VoiceScope, type VoiceTransport } from '../src/lib/voiceAssistantCore.ts';
import { AssistantRuntime } from '../src/lib/assistant/runtime.ts';

const HOUR = 3_600_000;
class Clock {
  now = Date.UTC(2026, 10, 16, 12); next = 0; timers = new Map<number, { at: number; fn: () => void }>();
  set = (fn: () => void, ms: number) => { const id = ++this.next; this.timers.set(id, { at: this.now + ms, fn }); return id; };
  clear = (id: any) => { this.timers.delete(Number(id)); };
  async tick(ms: number) { const target = this.now + ms; for (;;) { const e = [...this.timers].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at)[0]; if (!e) break; this.now = e[1].at; this.timers.delete(e[0]); e[1].fn(); await flush(); } this.now = target; await flush(); }
}
const flush = async () => { for (let n = 0; n < 8; n++) await Promise.resolve(); };
class Transport implements VoiceTransport {
  plays: VoicePlay[] = []; active: { done: (r: 'played' | 'skipped') => void } | null = null;
  play(request: VoicePlay) { assert.equal(this.active, null); this.plays.push(request); request.onStart(); return new Promise<'played' | 'skipped'>(done => { this.active = { done }; }); }
  finish() { const o = this.active; this.active = null; o?.done('played'); }
  stop() { const o = this.active; this.active = null; o?.done('skipped'); }
}
function setup(role: 'driver' | 'admin' = 'driver', company = 'c1', sim = 'gto', shared?: Map<string, string>, startAt?: number) {
  const clock = new Clock(), transport = new Transport(), store = shared ?? new Map<string, string>(); if (startAt) clock.now = startAt;
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
  const voice = new VoiceAssistantController({ transport, storage: () => storage, now: () => clock.now, random: () => .3, setTimer: clock.set, clearTimer: clock.clear });
  const runtime = new AssistantRuntime(voice);
  const enter = (r = role, c = company, s = sim) => {
    const ctx: VoiceScope = { userId: 'u1', role: r, companyId: c, simulatorId: s, route: `/${r}`, greetingReady: false };
    voice.setContext(ctx); runtime.configure({ accountId: 'u1', role: r, companyId: c, simulatorKey: s }, { now: () => clock.now, storage: () => storage, online: () => true, pendingSync: () => 0 });
  };
  enter();
  const job = (patch: Record<string, any> = {}) => ({ id: 'w1', companyId: 'c1', driverId: 'u1', simulatorId: 'gto', status: 'active', contractName: 'Frete Norte', totalDeliveries: 10, progress: 0,
    startedAt: clock.now - 2 * HOUR, dueAt: clock.now + 10 * HOUR, ...patch });
  return { clock, transport, voice, runtime, enter, job, cues: () => transport.plays.map(p => p.cue), jobs: (rows: any[]) => runtime.ingest('jobs', { loaded: true, rows, synchronized: true }) };
}

test('fluxo completo: mudança real → fila → fala → comunicado só ao iniciar → sem repetir', async () => {
  const h = setup(); h.jobs([h.job({ progress: 2 })]); await flush(); assert.deepEqual(h.cues(), [], 'primeira carga silenciosa');
  h.jobs([h.job({ progress: 3 })]); await flush(); await h.clock.tick(1000);
  assert.deepEqual(h.cues(), ['ctx_driver_progress_25']); assert.equal(h.runtime.getSnapshot().lastNotice?.cue, 'ctx_driver_progress_25');
  h.transport.finish(); await flush(); h.jobs([h.job({ progress: 3 })]); await h.clock.tick(120_000); assert.deepEqual(h.cues(), ['ctx_driver_progress_25'], 'não repete ao reconectar/renderizar de novo');
});
test('aviso resolvido durante a espera do canal não toca (revalidação antes de falar)', async () => {
  const h = setup(); h.jobs([h.job({ progress: 2 })]); h.jobs([h.job({ progress: 3 })]); await flush(); h.transport.finish(); await flush();
  h.jobs([h.job({ progress: 6 })]); // marco 50 na fila (canal em intervalo)
  h.jobs([h.job({ progress: 4 })]); // correção: voltou abaixo de 50
  await h.clock.tick(30_000); assert.deepEqual(h.cues(), ['ctx_driver_progress_25'], 'marco 50 foi descartado');
});
test('troca de empresa/papel/simulador: interrompe, limpa e isola', async () => {
  for (const [r, c, s] of [['driver', 'c2', 'gto'], ['admin', 'c1', 'gto'], ['driver', 'c1', 'ets2']] as const) {
    const h = setup(); h.jobs([h.job({ progress: 2 })]); h.jobs([h.job({ progress: 3 })]); await flush(); assert.ok(h.transport.active);
    h.enter(r, c, s); await flush();
    assert.equal(h.transport.active, null); assert.deepEqual(h.runtime.scope(), { accountId: 'u1', role: r, companyId: c, simulatorKey: s });
    assert.equal(h.runtime.getSnapshot().lastNotice, null, 'detalhes do contexto anterior limpos');
    h.jobs([h.job({ progress: 6 })]); await h.clock.tick(30_000); assert.equal(h.cues().length, 1, 'dados do contexto antigo não geram fala no novo');
  }
});
test('sem conta/empresa: nenhum motor, nenhum áudio, botões indisponíveis', async () => {
  const h = setup(); h.runtime.configure(null); assert.equal(h.runtime.getSnapshot().active, false);
  const r = h.runtime.request('work'); assert.equal(r.result, 'unavailable'); assert.equal(r.summary.items.length, 0);
});
test('"Ouvir meu trabalho": detalhes reais, fala o resumo e "Parar" interrompe', async () => {
  const h = setup(); h.jobs([h.job({ progress: 5, startedAt: h.clock.now - 4 * HOUR, dueAt: h.clock.now + 20 * HOUR })]);
  const { summary, result } = h.runtime.request('work'); await flush();
  assert.equal(result, 'started'); assert.equal(summary.items[0].cue, 'ctx_driver_half_time_available'); assert.deepEqual(h.cues(), ['ctx_driver_half_time_available']);
  assert.ok(summary.items[0].details.some(d => d.includes('50%'))); assert.equal(summary.items[0].action.path, '/driver/profile?current=1');
  h.runtime.stopSpeaking(); await flush(); assert.equal(h.transport.active, null);
  assert.equal(h.runtime.request('ranking').result === 'loading', true, 'ranking sem observação oficial: não inventa posição');
});
test('"O que precisa de atenção" não toca quando não há nada comprovado', async () => {
  const h = setup(); h.jobs([h.job({ progress: 2 })]); const r = h.runtime.request('attention'); await flush(); assert.equal(h.cues().length, 0); assert.notEqual(r.result, 'started');
});
test('empresário: resumo da empresa em até 3 frases, ação filtrada e Modo Pro ocupado não é cortado', async () => {
  const h = setup('admin'); const n = h.clock.now;
  const w = (id: string, p: Record<string, any>) => h.job({ id, driverId: 'd' + id, ...p });
  h.jobs([w('w1', { progress: 2, startedAt: n - 5 * HOUR, dueAt: n - HOUR }), w('w2', { progress: 10, status: 'awaiting_completion' })]);
  h.voice.setExternalBusy(true); assert.equal(h.runtime.request('company').result, 'busy'); h.voice.setExternalBusy(false);
  const r = h.runtime.request('company'); await flush(); assert.equal(r.result, 'started');
  assert.deepEqual(r.summary.items.map(i => i.cue), ['ctx_admin_work_overdue', 'ctx_admin_ready_to_finish']);
  assert.deepEqual((r.summary.items[0].action.state as any).filterIds, ['w1']);
  h.transport.finish(); await flush(); assert.equal(h.cues().length, 2, 'segunda frase em sequência');
});
test('falas originais cobertas só são filtradas com acompanhamento ligado e fonte carregada; Modo Pro nunca', async () => {
  const h = setup(); assert.equal(h.runtime.covers('event_job_completed'), false, 'antes da primeira carga a original continua valendo');
  h.jobs([h.job()]); assert.equal(h.runtime.covers('event_job_completed'), true);
  assert.equal(h.voice.event('event_job_completed', 'x', { userId: 'u1', companyId: 'c1' }), false);
  assert.equal(h.runtime.covers('event_trip_saved'), false); assert.equal(h.runtime.covers('event_pause_needed'), false); assert.equal(h.runtime.covers('event_pro_ready'), false);
  h.voice.updateSettings({ context: false }); assert.equal(h.runtime.covers('event_job_completed'), false, 'acompanhamento desligado: voltam as falas originais');
});
test('reinício do app: nova instância com a MESMA memória não repete o que já foi falado nem narra a carga inicial', async () => {
  const store = new Map<string, string>(); const a = setup('driver', 'c1', 'gto', store);
  a.jobs([a.job({ progress: 2 })]); a.jobs([a.job({ progress: 3 })]); await flush(); assert.deepEqual(a.cues(), ['ctx_driver_progress_25']); a.transport.finish(); await flush();
  const b = setup('driver', 'c1', 'gto', store, a.clock.now + 5 * 60_000); // app reaberto 5 minutos depois
  b.jobs([b.job({ progress: 3 })]); await flush(); await b.clock.tick(60_000); assert.deepEqual(b.cues(), [], 'nada repetido e nada narrado na carga inicial');
  b.jobs([b.job({ progress: 5 })]); await flush(); await b.clock.tick(1000); assert.deepEqual(b.cues(), ['ctx_driver_half_time_available'], 'só o marco novo');
});
test('empresário: situação de atenção já existente na abertura não é narrada; só uma mudança de conjunto', async () => {
  const h = setup('admin'); const n = h.clock.now; const w = (id: string, p: Record<string, any>) => h.job({ id, driverId: 'd' + id, ...p });
  h.jobs([w('w1', { progress: 2, startedAt: n - 5 * HOUR, dueAt: n - HOUR })]); await flush(); await h.clock.tick(60_000); assert.deepEqual(h.cues(), [], 'atraso já existente: só no resumo');
  h.jobs([w('w1', { progress: 2, startedAt: n - 5 * HOUR, dueAt: n - HOUR }), w('w2', { progress: 1, startedAt: n - 6 * HOUR, dueAt: n - 2 * HOUR })]); await flush(); await h.clock.tick(31 * 60_000);
  assert.deepEqual(h.cues(), ['ctx_admin_work_overdue'], 'novo trabalho vencido muda o conjunto e vira aviso (respeitando o intervalo mínimo)');
});

test('acompanhamento 25/50/75/100%: cada marco fala uma vez e leva a chave compartilhada com o canal nativo do Modo Pro', async () => {
  const h = setup(); h.jobs([h.job({ progress: 1 })]); await flush();
  const marks: [number, string, string][] = [[3, 'ctx_driver_progress_25', 'ms|u1|c1|w1|25'], [5, 'ctx_driver_progress_50', 'ms|u1|c1|w1|50'], [8, 'ctx_driver_progress_75', 'ms|u1|c1|w1|75']];
  for (const [progress, cue, key] of marks) {
    h.jobs([h.job({ progress })]); await flush(); await h.clock.tick(10_000);
    assert.ok([cue, 'ctx_driver_half_time_available'].includes(h.cues().at(-1)!) && (progress !== 5 ? h.cues().at(-1) === cue : true), `marco de ${cue} (aos 50% com prazo sobrando vale a frase combinada aprovada)`); assert.equal(h.transport.plays.at(-1)!.dedupeKey, key, 'mesma chave do canal nativo');
    h.transport.finish(); await flush();
  }
  h.jobs([h.job({ progress: 10, status: 'awaiting_completion' })]); await flush(); await h.clock.tick(10_000);
  assert.equal(h.cues().at(-1), 'ctx_driver_ready_to_finish', '100%: meta atingida'); assert.equal(h.transport.plays.at(-1)!.dedupeKey, 'ms|u1|c1|w1|100');
  h.transport.finish(); await flush(); await h.clock.tick(120_000);
  assert.equal(h.cues().filter(c => c.startsWith('ctx_driver_progress_') || c === 'ctx_driver_ready_to_finish' || c === 'ctx_driver_half_time_available').length, 4, 'quatro marcos, nenhum repetido');
});
