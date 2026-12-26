/**
 * Teste automático de fluidez (1.0.716 B166). Painel Sênior › Medições de desempenho › Teste automático.
 *
 * Por que existe: as medições de sessões livres no aparelho variam mais que o efeito de cada correção (cada sessão tem
 * outro caminho, outro ritmo e outros dados chegando). Este teste repete sempre a mesma sequência, no próprio aparelho:
 *  - o app abre de novo no Painel/Central (primeira entrada de verdade em cada página);
 *  - espera sempre o mesmo tempo e faz 3 voltas pela dock (Painel → Perfil → Painel), 30 arrastes, com o próprio
 *    arraste do app (os mesmos eventos de toque que o dedo gera, no mesmo código), sempre na mesma velocidade;
 *  - em cada perfil roda duas vezes: com os dados do servidor chegando e só com o que já está salvo no aparelho
 *    (Firestore desligado nesta abertura). A diferença entre as duas mostra quanto do custo vem dos dados.
 * No fim de cada rodada guarda uma nota objetiva: quadros acima de 33, 50 e 100 ms no deslize (dedo e animação) e na
 * chegada (o primeiro segundo na página nova), separando a primeira volta das seguintes, e o que rodou nos quadros
 * longos (script, dados recebidos, trabalho de fundo). Tudo local; nenhum dado de pessoa, empresa ou viagem é guardado
 * e nada é gravado no servidor.
 */
import { allFluidityRecords, FRAME_BUCKETS, phasePercentiles, type FluidityRecord } from "./fluidityMeter";
import { readBackgroundWorkState } from "./backgroundWork";
import { workspaceDockTarget, type WorkspaceDockRole } from "./workspaceDock";
import { WORKSPACE_PAGES } from "./workspacePager";

export type AutoTestRole = WorkspaceDockRole;
/** `delayMs`: do Painel visível até o primeiro arraste (B167: 300 ms, navegar logo ao abrir; antes 3 s). */
export type AutoTestStep = { role: AutoTestRole; net: "server" | "cache"; delayMs?: number };
export type AutoTestScore = {
  swipes: number;
  /** Deslize: dedo na tela + animação depois de soltar. */
  slideFrames: number; slide33: number; slide50: number; slide100: number; slideMaxMs: number;
  /** B167: quadros da tela perdidos e percentis dos intervalos entre quadros (ms), deslize e chegada. */
  slideDropped?: number; slideP?: [number, number, number, number];
  /** Chegada: a troca de página e o primeiro segundo nela. */
  arriveFrames: number; arrive33: number; arrive50: number; arrive100: number; arriveMaxMs: number;
  arriveDropped?: number; arriveP?: [number, number, number, number];
  /** B167: toque até o quadro que já mostra o arraste (mediana e pior, ms). */
  touchMedianMs?: number; touchMaxMs?: number;
};
export type AutoTestSwipe = {
  n: number; circuit: number; from: string; to: string;
  /** Do dedo solto até o app assumir a página nova (a troca de rota terminou), medido a cada 50 ms. */
  routeMs?: number;
  /** Pior quadro de cada fase (ms). */
  dragMs: number; animMs: number; arriveMs: number;
  slide33: number; slide50: number; arrive33: number; arrive50: number; arrive100: number;
  /** Quadros longos: "fase início+duração ms · script X ms · desenho Y ms · maior script". */
  long: string[];
  /** B167: toque até o quadro que já mostra o arraste; primeira entrada na página desde a abertura. */
  touchMs?: number;
  firstVisit?: boolean;
  /** B167: quadros vistos pelo Android (FrameMetrics) do começo do arraste até o fim da chegada. */
  native?: { frames: number; maxIntervalMs: number; over50: number; over100: number; maxFrameMs: number; worstStages?: Record<string, number>; blocked?: { ms: number; stack: string } };
  /** Respostas de dados e trabalho de fundo que rodaram durante este arraste e o primeiro segundo da chegada. */
  data: string[];
  work: string[];
};
export type AutoTestRun = {
  step: AutoTestStep;
  at: string;
  version: string;
  /** Do Painel aparecer até o primeiro arraste (fixo). */
  startDelayMs: number;
  swipes: AutoTestSwipe[];
  first: AutoTestScore;
  later: AutoTestScore;
  data: { events: number; ms: number; docs: number };
  work: { tasks: number; ms: number };
  note?: string;
  /** B167: frequência da tela, memória no começo e no fim da rodada, e totais do Android (FrameMetrics). */
  hz?: number;
  /** B172: taxa da tela no Android durante a rodada (atual, aceitas, pedida pelo app). */
  display?: { hz: number; supported: number[]; requested: number; powerSave: boolean };
  memory?: { start: AutoTestMemory; end: AutoTestMemory };
  native?: { swipes: number; over50: number; over100: number; maxIntervalMs: number; p: [number, number, number, number] };
};
export type AutoTestMemory = { jsHeapMb: number | null; pssMb?: number; javaHeapMb?: number; nativeHeapMb?: number; deviceAvailMb?: number; lowRamDevice?: boolean; pssSource?: string };
export type AutoTestPlan = {
  v: 1;
  id: string;
  createdAt: string;
  steps: AutoTestStep[];
  index: number;
  /** A próxima abertura do app é a rodada `index`. */
  armed: boolean;
  status: "running" | "waiting-role" | "done" | "aborted";
  note?: string;
  /** Altura (fração da tela) onde o arraste começa em cada página: escolhida na primeira vez e repetida depois. */
  yByPage: Record<string, number>;
  runs: AutoTestRun[];
};

