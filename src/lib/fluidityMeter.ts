/**
 * Medidor de fluidez NO APARELHO (1.0.716 B151). Somente local; nada é enviado a servidor.
 *
 * Mede quadro a quadro (requestAnimationFrame) só enquanto um destes momentos acontece:
 *  - swipe: arraste lateral entre páginas da dock, em três fases: drag (dedo na tela), anim (depois de soltar, até a
 *    animação terminar) e commit (a troca de página e o primeiro segundo nela);
 *  - dock: toque na dock até 1 s depois de a página nova aparecer;
 *  - boot: os primeiros 8 s da abertura do app;
 *  - resume: os primeiros 2 s depois de voltar ao app.
 * Fora desses momentos não roda nada. Para cada momento guarda: quantos quadros, o maior intervalo entre quadros,
 * quantos passaram de 50 ms e de 100 ms, o tempo perdido ("jank") e os quadros longos com quanto foi desenho (estilo e
 * layout) e quanto foi script. As páginas são nomeadas pelo id fixo da dock (ex.: "history"); nenhum dado de pessoa,
 * empresa ou viagem é guardado.
 */

export type FluidityKind = "swipe" | "dock" | "boot" | "resume";
export type FluidityPhaseName = "drag" | "anim" | "commit" | "all";

/**
 * B167: `dropped` = quadros da tela perdidos (intervalo ÷ período medido da tela − 1), vale para 60, 90 e 120 Hz.
 * `hist` = contagem de intervalos por faixa (limites em FRAME_BUCKETS), para os percentis P50/P90/P95/P99.
 */
export type FluidityPhaseStats = { frames: number; maxMs: number; over33?: number; over50: number; over100: number; jankMs: number; durationMs: number; dropped?: number; hist?: number[] };

export type FluidityRecord = {
  kind: FluidityKind;
  from: string;
  to: string;
  /** Instante (ms desde a abertura do app) em que o momento começou. */
  atMs: number;
  /** Arraste que voltou para a mesma página (ou interrompido antes da troca). */
  cancelled?: boolean;
  /** A troca aconteceu, mas outro gesto começou antes de 1 s na página nova: a cauda ficou mais curta. */
  cut?: boolean;
  /** Dedo solto na dock até o commit da página nova (ms). */
  tapToRouteMs?: number;
  /** Tempo com o dedo apoiado no item da dock (ms); não é espera do app. */
  pressMs?: number;
  phases: Partial<Record<FluidityPhaseName, FluidityPhaseStats>>;
  /** B166: marca do teste automático (Painel Sênior) que provocou este gesto. */
  tag?: string;
  /**
   * B167: do toque (horário do evento) até o primeiro quadro, e até o quadro seguinte — este já mostra a resposta
   * desenhada (a posição nova é escrita no primeiro quadro). Antes o atraso antes do primeiro quadro não era contado.
   */
  touchToFrameMs?: number;
  touchToPaintMs?: number;
  /** B167: frequência da tela estimada pelos intervalos (60/90/120). */
  hz?: number;
  /** B167: primeira entrada nesta página desde a abertura do app. */
  firstVisit?: boolean;
  /** B167: memória JavaScript em uso no fim do momento (MB), quando o WebView informa. */
  heapMb?: number;
  /**
   * Até 5 quadros longos (>= 50 ms): [início relativo, duração, estilo+layout, script, desenho]. B159: "desenho" vai do
   * início da fase de desenho ao fim do quadro (animações, estilo, layout, pintura e envio ao compositor). Num quadro
   * longo sem script, desenho perto da duração = o quadro esperou na pintura/envio (GPU ocupada); desenho pequeno = o
   * tempo foi em outro trabalho antes de desenhar. Registros de versões anteriores não têm o quinto valor. B166: o sexto
   * valor é o script mais longo do quadro (quem chamou e a função), sem dados de pessoa.
   */
  longFrames: Array<[number, number, number, number, number?, string?]>;
};

type Active = {
  record: FluidityRecord;
  phase: FluidityPhaseName;
  phaseStartedAt: number;
  startedAt: number;
  endAt: number | null;
  awaitingRoute: boolean;
  releasedAt: number | null;
  /** Último quadro (ou o toque, antes do primeiro quadro) deste momento: cada momento mede os próprios intervalos. */
  lastAt: number;
  inputAt: number;
  framesSeen: number;
  /** Intervalos por fase: os quadros perdidos são contados no fim, com o período da tela medido neste momento. */
  gaps: Partial<Record<FluidityPhaseName, number[]>>;
};

