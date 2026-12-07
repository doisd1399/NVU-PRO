/** Data e hora digitadas valem no horário de Brasília (o mesmo que o app mostra). */
export const brtToMs = (value: string): number => value ? Date.parse(`${value}:00-03:00`) : NaN;
export const msToBrtInput = (ms: number): string => ms ? new Date(ms - 3 * 3_600_000).toISOString().slice(0, 16) : "";
