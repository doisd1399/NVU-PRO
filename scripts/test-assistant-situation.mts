// Testes CONTROLADOS (dados fictícios, relógio simulado): cartões específicos, previsão, adiamento, categorias e resumo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildAdminCards, buildDigest, buildDriverCards, forecastOf, formatSpan, suggestedMessage, urgencyOf } from '../src/lib/assistant/situation.ts';
import { batchGroups, cardActionsOf, nudgeLine } from '../src/lib/assistant/cardActions.ts';
import { categoryOfCue, normalizeCategories, ALL_CATEGORIES_ON } from '../src/lib/assistant/categories.ts';
import { ContextualAssistant, type Candidate } from '../src/lib/assistant/engine.ts';
import { AssistantMemory, type MemoryScope } from '../src/lib/assistant/memory.ts';
import { CONTEXT_CUE_IDS } from '../src/lib/assistant/contextCatalog.ts';

const MIN = 60_000, HOUR = 3_600_000, DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 10, 16, 15, 0, 0);
const names: Record<string, string> = { d1: 'Caio Lima', d2: 'Ana Souza', d3: 'Bia Reis' };
const name = (id: string) => names[id] ?? 'Motorista';
const none = () => false;

test('formatSpan: minutos, horas, dias', () => {
  assert.equal(formatSpan(20_000), 'menos de 1 min'); assert.equal(formatSpan(40 * MIN), '40 min'); assert.equal(formatSpan(5 * HOUR + 20 * MIN), '5 h 20 min');
  assert.equal(formatSpan(3 * HOUR), '3 h'); assert.equal(formatSpan(2 * DAY + 3 * HOUR), '2 d 3 h'); assert.equal(formatSpan(-90 * MIN), '1 h 30 min'); assert.equal(formatSpan(NaN), 'tempo desconhecido');
});

test('previsão: só com ritmo real (≥1 entrega, ≥10 min, restante > 0); sem isso não se prevê', () => {
  const job = (p: number, startedAgo: number, dueIn: number | null = 10 * HOUR, total = 10) => ({ id: 'w', progress: p, totalDeliveries: total, startedAt: NOW - startedAgo, ...(dueIn == null ? {} : { dueAt: NOW + dueIn }) });
  assert.equal(forecastOf(job(0, 2 * HOUR), NOW), null, 'sem entrega não prevê');
  assert.equal(forecastOf(job(5, 5 * MIN), NOW), null, 'menos de 10 min');
  assert.equal(forecastOf(job(10, 2 * HOUR), NOW), null, 'já terminou');
  const f = forecastOf(job(5, 5 * HOUR), NOW)!; // 5 em 5 h: mais 5 h → termina às NOW+5h, prazo em 10 h → 5 h de folga
  assert.equal(f.etaMs, NOW + 5 * HOUR); assert.equal(f.lateByMs, -5 * HOUR);
  const late = forecastOf(job(2, 4 * HOUR, 6 * HOUR), NOW)!; // 2 em 4 h → 8 restantes = 16 h; prazo em 6 h
  assert.equal(late.lateByMs, 16 * HOUR - 6 * HOUR);
  assert.equal(forecastOf(job(5, 5 * HOUR, null), NOW)!.lateByMs, null, 'sem prazo, sem atraso previsto');
});

const base = (over: Record<string, unknown> = {}) => ({ id: 'w1', companyId: 'c1', driverId: 'd1', status: 'active', contractName: 'BLS - 30', totalDeliveries: 40, progress: 12, startedAt: NOW - 8 * HOUR, dueAt: NOW + 3 * HOUR, ...over });
const input = (over: Record<string, unknown> = {}) => ({ now: NOW, companyId: 'c1', jobs: [base()], synchronized: true, members: [] as any[], candidates: [] as any[], partnerships: [] as any[], payments: [] as any[],
  facts: { overdue: [], shortLow: [], ready: [], stalled: [], unassigned: null, candidates: null, proposals: null, payable: null }, lastProgress: () => null as { at: number; trusted: boolean } | null, name, isSnoozed: none, ...over }) as any;

