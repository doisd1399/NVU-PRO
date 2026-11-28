/**
 * Ações de um cartão da "Situação agora": o botão principal depende do TIPO do cartão e do contexto (trabalho próprio não tem a quem
 * cobrar; depois de duas cobranças sem avanço sugere reatribuir), e o adiamento tem sentido por tipo ("até avançar" nos trabalhos).
 * Funções puras: a tela só desenha o que for devolvido aqui.
 */
import type { SituationCard } from './situation';

export type CardButtonId = 'nudge' | 'open' | 'reassign' | 'designate' | 'analyze' | 'respond' | 'pay';
export type CardButton = { id: CardButtonId; label: string; primary: boolean };
/** `progress` = volta quando o progresso confirmado do trabalho muda (com limite máximo); `time` = volta depois do tempo. */
export type CardSnooze = { mode: 'progress' | 'time'; label: string; ms: number };
export type CardActionSet = { buttons: CardButton[]; snooze: CardSnooze | null };

const MIN = 60_000, HOUR = 60 * MIN;

export function cardActionsOf(card: SituationCard, viewer: 'admin' | 'driver'): CardActionSet {
  const open = (label: string, primary = false): CardButton => ({ id: 'open', label, primary });
  const category = card.category;
  const jobProblem = card.kind === 'overdue' || card.kind === 'stalled' || card.kind === 'short' || card.kind === 'risk';
  let buttons: CardButton[] = [], snooze: CardSnooze | null = null;
  if (viewer === 'driver') {
    buttons = [open(card.kind === 'ready' ? 'Finalizar trabalho' : card.kind === 'ranking' ? 'Ver ranking' : 'Abrir trabalho', true)];
    snooze = category ? (jobProblem || card.kind === 'my_work' ? { mode: 'progress', label: 'Até avançar', ms: 6 * HOUR } : { mode: 'time', label: 'Daqui 30 min', ms: 30 * MIN }) : null;
    return { buttons, snooze };
  }
  switch (card.kind) {
    case 'overdue': case 'stalled': case 'short': case 'risk': {
      if (card.own || !card.nudge) buttons = [open('Abrir trabalho', true)];
      else {
        const again = Boolean(card.nudged);
        buttons = card.reassignSuggested
          ? [{ id: 'reassign', label: 'Reatribuir trabalho', primary: true }, { id: 'nudge', label: 'Cobrar de novo', primary: false }, open('Ver trabalho')]
          : [{ id: 'nudge', label: again ? 'Cobrar de novo' : 'Cobrar', primary: true }, open('Ver trabalho')];
      }
      snooze = { mode: 'progress', label: 'Até avançar', ms: 6 * HOUR };
      break;
    }
    case 'ready': buttons = [open(card.own ? 'Abrir trabalho' : 'Ver trabalho', true)]; snooze = { mode: 'time', label: 'Daqui 30 min', ms: 30 * MIN }; break;
    case 'unassigned': buttons = [{ id: 'designate', label: 'Designar trabalho', primary: true }]; snooze = { mode: 'time', label: 'Daqui 4 h', ms: 4 * HOUR }; break;
    case 'candidate': buttons = [{ id: 'analyze', label: 'Analisar candidatura', primary: true }]; snooze = { mode: 'time', label: 'Daqui 2 h', ms: 2 * HOUR }; break;
    case 'proposal': buttons = [{ id: 'respond', label: 'Responder proposta', primary: true }]; snooze = { mode: 'time', label: 'Daqui 2 h', ms: 2 * HOUR }; break;
    case 'payment': buttons = [{ id: 'pay', label: 'Pagar', primary: true }]; snooze = { mode: 'time', label: 'Daqui 2 h', ms: 2 * HOUR }; break;
    case 'ranking': buttons = [open('Ver ranking', true)]; break;
    default: buttons = [open('Abrir', true)]; snooze = category ? { mode: 'time', label: 'Daqui 1 h', ms: HOUR } : null;
  }
  return { buttons, snooze: category ? snooze : null };
}

/** Texto curto de "Cobrado há …": só aparece com cobrança registrada. */
export function nudgeLine(card: SituationCard, now: number, span: (ms: number) => string): string | null {
  const n = card.nudged; if (!n) return null;
  const when = `há ${span(Math.max(0, now - n.at))}`, times = n.count > 1 ? ` (${n.count} vezes)` : '';
  return n.progressedSince ? `Cobrado ${when}${times} · o trabalho avançou depois` : `Cobrado ${when}${times} · sem avanço desde então`;
}

/** Cartões de uma mesma situação que podem ser cobrados de uma vez (3 ou mais, sem trabalho próprio). */
export function batchGroups(cards: readonly SituationCard[], min = 3): { kind: SituationCard['kind']; label: string; cards: SituationCard[] }[] {
  const labels: Partial<Record<SituationCard['kind'], string>> = { overdue: 'trabalhos vencidos', stalled: 'trabalhos sem avanço', short: 'trabalhos com prazo curto', risk: 'trabalhos com risco de atrasar' };
  const groups = new Map<SituationCard['kind'], SituationCard[]>();
  for (const card of cards) if (card.nudge && !card.own && labels[card.kind]) groups.set(card.kind, [...(groups.get(card.kind) ?? []), card]);
  return [...groups].filter(([, list]) => list.length >= min).map(([kind, list]) => ({ kind, label: `${list.length} ${labels[kind]}`, cards: list }));
}
