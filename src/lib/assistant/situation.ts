/**
 * "Situação agora": cartões ESPECÍFICOS (qual trabalho, qual motorista, há quanto tempo, o que falta) montados só com dados já
 * carregados pelo app. Funções puras: sem rede, sem relógio próprio, sem estado.
 * Regras: dado ausente ou ainda carregando nunca vira zero nem "tudo certo"; a causa NUNCA é inventada (só fatos: tempo parado,
 * entregas que faltam, prazo). O áudio continua universal; nomes e números existem só aqui, na tela.
 */
import { CURRENT_WORK_PATH } from '../driverWork';
import { completedOnTimeOf, isOpenWork, isOverdueWork, isReadyWork, isRunning, progressPercentOf, stallThresholdMs, toMs, workTiming, type Row } from './appFacts';
import type { VoiceCategory } from './categories';

/** Quando o trabalho avançou pela última vez. `trusted` = carimbo do servidor; senão é só desde quando ESTE aparelho acompanha (nunca vira "último avanço" real). */
export type ProgressStamp = { at: number; trusted: boolean };
export type SituationAction = { path: string; state?: Record<string, unknown> };
export type CardKind = 'stalled' | 'overdue' | 'ready' | 'short' | 'risk' | 'unassigned' | 'candidate' | 'proposal' | 'payment' | 'my_work' | 'ranking';
export type SituationCard = {
  /** `${kind}|${entityId}`: estável entre atualizações. */
  id: string; kind: CardKind; category: VoiceCategory | null; entityId: string;
  /** 3 = agir agora · 2 = atenção · 1 = informação. */ severity: 1 | 2 | 3;
  tag: string; title: string; lines: string[]; action: SituationAction;
  /** Só trabalhos de outro motorista: o empresário pode mandar uma mensagem sobre o trabalho (texto sugerido, editável). */ nudge?: { workId: string; driverId: string; driverName: string; workName: string; message: string };
  /** Há quanto tempo o problema existe (ordenação). */ sinceMs: number | null;
  /** O trabalho é do próprio usuário (empresário que também dirige): não há a quem cobrar. */ own?: boolean;
  /** Cobranças já enviadas por este trabalho; `progressedSince` = o trabalho avançou depois da última cobrança. */ nudged?: { at: number; count: number; progressedSince: boolean };
  /** Duas ou mais cobranças sem avanço: vale considerar passar o trabalho a outro motorista. */ reassignSuggested?: boolean;
};
export type SnoozedItem = { category: VoiceCategory; entityId: string; until: number; label: string; /** O cartão adiado completo: o resumo conta o que está adiado (adiar muda só o aviso, não a situação). */ card?: SituationCard };
export type Situation = { status: 'ok' | 'loading' | 'unavailable'; cards: SituationCard[]; snoozed: SnoozedItem[]; note?: string };

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;

/** "5 h 20 min", "40 min", "2 d 3 h". Valores negativos viram módulo (quem chama escolhe "há"/"em"). */
export function formatSpan(ms: number): string {
  const t = Math.abs(ms);
  if (!Number.isFinite(t)) return 'tempo desconhecido';
  if (t < MIN) return 'menos de 1 min';
  if (t < HOUR) return `${Math.floor(t / MIN)} min`;
  if (t < 2 * DAY) { const h = Math.floor(t / HOUR), m = Math.floor((t % HOUR) / MIN); return m ? `${h} h ${m} min` : `${h} h`; }
  const d = Math.floor(t / DAY), h = Math.floor((t % DAY) / HOUR); return h ? `${d} d ${h} h` : `${d} d`;
}
const clock = (ms: number) => new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
const dayClock = (ms: number) => new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();
/** Hora se for hoje; senão dia e hora. */
const when = (ms: number, now: number) => sameDay(ms, now) ? clock(ms) : dayClock(ms);
const brl = (cents: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);

/**
 * Previsão pelo ritmo REAL do trabalho (entregas ÷ tempo desde o início). Só existe com pelo menos 1 entrega, 10 min de trabalho
 * e entregas restantes; sem isso não se prevê nada. `lateByMs` > 0 = termina depois do prazo (null = sem prazo válido).
 */