const STORAGE_KEY = "nvu.perf.fluidity.v1";
const MAX_RECORDS = 160;
const COMMIT_TAIL_MS = 1000;
const BOOT_MS = 8000;
const RESUME_MS = 2000;
const DOCK_ROUTE_WAIT_MS = 1200;
const LOAF_MIN_MS = 50;
/** Nenhum momento fica aberto mais que isto (arraste esquecido no meio): fecha como interrompido. */
const MAX_OPEN_MS = 8000;

const actives = new Set<Active>();
let swipe: Active | null = null;
let dock: Active | null = null;
let pending: FluidityRecord[] = [];
let frame = 0;
/** Intervalos curtos recentes para estimar o período da tela (60/90/120 Hz). */
const shortGaps: number[] = [];
let periodMs = 1000 / 60;
const visited = new Set<string>();
let persistTimer = 0;
let started = false;
let currentPage = "";
let tag: string | null = null;
const loafs: Array<[number, number, number, number, number, string]> = [];

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
/** Limites superiores (ms) das faixas de `hist`; a última faixa é "acima de 500". */
export const FRAME_BUCKETS = [9, 12, 17, 21, 25, 34, 42, 50, 67, 84, 100, 150, 250, 500, Infinity];
const emptyPhase = (): FluidityPhaseStats => ({ frames: 0, maxMs: 0, over33: 0, over50: 0, over100: 0, jankMs: 0, durationMs: 0, dropped: 0, hist: FRAME_BUCKETS.map(() => 0) });

function notePeriod(gap: number) {
  if (gap < 4 || gap > 40) return;
  shortGaps.push(gap);
  if (shortGaps.length > 90) shortGaps.shift();
  if (shortGaps.length < 12) return;
  // O quinto menor décimo: quadros "no tempo" da tela (os longos não puxam a estimativa).
  const sorted = [...shortGaps].sort((a, b) => a - b);
  periodMs = sorted[Math.floor(sorted.length * 0.2)];
}

const hzOf = (period: number) => {
  const raw = 1000 / period;
  return [60, 90, 120, 144].reduce((best, hz) => (Math.abs(hz - raw) < Math.abs(best - raw) ? hz : best), 60);
};

function tick(at: number) {
  frame = 0;
  for (const active of [...actives]) {
    // Momento aberto neste mesmo quadro (o horário do quadro pode ser anterior ao toque): começa no próximo.
    const gap = at - active.lastAt;
    if (gap > 0) {
      active.lastAt = at;
      active.framesSeen += 1;
      if (active.framesSeen === 1) active.record.touchToFrameMs = Math.round(at - active.inputAt);
      else if (active.framesSeen === 2) active.record.touchToPaintMs = Math.round(at - active.inputAt);
      // O primeiro intervalo vai do toque ao primeiro quadro: um atraso antes do primeiro quadro também conta.
      if (active.framesSeen > 1) notePeriod(gap);
      const stats = active.record.phases[active.phase] || (active.record.phases[active.phase] = emptyPhase());
      stats.frames += 1;
      stats.maxMs = Math.max(stats.maxMs, Math.round(gap));
      if (gap > 33) stats.over33 = (stats.over33 || 0) + 1;
      if (gap > 50) stats.over50 += 1;
      if (gap > 100) stats.over100 += 1;
      (active.gaps[active.phase] || (active.gaps[active.phase] = [])).push(gap);
      const hist = stats.hist || (stats.hist = FRAME_BUCKETS.map(() => 0));
      hist[FRAME_BUCKETS.findIndex(limit => gap <= limit)] += 1;
    }
    if ((active.endAt !== null && at >= active.endAt) || at - active.startedAt > MAX_OPEN_MS) finish(active, active.endAt === null);
  }
  if (actives.size) schedule();
}

