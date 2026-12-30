/**
 * Dicas para a empresa e para o motorista: sugestões com utilidade real, calculadas SÓ com dados oficiais já carregados (nada de
 * previsão inventada nem IA generativa). Duas famílias:
 *  - de dados: nascem de uma situação comprovada (ritmo necessário × ritmo real, prazos que se repetem, aviso adiado que segue vencido…);
 *  - de recurso: ensinam algo do próprio assistente que a pessoa pode não conhecer (aparecem só quando não há dica de dados).
 * Uma dica nunca repete um alerta (os alertas ficam em "O que precisa de mim?"): ela explica, orienta ou dá o contexto.
 */
import { CURRENT_WORK_PATH } from '../driverWork';
import { completedOnTimeOf, countOf, plural, toMs, tripsOf, workTiming, isOpenWork, isOverdueWork, type Row } from './appFacts';
import type { ActionRef, BriefInput } from './briefing';
import { formatPace, historicPaceMs, paceNeededMs, paceObservedMs } from './pace';
import { formatSpan } from './situation';

export type TipTone = 'info' | 'attention' | 'good';
export type Tip = {
  id: string; role: 'admin' | 'driver'; kind: 'data' | 'feature'; tone: TipTone; title: string; body: string;
  /** Dados que sustentam a dica (mostrados ao expandir). */ evidence: string[];
  action: { label: string; ref: ActionRef } | null;
  /** Dica de recurso some para sempre ao dispensar; a de dados volta depois do intervalo (a situação pode ter mudado). */ permanent: boolean;
};
const DAY = 86_400_000, MONTH = 30 * DAY;
/** Depois de dispensada, uma dica de dados só volta após este tempo. */
export const TIP_COOLDOWN_MS = 12 * 3_600_000;
const workName = (j: Row) => String(j.contractName || j.contractNameSnapshot || j.contractSnapshot?.name || j.name || `Trabalho ${String(j.id).slice(0, 6)}`);
const TONE_ORDER: Record<TipTone, number> = { attention: 0, info: 1, good: 2 };

