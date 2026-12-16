/**
 * Formatadores Intl reaproveitados. Criar um Intl.DateTimeFormat/NumberFormat custa bem mais que formatar;
 * em listas (Atividade, Resultados, Ranking) isso acontecia uma vez por linha a cada renderização.
 */
const dateFormats = new Map<string, Intl.DateTimeFormat>();
const numberFormats = new Map<string, Intl.NumberFormat>();

export function cachedDateTimeFormat(locale: string, options: Intl.DateTimeFormatOptions = {}): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let format = dateFormats.get(key);
  if (!format) { format = new Intl.DateTimeFormat(locale, options); dateFormats.set(key, format); }
  return format;
}

export function cachedNumberFormat(locale: string, options: Intl.NumberFormatOptions = {}): Intl.NumberFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let format = numberFormats.get(key);
  if (!format) { format = new Intl.NumberFormat(locale, options); numberFormats.set(key, format); }
  return format;
}
