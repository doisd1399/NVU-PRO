import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { enableNetwork } from "firebase/firestore";
import { db } from "../lib/firebase";
import { useWorkspaceNavigation } from "../hooks/useWorkspaceNavigation";
import { isSwipeIgnoredTarget } from "./WorkspaceSwipeNavigation";
import { setFluidityTag } from "../lib/fluidityMeter";
import { setPerfDataTap } from "../lib/perfTelemetry";
import { readBackgroundWorkState } from "../lib/backgroundWork";
import {
  AUTO_TEST_CIRCUITS, AUTO_TEST_DWELL_MS, AUTO_TEST_START_DELAY_MS, armAutoTestStep, autoTestBootStep, autoTestNetLabel,
  autoTestRecords, autoTestRoleLabel, autoTestSequence, buildAutoTestSwipe, readAutoTestPlan, saveAutoTestPlan,
  scoreAutoTestRecords, stopFluidityAutoTest, type AutoTestPlan, type AutoTestRun,
} from "../lib/fluidityAutoTest";
import { jsHeapMb, nativeDisplay, nativeMemory, startNativeFrames, stopNativeFrames, type NativeFrameWindow } from "../services/nativeFrameMetrics";
import { histPercentiles, type AutoTestMemory } from "../lib/fluidityAutoTest";
import { isPagerActive } from "../lib/pagerState";
import "./FluidityAutoTestRunner.css";

type Nav = ReturnType<typeof useWorkspaceNavigation>;

class AutoTestStop extends Error {}

const nextFrame = () => new Promise<number>(resolve => requestAnimationFrame(resolve));
/** Distância e duração fixas de cada arraste (fração da largura da tela, ms): sempre o mesmo gesto. */
const SWIPE_DISTANCE = 0.45;
const SWIPE_MS = 200;
/** Alturas (fração da tela) testadas para começar o arraste, na ordem; a primeira que funciona em cada página é repetida. */
const SWIPE_Y = [0.55, 0.42, 0.68, 0.3];

/**
 * Arraste programado pelo mesmo caminho do dedo: touchstart → touchmove a cada quadro → touchend, disparados no
 * elemento sob o ponto, que sobem até os ouvintes do WorkspaceSwipeNavigation. Devolve se o app reconheceu o arraste.
 */
async function dragOnce(target: Element, x0: number, y: number, dir: -1 | 1, width: number): Promise<boolean> {
  const identifier = 7001;
  const fire = (type: "touchstart" | "touchmove" | "touchend", x: number) => {
    const touch = new Touch({ identifier, target, clientX: x, clientY: y, pageX: x + scrollX, pageY: y + scrollY, screenX: x, screenY: y, radiusX: 11, radiusY: 11, rotationAngle: 0, force: 0.5 });
    const live = type === "touchend" ? [] : [touch];
    target.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, composed: true, touches: live, targetTouches: live, changedTouches: [touch] }));
  };
  const distance = dir * width * SWIPE_DISTANCE;
  fire("touchstart", x0);
  const begin = await nextFrame();
  let recognized = false, x = x0;
  for (;;) {
    const at = await nextFrame();
    const progress = Math.min(1, (at - begin) / SWIPE_MS);
    x = x0 + distance * (1 - (1 - progress) * (1 - progress));
    fire("touchmove", x);
    recognized ||= isPagerActive();
    if (progress >= 1) break;
  }
  fire("touchend", x);
  return recognized;
}

