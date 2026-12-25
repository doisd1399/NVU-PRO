import { onBootPhase, readBootSchedulerState } from "./bootScheduler";
import { isBackgroundWorkPaused, readBackgroundWorkState, type BackgroundWorkEntry } from "./backgroundWork";
import { allFluidityRecords, clearFluidityRecords, startFluidityMeter, summarizeFluidity } from "./fluidityMeter";
import { NVU_FOREGROUND_ROUTE_EVENT } from "./foregroundRoute";

/**
 * Medições de desempenho NO APARELHO (somente locais; nada é enviado a servidor).
 *
 * Responde às perguntas que a emulação não responde:
 *  - a abertura foi um início a frio, uma recarga ou a volta de um app que o Android encerrou em segundo plano?
 *  - quanto tempo até a primeira tela e até a abertura terminar?
 *  - quantas tarefas longas (> 50 ms) travaram a tela na abertura e a cada volta ao app?
 *  - 1.0.716: quanto cada toque esperou até a tela responder (Event Timing), quando cada tarefa longa aconteceu
 *    e o que o trabalho de fundo fez nos primeiros segundos (backgroundWork).
 * O Painel Sênior › Ajustes copia o registro das últimas sessões para análise.
 */
export type PerfLaunchKind = "cold" | "reload" | "restored-after-background";

type LongTaskWindow = { count: number; totalMs: number; maxMs: number };

export type PerfResumeRecord = {
  hiddenForMs: number;
  firstFrameMs: number | null;
  longTasks: LongTaskWindow;
};

/** Um toque: espera até o app começar a tratar (inputDelayMs) e até a próxima tela pintada (durationMs). */
export type PerfInteractionRecord = { atMs: number; type: string; target: string; inputDelayMs: number; durationMs: number };

export type PerfSessionRecord = {
  id: string;
  startedAt: number;
  appVersion: string;
  launchKind: PerfLaunchKind;
  navigationType: string;
  hiddenBeforeLaunchMs: number | null;
  firstScreenMs: number | null;
  settledMs: number | null;
  bootLongTasks: LongTaskWindow;
  deferredTasks: number;
  domNodes: number | null;
  deviceMemoryGb: number | null;
  cpuCores: number | null;
  resumes: PerfResumeRecord[];
  /** A reabertura voltou para a última tela (app encerrado pelo Android em segundo plano). */
  restoredRoute?: boolean;
  /** 1.0.716: [início, duração] de cada tarefa longa dos primeiros 20 s. */
  longTaskTimeline?: Array<[number, number]>;
  /** 1.0.716: toques com resposta acima de 16 ms (os 40 primeiros e, depois, só os acima de 100 ms). */
  interactions?: PerfInteractionRecord[];
  /** 1.0.716: o que o organizador do trabalho de fundo rodou nos primeiros 20 s. */
  backgroundWork?: BackgroundWorkEntry[];
  /** 1.0.716 B135: quadros longos (> 120 ms) dos primeiros 30 s com os scripts que os ocuparam (Long Animation Frames). */
  longFrames?: PerfLongFrameRecord[];
  /** B158: depois dos primeiros 30 s, os quadros mais pesados da sessão inteira (≥ 200 ms; os 24 maiores), com os
   *  scripts — ex.: entrar no perfil da empresa depois de o histórico carregar. */
  lateLongFrames?: PerfLongFrameRecord[];
  /** O teste "pausar trabalho em segundo plano" estava ligado nesta sessão. */
  backgroundPaused?: boolean;
  /** 1.0.716 B136: respostas do histórico de viagens: fonte (campo, nunca o id), quantas viagens, quanto custou e para quantas telas. */
  dataSnapshots?: PerfDataSnapshotRecord[];
  /**
   * B154: TODO toque que chegou à página (pointerdown), mesmo os rápidos que o Event Timing não registra: [quando,
   * alvo (rótulo fixo), tela]. Se a pessoa tocou e nada aparece aqui, o toque parou antes do app (Android/WebView).
   */
  taps?: Array<[number, string, string]>;
  /** B154: cada troca de tela (só o caminho da rota, sem ids): [quando, caminho]. */
  routes?: Array<[number, string]>;
  /** B154: último momento em que esta sessão estava viva (gravado a cada 2 s no primeiro meio minuto). */
  aliveAtMs?: number;
};

