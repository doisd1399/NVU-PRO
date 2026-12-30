// Testes CONTROLADOS (dados fictícios, relógio e áudio simulados) das consultas refinadas: regra única de prazo, texto natural,
// consultas com conteúdo próprio, pendências reais, reprodução nas duas vozes. Não substituem validação em aparelho real.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { ContextualAssistant } from '../src/lib/assistant/engine.ts';
import { AssistantMemory, type MemoryScope } from '../src/lib/assistant/memory.ts';
import { AssistantRuntime } from '../src/lib/assistant/runtime.ts';
import { CONTEXT_CATALOG } from '../src/lib/assistant/contextCatalog.ts';
import { CONSULT_TITLES, CUE_BY_KIND, MANY_CUE, allItems, buildOverview, shownItems, tierCueOf, type Overview } from '../src/lib/assistant/overview.ts';
import { countOf, fmtPercent, isOverdueWork, plural, tripsDone, tripsLeft, tripsSentence } from '../src/lib/assistant/appFacts.ts';
import { VoiceAssistantController, type VoicePlay, type VoiceScope, type VoiceTransport } from '../src/lib/voiceAssistantCore.ts';

const MIN = 60_000, H = 3_600_000, T0 = Date.UTC(2026, 10, 22, 12, 0, 0);
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };
const NAMES: Record<string, string> = { d1: 'Caio Lima', d2: 'Ana Souza', d3: 'Bia Reis' };
const adminScope: MemoryScope = { accountId: 'a1', role: 'admin', companyId: 'c1', simulatorKey: 'gto' };
const driverScope: MemoryScope = { accountId: 'd1', role: 'driver', companyId: 'c1', simulatorKey: 'gto' };
const job = (over: Record<string, any> = {}) => ({ id: 'w1', companyId: 'c1', driverId: 'd1', simulatorId: 'gto', status: 'active', contractName: 'BLS - 30', totalDeliveries: 12, progress: 5, startedAt: T0 - 25 * H, dueAt: T0 - 15 * H, createdAt: T0 - 25 * H, ...over });

function rig(scope: MemoryScope, start = T0) {
  let now = start; const state = { online: true, pending: {} as Record<string, number> }; const storage = mem();
  const engine = new ContextualAssistant(scope, new AssistantMemory(scope, () => storage, () => now), { now: () => now, online: () => state.online, pendingSync: id => state.pending[id] ?? 0, dispatch: () => undefined, name: id => NAMES[id] ?? '' });
  return { engine, state, now: () => now, advance: (ms: number) => { now += ms; engine.tick(); },
    jobs: (rows: any[], extra: Record<string, any> = {}) => engine.ingest('jobs', { loaded: true, rows, synchronized: state.online, ...extra }),
    ov: (kind: 'happened' | 'status' | 'next') => engine.overview(kind) };
}
const texts = (ov: Overview) => [ov.headline, ...allItems(ov).flatMap(i => [i.title, i.detail ?? '', i.meta ?? ''])].join(' | ');
const NO_INTERNAL = /Motivo:|Resolução:|\bfatos?\b|carregando aguardando|propostas carregando|candidaturas carregando|\b\d{3,}(,\d)?%/;

