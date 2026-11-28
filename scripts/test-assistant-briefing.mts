// Testes CONTROLADOS (dados fictícios, relógio e áudio simulados) das três consultas: diário, memória, pendências, prioridade,
// revalidação, voz e continuidade entre aparelhos. Não substituem validação em aparelho real.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ContextualAssistant } from '../src/lib/assistant/engine.ts';
import { AssistantMemory, type MemoryScope } from '../src/lib/assistant/memory.ts';
import { AssistantRuntime } from '../src/lib/assistant/runtime.ts';
import { VoiceAssistantController, type VoicePlay, type VoiceScope, type VoiceTransport } from '../src/lib/voiceAssistantCore.ts';
import { eventIdOf, eventsOfChange, eventsOfRow, mergeEvents, selectHappened, visibleTo, type JournalEvent } from '../src/lib/assistant/journal.ts';
import { adoptDurable, memoryDocId, mergeDurable, toDurable } from '../src/lib/assistant/memorySync.ts';
import { eventsOfChange as serverChange, eventsOfRow as serverRow } from '../functions/src/assistantEvents.ts';

const MIN = 60_000, HOUR = 3_600_000, DAY = 24 * HOUR;
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, raw: m }; };
const driverScope: MemoryScope = { accountId: 'u1', role: 'driver', companyId: 'c1', simulatorKey: 'gto' };
const adminScope: MemoryScope = { accountId: 'a1', role: 'admin', companyId: 'c1', simulatorKey: 'gto' };

function rig(scope: MemoryScope = adminScope, storage = mem(), start = Date.UTC(2026, 10, 22, 12, 0, 0)) {
  let now = start; const state = { online: true, pending: {} as Record<string, number> };
  const engine = new ContextualAssistant(scope, new AssistantMemory(scope, () => storage, () => now),
    { now: () => now, online: () => state.online, pendingSync: id => state.pending[id] ?? 0, dispatch: () => undefined, name: id => ({ d1: 'Caio Lima', d2: 'Ana Souza' } as Record<string, string>)[id] ?? '' });
  const job = (patch: Record<string, any> = {}) => ({ id: 'w1', companyId: 'c1', driverId: scope.role === 'driver' ? scope.accountId : 'd1', simulatorId: 'gto', status: 'active', contractName: 'Frete Norte',
    totalDeliveries: 10, progress: 4, createdAt: now - 3 * HOUR, assignedAt: now - 3 * HOUR, startedAt: now - 2 * HOUR, dueAt: now + 10 * HOUR, userId: 'a1', ...patch });
  return { engine, state, storage, job, now: () => now, advance: (ms: number) => { now += ms; engine.tick(); }, setNow: (t: number) => { now = t; },
    jobs: (rows: any[], extra: Record<string, any> = {}) => engine.ingest('jobs', { loaded: true, rows, synchronized: state.online, ...extra }) };
}
const ev = (over: Partial<JournalEvent> & Pick<JournalEvent, 'at' | 'type'>): JournalEvent => ({ id: eventIdOf(over.at, over.workId ?? 'w9', over.type), workId: 'w9', companyId: 'c1', driverId: 'd1', actorId: '', name: 'Frete Sul', source: 'server', ...over });

