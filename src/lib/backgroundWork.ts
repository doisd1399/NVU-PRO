import { afterBootSettled } from "./bootScheduler";

/**
 * 1.0.716: um único organizador para o trabalho de fundo do app (pré-renderizar páginas ocultas, aquecer código de
 * rotas, fotos e logos).
 *
 * Antes, cada recurso tinha a própria fila (páginas da dock, Ranking, painéis da Central, código de ~26 rotas, fotos,
 * logos) e todas usavam `requestIdleCallback` com `timeout`, que obriga a tarefa a rodar mesmo com a pessoa tocando na
 * tela. Nos primeiros segundos depois da abertura essas filas disputavam a thread principal com os toques: o toque em
 * Operações, Trabalhos ativos ou Ranking esperava uma página oculta terminar de montar.
 *
 * Regras:
 *  - uma tarefa por vez, sempre em tempo ocioso, com um intervalo entre elas;
 *  - a fila pausa depois de cada toque, tecla ou rolagem (o tempo de silêncio depende da prioridade) e com o app em
 *    segundo plano; o que a pessoa pediu sempre vem antes;
 *  - nada é descartado: toda tarefa agendada roda (ou é cancelada por quem a agendou);
 *  - nada aqui é necessário para uma tela funcionar: a navegação monta/carrega sob demanda o que ainda não estiver pronto.
 */
export type BackgroundPriority = "high" | "normal" | "low";

type BackgroundTask = {
  id: number;
  label: string;
  priority: BackgroundPriority;
  run: () => unknown;
  queuedAt: number;
  cancelled: boolean;
};

export type BackgroundWorkEntry = { label: string; priority: BackgroundPriority; queuedAt: number; startedAt: number; syncMs: number; totalMs: number };

/** Silêncio exigido depois da última interação antes de cada prioridade voltar a rodar. */
const QUIET_MS: Record<BackgroundPriority, number> = { high: 700, normal: 1400, low: 2600 };
const ORDER: Record<BackgroundPriority, number> = { high: 0, normal: 1, low: 2 };
/** Intervalo entre duas tarefas: deixa a tela pintar e o React concluir o que a tarefa anterior pediu. */
const GAP_MS = 90;
/** Sem `requestIdleCallback` (ou com a thread sempre ocupada), a fila tenta de novo depois deste tempo — e só roda se
 *  a pessoa continuar sem interagir. */
const IDLE_FALLBACK_MS = 2_500;
const LOG_LIMIT = 80;
/** Uma tarefa assíncrona que não termina (ex.: módulo preso na rede) não segura a fila: a próxima segue depois disto. */
const MAX_TASK_MS = 8_000;

const isTestMode = (() => {
  try {
    return (import.meta as ImportMeta & { env?: { MODE?: string } }).env?.MODE === "test";
  } catch {
    return false;
  }
})();

/** Teste no aparelho (Painel Sênior › Opções › Medições): segura toda a fila para comparar a abertura com e sem o
 *  trabalho de fundo. Desligado por padrão; com ele ligado as páginas montam e carregam no toque, como sem pré-carga. */
const PAUSE_KEY = "nvu.perf.background-paused";
let paused = (() => {
  try { return typeof window !== "undefined" && window.localStorage.getItem(PAUSE_KEY) === "1"; } catch { return false; }
})();

const queue: BackgroundTask[] = [];
const log: BackgroundWorkEntry[] = [];
let nextId = 1;
let running = false;
let ready = false;
let wakeTimer: ReturnType<typeof setTimeout> | null = null;
let idleHandle: number | null = null;
let lastInputAt = Number.NEGATIVE_INFINITY;
let listening = false;

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

type IdleWindow = Window & {
  requestIdleCallback?: (callback: (deadline: { timeRemaining: () => number; didTimeout: boolean }) => void, options?: { timeout: number }) => number;
  cancelIdleCallback?: (id: number) => void;
};

function clearWake() {
  if (wakeTimer) clearTimeout(wakeTimer);
  wakeTimer = null;
  if (idleHandle !== null && typeof window !== "undefined") (window as IdleWindow).cancelIdleCallback?.(idleHandle);
  idleHandle = null;
}

function wakeIn(ms: number) {
  if (wakeTimer) return;
  wakeTimer = setTimeout(() => { wakeTimer = null; pump(); }, Math.max(0, ms));
}

function nextTask(): BackgroundTask | null {
  for (let index = queue.length - 1; index >= 0; index -= 1) if (queue[index].cancelled) queue.splice(index, 1);
  if (!queue.length) return null;
  return queue.reduce((best, task) => (ORDER[task.priority] < ORDER[best.priority] ? task : best), queue[0]);
}

function quietRemaining(priority: BackgroundPriority) {
  return QUIET_MS[priority] - (now() - lastInputAt);
}

