/**
 * Atividade em andamento do app (gravar, excluir, confirmar, enviar…): quantas ações estão esperando o servidor.
 * Alimenta o ícone discreto de "carregando". Nunca altera o resultado de quem chamou: só observa a promessa.
 *
 * Regras de segurança: uma ação que não termina (sem rede, servidor parado) deixa de contar depois de MAX_ACTIVITY_MS,
 * para o ícone nunca ficar preso; sem rede nem começa a contar (a ação fica na fila local e o app já mostra isso).
 */
export const MAX_ACTIVITY_MS = 25_000;

type Listener = () => void;
const running = new Map<number, ReturnType<typeof setTimeout>>();
const listeners = new Set<Listener>();
let serial = 0;
let snapshot = false;

const publish = () => {
  const next = running.size > 0;
  if (next === snapshot) return;
  snapshot = next;
  listeners.forEach(listener => { try { listener(); } catch { /* um observador nunca derruba a ação */ } });
};

/** Começa a contar uma ação. Devolve a função que a encerra (pode ser chamada mais de uma vez). */
export function beginActivity(): () => void {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return () => undefined;
  const id = ++serial;
  running.set(id, setTimeout(() => end(), MAX_ACTIVITY_MS));
  const end = () => {
    const timer = running.get(id);
    if (timer === undefined) return;
    clearTimeout(timer);
    running.delete(id);
    publish();
  };
  publish();
  return end;
}

/** Observa uma promessa (ou o que for "thenable", como a tarefa de envio do Storage) sem mudar o que ela devolve. */
export function trackActivity<T extends PromiseLike<unknown>>(work: T): T {
  const end = beginActivity();
  try { Promise.resolve(work).then(end, end); } catch { end(); }
  return work;
}

export const activityStore = {
  subscribe(listener: Listener): () => void { listeners.add(listener); return () => { listeners.delete(listener); }; },
  getSnapshot: (): boolean => snapshot,
  getServerSnapshot: (): boolean => false,
  /** Só para testes. */
  count: (): number => running.size,
  reset(): void { running.forEach(timer => clearTimeout(timer)); running.clear(); publish(); },
};

/**
 * Quando mostrar o ícone: só se a espera passar de `showDelayMs` (ações rápidas não piscam) e, uma vez visível, fica ao
 * menos `minVisibleMs` (não pisca ao terminar). Lógica pura, com relógio injetável, para teste.
 */
export function createBusyVisibility(
  onChange: (visible: boolean) => void,
  { showDelayMs = 220, minVisibleMs = 520 }: { showDelayMs?: number; minVisibleMs?: number } = {},
  clock: { now: () => number; set: (fn: () => void, ms: number) => unknown; clear: (id: unknown) => void } = { now: () => Date.now(), set: (fn, ms) => setTimeout(fn, ms), clear: id => clearTimeout(id as ReturnType<typeof setTimeout>) },
) {
  let visible = false, shownAt = 0, timer: unknown = null;
  const clear = () => { if (timer !== null) { clock.clear(timer); timer = null; } };
  return {
    busy(isBusy: boolean) {
      clear();
      if (isBusy) {
        if (visible) return;
        timer = clock.set(() => { timer = null; visible = true; shownAt = clock.now(); onChange(true); }, showDelayMs);
      } else if (visible) {
        const left = Math.max(0, minVisibleMs - (clock.now() - shownAt));
        timer = clock.set(() => { timer = null; visible = false; onChange(false); }, left);
      }
    },
    dispose: clear,
  };
}