// ───────────────────────── Diário: identidade, derivação, paridade com o servidor ─────────────────────────
test('diário: um trabalho criado e concluído implica os três acontecimentos, com horário de ocorrência e id cronológica', () => {
  const t = Date.UTC(2026, 10, 22, 10);
  const done = { id: 'w1', companyId: 'c1', driverId: 'd1', status: 'completed', contractName: 'Frete Norte', assignedAt: t, startedAt: t + HOUR, completedAt: t + 5 * HOUR, dueAt: t + 8 * HOUR, userId: 'a1', totalDeliveries: 10 };
  const events = eventsOfRow('w1', done);
  assert.deepEqual(events.map(e => e.type), ['work_assigned', 'work_started', 'work_completed']);
  assert.deepEqual(events.map(e => e.at), [t, t + HOUR, t + 5 * HOUR]);
  const ids = events.map(e => e.id); assert.deepEqual([...ids].sort(), ids, 'ids ordenam por hora');
  assert.match(ids[0], /^\d{13}_w1_work_assigned$/);
});
test('diário: a mesma mudança entregue duas vezes gera as MESMAS ids; entrega fora de ordem só acrescenta o fato dela', () => {
  const t = 1_800_000_000_000, before = { id: 'w1', companyId: 'c1', driverId: 'd1', status: 'pending', assignedAt: t, contractName: 'X', userId: 'a1' };
  const after = { ...before, status: 'active', startedAt: t + 1000 }, done = { ...after, status: 'completed', completedAt: t + 9000 };
  const a = eventsOfChange('w1', before, after, t + 2000), b = eventsOfChange('w1', before, after, t + 99_999);
  assert.deepEqual(a.map(e => e.id), b.map(e => e.id), 'repetir não muda identidade'); assert.deepEqual(a.map(e => e.type), ['work_started']);
  // chegou primeiro a conclusão (antes→concluído) e só depois a partida: cada um traz só o seu e nenhum regride o outro.
  const late = eventsOfChange('w1', undefined, done, t + 10_000), ids = new Set(late.map(e => e.id));
  assert.ok([...a, ...late].every(e => ids.has(e.id) || e.type === 'work_started'));
  assert.equal(new Set([...a, ...late].map(e => e.id)).size, late.length, 'união por id não duplica');
});
test('diário: troca de prazo vira acontecimento próprio (id com o novo prazo); variação mínima e trabalho encerrado são ignorados', () => {
  const t = 1_800_000_000_000, before = { id: 'w1', companyId: 'c1', driverId: 'd1', status: 'active', startedAt: t, dueAt: t + 10 * HOUR, contractName: 'X' };
  const moved = { ...before, dueAt: t + 14 * HOUR }, e = eventsOfChange('w1', before, moved, t + HOUR);
  assert.equal(e.length, 1); assert.equal(e[0].type, 'work_due_changed'); assert.equal(e[0].fromDueMs, t + 10 * HOUR); assert.equal(e[0].toDueMs, t + 14 * HOUR); assert.match(e[0].id, new RegExp(`_work_due_changed_${t + 14 * HOUR}$`));
  assert.equal(eventsOfChange('w1', before, { ...before, dueAt: t + 10 * HOUR + 30_000 }, t).length, 0, 'menos de 1 min é ruído');
  assert.equal(eventsOfChange('w1', before, { ...moved, status: 'completed', completedAt: t + 2 * HOUR }, t).some(x => x.type === 'work_due_changed'), false);
});
test('diário: recusa (o próprio motorista cancelou sem ter iniciado) é diferente de cancelamento pela empresa', () => {
  const t = 1_800_000_000_000, base = { id: 'w1', companyId: 'c1', driverId: 'd1', assignedAt: t, status: 'cancelled', cancelledAt: t + 5000, contractName: 'X' };
  assert.equal(eventsOfRow('w1', { ...base, cancelledBy: 'd1' }).find(e => e.type !== 'work_assigned')!.type, 'work_declined');
  assert.equal(eventsOfRow('w1', { ...base, cancelledBy: 'a1' }).find(e => e.type !== 'work_assigned')!.type, 'work_cancelled');
});
test('diário: quem fez a ação não recebe aviso dela; cada papel vê só o seu', () => {
  const mine = ev({ at: 10, type: 'work_cancelled', actorId: 'a1' });
  assert.equal(visibleTo(mine, 'admin', 'a1'), false, 'o empresário que cancelou não recebe "foi cancelado"');
  assert.equal(visibleTo(mine, 'admin', 'a2'), true); assert.equal(visibleTo(mine, 'driver', 'd1'), true); assert.equal(visibleTo(mine, 'driver', 'd7'), false, 'outro motorista nunca vê');
});
test('diário: servidor e aplicativo calculam as MESMAS identidades (paridade)', () => {
  const t = 1_800_000_000_000;
  const jobs = [{ id: 'p1', companyId: 'c1', driverId: 'd1', status: 'completed', assignedAt: t, startedAt: t + 10, completedAt: t + 99, dueAt: t + 500, userId: 'a1', contractName: 'A', totalDeliveries: 4 },
    { id: 'p2', companyId: 'c1', motoristaId: 'd2', status: 'cancelled', createdAt: t, cancelledAt: t + 7, cancelledBy: 'd2', contractSnapshot: { name: 'B' } }, { id: 'p3', companyId: 'c1', driverId: 'd3', status: 'active', startedAt: t, deleted: true }];
  for (const j of jobs) { const a = eventsOfRow(j.id, j).map(e => [e.id, e.type, e.at, e.actorId]), b = serverRow(j.id, j).map(e => [e.id, e.type, e.at, e.actorId]); assert.deepEqual(a, b, j.id); }
  const before = { ...jobs[0], status: 'active', completedAt: undefined, dueAt: t + 400 };
  assert.deepEqual(eventsOfChange('p1', before, jobs[0], t + 1000).map(e => e.id), serverChange('p1', before, jobs[0], t + 1000).map(e => e.id));
});
test('diário: união por id prefere o registro do servidor e ordena do mais recente ao mais antigo', () => {
  const a = ev({ at: 100, type: 'work_started', source: 'rows' }), b = { ...a, source: 'server' as const, recordedAt: 150 }, c = ev({ at: 300, type: 'work_completed' });
  const merged = mergeEvents([a, c], [b]);
  assert.equal(merged.length, 2); assert.equal(merged[0].at, 300); assert.equal(merged.find(e => e.id === a.id)!.source, 'server');
});

