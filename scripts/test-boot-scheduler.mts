import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<div></div>", { url: "http://127.0.0.1/boot", pretendToBeVisual: true });
for (const name of ["window", "document", "requestAnimationFrame", "localStorage", "sessionStorage", "navigator"]) {
  Object.defineProperty(globalThis, name, { value: (dom.window as any)[name], configurable: true });
}
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const boot = await import("../src/lib/bootScheduler");

// 1. Durante a abertura nada roda antes da primeira tela; o cancelamento tira a tarefa da fila.
boot.resetBootSchedulerForTests({ settled: false });
const ran: string[] = [];
boot.afterBootSettled("a", () => ran.push("a"));
const cancelB = boot.afterBootSettled("b", () => ran.push("b"));
boot.afterBootSettled("c", () => ran.push("c"));
cancelB();
await wait(30);
assert.deepEqual(ran, [], "deferred work does not run before the first screen");
assert.equal(boot.readBootSchedulerState().pending, 2);

// 2. A primeira tela libera a fila em ordem, espaçada, sem perder tarefas.
boot.markBootFirstScreen();
for (let i = 0; i < 100 && ran.length < 2; i++) await wait(20);
assert.deepEqual(ran, ["a", "c"], "queued work runs in order after the first screen; cancelled work never runs");
assert.equal(boot.isBootSettled(), true);
const state = boot.readBootSchedulerState();
assert.ok(state.firstScreenAt !== null && state.settledAt !== null && state.settledAt >= state.firstScreenAt);
assert.deepEqual(state.ran.map(entry => entry.label), ["a", "c"]);

// 3. Depois da abertura: execução imediata e erros síncronos sobem para quem chamou (comportamento antigo).
let immediate = false;
boot.afterBootSettled("now", () => { immediate = true; });
assert.equal(immediate, true, "after launch the work runs synchronously");
assert.throws(() => boot.afterBootSettled("throws", () => { throw new Error("boom"); }), /boom/);

// 4. Assinaturas: cancelar antes de abrir não abre; cancelar depois encerra a escuta.
boot.resetBootSchedulerForTests({ settled: false });
let started = 0, stopped = 0;
const stopEarly = boot.subscribeAfterBoot("early", () => { started++; return () => { stopped++; }; });
stopEarly();
const stopLate = boot.subscribeAfterBoot("late", () => { started++; return () => { stopped++; }; });
boot.markBootFirstScreen();
for (let i = 0; i < 100 && started < 1; i++) await wait(20);
assert.equal(started, 1, "a subscription cancelled before launch finished is never opened");
stopLate();
assert.equal(stopped, 1, "a subscription opened after launch is closed by its cleanup");
stopLate();
assert.equal(stopped, 1, "cleanup is idempotent");

// 5. Sem marca de primeira tela (ex.: tela de login), o teto libera a fila mesmo assim.
boot.resetBootSchedulerForTests({ settled: false });
let fallbackRan = false;
boot.afterBootSettled("fallback", () => { fallbackRan = true; });
for (let i = 0; i < 300 && !fallbackRan; i++) await wait(20);
assert.equal(fallbackRan, true, "the fallback ceiling releases deferred work without a first-screen mark");

// 6. Medição local: registra o tipo de abertura e exporta sem identificadores.
const telemetry = await import("../src/lib/perfTelemetry");
telemetry.startPerfTelemetry("test-revision");
const report = JSON.parse(telemetry.exportPerfReport());
assert.equal(report.sessions.length, 1);
assert.equal(report.sessions[0].appVersion, "test-revision");
assert.ok(["cold", "reload", "restored-after-background"].includes(report.sessions[0].launchKind));
assert.ok(Array.isArray(report.boot.ran));

console.log(JSON.stringify({ ok: true, checks: ["deferred-before-first-screen", "ordered-release", "post-launch-sync", "subscription-cleanup", "fallback-ceiling", "local-telemetry"] }, null, 2));
