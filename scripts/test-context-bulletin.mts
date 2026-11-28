// Boletim do assistente: estado qualitativo (sem números), boletim por abertura, "deu andamento", conclusão e variações.
// Controlado: dados fictícios, relógio e áudio simulados.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ContextualAssistant, type Candidate } from '../src/lib/assistant/engine.ts';
import { AssistantMemory, type MemoryScope } from '../src/lib/assistant/memory.ts';
import { CONTEXT_CATALOG, CONTEXT_CUE_IDS, type ContextCueId } from '../src/lib/assistant/contextCatalog.ts';
import { VoiceAssistantController, type VoicePlay, type VoiceScope, type VoiceTransport } from '../src/lib/voiceAssistantCore.ts';
import { AssistantRuntime } from '../src/lib/assistant/runtime.ts';

const MIN = 60_000, HOUR = 3_600_000;
const NEW_IDS = CONTEXT_CUE_IDS.filter(id => id.startsWith('ctx_driver_status_') || id.startsWith('ctx_driver_progress_made') || id.startsWith('ctx_driver_deadline_near_ontrack') || id.startsWith('ctx_driver_stalled_nudge')
  || id === 'ctx_driver_resumed_warm' || id.startsWith('ctx_driver_done_') || id.startsWith('ctx_admin_status_') || id.startsWith('ctx_admin_next_'));
const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };
const driver: MemoryScope = { accountId: 'u1', role: 'driver', companyId: 'c1', simulatorKey: 'gto' };
const admin: MemoryScope = { accountId: 'a1', role: 'admin', companyId: 'c1', simulatorKey: 'gto' };

// `audio: false` simula o app SEM os MP3 novos (reserva); o catálogo real já tem os 66 MP3 integrados.
const WITHOUT_NEW = (id: string) => !(NEW_IDS as readonly string[]).includes(id);
function rig(scope = driver, opts: { audio?: boolean; storage?: ReturnType<typeof store>; start?: number } = {}) {
  let now = opts.start ?? Date.UTC(2026, 10, 16, 12); const st = opts.storage ?? store(); const out: Candidate[] = [];
  const state = { online: true, pending: {} as Record<string, number> };
  const engine = new ContextualAssistant(scope, new AssistantMemory(scope, () => st, () => now), { now: () => now, online: () => state.online, pendingSync: id => state.pending[id] ?? 0,
    dispatch: c => { out.push(c); }, hasAudio: opts.audio === false ? WITHOUT_NEW : opts.audio ? () => true : undefined });
  const job = (p: Record<string, any> = {}) => ({ id: 'w1', companyId: 'c1', driverId: scope.role === 'driver' ? 'u1' : 'd1', simulatorId: 'gto', status: 'active', totalDeliveries: 10, progress: 0,
    startedAt: now - 2 * HOUR, dueAt: now + 10 * HOUR, progressUpdatedAt: now, ...p });
  return { engine, out, state, job, now: () => now, advance: (ms: number) => { now += ms; engine.tick(); }, jobs: (rows: any[]) => engine.ingest('jobs', { loaded: true, rows, synchronized: state.online }),
    play: (c: Candidate) => engine.onStarted(c), bulletin: (waited = false, session = 's1') => engine.bulletinCandidate(session, waited) };
}
const cueOf = (r: ReturnType<ContextualAssistant['bulletinCandidate']>) => r.status === 'ready' ? r.candidate.cue : r.status;