/** Uma resposta de dados processada no app. `label` nomeia só a coleção e o campo; nenhum dado ou id é guardado. */
export type PerfDataSnapshotRecord = { atMs: number; label: string; docs: number; ms: number; readers: number };
const MAX_DATA_SNAPSHOTS = 80;

/** Um quadro longo: quando, quanto durou, quanto bloqueou o toque e o que rodou (arquivo e função do app, nunca dados). */
export type PerfLongFrameRecord = {
  atMs: number; durationMs: number; blockingMs: number; renderMs: number; styleLayoutMs: number;
  scripts: Array<{ ms: number; invoker: string; source: string }>;
};

const STORAGE_KEY = "nvu.perf.sessions.v1";
const SESSION_MARKER = "nvu.perf.session-alive";
const LAST_HIDDEN_KEY = "nvu.perf.last-hidden-at";
const MAX_SESSIONS = 20;
const MAX_RESUMES = 30;
const BOOT_WINDOW_MS = 12_000;
const RESUME_WINDOW_MS = 4_000;
const RESTORED_WINDOW_MS = 30 * 60 * 1000;
const TIMELINE_WINDOW_MS = 20_000;
const MAX_TIMELINE = 60;
const MAX_INTERACTIONS = 60;
const LONG_FRAME_WINDOW_MS = 30_000;
const LONG_FRAME_MIN_MS = 120;
const MAX_LONG_FRAMES = 40;
/** B158: a exportação do B157 encheu rotas e respostas de dados antes do fim da sessão, e sem os scripts das travadas
 *  depois de 30 s não dava para saber o que rodou ao entrar no perfil da empresa. */
const LATE_FRAME_MIN_MS = 200;
const MAX_LATE_FRAMES = 24;
const LATE_FRAME_PERSIST_MS = 3_000;
const MAX_TAPS = 80;
const MAX_ROUTES = 80;
/** B154: gravação periódica no começo: uma sessão que o Android encerra sem aviso ainda deixa o que aconteceu. */
const EARLY_PERSIST_EVERY_MS = 2_000;
const EARLY_PERSIST_UNTIL_MS = 30_000;

/** Só o nome do arquivo (sem endereço completo nem parâmetros) e a função: identifica o módulo do app que rodou. */
function scriptSource(url: unknown, fn: unknown, position: unknown): string {
  const file = typeof url === "string" && url ? url.split(/[?#]/)[0].split("/").pop() || "" : "";
  const name = typeof fn === "string" ? fn : "";
  const at = typeof position === "number" && position >= 0 ? `@${position}` : "";
  return `${file}${at}${name ? ` ${name}` : ""}`.trim() || "?";
}

let current: PerfSessionRecord | null = null;
let started = false;
let bootWindowOpen = true;
let activeResume: PerfResumeRecord | null = null;
let hiddenAt: number | null = null;

const emptyWindow = (): LongTaskWindow => ({ count: 0, totalMs: 0, maxMs: 0 });
const safeNow = () => (typeof performance !== "undefined" ? performance.now() : 0);

function readStored(): PerfSessionRecord[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;
/** Grava logo depois (uma vez a cada poucos segundos): uma sessão encerrada pelo Android sem aviso não perde a travada. */
function schedulePersist() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => { persistTimer = null; persist(); }, LATE_FRAME_PERSIST_MS);
}

function persist() {
  if (!current) return;
  try {
    const others = readStored().filter((entry) => entry.id !== current!.id);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...others, current].slice(-MAX_SESSIONS)));
  } catch {
    // Medição é opcional: sem espaço, o app segue normalmente.
  }
}

function addLongTask(target: LongTaskWindow, duration: number) {
  target.count += 1;
  target.totalMs = Math.round(target.totalMs + duration);
  target.maxMs = Math.max(target.maxMs, Math.round(duration));
}