/** B167: percentis (limite superior da faixa) dos intervalos de uma fase. */
export function phasePercentiles(stats: FluidityPhaseStats): { p50: number; p90: number; p95: number; p99: number } {
  const hist = stats.hist || [];
  const total = hist.reduce((sum, value) => sum + value, 0);
  const at = (p: number) => {
    if (!total) return 0;
    let seen = 0;
    for (let index = 0; index < hist.length; index += 1) {
      seen += hist[index];
      if (seen >= p * total) return Number.isFinite(FRAME_BUCKETS[index]) ? FRAME_BUCKETS[index] : stats.maxMs;
    }
    return stats.maxMs;
  };
  return { p50: at(0.5), p90: at(0.9), p95: at(0.95), p99: at(0.99) };
}

function schedule() {
  if (!frame && typeof requestAnimationFrame === "function") frame = requestAnimationFrame(tick);
}

function open(kind: FluidityKind, from: string, phase: FluidityPhaseName, durationMs: number | null, inputAt?: number): Active {
  const at = now();
  // O horário do evento de toque vem antes do processamento; nunca no futuro nem mais de 1 s atrás (relógios diferentes).
  const input = typeof inputAt === "number" && inputAt <= at && at - inputAt < 1000 ? inputAt : at;
  const active: Active = {
    record: { kind, from, to: from, atMs: Math.round(at), phases: {}, longFrames: [], ...(tag ? { tag } : {}) },
    phase, phaseStartedAt: at, startedAt: at, endAt: durationMs === null ? null : at + durationMs, awaitingRoute: false, releasedAt: null,
    lastAt: input, inputAt: input, framesSeen: 0, gaps: {},
  };
  actives.add(active);
  schedule();
  return active;
}

function closePhase(active: Active, at: number) {
  const stats = active.record.phases[active.phase] || (active.record.phases[active.phase] = emptyPhase());
  stats.durationMs = Math.round(stats.durationMs + at - active.phaseStartedAt);
}

function setPhase(active: Active, phase: FluidityPhaseName) {
  const at = now();
  if (active.phase === phase) return;
  closePhase(active, at);
  active.phase = phase;
  active.phaseStartedAt = at;
}

/** Outro gesto começou: se a troca de página já aconteceu, o registro vale (só com a cauda mais curta). */
function supersede(active: Active) {
  const changed = active.endAt !== null && !active.awaitingRoute;
  if (changed) active.record.cut = true;
  finish(active, !changed);
}

function finish(active: Active, cancelled = false) {
  if (!actives.delete(active)) return;
  const at = now();
  closePhase(active, at);
  if (cancelled) active.record.cancelled = true;
  if (swipe === active) swipe = null;
  if (dock === active) dock = null;
  const record = active.record;
  const startedAt = active.startedAt;
  // Período da tela neste momento (telas de 90/120 Hz podem baixar para 60 Hz parados): o menor quinto dos intervalos.
  const own = Object.values(active.gaps).flat().filter(gap => gap >= 4 && gap <= 40).sort((a, b) => a - b);
  const period = own.length >= 8 ? own[Math.floor(own.length * 0.2)] : periodMs;
  record.hz = hzOf(period);
  for (const [name, gaps] of Object.entries(active.gaps) as Array<[FluidityPhaseName, number[]]>) {
    const stats = record.phases[name];
    if (!stats) continue;
    let dropped = 0, jank = 0;
    for (const gap of gaps) {
      const lost = Math.max(0, Math.round(gap / period) - 1);
      dropped += lost;
      // Tempo perdido além de um quadro da tela, só quando pelo menos um quadro foi perdido.
      if (lost > 0) jank += gap - period;
    }
    stats.dropped = dropped;
    stats.jankMs = Math.round(jank);
  }
  const memory = (performance as Performance & { memory?: { usedJSHeapSize?: number } }).memory;
  if (memory?.usedJSHeapSize) record.heapMb = Math.round(memory.usedJSHeapSize / 104857.6) / 10;
  // Os quadros longos chegam ao observador depois do quadro: junta-os um pouco depois.
  window.setTimeout(() => {
    record.longFrames = loafs
      .filter(([start, duration]) => start + duration >= startedAt && start <= at)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([start, duration, style, script, render, top]) => [Math.round(start - startedAt), duration, style, script, render, top]);
    pending.push(record);
    schedulePersist();
  }, 400);
}

