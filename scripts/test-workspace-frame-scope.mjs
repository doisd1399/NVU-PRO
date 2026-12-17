import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

// Moldura por página (swipe): as regras que dependem da classe de rota do shell valem para a página que tem aquela
// moldura (data-nvu-frame), não para a página vizinha desenhada durante o arraste. Confere a reescrita dos seletores
// e, num navegador, que cada página recebe só o estilo da própria moldura.
const dir = await fs.mkdtemp(path.join(os.tmpdir(), "nvu-frame-scope-"));
const output = path.join(dir, "scope.mjs");
await build({ entryPoints: ["src/lib/workspaceFrameScope.ts"], bundle: true, format: "esm", platform: "node", outfile: output, logLevel: "silent" });
const { scopeFrameSelector } = await import(pathToFileURL(output).href);
const not = frames => `:not(:where([data-nvu-frame]:not(${frames}) *))`;
const has = frame => `[data-nvu-frame~="${frame}"]`;

const expectations = [
  // Classe de rota no meio do seletor: a forma do shell só vale fora de páginas de outra moldura; a forma da página aplica na página.
  [".nvu-native-android.nvu-native-profile-route .nvu-profile-hero", [
    `.nvu-native-android.nvu-native-profile-route .nvu-profile-hero${not(has("nvu-native-profile-route"))}`,
    `.nvu-native-android ${has("nvu-native-profile-route")} .nvu-profile-hero`]],
  ["body .nvu-cover-page-shell .nvu-native-content > .nvu-workspace-cover", [
    `body .nvu-cover-page-shell .nvu-native-content > .nvu-workspace-cover${not(has("nvu-cover-page-shell"))}`,
    `body ${has("nvu-cover-page-shell")} .nvu-native-content > .nvu-workspace-cover`]],
  // Pseudo-elemento fica no fim; pseudo-classes do sujeito ficam antes do :not().
  ["html:root body .nvu-landscape-profile .x::-webkit-scrollbar", [
    `html:root body .nvu-landscape-profile .x${not(has("nvu-landscape-profile"))}::-webkit-scrollbar`,
    `html:root body ${has("nvu-landscape-profile")} .x::-webkit-scrollbar`]],
  // :has() acompanha a classe da moldura para a página.
  ['.nvu-landscape-dashboard:has([data-nvu-panel-active="true"] .a3-driver) .row label', [
    `.nvu-landscape-dashboard:has([data-nvu-panel-active="true"] .a3-driver) .row label${not(has("nvu-landscape-dashboard"))}`,
    `${has("nvu-landscape-dashboard")}:has([data-nvu-panel-active="true"] .a3-driver) .row label`]],
  // Duas molduras no mesmo composto: a página precisa das duas.
  [".nvu-cover-page-shell.nvu-landscape-dashboard .y", [
    `.nvu-cover-page-shell.nvu-landscape-dashboard .y${not(`${has("nvu-cover-page-shell")}${has("nvu-landscape-dashboard")}`)}`,
    `${has("nvu-cover-page-shell")}${has("nvu-landscape-dashboard")} .y`]],
  // Filho direto do shell não existe dentro da página: só a forma do shell.
  [".nvu-cover-page-shell > .x", [`.nvu-cover-page-shell > .x${not(has("nvu-cover-page-shell"))}`]],
  // Sem moldura, moldura no sujeito, dentro de :has()/:not() ou só no body: não muda.
  [".nvu-central-dashboard .x", [".nvu-central-dashboard .x"]],
  [".nvu-native-android.nvu-native-profile-route", [".nvu-native-android.nvu-native-profile-route"]],
  ["body:has(.nvu-workspace-dock-region):has(.nvu-cover-page-shell)", ["body:has(.nvu-workspace-dock-region):has(.nvu-cover-page-shell)"]],
  [".a:not(.nvu-cover-page-shell) .b", [".a:not(.nvu-cover-page-shell) .b"]],
];
for (const [input, expected] of expectations) assert.deepEqual(scopeFrameSelector(input), expected, input);

// Num navegador: o mesmo CSS, duas páginas lado a lado (a atual com a moldura de capa, a vizinha sem).
const { default: postcss } = await import("postcss");
const { workspaceFrameScope } = await import(pathToFileURL(output).href);
const css = (await postcss([workspaceFrameScope()]).process(`
  .nvu-cover-page-shell .probe { padding-top: 44px; }
  .nvu-native-profile-route .probe { color: rgb(255, 0, 0); }
  .probe { padding-top: 8px; color: rgb(0, 0, 0); }
`, { from: undefined })).css;
let playwright;
try { playwright = await import("playwright"); } catch { playwright = await import(pathToFileURL(path.join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES || "", "playwright/index.mjs")).href); }
const browser = await playwright.chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent(`<style>${css}</style>
    <div class="nvu-cover-page-shell nvu-native-profile-route">
      <section data-nvu-frame="nvu-cover-page-shell"><p class="probe" id="current">atual</p></section>
      <section data-nvu-frame=""><p class="probe" id="neighbor">vizinha</p></section>
      <section data-nvu-frame="nvu-native-profile-route"><p class="probe" id="hero">perfil</p></section>
    </div>
    <div class="nvu-cover-page-shell"><p class="probe" id="legacy">sem moldura por página</p></div>`);
  const style = id => page.evaluate(id => { const s = getComputedStyle(document.getElementById(id)); return { pad: s.paddingTop, color: s.color }; }, id);
  assert.deepEqual(await style("current"), { pad: "44px", color: "rgb(0, 0, 0)" }, "a página de capa recebe a moldura de capa");
  assert.deepEqual(await style("neighbor"), { pad: "8px", color: "rgb(0, 0, 0)" }, "a vizinha sem moldura não herda a moldura do shell");
  assert.deepEqual(await style("hero"), { pad: "8px", color: "rgb(255, 0, 0)" }, "a página do perfil recebe só a moldura dela");
  assert.deepEqual(await style("legacy"), { pad: "44px", color: "rgb(0, 0, 0)" }, "fora das páginas retidas o shell continua valendo");
} finally { await browser.close(); await fs.rm(dir, { recursive: true, force: true }); }
console.log("workspace frame scope: ok");
