import { clock } from "./intelligenceBoard";

/** Início, prazo do cliente e conclusão de um trabalho, em milissegundos. */
export type OperationTiming = { startedMs: number | null; dueMs: number | null; completedMs: number | null; /** o trabalho já foi concluído */ done: boolean };
export type TimingVerdict = { label: string; detail: string; tone: "good" | "warn" | "plain" };

/** Se o trabalho foi (ou está) dentro do prazo do cliente. Sem data confirmada, não afirma nada sobre o prazo. */
export function timingVerdict({ dueMs, completedMs, done }: OperationTiming, now: number): TimingVerdict {
  if (done) {
    if (dueMs == null) return { label: "Concluída", detail: "Sem prazo definido", tone: "good" };
    if (completedMs == null) return { label: "Concluída", detail: "Sem a data da conclusão", tone: "plain" };
    return completedMs <= dueMs ? { label: "Concluída no prazo", detail: `${clock(dueMs - completedMs)} de antecedência`, tone: "good" } : { label: "Concluída fora do prazo", detail: `${clock(completedMs - dueMs)} de atraso`, tone: "warn" };
  }
  if (dueMs == null) return { label: "Em andamento", detail: "Sem prazo definido", tone: "plain" };
  return dueMs > now ? { label: "Dentro do prazo", detail: `Restam ${clock(dueMs - now)}`, tone: "good" } : { label: "Prazo vencido", detail: `Há ${clock(now - dueMs)}`, tone: "warn" };
}
