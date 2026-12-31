const DAY_MS = 86_400_000;

/**
 * Prazo em dias, como foi combinado. O início e o vencimento são gravados em momentos com segundos de diferença: 6 dias e
 * 3 segundos continuam sendo 6 dias, não 7. Um prazo com menos de um dia conta como 1.
 */
export const deadlineDays = (start: number, due: number): number => due > start ? Math.max(1, Math.round((due - start) / DAY_MS)) : 0;
export const daysText = (days: number) => `${days} dia${days === 1 ? "" : "s"}`;
