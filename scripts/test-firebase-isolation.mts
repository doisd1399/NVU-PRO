/**
 * Firebase isolation tests (fail closed). Disposable: bundles src/lib/firebase.ts with esbuild into an OS temp dir,
 * loads each bundle in a CHILD node process under a network guard that records and blocks every non-loopback
 * connection/DNS/fetch. No credentials, no Firebase project reachable, no write outside the temp dir.
 *
 * Run: node --import tsx scripts/test-firebase-isolation.mts   (npm run test:firebase-isolation)
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { build } from "esbuild";
import {
  EMULATOR_PROJECT_ID, PRODUCTION_PROJECT_ID, FirebaseIsolationError, assertLoopbackEndpoints, resolveFirebaseRuntimeConfig,
} from "../src/lib/firebaseConfigGuard";

const root = process.cwd();
const DEMO = EMULATOR_PROJECT_ID;
const FAKE_KEY = "AIzaFAKEFAKEFAKEFAKEFAKEFAKE0000"; // obviously fake; used to prove it never appears in messages
const results: { name: string; ok: boolean; detail: string }[] = [];
function record(name: string, ok: boolean, detail = "") { results.push({ name, ok, detail }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : " :: " + detail}`); }
function t(name: string, fn: () => void) { try { fn(); record(name, true); } catch (e) { record(name, false, String((e as Error).message)); } }
function must(cond: unknown, msg: string) { if (!cond) throw new Error(msg); }
function throwsCode(env: Record<string, unknown>, code: string) {
  try { resolveFirebaseRuntimeConfig(env); } catch (e) {
    must(e instanceof FirebaseIsolationError, "threw a non-isolation error: " + String(e));
    must((e as FirebaseIsolationError).code === code, `expected ${code}, got ${(e as FirebaseIsolationError).code}`);
    must(!(e as Error).message.includes(FAKE_KEY), "message leaks a key value");
    must(!(e as Error).message.includes("SyCUoMAtCJHYSN1"), "message leaks the canonical key");
    return;
  }
  throw new Error(`did not throw (expected ${code})`);
}

// ---------------------------------------------------------------- unit: resolveFirebaseRuntimeConfig
t("01 sem variaveis: producao, projeto canonico, sem emulador", () => {
  const r = resolveFirebaseRuntimeConfig({});
  must(r.mode === "production" && r.emulators === null, "not production");
  must(r.firebaseConfig.projectId === PRODUCTION_PROJECT_ID, "project");
  must(r.firebaseConfig.authDomain === "vtc-frota-log.firebaseapp.com" && r.firebaseConfig.storageBucket === "vtc-frota-log.firebasestorage.app", "domain/bucket changed");
  must(r.firebaseConfig.messagingSenderId === "451561168694" && r.firebaseConfig.appId === "1:451561168694:web:edc3202205655abdc45d97", "ids changed");
});
t("01b producao: flag 'false' ou vazia equivale a sem variaveis; projeto canonico explicito aceito", () => {
  must(resolveFirebaseRuntimeConfig({ VITE_USE_FIREBASE_EMULATORS: "false" }).mode === "production", "false");
  must(resolveFirebaseRuntimeConfig({ VITE_USE_FIREBASE_EMULATORS: "" }).mode === "production", "empty");
  must(resolveFirebaseRuntimeConfig({ VITE_FIREBASE_PROJECT_ID: PRODUCTION_PROJECT_ID }).mode === "production", "canonical");
});
t("01c producao: nao introduz configuracao de teste (sem loopback, sem demo)", () => {
  const s = JSON.stringify(resolveFirebaseRuntimeConfig({}));
  must(!s.includes("127.0.0.1") && !s.includes("demo-"), "test config in production");
});
t("01d producao: chave valida injetada continua aceita; formato invalido volta a canonica (comportamento anterior)", () => {
  must(resolveFirebaseRuntimeConfig({ VITE_FIREBASE_API_KEY: FAKE_KEY }).firebaseConfig.apiKey === FAKE_KEY, "valid shape");
  must(resolveFirebaseRuntimeConfig({ VITE_FIREBASE_API_KEY: "placeholder" }).firebaseConfig.apiKey.startsWith("AIza"), "placeholder");
});
t("02 flag ativa sem projeto => EMULATOR_PROJECT_MISSING (nunca cai em producao)", () => {
  throwsCode({ VITE_USE_FIREBASE_EMULATORS: "true" }, "EMULATOR_PROJECT_MISSING");
  throwsCode({ VITE_USE_FIREBASE_EMULATORS: "true", VITE_FIREBASE_PROJECT_ID: "" }, "EMULATOR_PROJECT_MISSING");
  throwsCode({ VITE_USE_FIREBASE_EMULATORS: "true", VITE_FIREBASE_PROJECT_ID: "   " }, "EMULATOR_PROJECT_MISSING");
  throwsCode({ VITE_USE_FIREBASE_EMULATORS: "true", VITE_FIREBASE_PROJECT_ID: 123 }, "EMULATOR_PROJECT_MISSING");
});
t("03 projeto demo permitido: modo emulador, identificadores derivados do demo, nada de producao", () => {
  const r = resolveFirebaseRuntimeConfig({ VITE_USE_FIREBASE_EMULATORS: "true", VITE_FIREBASE_PROJECT_ID: DEMO });
  must(r.mode === "emulator" && r.emulators !== null, "mode");
  const c = r.firebaseConfig;
  must(c.projectId === DEMO && c.authDomain === `${DEMO}.firebaseapp.com` && c.storageBucket === `${DEMO}.appspot.com`, "derived ids");
  const s = JSON.stringify(r);
  must(!s.includes("vtc-frota-log") && !s.includes("AIza") && !s.includes("451561168694") && !s.includes("G-QQZJNEKZNR"), "production identifier leaked into emulator config");
  must(c.measurementId === undefined, "measurementId must be absent");
});
t("03b projeto demo + bucket firebasestorage.app do demo tambem aceito (harness existente)", () => {
  const r = resolveFirebaseRuntimeConfig({ VITE_USE_FIREBASE_EMULATORS: "true", VITE_FIREBASE_PROJECT_ID: DEMO, VITE_FIREBASE_STORAGE_BUCKET: `${DEMO}.appspot.com` });
  must(r.firebaseConfig.storageBucket === `${DEMO}.appspot.com`, "bucket");
});
t("04 projeto de producao com flag ativa => EMULATOR_PROJECT_IS_PRODUCTION (inclusive caixa diferente)", () => {
  throwsCode({ VITE_USE_FIREBASE_EMULATORS: "true", VITE_FIREBASE_PROJECT_ID: PRODUCTION_PROJECT_ID }, "EMULATOR_PROJECT_IS_PRODUCTION");
  throwsCode({ VITE_USE_FIREBASE_EMULATORS: "true", VITE_FIREBASE_PROJECT_ID: "VTC-Frota-Log" }, "EMULATOR_PROJECT_IS_PRODUCTION");
});
t("05 projeto arbitrario: sem prefixo demo-, demo- nao permitido, e sem flag", () => {
  throwsCode({ VITE_USE_FIREBASE_EMULATORS: "true", VITE_FIREBASE_PROJECT_ID: "outro-projeto" }, "EMULATOR_PROJECT_NOT_DEMO");
  throwsCode({ VITE_USE_FIREBASE_EMULATORS: "true", VITE_FIREBASE_PROJECT_ID: "demo-outro" }, "EMULATOR_PROJECT_NOT_ALLOWED");
  throwsCode({ VITE_USE_FIREBASE_EMULATORS: "true", VITE_FIREBASE_PROJECT_ID: "demo-" }, "EMULATOR_PROJECT_NOT_ALLOWED");
  throwsCode({ VITE_FIREBASE_PROJECT_ID: "outro-projeto" }, "PRODUCTION_PROJECT_REJECTED");
  throwsCode({ VITE_FIREBASE_PROJECT_ID: DEMO }, "PRODUCTION_PROJECT_REJECTED");
});
t("06 dominio arbitrario em modo emulador => EMULATOR_FIELD_REJECTED (inclusive o dominio de producao)", () => {
  const base = { VITE_USE_FIREBASE_EMULATORS: "true", VITE_FIREBASE_PROJECT_ID: DEMO };
  throwsCode({ ...base, VITE_FIREBASE_AUTH_DOMAIN: "evil.example" }, "EMULATOR_FIELD_REJECTED");
  throwsCode({ ...base, VITE_FIREBASE_AUTH_DOMAIN: "vtc-frota-log.firebaseapp.com" }, "EMULATOR_FIELD_REJECTED");
  throwsCode({ ...base, VITE_FIREBASE_AUTH_DOMAIN: "127.0.0.1" }, "EMULATOR_FIELD_REJECTED");
});
t("07 storage bucket arbitrario em modo emulador => EMULATOR_FIELD_REJECTED (inclusive o bucket de producao)", () => {
  const base = { VITE_USE_FIREBASE_EMULATORS: "true", VITE_FIREBASE_PROJECT_ID: DEMO };
  throwsCode({ ...base, VITE_FIREBASE_STORAGE_BUCKET: "evil-bucket" }, "EMULATOR_FIELD_REJECTED");
  throwsCode({ ...base, VITE_FIREBASE_STORAGE_BUCKET: "vtc-frota-log.firebasestorage.app" }, "EMULATOR_FIELD_REJECTED");
});
t("07b chave de API real/injetada, appId, senderId e measurementId nao entram em modo emulador", () => {
  const base = { VITE_USE_FIREBASE_EMULATORS: "true", VITE_FIREBASE_PROJECT_ID: DEMO };
  throwsCode({ ...base, VITE_FIREBASE_API_KEY: FAKE_KEY }, "EMULATOR_FIELD_REJECTED");
  throwsCode({ ...base, VITE_FIREBASE_APP_ID: "1:451561168694:web:edc3202205655abdc45d97" }, "EMULATOR_FIELD_REJECTED");
  throwsCode({ ...base, VITE_FIREBASE_MESSAGING_SENDER_ID: "451561168694" }, "EMULATOR_FIELD_REJECTED");
  throwsCode({ ...base, VITE_FIREBASE_MEASUREMENT_ID: "G-QQZJNEKZNR" }, "EMULATOR_FIELD_REJECTED");
  must(resolveFirebaseRuntimeConfig({ ...base, VITE_FIREBASE_API_KEY: "demo-key" }).firebaseConfig.apiKey === "demo-key", "demo key");
});
t("08 endpoint remoto em modo emulador: assertLoopbackEndpoints recusa host, URL, esquema, credenciais e porta invalidos", () => {
  const ok = { host: "127.0.0.1", authUrl: "http://127.0.0.1:9099", firestorePort: 8085, storagePort: 9199, functionsPort: 5001 };
  assertLoopbackEndpoints(ok);
  const bad: Record<string, Partial<typeof ok>> = {
    host_remote: { host: "firestore.googleapis.com" }, host_ip: { host: "8.8.8.8" }, host_lan: { host: "192.168.0.10" },
    auth_remote: { authUrl: "http://identitytoolkit.googleapis.com" }, auth_https_remote: { authUrl: "https://vtc-frota-log.firebaseapp.com" },
    auth_https_loop: { authUrl: "https://127.0.0.1:9099" }, auth_userinfo: { authUrl: "http://user:pw@127.0.0.1:9099" },
    auth_trick: { authUrl: "http://127.0.0.1.evil.example:9099" }, auth_invalid: { authUrl: "not a url" },
    port_zero: { firestorePort: 0 }, port_big: { storagePort: 70000 }, port_nan: { functionsPort: Number.NaN },
  };
  for (const [name, patch] of Object.entries(bad)) {
    let threw = false;
    try { assertLoopbackEndpoints({ ...ok, ...patch }); } catch (e) { threw = e instanceof FirebaseIsolationError && e.code === "EMULATOR_ENDPOINT_NOT_LOOPBACK"; }
    must(threw, `${name} was accepted`);
  }
});
t("08b nenhuma variavel de ambiente consegue trocar os endpoints (host/porta ignorados)", () => {
  const r = resolveFirebaseRuntimeConfig({ VITE_USE_FIREBASE_EMULATORS: "true", VITE_FIREBASE_PROJECT_ID: DEMO,
    VITE_FIREBASE_EMULATOR_HOST: "firestore.googleapis.com", VITE_FIRESTORE_EMULATOR_HOST: "evil.example:443", FIRESTORE_EMULATOR_HOST: "evil.example:443" });
  must(r.emulators!.host === "127.0.0.1" && r.emulators!.authUrl === "http://127.0.0.1:9099" && r.emulators!.firestorePort === 8085, "endpoint changed");
});
t("09 endpoints corretos em loopback (valores fixos)", () => {
  const e = resolveFirebaseRuntimeConfig({ VITE_USE_FIREBASE_EMULATORS: "true", VITE_FIREBASE_PROJECT_ID: DEMO }).emulators!;
  must(e.host === "127.0.0.1" && e.authUrl === "http://127.0.0.1:9099" && e.firestorePort === 8085 && e.storagePort === 9199 && e.functionsPort === 5001, "endpoints");
});
t("10 configuracao invalida/ambigua da flag => FLAG_AMBIGUOUS (nunca producao silenciosa)", () => {
  for (const v of ["TRUE", "True", "1", "yes", "on", "true ;", "enabled", "t", true, 1, {}]) throwsCode({ VITE_USE_FIREBASE_EMULATORS: v }, "FLAG_AMBIGUOUS");
  must(resolveFirebaseRuntimeConfig({ VITE_USE_FIREBASE_EMULATORS: " true " , VITE_FIREBASE_PROJECT_ID: DEMO }).mode === "emulator", "trimmed true");
  must(resolveFirebaseRuntimeConfig({ VITE_USE_FIREBASE_EMULATORS: undefined }).mode === "production", "undefined");
});
t("10b mensagens: citam a validacao (codigo) e nunca imprimem segredos", () => {
  try { resolveFirebaseRuntimeConfig({ VITE_USE_FIREBASE_EMULATORS: "true", VITE_FIREBASE_PROJECT_ID: DEMO, VITE_FIREBASE_API_KEY: FAKE_KEY }); throw new Error("no throw"); }
  catch (e) { const m = (e as Error).message; must(m.includes("[EMULATOR_FIELD_REJECTED]") && m.includes("VITE_FIREBASE_API_KEY"), "message lacks code/var: " + m); must(!m.includes(FAKE_KEY), "leaks key"); }
});

// ---------------------------------------------------------------- runtime: real firebase.ts under a network guard
const tmp = mkdtempSync(path.join(tmpdir(), "nvu-fbiso-"));
const guardSrc = `
import net from 'node:net'; import dns from 'node:dns';
export const attempts = [];
const loop = h => ['127.0.0.1','localhost','::1'].includes(String(h));
const oc = net.Socket.prototype.connect;
net.Socket.prototype.connect = function(...a){ const o=a[0]; const host=(o&&typeof o==='object')?o.host:a[1]; const port=(o&&typeof o==='object')?o.port:a[0];
  attempts.push({host:String(host||'localhost'),port}); if(!loop(host||'localhost')){ const e=new Error('GUARD_BLOCKED '+host); process.nextTick(()=>this.destroy(e)); return this; } return oc.apply(this,a); };
const ol = dns.lookup; dns.lookup = function(h,...r){ attempts.push({dns:String(h)}); if(!loop(h)){ const cb=r[r.length-1]; return process.nextTick(()=>cb(new Error('GUARD_DNS_BLOCKED '+h))); } return ol.call(dns,h,...r); };
const of = globalThis.fetch; globalThis.fetch = async (u,i)=>{ const url=new URL(typeof u==='string'?u:(u.url||String(u))); attempts.push({fetch:url.origin}); if(!loop(url.hostname)) throw new Error('GUARD_FETCH_BLOCKED'); return of(u,i); };
`;
writeFileSync(path.join(tmp, "guard.mjs"), guardSrc);
writeFileSync(path.join(tmp, "probe.mjs"), `
import { attempts } from './guard.mjs';
const bundle = process.argv[2]; const out = {};
try {
  const m = await import('./' + bundle);
  out.loaded = true; out.projectId = m.auth.app.options.projectId; out.authDomain = m.auth.app.options.authDomain; out.storageBucket = m.auth.app.options.storageBucket;
  out.auth = m.auth.emulatorConfig ? { host: m.auth.emulatorConfig.host, port: m.auth.emulatorConfig.port, protocol: m.auth.emulatorConfig.protocol } : null;
  out.firestore = { host: m.db._settings?.host, ssl: m.db._settings?.ssl };
  out.storage = { host: m.storage._host, protocol: m.storage._protocol };
  out.functions = m.functions.emulatorOrigin ?? null;
} catch (e) { out.loaded = false; out.error = String(e.message || e); out.code = e.code || null; }
out.attempts = attempts;
console.log('PROBE ' + JSON.stringify(out)); process.exit(0);
`);

async function bundleScenario(id: string, env: Record<string, string>) {
  const outfile = path.join(tmp, `bundle-${id}.mjs`);
  await build({
    entryPoints: [path.join(root, "src/lib/firebase.ts")], bundle: true, format: "esm", platform: "node", logLevel: "error", outfile,
    define: { "import.meta.env": JSON.stringify(env) },
    banner: { js: 'import{createRequire}from"module";const require=createRequire(import.meta.url);' },
    absWorkingDir: root,
  });
  const r = spawnSync(process.execPath, [path.join(tmp, "probe.mjs"), path.basename(outfile)], { cwd: tmp, encoding: "utf8", timeout: 60000, env: { PATH: process.env.PATH ?? "" } });
  const line = (r.stdout || "").split("\n").find((l) => l.startsWith("PROBE "));
  if (!line) throw new Error(`probe ${id} produced no result: ${r.stderr?.slice(0, 300)}`);
  return JSON.parse(line.slice(6)) as any;
}
const isLoop = (h: string) => ["127.0.0.1", "localhost", "::1"].includes(h);
const remoteAttempts = (a: any[]) => a.filter((x) => (x.host && !isLoop(x.host)) || (x.dns && !isLoop(x.dns)) || (x.fetch && !x.fetch.includes("127.0.0.1")));

async function runtime() {
  const demoEnv = { VITE_USE_FIREBASE_EMULATORS: "true", VITE_FIREBASE_PROJECT_ID: DEMO };
  const scenarios: [string, string, Record<string, string>, (o: any) => void][] = [
    ["R01 runtime sem variaveis: producao (endpoints reais do SDK, sem emulador), 0 conexoes ao carregar", "prod", {}, (o) => {
      must(o.loaded && o.projectId === PRODUCTION_PROJECT_ID, "project"); must(o.auth === null && o.functions === null, "emulator config in production");
      must(o.firestore.host === "firestore.googleapis.com" && o.firestore.ssl === true && o.storage.protocol === "https", "prod endpoints changed"); must(o.attempts.length === 0, "network on load"); }],
    ["R02 runtime flag sem projeto: modulo NAO carrega (falha fechada) e 0 conexoes", "noproj", { VITE_USE_FIREBASE_EMULATORS: "true" }, (o) => {
      must(!o.loaded && /EMULATOR_PROJECT_MISSING/.test(o.error), "should fail closed: " + JSON.stringify(o)); must(o.attempts.length === 0, "network"); }],
    ["R03 runtime demo + flag: Auth/Firestore/Storage/Functions em 127.0.0.1 e 0 conexoes remotas", "demo", demoEnv, (o) => {
      must(o.loaded && o.projectId === DEMO, "project"); must(o.auth && o.auth.host === "127.0.0.1" && o.auth.port === 9099 && o.auth.protocol === "http", "auth " + JSON.stringify(o.auth));
      must(o.firestore.host === "127.0.0.1:8085" && o.firestore.ssl === false, "firestore " + JSON.stringify(o.firestore));
      must(o.storage.host === "127.0.0.1:9199" && o.storage.protocol === "http", "storage " + JSON.stringify(o.storage));
      must(o.functions === "http://127.0.0.1:5001", "functions " + o.functions);
      must(o.authDomain === `${DEMO}.firebaseapp.com` && o.storageBucket === `${DEMO}.appspot.com`, "domain/bucket must be demo");
      must(remoteAttempts(o.attempts).length === 0, "remote attempt"); }],
    ["R04 runtime producao + flag: nao carrega", "prodflag", { ...demoEnv, VITE_FIREBASE_PROJECT_ID: PRODUCTION_PROJECT_ID }, (o) => { must(!o.loaded && /EMULATOR_PROJECT_IS_PRODUCTION/.test(o.error), JSON.stringify(o)); must(o.attempts.length === 0, "network"); }],
    ["R05 runtime projeto arbitrario: nao carrega", "arb", { ...demoEnv, VITE_FIREBASE_PROJECT_ID: "outro-projeto" }, (o) => { must(!o.loaded && /EMULATOR_PROJECT_NOT_DEMO/.test(o.error), JSON.stringify(o)); must(o.attempts.length === 0, "network"); }],
    ["R06 runtime dominio arbitrario: nao carrega", "dom", { ...demoEnv, VITE_FIREBASE_AUTH_DOMAIN: "evil.example" }, (o) => { must(!o.loaded && /EMULATOR_FIELD_REJECTED/.test(o.error), JSON.stringify(o)); must(o.attempts.length === 0, "network"); }],
    ["R07 runtime bucket arbitrario: nao carrega", "bkt", { ...demoEnv, VITE_FIREBASE_STORAGE_BUCKET: "evil-bucket" }, (o) => { must(!o.loaded && /EMULATOR_FIELD_REJECTED/.test(o.error), JSON.stringify(o)); must(o.attempts.length === 0, "network"); }],
    ["R08 runtime variaveis de endpoint remoto sao ignoradas: continua em loopback", "ep", { ...demoEnv, VITE_FIREBASE_EMULATOR_HOST: "firestore.googleapis.com", FIRESTORE_EMULATOR_HOST: "evil.example:443" }, (o) => {
      must(o.loaded && o.firestore.host === "127.0.0.1:8085" && o.auth.host === "127.0.0.1", JSON.stringify(o)); must(remoteAttempts(o.attempts).length === 0, "remote attempt"); }],
    ["R10 runtime flag ambigua ('TRUE'): nao carrega", "amb", { VITE_USE_FIREBASE_EMULATORS: "TRUE", VITE_FIREBASE_PROJECT_ID: DEMO }, (o) => { must(!o.loaded && /FLAG_AMBIGUOUS/.test(o.error), JSON.stringify(o)); must(o.attempts.length === 0, "network"); }],
  ];
  for (const [name, id, env, check] of scenarios) {
    try { check(await bundleScenario(id, env)); record(name, true); } catch (e) { record(name, false, String((e as Error).message).slice(0, 400)); }
  }
}

await runtime();
rmSync(tmp, { recursive: true, force: true });
const failed = results.filter((r) => !r.ok);
console.log(`\nfirebase-isolation: ${results.length - failed.length} PASS, ${failed.length} FAIL`);
process.exit(failed.length ? 1 : 0);
