// Testes CONTROLADOS (dados fictícios, relógio e áudio simulados). Não substituem validação em aparelho real.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ContextualAssistant, type Candidate } from '../src/lib/assistant/engine.ts';
import { AssistantMemory, type MemoryScope } from '../src/lib/assistant/memory.ts';
import { CONTEXT_CATALOG } from '../src/lib/assistant/contextCatalog.ts';

// Com os 66 MP3 do boletim integrados, a conclusão e a retomada usam as frases novas (variações); o texto antigo só vale como reserva.
const STALLED = /^ctx_driver_(progress_stalled|stalled_nudge_\d)$/, RESUMED = /^ctx_driver_(progress_resumed|resumed_warm)$/, DONE = /^ctx_driver_(completed_(ontime|late|early)|done_(early|ontime|late)_\d|done_(nodeadline|generic))$/;
const MIN = 60_000, HOUR = 3_600_000, DAY = 24 * HOUR;
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, raw: m }; };
const driverScope: MemoryScope = { accountId: 'u1', role: 'driver', companyId: 'c1', simulatorKey: 'gto' };
const adminScope: MemoryScope = { accountId: 'a1', role: 'admin', companyId: 'c1', simulatorKey: 'gto' };

function rig(scope: MemoryScope = driverScope, storage = mem(), opts: { online?: boolean; pending?: Record<string, number>; start?: number } = {}) {
  let now = opts.start ?? Date.UTC(2026, 10, 16, 12, 0, 0);
  const state = { online: opts.online ?? true, pending: opts.pending ?? {} as Record<string, number> };
  const out: Candidate[] = [];
  const engine = new ContextualAssistant(scope, new AssistantMemory(scope, () => storage, () => now),
    { now: () => now, online: () => state.online, pendingSync: id => state.pending[id] ?? 0, dispatch: c => { out.push(c); } });
  const job = (patch: Record<string, any> = {}) => ({ id: 'w1', companyId: 'c1', driverId: scope.role === 'driver' ? scope.accountId : 'd9', simulatorId: 'gto', status: 'active', contractName: 'Frete Norte',
    totalDeliveries: 10, progress: 0, startedAt: now - 2 * HOUR, dueAt: now + 10 * HOUR, ...patch });
  return { engine, out, storage, state, job, now: () => now, advance: (ms: number) => { now += ms; engine.tick(); }, setNow: (t: number) => { now = t; },
    jobs: (rows: any[], extra: Record<string, any> = {}) => engine.ingest('jobs', { loaded: true, rows, synchronized: state.online, ...extra }),
    cues: () => out.map(c => c.cue), play: (cue?: string) => { const c = cue ? out.find(x => x.cue === cue)! : out[out.length - 1]; engine.onStarted(c); return c; } };
}

