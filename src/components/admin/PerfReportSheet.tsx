import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ManagementDialog } from "./management/ManagementDialog";
import { clearPerfSessions, exportPerfReport, readPerfSessions, type PerfSessionRecord } from "../../lib/perfTelemetry";
import { isBackgroundWorkPaused, setBackgroundWorkPaused } from "../../lib/backgroundWork";
import { summarizeFluidity, type FluiditySummaryRow } from "../../lib/fluidityMeter";
import { functions } from "../../lib/firebase";
import { httpsCallable } from "../../lib/regionalCallable";
import {
  armAutoTestStep, autoTestNetLabel, autoTestRoleLabel, autoTestTarget, clearFluidityAutoTest, readAutoTestPlan, startFluidityAutoTest, stopFluidityAutoTest,
  type AutoTestPlan, type AutoTestRun, type AutoTestScore,
} from "../../lib/fluidityAutoTest";
import "./management/ManagementDashboard.css";
import "./management/OperationInfoSheet.css";
import "./management/SeniorSheets.css";
import "./SeniorRota.css";

const seconds = (ms: number) => `${(ms / 1000).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
const fluidityKindLabel: Record<string, string> = { swipe: "Arraste para", dock: "Dock para", resume: "Volta ao app em", boot: "Abertura (8 s)" };
const fluidityLine = (row: FluiditySummaryRow) => [
  `${row.count}×`,
  `pior quadro ${row.worstMedianMs} ms (90%: ${row.worstP90Ms} ms)`,
  `${row.withJankPct}% com travada`,
  row.kind === "swipe" ? `arraste ${row.dragMedianMs ?? "—"} · soltar ${row.animMedianMs ?? "—"} · troca ${row.commitMedianMs ?? "—"} ms` : "",
  row.tapMedianMs != null ? `toque→página ${row.tapMedianMs} ms` : "",
].filter(Boolean).join(" · ");
const launchLabel: Record<string, string> = { cold: "a frio", reload: "recarga", "restored-after-background": "volta (o Android tinha fechado)" };

/** Copia mesmo onde a área de transferência assíncrona não está disponível (WebView antigo). */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* tenta o modo antigo */ }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

type BackfillPage = { scanned: number; needingStamp: number; stamped: number; nextCursor: string | null };
type BackfillRun = { dryRun: boolean; running: boolean; scanned: number; needing: number; stamped: number; pages: number; error?: string };

/**
 * Data das viagens: grava em cada viagem antiga a data que decide o dia/semana/mês dela (metricAt), para a Central
 * buscar só o período escolhido. O ensaio só conta; o preenchimento grava em páginas de até 400 e pode ser repetido
 * (o que já tem a data é pulado).
 */
function TripDateBackfill() {
  const [run, setRun] = useState<BackfillRun | null>(null);
  const [rehearsed, setRehearsed] = useState(false);
  const start = async (dryRun: boolean) => {
    if (!dryRun && !window.confirm("Gravar a data em todas as viagens que ainda não têm? Nada mais é alterado nas viagens.")) return;
    const call = httpsCallable<{ dryRun: boolean; pageSize: number; cursor?: string }, BackfillPage>(functions, "backfillTripMetricAt");
    let state: BackfillRun = { dryRun, running: true, scanned: 0, needing: 0, stamped: 0, pages: 0 };
    setRun(state);
    let cursor: string | null = "";
    try {
      do {
        const { data: page } = await call({ dryRun, pageSize: 400, ...(cursor ? { cursor } : {}) });
        state = { ...state, scanned: state.scanned + page.scanned, needing: state.needing + page.needingStamp, stamped: state.stamped + page.stamped, pages: state.pages + 1 };
        setRun(state);
        cursor = page.nextCursor;
      } while (cursor);
      setRun({ ...state, running: false });
      if (dryRun) setRehearsed(true);
    } catch (error) {
      setRun({ ...state, running: false, error: error instanceof Error ? error.message : String(error) });
    }
  };
  const busy = !!run?.running;
  return (
    <section className="nvu-senior-group" aria-label="Data das viagens" data-testid="senior-trip-date-backfill">
      <h3>Data das viagens (busca por período)</h3>
      <p className="nvu-perf-hint">O ensaio só conta as viagens sem a data; não grava nada. Depois do ensaio, o preenchimento grava a data nessas viagens.</p>
      {run && <p className="nvu-perf-hint" data-testid="senior-trip-date-backfill-result">
        {run.dryRun ? "Ensaio" : "Preenchimento"}{run.running ? " em andamento" : run.error ? " parou" : " concluído"}: {run.scanned.toLocaleString("pt-BR")} viagens lidas · {run.needing.toLocaleString("pt-BR")} sem a data{run.dryRun ? "" : ` · ${run.stamped.toLocaleString("pt-BR")} gravadas`} · {run.pages} páginas{run.error ? ` · erro: ${run.error}` : ""}
      </p>}
      <div className="nvu-perf-actions">
        <button type="button" className="nvu-senior-action" disabled={busy} data-testid="senior-trip-date-rehearse" onClick={() => void start(true)}><span><strong>Ensaiar (só contar)</strong></span></button>
        <button type="button" className="nvu-senior-action" disabled={busy || !rehearsed} data-testid="senior-trip-date-fill" onClick={() => void start(false)}><span><strong>Preencher</strong></span></button>
      </div>
    </section>
  );
}

const median = (values: number[]) => { const sorted = values.slice().sort((a, b) => a - b); return sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : 0; };
const scoreLine = (score: AutoTestScore) => `deslize ${score.slide33} >33 ms · ${score.slide50} >50 ms · pior ${score.slideMaxMs} ms | chegada ${score.arrive33} >33 ms · ${score.arrive50} >50 ms · ${score.arrive100} >100 ms · pior ${score.arriveMaxMs} ms`;
const planStatus: Record<AutoTestPlan["status"], string> = { running: "em andamento", "waiting-role": "esperando a troca de perfil", done: "concluído", aborted: "interrompido" };

function AutoTestRunView({ run, number }: { run: AutoTestRun; number: number }) {
  const target = autoTestTarget(run);
  const worst = run.swipes.slice().sort((a, b) => Math.max(b.arriveMs, b.dragMs, b.animMs) - Math.max(a.arriveMs, a.dragMs, a.animMs)).slice(0, 4);
  return <li>
    <strong>{number}. {autoTestRoleLabel[run.step.role]} · {autoTestNetLabel[run.step.net]} · meta {target.ok ? "atingida" : "não atingida"}</strong>
    <span>1ª volta ({run.first.swipes} arrastes): {scoreLine(run.first)}</span>
    <span>Voltas seguintes ({run.later.swipes}): {scoreLine(run.later)}</span>
    <span>Meta: deslize sem quadro &gt;50 ms {target.slide ? "✓" : "✗"} · chegada sem quadro &gt;100 ms {target.arrive ? "✓" : "✗"} · 1ª volta igual às outras {target.firstLikeLater ? "✓" : "✗"}</span>
    <span>Troca de página (dedo solto → página nova): mediana {median(run.swipes.map(item => item.routeMs ?? 0))} ms · pior {Math.max(0, ...run.swipes.map(item => item.routeMs ?? 0))} ms</span>
    {(run.later.slideP || run.later.touchMedianMs != null) && <span>
      Intervalo entre quadros P50/P90/P95/P99{run.hz ? ` (tela ${run.hz} Hz)` : ""}: deslize {(run.later.slideP || run.first.slideP || []).join("/")} ms · chegada {(run.later.arriveP || run.first.arriveP || []).join("/")} ms · quadros perdidos {(run.first.slideDropped || 0) + (run.later.slideDropped || 0)} + {(run.first.arriveDropped || 0) + (run.later.arriveDropped || 0)}{run.later.touchMedianMs != null ? ` · toque → resposta: mediana ${run.later.touchMedianMs} ms, pior ${Math.max(run.first.touchMaxMs || 0, run.later.touchMaxMs || 0)} ms` : ""}
    </span>}
    {run.native && <span>Android (FrameMetrics): {run.native.swipes} arrastes · {run.native.over50} intervalos &gt;50 ms · {run.native.over100} &gt;100 ms · pior {run.native.maxIntervalMs} ms · P50/P90/P95/P99 {run.native.p.join("/")} ms</span>}
    {run.display && <span>Tela: {run.display.hz} Hz · pedido {run.display.requested || "do sistema"}{run.display.requested ? " Hz" : ""} · aceita {run.display.supported.join("/")} Hz{run.display.powerSave ? " · economia de bateria ligada" : ""}</span>}
    {run.memory && <span>Memória: JS (aprox.) {run.memory.start.jsHeapMb ?? "?"} → {run.memory.end.jsHeapMb ?? "?"} MB{run.memory.end.pssMb != null ? ` · processo ${run.memory.start.pssMb ?? "?"} → ${run.memory.end.pssMb} MB (sem o processo do WebView${run.memory.end.pssSource === "debug" ? "" : ", leitura limitada pelo Android"})` : ""}{run.memory.end.javaHeapMb != null ? ` · Java ${run.memory.start.javaHeapMb ?? "?"} → ${run.memory.end.javaHeapMb} MB · nativa ${run.memory.start.nativeHeapMb ?? "?"} → ${run.memory.end.nativeHeapMb ?? "?"} MB` : ""}{run.memory.end.deviceAvailMb != null ? ` · livre no aparelho ${run.memory.end.deviceAvailMb} MB` : ""}</span>}
    <span>Dados recebidos: {run.data.events} respostas · {run.data.ms} ms · trabalho de fundo: {run.work.tasks} tarefas · {run.work.ms} ms</span>
    {worst.map(item => <span key={item.n} className="nvu-perf-script">
      Arraste {item.n} ({item.from} → {item.to}): dedo {item.dragMs} · soltar {item.animMs} · chegada {item.arriveMs} ms{item.routeMs != null ? ` · troca em ${item.routeMs} ms` : ""}{item.long[0] ? ` · ${item.long[0]}` : ""}{item.data.length ? ` · dados: ${item.data.length}` : ""}
    </span>)}
    {run.note && <span>{run.note}</span>}
  </li>;
}

/** B166: teste automático de fluidez — sempre a mesma sequência de arrastes, com nota objetiva no fim. */
function FluidityAutoTest({ activeRole }: { activeRole: "admin" | "driver" }) {
  const [plan, setPlan] = useState<AutoTestPlan | null>(() => readAutoTestPlan());
  const busy = plan?.status === "running";
  const roles = Array.from(new Set((plan?.runs || []).map(run => run.step.role)));
  return (
    <section className="nvu-senior-group" aria-label="Teste automático de fluidez" data-testid="senior-fluidity-autotest">
      <h3>Teste automático de fluidez</h3>
      <p className="nvu-perf-hint">O app abre de novo no Painel e faz sozinho 3 voltas pela dock (30 arrastes, sempre iguais), duas vezes neste perfil: com os dados do servidor chegando e só com os dados já salvos no aparelho. Depois, troque de perfil e toque em Continuar para as outras duas rodadas. Começa 0,3 s depois de o Painel aparecer (como quem abre o app e já navega). Cada rodada leva cerca de 80 s: deixe o celular parado, sem tocar na tela, e com o tempo para apagar a tela em 2 min ou mais. Tocar na tela cancela o teste.</p>
      {plan && <p className="nvu-perf-hint" data-testid="senior-fluidity-autotest-status">Teste de {new Date(plan.createdAt).toLocaleString("pt-BR")}: {planStatus[plan.status]} · {plan.runs.length} de {plan.steps.length} rodadas{plan.note ? ` · ${plan.note}` : ""}</p>}
      {plan?.runs.length ? <ul className="nvu-perf-list">{plan.runs.map((run, index) => <AutoTestRunView key={index} run={run} number={index + 1} />)}</ul> : null}
      {roles.map(role => {
        const server = plan?.runs.find(run => run.step.role === role && run.step.net === "server");
        const cache = plan?.runs.find(run => run.step.role === role && run.step.net === "cache");
        if (!server || !cache) return null;
        const arrive = (run: AutoTestRun) => run.first.arrive50 + run.later.arrive50;
        const slide = (run: AutoTestRun) => run.first.slide50 + run.later.slide50;
        return <p key={role} className="nvu-perf-hint">{autoTestRoleLabel[role]}: quadros &gt;50 ms com servidor × só dados salvos — chegada {arrive(server)} × {arrive(cache)}, deslize {slide(server)} × {slide(cache)}. A diferença é o custo dos dados chegando; o que sobra sem servidor é desenho.</p>;
      })}
      <div className="nvu-perf-actions">
        <button type="button" className="nvu-senior-action" disabled={busy} data-testid="senior-fluidity-autotest-start" onClick={() => {
          if (!window.confirm("O app vai abrir de novo e arrastar sozinho pela dock por cerca de 3 minutos. Não toque na tela até o aviso de rodada concluída. Começar?")) return;
          startFluidityAutoTest(activeRole);
        }}><span><strong>Iniciar teste automático</strong></span></button>
        {plan && plan.status !== "running" && <button type="button" className="nvu-senior-action" onClick={() => { clearFluidityAutoTest(); setPlan(null); }}><span><strong>Apagar resultado</strong></span></button>}
        {plan?.status === "waiting-role" && plan.steps[plan.index + 1]?.role === activeRole && <button type="button" className="nvu-senior-action" onClick={() => armAutoTestStep(plan, plan.index + 1)}><span><strong>Continuar teste neste perfil</strong></span></button>}
        {busy && <button type="button" className="nvu-senior-action" onClick={() => { stopFluidityAutoTest("Encerrado no Painel Sênior."); setPlan(readAutoTestPlan()); }}><span><strong>Encerrar teste</strong></span></button>}
      </div>
    </section>
  );
}

/**
 * Painel Sênior › Opções › Medições de desempenho: o que aconteceu nesta abertura do app, na própria tela (dá para
 * mandar um print) e para copiar. Tudo local; nada é enviado.
 */
export function PerfReportSheet({ onClose, activeRole = "admin" }: { onClose: () => void; activeRole?: "admin" | "driver" }) {
  const [tick, setTick] = useState(0);
  const [paused, setPaused] = useState(isBackgroundWorkPaused);
  const [showRaw, setShowRaw] = useState(false);
  const sessions = useMemo(() => readPerfSessions(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const session: PerfSessionRecord | undefined = sessions[sessions.length - 1];
  const report = useMemo(() => (showRaw ? exportPerfReport() : ""), [showRaw, tick]);
  const fluidity = useMemo(() => summarizeFluidity(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const slowTaps = (session?.interactions || []).filter(item => item.type !== "pointerup").slice().sort((a, b) => b.durationMs - a.durationMs).slice(0, 6);
  const frames = [...(session?.longFrames || []), ...(session?.lateLongFrames || [])].sort((a, b) => b.durationMs - a.durationMs).slice(0, 6);
  const work = session?.backgroundWork || [];
  const workMs = work.reduce((total, item) => total + item.totalMs, 0);
  const allData = session?.dataSnapshots || [];
  // Entradas sem leitor registram a escuta do apelido legado que nao foi aberta (coberta pela fonte canonica).
  const data = allData.filter(item => item.readers > 0);
  const aliasCovered = allData.some(item => item.readers === 0);
  const dataMs = data.reduce((total, item) => total + item.ms, 0);
  const dataDocs = data.reduce((max, item) => Math.max(max, item.docs), 0);

  return (
    <ManagementDialog title="Medições de desempenho" variant="sheet" skin="rota" onClose={onClose}>
      <div className="nvu-senior-sheet nvu-perf-sheet" data-testid="senior-perf-sheet">
        <p className="nvu-perf-hint">Para medir: toque em Apagar, feche o app pelos recentes, abra de novo, faça o caminho que atrasa e volte aqui. Os tempos contam a partir da abertura do app.</p>
        {!session ? <p className="nvu-perf-hint">Ainda não há medições neste aparelho.</p> : <>
          <section className="nvu-senior-group" aria-label="Abertura">
            <h3>Esta abertura</h3>
            <dl className="nvu-perf-grid">
              <div><dt>Versão</dt><dd>{session.appVersion}</dd></div>
              <div><dt>Abertura</dt><dd>{launchLabel[session.launchKind] || session.launchKind}</dd></div>
              <div><dt>Primeira tela</dt><dd>{session.firstScreenMs != null ? seconds(session.firstScreenMs) : "—"}</dd></div>
              <div><dt>Abertura concluída</dt><dd>{session.settledMs != null ? seconds(session.settledMs) : "—"}</dd></div>
              <div><dt>Travadas (12 s)</dt><dd>{session.bootLongTasks.count} · {session.bootLongTasks.totalMs} ms · maior {session.bootLongTasks.maxMs} ms</dd></div>
              <div><dt>Aparelho</dt><dd>{session.cpuCores ?? "?"} núcleos · {session.deviceMemoryGb ?? "?"} GB</dd></div>
              <div><dt>Histórico de viagens</dt><dd>{data.length ? `${dataDocs} viagens · ${data.length} respostas · ${dataMs} ms${aliasCovered ? " · sem repetição" : ""}` : "—"}</dd></div>
              <div><dt>Toques recebidos</dt><dd>{session.taps?.length ? `${session.taps.length} · primeiro em ${seconds(session.taps[0][0])}` : "—"}</dd></div>
              <div><dt>Trabalho de fundo</dt><dd>{session.backgroundPaused ? "pausado (teste)" : `${work.length} tarefas · ${workMs} ms`}</dd></div>
            </dl>
          </section>
          <section className="nvu-senior-group" aria-label="Toques mais lentos">
            <h3>Toques mais lentos</h3>
            {slowTaps.length ? <ul className="nvu-perf-list">{slowTaps.map((tap, index) => <li key={index}>
              <strong>{tap.durationMs} ms</strong><span>{tap.target} · espera {tap.inputDelayMs} ms · aos {seconds(tap.atMs)}</span>
            </li>)}</ul> : <p className="nvu-perf-hint">Nenhum toque acima de 16 ms (ou o WebView não informa).</p>}
          </section>
          <section className="nvu-senior-group" aria-label="Maiores travadas">
            <h3>Maiores travadas e o que rodou</h3>
            {frames.length ? <ul className="nvu-perf-list">{frames.map((frame, index) => <li key={index}>
              <strong>{frame.durationMs} ms</strong>
              <span>aos {seconds(frame.atMs)} · bloqueou {frame.blockingMs} ms · desenho {frame.styleLayoutMs} ms</span>
              {frame.scripts.slice(0, 2).map((script, at) => <span key={at} className="nvu-perf-script">{script.ms} ms · {script.source} · {script.invoker}</span>)}
            </li>)}</ul> : <p className="nvu-perf-hint">Sem travadas acima de 120 ms nos primeiros 30 s nem acima de 200 ms depois (ou o WebView não informa).</p>}
          </section>
        </>}
        <section className="nvu-senior-group" aria-label="Fluidez" data-testid="senior-perf-fluidity">
          <h3>Fluidez por gesto</h3>
          <p className="nvu-perf-hint">Quadros medidos em cada arraste, toque na dock, abertura e volta ao app. Abaixo de 50 ms o olho não percebe travada.</p>
          {fluidity.length ? <ul className="nvu-perf-list">{fluidity.map((row, index) => <li key={index}>
            <strong>{fluidityKindLabel[row.kind] || row.kind}{row.to ? ` ${row.to}` : ""}</strong><span>{fluidityLine(row)}</span>
          </li>)}</ul> : <p className="nvu-perf-hint">Ainda sem gestos medidos neste aparelho.</p>}
        </section>
        <FluidityAutoTest activeRole={activeRole} />
        <section className="nvu-senior-group" aria-label="Teste">
          <h3>Teste</h3>
          <label className="nvu-senior-action nvu-perf-toggle">
            <span><strong>Pausar trabalho em segundo plano</strong><small>Vale na próxima abertura. As páginas passam a montar no toque. Desligue depois do teste.</small></span>
            <input type="checkbox" checked={paused} onChange={event => { setBackgroundWorkPaused(event.target.checked); setPaused(event.target.checked); }} />
          </label>
        </section>
        <TripDateBackfill />
        <div className="nvu-perf-actions">
          <button type="button" className="nvu-senior-action" data-testid="senior-copy-perf-report" onClick={() => {
            void copyText(exportPerfReport()).then(ok => {
              if (ok) toast.success("Medições copiadas.");
              else { setShowRaw(true); toast.error("Não foi possível copiar: segure o texto abaixo para copiar."); }
            });
          }}><span><strong>Copiar medições</strong></span></button>
          <button type="button" className="nvu-senior-action" onClick={() => setTick(value => value + 1)}><span><strong>Atualizar</strong></span></button>
          <button type="button" className="nvu-senior-action" onClick={() => { clearPerfSessions(); setTick(value => value + 1); toast.success("Medições apagadas."); }}><span><strong>Apagar</strong></span></button>
        </div>
        <button type="button" className="nvu-perf-raw-toggle" onClick={() => setShowRaw(value => !value)}>{showRaw ? "Ocultar texto completo" : "Mostrar texto completo"}</button>
        {showRaw && <textarea className="nvu-perf-raw" readOnly value={report} aria-label="Medições completas" />}
      </div>
    </ManagementDialog>
  );
}
