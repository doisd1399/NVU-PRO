// Controlador real + transporte simulado: revalidação, modo Discreto, troca de contexto, resumos em sequência e Modo Pro.
import assert from 'node:assert/strict';
import test from 'node:test';
import { VoiceAssistantController, type VoicePlay, type VoiceScope, type VoiceTransport } from '../src/lib/voiceAssistantCore.ts';
import { CONTEXT_CATALOG } from '../src/lib/assistant/contextCatalog.ts';
import { LEGACY_COVERED, PRO_ESSENTIAL_CUES } from '../src/lib/assistant/runtime.ts';

class Clock {
  now = 5_000_000; next = 0; timers = new Map<number, { at: number; fn: () => void }>();
  set = (fn: () => void, ms: number) => { const id = ++this.next; this.timers.set(id, { at: this.now + ms, fn }); return id; };
  clear = (id: any) => { this.timers.delete(Number(id)); };
  async tick(ms: number) { const target = this.now + ms; for (;;) { const e = [...this.timers].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at)[0]; if (!e) break; this.now = e[1].at; this.timers.delete(e[0]); e[1].fn(); await flush(); } this.now = target; await flush(); }
}
const flush = async () => { for (let n = 0; n < 8; n++) await Promise.resolve(); };
class Transport implements VoiceTransport {
  plays: VoicePlay[] = []; active: { request: VoicePlay; done: (r: 'played' | 'skipped') => void } | null = null; stops = 0;
  play(request: VoicePlay) { assert.equal(this.active, null, 'dois áudios nunca ao mesmo tempo'); this.plays.push(request); request.onStart(); return new Promise<'played' | 'skipped'>(done => { this.active = { request, done }; }); }
  finish() { const o = this.active; this.active = null; o?.done('played'); }
  stop() { this.stops++; const o = this.active; this.active = null; o?.done('skipped'); }
  configure() { /* nada */ }
}
const scope = (over: Partial<VoiceScope> = {}): VoiceScope => ({ userId: 'u1', role: 'driver', companyId: 'c1', simulatorId: 'gto', route: '/driver', greetingState: 'idle', greetingReady: false, ...over });
function harness() {
  const clock = new Clock(), transport = new Transport(), store = new Map<string, string>();
  const controller = new VoiceAssistantController({ transport, storage: () => ({ getItem: k => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); } }), now: () => clock.now, random: () => .3, setTimer: clock.set, clearTimer: clock.clear });
  controller.setContext(scope());
  return { clock, transport, controller, cues: () => transport.plays.map(p => p.cue) };
}

