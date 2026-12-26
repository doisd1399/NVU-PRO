/**
 * Agenda o trabalho que NÃO é da primeira tela para depois que ela aparece.
 *
 * Ao abrir o app, dezenas de escutas do Firestore eram abertas no mesmo instante. As respostas chegavam juntas e o
 * SDK processava tudo em uma única tarefa longa (0,9 s a 2 s em CPU de celular), justamente quando a pessoa tocava
 * na primeira tela. Aqui o trabalho secundário (caixa de conversas, carteira, conquistas, reconciliação de operação,
 * histórico com cópia local) espera a primeira tela ser pintada e um momento ocioso, e é liberado em fila espaçada,
 * para que as respostas cheguem em pedaços menores.
 *
 * Regras:
 *  - nada é descartado: toda tarefa agendada roda (ou é cancelada por quem a agendou);
 *  - existe um teto: mesmo sem marca de primeira tela e sem momento ocioso, a fila é liberada em BOOT_FALLBACK_MS;
 *  - depois da abertura, `afterBootSettled` executa na hora (navegação normal não é atrasada).
 */
export type BootTaskCancel = () => void;

type BootTask = { label: string; run: () => void; cancelled: boolean };

const BOOT_FALLBACK_MS = 3_500;
const IDLE_TIMEOUT_MS = 900;
const TASK_SPACING_MS = 40;

const isTestMode = (() => {
  try {
    return (import.meta as ImportMeta & { env?: { MODE?: string } }).env?.MODE === "test";
  } catch {
    return false;
  }
})();

let settled = typeof window === "undefined" || isTestMode;
let firstScreenAt: number | null = null;
let settledAt: number | null = settled ? 0 : null;
let settleArmed = false;
let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
let draining = false;
const queue: BootTask[] = [];
const ranLabels: Array<{ label: string; at: number }> = [];
const listeners = new Set<(event: "first-screen" | "settled") => void>();

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

function notify(event: "first-screen" | "settled") {
  listeners.forEach((listener) => {
    try { listener(event); } catch { /* medição nunca derruba a abertura */ }
  });
}

function runTask(task: BootTask) {
  if (task.cancelled) return;
  task.cancelled = true;
  ranLabels.push({ label: task.label, at: Math.round(now()) });
  try {
    task.run();
  } catch (error) {
    console.warn(`[NVU boot] tarefa adiada falhou (${task.label}):`, error);
  }
}

function drain() {
  if (draining) return;
  draining = true;
  const step = () => {
    const next = queue.shift();
    if (!next) { draining = false; return; }
    runTask(next);
    if (queue.length) setTimeout(step, TASK_SPACING_MS);
    else draining = false;
  };
  step();
}

/**
 * B172: a partir da primeira tela, a fila do Firestore devolve a vez para a tela a cada 8 ms (scripts/lib/firestoreFastCompare,
 * que lê esta marca). Antes dela não há o que tocar: a abertura segue sem pausas.
 */
function shareFirestoreQueue() {
  (globalThis as { __nvuFirstScreen?: boolean }).__nvuFirstScreen = true;
}

function settle() {
  if (settled) return;
  settled = true;
  shareFirestoreQueue();
  settledAt = now();
  if (fallbackTimer) clearTimeout(fallbackTimer);
  fallbackTimer = null;
  notify("settled");
  drain();
}

function ensureFallback() {
  if (settled || fallbackTimer || typeof window === "undefined") return;
  const elapsed = now();
  fallbackTimer = setTimeout(settle, Math.max(0, BOOT_FALLBACK_MS - elapsed));
}

function settleWhenIdle() {
  if (settled || settleArmed || typeof window === "undefined") return;
  settleArmed = true;
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
  const afterPaint = () => {
    if (typeof idle === "function") idle.call(window, settle, { timeout: IDLE_TIMEOUT_MS });
    else setTimeout(settle, 200);
  };
  // Dois quadros garantem que a primeira tela já foi pintada antes de liberar a fila.
  if (typeof requestAnimationFrame === "function" && !document.hidden) {
    requestAnimationFrame(() => requestAnimationFrame(afterPaint));
  } else {
    afterPaint();
  }
}

/** A primeira tela útil (Painel, Central etc.) foi montada. Chamadas repetidas são ignoradas. */
export function markBootFirstScreen(): void {
  if (firstScreenAt !== null) return;
  firstScreenAt = now();
  shareFirestoreQueue();
  notify("first-screen");
  settleWhenIdle();
}

/**
 * Executa `run` depois da primeira tela (ou na hora, se a abertura já terminou). Devolve o cancelamento: use-o no
 * cleanup do efeito/assinatura para não abrir uma escuta de uma tela que já saiu.
 */
export function afterBootSettled(label: string, run: () => void): BootTaskCancel {
  const task: BootTask = { label, run, cancelled: false };
  if (settled) {
    // Depois da abertura, comportamento idêntico a chamar direto (inclusive erros síncronos sobem para quem chamou).
    run();
    return () => undefined;
  }
  queue.push(task);
  ensureFallback();
  return () => {
    task.cancelled = true;
    const index = queue.indexOf(task);
    if (index >= 0) queue.splice(index, 1);
  };
}

/**
 * Atalho para assinaturas: `start` devolve o cancelamento da escuta. Se a escuta ainda não abriu, cancelar só a tira
 * da fila; se já abriu, encerra a escuta.
 */
export function subscribeAfterBoot(label: string, start: () => () => void): () => void {
  let stop: (() => void) | null = null;
  let closed = false;
  const cancel = afterBootSettled(label, () => {
    if (closed) return;
    stop = start();
  });
  return () => {
    closed = true;
    cancel();
    const current = stop;
    stop = null;
    current?.();
  };
}

export function isBootSettled(): boolean {
  return settled;
}

/** Abertura em andamento ou terminada há menos de LAUNCH_WINDOW_MS (a fila adiada ainda está sendo liberada). */
const LAUNCH_WINDOW_MS = 6_000;
export function isWithinLaunchWindow(): boolean {
  if (isTestMode || typeof window === "undefined") return false;
  if (!settled) return true;
  return settledAt !== null && settledAt > 0 && now() - settledAt < LAUNCH_WINDOW_MS;
}

export function onBootPhase(listener: (event: "first-screen" | "settled") => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function readBootSchedulerState() {
  return {
    settled,
    firstScreenAt: firstScreenAt === null ? null : Math.round(firstScreenAt),
    settledAt: settledAt === null ? null : Math.round(settledAt),
    pending: queue.length,
    ran: ranLabels.map((entry) => ({ ...entry })),
  };
}

/** Somente testes: volta ao estado de abertura (ou já aberto) sem recarregar o módulo. */
export function resetBootSchedulerForTests(options: { settled?: boolean } = {}): void {
  if (fallbackTimer) clearTimeout(fallbackTimer);
  fallbackTimer = null;
  queue.splice(0, queue.length);
  ranLabels.splice(0, ranLabels.length);
  listeners.clear();
  settled = options.settled ?? false;
  settledAt = settled ? 0 : null;
  firstScreenAt = null;
  settleArmed = false;
  draining = false;
}