test('áudio universal: nenhuma das 33 frases novas fala número', () => {
  assert.equal(NEW_IDS.length, 33);
  for (const id of NEW_IDS) assert.doesNotMatch(CONTEXT_CATALOG[id].text, /\d/, `${id} não pode ter número`);
});
test('motorista: estado qualitativo por tempo × progresso (sem afirmar "no prazo" sem comparação válida)', () => {
  const r = rig(driver, { audio: true }); const at = (p: number, t: number) => r.job({ progress: p, startedAt: r.now() - t * HOUR, dueAt: r.now() + (100 - t) * HOUR });
  const status = (p: number, t: number) => { r.jobs([at(p, t)]); return cueOf(r.bulletin(true, `x${p}-${t}`)); };
  assert.match(status(5, 40), /^ctx_driver_status_ontrack_/, 'no ritmo');
  assert.match(status(8, 40), /^ctx_driver_status_ahead_/, 'bem à frente');
  assert.match(status(8, 80), /^ctx_driver_deadline_near_ontrack_/, 'prazo próximo, mas no ritmo');
  assert.equal(CONTEXT_CATALOG[status(2, 80) as ContextCueId].priority >= 80, true, 'prazo próximo e atrasado: aviso (não incentivo)');
  assert.doesNotMatch(status(2, 80), /ontrack|ahead/);
  const none = rig(driver, { audio: true }); none.jobs([none.job({ progress: 6, dueAt: undefined })]);
  assert.doesNotMatch(cueOf(none.bulletin(true)), /ontrack|ahead/, 'sem prazo válido não afirma "no prazo"');
  const zero = rig(driver, { audio: true }); zero.jobs([zero.job({ progress: 0 })]); assert.doesNotMatch(cueOf(zero.bulletin(true)), /ontrack|ahead/, 'sem avanço não diz "avançando bem"');
});
test('sem o áudio novo (simulado), o boletim usa a frase atual equivalente (ou silêncio), nunca quebra', () => {
  const r = rig(driver, { audio: false }); r.jobs([r.job({ progress: 6, startedAt: r.now() - 4 * HOUR, dueAt: r.now() + 6 * HOUR })]);
  const c = r.bulletin(true); assert.equal(c.status, 'ready'); assert.ok(CONTEXT_CATALOG[(c as any).candidate.cue as ContextCueId].audio, 'toca uma frase que tem MP3');
  assert.match((c as any).candidate.cue, /^ctx_driver_current_/);
});
test('boletim do motorista: só com dados sincronizados e trabalho em andamento', () => {
  const r = rig(driver, { audio: true }); assert.equal(cueOf(r.bulletin()), 'wait', 'fonte ainda não carregou');
  r.jobs([]); assert.equal(cueOf(r.bulletin(true)), 'skip', 'sem operação em andamento');
  r.state.online = false; r.jobs([r.job({ progress: 5 })]); assert.equal(cueOf(r.bulletin(true)), 'wait', 'offline: dados podem estar velhos');
  r.state.online = true; r.jobs([r.job({ progress: 5 })]); assert.equal(r.bulletin(true).status, 'ready');
});
test('"deu andamento": no máximo 1 a cada 30 min, só em bom estado e nunca junto de um marco', () => {
  const r = rig(driver, { audio: true }); const j = (p: number) => r.job({ progress: p, startedAt: r.now() - 2 * HOUR, dueAt: r.now() + 8 * HOUR });
  r.jobs([j(1)]); r.out.length = 0;
  r.jobs([j(2)]); const first = r.out.find(c => c.key.startsWith('d-made|')); assert.match(first!.cue, /^ctx_driver_progress_made_/); r.play(first!); r.out.length = 0;
  r.advance(10 * MIN); r.jobs([j(3)]); assert.deepEqual(r.out.filter(c => c.key.startsWith('d-made|')), [], 'dentro dos 30 min');
  r.advance(25 * MIN); r.jobs([j(4)]); r.out.length = 0; r.jobs([j(5)]);
  assert.deepEqual(r.out.filter(c => c.key.startsWith('d-made|')), [], 'avanço que cruza o marco de 50% fala o marco, não o "deu andamento"');
  assert.ok(r.out.some(c => c.key.startsWith('d-ms|')));
});
test('variações alternam e só avançam quando uma tocou de fato', () => {
  const r = rig(driver, { audio: true }); const j = (p: number) => r.job({ progress: p, totalDeliveries: 40, startedAt: r.now() - 2 * HOUR, dueAt: r.now() + 8 * HOUR });
  r.jobs([j(1)]); r.jobs([j(2)]); const a = r.out.find(c => c.key.startsWith('d-made|'))!;
  assert.equal(r.engine.build(a.key)!.cue, a.cue, 'sem tocar, a mesma variação');
  r.play(a); r.advance(31 * MIN); r.out.length = 0; r.jobs([j(3)]); const b = r.out.find(c => c.key.startsWith('d-made|'))!;
  assert.notEqual(b.cue, a.cue, 'a segunda vez usa outra variação');
});
test('conclusão: antes do prazo, no prazo, fora do prazo, sem prazo comparável e reserva genérica', () => {
  const done = (p: Record<string, any>, audio = true) => { const r = rig(driver, { audio: audio ? true : false }); r.jobs([r.job({ progress: 9 })]); r.jobs([r.job({ progress: 10, status: 'completed', ...p })]); return r.out.find(c => c.key.startsWith('d-done|'))?.cue; };
  const n = Date.UTC(2026, 10, 16, 12);
  assert.match(done({ startedAt: n - 10 * HOUR, completedAt: n, dueAt: n + 8 * HOUR })!, /^ctx_driver_done_early_/);
  assert.match(done({ startedAt: n - 10 * HOUR, completedAt: n, dueAt: n + 1 * HOUR })!, /^ctx_driver_done_ontime_/);
  assert.match(done({ startedAt: n - 10 * HOUR, completedAt: n, dueAt: n - 1 * HOUR })!, /^ctx_driver_done_late_/);
  assert.equal(done({ startedAt: n - 10 * HOUR, completedAt: n, dueAt: undefined }), 'ctx_driver_done_nodeadline');
  assert.equal(done({ startedAt: n - 10 * HOUR, completedAt: n, dueAt: n + 8 * HOUR }, false), 'ctx_driver_completed_ontime', 'sem o MP3 novo, usa a frase atual de conclusão');
  const off = rig(driver, { audio: true }); off.state.pending['w1'] = 2; off.jobs([off.job({ progress: 9 })]); off.jobs([off.job({ progress: 10, status: 'completed', completedAt: off.now(), dueAt: off.now() + HOUR })]);
  assert.equal(off.out.find(c => c.key.startsWith('d-done|'))?.cue, 'ctx_driver_done_generic', 'resultado de prazo não confirmável: só diz que finalizou');
});
test('parado e retomada usam as frases novas de incentivo quando existem', () => {
  const r = rig(driver, { audio: true }); const j = (p: number) => r.job({ progress: p, progressUpdatedAt: undefined, startedAt: r.now() - 1 * HOUR, dueAt: r.now() + 23 * HOUR });
  r.jobs([j(3)]); r.advance(8 * HOUR); const stalled = r.out.find(c => c.key.startsWith('d-level|'))!; assert.match(stalled.cue, /^ctx_driver_stalled_nudge_/); r.play(stalled); r.out.length = 0;
  r.jobs([j(4)]); assert.ok(r.out.some(c => c.cue === 'ctx_driver_resumed_warm'));
});
// ───────── Empresário ─────────
test('boletim do empresário: "em ordem" só com TODAS as fontes carregadas', () => {
  const r = rig(admin, { audio: true }); const jobs = [r.job({ id: 'w1', progress: 3 })]; r.jobs(jobs);
  assert.equal(cueOf(r.bulletin()), 'wait', 'faltam vínculos, candidaturas, parcerias e pagamentos');
  assert.equal(cueOf(r.bulletin(true)), 'skip', 'depois de esperar, sem prova de que está tudo certo, não afirma');
  r.engine.ingest('members', { loaded: true, rows: [{ id: 'm1', userId: 'd1', companyId: 'c1', status: 'active', role: 'driver' }] });
  r.engine.ingest('candidates', { loaded: true, rows: [] }); r.engine.ingest('partnerships', { loaded: true, rows: [] }); r.engine.ingest('payments', { loaded: true, rows: [] });
  const ok = r.bulletin(); assert.equal(ok.status, 'ready'); assert.match((ok as any).candidate.cue, /^ctx_admin_status_ok_/);
});
test('boletim do empresário: situação + UMA ação, na ordem de prioridade, com a tela já filtrada', () => {
  const r = rig(admin, { audio: true }); const n = r.now();
  r.jobs([r.job({ id: 'w1', progress: 10, status: 'awaiting_completion' }), r.job({ id: 'w2', progress: 2, startedAt: n - 5 * HOUR, dueAt: n - HOUR })]);
  for (const s of ['members', 'candidates', 'partnerships', 'payments'] as const) r.engine.ingest(s, { loaded: true, rows: [] });
  r.engine.ingest('candidates', { loaded: true, rows: [{ id: 'k1', companyId: 'c1', status: 'pending', createdAt: n }] });
  const b = r.bulletin() as any; assert.equal(b.status, 'ready');
  assert.equal(b.candidate.cue, 'ctx_admin_ready_to_finish', 'direto ao ponto: finalizar vem antes de vencidos e RH'); assert.equal(b.candidate.next.cue, 'ctx_admin_work_overdue', 'e a segunda ação mais importante logo depois');
  assert.deepEqual((b.candidate.action.state as any).filterIds, ['w1']);
  const q = rig(admin, { audio: true }); q.jobs([q.job({ id: 'w9', progress: 3 })]);
  for (const s of ['members', 'partnerships', 'payments'] as const) q.engine.ingest(s, { loaded: true, rows: [] });
  q.engine.ingest('candidates', { loaded: true, rows: [{ id: 'k1', companyId: 'c1', status: 'pending', createdAt: q.now() }] });
  assert.equal((q.bulletin() as any).candidate.cue, 'ctx_rh_candidates_pending'); assert.equal((q.bulletin() as any).candidate.next, undefined, 'uma ação só');
});
test('boletim do empresário espera uma fonte de maior prioridade ainda carregando, depois fala com o que existe', () => {
  const r = rig(admin, { audio: true }); r.jobs([r.job({ id: 'w1', progress: 3 })]);
  r.engine.ingest('candidates', { loaded: true, rows: [{ id: 'k1', companyId: 'c1', status: 'pending', createdAt: r.now() }] }); // há ação de RH, mas vínculos (designar) ainda carregando
  assert.equal(cueOf(r.bulletin(false)), 'wait'); assert.equal((r.bulletin(true) as any).candidate.cue, 'ctx_rh_candidates_pending');
});
test('sem os MP3 novos (simulado) o empresário ouve a frase atual da ação (reserva) e nada quebra', () => {
  const r = rig(admin, { audio: false }); const n = r.now(); r.jobs([r.job({ id: 'w1', progress: 2, startedAt: n - 5 * HOUR, dueAt: n - HOUR })]);
  for (const s of ['members', 'candidates', 'partnerships', 'payments'] as const) r.engine.ingest(s, { loaded: true, rows: [] });
  const b = r.bulletin() as any; assert.equal(b.status, 'ready'); assert.equal(b.candidate.cue, 'ctx_admin_work_overdue'); assert.equal(b.candidate.next, undefined);
});
test('quando o áudio é tocado, o boletim marca o estado e não vira "mudança de estado" logo depois', () => {
  const r = rig(driver, { audio: true }); const j = () => r.job({ progress: 2, progressUpdatedAt: undefined, startedAt: r.now() - 1 * HOUR, dueAt: r.now() + 23 * HOUR });
  r.jobs([j()]); r.advance(8 * HOUR); const level = r.out.find(c => c.key.startsWith('d-level|')); assert.ok(level, 'parado vira aviso uma vez'); r.out.length = 0;
  const r2 = rig(driver, { audio: true }); r2.jobs([r2.job({ progress: 2, progressUpdatedAt: undefined, startedAt: r2.now() - 1 * HOUR, dueAt: r2.now() + 23 * HOUR })]);
  r2.advance(8 * HOUR); r2.out.length = 0; const b = r2.bulletin(true) as any; assert.match(b.candidate.logical, /stalled/); r2.play(b.candidate);
  r2.advance(MIN); assert.deepEqual(r2.out.filter(c => c.key.startsWith('d-level|')), [], 'o boletim já disse que está parado');
});