// ───────────────────────── Seleção: primeiro acesso, atrasados, parciais ─────────────────────────
test('primeiro acesso (sem referência) não inventa acontecimentos; sete novidades mostram três e deixam quatro disponíveis', () => {
  const events = Array.from({ length: 7 }, (_, i) => ev({ at: 1000 + i, type: 'work_completed', workId: `w${i}` }));
  assert.deepEqual(selectHappened({ events, referenceAt: null, presented: {}, role: 'admin', uid: 'a1' }), { shown: [], more: 0, total: 0, firstUse: true });
  const r = selectHappened({ events, referenceAt: 500, presented: {}, role: 'admin', uid: 'a1' });
  assert.equal(r.shown.length, 3); assert.equal(r.more, 4); assert.equal(r.total, 7);
});
test('acontecimento atrasado (ocorreu antes da referência mas só foi gravado depois) ainda aparece, sem repetir os já apresentados', () => {
  const late = ev({ at: 900, type: 'work_completed', workId: 'wl', recordedAt: 2000 }), old = ev({ at: 800, type: 'work_completed', workId: 'wo', recordedAt: 800 });
  const r = selectHappened({ events: [late, old], referenceAt: 1000, presented: {}, role: 'admin', uid: 'a1' });
  assert.deepEqual(r.shown.map(e => e.workId), ['wl']);
  assert.equal(selectHappened({ events: [late], referenceAt: 1000, presented: { [late.id]: 3000 }, role: 'admin', uid: 'a1' }).total, 0, 'já apresentado não volta');
});

// ───────────────────────── Memória: isolamento, abrir ≠ consumir, apresentar só o mostrado ─────────────────────────
test('memória: isolada por pessoa, papel, empresa e simulador (outro escopo nunca reaproveita referência nem apresentados)', () => {
  const storage = mem(), now = () => 1_000_000;
  const a = new AssistantMemory(adminScope, () => storage, now); a.setReference(500); a.markPresented(['x1']);
  for (const other of [{ ...adminScope, accountId: 'a2' }, { ...adminScope, role: 'driver' as const }, { ...adminScope, companyId: 'c2' }, { ...adminScope, simulatorKey: 'ets2' }]) {
    const m = new AssistantMemory(other, () => storage, now); assert.equal(m.reference(), null, JSON.stringify(other)); assert.deepEqual(m.presentedIds(), {});
  }
  assert.equal(new AssistantMemory(adminScope, () => storage, now).reference(), 500, 'o mesmo escopo lembra');
});
test('abrir o app e carregar dados NÃO consome novidades nem cria referência; só uma consulta pedida cria', () => {
  const r = rig(); r.jobs([r.job()]); r.advance(5 * MIN); r.jobs([r.job({ progress: 6 })]);
  assert.equal(r.engine.memory.reference(), null); assert.deepEqual(r.engine.memory.presentedIds(), {});
  const first = r.engine.briefing('happened'); assert.equal(first.firstUse, true); assert.deepEqual(first.items, []);
  assert.equal(r.engine.ensureReference(), true); assert.equal(r.engine.memory.reference(), r.now());
});
test('apresentar três de sete marca SÓ esses três; a referência não avança até nada sobrar', () => {
  const r = rig(); r.jobs([r.job()]); r.engine.ensureReference(); const ref = r.now();
  const events = Array.from({ length: 7 }, (_, i) => ev({ at: ref + (i + 1) * MIN, type: 'work_completed', workId: `n${i}` }));
  r.setNow(ref + 20 * MIN);
  const b1 = r.engine.briefing('happened', { events, eventsLoaded: true, coverageSinceMs: ref - DAY });
  assert.equal(b1.items.length, 3); assert.equal(b1.more.length, 4);
  r.engine.commitHappened(b1.items.map(i => i.id), b1.more.length);
  assert.equal(r.engine.memory.reference(), ref, 'a referência fica: ainda há itens sem apresentar');
  const b2 = r.engine.briefing('happened', { events, eventsLoaded: true, coverageSinceMs: ref - DAY });
  assert.equal(b2.items.length + b2.more.length, 4, 'restam exatamente quatro'); assert.ok(b2.items.every(i => !b1.items.some(x => x.id === i.id)), 'nenhum repetido');
  r.engine.commitHappened(b2.items.map(i => i.id), b2.more.length);
  const b3 = r.engine.briefing('happened', { events, eventsLoaded: true, coverageSinceMs: ref - DAY });
  r.engine.commitHappened(b3.items.map(i => i.id), b3.more.length);
  assert.ok((r.engine.memory.reference() ?? 0) > ref, 'agora a referência avança'); assert.equal(r.engine.briefing('happened', { events, eventsLoaded: true }).items.length, 0);
});
test('trabalho criado E concluído durante a ausência aparece pelos registros carregados, mesmo sem diário no servidor', () => {
  const r = rig(); r.jobs([r.job({ id: 'old', status: 'completed', completedAt: r.now() - 2 * DAY, startedAt: r.now() - 3 * DAY, assignedAt: r.now() - 3 * DAY, createdAt: r.now() - 3 * DAY })]);
  r.engine.ensureReference(); const ref = r.now(); r.advance(6 * HOUR);
  r.jobs([r.job({ id: 'old', status: 'completed', completedAt: ref - 2 * DAY, startedAt: ref - 3 * DAY, assignedAt: ref - 3 * DAY, createdAt: ref - 3 * DAY }),
    r.job({ id: 'quick', contractName: 'Relâmpago', status: 'completed', assignedAt: ref + HOUR, createdAt: ref + HOUR, startedAt: ref + 2 * HOUR, completedAt: ref + 4 * HOUR, dueAt: ref + 9 * HOUR })]);
  const b = r.engine.briefing('happened', { events: [], eventsLoaded: true, coverageSinceMs: ref - DAY });
  const text = [...b.items, ...b.more].map(i => i.fact).join(' | ');
  assert.match(text, /concluiu Relâmpago|concluiu\s+Relâmpago/); assert.ok(![...b.items, ...b.more].some(i => i.fact.includes('Frete Norte')), 'o que já era conhecido não volta');
});
test('cobertura parcial é dita: sem diário ou referência anterior ao começo do histórico', () => {
  const r = rig(); r.jobs([r.job()]); r.engine.ensureReference(); r.advance(HOUR); r.jobs([r.job()]);
  assert.match(r.engine.briefing('happened', { events: [], eventsLoaded: true, coverageSinceMs: null }).coverage ?? '', /ainda não existe/);
  assert.match(r.engine.briefing('happened', { events: [], eventsLoaded: true, coverageSinceMs: r.now() }).coverage ?? '', /histórico completo começa em/);
  assert.equal(r.engine.briefing('happened', { events: [], eventsLoaded: true, coverageSinceMs: r.now() - 10 * DAY }).coverage, null);
});