function adminTips(i: BriefInput): Tip[] {
  const out: Tip[] = [], tip = (t: Omit<Tip, 'role' | 'permanent'> & { permanent?: boolean }) => out.push({ role: 'admin', permanent: t.kind === 'feature', ...t });
  const recent = i.jobs.filter(j => j.status === 'completed' && (toMs(j.completedAt) ?? 0) >= i.now - MONTH && completedOnTimeOf(j) != null);
  const late = recent.filter(j => completedOnTimeOf(j) === false);
  if (recent.length >= 4 && late.length / recent.length >= 0.4) tip({ id: 'late-rate', kind: 'data', tone: 'attention', title: 'Os prazos estão apertados',
    body: `${late.length} de ${recent.length} trabalhos concluídos nos últimos 30 dias terminaram fora do prazo. Vale conferir se o prazo ou o número de viagens dos contratos está realista.`,
    evidence: late.slice(0, 3).map(workName), action: { label: 'Ver trabalhos', ref: { path: '/admin/trabalhos-ativos' } } });
  // Ritmo que o prazo exige × ritmo habitual dos trabalhos já concluídos da empresa.
  const habit = historicPaceMs(i.jobs, 3);
  if (habit != null) {
    const tight = i.jobs.filter(j => isOpenWork(j) && !isOverdueWork(j, i.now)).map(j => ({ j, need: paceNeededMs(j, i.now) })).filter((x): x is { j: Row; need: number } => x.need != null && x.need < habit * 0.6)
      .sort((a, b) => a.need / habit - b.need / habit)[0];
    if (tight) tip({ id: `pace-gap|${tight.j.id}`, kind: 'data', tone: 'attention', title: `${workName(tight.j)} pede um ritmo acima do habitual`,
      body: `Para cumprir o prazo, cada viagem precisa levar até ${formatSpan(tight.need)}; nos trabalhos concluídos a média foi ${formatSpan(habit)}. Considere reforçar o trabalho ou prorrogar o prazo com antecedência.`,
      evidence: [`Necessário: ${formatPace(tight.need)}`, `Média da empresa: ${formatPace(habit)}`], action: { label: `Ver ${workName(tight.j)}`, ref: { path: '/admin/trabalhos-ativos', state: { filterIds: [String(tight.j.id)] } } } });
  }
  // Aviso adiado que a situação desmentiu.
  const ignored = i.situation.status === 'ok' ? i.situation.snoozed.map(s => s.card).filter((c): c is NonNullable<typeof c> => Boolean(c) && (c!.kind === 'overdue' || c!.kind === 'stalled') && (c!.sinceMs ?? 0) >= DAY).sort((a, b) => (b.sinceMs ?? 0) - (a.sinceMs ?? 0))[0] : undefined;
  if (ignored) tip({ id: `snoozed-persists|${ignored.entityId}`, kind: 'data', tone: 'attention', title: 'Um aviso adiado continua sem solução',
    body: `${ignored.title} segue ${ignored.kind === 'overdue' ? 'com o prazo vencido' : 'sem novos registros'} há ${formatSpan(ignored.sinceMs ?? 0)}. Cobrar o motorista ou reatribuir o trabalho evita que ele fique parado.`,
    evidence: [`Aviso adiado por você`, `Situação atual: ${ignored.tag}`], action: { label: `Revisar ${ignored.title}`, ref: ignored.action } });
  // Equipe ociosa.
  const members = (i.members ?? []).filter(m => (m.status === 'active' || !m.status) && (m.role === 'driver' || (Array.isArray(m.roles) && m.roles.includes('driver')) || m.role === undefined));
  if (i.members && members.length >= 3) {
    const busy = new Set(i.jobs.filter(isOpenWork).map(j => String(j.driverId))), free = members.filter(m => !busy.has(String(m.userId || m.id)));
    if (free.length >= 1 && (members.length - free.length) / members.length < 0.4) tip({ id: 'low-utilization', kind: 'data', tone: 'info', title: 'Boa parte da equipe está livre',
      body: `Só ${members.length - free.length} de ${members.length} motoristas estão em operação. Veja se há contratos para designar enquanto eles estão disponíveis.`,
      evidence: [`${countOf(free.length, 'motorista livre', 'motoristas livres')}`], action: { label: 'Designar trabalho', ref: { path: '/admin/assign' } } });
  }
  // Dicas de recurso (só depois das de dados).
  tip({ id: 'feature-snooze', kind: 'feature', tone: 'info', title: 'Adie um aviso sem perdê-lo', body: 'Na Situação detalhada, "Até avançar" esconde o aviso de um trabalho e ele volta sozinho quando o progresso mudar. O resumo continua contando o que está adiado.', evidence: [], action: null });
  tip({ id: 'feature-nudge', kind: 'feature', tone: 'info', title: 'Cobrar com um toque', body: 'Na Situação detalhada, o botão Cobrar abre uma mensagem já escrita para o motorista, que você pode editar antes de enviar pelo chat.', evidence: [], action: null });
  tip({ id: 'feature-quiet', kind: 'feature', tone: 'info', title: 'Silêncio à noite', body: 'Em Preferências, o Horário de silêncio deixa o assistente falar só o essencial fora do expediente. Os avisos continuam na tela.', evidence: [], action: null });
  return out;
}