// ───────── Uma vez por abertura (runtime + canal de voz) ─────────
class Clock {
  now = Date.UTC(2026, 10, 16, 12); next = 0; timers = new Map<number, { at: number; fn: () => void }>();
  set = (fn: () => void, ms: number) => { const id = ++this.next; this.timers.set(id, { at: this.now + ms, fn }); return id; };
  clear = (id: any) => { this.timers.delete(Number(id)); };
  async tick(ms: number) { const target = this.now + ms; for (;;) { const e = [...this.timers].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at)[0]; if (!e) break; this.now = e[1].at; this.timers.delete(e[0]); e[1].fn(); await flush(); } this.now = target; await flush(); }
}
const flush = async () => { for (let n = 0; n < 8; n++) await Promise.resolve(); };
class Transport implements VoiceTransport {
  plays: VoicePlay[] = []; active: { done: (r: 'played' | 'skipped') => void } | null = null;
  play(request: VoicePlay) { assert.equal(this.active, null, 'dois áudios nunca ao mesmo tempo'); this.plays.push(request); request.onStart(); return new Promise<'played' | 'skipped'>(done => { this.active = { done }; }); }
  finish() { const o = this.active; this.active = null; o?.done('played'); }
  stop() { const o = this.active; this.active = null; o?.done('skipped'); }
  configure() { /* nada */ }
}
function app(role: 'driver' | 'admin', audio = true) {
  const clock = new Clock(), transport = new Transport(), st = store();
  const voice = new VoiceAssistantController({ transport, storage: () => st, now: () => clock.now, random: () => .3, setTimer: clock.set, clearTimer: clock.clear });
  const runtime = new AssistantRuntime(voice);
  const scope = role === 'admin' ? admin : driver;
  voice.setContext({ userId: scope.accountId, role, companyId: 'c1', simulatorId: 'gto', route: `/${role}`, greetingReady: false });
  runtime.configure(scope, { now: () => clock.now, storage: () => st, online: () => true, pendingSync: () => 0, hasAudio: audio ? () => true : undefined });
  const job = (p: Record<string, any> = {}) => ({ id: 'w1', companyId: 'c1', driverId: scope.role === 'driver' ? 'u1' : 'd1', simulatorId: 'gto', status: 'active', totalDeliveries: 10, progress: 5, startedAt: clock.now - 4 * HOUR, dueAt: clock.now + 6 * HOUR, progressUpdatedAt: clock.now, ...p });
  return { clock, transport, voice, runtime, job, cues: () => transport.plays.map(p => p.cue) };
}
test('boletim do motorista: uma vez por abertura; voltar à tela com o app aberto não repete; nova abertura fala de novo', async () => {
  const a = app('driver'); a.runtime.ingest('jobs', { loaded: true, rows: [a.job()], synchronized: true });
  a.runtime.setBulletinContext(true, 'sessao-1'); await flush(); await a.clock.tick(1000);
  assert.equal(a.cues().length, 1); assert.match(a.cues()[0], /^ctx_driver_status_/); a.transport.finish(); await flush();
  a.runtime.setBulletinContext(false, 'sessao-1'); a.runtime.setBulletinContext(true, 'sessao-1'); await a.clock.tick(60_000); assert.equal(a.cues().length, 1, 'mesma abertura: não repete');
  a.runtime.setBulletinContext(true, 'sessao-2'); await a.clock.tick(20_000); assert.equal(a.cues().length, 2, 'reabertura: fala de novo');
});
test('boletim do empresário: abre a Central → fala; app aberto, volta à Central → silêncio; reabre → fala', async () => {
  const a = app('admin'); const n = a.clock.now;
  a.runtime.ingest('jobs', { loaded: true, rows: [a.job({ id: 'w1', progress: 2, startedAt: n - 5 * HOUR, dueAt: n - HOUR })], synchronized: true });
  for (const s of ['members', 'candidates', 'partnerships', 'payments'] as const) a.runtime.ingest(s, { loaded: true, rows: [] });
  a.runtime.setBulletinContext(true, 'sessao-1'); await flush(); await a.clock.tick(500);
  assert.deepEqual(a.cues(), ['ctx_admin_work_overdue'], 'direto ao ponto: o que fazer e onde'); a.transport.finish(); await flush();
  await a.clock.tick(100); assert.equal(a.cues().length, 1, 'uma ação só (não há outra categoria)');
  a.runtime.setBulletinContext(false, 'sessao-1'); a.runtime.setBulletinContext(true, 'sessao-1'); await a.clock.tick(120_000); assert.equal(a.cues().length, 1);
  a.runtime.setBulletinContext(true, 'sessao-2'); await a.clock.tick(500); assert.equal(a.cues().length >= 2, true, 'nova abertura: novo boletim');
});
test('reabrir o app dentro da mesma sessão (memória persistida) não repete o boletim', async () => {
  const a = app('driver'); a.runtime.ingest('jobs', { loaded: true, rows: [a.job()], synchronized: true }); a.runtime.setBulletinContext(true, 'sessao-9'); await flush(); await a.clock.tick(500);
  assert.equal(a.cues().length, 1); assert.equal(a.runtime.scope()!.role, 'driver');
});