// ───────────────────────── O que faço agora? e Como está o andamento? ─────────────────────────
test('meta atingida aguardando finalização: orienta FINALIZAR (não anuncia conclusão) e diz quando resolve', () => {
  const r = rig(adminScope); r.jobs([r.job({ progress: 10, totalDeliveries: 10, status: 'awaiting_completion', dueAt: r.now() + 20 * HOUR })]);
  const b = r.engine.briefing('next'); assert.equal(b.status, 'ok');
  const it = b.items[0]; assert.equal(it.kind, 'ready'); assert.equal(it.actionLabel, 'Finalizar trabalho');
  assert.match(it.reason, /finalização|finalizar/i); assert.doesNotMatch(it.fact + it.reason, /conclu[ií]d[oa] com sucesso/i); assert.match(it.resolves, /concluído/);
  assert.ok(it.evidence.length > 0, 'a evidência vem dos dados oficiais');
});
test('prioridade: urgência antes de novidade; finalização não some sob RH; avisos do mesmo trabalho viram UM', () => {
  const r = rig(adminScope), t = r.now();
  r.engine.ingest('candidates', { loaded: true, rows: [{ id: 'k1', companyId: 'c1', status: 'pending', createdAt: t - MIN, name: 'Fulano' }] });
  r.jobs([r.job({ id: 'late', contractName: 'Atrasado', dueAt: t - 5 * HOUR, progress: 3, progressUpdatedAt: t - 30 * HOUR }),
    r.job({ id: 'fin', contractName: 'Pronto', progress: 10, status: 'awaiting_completion', driverId: 'd2' })], { synchronized: true });
  r.advance(MIN);
  const b = r.engine.briefing('next'), all = [...b.items, ...b.more];
  assert.equal(all[0].kind, 'overdue', 'prazo vencido exige intervenção primeiro'); assert.ok(all.findIndex(i => i.kind === 'ready') < all.findIndex(i => i.kind === 'candidate'), 'finalização antes da candidatura nova');
  assert.equal(all.filter(i => i.id.endsWith('|late')).length, 1, 'vencido + sem avanço do mesmo trabalho = um item');
});
test('driver: progresso de 20% para 80% mostra 80% e as viagens restantes, sem sequência de marcos', () => {
  const r = rig(driverScope); r.jobs([r.job({ progress: 2 })]); r.advance(10 * MIN); r.jobs([r.job({ progress: 8 })]);
  const b = r.engine.briefing('status'), it = b.items[0];
  assert.match(it.fact, /80%/); assert.match(it.fact, /faltam 2/); assert.equal(b.items.filter(i => /25%|50%|75%/.test(i.fact)).length, 0);
  assert.ok(it.evidence.some(l => /8 de 10 viagens/.test(l)));
});
test('dados carregando, em cache ou com registro local pendente nunca viram "tudo certo" nem "sem avanço"', () => {
  const r = rig(adminScope); assert.equal(r.engine.briefing('next').status, 'loading');
  r.state.online = false; r.jobs([r.job({ progress: 1, progressUpdatedAt: r.now() - 40 * HOUR })], { synchronized: false });
  const b = r.engine.briefing('next'); assert.ok(!b.items.some(i => i.kind === 'stalled'), 'sem conexão não conclui falta de avanço');
  const e = rig(adminScope); e.state.online = false; e.jobs([e.job({ progress: 5 })], { synchronized: false });
  const none = e.engine.briefing('next'); assert.equal(none.status, 'empty'); assert.match(none.note ?? '', /não afirmo|sem confirmação/i);
  assert.match(e.engine.briefing('status').items[0].syncNote ?? '', /Sem conexão|sem confirmação/i);
});
test('ranking: em novo período não há queda nem subida; o cartão é só informação', () => {
  const r = rig(driverScope); r.jobs([r.job()]);
  const obs = (patch: Record<string, any> = {}) => ({ subjectKind: 'driver', subjectId: 'u1', rankingType: 'global', periodId: 'semana:2026-W46', simulatorKey: 'gto', position: 3, total: 50, score: 900, complete: true, final: true, at: 1, ...patch });
  r.engine.ingest('ranking', { loaded: true, rows: [obs()] }); r.engine.ingest('ranking', { loaded: true, rows: [obs({ periodId: 'semana:2026-W47', position: 20, score: 100 })] });
  const text = JSON.stringify(r.engine.briefing('next', {})); assert.doesNotMatch(text, /caiu|subiu|queda|piorou/i);
});

