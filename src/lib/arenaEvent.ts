/**
 * Arena NVU — formulário de evento do Painel Sênior: data de início + horário + duração (o fim é calculado) e cartaz.
 * Tudo vale no horário de Brasília (UTC−3), o mesmo que o app mostra. O servidor confere de novo (início ≥ 1 h à frente para publicar, duração de 1 h a 30 dias).
 */
export const DURATION_PRESETS: { minutes: number; label: string }[] = [
  { minutes: 60, label: "1 hora" }, { minutes: 120, label: "2 horas" }, { minutes: 180, label: "3 horas" }, { minutes: 360, label: "6 horas" }, { minutes: 720, label: "12 horas" },
  { minutes: 1440, label: "24 horas" }, { minutes: 2880, label: "2 dias" }, { minutes: 4320, label: "3 dias" }, { minutes: 10080, label: "7 dias" },
];
export const MIN_DURATION_MINUTES = 60, MAX_DURATION_MINUTES = 30 * 24 * 60;
export const POSTER_MAX_SOURCE_BYTES = 15 * 1024 * 1024;

const BRT_MS = 3 * 3_600_000;
/** "2026-12-12" + "19:30" → instante (ms) em Brasília; NaN se faltar ou estiver inválido. */
export function startsAtOf(date: string, time: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return NaN;
  const ms = Date.parse(`${date}T${time}:00-03:00`);
  return Number.isFinite(ms) ? ms : NaN;
}
export const dateInputOf = (ms: number): string => ms ? new Date(ms - BRT_MS).toISOString().slice(0, 10) : "";
export const timeInputOf = (ms: number): string => ms ? new Date(ms - BRT_MS).toISOString().slice(11, 16) : "";
/** Duração do evento já gravado, em minutos (arredondada). */
export const durationOf = (startsAtMs: number, endsAtMs: number): number => startsAtMs && endsAtMs > startsAtMs ? Math.round((endsAtMs - startsAtMs) / 60_000) : 0;
export const endsAtOf = (startsAtMs: number, minutes: number): number => startsAtMs + Math.round(minutes) * 60_000;
/** Algo que o formulário recusa antes de enviar (o servidor também confere). Vazio = ok. */
export function eventFormProblem(f: { title: string; startsAtMs: number; durationMinutes: number; nowMs: number; publish: boolean }): string {
  if (f.title.trim().length < 3) return "Dê um título ao evento.";
  if (!Number.isFinite(f.startsAtMs)) return "Informe a data e o horário de início.";
  if (!Number.isFinite(f.durationMinutes) || f.durationMinutes < MIN_DURATION_MINUTES || f.durationMinutes > MAX_DURATION_MINUTES) return "A duração deve ficar entre 1 hora e 30 dias.";
  if (f.startsAtMs < f.nowMs + 10 * 60_000) return "O início precisa ser pelo menos 10 minutos depois de agora.";
  if (f.publish && f.startsAtMs < f.nowMs + 60 * 60_000) return "Para publicar, o início precisa estar pelo menos 1 hora à frente.";
  return "";
}
/** O arquivo escolhido para o cartaz serve? (o app ainda reduz e comprime antes de enviar) */
export function posterFileProblem(file: { type: string; size: number } | null | undefined): string {
  if (!file) return "";
  if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) return "Use uma imagem JPG, PNG ou WebP.";
  if (file.size > POSTER_MAX_SOURCE_BYTES) return "A imagem é grande demais (máximo 15 MB).";
  return "";
}