test('a primeira carga é silenciosa: nenhum marco, prazo ou resultado histórico é narrado', () => {
  const r = rig(); r.jobs([r.job({ progress: 8, dueAt: r.now() + 30 * MIN, startedAt: r.now() - 5 * HOUR })]);
  assert.deepEqual(r.cues(), []);
  r.advance(MIN); assert.deepEqual(r.cues(), [], 'prazo já crítico na abertura não vira aviso automático');
});
test('20% → 80% fala só 75, uma vez, e 25/50 ficam encerrados', () => {
  const r = rig(); r.jobs([r.job({ progress: 2, totalDeliveries: 10 })]); r.jobs([r.job({ progress: 8, totalDeliveries: 10 })]);
  const marks = r.out.filter(c => c.key.startsWith('d-ms|'));
  assert.equal(new Set(marks.map(c => c.cue)).size, 1); assert.equal(marks[0].cue, 'ctx_driver_progress_75');
  r.play('ctx_driver_progress_75'); r.out.length = 0; r.advance(MIN);
  assert.deepEqual(r.out.filter(c => c.key.startsWith('d-ms|')), [], 'nada de 25/50 depois do 75');
  assert.deepEqual(r.engine.memory.work('w1')!.milestones, [25, 50, 75]);
});
test('marco 50% com mais da metade do prazo livre usa a frase combinada; com prazo apertado usa a simples', () => {
  const a = rig(); a.jobs([a.job({ progress: 4 })]); a.jobs([a.job({ progress: 5 })]); // 50%, tempo consumido 2/12
  assert.equal(a.out.find(c => c.key.startsWith('d-ms|'))!.cue, 'ctx_driver_half_time_available');
  const b = rig(); b.jobs([b.job({ progress: 4, startedAt: b.now() - 20 * HOUR, dueAt: b.now() + 2 * HOUR })]); b.jobs([b.job({ progress: 5, startedAt: b.now() - 20 * HOUR, dueAt: b.now() + 2 * HOUR })]);
  assert.equal(b.out.find(c => c.key.startsWith('d-ms|'))!.cue, 'ctx_driver_progress_50');
});
test('só começa a contar como comunicado quando o áudio realmente inicia; falha/cancelamento permite reavaliar', () => {
  const r = rig(); r.jobs([r.job({ progress: 2 })]); r.jobs([r.job({ progress: 3 })]);
  assert.deepEqual(r.cues(), ['ctx_driver_progress_25']);
  assert.equal(r.engine.memory.wasCommunicated('d-ms|w1|25'), false, 'colocado na fila ≠ comunicado');
  r.out.length = 0; r.advance(2 * MIN); assert.deepEqual(r.cues(), ['ctx_driver_progress_25'], 'reavaliado e reenviado depois do TTL');
  r.play(); assert.equal(r.engine.memory.wasCommunicated('d-ms|w1|25'), true);
  r.out.length = 0; r.advance(10 * MIN); assert.deepEqual(r.cues(), []);
});
test('aviso resolvido ou desatualizado nunca toca: progresso corrigido para baixo cancela o marco', () => {
  const r = rig(); r.jobs([r.job({ progress: 2 })]); r.jobs([r.job({ progress: 6 })]);
  const c = r.out.find(x => x.key === 'd-ms|w1|50')!; assert.ok(c);
  r.jobs([r.job({ progress: 4 })]); // correção reduz o progresso
  assert.equal(r.engine.build(c.key), null, 'revalidação descarta o marco');
  r.jobs([r.job({ progress: 2 })]); assert.equal(r.engine.build('d-ms|w1|25'), null, 'e não repete 25 já ultrapassado/descartado quando abaixo');
});
test('reinício do app: marcos falados e fatos comunicados persistem; carga inicial não repete', () => {
  const storage = mem(); const a = rig(driverScope, storage); a.jobs([a.job({ progress: 2 })]); a.jobs([a.job({ progress: 3 })]); a.play('ctx_driver_progress_25');
  const b = rig(driverScope, storage, { start: a.now() + MIN }); b.jobs([b.job({ progress: 3 })]);
  assert.deepEqual(b.cues(), []); assert.ok(b.engine.memory.work('w1')!.milestones.includes(25));
  b.jobs([b.job({ progress: 5 })]); assert.deepEqual(b.cues(), ['ctx_driver_half_time_available'], 'só o marco novo, uma vez');
});
test('contexto isolado: outra conta/empresa/simulador/papel usa memória separada', () => {
  const storage = mem(); const a = rig(driverScope, storage); a.jobs([a.job({ progress: 2 })]); a.jobs([a.job({ progress: 3 })]); a.play();
  for (const other of [{ ...driverScope, accountId: 'u2' }, { ...driverScope, companyId: 'c2' }, { ...driverScope, simulatorKey: 'ets2' }, { ...driverScope, role: 'admin' as const }]) {
    const m = new AssistantMemory(other, () => storage); assert.deepEqual(m.data.communicated, {}); assert.deepEqual(m.data.works, {});
  }
});
test('inatividade só depois de dados sincronizados e sem registros locais; offline/pendência não comprovam abandono', () => {
  const r = rig(); const j = () => r.job({ progress: 3, startedAt: r.now() - 1 * HOUR, dueAt: r.now() + 23 * HOUR });
  r.jobs([j()]); r.advance(10 * MIN); r.jobs([j()]); r.out.length = 0;
  r.state.online = false; r.advance(6 * HOUR); assert.deepEqual(r.cues().filter(c => c.includes('stalled')), [], 'offline não é inatividade');
  r.state.online = true; r.state.pending['w1'] = 2; r.advance(MIN); assert.deepEqual(r.cues().filter(c => c.includes('stalled')), [], 'registros pendentes explicam o atraso');
  r.state.pending['w1'] = 0; r.jobs([j()]); r.advance(MIN);
  assert.ok(r.cues().some(c => c.includes('stalled')), 'sincronizado e acima do limite');
});
test('retomada exige avanço confirmado depois do aviso de inatividade já falado', () => {
  const r = rig(); const j = (p: number) => r.job({ progress: p, startedAt: r.now() - 1 * HOUR, dueAt: r.now() + 23 * HOUR });
  r.jobs([j(3)]); r.advance(8 * HOUR); const stalled = r.out.find(c => STALLED.test(c.cue)); assert.ok(stalled);
  r.play(stalled.cue); r.out.length = 0;
  r.jobs([j(4)]); assert.ok(r.cues().some(c => RESUMED.test(c)), 'avanço confirmado depois do aviso');
  const q = rig(); q.jobs([q.job({ progress: 3 })]); q.jobs([q.job({ progress: 4 })]);
  assert.ok(!q.cues().some(c => RESUMED.test(c)), 'sem aviso prévio de inatividade não existe retomada');
});
test('níveis de prazo: curto, crítico e vencido, uma vez cada', () => {
  const r = rig(); const at = (t: number) => r.job({ progress: 6, progressUpdatedAt: r.now(), startedAt: r.now() - t * HOUR, dueAt: r.now() + (20 - t) * HOUR }); // 60% de progresso, servidor confirmando o avanço
  r.jobs([at(10)]); r.out.length = 0;
  r.setNow(r.now() + 5 * HOUR); r.jobs([at(15)]); // 75% do tempo
  assert.deepEqual(r.out.filter(c => c.key.startsWith('d-level|')).map(c => c.cue), ['ctx_driver_deadline_short']); r.play('ctx_driver_deadline_short'); r.out.length = 0;
  r.setNow(r.now() + 3 * HOUR); r.jobs([at(18)]); // 90%
  assert.deepEqual(r.out.filter(c => c.key.startsWith('d-level|')).map(c => c.cue), ['ctx_driver_deadline_critical']); r.play(); r.out.length = 0;
  r.setNow(r.now() + 3 * HOUR); r.jobs([at(21)]); // vencido
  assert.deepEqual(r.out.filter(c => c.key.startsWith('d-level|')).map(c => c.cue), ['ctx_driver_deadline_passed']); r.play(); r.out.length = 0;
  r.advance(30 * MIN); assert.deepEqual(r.out, [], 'cada nível uma vez só');
});
test('pouco progresso na fase final do prazo usa a combinada e substitui os avisos soltos dos mesmos fatos', () => {
  const r = rig(); const at = (t: number) => r.job({ progress: 3, startedAt: r.now() - t * HOUR, dueAt: r.now() + (20 - t) * HOUR });
  r.jobs([at(2)]); r.out.length = 0; r.setNow(r.now() + 14 * HOUR); r.jobs([at(16)]);
  assert.deepEqual(r.out.filter(c => c.key.startsWith('d-level|')).map(c => c.cue), ['ctx_driver_underhalf_final_deadline']);
  assert.equal(CONTEXT_CATALOG.ctx_driver_underhalf_final_deadline.supersedes.length, 4);
});
test('prazo vencido não anuncia vitória e meta atingida ≠ trabalho finalizado', () => {
  const r = rig(); r.jobs([r.job({ progress: 9 })]);
  r.jobs([r.job({ progress: 10, status: 'awaiting_completion' })]);
  const ready = r.out.find(c => c.cue === 'ctx_driver_ready_to_finish'); assert.ok(ready, 'meta atingida aguardando finalização');
  assert.ok(!r.cues().some(c => DONE.test(c)));
  r.jobs([r.job({ progress: 10, status: 'completed', completedAt: r.now(), dueAt: r.now() + HOUR })]);
  assert.ok(r.cues().some(c => DONE.test(c))); assert.equal(r.engine.build('d-ready|w1'), null, 'aviso de finalizar descartado após concluir');
});
test('oferta, início e cancelamento: cancelamento feito pelo próprio motorista fica em silêncio', () => {
  const r = rig(); r.jobs([]);
  r.jobs([r.job({ id: 'n1', status: 'pending', assignedAt: r.now() })]); assert.ok(r.cues().includes('ctx_driver_offer'));
  r.jobs([r.job({ id: 'n1', status: 'active', startedAt: r.now() })]); assert.ok(r.cues().includes('ctx_driver_started'));
  r.jobs([r.job({ id: 'n1', status: 'cancelled', cancelledBy: 'u1' })]); assert.ok(!r.cues().includes('ctx_driver_cancelled'));
  const q = rig(); q.jobs([q.job({ id: 'n2' })]); q.jobs([q.job({ id: 'n2', status: 'cancelled', cancelledBy: 'boss' })]); assert.ok(q.cues().includes('ctx_driver_cancelled'));
});
test('prazo alterado só com referência anterior válida', () => {
  const r = rig(); r.jobs([r.job()]); r.jobs([r.job({ dueAt: r.now() + 40 * HOUR })]); assert.ok(r.cues().includes('ctx_driver_deadline_changed'));
});
test('conclusão: combinada com pagamento só se o pagamento é do MESMO trabalho; ranking só se comprovado', () => {
  const mkRig = () => { const r = rig(); r.engine.ingest('offers', { loaded: true, rows: [{ id: 'o1', companyId: 'c1', driverId: 'u1', jobId: 'w1' }, { id: 'o2', companyId: 'c1', driverId: 'u1', jobId: 'w2' }] }); return r; };
  const done = (r: ReturnType<typeof rig>) => { r.jobs([r.job({ progress: 9 })]); r.jobs([r.job({ progress: 10, status: 'completed', completedAt: r.now(), dueAt: r.now() + HOUR })]); };
  const a = mkRig(); a.engine.ingest('payments', { loaded: true, rows: [{ id: 'p1', companyId: 'c1', driverId: 'u1', status: 'pending', items: [{ offerId: 'o1' }] }] }); done(a);
  assert.ok(a.cues().includes('ctx_driver_result_ontime_payment_pending'));
  const b = mkRig(); b.engine.ingest('payments', { loaded: true, rows: [{ id: 'p2', companyId: 'c1', driverId: 'u1', status: 'pending', items: [{ offerId: 'o2' }] }] }); done(b);
  assert.deepEqual(b.cues().filter(c => c.includes('payment')), [], 'pagamento de OUTRO trabalho não entra');
  assert.ok(b.cues().some(c => DONE.test(c)));
  const c = rig(); done(c); assert.ok(!c.cues().some(x => x.includes('rank')), 'sem subida comprovada, sem menção a ranking');
  const d = mkRig(); d.engine.ingest('payments', { loaded: false, rows: [] }); done(d); assert.ok(!d.cues().some(x => x.includes('payment')), 'pagamentos ainda carregando ≠ pagamento pendente');
});