test('com o catálogo real completo (446 MP3), o boletim toca as frases novas e não depende de reserva', () => {
  assert.ok(NEW_IDS.every(id => CONTEXT_CATALOG[id].audio), 'as 33 frases novas têm MP3 nas duas vozes');
  const r = rig(driver); r.jobs([r.job({ progress: 6, startedAt: r.now() - 4 * HOUR, dueAt: r.now() + 6 * HOUR })]);
  assert.match(cueOf(r.bulletin(true)), /^ctx_driver_(status_|deadline_near_ontrack_)/);
  const a = rig(admin); const n = a.now(); a.jobs([a.job({ id: 'w1', progress: 2, startedAt: n - 5 * HOUR, dueAt: n - HOUR })]);
  for (const s of ['members', 'candidates', 'partnerships', 'payments'] as const) a.engine.ingest(s, { loaded: true, rows: [] });
  const b = a.bulletin() as any; assert.equal(b.status, 'ready'); assert.equal(b.candidate.cue, 'ctx_admin_work_overdue'); assert.equal(b.candidate.next, undefined);
});

test('boletim do empresário direto ao ponto: no plural quando há vários e duas ações em ordem de prioridade; nunca "há pontos de atenção"', () => {
  const a = rig(admin); const n = a.now();
  a.jobs([a.job({ id: 'w1', progress: 2, startedAt: n - 5 * HOUR, dueAt: n - HOUR }), a.job({ id: 'w2', driverId: 'd2', progress: 2, startedAt: n - 5 * HOUR, dueAt: n - 2 * HOUR })]);
  for (const s of ['members', 'partnerships', 'payments'] as const) a.engine.ingest(s, { loaded: true, rows: [] });
  a.engine.ingest('candidates', { loaded: true, rows: [{ id: 'k1', companyId: 'c1', status: 'pending', createdAt: n }, { id: 'k2', companyId: 'c1', status: 'pending', createdAt: n }] });
  const b = a.bulletin() as any; assert.equal(b.status, 'ready');
  assert.equal(b.candidate.cue, 'ctx_admin_work_overdue_many', 'vários vencidos: diz que são vários e por onde começar'); assert.equal(b.candidate.next.cue, 'ctx_rh_candidates_many', 'depois, a segunda ação');
  assert.doesNotMatch(`${b.candidate.cue} ${b.candidate.next.cue}`, /status_attention/);
  for (const cue of [b.candidate.cue, b.candidate.next.cue]) assert.ok(CONTEXT_CATALOG[cue as keyof typeof CONTEXT_CATALOG].audio, `${cue} tem áudio nas duas vozes`);
});

