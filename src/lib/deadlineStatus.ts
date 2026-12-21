/**
 * 1.0.712 — situação de prazo de uma operação, igual na Carteira (operações pagas por viagem) e em Parcerias:
 * aguardando, dentro do prazo, vencida, concluída no prazo ou concluída fora do prazo. Só leitura dos campos que o
 * servidor já grava (prazo, conclusão, atraso); nada é recalculado nem gravado.
 */
export type DeadlineStatus = "waiting" | "on_time" | "overdue" | "done_on_time" | "done_late";

export const DEADLINE_LABEL: Record<DeadlineStatus, string> = {
  waiting: "Aguardando", on_time: "Dentro do prazo", overdue: "Vencida", done_on_time: "Concluída no prazo", done_late: "Concluída fora do prazo",
};
/** Tons das pílulas já existentes (.b2p-pill[data-tone]). */
export const DEADLINE_TONE: Record<DeadlineStatus, "good" | "warn" | "late" | "muted"> = {
  waiting: "warn", on_time: "good", overdue: "late", done_on_time: "good", done_late: "late",
};

export function deadlineStatus(input: { waiting?: boolean; done: boolean; deadlineMs: number; finishedAtMs?: number; late?: boolean }, now: number): DeadlineStatus {
  if (input.waiting) return "waiting";
  const deadline = Number(input.deadlineMs) || 0;
  if (input.done) {
    const late = typeof input.late === "boolean" ? input.late : deadline > 0 && (Number(input.finishedAtMs) || 0) > deadline;
    return late ? "done_late" : "done_on_time";
  }
  return deadline > 0 && now > deadline ? "overdue" : "on_time";
}