export const AUTO_TEST_KEY = "nvu.perf.autotest.v1";
export const AUTO_TEST_OFFLINE_KEY = "nvu.perf.autotest.offline";
export const AUTO_TEST_CIRCUITS = 3;
/** Do Painel visível até o primeiro arraste (B167: navegar logo ao abrir, como uma pessoa faz). */
export const AUTO_TEST_START_DELAY_MS = 300;
/** Depois que a página nova assume: o medidor fecha a chegada em 1 s; o próximo arraste começa 1,5 s depois. */
export const AUTO_TEST_DWELL_MS = 1500;

export const autoTestRoleLabel: Record<AutoTestRole, string> = { admin: "Administrador", driver: "Motorista" };
export const autoTestNetLabel: Record<AutoTestStep["net"], string> = { server: "com dados do servidor", cache: "só dados salvos no aparelho" };

export function readAutoTestPlan(): AutoTestPlan | null {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(AUTO_TEST_KEY) || "null");
    return parsed && parsed.v === 1 && Array.isArray(parsed.steps) ? parsed as AutoTestPlan : null;
  } catch {
    return null;
  }
}

export function saveAutoTestPlan(plan: AutoTestPlan): void {
  try { window.localStorage.setItem(AUTO_TEST_KEY, JSON.stringify(plan)); } catch { /* opcional */ }
}

export function autoTestDashboardPath(role: AutoTestRole): string {
  return workspaceDockTarget(role, "dashboard")?.pathname || (role === "admin" ? "/admin/fleet" : "/driver/profile");
}

/** Prepara a rodada `index` e abre o app de novo no Painel/Central do perfil dela. */
export function armAutoTestStep(plan: AutoTestPlan, index: number): void {
  const step = plan.steps[index];
  plan.index = index;
  plan.armed = true;
  plan.status = "running";
  plan.note = undefined;
  saveAutoTestPlan(plan);
  try {
    if (step.net === "cache") window.localStorage.setItem(AUTO_TEST_OFFLINE_KEY, "1");
    else window.localStorage.removeItem(AUTO_TEST_OFFLINE_KEY);
  } catch { /* opcional */ }
  window.location.replace(autoTestDashboardPath(step.role));
}

/** Começa no perfil atual (duas rodadas) e depois no outro perfil (mais duas, depois da troca de perfil). */
export function startFluidityAutoTest(role: AutoTestRole): void {
  const other: AutoTestRole = role === "admin" ? "driver" : "admin";
  const plan: AutoTestPlan = {
    v: 1,
    id: Date.now().toString(36),
    createdAt: new Date().toISOString(),
    steps: [{ role, net: "server", delayMs: AUTO_TEST_START_DELAY_MS }, { role, net: "cache", delayMs: AUTO_TEST_START_DELAY_MS },
      { role: other, net: "server", delayMs: AUTO_TEST_START_DELAY_MS }, { role: other, net: "cache", delayMs: AUTO_TEST_START_DELAY_MS }],
    index: 0,
    armed: false,
    status: "running",
    yByPage: {},
    runs: [],
  };
  armAutoTestStep(plan, 0);
}

