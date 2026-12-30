/**
 * Diário de acontecimentos do assistente ("O que aconteceu desde a minha última consulta?").
 * Funções puras. Mesma regra no servidor (functions/src/assistantEvents.ts): o teste de paridade garante que os dois lados
 * calculam as MESMAS identidades e horários, então um acontecimento derivado de um registro local e o mesmo acontecimento
 * gravado pelo servidor são um só (união por id).
 *
 * Identidade estável: `${hora de ocorrência com 13 dígitos}_${trabalho}_${tipo}[_${novo prazo}]`. Ordena por tempo, não muda ao
 * repetir a entrega do mesmo evento e deixa chegar fora de ordem sem regredir nada (cada evento é um fato isolado).
 * Horário de ocorrência (quando o fato aconteceu) é diferente do horário de registro (quando foi gravado): só o primeiro entra na id.
 */
import { CURRENT_WORK_PATH } from '../driverWork';
export type Row = Record<string, any>;
export type JournalType = 'work_assigned' | 'work_started' | 'work_completed' | 'work_cancelled' | 'work_declined' | 'work_due_changed';
export type JournalEvent = {
  id: string; type: JournalType; workId: string; companyId: string; driverId: string; actorId: string;
  /** Quando o fato aconteceu. */ at: number; name: string;
  /** Prazo antes/depois (só `work_due_changed`) e prazo vigente + conclusão (só `work_completed`, para falar "no prazo"/"atrasado"). */
  fromDueMs?: number | null; toDueMs?: number | null; dueMs?: number | null; total?: number | null;
  /** Quando o servidor gravou o registro (pode ser bem depois de `at`, se a sincronização atrasou). */ recordedAt?: number | null;
  /** Origem: servidor (registro durável) ou derivado dos registros já carregados. */ source?: 'server' | 'rows';
};

export const JOURNAL_TYPES: readonly JournalType[] = ['work_assigned', 'work_started', 'work_completed', 'work_cancelled', 'work_declined', 'work_due_changed'];
const RUNNING = ['active', 'delayed', 'awaiting_completion'];