function schedulePersist() {
  if (persistTimer) return;
  persistTimer = window.setTimeout(() => {
    persistTimer = 0;
    // Nunca grava durante um gesto: espera o próximo intervalo livre.
    if (swipe || dock) { schedulePersist(); return; }
    const batch = pending;
    pending = [];
    if (!batch.length) return;
    try {
      const stored = readFluidityRecords();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...stored, ...batch].slice(-MAX_RECORDS)));
    } catch {
      // Medição é opcional: sem espaço, o app segue normalmente.
    }
  }, 1500);
}

/** B166: marca os próximos momentos medidos (teste automático); null volta ao normal. */
export function setFluidityTag(value: string | null): void {
  tag = value;
}

/** Início do arraste reconhecido (página atual). */
export function fluiditySwipeStart(from: string, inputAt?: number): void {
  if (!started) return;
  if (swipe) supersede(swipe);
  if (dock) supersede(dock);
  swipe = open("swipe", from, "drag", null, inputAt);
}

/** O dedo saiu da tela: `to` é a página de destino, ou null quando o arraste volta para a mesma página. */
export function fluiditySwipeRelease(to: string | null): void {
  if (!swipe) return;
  swipe.record.to = to || swipe.record.from;
  if (!to) swipe.record.cancelled = true;
  setPhase(swipe, "anim");
}

/** A animação terminou e a troca de página foi pedida: mede a troca e o primeiro segundo na página nova. */
export function fluiditySwipeCommit(): void {
  if (!swipe) return;
  setPhase(swipe, "commit");
  swipe.endAt = now() + COMMIT_TAIL_MS;
}

/** O arraste acabou sem troca (voltou, foi interrompido ou abriu uma janela). */
export function fluiditySwipeEnd(): void {
  if (swipe) finish(swipe, true);
}

/** A página ativa mudou (qualquer caminho). Usado para nomear as páginas e fechar o toque na dock. */
export function fluidityNoteActive(id: string): void {
  if (!id) return;
  const previous = currentPage;
  currentPage = id;
  if (!visited.has(id)) {
    visited.add(id);
    // A primeira página (abertura) não é uma "entrada"; as outras são marcadas no gesto que chegou nelas.
    const arriving = dock && dock.awaitingRoute ? dock : swipe && swipe.record.to === id ? swipe : null;
    if (previous && arriving) arriving.record.firstVisit = true;
  }
  if (dock && dock.awaitingRoute && id !== previous) {
    dock.awaitingRoute = false;
    dock.record.to = id;
    dock.record.tapToRouteMs = Math.round(now() - (dock.releasedAt ?? dock.startedAt));
    dock.endAt = now() + COMMIT_TAIL_MS;
  }
}

function onDockPointer(event: Event) {
  const target = event.target as Element | null;
  if (!target || typeof target.closest !== "function" || !target.closest(".nvu-driver-dock-item")) return;
  if (dock) supersede(dock);
  if (swipe) supersede(swipe);
  const active = open("dock", currentPage || "?", "commit", null, (event as Event & { timeStamp?: number }).timeStamp);
  active.awaitingRoute = true;
  dock = active;
  const release = () => {
    if (active.releasedAt !== null) return;
    active.releasedAt = now();
    active.record.pressMs = Math.round(active.releasedAt - active.startedAt);
  };
  document.addEventListener("pointerup", release, { capture: true, passive: true, once: true });
  document.addEventListener("pointercancel", release, { capture: true, passive: true, once: true });
  window.setTimeout(() => {
    // Toque na página que já estava aberta (ou sem troca): não é uma entrada de página.
    if (dock === active && active.awaitingRoute) { actives.delete(active); dock = null; }
  }, DOCK_ROUTE_WAIT_MS);
}