// ───────────────────────── Pendências: ativa → resolvida/substituída, só com dados confirmados ─────────────────────────
test('pendência resolvida: some quando os dados oficiais confirmam, com o motivo; adiar/abrir/ouvir NÃO resolve', () => {
  const r = rig(adminScope); r.jobs([r.job({ id: 'p1', progress: 10, status: 'awaiting_completion', contractName: 'Pronto' })]);
  r.engine.briefing('next'); assert.equal(r.engine.memory.registry()['ready|p1']?.status, 'active');
  r.engine.snooze('wallet' as any, 'p1', HOUR); r.engine.briefing('next'); assert.equal(r.engine.memory.registry()['ready|p1']?.status, 'active', 'adiar só controla a apresentação');
  r.advance(MIN); r.jobs([r.job({ id: 'p1', progress: 10, status: 'completed', completedAt: r.now(), contractName: 'Pronto' })]);
  const b = r.engine.briefing('status'); const rec = r.engine.memory.registry()['ready|p1'];
  assert.equal(rec.status, 'resolved'); assert.match(rec.resolution ?? '', /concluído/); assert.equal(b.resolvedRecent.length, 1);
  assert.equal(r.engine.briefing('next').items.some(i => i.id === 'ready|p1'), false);
});
test('sem dados confirmados (offline/não sincronizado) a pendência NÃO é marcada resolvida', () => {
  const r = rig(adminScope); r.jobs([r.job({ id: 'p1', progress: 10, status: 'awaiting_completion' })]); r.engine.briefing('next');
  r.state.online = false; r.jobs([r.job({ id: 'p1', progress: 10, status: 'completed', completedAt: r.now() })], { synchronized: false });
  r.engine.briefing('next'); assert.equal(r.engine.memory.registry()['ready|p1'].status, 'active', 'registro local não confirmado');
  r.state.online = true; r.jobs([r.job({ id: 'p1', progress: 10, status: 'completed', completedAt: r.now() })], { synchronized: true });
  r.engine.briefing('next'); assert.equal(r.engine.memory.registry()['ready|p1'].status, 'resolved');
});
test('orientação substituída: sem avanço virou prazo vencido no mesmo trabalho (não é "resolvida")', () => {
  const r = rig(adminScope), t = r.now();
  r.jobs([r.job({ id: 'p2', progress: 3, dueAt: t + 40 * MIN, startedAt: t - 10 * HOUR, progressUpdatedAt: t - 9 * HOUR })]); r.engine.briefing('next');
  const first = Object.values(r.engine.memory.registry()).filter(x => x.entityId === 'p2' && x.status === 'active'); assert.ok(first.length >= 1);
  r.advance(2 * HOUR); r.jobs([r.job({ id: 'p2', progress: 3, dueAt: t + 40 * MIN, startedAt: t - 10 * HOUR, progressUpdatedAt: t - 9 * HOUR })]); r.engine.briefing('next');
  const states = Object.values(r.engine.memory.registry()).filter(x => x.entityId === 'p2').map(x => `${x.kind}:${x.status}`);
  assert.ok(states.some(s => s === 'overdue:active'), states.join(',')); assert.ok(!states.some(s => /resolved/.test(s) && /short|risk|stalled/.test(s)), `substituída, não resolvida: ${states}`);
});