export const toMs = (v: any): number | null => {
  if (v == null || v === '') return null;
  try {
    const n = typeof v?.toMillis === 'function' ? v.toMillis() : typeof v?.seconds === 'number' ? v.seconds * 1000 : typeof v === 'number' ? v : Date.parse(String(v));
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch { return null; }
};
const text = (v: unknown) => typeof v === 'string' ? v.trim() : '';
export const dueOf = (job: Row): number | null => toMs(job.dueAt) ?? toMs(job.deadlineDate);
export const driverOf = (job: Row): string => text(job.driverId) || text(job.motoristaId) || text(job.assignedDriverId);
export const companyOf = (job: Row): string => text(job.companyId) || text(job.empresaId);
export const workNameOf = (job: Row): string => text(job.contractName) || text(job.contractNameSnapshot) || text(job.contractSnapshot?.name) || text(job.name) || '';
const pad = (ms: number) => String(Math.max(0, Math.floor(ms))).padStart(13, '0');
export const eventIdOf = (at: number, workId: string, type: JournalType, suffix?: number | string): string => `${pad(at)}_${workId}_${type}${suffix != null && suffix !== '' ? `_${suffix}` : ''}`;
/** Primeira parte da id = hora de ocorrência: permite pedir "tudo depois de X" ordenando pela própria id. */
export const idCursorOf = (sinceMs: number): string => pad(sinceMs);

/** Os acontecimentos que o estado ATUAL de um trabalho implica (cada um com a hora em que de fato ocorreu). */
export function eventsOfRow(workId: string, job: Row): JournalEvent[] {
  if (!workId || !job || job.deleted === true) return [];
  const status = text(job.status), driverId = driverOf(job), companyId = companyOf(job), name = workNameOf(job), dueMs = dueOf(job);
  const base = { workId, companyId, driverId, name, source: 'rows' as const };
  const out: JournalEvent[] = [];
  const assignedAt = toMs(job.assignedAt) ?? toMs(job.createdAt);
  const creator = text(job.assignedBy) || text(job.userId);
  if (assignedAt != null && status !== '') out.push({ ...base, id: eventIdOf(assignedAt, workId, 'work_assigned'), type: 'work_assigned', at: assignedAt, actorId: creator === driverId ? '' : creator, dueMs });
  const startedAt = toMs(job.startedAt);
  if (startedAt != null && (RUNNING.includes(status) || status === 'completed')) out.push({ ...base, id: eventIdOf(startedAt, workId, 'work_started'), type: 'work_started', at: startedAt, actorId: driverId });
  if (status === 'completed') {
    const at = toMs(job.completedAt) ?? toMs(job.finishedAt);
    if (at != null) out.push({ ...base, id: eventIdOf(at, workId, 'work_completed'), type: 'work_completed', at, actorId: driverId, dueMs, total: Number(job.totalDeliveries ?? job.contractSnapshot?.totalDeliveries) || null });
  }
  if (status === 'cancelled') {
    const at = toMs(job.cancelledAt);
    if (at != null) {
      const by = text(job.cancelledBy), declined = by !== '' && by === driverId && startedAt == null;
      const type: JournalType = declined ? 'work_declined' : 'work_cancelled';
      out.push({ ...base, id: eventIdOf(at, workId, type), type, at, actorId: by });
    }
  }
  return out;
}

/**
 * Do que MUDOU entre dois estados: os acontecimentos que o novo estado implica e o anterior não (por id), mais a troca de prazo.
 * `nowMs` é a hora do registro, usada só quando o prazo mudou (não existe carimbo de quando o prazo foi alterado).
 */
export function eventsOfChange(workId: string, before: Row | null | undefined, after: Row | null | undefined, nowMs: number): JournalEvent[] {
  if (!after || after.deleted === true) return [];
  const had = new Set(eventsOfRow(workId, before ?? {}).map(e => e.id));
  const out = eventsOfRow(workId, after).filter(e => !had.has(e.id));
  const d0 = before ? dueOf(before) : null, d1 = dueOf(after), status = text(after.status);
  if (before && d0 != null && d1 != null && Math.abs(d1 - d0) > 60_000 && status !== 'completed' && status !== 'cancelled')
    out.push({ id: eventIdOf(nowMs, workId, 'work_due_changed', d1), type: 'work_due_changed', workId, companyId: companyOf(after), driverId: driverOf(after), actorId: '', at: nowMs, name: workNameOf(after), fromDueMs: d0, toDueMs: d1, dueMs: d1, source: 'server' });
  return out;
}

/** Quem vê o quê: o próprio autor da ação não recebe aviso do que ele mesmo fez; cada papel só vê o que lhe diz respeito. */
export function visibleTo(event: JournalEvent, role: 'admin' | 'driver', uid: string): boolean {
  if (event.actorId && event.actorId === uid && event.type !== 'work_completed') return false;
  if (role === 'driver') {
    if (event.driverId !== uid) return false;
    return event.type === 'work_assigned' || event.type === 'work_cancelled' || event.type === 'work_due_changed' || event.type === 'work_completed' || event.type === 'work_started';
  }
  return event.type === 'work_completed' || event.type === 'work_declined' || event.type === 'work_cancelled' || event.type === 'work_started' || event.type === 'work_due_changed' || event.type === 'work_assigned';
}

/** Junta registros do servidor com os derivados dos dados carregados: mesma id = um só (o do servidor vale). Ordena do mais recente ao mais antigo. */
export function mergeEvents(...lists: JournalEvent[][]): JournalEvent[] {
  const byId = new Map<string, JournalEvent>();
  for (const list of lists) for (const e of list) { const old = byId.get(e.id); if (!old || (e.source === 'server' && old.source !== 'server')) byId.set(e.id, e); }
  return [...byId.values()].sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
}

export const eventsFromRows = (rows: Row[]): JournalEvent[] => rows.flatMap(job => eventsOfRow(text(job.id), job));

/** Texto do fato (apenas dados confirmados) e a frase do catálogo que o descreve, quando existe. */
export type EventText = { fact: string; why: string; resolves: string; cue: string | null };
const fmtDue = (ms: number | null | undefined) => ms ? new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(ms)) : 'sem prazo';
export function describeEvent(e: JournalEvent, role: 'admin' | 'driver', nameOf: (id: string) => string = () => ''): EventText {
  const work = e.name || `Trabalho ${e.workId.slice(0, 6)}`, who = role === 'admin' ? (nameOf(e.driverId) || 'O motorista') : 'Você';
  switch (e.type) {
    case 'work_assigned': return role === 'driver'
      ? { fact: `Você recebeu o trabalho ${work}${e.dueMs ? ` (prazo ${fmtDue(e.dueMs)})` : ''}.`, why: 'Um trabalho novo aguarda o seu início.', resolves: 'Resolve quando você iniciar o trabalho (ou ele for cancelado).', cue: 'ctx_driver_offer' }
      : { fact: `${work} foi designado a ${who}.`, why: 'Acompanhe o início.', resolves: 'Informativo.', cue: null };
    case 'work_started': return role === 'driver'
      ? { fact: `${work} foi iniciado.`, why: 'O prazo passa a contar a partir do início.', resolves: 'Informativo.', cue: 'ctx_driver_started' }
      : { fact: `${who} iniciou ${work}.`, why: 'O trabalho entrou em andamento.', resolves: 'Informativo.', cue: null };
    case 'work_completed': {
      const onTime = e.dueMs != null ? e.at <= e.dueMs : null;
      const cue = role === 'driver' ? (onTime == null ? 'ctx_driver_completed_no_deadline' : onTime ? 'ctx_driver_completed_ontime' : 'ctx_driver_completed_late') : (onTime == null ? null : onTime ? 'ctx_admin_completed_ontime' : 'ctx_admin_completed_late');
      return { fact: `${role === 'driver' ? 'Você concluiu' : `${who} concluiu`} ${work}${onTime == null ? '' : onTime ? ' dentro do prazo' : ' depois do prazo'}.`, why: 'Resultado confirmado pelos registros oficiais.', resolves: 'Informativo: o resultado já está confirmado.', cue };
    }
    case 'work_declined': return { fact: `${who} recusou ${work}.`, why: 'O trabalho voltou a ficar sem responsável.', resolves: 'Resolve quando o trabalho for designado a outro motorista.', cue: role === 'admin' ? 'ctx_admin_work_declined' : null };
    case 'work_cancelled': return role === 'driver'
      ? { fact: `${work} foi cancelado pela empresa.`, why: 'As viagens já registradas continuam guardadas.', resolves: 'Informativo.', cue: 'ctx_driver_cancelled' }
      : { fact: `${work} foi cancelado.`, why: 'O trabalho saiu da lista de andamento.', resolves: 'Informativo.', cue: null };
    case 'work_due_changed': return { fact: `O prazo de ${work} mudou de ${fmtDue(e.fromDueMs)} para ${fmtDue(e.toDueMs)}.`, why: 'O novo prazo vale para os cálculos de atenção.', resolves: 'Informativo: confira o novo prazo no trabalho.', cue: role === 'driver' ? 'ctx_driver_deadline_changed' : null };
  }
}

