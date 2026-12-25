/**
 * B163: aviso, dentro do app, de que uma viagem foi alterada ou excluída por este aparelho (o mesmo momento do evento
 * "viagem atualizada"). O histórico da empresa usa o aviso para reler na hora o mês fechado que contém a viagem (a
 * escuta desses meses fica fechada depois da primeira leitura). Sem dependências: pode ser importado de qualquer lugar.
 */
type LocalTripChangeListener = (tripIds: string[]) => void;
const listeners = new Set<LocalTripChangeListener>();

export function onLocalTripChange(listener: LocalTripChangeListener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function noteLocalTripChange(...candidates: unknown[]): void {
  if (!listeners.size) return;
  const ids = [...new Set(candidates.map((value) => String(value ?? "").trim()).filter(Boolean))];
  if (!ids.length) return;
  listeners.forEach((listener) => {
    try { listener(ids); } catch { /* um leitor com problema não impede os outros */ }
  });
}