function driverTips(i: BriefInput): Tip[] {
  const out: Tip[] = [], tip = (t: Omit<Tip, 'role' | 'permanent'>) => out.push({ role: 'driver', permanent: t.kind === 'feature', ...t });
  const mine = i.jobs.filter(j => j.driverId === i.uid), running = mine.filter(isOpenWork).sort((a, b) => (toMs(b.startedAt) ?? 0) - (toMs(a.startedAt) ?? 0))[0];
  if (running && running.status !== 'awaiting_completion') {
    const need = paceNeededMs(running, i.now), seen = paceObservedMs(running, i.now), t = tripsOf(running), due = workTiming(running).dueMs;
    if (need != null && t && due != null) {
      const slower = seen != null && seen > need * 1.1;
      tip({ id: `pace|${running.id}`, kind: 'data', tone: slower ? 'attention' : 'info', title: slower ? 'Hora de acelerar um pouco' : 'Ritmo para cumprir o prazo',
        body: `Faltam ${countOf(t.left, 'viagem', 'viagens')} em ${formatSpan(due - i.now)}: cada viagem pode levar até ${formatSpan(need)}.${seen != null ? ` Até agora, cada uma levou ${formatSpan(seen)}.` : ''}`,
        evidence: [`Necessário: ${formatPace(need)}`, ...(seen != null ? [`Seu ritmo: ${formatPace(seen)}`] : [])], action: { label: `Abrir ${workName(running)}`, ref: { path: CURRENT_WORK_PATH } } });
    }
    const pend = i.pendingSync(String(running.id));
    if (pend > 0) tip({ id: `unsent|${running.id}`, kind: 'data', tone: 'attention', title: 'Há registros esperando envio',
      body: `${countOf(pend, 'viagem ainda não foi confirmada', 'viagens ainda não foram confirmadas')} pelo servidor. Mantenha o app aberto com internet para concluir o envio e o progresso aparecer certo para a empresa.`, evidence: [`${pend} ${plural(pend, 'registro', 'registros')} neste aparelho`], action: null });
  }
  const received = mine.filter(j => j.status === 'pending').find(j => workTiming(j).dueMs != null && tripsOf(j));
  if (received) {
    const t = tripsOf(received)!, due = workTiming(received).dueMs as number, span = due - i.now;
    if (span > 0) { const perDay = span >= DAY ? t.total / (span / DAY) : null;
      tip({ id: `plan|${received.id}`, kind: 'data', tone: 'info', title: `Planeje ${workName(received)}`,
        body: perDay != null ? `São ${countOf(t.total, 'viagem', 'viagens')} em ${formatSpan(span)}: cerca de ${Math.ceil(perDay)} por dia. Começar cedo deixa folga para imprevistos.` : `São ${countOf(t.total, 'viagem', 'viagens')} em ${formatSpan(span)}. Começar logo deixa folga para imprevistos.`,
        evidence: [`Prazo em ${formatSpan(span)}`], action: { label: `Conferir ${workName(received)}`, ref: { path: '/driver/profile' } } }); }
  }
  const done = mine.filter(j => j.status === 'completed' && completedOnTimeOf(j) != null && (toMs(j.completedAt) ?? 0) >= i.now - 90 * DAY);
  if (done.length >= 3) { const ok = done.filter(j => completedOnTimeOf(j) === true).length;
    tip({ id: 'on-time-record', kind: 'data', tone: ok / done.length >= 0.8 ? 'good' : 'info', title: 'Seu histórico de prazos',
      body: `${ok} de ${done.length} trabalhos concluídos nos últimos 90 dias ficaram dentro do prazo.${ok < done.length ? ' Começar cedo e acompanhar o ritmo ajuda a reduzir os atrasos.' : ' Continue assim.'}`, evidence: [], action: null }); }
  tip({ id: 'feature-listen', kind: 'feature', tone: 'info', title: 'Ouça em vez de olhar', body: 'Toque em Ouvir para escutar o resumo do trabalho sem precisar olhar a tela. O áudio respeita o volume e o Modo Pro.', evidence: [], action: null });
  tip({ id: 'feature-categories', kind: 'feature', tone: 'info', title: 'Escolha o que ele fala', body: 'Em Preferências você liga ou desliga cada tipo de aviso (prazos, trabalho parado, pagamentos e ranking) e ajusta o volume de cada um.', evidence: [], action: null });
  tip({ id: 'feature-quiet', kind: 'feature', tone: 'info', title: 'Silêncio no descanso', body: 'Defina o Horário de silêncio em Preferências: no período escolhido o assistente só fala o essencial.', evidence: [], action: null });
  return out;
}

/** Dicas aplicáveis agora, na ordem em que devem aparecer (dados antes de recurso; atenção antes de informação). */
export function buildTips(i: BriefInput): Tip[] {
  const all = i.role === 'admin' ? adminTips(i) : driverTips(i);
  return all.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'data' ? -1 : 1) || TONE_ORDER[a.tone] - TONE_ORDER[b.tone]);
}