// ───────────────────────── Ação revalidada ao abrir ─────────────────────────
test('ao abrir: pendência que mudou, trabalho de outro motorista e dados carregando são tratados com mensagem correta', () => {
  const rt = new AssistantRuntime(fakeVoice().voice);
  rt.configure(adminScope, { storage: mem, now: () => Date.UTC(2026, 10, 22, 12) , online: () => true });
  const t = Date.UTC(2026, 10, 22, 12);
  rt.ingest('jobs', { loaded: true, synchronized: true, rows: [{ id: 'p1', companyId: 'c1', driverId: 'd1', simulatorId: 'gto', status: 'awaiting_completion', progress: 10, totalDeliveries: 10, contractName: 'Pronto', startedAt: t - HOUR, dueAt: t + 8 * HOUR }] });
  const item = rt.briefing('next').items[0]; assert.equal(item.kind, 'ready');
  assert.equal(rt.revalidate(item).ok, true);
  rt.ingest('jobs', { loaded: true, synchronized: true, rows: [{ id: 'p1', companyId: 'c1', driverId: 'd1', simulatorId: 'gto', status: 'completed', completedAt: t, progress: 10, totalDeliveries: 10, contractName: 'Pronto' }] });
  const gone = rt.revalidate(item); assert.equal(gone.ok, false); assert.match((gone as any).message, /já foi resolvida|mudou/);
  const foreign = { ...item, guard: { type: 'work', workId: 'zz' } as const };
  assert.equal(rt.revalidate(foreign as any).ok, false, 'trabalho inexistente/de outro contexto não abre');
  const drv = new AssistantRuntime(fakeVoice().voice); drv.configure(driverScope, { storage: mem, now: () => t, online: () => true });
  drv.ingest('jobs', { loaded: true, synchronized: true, rows: [{ id: 'mine', companyId: 'c1', driverId: 'u1', simulatorId: 'gto', status: 'active', progress: 2, totalDeliveries: 10, startedAt: t - HOUR, dueAt: t + 8 * HOUR, contractName: 'M' }, { id: 'theirs', companyId: 'c1', driverId: 'u9', simulatorId: 'gto', status: 'active', progress: 2, totalDeliveries: 10, startedAt: t - HOUR, dueAt: t + 8 * HOUR }] });
  const other = { ...item, guard: { type: 'work', workId: 'theirs' } as const };
  assert.equal(drv.revalidate(other as any).ok, false, 'motorista não abre trabalho de outro motorista');
});