export function forecastOf(job: Row, now: number): { etaMs: number; lateByMs: number | null } | null {
  const { startedMs, dueMs } = workTiming(job);
  const total = Number(job.totalDeliveries ?? job.contractSnapshot?.totalDeliveries), done = Number(job.progress);
  if (startedMs == null || !Number.isFinite(total) || total <= 0 || !Number.isFinite(done) || done < 1 || done >= total) return null;
  const elapsed = now - startedMs;
  if (elapsed < 10 * MIN) return null;
  const eta = now + ((total - done) / (done / elapsed));
  if (!Number.isFinite(eta) || eta - now > 60 * DAY) return null;
  return { etaMs: eta, lateByMs: dueMs != null ? eta - dueMs : null };
}
const remaining = (job: Row): { done: number; total: number; left: number } | null => {
  const total = Number(job.totalDeliveries ?? job.contractSnapshot?.totalDeliveries), done = Number(job.progress);
  return Number.isFinite(total) && total > 0 && Number.isFinite(done) && done >= 0 ? { done, total, left: Math.max(0, total - done) } : null;
};
const workName = (job: Row) => String(job.contractName || job.contractNameSnapshot || job.contractSnapshot?.name || job.name || `Trabalho ${String(job.id).slice(0, 6)}`);
const progressLine = (job: Row) => { const r = remaining(job); return r ? `${r.done} de ${r.total} entregas · faltam ${r.left}` : 'Progresso ainda não confirmado'; };
const dueLine = (job: Row, now: number) => { const { dueMs } = workTiming(job); return dueMs == null ? 'Sem prazo definido' : now <= dueMs ? `Prazo em ${formatSpan(dueMs - now)} (${when(dueMs, now)})` : `Venceu há ${formatSpan(now - dueMs)} (${when(dueMs, now)})`; };
const forecastLine = (job: Row, now: number): string | null => {
  const f = forecastOf(job, now); if (!f) return null;
  if (f.lateByMs == null) return `No ritmo atual termina ${when(f.etaMs, now)}`;
  return f.lateByMs > 0 ? `No ritmo atual termina ${when(f.etaMs, now)}, ${formatSpan(f.lateByMs)} depois do prazo` : `No ritmo atual termina ${when(f.etaMs, now)}, dentro do prazo`;
};
const stalledLine = (last: ProgressStamp | null, now: number) => last == null ? 'Sem avanço registrado'
  : last.trusted ? `Parado há ${formatSpan(now - last.at)} (último avanço ${when(last.at, now)})` : `Sem avanço há ${formatSpan(now - last.at)} (desde que este aparelho acompanha o trabalho, ${when(last.at, now)})`;
/** Texto sugerido para o empresário ao falar com o motorista sobre um trabalho (ele pode editar antes de enviar). */
export function suggestedMessage(kind: CardKind, driverName: string, work: string, sinceMs: number | null): string {
  const first = (driverName.split(" ")[0] || "").trim(), hello = first && first !== "Motorista" ? `Olá, ${first}.` : "Olá.";
  if (kind === "stalled") return `${hello} Notei que o trabalho ${work} está sem avanço${sinceMs != null ? ` há ${formatSpan(sinceMs)}` : ""}. Está tudo bem? Precisa de alguma ajuda para continuar?`;
  if (kind === "overdue") return `${hello} O prazo do trabalho ${work} já venceu. Como está o andamento e quando você consegue finalizar?`;
  return `${hello} Atenção ao prazo do trabalho ${work}: no ritmo atual ele pode passar do prazo. Consegue acelerar ou precisa de apoio?`;
}
const jobRoute = (id: string): SituationAction => ({ path: '/admin/trabalhos-ativos', state: { filterIds: [id] } });

export type AdminInput = {
  now: number; companyId: string; jobs: Row[]; synchronized: boolean;
  /** Listas de ids dos fatos (já com os mesmos critérios do áudio, sem filtro de adiamento/categoria). */
  facts: { overdue: string[]; shortLow: string[]; ready: string[]; stalled: string[]; unassigned: string[] | null; candidates: string[] | null; proposals: string[] | null; payable: string[] | null };
  members: Row[] | null; candidates: Row[] | null; partnerships: Row[] | null; payments: Row[] | null;
  lastProgress: (job: Row) => ProgressStamp | null;
  name: (userId: string) => string; isSnoozed: (category: VoiceCategory, entityId: string) => boolean;
  /** Quem está usando (para não oferecer "cobrar" o próprio trabalho) e o que já foi cobrado por trabalho. */
  selfId?: string; nudgeInfo?: (workId: string) => { at: number; count: number; progressedSince: boolean } | null;
};

/**
 * Urgência real (maior = primeiro): gravidade manda; dentro dela, quanto mais tempo o problema existe, mais urgente (até 10 h);
 * quem já foi cobrado há pouco e segue sem avançar desce (a cobrança está feita, dá-se tempo); trabalho próprio não vira ruído.
 */