export function stopFluidityAutoTest(note: string, status: "aborted" | "done" = "aborted"): void {
  try { window.localStorage.removeItem(AUTO_TEST_OFFLINE_KEY); } catch { /* opcional */ }
  const plan = readAutoTestPlan();
  if (!plan) return;
  plan.armed = false;
  plan.status = status;
  plan.note = note;
  saveAutoTestPlan(plan);
}

export function clearFluidityAutoTest(): void {
  try {
    window.localStorage.removeItem(AUTO_TEST_KEY);
    window.localStorage.removeItem(AUTO_TEST_OFFLINE_KEY);
  } catch { /* opcional */ }
}

/**
 * Lido uma vez, na carga do módulo: esta abertura é uma rodada do teste? A marca vale para uma abertura só; uma rodada
 * que estava em andamento e não terminou (app fechado, tela apagada, recarga) fica registrada como interrompida.
 */
function consumeBootStep(): number | null {
  if (typeof window === "undefined") return null;
  const plan = readAutoTestPlan();
  if (!plan || plan.status !== "running") return null;
  if (!plan.armed) {
    plan.status = "aborted";
    plan.note = `Rodada ${plan.index + 1} interrompida (o app fechou ou abriu de novo no meio).`;
    saveAutoTestPlan(plan);
    return null;
  }
  plan.armed = false;
  saveAutoTestPlan(plan);
  return plan.index;
}
const bootStep = consumeBootStep();

/** Rodada desta abertura (ou null). */
export function autoTestBootStep(): number | null {
  return bootStep;
}

/** Sequência de uma rodada: em cada volta, Painel → … → Perfil e de volta ao Painel. dir −1 = dedo para a esquerda. */
export function autoTestSequence(circuits = AUTO_TEST_CIRCUITS) {
  const moves: Array<{ circuit: number; from: string; to: string; dir: -1 | 1 }> = [];
  const last = WORKSPACE_PAGES.length - 1;
  for (let circuit = 1; circuit <= circuits; circuit += 1) {
    for (let index = 0; index < last; index += 1) moves.push({ circuit, from: WORKSPACE_PAGES[index], to: WORKSPACE_PAGES[index + 1], dir: -1 });
    for (let index = last; index > 0; index -= 1) moves.push({ circuit, from: WORKSPACE_PAGES[index], to: WORKSPACE_PAGES[index - 1], dir: 1 });
  }
  return moves;
}

const emptyScore = (): AutoTestScore => ({
  swipes: 0, slideFrames: 0, slide33: 0, slide50: 0, slide100: 0, slideMaxMs: 0,
  arriveFrames: 0, arrive33: 0, arrive50: 0, arrive100: 0, arriveMaxMs: 0,
});

/** Junta o registro do medidor deste arraste com os dados e o trabalho de fundo que rodaram na mesma janela. */
export function buildAutoTestSwipe(
  n: number,
  move: { circuit: number; from: string; to: string },
  record: FluidityRecord | undefined,
  data: Array<[number, string, number, number]>,
  span: { start: number; end: number },
): AutoTestSwipe {
  const drag = record?.phases.drag, anim = record?.phases.anim, commit = record?.phases.commit;
  const slideEnd = (drag?.durationMs || 0) + (anim?.durationMs || 0);
  const long = (record?.longFrames || []).slice().sort((a, b) => a[0] - b[0]).map(([start, duration, , script, render, top]) =>
    `${start < slideEnd ? "deslize" : "chegada"} ${start}+${duration} ms · script ${script} · desenho ${render ?? "?"}${top ? ` · ${top}` : ""}`);
  const work = readBackgroundWorkState().ran
    .filter(item => item.startedAt >= span.start && item.startedAt <= span.end)
    .map(item => `${item.label} ${item.syncMs}/${item.totalMs} ms`);
  return {
    n, circuit: move.circuit, from: move.from, to: move.to,
    dragMs: drag?.maxMs || 0, animMs: anim?.maxMs || 0, arriveMs: commit?.maxMs || 0,
    slide33: (drag?.over33 || 0) + (anim?.over33 || 0),
    slide50: (drag?.over50 || 0) + (anim?.over50 || 0),
    arrive33: commit?.over33 || 0, arrive50: commit?.over50 || 0, arrive100: commit?.over100 || 0,
    long,
    ...(typeof record?.touchToPaintMs === "number" ? { touchMs: record.touchToPaintMs } : {}),
    ...(record?.firstVisit ? { firstVisit: true } : {}),
    data: data.filter(([at]) => at >= span.start && at <= span.end).map(([at, label, docs, ms]) => `${Math.round(at - span.start)} ms · ${label} · ${docs} docs · ${ms} ms`),
    work,
  };
}