// ───────────────────────── Voz: fila única, cobertura, revalidação, Modo Pro ─────────────────────────
function fakeVoice() {
  const spoken: any[][] = []; const settings = { categories: {}, voice: 'male', context: true } as any;
  const voice: any = { setLegacyFilter() { /* nada */ }, getSnapshot: () => ({ settings }), contextual: () => true, speakSummary: (items: any[]) => { spoken.push(items); return 'started'; }, stop() { /* nada */ } };
  return { voice, spoken };
}
test('voz: só toca item com frase aprovada; sem cobertura mantém o texto; cada fala é revalidada e o resultado fica registrado', () => {
  const { voice, spoken } = fakeVoice(), rt = new AssistantRuntime(voice), t = Date.UTC(2026, 10, 22, 12);
  rt.configure(adminScope, { storage: mem, now: () => t, online: () => true });
  rt.ingest('jobs', { loaded: true, synchronized: true, rows: [{ id: 'p1', companyId: 'c1', driverId: 'd1', simulatorId: 'gto', status: 'awaiting_completion', progress: 10, totalDeliveries: 10, contractName: 'Pronto', startedAt: t - HOUR, dueAt: t + 8 * HOUR }] });
  const nextB = rt.briefing('next'); assert.equal(rt.listen(nextB), 'nocoverage', 'cartões do "o que faço agora" sem cue não inventam fala'); assert.equal(spoken.length, 0);
  const happened = { ...nextB, kind: 'happened' as const, items: [{ ...nextB.items[0], id: 'h1', cue: 'ctx_admin_completed_ontime' }, { ...nextB.items[0], id: 'h2', cue: 'ctx_admin_work_declined' }, { ...nextB.items[0], id: 'h3', cue: 'ctx_admin_completed_late' }, { ...nextB.items[0], id: 'h4', cue: 'ctx_admin_completed_late' }] };
  assert.equal(rt.listen(happened), 'started'); assert.equal(spoken[0].length, 3, 'no máximo três falas');
  spoken[0][0].onEnd('completed'); spoken[0][1].onEnd('interrupted');
  assert.equal(rt.audioOutcome('h1')?.state, 'completed'); assert.equal(rt.audioOutcome('h2')?.state, 'interrupted'); assert.equal(rt.audioOutcome('h3'), undefined);
});
test('voz: prazo alterado antes de o áudio tocar descarta a orientação desatualizada', () => {
  const { voice, spoken } = fakeVoice(), rt = new AssistantRuntime(voice); const t = Date.UTC(2026, 10, 22, 12);
  rt.configure(adminScope, { storage: mem, now: () => t, online: () => true });
  const row = (dueAt: number) => ({ id: 'mine', companyId: 'c1', driverId: 'd1', simulatorId: 'gto', status: 'active', progress: 2, totalDeliveries: 10, startedAt: t - 9 * HOUR, dueAt, contractName: 'M', progressUpdatedAt: t - 5 * MIN });
  rt.ingest('jobs', { loaded: true, synchronized: true, rows: [row(t - 5 * HOUR)] });   // prazo vencido
  const b = rt.briefing('next'); const item = b.items.find(i => i.kind === 'overdue'); assert.ok(item, 'há orientação de prazo vencido');
  // a frase aprovada é anexada só para exercitar a fila de voz; o catálogo real decide a cobertura em produção.
  const speakable = { ...b, items: [{ ...item!, cue: 'ctx_admin_completed_late' }] };
  assert.equal(rt.listen(speakable), 'started'); const revalidate = spoken[0][0].revalidate as () => boolean;
  assert.equal(revalidate(), true, 'ainda vale');
  rt.ingest('jobs', { loaded: true, synchronized: true, rows: [row(t + 30 * HOUR)] });   // o prazo foi estendido antes de tocar
  assert.equal(revalidate(), false, 'a orientação com o prazo anterior é descartada');
});
class Clk { now = 7_000_000; next = 0; t = new Map<number, { at: number; fn: () => void }>(); set = (fn: () => void, ms: number) => { const id = ++this.next; this.t.set(id, { at: this.now + ms, fn }); return id; }; clear = (id: any) => { this.t.delete(Number(id)); }; }
class Tr implements VoiceTransport { plays: VoicePlay[] = []; active: { done: (r: 'played' | 'skipped') => void } | null = null;
  play(r: VoicePlay) { assert.equal(this.active, null, 'nunca dois áudios juntos'); this.plays.push(r); r.onStart(); return new Promise<'played' | 'skipped'>(done => { this.active = { done }; }); }
  finish() { const o = this.active; this.active = null; o?.done('played'); } stop() { const o = this.active; this.active = null; o?.done('skipped'); } configure() { /* nada */ } }
const flush = async () => { for (let n = 0; n < 8; n++) await Promise.resolve(); };
const vscope = (): VoiceScope => ({ userId: 'u1', role: 'driver', companyId: 'c1', simulatorId: 'gto', route: '/driver', greetingState: 'idle', greetingReady: false });
test('Modo Pro: com a confirmação em andamento o resumo NÃO a interrompe e não duplica; ao parar uma fala, o resultado é "interrompida"', async () => {
  const clk = new Clk(), tr = new Tr(), store = new Map<string, string>();
  const controller = new VoiceAssistantController({ transport: tr, storage: () => ({ getItem: k => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); } }), now: () => clk.now, random: () => .3, setTimer: clk.set, clearTimer: clk.clear });
  controller.setContext(vscope());
  const rt = new AssistantRuntime(controller as any); rt.configure(driverScope, { storage: mem, now: () => clk.now, online: () => true });
  const brief = { kind: 'happened' as const, status: 'ok' as const, title: 't', more: [], resolvedRecent: [], generatedAt: 0, items: [{ id: 'k1', kind: 'work_started', fact: 'f', reason: '', action: { path: '/' }, guard: { type: 'none' } as const, resolves: '', evidence: [], at: null, state: 'new' as const, severity: 1 as const, cue: 'ctx_driver_started', group: 1, actionLabel: 'x' }] };
  controller.setExternalBusy(true);
  assert.equal(rt.listen(brief as any), 'busy', 'o aviso do Modo Pro tem prioridade'); await flush(); assert.equal(tr.plays.length, 0);
  controller.setExternalBusy(false);
  assert.equal(rt.listen(brief as any), 'started'); await flush(); assert.equal(tr.plays.length, 1);
  controller.stop(); await flush(); assert.equal(rt.audioOutcome('k1')?.state, 'interrupted');
  assert.equal(rt.listen(brief as any), 'started'); await flush(); tr.finish(); await flush(); assert.equal(rt.audioOutcome('k1')?.state, 'completed');
});