test('cartão de trabalho parado diz quem, há quanto tempo, quanto falta e o prazo (sem inventar causa)', () => {
  const { cards } = buildAdminCards(input({ facts: { ...input().facts, stalled: ['w1'] }, lastProgress: () => ({ at: NOW - (5 * HOUR + 20 * MIN), trusted: true }) }));
  assert.equal(cards.length, 1); const c = cards[0];
  assert.equal(c.kind, 'stalled'); assert.equal(c.tag, 'Sem avanço'); assert.equal(c.title, 'BLS - 30');
  assert.ok(c.lines.includes('Motorista: Caio Lima')); assert.ok(c.lines.some(l => /^Parado há 5 h 20 min \(último avanço /.test(l)));
  assert.ok(c.lines.includes('12 de 40 entregas · faltam 28')); assert.ok(c.lines.some(l => /^Prazo em 3 h/.test(l)));
  assert.deepEqual({ ...c.nudge, message: '' }, { workId: 'w1', driverId: 'd1', driverName: 'Caio Lima', workName: 'BLS - 30', message: '' }); assert.match(c.nudge!.message, /^Olá, Caio\. Notei que o trabalho BLS - 30 está sem avanço há 5 h 20 min\./); assert.deepEqual(c.action, { path: '/admin/trabalhos-ativos', state: { filterIds: ['w1'] } });
  assert.doesNotMatch(c.lines.join(' '), /sem internet|celular|bateria|travou por/i, 'nenhuma causa inventada');
});
test('vencido e pronto para finalizar; ordem: mais grave e mais antigo primeiro', () => {
  const jobs = [base({ id: 'a', dueAt: NOW - 2 * DAY - 3 * HOUR, contractName: 'Velho' }), base({ id: 'b', dueAt: NOW - HOUR, contractName: 'Recente' }), base({ id: 'r', status: 'awaiting_completion', progress: 40, contractName: 'Pronto' })];
  const { cards } = buildAdminCards(input({ jobs, facts: { ...input().facts, overdue: ['b', 'a'], ready: ['r'] } }));
  assert.deepEqual(cards.map(c => c.title), ['Velho', 'Recente', 'Pronto']);
  assert.ok(cards[0].lines.some(l => /^Venceu há 2 d 3 h/.test(l)));
  assert.ok(cards[2].lines.includes('Meta atingida: 40 de 40 entregas')); assert.equal(cards[2].nudge, undefined, 'pronto para finalizar não se cobra');
});
test('aviso antecipado: no prazo, mas o ritmo real passa do prazo (e só uma vez por trabalho)', () => {
  const risky = base({ id: 'x', progress: 4, totalDeliveries: 10, startedAt: NOW - 4 * HOUR, dueAt: NOW + 2 * HOUR }); // 4 em 4 h → 6 restantes = 6 h; prazo em 2 h
  const { cards } = buildAdminCards(input({ jobs: [risky] }));
  assert.equal(cards.length, 1); assert.equal(cards[0].kind, 'risk'); assert.equal(cards[0].tag, 'Risco de atrasar');
  assert.ok(cards[0].lines.some(l => /No ritmo atual termina .*, 4 h depois do prazo/.test(l)));
  // já listado por outro motivo: não duplica
  assert.equal(buildAdminCards(input({ jobs: [risky], facts: { ...input().facts, shortLow: ['x'] } })).cards.length, 1);
  // sem sincronização não se afirma risco
  assert.equal(buildAdminCards(input({ jobs: [risky], synchronized: false })).cards.length, 0);
});
test('motorista sem trabalho: tempo livre pelo último trabalho encerrado; sem histórico não inventa', () => {
  const jobs = [base({ id: 'old', driverId: 'd2', status: 'completed', completedAt: NOW - 2 * DAY })];
  const { cards } = buildAdminCards(input({ jobs, members: [{ userId: 'd2' }, { userId: 'd3' }], facts: { ...input().facts, unassigned: ['d2', 'd3'] } }));
  const d2 = cards.find(c => c.entityId === 'd2')!, d3 = cards.find(c => c.entityId === 'd3')!;
  assert.equal(d2.title, 'Ana Souza'); assert.ok(d2.lines[0].startsWith('Livre há 2 d')); assert.equal(d3.lines[0], 'Nenhum trabalho em andamento');
});
test('candidaturas, propostas e pagamentos: nome, origem e há quanto tempo', () => {
  const r = buildAdminCards(input({ candidates: [{ id: 'k1', fullName: 'Fulano de Tal', createdAt: NOW - 2 * DAY, primaryVehicle: 'Volvo FH' }],
    partnerships: [{ id: 'p1', operationName: 'Frete 031', contractorName: 'CTS', totalTrips: 12, createdAtMs: NOW - 3 * HOUR }, { id: 'p2', operationName: 'Frete 032', executorName: 'DC', settlement: { finalCents: 123456 } }],
    payments: [{ id: 'y1', driverName: 'Caio L.', amountCents: 5000, payrollAtMs: NOW - DAY }],
    facts: { ...input().facts, candidates: ['k1'], proposals: ['p1'], payable: ['p2', 'y1'] } })).cards;
  const by = (kind: string, id: string) => r.find(c => c.kind === kind && c.entityId === id)!;
  assert.deepEqual(by('candidate', 'k1').lines, ['Aguardando análise há 2 d'], 'sem veículo no cartão da candidatura');
  assert.deepEqual(by('proposal', 'p1').lines, ['CTS aguarda sua resposta', '12 viagens', 'Enviada há 3 h']);
  assert.match(by('payment', 'p2').lines.join('|'), /Pagar a DC\|R\$\s1\.234,56/);
  assert.match(by('payment', 'y1').lines.join('|'), /R\$\s50,00\|Pendente desde /);
});
test('adiado sai da lista e volta em "adiados"; outro item do mesmo tipo continua', () => {
  const jobs = [base({ id: 'a' }), base({ id: 'b', contractName: 'Outro' })];
  const out = buildAdminCards(input({ jobs, facts: { ...input().facts, stalled: ['a', 'b'] }, lastProgress: () => ({ at: NOW - 3 * HOUR, trusted: true }), isSnoozed: (c: string, id: string) => c === 'stalled' && id === 'a' }));
  assert.deepEqual(out.cards.map(c => c.entityId), ['b']); assert.deepEqual(out.snoozed.map(s => [s.category, s.entityId]), [['stalled', 'a']]);
});

test('motorista: cartão do próprio trabalho com o que falta, tempo, ritmo e aviso de registros pendentes', () => {
  const job = base({ progress: 4, startedAt: NOW - 4 * HOUR, dueAt: NOW + 2 * HOUR });
  const d = { now: NOW, jobs: [job], synchronized: true, pendingSync: () => 0, lastProgress: () => ({ at: NOW - 40 * MIN, trusted: true }), isStalled: () => false, isSnoozed: none };
  const c = buildDriverCards(d).cards[0];
  assert.equal(c.tag, 'Risco de atrasar'); assert.ok(c.lines.includes('4 de 40 entregas · faltam 36')); assert.ok(c.lines.includes('Último avanço há 40 min')); assert.equal(c.nudge, undefined);
  const stalled = buildDriverCards({ ...d, isStalled: () => true, lastProgress: () => ({ at: NOW - 5 * HOUR, trusted: true }) }).cards[0];
  assert.equal(stalled.tag, 'Sem avanço'); assert.equal(stalled.severity, 3); assert.ok(stalled.lines.some(l => /^Parado há 5 h \(último avanço/.test(l)));
  const pend = buildDriverCards({ ...d, isStalled: () => true, pendingSync: () => 2 }).cards[0];
  assert.notEqual(pend.tag, 'Sem avanço', 'registros pendentes no aparelho: nunca "parado"'); assert.ok(pend.lines.some(l => /2 registro\(s\) ainda não enviados/.test(l)));
    // Sem carimbo do servidor: nunca vira "último avanço" (só "desde que este aparelho acompanha")
  const local = buildDriverCards({ ...d, lastProgress: () => ({ at: NOW - 40 * MIN, trusted: false }) }).cards[0]; assert.ok(!local.lines.some(l => /Último avanço/.test(l)), 'sem carimbo do servidor não afirma último avanço');
  const localStalled = buildDriverCards({ ...d, isStalled: () => true, lastProgress: () => ({ at: NOW - 5 * HOUR, trusted: false }) }).cards[0]; assert.ok(localStalled.lines.some(l => /^Sem avanço há 5 h \(desde que este aparelho acompanha/.test(l)));
  const offline = buildDriverCards({ ...d, synchronized: false }).cards[0]; assert.ok(offline.lines.includes('Sem conexão: dados podem estar desatualizados'));
});

test('resumo do dia e dos 7 dias: concluídos, no prazo, fora do prazo, parados e mais tempo sem avanço', () => {
  const startOfDay = new Date(NOW).setHours(0, 0, 0, 0);
  const jobs = [
    base({ id: 'c1', status: 'completed', completedAt: startOfDay + HOUR, dueAt: startOfDay + 5 * HOUR }), base({ id: 'c2', status: 'completed', completedAt: startOfDay + 2 * HOUR, dueAt: startOfDay + HOUR }),
    base({ id: 'c3', status: 'completed', completedAt: NOW - 3 * DAY, dueAt: NOW - 2 * DAY }), base({ id: 'c4', status: 'completed', completedAt: NOW - 9 * DAY, dueAt: NOW - 8 * DAY }),
    base({ id: 'c5', status: 'completed', completedAt: startOfDay + 3 * HOUR, dueAt: undefined }),
    base({ id: 's1', driverId: 'd2' }), base({ id: 's2', driverId: 'd3' })];
  const last = (id: string) => id === 's1' ? NOW - 9 * HOUR : id === 's2' ? NOW - 2 * HOUR : null;
  const day = buildDigest({ jobs, now: NOW, period: 'day', name, overdueIds: [], stalledIds: ['s1', 's2'], lastProgressAt: last });
  assert.deepEqual([day.completed, day.onTime, day.late, day.noDeadline, day.activeNow, day.stalledNow], [3, 1, 1, 1, 2, 2]);
  assert.deepEqual(day.mostStalled, [{ name: 'Ana Souza', span: '9 h' }, { name: 'Bia Reis', span: '2 h' }]);
  const week = buildDigest({ jobs, now: NOW, period: 'week', name, overdueIds: ['s1'], stalledIds: [], lastProgressAt: last });
  assert.equal(week.completed, 4, 'concluído há 9 dias fica fora'); assert.equal(week.overdueNow, 1); assert.match(week.note, /carregados neste aparelho/);
});

test('categorias: conclusões/estado geral nunca são silenciados; o resto cai na categoria certa', () => {
  for (const cue of CONTEXT_CUE_IDS) { const c = categoryOfCue(cue); if (/^ctx_driver_(result_|done_|completed_)|^ctx_admin_status_|^ctx_driver_status_/.test(cue)) assert.equal(c, null, cue); }
  const expect: Record<string, string | null> = { ctx_rank_up: 'ranking', ctx_rank_position_007: 'ranking', ctx_rh_candidates_pending: 'hr', ctx_admin_next_candidates: 'hr', ctx_partner_offer_pending: 'payments',
    ctx_wallet_payable_pending: 'payments', ctx_admin_next_payments: 'payments', ctx_admin_next_proposals: 'payments', ctx_admin_work_stalled: 'stalled', ctx_admin_next_stalled: 'stalled', ctx_driver_stalled_nudge_1: 'stalled',
    ctx_driver_resumed_warm: 'stalled', ctx_admin_drivers_without_work: 'stalled', ctx_admin_next_assign: 'stalled', ctx_admin_work_overdue: 'deadline', ctx_admin_next_overdue: 'deadline', ctx_admin_next_finish: 'deadline',
    ctx_admin_ready_to_finish: 'deadline', ctx_driver_deadline_near_ontrack_1: 'deadline', ctx_driver_deadline_critical: 'deadline', ctx_driver_result_ontime_rank_up: null, ctx_driver_progress_made_1: null };
  for (const [cue, cat] of Object.entries(expect)) assert.equal(categoryOfCue(cue), cat, cue);
  assert.deepEqual(normalizeCategories(undefined), ALL_CATEGORIES_ON); assert.equal(normalizeCategories({ hr: false }).hr, false); assert.equal(normalizeCategories({ hr: 'x' }).hr, true);
});

// ───────── Integração com o motor (fala e tela usam os mesmos fatos) ─────────
const admin: MemoryScope = { accountId: 'a1', role: 'admin', companyId: 'c1', simulatorKey: 'gto' };
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };
function rig(categories = { ...ALL_CATEGORIES_ON }) {
  let now = NOW; const out: Candidate[] = []; const cats = { current: categories };
  const engine = new ContextualAssistant(admin, new AssistantMemory(admin, () => mem(), () => now),
    { now: () => now, online: () => true, pendingSync: () => 0, dispatch: c => { out.push(c); }, categories: () => cats.current, name });
  const jobs = (rows: any[]) => engine.ingest('jobs', { loaded: true, rows, synchronized: true });
  const loadAll = () => { for (const s of ['members', 'candidates', 'partnerships', 'payments'] as const) engine.ingest(s, { loaded: true, rows: [] }); };
  return { engine, out, cats, jobs, loadAll, advance: (ms: number) => { now += ms; engine.tick(); }, now: () => now };
}
const overdueJob = (id = 'w1', extra: Record<string, unknown> = {}) => base({ id, driverId: 'd1', dueAt: NOW - HOUR, progress: 5, ...extra });

test('motor: situation() traz motorista, tempo e "cobrar"; adiar tira da lista e da fala; expira em 24 h', () => {
  const r = rig(); r.jobs([overdueJob('w0', { progress: 5, dueAt: NOW + 10 * DAY })]); r.loadAll(); r.out.length = 0;
  r.jobs([overdueJob('w0', { progress: 5, dueAt: NOW + 10 * DAY }), overdueJob('w1')]);
  const s = r.engine.situation(); assert.equal(s.status, 'ok');
  const card = s.cards.find(c => c.entityId === 'w1')!; assert.equal(card.kind, 'overdue'); assert.ok(card.lines.includes('Motorista: Caio Lima')); assert.equal(card.nudge!.workId, 'w1'); assert.equal(card.nudge!.driverName, 'Caio Lima');
  // adiar: some da tela e dos fatos (fala)
  r.engine.snooze('deadline', 'w1', 24 * HOUR);
  const after = r.engine.situation(); assert.ok(!after.cards.some(c => c.entityId === 'w1')); assert.deepEqual(after.snoozed.map(x => x.entityId), ['w1']); assert.ok(after.snoozed[0].until > r.now());
  assert.deepEqual(r.engine.businessFacts(false)!.overdueWorkIds, []); assert.deepEqual(r.engine.businessFacts(false, true)!.overdueWorkIds, ['w1']);
  r.advance(25 * HOUR); assert.ok(r.engine.situation().cards.some(c => c.entityId === 'w1'), 'depois do prazo volta');
  r.engine.snooze('deadline', 'w1', HOUR); r.engine.unsnooze('deadline', 'w1'); assert.ok(r.engine.situation().cards.some(c => c.entityId === 'w1'), 'restaurar mostra de novo');
});
test('motor: categoria desligada não fala, mas continua na tela; "empresa em ordem" nunca é dito com itens silenciados', () => {
  const r = rig({ ...ALL_CATEGORIES_ON, deadline: false }); r.jobs([base({ id: 'ok', progress: 32 })]); r.loadAll();
  r.jobs([base({ id: 'ok', progress: 32 }), overdueJob('w1')]);
  assert.deepEqual(r.engine.businessFacts(false)!.overdueWorkIds, [], 'fala sem prazos'); assert.equal(r.engine.businessFacts(false)!.hiddenByPreference, 1);
  assert.ok(r.engine.situation().cards.some(c => c.entityId === 'w1'), 'a tela mostra tudo');
  const b = r.engine.bulletinCandidate('s1', true); assert.equal(b.status, 'skip', 'não diz "em ordem" com vencido silenciado');
  r.cats.current = { ...ALL_CATEGORIES_ON }; assert.equal(r.engine.businessFacts(false)!.overdueWorkIds!.length, 1);
  const healthy = rig(); healthy.jobs([base({ id: 'ok', progress: 32 })]); healthy.loadAll(); assert.equal(healthy.engine.bulletinCandidate('s2', true).status, 'ready');
});
test('motor: aviso falado de item adiado não toca; de outro item toca', () => {
  const r = rig(); r.jobs([base({ id: 'a', dueAt: NOW + 20 * DAY, progress: 5 }), base({ id: 'b', dueAt: NOW + 20 * DAY, progress: 5 })]); r.loadAll(); r.out.length = 0;
  r.engine.snooze('deadline', 'a', 24 * HOUR);
  r.jobs([base({ id: 'a', dueAt: NOW - HOUR, progress: 5 }), base({ id: 'b', dueAt: NOW + 20 * DAY, progress: 5 })]); r.advance(31 * MIN);
  assert.ok(!r.out.some(c => c.factIds.some(f => f.includes('a'))), 'item adiado não é falado');
  r.jobs([base({ id: 'a', dueAt: NOW - HOUR, progress: 5 }), base({ id: 'b', dueAt: NOW - HOUR, progress: 5 })]); r.advance(31 * MIN);
  assert.ok(r.out.length >= 1, 'o outro item fala'); assert.ok(r.out.every(c => !c.factIds.some(f => f === 'work:a')));
});
test('motor: resumo do dia/semana só para empresário e sem dados carregados é nulo', () => {
  const r = rig(); assert.equal(r.engine.digest('day'), null); r.jobs([base()]); assert.equal(r.engine.digest('week')!.activeNow, 1);
});
test('persistência: o adiamento sobrevive a reabrir o app (mesma memória) e some quando expira', () => {
  const storage = mem(); let now = NOW;
  const m1 = new AssistantMemory(admin, () => storage, () => now); m1.snooze('stalled', 'w9', 2 * HOUR);
  const m2 = new AssistantMemory(admin, () => storage, () => now); assert.equal(m2.isSnoozed('stalled', 'w9'), true); assert.equal(m2.isSnoozed('deadline', 'w9'), false, 'categoria diferente não é adiada');
  now += 3 * HOUR; assert.equal(new AssistantMemory(admin, () => storage, () => now).isSnoozed('stalled', 'w9'), false);
});
test('a tela e o painel usam só dados já carregados (sem consulta nova) e o áudio nunca fala nomes', () => {
  const src = readFileSync('src/lib/assistant/situation.ts', 'utf8') + readFileSync('src/components/AssistantPanels.tsx', 'utf8');
  assert.doesNotMatch(src, /onSnapshot|getDocs?\(|fetch\(/);
  const bridge = readFileSync('src/components/VoiceContextBridge.tsx', 'utf8'); assert.match(bridge, /setDirectory/);
});

test('mensagem sugerida ao motorista: cada situação tem o seu texto, com nome só quando conhecido', () => {
  assert.match(suggestedMessage('stalled', 'Caio Lima', 'BLS - 30', 5 * HOUR), /^Olá, Caio\. Notei que o trabalho BLS - 30 está sem avanço há 5 h\./);
  assert.match(suggestedMessage('stalled', 'Motorista', 'BLS - 30', null), /^Olá\. Notei que o trabalho BLS - 30 está sem avanço\. Está tudo bem/);
  assert.match(suggestedMessage('overdue', 'Ana Souza', 'Frete 031', DAY), /^Olá, Ana\. O prazo do trabalho Frete 031 já venceu\./);
  assert.match(suggestedMessage('risk', 'Bia Reis', 'Frete 044', null), /^Olá, Bia\. Atenção ao prazo do trabalho Frete 044/);
  for (const kind of ['stalled', 'overdue', 'risk', 'short'] as const) assert.doesNotMatch(suggestedMessage(kind, 'Caio Lima', 'X', HOUR), /\d{2}:\d{2}|R\$/, 'sem dados sensíveis nem horários no texto');
});

// ───────── v107: ações inteligentes ─────────
const adminCards = (over: Record<string, unknown> = {}) => buildAdminCards(input(over)).cards;
const buttonsOf = (card: any, viewer: 'admin' | 'driver' = 'admin') => cardActionsOf(card, viewer).buttons.map(b => b.label);

test('ação principal por tipo de cartão', () => {
  const f = (patch: Record<string, unknown>) => ({ ...input().facts, ...patch });
  const overdue = adminCards({ jobs: [overdueJob()], facts: f({ overdue: ['w1'] }) })[0];
  assert.deepEqual(buttonsOf(overdue), ['Cobrar', 'Ver trabalho']); assert.equal(cardActionsOf(overdue, 'admin').buttons[0].primary, true);
  const ready = adminCards({ jobs: [base({ status: 'awaiting_completion', progress: 40 })], facts: f({ ready: ['w1'] }) })[0];
  assert.deepEqual(buttonsOf(ready), ['Ver trabalho']);
  const un = adminCards({ jobs: [], members: [{ userId: 'd2' }], facts: f({ unassigned: ['d2'] }) })[0];
  assert.deepEqual(buttonsOf(un), ['Designar trabalho']); assert.deepEqual(un.action, { path: '/admin/assign', state: { preselectedDriverId: 'd2' } }, 'abre a designação com o motorista já escolhido');
  const cand = adminCards({ jobs: [], candidates: [{ id: 'c9', fullName: 'Fulano' }], facts: f({ candidates: ['c9'] }) })[0]; assert.deepEqual(buttonsOf(cand), ['Analisar candidatura']);
  const prop = adminCards({ jobs: [], partnerships: [{ id: 'p1', operationName: 'Op', contractorName: 'X' }], facts: f({ proposals: ['p1'] }) })[0]; assert.deepEqual(buttonsOf(prop), ['Responder proposta']);
  const pay = adminCards({ jobs: [], partnerships: [{ id: 'p2', operationName: 'Op', executorName: 'Y', settlement: { finalCents: 5000 } }], facts: f({ payable: ['p2'] }) })[0]; assert.deepEqual(buttonsOf(pay), ['Pagar']);
  assert.deepEqual(buttonsOf({ ...overdue, kind: 'ready', nudge: undefined }, 'driver'), ['Finalizar trabalho']);
});

test('trabalho do próprio usuário: sem "Cobrar" (não há a quem cobrar), abre o trabalho e avisa que é seu', () => {
  const cards = adminCards({ jobs: [overdueJob('w1', { driverId: 'a1' })], facts: { ...input().facts, overdue: ['w1'] }, selfId: 'a1' });
  assert.equal(cards[0].nudge, undefined); assert.equal(cards[0].own, true); assert.ok(cards[0].lines.includes('Este trabalho é seu'));
  assert.deepEqual(buttonsOf(cards[0]), ['Abrir trabalho']);
  assert.equal(batchGroups([cards[0], cards[0], cards[0]]).length, 0, 'trabalho próprio nunca entra no lote');
});

test('cobrança lembrada: "Cobrar de novo", linha "Cobrado há…" e, com duas cobranças sem avanço, sugere reatribuir', () => {
  const facts = { ...input().facts, overdue: ['w1'] };
  const none1 = adminCards({ jobs: [overdueJob()], facts, nudgeInfo: () => null })[0]; assert.equal(nudgeLine(none1, NOW, formatSpan), null);
  const once = adminCards({ jobs: [overdueJob()], facts, nudgeInfo: () => ({ at: NOW - 35 * MIN, count: 1, progressedSince: false }) })[0];
  assert.deepEqual(buttonsOf(once), ['Cobrar de novo', 'Ver trabalho']); assert.equal(nudgeLine(once, NOW, formatSpan), 'Cobrado há 35 min · sem avanço desde então'); assert.equal(once.reassignSuggested, undefined);
  const twice = adminCards({ jobs: [overdueJob()], facts, nudgeInfo: () => ({ at: NOW - 3 * HOUR, count: 2, progressedSince: false }) })[0];
  assert.equal(twice.reassignSuggested, true); assert.deepEqual(buttonsOf(twice), ['Reatribuir trabalho', 'Cobrar de novo', 'Ver trabalho']); assert.match(nudgeLine(twice, NOW, formatSpan)!, /\(2 vezes\)/);
  const moved = adminCards({ jobs: [overdueJob()], facts, nudgeInfo: () => ({ at: NOW - 3 * HOUR, count: 3, progressedSince: true }) })[0];
  assert.equal(moved.reassignSuggested, undefined, 'se avançou depois da cobrança, não sugere reatribuir'); assert.match(nudgeLine(moved, NOW, formatSpan)!, /o trabalho avançou depois/);
});

test('urgência: gravidade e tempo mandam; cobrado há pouco e sem avanço desce; trabalho próprio não vira ruído', () => {
  const facts = { ...input().facts, overdue: ['a', 'b'] };
  const jobs = [overdueJob('a', { dueAt: NOW - 5 * HOUR, contractName: 'A' }), overdueJob('b', { dueAt: NOW - 2 * HOUR, contractName: 'B' })];
  assert.deepEqual(adminCards({ jobs, facts }).map(c => c.title), ['A', 'B'], 'mais tempo vencido primeiro');
  const nudgedA = adminCards({ jobs, facts, nudgeInfo: (id: string) => id === 'a' ? { at: NOW - 10 * MIN, count: 1, progressedSince: false } : null });
  assert.deepEqual(nudgedA.map(c => c.title), ['B', 'A'], 'cobrado há 10 min e sem avanço: dá-se tempo e o outro sobe');
  const later = adminCards({ jobs, facts, nudgeInfo: (id: string) => id === 'a' ? { at: NOW - 2 * HOUR, count: 1, progressedSince: false } : null });
  assert.deepEqual(later.map(c => c.title), ['A', 'B'], 'passada meia hora, volta à ordem natural');
  assert.ok(urgencyOf({ severity: 3, sinceMs: 0, own: true } as any, NOW) < urgencyOf({ severity: 3, sinceMs: 0 } as any, NOW));
  assert.ok(urgencyOf({ severity: 3, sinceMs: 1e12 } as any, NOW) < urgencyOf({ severity: 4 as any, sinceMs: 0 } as any, NOW), 'o tempo nunca passa por cima da gravidade');
});

test('adiar com sentido: "até avançar" nos trabalhos, tempo curto no que está pronto, 2 h em RH/propostas/pagamentos', () => {
  const f = { ...input().facts };
  const snooze = (card: any, viewer: 'admin' | 'driver' = 'admin') => cardActionsOf(card, viewer).snooze;
  const overdue = adminCards({ jobs: [overdueJob()], facts: { ...f, overdue: ['w1'] } })[0];
  assert.deepEqual(snooze(overdue), { mode: 'progress', label: 'Até avançar', ms: 6 * HOUR });
  const ready = adminCards({ jobs: [base({ status: 'awaiting_completion', progress: 40 })], facts: { ...f, ready: ['w1'] } })[0]; assert.deepEqual(snooze(ready), { mode: 'time', label: 'Daqui 30 min', ms: 30 * MIN });
  const cand = adminCards({ jobs: [], candidates: [{ id: 'c9', fullName: 'Fulano' }], facts: { ...f, candidates: ['c9'] } })[0]; assert.deepEqual(snooze(cand), { mode: 'time', label: 'Daqui 2 h', ms: 2 * HOUR });
  const ranking = { kind: 'ranking', category: null, severity: 1 } as any; assert.equal(snooze(ranking), null, 'ranking não se adia');
});

test('lote: 3 ou mais trabalhos da mesma situação agrupam; menos que isso não', () => {
  const facts = { ...input().facts, overdue: ['a', 'b', 'c'] };
  const jobs = ['a', 'b', 'c'].map(id => overdueJob(id, { driverId: id === 'a' ? 'd1' : id === 'b' ? 'd2' : 'd3', contractName: id.toUpperCase() }));
  const cards = adminCards({ jobs, facts });
  const groups = batchGroups(cards); assert.equal(groups.length, 1); assert.equal(groups[0].label, '3 trabalhos vencidos'); assert.equal(groups[0].cards.length, 3);
  assert.equal(batchGroups(cards.slice(0, 2)).length, 0, 'com 2 não agrupa');
});

test('motor: cobrança registrada aparece no cartão e adiar "até avançar" volta sozinho quando o progresso muda', () => {
  const r = rig(); r.loadAll(); r.jobs([overdueJob('w1', { progress: 5 })]);
  const card = () => r.engine.situation().cards.find(c => c.id === 'overdue|w1');
  assert.ok(card()); assert.equal(card()!.nudged, undefined);
  r.engine.recordNudge('w1'); assert.equal(card()!.nudged!.count, 1); assert.equal(card()!.nudged!.progressedSince, false);
  r.engine.recordNudge('w1'); r.advance(40 * MIN); assert.equal(card()!.reassignSuggested, true, 'duas cobranças sem avanço');
  r.engine.snoozeUntilProgress('deadline', 'w1', 6 * HOUR); assert.equal(card(), undefined, 'adiado: sai da lista');
  assert.equal(r.engine.situation().snoozed.length, 1);
  r.advance(2 * HOUR); assert.equal(card(), undefined, 'sem avanço, continua adiado');
  r.jobs([overdueJob('w1', { progress: 7 })]); r.advance(MIN);
  assert.ok(card(), 'o motorista avançou: o cartão volta sozinho'); assert.equal(card()!.nudged!.progressedSince, true);
});

test('memória: cobranças e adiamentos "até avançar" persistem e respeitam o limite máximo', () => {
  let now = NOW; const store = mem(); const m1 = new AssistantMemory(admin, () => store, () => now);
  m1.setWork('w1', { percent: 10 }); m1.recordNudge('w1'); m1.snoozeUntilProgress('deadline', 'w1', HOUR);
  const m2 = new AssistantMemory(admin, () => store, () => now);
  assert.equal(m2.nudge('w1')!.count, 1); assert.equal(m2.isSnoozed('deadline', 'w1'), true, 'depois de reabrir o app, o progresso é o mesmo: continua adiado');
  m2.setWork('w1', { percent: 11 }); assert.equal(m2.isSnoozed('deadline', 'w1'), false, 'o progresso mudou: volta sozinho');
  m2.setWork('w1', { percent: 10 }); assert.equal(m2.isSnoozed('deadline', 'w1'), true);
  now += 2 * HOUR; assert.equal(m2.isSnoozed('deadline', 'w1'), false, 'passado o máximo, volta mesmo sem avanço');
});