// ───────── Consistência: o que o boletim FALA é o que a tela de Situação MOSTRA ─────────
const adminRig = () => {
  const r = rig(admin, { audio: true });
  r.engine.ingest('members', { loaded: true, rows: [{ id: 'm1', userId: 'd1', companyId: 'c1', status: 'active', role: 'driver' }] });
  for (const s of ['candidates', 'partnerships', 'payments'] as const) r.engine.ingest(s, { loaded: true, rows: [] });
  return r;
};
const screen = (r: ReturnType<typeof adminRig>) => r.engine.situation().cards.map(c => c.kind).filter(k => k !== 'ranking');
test('empresário: "em ordem" nunca é dito quando a tela mostra prazo curto, ritmo atrasado ou trabalho sem iniciar', () => {
  const cases: [string, (r: ReturnType<typeof adminRig>) => any[], RegExp][] = [
    ['prazo curto e pouco avanço', r => [r.job({ progress: 2, startedAt: r.now() - 8 * HOUR, dueAt: r.now() + 2 * HOUR })], /^ctx_admin_short_low_progress$/],
    ['ritmo indica atraso', r => [r.job({ progress: 1, totalDeliveries: 100, startedAt: r.now() - 6 * HOUR, dueAt: r.now() + 6 * HOUR })], /^ctx_admin_risk_late$/],
    ['designado e não iniciado há 5 h', r => [r.job({ status: 'pending', startedAt: undefined, assignedAt: r.now() - 5 * HOUR })], /^ctx_admin_work_waiting_start$/],
  ];
  for (const [name, jobs, expected] of cases) {
    const r = adminRig(); r.jobs(jobs(r));
    const b = r.bulletin(true) as any; assert.equal(b.status, 'ready', name);
    assert.match(b.candidate.cue, expected, `${name}: o boletim fala o item que a tela mostra`);
    assert.doesNotMatch(b.candidate.cue, /status_ok/, `${name}: nunca "em ordem"`);
  }
  const ok = adminRig(); ok.jobs([ok.job({ progress: 5, startedAt: ok.now() - 2 * HOUR, dueAt: ok.now() + 10 * HOUR })]);
  assert.deepEqual(screen(ok), [], 'sem nada na tela'); assert.match((ok.bulletin(true) as any).candidate.cue, /^ctx_admin_status_ok_/, 'só então "em ordem"');
});
test('empresário: vários trabalhos com prazo curto usam a frase no plural (não "em um trabalho")', () => {
  const r = adminRig(); const late = (id: string) => r.job({ id, progress: 2, startedAt: r.now() - 8 * HOUR, dueAt: r.now() + 2 * HOUR });
  r.jobs([late('w1'), late('w2')]);
  assert.equal((r.bulletin(true) as any).candidate.cue, 'ctx_admin_short_low_progress_many');
});
test('empresário: motorista com trabalho designado (ainda não iniciado) não é "sem trabalho"', () => {
  const r = adminRig(); r.jobs([r.job({ id: 'p1', status: 'pending', driverId: 'd1', startedAt: undefined, assignedAt: r.now() - 10 * MIN })]);
  assert.deepEqual(r.engine.businessFacts(false, true)!.unassignedDriverIds, [], 'já tem trabalho designado');
  assert.ok(!screen(r).includes('unassigned'), 'a tela também não pede "Designar trabalho"');
  const free = adminRig(); free.jobs([]);
  assert.deepEqual(free.engine.businessFacts(false, true)!.unassignedDriverIds, ['d1'], 'sem trabalho nenhum: continua pedindo designação');
});
test('empresário: textos do boletim dizem o que fazer e onde (sem "veja o que precisa de ação")', () => {
  for (const id of ['ctx_admin_status_attention_1', 'ctx_admin_status_attention_2', 'ctx_admin_no_active_work', 'ctx_admin_work_waiting_start', 'ctx_admin_work_waiting_start_many', 'ctx_partner_offer_received', 'ctx_partner_service_attention', 'ctx_wallet_receivable_pending'] as const)
    assert.match(CONTEXT_CATALOG[id].text, /\bAbra\b/, `${id}: aponta a tela`);
  assert.doesNotMatch(CONTEXT_CATALOG.ctx_admin_status_attention_1.text, /veja o que precisa/i);
});