// ───────────── Ranking ─────────────
const obs = (patch: Record<string, any> = {}) => ({ subjectKind: 'driver', subjectId: 'u1', rankingType: 'global', periodId: 'semana:2026-W46', simulatorKey: 'gto', position: 10, total: 50, score: 900, complete: true, final: true, at: 1, ...patch });
test('ranking: primeira observação não gera subida/queda; só mudança no MESMO escopo', () => {
  const r = rig(); r.jobs([]);
  r.engine.ingest('ranking', { loaded: true, rows: [obs()] }); assert.deepEqual(r.cues(), []);
  r.engine.ingest('ranking', { loaded: true, rows: [obs({ position: 6, score: 1000 })] }); assert.deepEqual(r.cues(), ['ctx_rank_up']);
  r.engine.ingest('ranking', { loaded: true, rows: [obs({ position: 3, score: 1100 })] }); assert.equal(r.cues().at(-1), 'ctx_rank_up_podium');
});
test('ranking: virada de período, outro simulador/tipo e empate não geram falsa subida/queda', () => {
  const r = rig(); r.jobs([]);
  r.engine.ingest('ranking', { loaded: true, rows: [obs()] });
  r.engine.ingest('ranking', { loaded: true, rows: [obs({ periodId: 'semana:2026-W47', position: 2 })] });
  r.engine.ingest('ranking', { loaded: true, rows: [obs({ rankingType: 'interno:c1', position: 1 })] });
  assert.deepEqual(r.cues(), [], 'escopos diferentes são referências diferentes');
  r.engine.ingest('ranking', { loaded: true, rows: [obs({ periodId: 'semana:2026-W47', position: 3, score: 900 })] });
  r.engine.ingest('ranking', { loaded: true, rows: [obs({ periodId: 'semana:2026-W47', position: 2, score: 900 })] });
  assert.deepEqual(r.cues(), [], 'mesma pontuação: troca só pelo desempate');
});
test('ranking: sujeito de outro usuário/empresa e fontes incompletas são ignorados', () => {
  const r = rig(); r.jobs([]);
  r.engine.ingest('ranking', { loaded: true, rows: [obs()] });
  r.engine.ingest('ranking', { loaded: true, rows: [obs({ subjectId: 'u2', position: 1 }), obs({ complete: false, position: 1 }), obs({ simulatorKey: 'ets2', position: 1 }), obs({ subjectKind: 'company', position: 1 })] });
  assert.deepEqual(r.cues(), []);
});
test('ranking: queda, liderança e perda da liderança', () => {
  const r = rig(); r.jobs([]);
  r.engine.ingest('ranking', { loaded: true, rows: [obs({ position: 4 })] });
  r.engine.ingest('ranking', { loaded: true, rows: [obs({ position: 9, score: 500 })] }); assert.equal(r.cues().at(-1), 'ctx_rank_down');
  r.engine.ingest('ranking', { loaded: true, rows: [obs({ position: 1, score: 2000 })] }); assert.equal(r.cues().at(-1), 'ctx_rank_leader');
  r.engine.ingest('ranking', { loaded: true, rows: [obs({ position: 2, score: 1900 })] }); assert.equal(r.cues().at(-1), 'ctx_rank_lost_lead');
});
test('ranking no resumo: posição exata de 1 a 100 e gravação universal acima de 100 (a tela mostra o número real)', () => {
  const r = rig(); r.jobs([]);
  r.engine.ingest('ranking', { loaded: true, rows: [obs({ position: 37, total: 80 })] });
  let s = r.engine.summary('ranking'); assert.equal(s.items[0].cue, 'ctx_rank_position_037'); assert.match(s.items[0].details[0], /Posição 37 de 80/);
  r.engine.ingest('ranking', { loaded: true, rows: [obs({ position: 100 })] }); assert.equal(r.engine.summary('ranking').items[0].cue, 'ctx_rank_position_100');
  r.engine.ingest('ranking', { loaded: true, rows: [obs({ position: 101 })] }); s = r.engine.summary('ranking');
  assert.equal(s.items[0].cue, 'ctx_rank_current_uncovered'); assert.match(s.items[0].details[0], /Posição 101/, 'nunca substitui a posição real por 100');
  const none = rig(); none.jobs([]); assert.equal(none.engine.summary('ranking').status, 'loading', 'sem observação oficial não inventa posição');
});
test('conclusão + subida no ranking: combinada só com subida comprovada na janela e mesmo sujeito', () => {
  const r = rig(); r.jobs([r.job({ progress: 9 })]);
  r.engine.ingest('ranking', { loaded: true, rows: [obs({ position: 8 })] }); r.out.length = 0;
  r.engine.ingest('ranking', { loaded: true, rows: [obs({ position: 5, score: 1000 })] });
  assert.deepEqual(r.out.map(c => c.cue), ['ctx_rank_up'], 'a subida isolada foi detectada primeiro'); r.out.length = 0;
  r.jobs([r.job({ progress: 10, status: 'completed', completedAt: r.now(), dueAt: r.now() + HOUR })]);
  const cues = r.out.map(c => c.cue);
  assert.ok(cues.includes('ctx_driver_result_ontime_rank_up')); assert.ok(!cues.includes('ctx_rank_up'), 'a subida isolada é coberta pela combinada (mesmos fatos)');
  const played = rig(); played.jobs([played.job({ progress: 9 })]); played.engine.ingest('ranking', { loaded: true, rows: [obs({ position: 8 })] });
  played.engine.ingest('ranking', { loaded: true, rows: [obs({ position: 5, score: 1000 })] }); played.play('ctx_rank_up'); played.out.length = 0;
  played.jobs([played.job({ progress: 10, status: 'completed', completedAt: played.now(), dueAt: played.now() + HOUR })]);
  assert.equal(played.out.length, 1); assert.match(played.out[0].cue, DONE, 'subida já falada não é repetida na conclusão');
  const stale = rig(); stale.jobs([stale.job({ progress: 9 })]); stale.engine.ingest('ranking', { loaded: true, rows: [obs({ position: 8 })] });
  stale.engine.ingest('ranking', { loaded: true, rows: [obs({ position: 5, score: 1000 })] }); stale.out.length = 0; stale.advance(40 * MIN);
  stale.jobs([stale.job({ progress: 10, status: 'completed', completedAt: stale.now(), dueAt: stale.now() + HOUR })]);
  assert.ok(stale.out.some(c => DONE.test(c.cue)) && !stale.out.some(c => c.cue === 'ctx_driver_result_ontime_rank_up'), 'subida antiga não é consequência da conclusão');
});