function detectLaunch(): { kind: PerfLaunchKind; navigationType: string; hiddenBeforeLaunchMs: number | null } {
  let navigationType = "navigate";
  try {
    const entry = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    if (entry?.type) navigationType = entry.type;
  } catch { /* navegadores antigos */ }
  let alive = false;
  try { alive = window.sessionStorage.getItem(SESSION_MARKER) === "1"; } catch { /* sem sessionStorage */ }
  let hiddenBeforeLaunchMs: number | null = null;
  try {
    const lastHidden = Number(window.localStorage.getItem(LAST_HIDDEN_KEY) || 0);
    if (lastHidden > 0) hiddenBeforeLaunchMs = Math.max(0, Date.now() - lastHidden);
  } catch { /* sem localStorage */ }
  // A WebView que sobrevive (recarga) mantém o sessionStorage; um processo novo (app encerrado pelo Android em
  // segundo plano, ou aberto do zero) não. Se o app foi para segundo plano há pouco e voltou "a frio", foi o sistema
  // que o encerrou: é a "página que demora e recarrega" relatada.
  const kind: PerfLaunchKind = alive || navigationType === "reload"
    ? "reload"
    : hiddenBeforeLaunchMs !== null && hiddenBeforeLaunchMs < RESTORED_WINDOW_MS
      ? "restored-after-background"
      : "cold";
  try { window.sessionStorage.setItem(SESSION_MARKER, "1"); } catch { /* sem sessionStorage */ }
  return { kind, navigationType, hiddenBeforeLaunchMs };
}

/** Registra que esta abertura voltou para a última tela em vez da tela inicial do perfil. */
export function notePerfRouteRestored(): void {
  if (!current) return;
  current.restoredRoute = true;
  persist();
}