/** Soma as faixas de intervalos de várias fases e devolve P50/P90/P95/P99 (limite superior da faixa, ms). */
export function histPercentiles(hists: Array<number[] | undefined>, maxMs: number): [number, number, number, number] {
  const total = FRAME_BUCKETS.map((_, at) => hists.reduce((sum, hist) => sum + (hist?.[at] || 0), 0));
  return [0.5, 0.9, 0.95, 0.99].map(p => phasePercentiles({ frames: 0, maxMs, over50: 0, over100: 0, jankMs: 0, durationMs: 0, hist: total })[`p${Math.round(p * 100)}` as "p50"]) as [number, number, number, number];
}

export function scoreAutoTestRecords(records: FluidityRecord[]): AutoTestScore {
  const score = emptyScore();
  const slideHist: Array<number[] | undefined> = [], arriveHist: Array<number[] | undefined> = [];
  const touches: number[] = [];
  let slideDropped = 0, arriveDropped = 0;
  for (const record of records) {
    score.swipes += 1;
    if (typeof record.touchToPaintMs === "number") touches.push(record.touchToPaintMs);
    for (const name of ["drag", "anim"] as const) { slideHist.push(record.phases[name]?.hist); slideDropped += record.phases[name]?.dropped || 0; }
    arriveHist.push(record.phases.commit?.hist);
    arriveDropped += record.phases.commit?.dropped || 0;
    for (const name of ["drag", "anim"] as const) {
      const phase = record.phases[name];
      if (!phase) continue;
      score.slideFrames += phase.frames;
      score.slide33 += phase.over33 || 0;
      score.slide50 += phase.over50;
      score.slide100 += phase.over100;
      score.slideMaxMs = Math.max(score.slideMaxMs, phase.maxMs);
    }
    const commit = record.phases.commit;
    if (commit) {
      score.arriveFrames += commit.frames;
      score.arrive33 += commit.over33 || 0;
      score.arrive50 += commit.over50;
      score.arrive100 += commit.over100;
      score.arriveMaxMs = Math.max(score.arriveMaxMs, commit.maxMs);
    }
  }
  if (slideHist.some(Boolean)) { score.slideP = histPercentiles(slideHist, score.slideMaxMs); score.slideDropped = slideDropped; }
  if (arriveHist.some(Boolean)) { score.arriveP = histPercentiles(arriveHist, score.arriveMaxMs); score.arriveDropped = arriveDropped; }
  if (touches.length) {
    const sorted = [...touches].sort((a, b) => a - b);
    score.touchMedianMs = sorted[Math.floor((sorted.length - 1) / 2)];
    score.touchMaxMs = sorted[sorted.length - 1];
  }
  return score;
}

/** Registros do medidor que este teste provocou (marcados com `planId:rodada:arraste`). */
export function autoTestRecords(planId: string, index: number): Map<number, FluidityRecord> {
  const prefix = `auto:${planId}:${index}:`;
  const found = new Map<number, FluidityRecord>();
  for (const record of allFluidityRecords()) {
    if (record.kind !== "swipe" || !record.tag?.startsWith(prefix)) continue;
    found.set(Number(record.tag.slice(prefix.length)), record);
  }
  return found;
}

/** Meta do passo 2: nenhum quadro acima de 50 ms no deslize, nenhum acima de 100 ms na chegada, 1ª volta igual às outras. */
export function autoTestTarget(run: AutoTestRun) {
  const slide = run.first.slide50 + run.later.slide50 === 0;
  const arrive = run.first.arrive100 + run.later.arrive100 === 0;
  const perSwipe = (score: AutoTestScore) => score.swipes ? (score.slide50 + score.arrive50) / score.swipes : 0;
  // "Igual": a 1ª volta não pode ter mais quadros acima de 50 ms por arraste que as seguintes (folga de meio quadro por arraste).
  const firstLikeLater = perSwipe(run.first) <= perSwipe(run.later) + 0.5;
  return { slide, arrive, firstLikeLater, ok: slide && arrive && firstLikeLater };
}