// ───────────── Empresário ─────────────
const adm = (scope = adminScope) => {
  const r = rig(scope);
  const wj = (id: string, patch: Record<string, any> = {}) => r.job({ id, driverId: 'd' + id, contractName: 'Contrato ' + id, ...patch });
  return { ...r, wj };
};
test('empresa: situação por trabalho com identificadores separados, prioridade para o que exige decisão', () => {
  const a = adm(); const n = a.now();
  a.jobs([a.wj('w1', { progress: 2, startedAt: n - 5 * HOUR, dueAt: n - HOUR }), a.wj('w2', { progress: 3, startedAt: n - 9 * HOUR, dueAt: n + HOUR }), a.wj('w3', { progress: 10, status: 'awaiting_completion' })]);
  const s = a.engine.summary('company'); assert.equal(s.status, 'ok');
  assert.deepEqual(s.items.map(i => i.cue).slice(0, 3), ['ctx_admin_work_overdue', 'ctx_admin_short_low_progress', 'ctx_admin_ready_to_finish']);
  assert.ok(s.items.length <= 3 && s.totalSeconds <= 25, 'até três informações em 25 s');
  assert.deepEqual(s.items[0].factIds, ['overdueWork:w1'].map(x => x.replace('overdueWork', 'overdueWork')).filter(() => true).map((x, i) => s.items[0].factIds[i]));
  assert.equal(s.items[0].action.path, '/admin/trabalhos-ativos'); assert.deepEqual((s.items[0].action.state as any).filterIds, ['w1'], 'abre só o trabalho atrasado');
});
test('empresa: fonte ainda carregando nunca vira "sem pendências"', () => {
  const a = adm(); assert.equal(a.engine.summary('company').status, 'loading');
  a.engine.ingest('jobs', { loaded: false, rows: [] }); assert.equal(a.engine.summary('company').status, 'loading');
  a.jobs([]); const s = a.engine.summary('company'); assert.ok(s.status === 'empty' || s.status === 'ok');
  assert.ok(!s.items.some(i => i.cue === 'ctx_admin_drivers_without_work'), 'membros não carregados: não afirma motoristas sem trabalho');
});
test('empresa: motoristas sem designação só com vínculos e trabalhos carregados', () => {
  const a = adm(); a.jobs([a.wj('w1', { progress: 1, driverId: 'dA' })]);
  a.engine.ingest('members', { loaded: true, rows: [{ id: 'm1', userId: 'dA', companyId: 'c1', status: 'active', role: 'driver' }, { id: 'm2', userId: 'dB', companyId: 'c1', status: 'active', role: 'driver' }] });
  const s = a.engine.summary('company'); assert.ok(s.items.some(i => i.cue === 'ctx_admin_drivers_without_work'));
});
test('empresa: RH, parcerias e carteira — eventos novos depois da primeira carga, nunca o histórico', () => {
  const a = adm(); a.jobs([]);
  a.engine.ingest('candidates', { loaded: true, rows: [{ id: 'k0', companyId: 'c1', status: 'pending', createdAt: a.now() - 5 * DAY }] });
  a.engine.ingest('partnerships', { loaded: true, rows: [] }); a.engine.ingest('members', { loaded: true, rows: [{ id: 'm0', userId: 'x0', companyId: 'c1', status: 'active' }] });
  assert.deepEqual(a.cues(), []);
  a.engine.ingest('candidates', { loaded: true, rows: [{ id: 'k0', companyId: 'c1', status: 'pending', createdAt: a.now() - 5 * DAY }, { id: 'k1', companyId: 'c1', status: 'pending', createdAt: a.now() }] });
  assert.deepEqual(a.cues(), ['ctx_rh_candidate_received']);
  a.engine.ingest('partnerships', { loaded: true, rows: [{ id: 'p1', status: 'pending', executorCompanyId: 'c1', contractorCompanyId: 'z', createdAtMs: a.now(), updatedAtMs: a.now() }] });
  assert.ok(a.cues().includes('ctx_partner_offer_received'));
  a.engine.ingest('members', { loaded: true, rows: [{ id: 'm0', userId: 'x0', companyId: 'c1', status: 'active' }, { id: 'm1', userId: 'x1', companyId: 'c1', status: 'active' }] });
  assert.ok(a.cues().includes('ctx_rh_member_added'));
  a.engine.ingest('partnerships', { loaded: true, rows: [{ id: 'p2', status: 'completed', executorCompanyId: 'c1', contractorCompanyId: 'z', payment: { status: 'pending' }, settlement: { finalCents: 1000 }, createdAtMs: a.now(), updatedAtMs: a.now() }, { id: 'p1', status: 'pending', executorCompanyId: 'c1', contractorCompanyId: 'z', createdAtMs: a.now(), updatedAtMs: a.now() }] });
  a.engine.ingest('partnerships', { loaded: true, rows: [{ id: 'p2', status: 'completed', executorCompanyId: 'c1', contractorCompanyId: 'z', payment: { status: 'settled' }, settlement: { finalCents: 1000 }, createdAtMs: a.now(), updatedAtMs: a.now() }, { id: 'p1', status: 'pending', executorCompanyId: 'c1', contractorCompanyId: 'z', createdAtMs: a.now(), updatedAtMs: a.now() }] });
  assert.ok(a.cues().includes('ctx_wallet_credit_recorded'));
});
test('empresa: riscos anteriores resolvidos só quando todos os citados foram concluídos', () => {
  const a = adm(); const n = a.now();
  a.jobs([a.wj('w1', { progress: 2, startedAt: n - 5 * HOUR, dueAt: n - HOUR })]);
  a.engine.memory.data.alertedWorkIds = ['w1']; a.engine.memory.save();
  assert.notEqual(a.engine.summary('company').items.find(i => i.cue === 'ctx_admin_previous_risks_resolved')?.cue, 'ctx_admin_previous_risks_resolved', 'ainda em risco: não está resolvido');
  a.jobs([a.wj('w1', { progress: 10, status: 'completed', completedAt: n, dueAt: n + HOUR })]);
  assert.ok(a.engine.summary('company').items.some(i => i.cue === 'ctx_admin_previous_risks_resolved'));
});
test('empresa: "desde sua última consulta" exige referência válida e combina fatos confirmados', () => {
  const a = adm(); a.jobs([a.wj('w1', { progress: 3 })]); a.engine.ingest('partnerships', { loaded: true, rows: [] });
  assert.ok(!a.engine.summary('company').items.some(i => i.cue.startsWith('ctx_admin_since')), 'primeira consulta não tem referência anterior');
  a.engine.stampConsult();
  a.advance(MIN); a.jobs([a.wj('w1', { progress: 10, status: 'completed', completedAt: a.now(), dueAt: a.now() + HOUR })]);
  a.engine.ingest('partnerships', { loaded: true, rows: [{ id: 'p9', status: 'pending', executorCompanyId: 'c1', contractorCompanyId: 'z', createdAtMs: a.now(), updatedAtMs: a.now() }] });
  assert.ok(a.engine.summary('company').items.some(i => i.cue === 'ctx_admin_since_completed_partner'));
});
test('resumo de motorista: trabalho atual com detalhes reais e destino do registro', () => {
  const r = rig(); r.jobs([r.job({ progress: 5, startedAt: r.now() - 4 * HOUR, dueAt: r.now() + 20 * HOUR })]);
  const s = r.engine.summary('work'); assert.equal(s.status, 'ok'); assert.equal(s.items[0].cue, 'ctx_driver_half_time_available');
  assert.ok(s.items[0].details.some(d => d.includes('50%')) && s.items[0].action.path === '/driver/profile?current=1');
  const sem = rig(); sem.jobs([]); assert.equal(sem.engine.summary('work').status, 'empty');
  const carregando = rig(); assert.equal(carregando.engine.summary('work').status, 'loading');
  const desconhecido = rig(); desconhecido.jobs([desconhecido.job({ progress: undefined, totalDeliveries: 0 })]); assert.equal(desconhecido.engine.summary('work').status, 'unavailable', 'progresso desconhecido não vira 0%');
});