function runTask(task: BackgroundTask) {
  const index = queue.indexOf(task);
  if (index >= 0) queue.splice(index, 1);
  if (task.cancelled) { pump(); return; }
  task.cancelled = true;
  running = true;
  const startedAt = now();
  let result: unknown;
  try {
    result = task.run();
  } catch (error) {
    console.warn(`[NVU fundo] tarefa falhou (${task.label}):`, error);
  }
  const syncMs = now() - startedAt;
  let finished = false;
  let guard: ReturnType<typeof setTimeout> | null = null;
  const finish = () => {
    if (finished) return;
    finished = true;
    if (guard) clearTimeout(guard);
    log.push({ label: task.label, priority: task.priority, queuedAt: Math.round(task.queuedAt), startedAt: Math.round(startedAt), syncMs: Math.round(syncMs), totalMs: Math.round(now() - startedAt) });
    if (log.length > LOG_LIMIT) log.splice(0, log.length - LOG_LIMIT);
    running = false;
    setTimeout(pump, GAP_MS);
  };
  if (result && typeof (result as Promise<unknown>).then === "function") {
    guard = setTimeout(finish, MAX_TASK_MS);
    (result as Promise<unknown>).then(finish, finish);
  } else finish();
}

function pump() {
  if (!ready || running || paused || typeof window === "undefined") return;
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
  const task = nextTask();
  if (!task) return;
  const wait = quietRemaining(task.priority);
  if (wait > 0) { wakeIn(wait + 16); return; }
  if (wakeTimer || idleHandle !== null) return;
  const idle = (window as IdleWindow).requestIdleCallback;
  const attempt = () => {
    clearWake();
    const current = nextTask();
    if (!current || paused || document.visibilityState === "hidden") return;
    if (document.documentElement.classList.contains("nvu-pager-active")) { wakeIn(GAP_MS); return; }
    // Alguém tocou enquanto a fila esperava o momento ocioso: espera o silêncio de novo.
    if (quietRemaining(current.priority) > 0) { pump(); return; }
    runTask(current);
  };
  if (idle) {
    idleHandle = idle(attempt);
    // Rede de segurança para uma thread que nunca fica ociosa: tenta de novo, sempre respeitando o silêncio.
    wakeTimer = setTimeout(attempt, IDLE_FALLBACK_MS);
  } else {
    wakeTimer = setTimeout(attempt, 120);
  }
}

const markInput = () => {
  lastInputAt = now();
  // Uma tarefa já agendada para o próximo momento ocioso volta a esperar o silêncio.
  if (!running && (idleHandle !== null || wakeTimer)) { clearWake(); pump(); }
};

function listen() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  const options: AddEventListenerOptions = { capture: true, passive: true };
  for (const type of ["pointerdown", "touchstart", "keydown", "wheel"]) window.addEventListener(type, markInput, options);
  document.addEventListener("scroll", markInput, options);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") pump();
    else clearWake();
  });
  afterBootSettled("background-work", () => { ready = true; pump(); });
}

/** Agenda trabalho de fundo opcional. Devolve a função que o cancela (se ainda não rodou). */
export function scheduleBackgroundWork(label: string, run: () => unknown, options: { priority?: BackgroundPriority } = {}): () => void {
  if (typeof window === "undefined") return () => undefined;
  if (isTestMode && !(globalThis as { __NVU_REAL_BACKGROUND__?: boolean }).__NVU_REAL_BACKGROUND__) {
    // Testes de interface: comportamento anterior (roda logo, sem esperar ociosidade).
    let cancelled = false;
    const timer = setTimeout(() => { if (!cancelled) run(); }, 0);
    return () => { cancelled = true; clearTimeout(timer); };
  }
  listen();
  const task: BackgroundTask = { id: nextId++, label, priority: options.priority || "normal", run, queuedAt: now(), cancelled: false };
  // Uma vizinha recém-priorizada não deve herdar a espera de 2,6 s de uma tarefa distante.
  const previous = nextTask();
  if (previous && ORDER[task.priority] < ORDER[previous.priority]) clearWake();
  queue.push(task);
  pump();
  return () => {
    if (task.cancelled) return;
    task.cancelled = true;
    const index = queue.indexOf(task);
    if (index >= 0) queue.splice(index, 1);
  };
}

/** Igual a `scheduleBackgroundWork`, como promessa: resolve quando a tarefa terminar (ou quando for cancelada). */
export function runInBackground<T>(label: string, run: () => Promise<T> | T, options: { priority?: BackgroundPriority } = {}): Promise<T | undefined> {
  return new Promise((resolve) => {
    scheduleBackgroundWork(label, () => Promise.resolve().then(run).then(resolve, () => resolve(undefined)), options);
  });
}

/** Instante (performance.now) da última interação da pessoa: toque, tecla ou rolagem. */
export function lastUserInputAt(): number {
  listen();
  return lastInputAt;
}

export function isBackgroundWorkPaused(): boolean {
  return paused;
}

/** Vale a partir da próxima abertura do app (a fila desta sessão segue o que já estava valendo, salvo ao retomar). */
export function setBackgroundWorkPaused(value: boolean): void {
  try { window.localStorage.setItem(PAUSE_KEY, value ? "1" : "0"); } catch { /* opcional */ }
  paused = value;
  if (value) clearWake();
  else pump();
}

/** Para a medição no aparelho (Painel Sênior). Só rótulos técnicos, sem dados de pessoa, empresa ou viagem. */
export function readBackgroundWorkState() {
  return { paused, pending: queue.filter((task) => !task.cancelled).map((task) => `${task.priority}:${task.label}`), ran: log.slice() };
}

// Diagnóstico pelo inspetor do WebView (chrome://inspect): o que o trabalho de fundo rodou e o que está na fila.
try { if (typeof window !== "undefined") (window as Window & { __nvuBackgroundWork?: () => unknown }).__nvuBackgroundWork = readBackgroundWorkState; } catch { /* opcional */ }
