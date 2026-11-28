/**
 * Ritmo de um trabalho em andamento: quanto tempo cada viagem pode levar para cumprir o prazo × quanto levou até agora.
 * Contas aritméticas sobre dados oficiais já carregados (nada de estimativa inventada): sem prazo futuro, sem meta ou sem viagens
 * confirmadas suficientes, o ritmo é desconhecido (null).
 */
import { toMs, tripsOf, workTiming, type Row } from './appFacts';
import { formatSpan } from './situation';

const MIN = 60_000;
/** Tempo por viagem necessário para terminar no prazo: (prazo − agora) ÷ viagens que faltam. */
export function paceNeededMs(job: Row, now: number): number | null {
  const t = tripsOf(job), { dueMs } = workTiming(job);
  if (!t || t.left <= 0 || dueMs == null || dueMs <= now) return null;
  return (dueMs - now) / t.left;
}
/** Tempo por viagem até agora: (agora − início) ÷ viagens confirmadas (exige 1 viagem e 10 min de trabalho). */
export function paceObservedMs(job: Row, now: number): number | null {
  const t = tripsOf(job), started = toMs(job.startedAt);
  if (!t || t.done < 1 || started == null || now - started < 10 * MIN) return null;
  return (now - started) / t.done;
}
/** "1 viagem a cada 27 min". */
export const formatPace = (ms: number): string => `1 viagem a cada ${formatSpan(ms)}`;
/** Média histórica de tempo por viagem dos trabalhos concluídos (≥ `min` trabalhos com início, fim e meta válidos). */
export function historicPaceMs(jobs: Row[], min = 2): number | null {
  const values: number[] = [];
  for (const j of jobs) {
    if (j.status !== 'completed') continue;
    const t = tripsOf(j), started = toMs(j.startedAt), done = toMs(j.completedAt);
    if (!t || t.done < 1 || started == null || done == null || done <= started) continue;
    values.push((done - started) / t.done);
  }
  return values.length >= min ? values.reduce((a, b) => a + b, 0) / values.length : null;
}