export function urgencyOf(card: SituationCard, now: number): number {
  let score = card.severity * 1000 + Math.min(Math.max(card.sinceMs ?? 0, 0) / MIN, 600);
  if (card.nudged && !card.nudged.progressedSince && now - card.nudged.at < 30 * MIN) score -= 300;
  if (card.own) score -= 50;
  return score;
}

/** Cartões do empresário, do mais grave/antigo ao menos grave. Cartões adiados saem da lista (voltam em `snoozed`). */
export function buildAdminCards(i: AdminInput): { cards: SituationCard[]; snoozed: SnoozedItem[] } {
  const now = i.now, cards: SituationCard[] = [], snoozed: SnoozedItem[] = [];
  const job = (id: string) => i.jobs.find(j => String(j.id) === id);
  const push = (card: SituationCard) => {
    if (card.category && i.isSnoozed(card.category, card.entityId)) { snoozed.push({ category: card.category, entityId: card.entityId, until: 0, label: `${card.tag}: ${card.title}`, card }); return; }
    cards.push(card);
  };
  const driverOf = (j: Row) => (j.driverId ? i.name(String(j.driverId)) : 'Motorista não identificado');
  const nudgeOf = (j: Row, kind: CardKind, since: number | null) => j.driverId ? { workId: String(j.id), driverId: String(j.driverId), driverName: i.name(String(j.driverId)), workName: workName(j), message: suggestedMessage(kind, i.name(String(j.driverId)), workName(j), since) } : undefined;
  const covered = new Set<string>();
  const mk = (kind: CardKind, category: VoiceCategory | null, j: Row, severity: 1 | 2 | 3, tag: string, lines: string[], sinceMs: number | null, nudge = true) => {
    const own = Boolean(i.selfId) && String(j.driverId || '') === i.selfId, info = !own && nudge ? i.nudgeInfo?.(String(j.id)) ?? null : null;
    push({ id: `${kind}|${j.id}`, kind, category, entityId: String(j.id), severity, tag, title: workName(j), lines: own ? [...lines, 'Este trabalho é seu'] : lines, action: jobRoute(String(j.id)),
      ...(nudge && !own ? { nudge: nudgeOf(j, kind, sinceMs) } : {}), ...(own ? { own: true } : {}),
      ...(info ? { nudged: info, ...(info.count >= 2 && !info.progressedSince ? { reassignSuggested: true } : {}) } : {}), sinceMs });
  };

  for (const id of i.facts.overdue) {
    const j = job(id); if (!j) continue; covered.add(id);
    const due = workTiming(j).dueMs;
    mk('overdue', 'deadline', j, 3, 'Vencido', [`Motorista: ${driverOf(j)}`, dueLine(j, now), progressLine(j), forecastLine(j, now) ?? ''].filter(Boolean), due != null ? now - due : null);
  }
  for (const id of i.facts.stalled) {
    const j = job(id); if (!j) continue; covered.add(id);
    const last = i.lastProgress(j), th = stallThresholdMs(j);
    mk('stalled', 'stalled', j, 3, 'Sem avanço', [`Motorista: ${driverOf(j)}`, stalledLine(last, now),
      progressLine(j), dueLine(j, now),
      ...(th != null ? [`Aviso a partir de ${formatSpan(th)} sem avanço`] : [])], last != null ? now - last.at : null);
  }
  for (const id of i.facts.ready) {
    const j = job(id); if (!j) continue; covered.add(id);
    const r = remaining(j);
    mk('ready', 'deadline', j, 2, 'Pronto para finalizar', [`Motorista: ${driverOf(j)}`, r ? `Meta atingida: ${r.done} de ${r.total} entregas` : 'Meta atingida', 'Falta finalizar o trabalho', dueLine(j, now)], null, false);
  }
  for (const id of i.facts.shortLow) {
    const j = job(id); if (!j || covered.has(id)) continue; covered.add(id);
    const due = workTiming(j).dueMs;
    mk('short', 'deadline', j, 2, 'Prazo curto, pouco avanço', [`Motorista: ${driverOf(j)}`, dueLine(j, now), progressLine(j), forecastLine(j, now) ?? ''].filter(Boolean), due != null ? now - due : null);
  }
  // Aviso ANTECIPADO: ainda dentro do prazo e sem outro aviso, mas o ritmo real passa do prazo.
  for (const j of i.jobs.filter(x => isRunning(x.status) && x.status !== 'pending')) {
    const id = String(j.id); if (covered.has(id) || !i.synchronized) continue;
    const f = forecastOf(j, now), due = workTiming(j).dueMs;
    if (!f || f.lateByMs == null || f.lateByMs <= 0 || due == null || now > due) continue;
    mk('risk', 'deadline', j, 2, 'Risco de atrasar', [`Motorista: ${driverOf(j)}`, forecastLine(j, now)!, progressLine(j), dueLine(j, now)], f.lateByMs);
  }
  // Motoristas sem trabalho em andamento, com o tempo livre quando os dados permitem.
  if (i.facts.unassigned && i.members) for (const uid of i.facts.unassigned) {
    const own = i.jobs.filter(j => String(j.driverId) === uid);
    const lastEnd = Math.max(0, ...own.map(j => toMs(j.completedAt) ?? toMs(j.cancelledAt) ?? 0));
    const joined = toMs(i.members.find(m => String(m.userId || m.id) === uid)?.joinedAt);
    const freeSince = lastEnd > 0 ? lastEnd : null;
    push({ id: `unassigned|${uid}`, kind: 'unassigned', category: 'stalled', entityId: uid, severity: 1, tag: 'Sem trabalho', title: i.name(uid),
      lines: [freeSince != null ? `Livre há ${formatSpan(now - freeSince)} (último trabalho encerrado ${when(freeSince, now)})` : 'Nenhum trabalho em andamento',
        ...(freeSince == null && joined != null ? [`Na empresa desde ${dayClock(joined).slice(0, 5)}`] : [])],
      action: { path: '/admin/assign', state: { preselectedDriverId: uid } }, sinceMs: freeSince != null ? now - freeSince : null });
  }
  if (i.facts.candidates && i.candidates) for (const id of i.facts.candidates) {
    const c = i.candidates.find(x => String(x.id) === id); if (!c) continue;
    const at = toMs(c.createdAt) ?? toMs(c.submittedAt);
    push({ id: `candidate|${id}`, kind: 'candidate', category: 'hr', entityId: id, severity: 1, tag: 'Candidatura', title: String(c.fullName || c.name || 'Candidato'),
      lines: [at != null ? `Aguardando análise há ${formatSpan(now - at)}` : 'Aguardando análise'],
      action: { path: '/admin/fleet', state: { activeTab: 'hr' } }, sinceMs: at != null ? now - at : null });
  }
  if (i.facts.proposals && i.partnerships) for (const id of i.facts.proposals) {
    const p = i.partnerships.find(x => String(x.id) === id); if (!p) continue;
    const at = Number(p.createdAtMs) || toMs(p.createdAt);
    push({ id: `proposal|${id}`, kind: 'proposal', category: 'payments', entityId: id, severity: 2, tag: 'Proposta de parceria', title: String(p.operationName || 'Operação'),
      lines: [`${String(p.contractorName || 'Empresa')} aguarda sua resposta`, ...(Number(p.totalTrips) > 0 ? [`${Number(p.totalTrips)} viagens`] : []), ...(at ? [`Enviada há ${formatSpan(now - at)}`] : [])],
      action: { path: '/admin/parcerias', state: { openId: id } }, sinceMs: at ? now - at : null });
  }
  if (i.facts.payable) for (const id of i.facts.payable) {
    const p = i.partnerships?.find(x => String(x.id) === id), r = i.payments?.find(x => String(x.id) === id);
    if (p) { const cents = Number(p.settlement?.finalCents) || 0;
      push({ id: `payment|${id}`, kind: 'payment', category: 'payments', entityId: id, severity: 2, tag: 'Pagamento pendente', title: String(p.operationName || 'Parceria'),
        lines: [`Pagar a ${String(p.executorName || 'empresa parceira')}`, ...(cents > 0 ? [brl(cents)] : [])], action: { path: '/admin/parcerias', state: { openId: id } }, sinceMs: null }); }
    else if (r) { const cents = Number(r.amountCents) || 0, at = Number(r.payrollAtMs) || toMs(r.createdAt);
      push({ id: `payment|${id}`, kind: 'payment', category: 'payments', entityId: id, severity: 2, tag: 'Pagamento pendente', title: String(r.driverName || i.name(String(r.driverId || '')) || 'Motorista'),
        lines: [...(cents > 0 ? [brl(cents)] : []), ...(at ? [`Pendente desde ${when(at, now)}`] : [])], action: { path: '/admin/parcerias', state: { tab: 'carteira' } }, sinceMs: at ? now - at : null }); }
  }
  cards.sort((a, b) => urgencyOf(b, now) - urgencyOf(a, now) || a.id.localeCompare(b.id));
  return { cards, snoozed };
}