/** Liga o medidor (uma vez, na abertura do app). */
export function startFluidityMeter(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  try {
    const observer = new PerformanceObserver((list) => {
      for (const raw of list.getEntries()) {
        if (raw.duration < LOAF_MIN_MS) continue;
        const entry = raw as PerformanceEntry & { renderStart?: number; styleAndLayoutStart?: number; scripts?: Array<{ duration: number; invoker?: string; invokerType?: string; sourceFunctionName?: string }> };
        const end = entry.startTime + entry.duration;
        const style = entry.styleAndLayoutStart ? Math.round(end - entry.styleAndLayoutStart) : 0;
        const render = entry.renderStart ? Math.round(end - entry.renderStart) : 0;
        const script = Math.round((entry.scripts || []).reduce((total, item) => total + item.duration, 0));
        const longest = (entry.scripts || []).reduce<{ duration: number; invoker?: string; invokerType?: string; sourceFunctionName?: string } | null>((best, item) => (!best || item.duration > best.duration ? item : best), null);
        const top = longest ? `${Math.round(longest.duration)} ms ${longest.invoker || longest.invokerType || "?"}${longest.sourceFunctionName ? ` ${longest.sourceFunctionName}` : ""}`.slice(0, 80) : "";
        loafs.push([entry.startTime, Math.round(entry.duration), style, script, render, top]);
        if (loafs.length > 80) loafs.splice(0, loafs.length - 80);
      }
    });
    observer.observe({ type: "long-animation-frame", buffered: true } as PerformanceObserverInit);
  } catch {
    // WebView sem Long Animation Frames: os intervalos entre quadros continuam medidos.
  }
  const boot = open("boot", "", "all", Math.max(0, BOOT_MS - now()));
  boot.record.atMs = 0;
  document.addEventListener("pointerdown", onDockPointer, { capture: true, passive: true });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") {
      // Sem quadros em segundo plano: fecha o que estava aberto para não contar a pausa como travada.
      for (const active of [...actives]) {
        if (active.record.kind === "swipe" || active.record.kind === "dock") supersede(active);
        else finish(active);
      }
      return;
    }
    open("resume", currentPage, "all", RESUME_MS).record.to = currentPage;
  });
}

export function readFluidityRecords(): FluidityRecord[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Gravados + os ainda não gravados (para exportar na hora). */
export function allFluidityRecords(): FluidityRecord[] {
  return [...readFluidityRecords(), ...pending].slice(-MAX_RECORDS);
}

export function clearFluidityRecords(): void {
  pending = [];
  try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* opcional */ }
}

export type FluiditySummaryRow = {
  kind: FluidityKind;
  to: string;
  count: number;
  /** Mediana e 90% do pior quadro de cada momento (todas as fases). */
  worstMedianMs: number;
  worstP90Ms: number;
  /** Momentos com pelo menos um quadro acima de 50 ms. */
  withJankPct: number;
  /** Mediana do pior quadro por fase (só arraste). */
  dragMedianMs?: number;
  animMedianMs?: number;
  commitMedianMs?: number;
  /** Toque na dock até a página nova (mediana). */
  tapMedianMs?: number;
};

const median = (values: number[]) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
};
const percentile = (values: number[], p: number) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)];
};

/** Resumo por tipo e página de destino (arrastes que voltaram ficam fora). */
export function summarizeFluidity(records: FluidityRecord[] = allFluidityRecords()): FluiditySummaryRow[] {
  const groups = new Map<string, FluidityRecord[]>();
  for (const record of records) {
    if (record.cancelled) continue;
    const key = `${record.kind}:${record.kind === "boot" ? "" : record.to}`;
    const list = groups.get(key) || [];
    list.push(record);
    groups.set(key, list);
  }
  const order: FluidityKind[] = ["swipe", "dock", "resume", "boot"];
  return [...groups.values()].map(list => {
    const worst = list.map(record => Math.max(0, ...Object.values(record.phases).map(phase => phase?.maxMs || 0)));
    const phaseMedian = (name: FluidityPhaseName) => {
      const values = list.map(record => record.phases[name]?.maxMs).filter((value): value is number => typeof value === "number");
      return values.length ? median(values) : undefined;
    };
    const taps = list.map(record => record.tapToRouteMs).filter((value): value is number => typeof value === "number");
    const row: FluiditySummaryRow = {
      kind: list[0].kind,
      to: list[0].kind === "boot" ? "" : list[0].to,
      count: list.length,
      worstMedianMs: median(worst),
      worstP90Ms: percentile(worst, 0.9),
      withJankPct: Math.round((worst.filter(value => value > 50).length / list.length) * 100),
    };
    if (row.kind === "swipe") { row.dragMedianMs = phaseMedian("drag"); row.animMedianMs = phaseMedian("anim"); row.commitMedianMs = phaseMedian("commit"); }
    if (taps.length) row.tapMedianMs = median(taps);
    return row;
  }).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || b.count - a.count);
}