test('aviso contextual toca uma vez, marca comunicado ao INICIAR e não repete a mesma chave', async () => {
  const h = harness(); let started = 0;
  assert.equal(h.controller.contextual({ cue: 'ctx_driver_progress_50', key: 'd-ms|w1|50', onStart: () => started++ }), true);
  await flush(); assert.deepEqual(h.cues(), ['ctx_driver_progress_50']); assert.equal(started, 1);
  h.transport.finish(); await flush(); await h.clock.tick(9_000);
  assert.equal(h.controller.contextual({ cue: 'ctx_driver_progress_50', key: 'd-ms|w1|50' }), false, 'mesma chave nunca repete');
});
test('revalidação antes de tocar: fato que deixou de ser verdadeiro é descartado; falha no start não comunica', async () => {
  const h = harness(); let alive = true, dropped = 0, started = 0;
  h.controller.contextual({ cue: 'ctx_driver_deadline_short', key: 'a', revalidate: () => true }); await flush();
  // enquanto fala, entra outro aviso; antes de ser a vez dele, o fato fica falso
  h.controller.contextual({ cue: 'ctx_driver_progress_75', key: 'b', revalidate: () => alive, onStart: () => started++, onDrop: () => dropped++ }); alive = false;
  h.transport.finish(); await flush(); await h.clock.tick(9_000);
  assert.deepEqual(h.cues(), ['ctx_driver_deadline_short'], 'o aviso desatualizado não tocou'); assert.equal(started, 0);
});
test('modo Discreto só deixa passar frases importantes (prioridade ≥ 80); acompanhamento desligado silencia o contextual', async () => {
  const h = harness(); h.controller.updateSettings({ mode: 'quiet' });
  assert.equal(h.controller.contextual({ cue: 'ctx_driver_progress_25', key: 'q1' }), false);
  assert.equal(h.controller.contextual({ cue: 'ctx_driver_deadline_passed', key: 'q2' }), true); await flush();
  assert.equal(CONTEXT_CATALOG.ctx_driver_deadline_passed.priority >= 80, true);
  h.transport.finish(); await flush(); h.controller.updateSettings({ mode: 'complete', context: false });
  assert.equal(h.controller.contextual({ cue: 'ctx_driver_progress_50', key: 'q3' }), false);
  h.controller.updateSettings({ enabled: false, context: true }); assert.equal(h.controller.contextual({ cue: 'ctx_driver_deadline_passed', key: 'q4' }), false, 'respeita a ativação');
});
test('papel errado, simulador e empresa: frase de empresário não toca para motorista', async () => {
  const h = harness();
  assert.equal(h.controller.contextual({ cue: 'ctx_admin_work_overdue', key: 'x' }), false);
  assert.equal(h.controller.contextual({ cue: 'ctx_rank_up', key: 'y' }), true, 'frases "ambos" valem nos dois papéis');
});
test('troca de empresa/papel/simulador/conta interrompe a fala e limpa a fila anterior', async () => {
  for (const change of [{ companyId: 'c2' }, { role: 'admin' as const }, { simulatorId: 'ets2' }, { userId: 'u2' }]) {
    const h = harness(); h.controller.contextual({ cue: 'ctx_driver_deadline_short', key: 'a' }); await flush();
    h.controller.contextual({ cue: 'ctx_driver_progress_75', key: 'b' });
    assert.ok(h.transport.active); h.controller.setContext(scope(change)); await flush();
    assert.equal(h.transport.active, null, `fala interrompida ao trocar ${JSON.stringify(change)}`); assert.equal(h.controller.getSnapshot().waiting, false, 'fila limpa');
    await h.clock.tick(30_000); assert.equal(h.cues().length, 1, 'nada da fila anterior toca depois');
  }
});
test('resumo em sequência: até três frases sem intervalo mínimo, parar limpa o resto', async () => {
  const h = harness(); const items = [{ cue: 'ctx_admin_work_overdue' }, { cue: 'ctx_admin_ready_to_finish' }, { cue: 'ctx_rh_candidates_pending' }] as any[];
  h.controller.setContext(scope({ role: 'admin' }));
  assert.equal(h.controller.speakSummary(items), 'started'); await flush();
  assert.deepEqual(h.cues(), ['ctx_admin_work_overdue']); h.transport.finish(); await flush();
  assert.deepEqual(h.cues(), ['ctx_admin_work_overdue', 'ctx_admin_ready_to_finish'], 'segue sem esperar 8 s'); assert.equal(h.transport.plays[1].chain, true);
  h.controller.stop(); await flush(); h.transport.finish(); await flush(); await h.clock.tick(60_000);
  assert.equal(h.cues().length, 2, 'parar descarta a terceira');
});
test('resumo pedido interrompe aviso automático, mas respeita a fala do Modo Pro (canal externo ocupado)', async () => {
  const h = harness(); h.controller.contextual({ cue: 'ctx_driver_progress_25', key: 'auto' }); await flush(); assert.ok(h.transport.active);
  assert.equal(h.controller.speakSummary([{ cue: 'ctx_driver_current_quarter' } as any]), 'started'); await flush();
  assert.equal(h.cues().at(-1), 'ctx_driver_current_quarter');
  h.transport.finish(); await flush();
  h.controller.setExternalBusy(true); assert.equal(h.controller.speakSummary([{ cue: 'ctx_driver_current_quarter' } as any]), 'busy', 'o Modo Pro nunca é cortado');
  h.controller.setExternalBusy(false);
});
test('aviso automático aguarda a fala do Modo Pro terminar e entra depois', async () => {
  const h = harness(); h.controller.setExternalBusy(true);
  h.controller.contextual({ cue: 'ctx_driver_progress_75', key: 'p' }); await flush(); assert.deepEqual(h.cues(), []);
  h.controller.setExternalBusy(false); await h.clock.tick(9_000); assert.deepEqual(h.cues(), ['ctx_driver_progress_75']);
});
test('prioridade: aviso crítico substitui o que aguarda, nunca interrompe a frase atual', async () => {
  const h = harness(); h.controller.contextual({ cue: 'ctx_driver_progress_25', key: 'a' }); await flush();
  h.controller.contextual({ cue: 'ctx_driver_progress_50', key: 'b' }); h.controller.contextual({ cue: 'ctx_driver_deadline_passed', key: 'c' });
  assert.deepEqual(h.cues(), ['ctx_driver_progress_25']); h.transport.finish(); await flush(); await h.clock.tick(9_000);
  assert.deepEqual(h.cues(), ['ctx_driver_progress_25', 'ctx_driver_deadline_passed'], 'só o mais prioritário aguardou');
});
test('uma fala por acontecimento: o filtro das falas originais cobertas nunca toca as confirmações do Modo Pro', async () => {
  for (const cue of PRO_ESSENTIAL_CUES) assert.ok(!(cue in LEGACY_COVERED), `${cue} é do Modo Pro e não pode ser filtrada`);
  const h = harness(); h.controller.setLegacyFilter(cue => cue in LEGACY_COVERED);
  assert.equal(h.controller.event('event_job_completed', 'j1', { userId: 'u1', companyId: 'c1' }), false, 'coberta pela frase contextual de conclusão');
  assert.equal(h.controller.event('event_trip_saved', 't1', { userId: 'u1', companyId: 'c1' }), true, 'confirmação do Modo Pro preservada'); await flush();
  assert.deepEqual(h.cues(), ['event_trip_saved']);
  h.controller.setLegacyFilter(null); h.transport.finish(); await flush(); await h.clock.tick(9_000);
  assert.equal(h.controller.event('event_job_completed', 'j1', { userId: 'u1', companyId: 'c1' }), true, 'sem acompanhamento contextual, a original volta a tocar');
});