export type DriverInput = {
  now: number; jobs: Row[]; synchronized: boolean; pendingSync: (jobId: string) => number;
  lastProgress: (job: Row) => ProgressStamp | null; isStalled: (jobId: string) => boolean;
  isSnoozed: (category: VoiceCategory, entityId: string) => boolean;
};
/** Cartão do trabalho do motorista: o que falta, quanto tempo, ritmo e previsão. */
export function buildDriverCards(i: DriverInput): { cards: SituationCard[]; snoozed: SnoozedItem[] } {
  const now = i.now, cards: SituationCard[] = [], snoozed: SnoozedItem[] = [];
  for (const j of i.jobs.filter(x => isRunning(x.status) && x.status !== 'pending')) {
    const id = String(j.id), p = progressPercentOf(j), { dueMs } = workTiming(j), last = i.lastProgress(j), f = forecastOf(j, now);
    const overdue = isOverdueWork(j, now), ready = isReadyWork(j), stalled = i.synchronized && i.isStalled(id) && i.pendingSync(id) === 0;
    const risk = !overdue && f?.lateByMs != null && f.lateByMs > 0;
    const kind = overdue ? 'overdue' : stalled ? 'stalled' : ready ? 'ready' : risk ? 'risk' : 'my_work';
    const category: VoiceCategory | null = overdue || ready ? 'deadline' : stalled ? 'stalled' : null;
    const tag = overdue ? 'Vencido' : stalled ? 'Sem avanço' : ready ? 'Meta atingida' : risk ? 'Risco de atrasar' : 'Em andamento';
    const lines = [progressLine(j), dueLine(j, now), ...(ready ? ['Falta finalizar o trabalho'] : []),
      ...(stalled ? [stalledLine(last, now)] : last?.trusted ? [`Último avanço há ${formatSpan(now - last.at)}`] : []), ...(forecastLine(j, now) ? [forecastLine(j, now)!] : []),
      ...(i.pendingSync(id) > 0 ? [`${i.pendingSync(id)} registro(s) ainda não enviados deste aparelho`] : []), ...(!i.synchronized ? ['Sem conexão: dados podem estar desatualizados'] : [])];
    const card: SituationCard = { id: `${kind}|${id}`, kind, category, entityId: id, severity: overdue || stalled ? 3 : risk || ready ? 2 : 1, tag, title: workName(j), lines, action: { path: CURRENT_WORK_PATH }, sinceMs: stalled && last != null ? now - last.at : overdue && dueMs != null ? now - dueMs : null };
    if (category && i.isSnoozed(category, id)) { snoozed.push({ category, entityId: id, until: 0, label: `${tag}: ${workName(j)}`, card }); continue; }
    cards.push(card);
  }
  cards.sort((a, b) => b.severity - a.severity || (b.sinceMs ?? -1) - (a.sinceMs ?? -1));
  return { cards, snoozed };
}