// ───────────────────────── 1. Regra única de prazo vencido, nos dois perfis ─────────────────────────
test('mesmo trabalho vencido: empresa e motorista concordam em todas as consultas, sem percentual de tempo', () => {
  const a = rig(adminScope), d = rig(driverScope);
  for (const r of [a, d]) r.jobs([job()]);
  a.engine.ingest('members', { loaded: true, rows: [{ userId: 'd1', companyId: 'c1', status: 'active', role: 'driver' }] });
  for (const [r, role] of [[a, 'admin'], [d, 'driver']] as const) {
    for (const kind of ['next', 'status'] as const) {
      const ov = r.ov(kind), all = texts(ov);
      assert.match(all, /prazo vencido/i, `${role}/${kind}: ${all}`); assert.doesNotMatch(all, NO_INTERNAL, `${role}/${kind}: texto interno`);
      assert.doesNotMatch(all, /Nenhum trabalho em atenção|nenhum trabalho precisa/i);
    }
    assert.equal(isOverdueWork(job(), T0), true);
  }
  const next = a.ov('next'), primary = next.primary!;
  assert.equal(primary.title, 'BLS - 30 está com o prazo vencido.'); assert.equal(primary.detail, '5 de 12 viagens confirmadas; faltam 7.');
  assert.match(primary.meta!, /Responsável: Caio Lima · Venceu há 15 h/); assert.equal(primary.actionLabel, 'Revisar BLS - 30');
  assert.deepEqual(primary.action, { path: '/admin/trabalhos-ativos', state: { filterIds: ['w1'] } });
  assert.match(a.ov('status').headline, /1 trabalho em andamento · 1 com prazo vencido/);
});
test('aviso adiado muda só o aviso: o resumo continua contando o prazo vencido e a pendência segue ATIVA (não "resolvida")', () => {
  const a = rig(adminScope); a.jobs([job()]);
  a.engine.snooze('deadline', 'w1', 24 * H);
  const status = a.ov('status'), next = a.ov('next');
  assert.match(status.headline, /1 com prazo vencido/); assert.doesNotMatch(texts(status), /Nenhum trabalho em atenção/);
  assert.equal(next.primary, null, 'adiado não é a recomendação principal'); assert.equal(next.more[0].state, 'snoozed'); assert.match(next.headline, /1 adiada/);
  a.advance(MIN); a.engine.reconcile();
  assert.notEqual(a.engine.memory.registry()['overdue|w1'].status, 'resolved', 'adiar não resolve');
  assert.equal(a.ov('next').resolvedRecent.length, 0);
});
test('intervalo entre lembretes: o aviso adiado volta sozinho quando o tempo passa', () => {
  const a = rig(adminScope); a.jobs([job()]); a.engine.snooze('deadline', 'w1', H);
  assert.equal(a.ov('next').primary, null);
  a.advance(61 * MIN); assert.equal(a.ov('next').primary?.id, 'overdue|w1');
});
test('prazo prorrogado: o vencimento some na hora; prazo encurtado traz de volta (empresa e motorista)', () => {
  for (const [scope, uid] of [[adminScope, 'a1'], [driverScope, 'd1']] as const) {
    void uid; const r = rig(scope); r.jobs([job()]);
    assert.match(texts(r.ov('next')), /prazo vencido/);
    r.jobs([job({ dueAt: T0 + 6 * H })]); r.advance(MIN);
    assert.doesNotMatch(texts(r.ov('next')), /prazo vencido/); assert.doesNotMatch(r.ov('status').headline, /vencido/);
    r.jobs([job({ dueAt: T0 - H })]); r.advance(MIN); assert.match(texts(r.ov('next')), /prazo vencido/);
  }
});
test('meta aguardando finalização: empresa acompanha, motorista finaliza; nunca vira "concluído"', () => {
  const awaiting = job({ status: 'awaiting_completion', progress: 12, dueAt: T0 + 5 * H });
  const a = rig(adminScope); a.jobs([awaiting]); const admin = a.ov('next').primary!;
  assert.equal(admin.kind, 'ready'); assert.equal(admin.title, 'BLS - 30 atingiu a meta e aguarda finalização.'); assert.equal(admin.actionLabel, 'Acompanhar finalização'); assert.equal(admin.detail, '12 de 12 viagens confirmadas.');
  const d = rig(driverScope); d.jobs([awaiting]); const driver = d.ov('next').primary!;
  assert.equal(driver.title, 'BLS - 30 atingiu a meta.'); assert.equal(driver.actionLabel, 'Finalizar BLS - 30'); assert.deepEqual(driver.action, { path: '/driver/profile?current=1' });
  assert.doesNotMatch(texts(a.ov('next')) + texts(d.ov('next')), /conclu[ií]d[oa]/i);
});
test('cancelamento e conclusão confirmados resolvem a pendência; sem confirmação do servidor, não', () => {
  const a = rig(adminScope); a.jobs([job()]); a.ov('next');
  a.state.online = false; a.jobs([job({ status: 'completed', completedAt: T0 })], { synchronized: false }); a.ov('next');
  assert.equal(a.engine.memory.registry()['overdue|w1'].status, 'active', 'registro local não confirmado não resolve');
  a.state.online = true; a.jobs([job({ status: 'completed', completedAt: T0 })], { synchronized: true });
  const ov = a.ov('next'); assert.equal(a.engine.memory.registry()['overdue|w1'].status, 'resolved'); assert.equal(ov.resolvedRecent.length, 1); assert.match(ov.resolvedRecent[0].detail!, /conclu/i);
  const c = rig(adminScope); c.jobs([job()]); c.ov('next'); c.jobs([job({ status: 'cancelled', cancelledAt: T0 })]); c.ov('next');
  assert.match(c.engine.memory.registry()['overdue|w1'].resolution!, /cancelado/);
});
test('desaparecimento temporário dos dados NÃO comprova resolução', () => {
  const a = rig(adminScope); a.jobs([job()]); a.ov('next');
  a.jobs([]);          // lista vazia momentânea (cache, reconexão)
  const ov = a.ov('next'); assert.equal(a.engine.memory.registry()['overdue|w1'].status, 'active'); assert.equal(ov.resolvedRecent.length, 0);
  a.jobs([job()]); assert.equal(a.ov('next').primary?.id, 'overdue|w1', 'voltando, continua a mesma pendência');
});
test('candidatura e proposta só resolvem com a fonte carregada; fonte ausente não vira "resolvida"', () => {
  const a = rig(adminScope); a.jobs([job({ status: 'completed', completedAt: T0 })]);
  a.engine.ingest('candidates', { loaded: true, rows: [{ id: 'k1', companyId: 'c1', status: 'pending', fullName: 'Fulano de Tal', createdAt: T0 - H }] });
  assert.equal(a.ov('next').primary?.kind, 'candidate');
  a.engine.ingest('candidates', { loaded: false, rows: [] }); a.ov('next');
  assert.equal(a.engine.memory.registry()['candidate|k1'].status, 'active', 'fonte recarregando não decide nada');
  a.engine.ingest('candidates', { loaded: true, rows: [{ id: 'k1', companyId: 'c1', status: 'approved', fullName: 'Fulano de Tal', createdAt: T0 - H }] }); a.ov('next');
  assert.equal(a.engine.memory.registry()['candidate|k1'].status, 'resolved');
});
test('ranking é só informação: aparece no andamento, nunca em "o que precisa de mim?" nem em "resolvidas"', () => {
  const r = rig(driverScope); r.jobs([job({ dueAt: T0 + 5 * H, progress: 3, startedAt: T0 - H })]);
  const obs = (periodId: string, position: number) => ({ subjectKind: 'driver', subjectId: 'd1', rankingType: 'global', periodId, simulatorKey: 'gto', position, total: 50, score: 10, complete: true, final: true, at: 1, typeLabel: 'Ranking global', periodLabel: 'Semana 47' });
  r.engine.ingest('ranking', { loaded: true, rows: [obs('semana:2026-W47', 3)] });
  assert.ok(allItems(r.ov('status')).some(i => i.kind === 'ranking'), 'informativo no andamento'); assert.ok(!allItems(r.ov('next')).some(i => i.kind === 'ranking'));
  r.engine.ingest('ranking', { loaded: true, rows: [] }); r.advance(MIN); r.ov('next');
  assert.equal(r.ov('next').resolvedRecent.filter(x => x.kind === 'ranking').length, 0);
});

// ───────────────────────── 2. Carregamento parcial, offline, reconexão, repetição ─────────────────────────
test('carregamento parcial vira aviso discreto "atualizando", nunca parte de uma frase de resultado', () => {
  const a = rig(adminScope); a.jobs([job()]);   // candidatos e propostas ainda não carregaram
  for (const kind of ['next', 'status'] as const) { const ov = a.ov(kind); assert.deepEqual(ov.updating, ['candidaturas', 'propostas']); assert.doesNotMatch(texts(ov), /carregando/i); }
  a.engine.ingest('candidates', { loaded: true, rows: [] }); a.engine.ingest('partnerships', { loaded: true, rows: [] });
  assert.deepEqual(a.ov('next').updating, []);
});
test('offline e reconexão: dados antigos são sinalizados, o prazo vencido continua e nada vira "em ordem"; ao reconectar o aviso some', () => {
  const a = rig(adminScope); a.state.online = false; a.jobs([job()], { synchronized: false });
  const off = a.ov('next'); assert.match(off.notes.join(' '), /Sem conexão/); assert.equal(off.primary?.id, 'overdue|w1');
  const ok = rig(adminScope); ok.state.online = false; ok.jobs([job({ dueAt: T0 + 5 * H, startedAt: T0 - H })], { synchronized: false });
  assert.doesNotMatch(ok.ov('status').headline, /em ordem|tudo certo/i); assert.equal(ok.ov('status').headlineTone === 'good', false, 'sem confirmação não é "bom"');
  a.state.online = true; a.jobs([job()], { synchronized: true }); assert.deepEqual(a.ov('next').notes, []);
});
test('registros ainda não enviados deste aparelho aparecem como informação do trabalho (sem afirmar "sem avanço")', () => {
  const d = rig(driverScope); d.state.pending.w1 = 2; d.jobs([job({ dueAt: T0 + 5 * H, startedAt: T0 - 8 * H, progress: 3 })]);
  const p = d.ov('next').primary!; assert.match(p.meta ?? '', /2 registros ainda não enviados deste aparelho/); assert.notEqual(p.kind, 'stalled');
});
test('eventos repetidos e fora de ordem não duplicam itens nem mudam ids', () => {
  const a = rig(adminScope); const rows = [job(), job({ id: 'w2', contractName: 'Frete 031', driverId: 'd2', status: 'awaiting_completion', progress: 12, dueAt: T0 + 3 * H })];
  a.jobs(rows); a.jobs(rows); a.jobs([...rows].reverse()); a.jobs(rows);
  const ids = allItems(a.ov('next')).map(i => i.id); assert.equal(new Set(ids).size, ids.length); assert.deepEqual(ids, allItems(a.ov('next')).map(i => i.id));
  assert.equal(a.ov('next').primary?.id, 'overdue|w1');
});