/** Inicia a medição desta sessão. Seguro para chamar mais de uma vez. */
export function startPerfTelemetry(appVersion: string): void {
  if (started || typeof window === "undefined") return;
  started = true;
  try { startFluidityMeter(); } catch { /* medição opcional */ }
  const launch = detectLaunch();
  const nav = navigator as Navigator & { deviceMemory?: number };
  current = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    startedAt: Date.now(),
    appVersion,
    launchKind: launch.kind,
    navigationType: launch.navigationType,
    hiddenBeforeLaunchMs: launch.hiddenBeforeLaunchMs,
    firstScreenMs: null,
    settledMs: null,
    bootLongTasks: emptyWindow(),
    deferredTasks: 0,
    domNodes: null,
    deviceMemoryGb: typeof nav.deviceMemory === "number" ? nav.deviceMemory : null,
    cpuCores: typeof nav.hardwareConcurrency === "number" ? nav.hardwareConcurrency : null,
    resumes: [],
    backgroundPaused: isBackgroundWorkPaused(),
  };

  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!current) return;
        if (bootWindowOpen && entry.startTime <= BOOT_WINDOW_MS) addLongTask(current.bootLongTasks, entry.duration);
        if (activeResume) addLongTask(activeResume.longTasks, entry.duration);
        if (entry.startTime <= TIMELINE_WINDOW_MS) {
          const timeline = current.longTaskTimeline || (current.longTaskTimeline = []);
          if (timeline.length < MAX_TIMELINE) timeline.push([Math.round(entry.startTime), Math.round(entry.duration)]);
        }
      }
    });
    observer.observe({ type: "longtask", buffered: true } as PerformanceObserverInit);
  } catch {
    // WebView sem Long Tasks API: os demais números continuam válidos.
  }

  try {
    const frames = new PerformanceObserver((list) => {
      for (const raw of list.getEntries()) {
        if (!current) return;
        const entry = raw as PerformanceEntry & { blockingDuration?: number; renderStart?: number; styleAndLayoutStart?: number;
          scripts?: Array<{ duration: number; invoker?: string; invokerType?: string; sourceURL?: string; sourceFunctionName?: string; sourceCharPosition?: number }> };
        const late = entry.startTime > LONG_FRAME_WINDOW_MS;
        if (entry.duration < (late ? LATE_FRAME_MIN_MS : LONG_FRAME_MIN_MS)) continue;
        const stored = late ? current.lateLongFrames || (current.lateLongFrames = []) : current.longFrames || (current.longFrames = []);
        if (!late && stored.length >= MAX_LONG_FRAMES) continue;
        if (late && stored.length >= MAX_LATE_FRAMES) {
          // Fica com os maiores: sai o mais curto, se este for maior que ele.
          let shortest = 0;
          stored.forEach((frame, index) => { if (frame.durationMs < stored[shortest].durationMs) shortest = index; });
          if (stored[shortest].durationMs >= entry.duration) continue;
          stored.splice(shortest, 1);
        }
        if (late) schedulePersist();
        const end = entry.startTime + entry.duration;
        stored.push({
          atMs: Math.round(entry.startTime),
          durationMs: Math.round(entry.duration),
          blockingMs: Math.round(entry.blockingDuration ?? 0),
          renderMs: entry.renderStart ? Math.round(end - entry.renderStart) : 0,
          styleLayoutMs: entry.styleAndLayoutStart ? Math.round(end - entry.styleAndLayoutStart) : 0,
          scripts: (entry.scripts || []).slice().sort((a, b) => b.duration - a.duration).slice(0, 4).map(script => ({
            ms: Math.round(script.duration),
            invoker: `${script.invokerType || ""}${script.invoker ? `:${String(script.invoker).slice(0, 60)}` : ""}`,
            source: scriptSource(script.sourceURL, script.sourceFunctionName, script.sourceCharPosition),
          })),
        });
      }
    });
    frames.observe({ type: "long-animation-frame", buffered: true } as PerformanceObserverInit);
  } catch {
    // WebView sem Long Animation Frames: as tarefas longas continuam registradas sem a causa.
  }

  try {
    const interactions = new PerformanceObserver((list) => {
      for (const raw of list.getEntries()) {
        if (!current) return;
        const entry = raw as PerformanceEntry & { processingStart?: number; target?: Element | null; interactionId?: number };
        if (!/^(click|pointerup|keydown)$/.test(entry.name)) continue;
        const record: PerfInteractionRecord = {
          atMs: Math.round(entry.startTime),
          type: entry.name,
          target: describeTarget(entry.target),
          inputDelayMs: Math.round(Math.max(0, (entry.processingStart ?? entry.startTime) - entry.startTime)),
          durationMs: Math.round(entry.duration),
        };
        const stored = current.interactions || (current.interactions = []);
        if (stored.length < 40 || record.durationMs >= 100) stored.push(record);
        if (stored.length > MAX_INTERACTIONS) stored.splice(40, stored.length - MAX_INTERACTIONS);
      }
    });
    interactions.observe({ type: "event", buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
  } catch {
    // WebView sem Event Timing: os demais números continuam válidos.
  }

  // B154: todo toque que chega à página, mesmo sem resposta visível, e cada troca de tela.
  try {
    window.addEventListener("pointerdown", (event) => {
      if (!current) return;
      const taps = current.taps || (current.taps = []);
      if (taps.length >= MAX_TAPS) return;
      taps.push([Math.round(safeNow()), describeTarget(event.target as Element | null), safeRoutePath(window.location.pathname)]);
    }, { capture: true, passive: true });
  } catch { /* opcional */ }
  const noteRoute = () => {
    if (!current) return;
    const routes = current.routes || (current.routes = []);
    const path = safeRoutePath(window.location.pathname);
    if (routes.length >= MAX_ROUTES || routes[routes.length - 1]?.[1] === path) return;
    routes.push([Math.round(safeNow()), path]);
  };
  noteRoute();
  try {
    window.addEventListener(NVU_FOREGROUND_ROUTE_EVENT, noteRoute);
    window.addEventListener("popstate", noteRoute);
  } catch { /* opcional */ }
  const earlyPersist = window.setInterval(() => {
    if (!current) return;
    const at = safeNow();
    current.aliveAtMs = Math.round(at);
    persist();
    if (at >= EARLY_PERSIST_UNTIL_MS) window.clearInterval(earlyPersist);
  }, EARLY_PERSIST_EVERY_MS);
  // O Android pode congelar ou encerrar a página sem "visibilitychange": grava também nesses avisos.
  for (const type of ["pagehide", "freeze"]) {
    try { document.addEventListener(type, () => persist()); window.addEventListener(type, () => persist()); } catch { /* opcional */ }
  }

  onBootPhase((event) => {
    if (!current) return;
    const state = readBootSchedulerState();
    if (event === "first-screen") current.firstScreenMs = state.firstScreenAt;
    if (event === "settled") current.settledMs = state.settledAt;
    persist();
  });

  setTimeout(() => {
    bootWindowOpen = false;
    if (!current) return;
    current.deferredTasks = readBootSchedulerState().ran.length;
    try { current.domNodes = document.getElementsByTagName("*").length; } catch { /* opcional */ }
    persist();
  }, BOOT_WINDOW_MS);

  setTimeout(() => {
    if (!current) return;
    current.backgroundWork = readBackgroundWorkState().ran.filter(entry => entry.startedAt <= TIMELINE_WINDOW_MS);
    persist();
  }, TIMELINE_WINDOW_MS);

  document.addEventListener("visibilitychange", () => {
    if (!current) return;
    if (document.visibilityState === "hidden") {
      hiddenAt = safeNow();
      try { window.localStorage.setItem(LAST_HIDDEN_KEY, String(Date.now())); } catch { /* opcional */ }
      persist();
      return;
    }
    if (hiddenAt === null) return;
    const resume: PerfResumeRecord = { hiddenForMs: Math.round(safeNow() - hiddenAt), firstFrameMs: null, longTasks: emptyWindow() };
    hiddenAt = null;
    activeResume = resume;
    current.resumes = [...current.resumes, resume].slice(-MAX_RESUMES);
    const visibleAt = safeNow();
    requestAnimationFrame(() => requestAnimationFrame(() => {
      resume.firstFrameMs = Math.round(safeNow() - visibleAt);
    }));
    setTimeout(() => {
      if (activeResume === resume) activeResume = null;
      persist();
    }, RESUME_WINDOW_MS);
  });
  persist();
  // Acesso pelo inspetor do WebView (chrome://inspect) para diagnóstico no aparelho.
  try { (window as Window & { __nvuPerfReport?: () => string }).__nvuPerfReport = exportPerfReport; } catch { /* opcional */ }
}

/** Caminho da rota sem ids (segmentos longos ou com dígitos viram ":id"). */
function safeRoutePath(pathname: string): string {
  return String(pathname || "/").split("?")[0].split("/").map((part) => part.length > 18 || /\d/.test(part) ? ":id" : part).join("/").slice(0, 60) || "/";
}

/** Só rótulos fixos da interface (item da dock, ação da Central, tipo do elemento): nunca textos com nomes ou dados. */
function describeTarget(target: Element | null | undefined): string {
  if (!target || typeof target.closest !== "function") return "?";
  const dock = target.closest(".nvu-driver-dock-item");
  if (dock) return `dock:${dock.getAttribute("aria-label") || "?"}`;
  const action = target.closest("[data-action]");
  if (action) return `action:${action.getAttribute("data-action")}`;
  const page = target.closest("[data-nvu-swipe-page]");
  const element = target.closest("button, a, input, [role='button'], [role='tab']") || target;
  return `${page ? `${page.getAttribute("data-nvu-swipe-page")}:` : ""}${element.tagName.toLowerCase()}`;
}

type PerfDataTap = (label: string, docs: number, ms: number, readers: number) => void;
let dataTap: PerfDataTap | null = null;
/** B166: o teste automático de fluidez acompanha cada resposta de dados enquanto roda (sem o limite da sessão). */
export function setPerfDataTap(tap: PerfDataTap | null): void {
  dataTap = tap;
}

/** Apaga as medições guardadas (para medir um teste do zero). A sessão atual recomeça vazia. */
/** Registra o custo de processar uma resposta de dados (fica na sessão; gravado junto com o restante da medição). */
export function notePerfDataSnapshot(label: string, docs: number, ms: number, readers: number): void {
  try { dataTap?.(label, docs, ms, readers); } catch { /* opcional */ }
  if (!current) return;
  const stored = current.dataSnapshots || (current.dataSnapshots = []);
  if (stored.length >= MAX_DATA_SNAPSHOTS) return;
  stored.push({ atMs: Math.round(safeNow()), label: label.slice(0, 60), docs, ms: Math.round(ms), readers });
  if (stored.length === 1 || stored.length % 8 === 0) persist();
}

export function clearPerfSessions(): void {
  try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* opcional */ }
  clearFluidityRecords();
  if (current) {
    current = { ...current, bootLongTasks: emptyWindow(), resumes: [], longTaskTimeline: [], interactions: [], longFrames: [], lateLongFrames: [], backgroundWork: [], dataSnapshots: [], taps: [], routes: [] };
    persist();
  }
}

export function readPerfSessions(): PerfSessionRecord[] {
  if (typeof window === "undefined") return [];
  persist();
  return readStored();
}

/** Texto para copiar (Painel Sênior). Não contém identificadores de pessoa, empresa ou viagem. */
export function exportPerfReport(): string {
  return JSON.stringify({
    exportedAt: new Date().toISOString(),
    userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "",
    boot: readBootSchedulerState(),
    backgroundWork: readBackgroundWorkState(),
    sessions: readPerfSessions(),
    // 1.0.716 B151: quadros por gesto (arraste, toque na dock, abertura e volta ao app), resumo e registros.
    fluidity: (() => { const records = allFluidityRecords(); return { summary: summarizeFluidity(records), records }; })(),
    // B166: resultado do teste automático de fluidez (Painel Sênior), quando houver.
    autoTest: (() => { try { return JSON.parse(window.localStorage.getItem("nvu.perf.autotest.v1") || "null"); } catch { return null; } })(),
  }, null, 2);
}