export type Digest = {
  label: string; periodLabel: string; completed: number; onTime: number; late: number; noDeadline: number;
  activeNow: number; overdueNow: number; stalledNow: number; mostStalled: { name: string; span: string }[]; note: string;
};
/** Resumo do dia/semana do empresário: só trabalhos já carregados no app (não é um relatório histórico). */
export function buildDigest(input: { jobs: Row[]; now: number; period: 'day' | 'week'; name: (userId: string) => string; overdueIds: string[]; stalledIds: string[]; lastProgressAt: (jobId: string) => number | null }): Digest {
  const { jobs, now, period } = input;
  const start = period === 'day' ? new Date(new Date(now).setHours(0, 0, 0, 0)).getTime() : now - 7 * DAY;
  const done = jobs.filter(j => j.status === 'completed' && (toMs(j.completedAt) ?? 0) >= start && (toMs(j.completedAt) ?? 0) <= now);
  let onTime = 0, late = 0, noDeadline = 0;
  for (const j of done) { const r = completedOnTimeOf(j); if (r === true) onTime++; else if (r === false) late++; else noDeadline++; }
  const stalled = input.stalledIds.map(id => ({ job: jobs.find(j => String(j.id) === id), last: input.lastProgressAt(id) }))
    .filter((x): x is { job: Row; last: number } => Boolean(x.job) && x.last != null).sort((a, b) => a.last - b.last).slice(0, 3);
  return { label: period === 'day' ? 'Hoje' : 'Últimos 7 dias', periodLabel: period === 'day' ? `desde 00:00 de hoje` : 'últimos 7 dias', completed: done.length, onTime, late, noDeadline,
    activeNow: jobs.filter(j => isRunning(j.status) && j.status !== 'pending').length, overdueNow: input.overdueIds.length, stalledNow: input.stalledIds.length,
    mostStalled: stalled.map(x => ({ name: input.name(String(x.job.driverId)), span: formatSpan(now - x.last) })),
    note: 'Considera só os trabalhos já carregados neste aparelho.' };
}