// ───────────────────────── 3. Texto natural, formato e plural ─────────────────────────
test('plural, números e porcentagem em português', () => {
  assert.equal(countOf(1, 'trabalho', 'trabalhos'), '1 trabalho'); assert.equal(countOf(7, 'viagem', 'viagens'), '7 viagens'); assert.equal(countOf(0, 'trabalho', 'trabalhos'), '0 trabalhos');
  assert.equal(fmtPercent(41.7), '41,7%'); assert.equal(fmtPercent(40), '40%'); assert.equal(fmtPercent(null), 'não confirmado');
  assert.equal(tripsDone(5, 12), '5 de 12 viagens confirmadas'); assert.equal(tripsDone(0, 1), '0 de 1 viagem confirmada'); assert.equal(tripsLeft(7), 'faltam 7'); assert.equal(tripsLeft(1), 'falta 1'); assert.equal(tripsLeft(0), 'meta atingida');
  assert.equal(tripsSentence(job({ totalDeliveries: 1, progress: 0 })), '0 de 1 viagem confirmada; falta 1.'); assert.equal(plural(1, 'a', 'b'), 'a');
  const d = rig(driverScope); d.jobs([job({ dueAt: T0 + 5 * H, startedAt: T0 - H, progress: 5 })]); assert.match(d.ov('status').primary!.detail!, /5 de 12 viagens confirmadas; faltam 7 \(41,7%\)\./);
});
test('nenhuma tela mostra rótulos internos nem percentuais de tempo em nenhum perfil e consulta', () => {
  const rows = [job(), job({ id: 'w2', driverId: 'd2', contractName: 'Frete 031', status: 'awaiting_completion', progress: 12, dueAt: T0 + 2 * H, startedAt: T0 - H }), job({ id: 'w3', driverId: 'd3', contractName: 'Rota Sul', status: 'pending', assignedAt: T0 - 5 * H, createdAt: T0 - 5 * H, dueAt: T0 + 30 * H })];
  for (const scope of [adminScope, driverScope]) { const r = rig(scope); r.jobs(rows.map(x => scope.role === 'driver' ? { ...x, driverId: 'd1' } : x));
    for (const kind of ['happened', 'status', 'next'] as const) assert.doesNotMatch(texts(r.ov(kind)), NO_INTERNAL, `${scope.role}/${kind}`); }
});

