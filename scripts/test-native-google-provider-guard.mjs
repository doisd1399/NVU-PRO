// P4 (Etapa 4): em aparelho sem Google Play Services o login nativo legado nunca respondia e o botao girava para sempre.
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  guardProviderBounce,
  NATIVE_GOOGLE_PROVIDER_UNRESPONSIVE,
  PROVIDER_BOUNCE_GRACE_MS,
  PROVIDER_BOUNCE_WINDOW_MS,
} from "../src/services/nativeGoogleProviderGuard.ts";

const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push([name, true]); console.log(`PASS ${name}`); }
  catch (error) { results.push([name, false]); console.log(`FAIL ${name}\n  ${error?.stack || error}`); }
};

// Relogio e agendador manuais: nada depende de tempo real.
function harness() {
  let t = 0; const timers = []; let listener = null; let removed = 0;
  return {
    advance(ms) {
      const target = t + ms;
      for (;;) {
        const due = timers.filter((x) => !x.cancelled && x.at <= target).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        t = due.at; due.cancelled = true; due.cb();
      }
      t = target;
    },
    resume() { listener?.(); },
    get removed() { return removed; },
    get pendingTimers() { return timers.filter((x) => !x.cancelled).length; },
    deps: {
      subscribeResume: async (l) => { listener = l; return () => { removed += 1; listener = null; }; },
      now: () => t,
      setTimer: (cb, ms) => { const h = { cb, at: t + ms, cancelled: false }; timers.push(h); return h; },
      clearTimer: (h) => { h.cancelled = true; },
    },
  };
}
const flush = () => new Promise((r) => setImmediate(r));
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

await test("resposta normal do plugin resolve e remove o ouvinte", async () => {
  const h = harness(); const d = deferred();
  const p = guardProviderBounce(() => d.promise, h.deps);
  await flush(); d.resolve({ credential: { idToken: "x" } });
  assert.deepEqual(await p, { credential: { idToken: "x" } });
  assert.equal(h.removed, 1); assert.equal(h.pendingTimers, 0);
});

await test("erro do plugin (ex.: cancelamento 12501) e repassado sem alteracao", async () => {
  const h = harness(); const d = deferred(); const err = Object.assign(new Error("12501 cancelado"), { code: "12501" });
  const p = guardProviderBounce(() => d.promise, h.deps);
  await flush(); d.reject(err);
  await assert.rejects(p, (e) => e === err);
  assert.equal(h.removed, 1);
});

await test("SEM Play Services: retorno rapido ao primeiro plano + silencio => erro de provedor indisponivel", async () => {
  const h = harness(); const d = deferred();
  const p = guardProviderBounce(() => d.promise, h.deps);
  const outcome = p.then(() => "resolveu", (e) => e);
  await flush();
  h.advance(400); h.resume();                 // a atividade NO_IMPL terminou: o app voltou em 0,4 s
  h.advance(PROVIDER_BOUNCE_GRACE_MS - 1); await flush();
  assert.equal(await Promise.race([outcome, Promise.resolve("ainda pendente")]), "ainda pendente");
  h.advance(2);
  const error = await outcome;
  assert.ok(error instanceof Error);
  assert.equal(error.code, NATIVE_GOOGLE_PROVIDER_UNRESPONSIVE);
  const text = error.message.toLowerCase();
  assert.ok(text.includes("play services"), "Login.tsx mapeia 'play services' para a mensagem ao usuario");
  assert.ok(!/cancel|fechar|not implemented|unimplemented|plugin unavailable/.test(text), "nao pode ser confundido com cancelamento/plugin ausente");
  assert.equal(h.removed, 1);
});

await test("retorno rapido, mas o plugin responde dentro da tolerancia => resolve (sem falso positivo)", async () => {
  const h = harness(); const d = deferred();
  const p = guardProviderBounce(() => d.promise, h.deps);
  await flush(); h.advance(500); h.resume(); h.advance(PROVIDER_BOUNCE_GRACE_MS - 2000);
  d.resolve("ok");
  assert.equal(await p, "ok"); assert.equal(h.pendingTimers, 0);
});

await test("usuario usou o seletor (retorno apos a janela): nunca corta, mesmo esperando muito tempo", async () => {
  const h = harness(); const d = deferred();
  const p = guardProviderBounce(() => d.promise, h.deps);
  const outcome = p.then((v) => v, (e) => e);
  await flush();
  h.advance(PROVIDER_BOUNCE_WINDOW_MS + 5000); h.resume();   // voltou do seletor depois de 8 s
  h.advance(5 * 60_000); await flush();                       // login nativo + rede lentos
  assert.equal(h.pendingTimers, 0, "nenhuma contagem foi armada");
  d.resolve("conta escolhida");
  assert.equal(await outcome, "conta escolhida");
});

await test("resposta tardia do plugin depois de a guarda vencer nao gera rejeicao nao tratada", async () => {
  const h = harness(); const d = deferred(); let unhandled = 0;
  const onUnhandled = () => { unhandled += 1; };
  process.on("unhandledRejection", onUnhandled);
  const p = guardProviderBounce(() => d.promise, h.deps);
  const outcome = p.then(() => null, (e) => e);
  await flush(); h.resume(); h.advance(PROVIDER_BOUNCE_GRACE_MS + 1);
  assert.equal((await outcome).code, NATIVE_GOOGLE_PROVIDER_UNRESPONSIVE);
  d.reject(new Error("tarde")); await flush(); await flush();
  process.off("unhandledRejection", onUnhandled);
  assert.equal(unhandled, 0);
});

await test("integracao: somente a chamada LEGADA e guardada; o texto do erro chega a mensagem de Play Services do Login", async () => {
  const svc = fs.readFileSync(new URL("../src/services/googleAuthService.ts", import.meta.url), "utf8");
  const login = fs.readFileSync(new URL("../src/pages/Login.tsx", import.meta.url), "utf8");
  const legacy = svc.indexOf("useCredentialManager: false");
  const guarded = svc.lastIndexOf("guardProviderBounce(", legacy);
  assert.ok(guarded > 0 && legacy - guarded < 400, "a chamada com useCredentialManager:false esta dentro de guardProviderBounce");
  const managerCall = svc.indexOf("useCredentialManager: true");
  assert.ok(!svc.slice(Math.max(0, managerCall - 200), managerCall).includes("guardProviderBounce"), "Credential Manager nao e guardado");
  assert.match(svc, /CapacitorApp\.addListener\("resume"/);
  assert.ok(login.includes('normalizedErrStr.includes("play services")') && login.includes("Atualize os Serviços do Google Play"));
});

const failed = results.filter(([, ok]) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} aprovados`);
process.exit(failed ? 1 : 0);