async function runStep(index: number, getNav: () => Nav, show: (text: string | null) => void, setWaiting: (plan: AutoTestPlan | null) => void) {
  const plan = readAutoTestPlan();
  if (!plan) return;
  const step = plan.steps[index];
  const total = plan.steps.length;
  const title = `Teste de fluidez ${index + 1}/${total} · ${autoTestRoleLabel[step.role]} · ${autoTestNetLabel[step.net]}`;
  let stopReason: string | null = null;
  const onTouch = (event: TouchEvent) => { if (event.isTrusted) stopReason = "Teste cancelado: a tela foi tocada durante a rodada."; };
  const onHidden = () => { if (document.hidden) stopReason = "Teste interrompido: o app saiu da tela (a tela apagou ou outro app abriu)."; };
  const check = () => { if (stopReason) throw new AutoTestStop(stopReason); };
  const wait = async (ms: number) => {
    const until = performance.now() + ms;
    while (performance.now() < until) { check(); await new Promise(resolve => setTimeout(resolve, Math.min(100, until - performance.now()))); }
    check();
  };
  const waitUntil = async (ready: () => boolean, ms: number) => {
    const until = performance.now() + ms;
    while (!ready()) { check(); if (performance.now() > until) return false; await new Promise(resolve => setTimeout(resolve, 50)); }
    return true;
  };
  const data: Array<[number, string, number, number]> = [];
  let wake: { release: () => Promise<void> } | null = null;
  let networkOff = step.net === "cache";
  const network = async () => { if (!networkOff) return; networkOff = false; try { await enableNetwork(db); } catch { /* segue */ } };
  document.addEventListener("touchstart", onTouch, { capture: true, passive: true });
  document.addEventListener("visibilitychange", onHidden);
  try {
    show(`${title}: abrindo o Painel. Não toque na tela.`);
    const opened = await waitUntil(() => {
      const nav = getNav();
      return Boolean(nav.currentUser) && nav.role === step.role && nav.active === "dashboard";
    }, 30_000);
    if (!opened) {
      const nav = getNav();
      throw new AutoTestStop(`O Painel do perfil ${autoTestRoleLabel[step.role]} não abriu em 30 s (aberto: ${nav.role || "?"} · ${nav.active || "fora da dock"}).`);
    }
    try { wake = await (navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request("screen") ?? null; } catch { wake = null; }
    const memoryAt = async (): Promise<AutoTestMemory> => {
      const native = await nativeMemory();
      return { jsHeapMb: jsHeapMb(), ...(native ? { pssMb: native.pssMb, javaHeapMb: native.javaHeapMb, nativeHeapMb: native.nativeHeapMb, deviceAvailMb: native.deviceAvailMb, lowRamDevice: native.lowRamDevice, pssSource: native.pssSource } : {}) };
    };
    const delay = step.delayMs ?? AUTO_TEST_START_DELAY_MS;
    const memoryStart = await memoryAt();
    await wait(delay);
    const nativeWindows: Array<NativeFrameWindow | null> = [];
    setPerfDataTap((label, docs, ms, readers) => { if (readers > 0) data.push([performance.now(), label, docs, ms]); });
    const moves = autoTestSequence();
    const spans: Array<{ start: number; end: number }> = [];
    const routeMs: number[] = [];
    const runStart = performance.now();
    for (let n = 0; n < moves.length; n += 1) {
      check();
      const move = moves[n];
      const active = getNav().active;
      if (active !== move.from) throw new AutoTestStop(`Arraste ${n + 1}: esperava a página ${move.from}, mas está em ${active || "fora da dock"}.`);
      const width = innerWidth, height = innerHeight;
      const x0 = Math.round(width * (move.dir < 0 ? 0.8 : 0.2));
      const heights = [plan.yByPage[move.from], ...SWIPE_Y].filter((value, at, list): value is number => typeof value === "number" && list.indexOf(value) === at);
      // Quadros do Android: liga antes do arraste (a chamada nativa não entra nos quadros medidos) e desliga no fim da chegada.
      const nativeOn = await startNativeFrames();
      const start = performance.now();
      let recognized = false;
      for (const fraction of heights) {
        const y = Math.round(height * fraction);
        const target = document.elementFromPoint(x0, y);
        if (!target || isSwipeIgnoredTarget(target)) continue;
        setFluidityTag(`auto:${plan.id}:${index}:${n}`);
        recognized = await dragOnce(target, x0, y, move.dir, width);
        setFluidityTag(null);
        if (recognized) { plan.yByPage[move.from] = fraction; break; }
        await wait(600);
      }
      if (!recognized) throw new AutoTestStop(`Arraste ${n + 1} (${move.from} → ${move.to}): o app não reconheceu o arraste.`);
      const released = performance.now();
      if (!await waitUntil(() => getNav().active === move.to, 15_000)) throw new AutoTestStop(`Arraste ${n + 1}: a página ${move.to} não abriu em 15 s.`);
      routeMs.push(Math.round(performance.now() - released));
      // O medidor fecha a chegada 1 s depois da troca; o aviso na tela só muda depois disso.
      await wait(1100);
      spans.push({ start, end: performance.now() });
      nativeWindows.push(nativeOn ? await stopNativeFrames() : null);
      const next = moves[n + 1];
      if (next) show(`${title}: volta ${next.circuit}/${AUTO_TEST_CIRCUITS} · arraste ${n + 2}/${moves.length}. Não toque na tela.`);
      await wait(Math.max(0, AUTO_TEST_DWELL_MS - 1100));
    }
    // Os quadros longos entram no registro do medidor 400 ms depois do fim de cada momento.
    await wait(800);
    const memoryEnd = await memoryAt();
    const display = await nativeDisplay();
    setPerfDataTap(null);
    const records = autoTestRecords(plan.id, index);
    const firstCount = moves.filter(move => move.circuit === 1).length;
    const pick = (from: number, to: number) => moves.slice(from, to).map((_, at) => records.get(from + at)).filter((record): record is NonNullable<typeof record> => Boolean(record));
    const work = readBackgroundWorkState().ran.filter(item => item.startedAt >= runStart);
    const run: AutoTestRun = {
      step,
      at: new Date().toISOString(),
      version: String(import.meta.env.VITE_NVU_RUNTIME_REVISION || ""),
      startDelayMs: delay,
      swipes: moves.map((move, n) => {
        const win = nativeWindows[n];
        return {
          ...buildAutoTestSwipe(n + 1, move, records.get(n), data, spans[n]), routeMs: routeMs[n],
          ...(win ? { native: { frames: win.frames, maxIntervalMs: win.maxIntervalMs, over50: win.over50, over100: win.over100, maxFrameMs: win.maxFrameMs, ...(win.worstStages ? { worstStages: win.worstStages } : {}), ...(win.blocked ? { blocked: win.blocked } : {}) } } : {}),
        };
      }),
      hz: [...records.values()].map(record => record.hz).find(Boolean),
      ...(display ? { display } : {}),
      memory: { start: memoryStart, end: memoryEnd },
      ...(nativeWindows.some(Boolean) ? { native: {
        swipes: nativeWindows.filter(Boolean).length,
        over50: nativeWindows.reduce((sum, win) => sum + (win?.over50 || 0), 0),
        over100: nativeWindows.reduce((sum, win) => sum + (win?.over100 || 0), 0),
        maxIntervalMs: nativeWindows.reduce((max, win) => Math.max(max, win?.maxIntervalMs || 0), 0),
        p: histPercentiles(nativeWindows.map(win => win?.hist), nativeWindows.reduce((max, win) => Math.max(max, win?.maxIntervalMs || 0), 0)),
      } } : {}),
      first: scoreAutoTestRecords(pick(0, firstCount)),
      later: scoreAutoTestRecords(pick(firstCount, moves.length)),
      data: { events: data.length, ms: Math.round(data.reduce((sum, item) => sum + item[3], 0)), docs: data.reduce((max, item) => Math.max(max, item[2]), 0) },
      work: { tasks: work.length, ms: Math.round(work.reduce((sum, item) => sum + item.totalMs, 0)) },
      ...(records.size < moves.length ? { note: `${moves.length - records.size} arrastes sem registro do medidor.` } : {}),
    };
    await network();
    const fresh = readAutoTestPlan();
    if (!fresh || fresh.id !== plan.id || fresh.status !== "running") { show(null); return; }
    fresh.runs.push(run);
    fresh.yByPage = { ...fresh.yByPage, ...plan.yByPage };
    const next = index + 1;
    if (next >= total) {
      fresh.status = "done";
      fresh.note = undefined;
      saveAutoTestPlan(fresh);
      show("Teste de fluidez concluído. A nota está em Painel Sênior › Medições de desempenho.");
      window.setTimeout(() => show(null), 8000);
      return;
    }
    if (fresh.steps[next].role === step.role) {
      show(`${title}: rodada concluída. Abrindo a próxima…`);
      // Dá tempo de o Firestore religado enviar o que ficou na fila antes de abrir o app de novo.
      await wait(1500);
      armAutoTestStep(fresh, next);
      return;
    }
    fresh.status = "waiting-role";
    fresh.index = index;
    saveAutoTestPlan(fresh);
    show(`Rodadas do perfil ${autoTestRoleLabel[step.role]} concluídas. Troque para o perfil ${autoTestRoleLabel[fresh.steps[next].role]}: o teste continua de lá.`);
    window.setTimeout(() => show(null), 10_000);
    setWaiting(fresh);
  } catch (error) {
    const reason = error instanceof AutoTestStop ? error.message : `Teste interrompido: ${error instanceof Error ? error.message : String(error)}`;
    stopFluidityAutoTest(reason);
    show(reason);
    window.setTimeout(() => show(null), 8000);
  } finally {
    setFluidityTag(null);
    setPerfDataTap(null);
    document.removeEventListener("touchstart", onTouch, { capture: true });
    document.removeEventListener("visibilitychange", onHidden);
    void wake?.release().catch(() => undefined);
    await network();
  }
}

let started = false;

/**
 * Executa o teste automático de fluidez quando esta abertura do app é uma rodada dele (ver lib/fluidityAutoTest.ts).
 * Fora do teste não faz nada além de ler uma chave local na abertura.
 */
export function FluidityAutoTestRunner() {
  const navigation = useWorkspaceNavigation();
  const latest = useRef(navigation);
  useLayoutEffect(() => { latest.current = navigation; });
  const [status, setStatus] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<AutoTestPlan | null>(() => {
    const plan = typeof window === "undefined" ? null : readAutoTestPlan();
    return plan?.status === "waiting-role" ? plan : null;
  });

  useEffect(() => {
    const index = autoTestBootStep();
    if (index === null || started) return;
    started = true;
    void runStep(index, () => latest.current, setStatus, setWaiting);
  }, []);

  const nextStep = waiting ? waiting.steps[waiting.index + 1] : null;
  const canContinue = Boolean(waiting && nextStep && navigation.currentUser && navigation.role === nextStep.role && navigation.active);

  return <>
    {status && <div className="nvu-autotest-pill" aria-live="polite" data-testid="fluidity-autotest-status">{status}</div>}
    {canContinue && waiting && nextStep && <div className="nvu-autotest-card" data-nvu-swipe-ignore="" data-testid="fluidity-autotest-continue">
      <strong>Teste de fluidez</strong>
      <span>Falta o perfil {autoTestRoleLabel[nextStep.role]} ({waiting.steps.length - waiting.index - 1} rodadas, cerca de 3 min). Deixe o celular parado, sem tocar na tela.</span>
      <div>
        <button type="button" onClick={() => armAutoTestStep(waiting, waiting.index + 1)}>Continuar teste</button>
        <button type="button" onClick={() => { stopFluidityAutoTest("Encerrado sem o outro perfil.", "done"); setWaiting(null); }}>Encerrar</button>
      </div>
    </div>}
  </>;
}