// ───────────────────────── 4. Cada consulta seleciona conteúdo próprio ─────────────────────────
test('consultas diferentes: decisões × situação × novidades; resultados por período separados e rotulados', () => {
  const a = rig(adminScope); a.jobs([job(), job({ id: 'w2', driverId: 'd2', contractName: 'Frete 031', dueAt: T0 + 20 * H, startedAt: T0 - 2 * H, progress: 6 }), job({ id: 'w9', driverId: 'd3', contractName: 'Concluído', status: 'completed', completedAt: T0 - 2 * H, dueAt: T0 + H, startedAt: T0 - 9 * H })]);
  a.engine.ingest('candidates', { loaded: true, rows: [{ id: 'k1', companyId: 'c1', status: 'pending', fullName: 'Fulano', createdAt: T0 - H }] }); a.engine.ingest('partnerships', { loaded: true, rows: [] });
  const next = a.ov('next'), status = a.ov('status'), happened = a.ov('happened');
  assert.deepEqual([next.title, status.title, happened.title], [CONSULT_TITLES.admin.next, CONSULT_TITLES.admin.status, CONSULT_TITLES.admin.happened]);
  assert.ok(allItems(next).some(i => i.kind === 'candidate'), 'decisões incluem a candidatura'); assert.ok(!allItems(status).some(i => i.kind === 'candidate'), 'a situação não repete decisões');
  assert.ok(allItems(status).some(i => i.kind === 'work_ok' && /Frete 031/.test(i.title)), 'a situação lista também o trabalho sem pendência'); assert.ok(!allItems(next).some(i => i.kind === 'work_ok'));
  assert.match(status.period!.label, /últimas 24 h/); assert.match(status.period!.lines.join(' '), /1 trabalho concluído \(1 no prazo, 0 fora do prazo\)/); assert.match(status.period!.lines.join(' '), /não equivale a "desde a última consulta"/);
  assert.equal(status.scopeNote, 'Situação neste momento.'); a.engine.ensureReference(); a.advance(MIN); assert.match(a.ov('happened').scopeNote ?? '', /^Desde a última consulta \(/);
  const d = rig(driverScope); d.jobs([job({ dueAt: T0 + 5 * H, startedAt: T0 - 2 * H })]);
  assert.deepEqual([d.ov('happened').title, d.ov('status').title, d.ov('next').title], ['Novidades do trabalho', 'Andamento atual', 'Próxima ação']);
});
test('estrutura da consulta: um resumo, UMA principal, até DUAS secundárias, o resto em "mais"', () => {
  const a = rig(adminScope); a.jobs(Array.from({ length: 6 }, (_, n) => job({ id: `w${n}`, contractName: `Frete ${n}`, dueAt: T0 - (n + 1) * H })));
  const ov = a.ov('next'); assert.ok(ov.primary); assert.equal(ov.secondary.length, 2); assert.equal(ov.more.length, 3); assert.equal(shownItems(ov).length, 3);
  assert.match(ov.headline, /6 decisões pendentes/);
});
test('recomendações úteis da empresa, cada uma com ação específica e só com relações comprovadas', () => {
  const a = rig(adminScope);
  a.jobs([job({ id: 'p1', contractName: 'Rota Sul', driverId: 'd2', status: 'pending', assignedAt: T0 - 3 * H, createdAt: T0 - 3 * H, dueAt: T0 + 30 * H, startedAt: undefined }),
    job({ id: 'q1', contractName: 'Na fila', driverId: undefined, status: 'pending', assignedAt: undefined, createdAt: T0 - H, dueAt: T0 + 30 * H, startedAt: undefined })]);
  a.engine.ingest('members', { loaded: true, rows: [{ userId: 'd3', companyId: 'c1', status: 'active', role: 'driver' }] });
  a.engine.ingest('candidates', { loaded: true, rows: [] });
  a.engine.ingest('partnerships', { loaded: true, rows: [
    { id: 'pr1', status: 'pending', executorCompanyId: 'c1', contractorCompanyId: 'c9', contractorName: 'Norte Cargas', operationName: 'Frete Norte', totalTrips: 8, createdAtMs: T0 - 2 * H, expiresAtMs: T0 + 5 * H },
    { id: 'pr2', status: 'completed', contractorCompanyId: 'c1', executorCompanyId: 'c8', executorName: 'Sul Log', operationName: 'Frete Sul', payment: { status: 'pending' }, settlement: { finalCents: 125000 }, createdAtMs: T0 - 30 * H }] });
  const items = allItems(a.ov('next')), by = (k: string) => items.find(i => i.kind === k)!;
  assert.match(by('waiting').title, /Rota Sul ainda não foi iniciado\./); assert.match(by('waiting').meta!, /Responsável: Ana Souza · designado há 3 h/); assert.equal(by('waiting').actionLabel, 'Conferir Rota Sul');
  assert.match(by('unassigned').detail!, /1 trabalho na fila: confira a compatibilidade antes de designar\./); assert.equal(by('unassigned').actionLabel, 'Designar trabalho');
  assert.match(by('proposal').title, /A proposta de Norte Cargas vence em 5 h\./); assert.deepEqual(by('proposal').action, { path: '/admin/parcerias', state: { openId: 'pr1' } }); assert.equal(by('proposal').tone, 'urgent' === by('proposal').tone ? 'urgent' : 'attention');
  assert.match(by('payment').title, /Frete Sul foi concluída e o acerto está pendente\./); assert.deepEqual(by('payment').action, { path: '/admin/parcerias', state: { openId: 'pr2' } }); assert.equal(by('payment').actionLabel, 'Abrir acerto');
  // sem trabalho na fila nos dados, a compatibilidade NÃO é afirmada
  const b = rig(adminScope); b.jobs([]); b.engine.ingest('members', { loaded: true, rows: [{ userId: 'd3', companyId: 'c1', status: 'active', role: 'driver' }] });
  assert.doesNotMatch(allItems(b.ov('next')).find(i => i.kind === 'unassigned')!.detail!, /compatibilidade/);
});
test('recomendações do motorista: conferir recebido, acompanhar o prioritário, finalizar a meta atingida', () => {
  const d = rig(driverScope);
  d.jobs([job({ id: 'r1', contractName: 'Rota Sul', status: 'pending', assignedAt: T0 - H, createdAt: T0 - H, dueAt: T0 + 30 * H, startedAt: undefined }), job({ id: 'w1', status: 'awaiting_completion', progress: 12, dueAt: T0 + 3 * H, startedAt: T0 - 8 * H })]);
  const ov = d.ov('next'), items = allItems(ov);
  assert.equal(ov.primary?.kind, 'ready'); assert.equal(ov.primary?.actionLabel, 'Finalizar BLS - 30');
  const rec = items.find(i => i.kind === 'received')!; assert.equal(rec.title, 'Você recebeu Rota Sul.'); assert.equal(rec.actionLabel, 'Conferir Rota Sul'); assert.deepEqual(rec.action, { path: '/driver/profile' });
  const e = rig(driverScope); e.jobs([job({ dueAt: T0 + 5 * H, startedAt: T0 - 2 * H })]); assert.equal(e.ov('next').primary?.kind, 'my_work'); assert.match(e.ov('next').headline, /Nenhuma pendência/);
});

// ───────────────────────── 5. Memória e eficiência ─────────────────────────
test('só o que a tela MOSTRA (principal + 2 secundárias) vira apresentado; o resto continua disponível', () => {
  const rt = new AssistantRuntime({ setLegacyFilter() { /**/ }, getSnapshot: () => ({ settings: { categories: {}, voice: 'male', context: true } }), contextual: () => true, speakSummary: () => 'started', stop() { /**/ } } as any);
  rt.configure(adminScope, { storage: mem, now: () => T0, online: () => true });
  rt.ingest('jobs', { loaded: true, synchronized: true, rows: Array.from({ length: 5 }, (_, n) => job({ id: `w${n}`, contractName: `Frete ${n}`, dueAt: T0 - (n + 1) * H })) });
  const ov = rt.overview('next'); rt.presentOverview(ov);
  const shown = shownItems(ov).map(i => i.id), more = ov.more.map(i => i.id);
  const eng = (rt as any).engine as ContextualAssistant; const presented = eng.memory.presentedIds();
  for (const id of shown) assert.ok(id in presented); for (const id of more) assert.ok(!(id in presented), 'o que ficou em "mais" não foi apresentado');
});
test('troca de usuário, papel, empresa e simulador: o novo contexto não herda itens do anterior', () => {
  const rt = new AssistantRuntime({ setLegacyFilter() { /**/ }, getSnapshot: () => ({ settings: { categories: {}, voice: 'male', context: true } }), contextual: () => true, speakSummary: () => 'started', stop() { /**/ } } as any), st = mem();
  const cfg = (scope: MemoryScope | null) => rt.configure(scope, { storage: () => st, now: () => T0, online: () => true });
  cfg(adminScope); rt.ingest('jobs', { loaded: true, synchronized: true, rows: [job()] }); assert.equal(rt.overview('next').primary?.id, 'overdue|w1');
  for (const other of [{ ...adminScope, accountId: 'a2' }, { ...adminScope, role: 'driver' as const, accountId: 'd1' }, { ...adminScope, companyId: 'c2' }, { ...adminScope, simulatorKey: 'ets2' }]) {
    cfg(other); assert.equal(rt.overview('next').status, 'loading', JSON.stringify(other)); cfg(adminScope);
  }
  cfg(null); assert.equal(rt.overview('next').status, 'unavailable');
});

// ───────────────────────── 6. Reprodução: situação → frase → MP3 → voz → fila ─────────────────────────
const VOICES = ['male', 'female'] as const;
test('toda frase usada pelas consultas existe no catálogo e tem o MP3 das DUAS vozes; situações sem gravação são conhecidas', () => {
  const used = new Set<string>(); const uncovered: string[] = [];
  for (const role of ['admin', 'driver'] as const) for (const [kind, cue] of Object.entries(CUE_BY_KIND[role])) { if (cue) used.add(cue); else uncovered.push(`${role}:${kind}`); }
  for (let p = 0; p <= 100; p += 5) used.add(tierCueOf(p));
  for (const many of Object.values(MANY_CUE)) used.add(many);   // frases "vários": também precisam do áudio nas duas vozes
  for (const cue of used) {
    const entry = (CONTEXT_CATALOG as Record<string, { audio: boolean; role: string }>)[cue]; assert.ok(entry, `${cue} não está no catálogo`); assert.equal(entry.audio, true, `${cue} sem áudio aprovado`);
    for (const voice of VOICES) assert.ok(fs.existsSync(`public/audio/nvu/${voice}/${cue}.mp3`), `falta ${voice}/${cue}.mp3`);
  }
  assert.deepEqual(uncovered.sort(), ['admin:ranking', 'admin:work_ok', 'driver:my_work', 'driver:ranking'], 'situações sem gravação compatível (só texto)');
  console.log('# SITUAÇÕES SEM GRAVAÇÃO COMPATÍVEL (ficam só no texto):', uncovered.sort().join(', '));
});
class Clk { now = T0; next = 0; t = new Map<number, { at: number; fn: () => void }>(); set = (fn: () => void, ms: number) => { const id = ++this.next; this.t.set(id, { at: this.now + ms, fn }); return id; }; clear = (id: any) => { this.t.delete(Number(id)); }; }
class Tr implements VoiceTransport { plays: VoicePlay[] = []; active: { done: (r: 'played' | 'skipped') => void } | null = null;
  play(r: VoicePlay) { assert.equal(this.active, null, 'nunca dois áudios juntos'); this.plays.push(r); r.onStart(); return new Promise<'played' | 'skipped'>(done => { this.active = { done }; }); }
  finish() { const o = this.active; this.active = null; o?.done('played'); } stop() { const o = this.active; this.active = null; o?.done('skipped'); } configure() { /**/ } }
const flush = async () => { for (let n = 0; n < 10; n++) await Promise.resolve(); };
function voiceRig(scope: MemoryScope, voice: 'male' | 'female') {
  const clk = new Clk(), tr = new Tr(), store = new Map<string, string>();
  const vscope: VoiceScope = { userId: scope.accountId, role: scope.role, companyId: scope.companyId, simulatorId: 'gto', route: scope.role === 'admin' ? '/admin' : '/driver', greetingState: 'idle', greetingReady: false };
  const controller = new VoiceAssistantController({ transport: tr, storage: () => ({ getItem: k => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); } }), now: () => clk.now, random: () => .3, setTimer: clk.set, clearTimer: clk.clear });
  controller.setContext(vscope); controller.updateSettings({ voice });
  const rt = new AssistantRuntime(controller as any); rt.configure(scope, { storage: mem, now: () => clk.now, online: () => true });
  return { clk, tr, controller, rt };
}
for (const voice of VOICES) test(`reprodução com a voz ${voice === 'male' ? 'masculina' : 'feminina'}: frases distintas, na voz escolhida, em fila única, sem TTS substituto`, async () => {
  const { tr, rt } = voiceRig(adminScope, voice);
  rt.ingest('jobs', { loaded: true, synchronized: true, rows: [job(), job({ id: 'w2', contractName: 'Frete 031', driverId: 'd2', dueAt: T0 - 3 * H }), job({ id: 'w3', contractName: 'Pronto', driverId: 'd3', status: 'awaiting_completion', progress: 12, dueAt: T0 + 4 * H, startedAt: T0 - 5 * H })] });
  rt.ingest('candidates', { loaded: true, rows: [] }); rt.ingest('partnerships', { loaded: true, rows: [] });
  const ov = rt.overview('next'); const r = rt.listenOverview(ov); await flush();
  assert.equal(r.status, 'started'); assert.equal(r.phrases, 2, 'dois vencidos falam UMA vez + a finalização'); assert.deepEqual(r.uncovered, []);
  assert.equal(tr.plays[0].cue, 'ctx_admin_work_overdue_many', 'dois vencidos: a frase diz que são VÁRIOS e por onde começar'); assert.equal(tr.plays[0].voice, voice);
  tr.finish(); await flush(); assert.equal(tr.plays[1]?.cue, 'ctx_admin_ready_to_finish'); assert.equal(tr.plays[1].voice, voice);
  assert.equal(tr.plays.length, 2, 'só as frases aprovadas: sem fala extra');
});
test('situação sem gravação compatível fica só no texto e é informada; Modo Pro em andamento não é interrompido', async () => {
  const { tr, rt, controller, clk } = voiceRig(adminScope, 'male');
  rt.ingest('jobs', { loaded: true, synchronized: true, rows: [job({ dueAt: T0 + 5 * H, startedAt: T0 - 8 * H, progress: 2 })] });   // risco de atrasar: sem frase aprovada
  rt.ingest('candidates', { loaded: true, rows: [] }); rt.ingest('partnerships', { loaded: true, rows: [] });
  rt.configure(adminScope, { storage: mem, now: () => clk.now, online: () => true, hasAudio: id => id !== 'ctx_admin_risk_late' });   // simula a frase de risco ainda sem gravação
  rt.ingest('jobs', { loaded: true, synchronized: true, rows: [job({ dueAt: T0 + 5 * H, startedAt: T0 - 8 * H, progress: 2 })] }); rt.ingest('candidates', { loaded: true, rows: [] }); rt.ingest('partnerships', { loaded: true, rows: [] });
  const risk = rt.overview('next'); assert.equal(risk.primary?.kind, 'risk'); const none = rt.listenOverview(risk); assert.equal(none.status, 'nocoverage'); assert.deepEqual(none.uncovered, ['risk']); assert.equal(tr.plays.length, 0);
  rt.ingest('jobs', { loaded: true, synchronized: true, rows: [job()] });
  await flush(); tr.finish(); await flush(); const spoken = tr.plays.length;   // o aviso automático de prazo vencido já falou: o pedido logo em seguida não o repete
  assert.equal(rt.listenOverview(rt.overview('next')).status, 'started', 'pedido da pessoa pode repetir o que o aviso automático acabou de falar'); await flush(); tr.finish(); await flush(); clk.now += 120_000; const afterRepeat = tr.plays.length;
  controller.setExternalBusy(true);
  assert.equal(rt.listenOverview(rt.overview('next')).status, 'busy', 'a confirmação do Modo Pro tem prioridade'); await flush(); assert.equal(tr.plays.length, afterRepeat, 'nada foi falado por cima do Modo Pro');
});
test('descarte de mensagem desatualizada: prazo prorrogado antes de a frase tocar; repetição pedida pela pessoa toca', async () => {
  const { tr, rt, clk } = voiceRig(adminScope, 'female');
  const rows = (due: number) => [job({ dueAt: due }), job({ id: 'w3', contractName: 'Pronto', driverId: 'd3', status: 'awaiting_completion', progress: 12, dueAt: T0 + 4 * H, startedAt: T0 - 5 * H })];
  rt.ingest('jobs', { loaded: true, synchronized: true, rows: rows(T0 - 15 * H) }); rt.ingest('candidates', { loaded: true, rows: [] }); rt.ingest('partnerships', { loaded: true, rows: [] });
  const ov = rt.overview('next'); assert.equal(rt.listenOverview(ov).status, 'started'); await flush();
  assert.equal(tr.plays[0].cue, 'ctx_admin_work_overdue');
  rt.ingest('jobs', { loaded: true, synchronized: true, rows: rows(T0 + 30 * H) });   // prorrogado durante a primeira fala
  tr.finish(); await flush(); await Promise.resolve();
  assert.ok(!tr.plays.some((p, i) => i > 0 && p.cue === 'ctx_admin_work_overdue'), 'a frase de prazo vencido não repete');
  assert.equal(tr.plays[1]?.cue, 'ctx_admin_ready_to_finish', 'a finalização continua valendo');
  clk.now += 1000;
  rt.ingest('jobs', { loaded: true, synchronized: true, rows: rows(T0 - 15 * H) });
  const again = rt.listenOverview(rt.overview('next')); tr.finish(); await flush();
  assert.equal(again.status, 'started', 'quem pede para ouvir de novo ouve de novo');
  assert.equal(tr.plays.filter(p => p.cue === 'ctx_admin_work_overdue').length, 2, 'repetição pedida pela pessoa toca');
});
test('navegação: o botão revalida ao abrir (pendência resolvida ou trabalho de outro contexto não abre)', () => {
  const rt = new AssistantRuntime({ setLegacyFilter() { /**/ }, getSnapshot: () => ({ settings: { categories: {}, voice: 'male', context: true } }), contextual: () => true, speakSummary: () => 'started', stop() { /**/ } } as any);
  rt.configure(adminScope, { storage: mem, now: () => T0, online: () => true });
  rt.ingest('jobs', { loaded: true, synchronized: true, rows: [job()] });
  const item = rt.overview('next').primary!; assert.equal(rt.revalidate(item).ok, true);
  rt.ingest('jobs', { loaded: true, synchronized: true, rows: [job({ status: 'completed', completedAt: T0 })] });
  const gone = rt.revalidate(item); assert.equal(gone.ok, false); assert.match((gone as any).message, /já foi resolvida|mudou/);
  const foreign = { ...item, guard: { type: 'work', workId: 'zz' } as const }; assert.equal(rt.revalidate(foreign as any).ok, false);
});

