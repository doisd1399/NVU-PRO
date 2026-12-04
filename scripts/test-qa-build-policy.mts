/**
 * Static + build-time policy of the QA variant (no device needed). Run: node --import tsx scripts/test-qa-build-policy.mts
 * Covers: qa manifest (INTERNET inherited, NSC wired), network_security_config (cleartext only loopback), native Firebase resources
 * (demo, no production key), and the build-time CSP: present ONLY in QA emulator builds (two real vite builds into a temp dir).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "vite";
import { QA_CONNECT_SRC, QA_CSP, QA_SCRIPT_SRC_ELEM, isQaEmulatorBuild, qaEmulatorCspPlugin } from "./lib/qaEmulatorCsp";

const root = process.cwd();
const results: [boolean, string, string][] = [];
const t = async (name: string, fn: () => void | Promise<void>) => { try { await fn(); results.push([true, name, ""]); } catch (e) { results.push([false, name, String((e as Error).message)]); } };
const must = (c: unknown, m: string) => { if (!c) throw new Error(m); };
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

await t("Q01 manifesto qa nao remove INTERNET (herdada do principal) e liga a network_security_config", () => {
  const qa = read("android/app/src/qa/AndroidManifest.xml").replace(/<!--[\s\S]*?-->/g, "");
  must(!/uses-permission[^>]*INTERNET/.test(qa), "qa manifest must not mention INTERNET (inherited from main)");
  must(!/tools:node="remove"/.test(qa), "qa manifest must not remove anything");
  must(/android:networkSecurityConfig="@xml\/qa_network_security_config"/.test(qa), "NSC not wired");
  must(/android\.permission\.INTERNET/.test(read("android/app/src/main/AndroidManifest.xml")), "main manifest must declare INTERNET");
});
await t("Q02 network_security_config: cleartext negado por padrao e liberado so para 127.0.0.1 e localhost", () => {
  const x = read("android/app/src/qa/res/xml/qa_network_security_config.xml").replace(/<!--[\s\S]*?-->/g, "");
  must(/<base-config cleartextTrafficPermitted="false"/.test(x), "base-config must deny cleartext");
  const domains = [...x.matchAll(/<domain [^>]*>([^<]+)<\/domain>/g)].map((m) => m[1].trim()).sort();
  must(JSON.stringify(domains) === JSON.stringify(["127.0.0.1", "localhost"]), "domains: " + domains.join(","));
  must(!/trust-anchors|certificates|pin-set|debug-overrides/.test(x), "no trust anchor customization allowed");
  must((x.match(/cleartextTrafficPermitted="true"/g) || []).length === 1, "exactly one domain-config may allow cleartext");
});
await t("Q03 recursos Firebase nativos do QA: projeto demo, sem chave real, sem google-services", () => {
  const x = read("android/app/src/qa/res/values/qa-firebase.xml");
  must(x.includes("demo-nvu-v36-4-staging") && !x.includes("vtc-frota-log") && !/AIza/.test(x) && !x.includes("451561168694"), "qa firebase resources");
  must(!fs.existsSync(path.join(root, "android/app/src/qa/google-services.json")), "google-services.json in qa source set");
});
await t("Q04 so o source set qa tem manifesto/res de QA (release e debug nao sao tocados por estes arquivos)", () => {
  for (const v of ["release", "debug"]) {
    const d = path.join(root, "android/app/src", v);
    if (fs.existsSync(d)) must(!fs.readdirSync(d, { recursive: true } as any).some((f: any) => /network_security_config|qa_network/.test(String(f))), v + " has qa NSC");
  }
});
await t("Q05 plugin CSP: so liga com flag=true E projeto demo", () => {
  must(isQaEmulatorBuild({ VITE_USE_FIREBASE_EMULATORS: "true", VITE_FIREBASE_PROJECT_ID: "demo-nvu-v36-4-staging" }), "qa");
  for (const e of [{}, { VITE_USE_FIREBASE_EMULATORS: "true" }, { VITE_FIREBASE_PROJECT_ID: "demo-nvu-v36-4-staging" },
    { VITE_USE_FIREBASE_EMULATORS: "false", VITE_FIREBASE_PROJECT_ID: "demo-nvu-v36-4-staging" }, { VITE_USE_FIREBASE_EMULATORS: "true", VITE_FIREBASE_PROJECT_ID: "vtc-frota-log" }]) must(!isQaEmulatorBuild(e), "must be off for " + JSON.stringify(e));
  const on: any = qaEmulatorCspPlugin({ VITE_USE_FIREBASE_EMULATORS: "true", VITE_FIREBASE_PROJECT_ID: "demo-nvu-v36-4-staging" });
  const off: any = qaEmulatorCspPlugin({});
  must(on.transformIndexHtml.handler().length === 1 && off.transformIndexHtml.handler().length === 0, "handler output");
});
await t("Q06 politica: connect-src so 'self' + loopback; nenhum host remoto", () => {
  must(/^connect-src 'self' data: blob: http:\/\/127\.0\.0\.1:\* http:\/\/localhost:\* ws:\/\/127\.0\.0\.1:\* ws:\/\/localhost:\*$/.test(QA_CONNECT_SRC), QA_CONNECT_SRC);
  must(!/https?:\/\/(?!127\.0\.0\.1|localhost)/.test(QA_CSP) && !QA_CSP.includes("*.") && !/ \*( |;|$)/.test(QA_CSP), "remote source in policy");
  must(QA_SCRIPT_SRC_ELEM === "script-src-elem 'self' 'unsafe-inline' blob:", QA_SCRIPT_SRC_ELEM);
  for (const d of ["img-src", "media-src", "font-src", "frame-src", "object-src"]) must(QA_CSP.includes(d), `diretiva ausente: ${d}`);
  must(/object-src 'none'/.test(QA_CSP), "object-src none");
});

async function viteBuild(env: Record<string, string>) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "nvu-qa-csp-"));
  const saved: Record<string, string | undefined> = {};
  for (const k of ["VITE_USE_FIREBASE_EMULATORS", "VITE_FIREBASE_PROJECT_ID"]) { saved[k] = process.env[k]; delete process.env[k]; }
  Object.assign(process.env, env);
  try {
    await build({ root, logLevel: "error", build: { outDir: out, emptyOutDir: true, minify: false, reportCompressedSize: false } });
    return fs.readFileSync(path.join(out, "index.html"), "utf8");
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    fs.rmSync(out, { recursive: true, force: true });
  }
}
await t("Q07 build real QA: index.html tem a CSP no INICIO do head", async () => {
  const html = await viteBuild({ VITE_USE_FIREBASE_EMULATORS: "true", VITE_FIREBASE_PROJECT_ID: "demo-nvu-v36-4-staging" });
  const m = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/);
  must(m && m[1].replace(/&#39;/g, "'") === QA_CSP, "CSP meta missing or different: " + (m ? m[1] : "none"));
  must(html.indexOf("Content-Security-Policy") < html.indexOf("<script"), "CSP must precede every script");
});
await t("Q08 build real SEM flag (producao): nenhuma CSP injetada", async () => {
  const html = await viteBuild({});
  must(!/Content-Security-Policy/i.test(html), "production build got a CSP");
});

for (const [ok, name, detail] of results) console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : " :: " + detail}`);
const failed = results.filter((r) => !r[0]).length;
console.log(`\nqa-build-policy: ${results.length - failed} PASS, ${failed} FAIL`);
process.exit(failed ? 1 : 0);