// ───────────────────────── Continuidade entre aparelhos e troca de contexto ─────────────────────────
test('entre aparelhos: referência máxima, apresentados em união, pendência resolvida em outro aparelho vence; escopo diferente nunca se mistura; unir é idempotente', () => {
  const clock = () => 9_000_000, sA = mem(), sB = mem();
  const A = new AssistantMemory(adminScope, () => sA, clock), B = new AssistantMemory(adminScope, () => sB, clock);
  A.setReference(1000); A.markPresented(['x1']); A.putRegistry([{ id: 'ready|p1', kind: 'ready', entityId: 'p1', status: 'resolved', firstSeenAt: 1, lastSeenAt: 5, updatedAt: 900, resolvedAt: 900, fact: 'f', resolution: 'ok' }]);
  B.setReference(700); B.markPresented(['x2']); B.putRegistry([{ id: 'ready|p1', kind: 'ready', entityId: 'p1', status: 'active', firstSeenAt: 1, lastSeenAt: 300, updatedAt: 300, fact: 'f' }]);
  const merged = mergeDurable(toDurable('a1', B.data), toDurable('a1', A.data));
  assert.equal(merged.referenceAt, 1000); assert.deepEqual(Object.keys(merged.presented).sort(), ['x1', 'x2']); assert.equal(merged.registry['ready|p1'].status, 'resolved');
  assert.deepEqual(mergeDurable(merged, toDurable('a1', A.data)), merged, 'idempotente'); assert.deepEqual(mergeDurable(toDurable('a1', A.data), merged).presented, merged.presented, 'comutativo nos campos');
  B.data = adoptDurable(B.data, merged); assert.equal(B.reference(), 1000); assert.equal(B.registry()['ready|p1'].status, 'resolved');
  const other = new AssistantMemory({ ...adminScope, companyId: 'c2' }, () => mem(), clock); other.setReference(5);
  assert.equal(mergeDurable(toDurable('a1', other.data), toDurable('a1', A.data)).referenceAt, 5, 'outro escopo não é aproveitado');
  assert.notEqual(memoryDocId('a1', 'x'), memoryDocId('a1', 'y')); assert.match(memoryDocId('a1', 'x'), /^a1__/);
});
test('troca de usuário, papel, empresa e simulador: o conteúdo anterior some e o novo contexto começa limpo', () => {
  const rt = new AssistantRuntime(fakeVoice().voice), t = Date.UTC(2026, 10, 22, 12), storage = mem();
  rt.configure(adminScope, { storage: () => storage, now: () => t, online: () => true });
  rt.ingest('jobs', { loaded: true, synchronized: true, rows: [{ id: 'p1', companyId: 'c1', driverId: 'd1', simulatorId: 'gto', status: 'awaiting_completion', progress: 10, totalDeliveries: 10, contractName: 'Pronto', startedAt: t - HOUR, dueAt: t + HOUR }] });
  assert.equal(rt.briefing('next').items.length, 1); rt.briefing('happened'); assert.notEqual(rt.reference(), null);
  for (const scope of [{ ...adminScope, accountId: 'a2' }, { ...adminScope, role: 'driver' as const, accountId: 'u1' }, { ...adminScope, companyId: 'c2' }, { ...adminScope, simulatorKey: 'ets2' }]) {
    rt.configure(scope, { storage: () => storage, now: () => t, online: () => true });
    assert.equal(rt.briefing('next').status, 'loading', `${JSON.stringify(scope)}: sem dados do contexto anterior`); assert.equal(rt.reference(), null, 'referência não vaza');
    rt.configure(adminScope, { storage: () => storage, now: () => t, online: () => true });
  }
  rt.configure(null); assert.equal(rt.briefing('next').status, 'unavailable');
});