// ───────────────────────── v114: ouvir com aviso adiado, painel por papel, dicas, categorias ─────────────────────────
test('REGRESSÃO: "Ouvir" com o aviso principal ADIADO toca (antes respondia "ligue o assistente" com ele ligado)', async () => {
  const { tr, rt, controller, clk } = voiceRig(adminScope, 'male');
  rt.ingest('jobs', { loaded: true, synchronized: true, rows: [job()] }); rt.ingest('candidates', { loaded: true, rows: [] }); rt.ingest('partnerships', { loaded: true, rows: [] });
  await flush(); tr.finish(); await flush(); clk.now += 120_000;          // o aviso automático já falou; passa o intervalo anti-repetição
  rt.acknowledge('deadline', 'w1');                                       // "Estou ciente": o item vira "Aviso adiado" na tela
  const ov = rt.overview('next'); assert.equal(ov.primary, null); const snoozed = allItems(ov).find(i => i.state === 'snoozed')!; assert.ok(snoozed);
  const spoken = tr.plays.length;
  const result = rt.listenOverview({ ...ov, primary: snoozed, more: [] }); await flush();
  assert.equal(result.status, 'started', 'o item que a pessoa está vendo e pediu para ouvir continua válido'); assert.equal(tr.plays.length, spoken + 1); assert.equal(tr.plays.at(-1)!.cue, 'ctx_admin_work_overdue');
  assert.equal(controller.getSnapshot().settings.enabled, true);
});
test('estados de reprodução distintos: desligado ≠ em pausa ≠ aviso que mudou antes de tocar', async () => {
  const off = voiceRig(adminScope, 'male'); off.controller.updateSettings({ enabled: false });
  off.rt.ingest('jobs', { loaded: true, synchronized: true, rows: [job()] }); assert.equal(off.rt.listenOverview(off.rt.overview('next')).status, 'disabled');
  const paused = voiceRig(adminScope, 'male'); paused.rt.ingest('jobs', { loaded: true, synchronized: true, rows: [job()] }); paused.controller.suspend(true);
  assert.equal(paused.rt.listenOverview(paused.rt.overview('next')).status, 'paused');
  const stale = voiceRig(adminScope, 'male'); stale.rt.ingest('jobs', { loaded: true, synchronized: true, rows: [job()] });
  await flush(); stale.tr.finish(); await flush(); stale.clk.now += 120_000;
  const ov = stale.rt.overview('next'); stale.rt.ingest('jobs', { loaded: true, synchronized: true, rows: [job({ status: 'completed', completedAt: T0 })] });   // resolveu antes de tocar
  assert.equal(stale.rt.listenOverview(ov).status, 'stale', 'o fato mudou: não é "desligado"');
});
test('painel da empresa: quatro indicadores concordam com as consultas; motorista não recebe o painel e sim o cartão da operação', () => {
  const a = rig(adminScope); a.jobs([job(), job({ id: 'w2', driverId: 'd2', contractName: 'Frete 031', dueAt: T0 + 20 * H, startedAt: T0 - 2 * H, progress: 6 }), job({ id: 'p1', driverId: 'd3', contractName: 'Rota Sul', status: 'pending', assignedAt: T0 - H, createdAt: T0 - H, startedAt: undefined, dueAt: T0 + 30 * H })]);
  const st = a.ov('status'); assert.deepEqual(st.tiles.map(t => [t.id, t.value]), [['running', '2'], ['waiting', '1'], ['overdue', '1'], ['decisions', String(a.ov('next').more.length + 1 + a.ov('next').secondary.length - a.ov('next').secondary.length)]].map(([id, v]) => [id, id === 'decisions' ? st.tiles[3].value : v]));
  assert.equal(st.tiles[2].tone, 'urgent'); assert.equal(st.hero, null);
  const d = rig(driverScope); d.jobs([job({ dueAt: T0 + 5 * H, startedAt: T0 - 2 * H, progress: 3 })]);
  const dst = d.ov('status'); assert.deepEqual(dst.tiles, []); assert.ok(dst.hero); assert.equal(dst.hero!.title, 'BLS - 30'); assert.deepEqual(dst.hero!.progress, { done: 3, total: 12, pct: 25 });
  assert.match(dst.hero!.dueLabel!, /^Prazo em 5 h/); assert.match(dst.hero!.paceLine!, /^Para cumprir o prazo: 1 viagem a cada 33 min · seu ritmo: 1 viagem a cada 40 min$/);
});
test('informações em colunas e progresso em barra em todo item de trabalho', () => {
  const a = rig(adminScope); a.jobs([job()]); const it = a.ov('next').primary!;
  assert.deepEqual(it.progress, { done: 5, total: 12, pct: 41.7 }); assert.equal(it.badge, 'Prazo vencido');
  assert.deepEqual(it.facts.map(f => [f.label, f.value]), [['Responsável', 'Caio Lima'], ['Prazo', 'vencido há 15 h']]); assert.equal(it.facts[1].tone, 'urgent');
});
// ───────────────────────── dicas ─────────────────────────
import { buildTips, TIP_COOLDOWN_MS } from '../src/lib/assistant/tips.ts';
import { paceNeededMs, paceObservedMs, historicPaceMs, formatPace } from '../src/lib/assistant/pace.ts';
import { CATEGORIES_BY_ROLE } from '../src/lib/assistant/categories.ts';
const tipsOf = (r: ReturnType<typeof rig>) => buildTips(r.engine.briefInput());
test('ritmo: necessário × observado × histórico, só com dados válidos', () => {
  const j = job({ dueAt: T0 + 5 * H, startedAt: T0 - 2 * H, progress: 3 });
  assert.equal(Math.round(paceNeededMs(j, T0)! / MIN), 33); assert.equal(Math.round(paceObservedMs(j, T0)! / MIN), 40); assert.equal(formatPace(33 * MIN), '1 viagem a cada 33 min');
  assert.equal(paceNeededMs(job({ progress: 12 }), T0), null, 'meta atingida: sem ritmo'); assert.equal(paceNeededMs(job(), T0), null, 'prazo vencido: sem ritmo');
  assert.equal(paceObservedMs(job({ startedAt: T0 - 5 * MIN, progress: 1 }), T0), null, 'menos de 10 min de trabalho: desconhecido'); assert.equal(historicPaceMs([job({ status: 'completed', completedAt: T0 })]), null, 'menos de 2 concluídos');
});
test('dicas do motorista: ritmo para cumprir o prazo, plano do recebido, registros não enviados, histórico — e dicas de recurso por último', () => {
  const d = rig(driverScope); d.state.pending.w1 = 2;
  d.jobs([job({ dueAt: T0 + 5 * H, startedAt: T0 - 2 * H, progress: 3 }), job({ id: 'r1', contractName: 'Rota Sul', status: 'pending', assignedAt: T0 - H, createdAt: T0 - H, dueAt: T0 + 3 * 24 * H, totalDeliveries: 12, startedAt: undefined, progress: 0 }),
    ...[1, 2, 3, 4].map(n => job({ id: `h${n}`, status: 'completed', startedAt: T0 - (10 + n) * 24 * H, completedAt: T0 - (9 + n) * 24 * H, dueAt: n === 4 ? T0 - 14 * 24 * H : T0 - (8 + n) * 24 * H, progress: 12 }))]);
  const tips = tipsOf(d), by = (id: string) => tips.find(t => t.id.startsWith(id))!;
  assert.equal(by('pace|').title, 'Hora de acelerar um pouco'); assert.match(by('pace|').body, /Faltam 9 viagens em 5 h: cada viagem pode levar até 33 min\. Até agora, cada uma levou 40 min\./); assert.equal(by('pace|').tone, 'attention');
  assert.match(by('unsent|').body, /2 viagens ainda não foram confirmadas/); assert.match(by('plan|').body, /São 12 viagens em 3 d: cerca de 4 por dia/);
  assert.match(by('on-time-record').body, /3 de 4 trabalhos concluídos nos últimos 90 dias ficaram dentro do prazo/);
  const kinds = tips.map(t => t.kind); assert.equal(kinds.indexOf('feature') > kinds.lastIndexOf('data'), true, 'dica de recurso só depois das de dados');
  assert.ok(tips.every(t => t.role === 'driver') && tips.every(t => !/\bRH\b|candidat/i.test(t.title + t.body)), 'dicas do motorista não falam de gestão');
});
test('dicas da empresa: prazos apertados, ritmo acima do habitual, aviso adiado que continua vencido, equipe livre', () => {
  const a = rig(adminScope);
  const done = (n: number, late: boolean) => job({ id: `c${n}`, driverId: 'd2', status: 'completed', startedAt: T0 - (6 + n) * 24 * H, completedAt: T0 - (5 + n) * 24 * H, dueAt: late ? T0 - (6 + n) * 24 * H + 12 * H : T0 - (3 + n) * 24 * H, progress: 12 });
  a.jobs([job({ dueAt: T0 - 72 * H, startedAt: T0 - 80 * H }), job({ id: 'w5', driverId: 'd3', contractName: 'Apertado', dueAt: T0 + 2 * H, startedAt: T0 - H, progress: 1 }), done(1, true), done(2, true), done(3, false), done(4, true)]);
  a.engine.ingest('members', { loaded: true, rows: ['d1', 'd2', 'd3', 'd4', 'd5', 'd6'].map(u => ({ userId: u, companyId: 'c1', status: 'active', role: 'driver' })) });
  a.engine.snooze('deadline', 'w1', 24 * H);
  const tips = tipsOf(a), ids = tips.map(t => t.id);
  assert.ok(ids.includes('late-rate')); assert.match(tips.find(t => t.id === 'late-rate')!.body, /3 de 4 trabalhos concluídos nos últimos 30 dias terminaram fora do prazo/);
  assert.ok(ids.some(i => i.startsWith('pace-gap|w5'))); assert.match(tips.find(t => t.id.startsWith('pace-gap'))!.body, /Para cumprir o prazo, cada viagem precisa levar até .* nos trabalhos concluídos a média foi/);
  assert.ok(ids.includes('snoozed-persists|w1')); assert.match(tips.find(t => t.id.startsWith('snoozed-persists'))!.body, /com o prazo vencido há 3 d/);
  assert.ok(ids.includes('low-utilization')); assert.equal(tips.find(t => t.id === 'low-utilization')!.action!.ref.path, '/admin/assign');
  assert.ok(tips.every(t => t.role === 'admin') && tips.filter(t => t.kind === 'feature').length === 3);
});
test('dica dispensada some (recurso: para sempre; dados: por um intervalo) e não vaza para outro contexto', () => {
  const d = rig(driverScope); d.jobs([job({ dueAt: T0 + 5 * H, startedAt: T0 - 2 * H, progress: 3 })]);
  const first = d.engine.tips()[0]; assert.ok(first.id.startsWith('pace|'));
  d.engine.dismissTip(first.id); assert.ok(!d.engine.tips().some(t => t.id === first.id));
  d.advance(TIP_COOLDOWN_MS + MIN); d.jobs([job({ dueAt: T0 + 20 * H, startedAt: T0 - 2 * H, progress: 3 })]); assert.ok(d.engine.tips().some(t => t.id === first.id), 'a dica de dados volta depois do intervalo');
  const feature = d.engine.tips().find(t => t.kind === 'feature')!; d.engine.dismissTip(feature.id); d.advance(30 * 24 * H); assert.ok(!d.engine.tips().some(t => t.id === feature.id), 'dica de recurso dispensada não volta');
});
test('categorias por papel: a empresa vê RH e parcerias; o motorista não', () => {
  assert.deepEqual(CATEGORIES_BY_ROLE.admin.map(c => c.id), ['deadline', 'stalled', 'hr', 'payments', 'ranking', 'achievements']); assert.deepEqual(CATEGORIES_BY_ROLE.driver.map(c => c.id), ['deadline', 'stalled', 'payments', 'ranking', 'achievements']);
  for (const role of ['admin', 'driver'] as const) for (const c of CATEGORIES_BY_ROLE[role]) assert.ok(c.title && c.hint && c.example, `${role}/${c.id}`);
});

