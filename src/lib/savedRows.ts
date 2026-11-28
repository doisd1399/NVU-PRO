import { pageCacheKey, readPageSnapshot, writePageSnapshot } from "./pageReadCache";

/**
 * Última lista confirmada pelo servidor para uma assinatura do Firestore (carteira, ofertas, parcerias, chat…).
 *
 * O Firestore deste app usa cache só em memória (de propósito: o cache em disco estourava a cota). Com isso, abrir uma tela
 * sem internet — ou com internet lenta — devolvia uma lista VAZIA marcada como "do cache", e a tela mostrava "nenhum registro"
 * como se fosse verdade. Aqui a última lista confirmada fica guardada por pessoa:
 *  - ao abrir, a tela já recebe a última lista conhecida (nada de tela vazia piscando);
 *  - resposta do servidor sempre vence e é guardada (lista vazia confirmada também: o que sumiu, sumiu);
 *  - resposta VAZIA vinda só do cache (sem rede) nunca apaga a última lista conhecida.
 */
export type SavedRows<T> = {
  /** Entrega o resultado de um snapshot. `fromCache` = snapshot.metadata.fromCache. */
  accept(value: T, fromCache: boolean): void;
};

const isBlank = (value: unknown): boolean => value == null || (Array.isArray(value) && value.length === 0);

export function openSavedRows<T>(viewerId: string | null | undefined, kind: string, scope: string, emit: (value: T) => void, isEmpty: (value: T) => boolean = isBlank): SavedRows<T> {
  const key = viewerId ? pageCacheKey(viewerId, kind, scope) : "";
  const saved = key ? readPageSnapshot<T>(key) : null;
  let confirmed = false;
  if (saved && !isEmpty(saved.value)) emit(saved.value);
  return {
    accept(value, fromCache) {
      if (!fromCache) {
        confirmed = true;
        if (key) writePageSnapshot(key, value);
        emit(value);
        return;
      }
      // Resposta do cache: só vale quando traz dados e o servidor ainda não respondeu nesta assinatura.
      if (confirmed) return;
      if (isEmpty(value) && saved && !isEmpty(saved.value)) return;
      emit(value);
    },
  };
}
