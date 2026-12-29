/**
 * Moeda usada para ordenar o Ranking por ganhos (lógica pura, compartilhada pelo app e pelo servidor).
 *
 * O Ranking é sempre por ganhos; viagens só desempatam. Uma viagem sem valor ou sem moeda reconhecida não soma ganhos para o
 * participante dela, mas não muda o critério da lista inteira. Moedas diferentes nunca são somadas: vale a principal do período
 * (a de mais viagens; empate: maior valor, depois código).
 */
export function pickRankingCurrency(groups: Iterable<{ currency: string; trips: number; value: number }>): string | undefined {
  const totals = new Map<string, { trips: number; value: number }>();
  for (const { currency, trips, value } of groups) {
    if (!currency) continue;
    const total = totals.get(currency) || { trips: 0, value: 0 };
    total.trips += Number.isFinite(trips) ? trips : 0;
    total.value += Number.isFinite(value) ? value : 0;
    totals.set(currency, total);
  }
  return [...totals.entries()].sort(([leftCode, left], [rightCode, right]) =>
    right.trips - left.trips || right.value - left.value || leftCode.localeCompare(rightCode))[0]?.[0];
}