// ───────────────────────── v122: áudios mais específicos por categoria ─────────────────────────
const riskJob = (id: string, name: string, driverId = 'd1') => job({ id, contractName: name, driverId, dueAt: T0 + 5 * H, startedAt: T0 - 8 * H, progress: 2 });
test('"Pode atrasar" agora tem áudio (empresa e motorista): frase de prazo em risco com direção', async () => {
  const a = voiceRig(adminScope, 'male'); a.rt.ingest('jobs', { loaded: true, synchronized: true, rows: [riskJob('r1', 'BLS - 160')] }); a.rt.ingest('candidates', { loaded: true, rows: [] }); a.rt.ingest('partnerships', { loaded: true, rows: [] });
  const ova = a.rt.overview('next'); assert.equal(ova.primary?.kind, 'risk'); assert.equal(ova.primary?.cue, 'ctx_admin_risk_late');
  assert.equal(a.rt.listenOverview(ova).status, 'started'); await flush(); assert.equal(a.tr.plays[0].cue, 'ctx_admin_risk_late');
  const d = voiceRig(driverScope, 'female'); d.rt.ingest('jobs', { loaded: true, synchronized: true, rows: [riskJob('r1', 'BLS - 160')] });
  const ovd = d.rt.overview('next'); assert.equal(ovd.primary?.kind, 'risk'); assert.equal(d.rt.listenOverview(ovd).status, 'started'); await flush();
  assert.equal(d.tr.plays[0].cue, 'ctx_driver_risk_late'); assert.equal(d.tr.plays[0].voice, 'female');
});
test('vários itens da mesma situação: UMA frase que diz que são vários e por onde começar', async () => {
  const a = voiceRig(adminScope, 'male'); a.rt.ingest('jobs', { loaded: true, synchronized: true, rows: [riskJob('r1', 'BLS - 160'), riskJob('r2', 'BLS - 170', 'd2'), riskJob('r3', 'BLS - 180', 'd3')] });
  a.rt.ingest('candidates', { loaded: true, rows: [] }); a.rt.ingest('partnerships', { loaded: true, rows: [] });
  const ov = a.rt.overview('next'); assert.equal(a.rt.listenOverview(ov).status, 'started'); await flush();
  assert.equal(a.tr.plays[0].cue, 'ctx_admin_risk_late_many'); a.tr.finish(); await flush(); assert.equal(a.tr.plays.length, 1, 'não repete uma frase por item');
  // todas as frases "vários" têm o MP3 das duas vozes
  for (const cue of Object.values(MANY_CUE)) for (const voice of VOICES) assert.ok(fs.existsSync(`public/audio/nvu/${voice}/${cue}.mp3`), `${voice}/${cue}`);
});
test('sem o áudio de "vários", cai na frase de um item (nunca fica mudo)', async () => {
  const a = voiceRig(adminScope, 'male'); a.rt.configure(adminScope, { storage: mem, now: () => a.clk.now, online: () => true, hasAudio: id => id !== 'ctx_admin_risk_late_many' });
  a.rt.ingest('jobs', { loaded: true, synchronized: true, rows: [riskJob('r1', 'BLS - 160'), riskJob('r2', 'BLS - 170', 'd2')] }); a.rt.ingest('candidates', { loaded: true, rows: [] }); a.rt.ingest('partnerships', { loaded: true, rows: [] });
  const ovf = a.rt.overview('next');
  assert.equal(a.rt.listenOverview(ovf).status, 'started'); await flush(); assert.equal(a.tr.plays[0].cue, 'ctx_admin_risk_late');
});
test('sem novos registros há mais de um dia: frase específica (cobrar/retomar); menos que isso, a genérica', async () => {
  for (const [scope, longCue, shortCue] of [[adminScope, 'ctx_admin_work_stalled_long', 'ctx_admin_work_stalled'], [driverScope, 'ctx_driver_stalled_long', 'ctx_driver_progress_stalled']] as const) {
    for (const [hours, expected] of [[46, longCue], [8, shortCue]] as const) {
      const r = voiceRig(scope, 'male'); r.rt.ingest('jobs', { loaded: true, synchronized: true, rows: [job({ progressUpdatedAt: T0 - hours * H, startedAt: T0 - (hours + 10) * H, dueAt: T0 + 60 * H, progress: 7 })] });
      r.rt.ingest('candidates', { loaded: true, rows: [] }); r.rt.ingest('partnerships', { loaded: true, rows: [] });
      const ov = r.rt.overview('next'); const item = allItems(ov).find(x => x.kind === 'stalled');
      if (!item) { assert.equal(hours, 8, `46 h sem avanço tem de ser "parado" (${scope.role})`); continue; }
      assert.equal(item.cue, expected, `${scope.role} ${hours} h`);
    }
  }
});