/** Qual das ações abre o trabalho certo (revalidada ao abrir). */
export const actionOfEvent = (e: JournalEvent, role: 'admin' | 'driver'): { path: string; state?: Record<string, unknown> } =>
  role === 'driver' ? { path: CURRENT_WORK_PATH } : { path: '/admin/trabalhos-ativos', state: { filterIds: [e.workId] } };

/** Os mais antigos que a cobertura não alcança: o diário só garante o que existe desde `coverageSinceMs`. */
export function coverageNote(referenceAt: number | null, coverageSinceMs: number | null, now: number): string | null {
  if (referenceAt == null) return null;
  if (coverageSinceMs == null) return 'O histórico durável ainda não existe para esta empresa: mostro o que os registros atuais comprovam.';
  if (referenceAt < coverageSinceMs) return `O histórico completo começa em ${new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' }).format(new Date(coverageSinceMs))}. Antes disso, mostro só o que os registros atuais comprovam.`;
  return null;
}

export type HappenedResult = { shown: JournalEvent[]; more: number; total: number; firstUse: boolean };
/**
 * Escolhe os acontecimentos a apresentar: os que ocorreram depois da referência, ainda NÃO apresentados, visíveis ao papel.
 * Sem referência (primeiro acesso) não inventa nada. Mostra até `maxItems`; o resto fica acessível (`more`) e NÃO é marcado.
 */
export function selectHappened(input: { events: JournalEvent[]; referenceAt: number | null; presented: Record<string, number>; role: 'admin' | 'driver'; uid: string; maxItems?: number }): HappenedResult {
  const { events, referenceAt, presented, role, uid, maxItems = 3 } = input;
  if (referenceAt == null) return { shown: [], more: 0, total: 0, firstUse: true };
  // Um acontecimento que chegou atrasado (ocorreu antes da referência mas só foi registrado depois) ainda é novidade para quem consultou antes dele existir.
  const pool = events.filter(e => Math.max(e.at, e.recordedAt ?? 0) > referenceAt && !(e.id in presented) && visibleTo(e, role, uid));
  return { shown: pool.slice(0, maxItems), more: Math.max(0, pool.length - maxItems), total: pool.length, firstUse: false };
}