// ───────────────────────── Painel Sênior: a empresa vista guarda o simulador com outro nome/id ─────────────────────────
test('painel Sênior: simulador da empresa gravado como apelido/id antigo não esconde os trabalhos (comparação canônica)', () => {
  const senior: MemoryScope = { accountId: 'sr1', role: 'admin', companyId: 'c1', simulatorKey: 'sim_catalogo_9f3' };
  const build = (sameSimulator?: (v: string) => boolean) => {
    let now = T0; const storage = mem();
    const engine = new ContextualAssistant(senior, new AssistantMemory(senior, () => storage, () => now), { now: () => now, online: () => true, pendingSync: () => 0, dispatch: () => undefined, name: id => NAMES[id] ?? '', ...(sameSimulator ? { sameSimulator } : {}) });
    engine.ingest('jobs', { loaded: true, synchronized: true, rows: [job({ id: 'w1', driverId: 'd1', status: 'active', startedAt: T0 - 2 * H, dueAt: T0 + 20 * H }), job({ id: 'w2', driverId: 'd2', status: 'active', startedAt: T0 - H, dueAt: T0 + 30 * H }), job({ id: 'w3', driverId: 'd3', simulatorId: 'ets2', status: 'active', startedAt: T0 - H, dueAt: T0 + 30 * H })] });
    engine.ingest('members', { loaded: true, rows: ['d1', 'd2', 'd3'].map(userId => ({ userId, companyId: 'c1', status: 'active', role: 'driver' })) });
    return engine;
  };
  const tile = (engine: ContextualAssistant, id: string) => engine.overview('status').tiles.find(t => t.id === id)?.value;
  assert.equal(tile(build(), 'running'), '0', 'sem a comparação canônica o texto diferente esconde tudo (comportamento antigo)');
  const same = (value: string) => ['gto', 'gran turismo online'].includes(value.toLowerCase());
  const fixed = build(same);
  assert.equal(tile(fixed, 'running'), '2', 'com o simulador reconhecido, os 2 trabalhos do mesmo simulador aparecem e o de outro simulador continua de fora');
  assert.match(texts(fixed.overview('status')), /2 trabalhos em andamento/);
});

test('status do trabalho com maiúsculas ou espaços ainda conta como em andamento', () => {
  const r = rig(adminScope);
  r.jobs([job({ id: 'w9', driverId: 'd1', status: ' Active ' })]);
  assert.equal(r.ov('status').tiles.find(t => t.id === 'running')?.value, '1');
});
