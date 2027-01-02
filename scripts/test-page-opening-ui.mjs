import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

// Abertura suave das páginas com os componentes reais de navegação: o que anima, quando, e que nada espera por ela.
let playwright;
try { playwright = await import("playwright"); }
catch { playwright = await import(pathToFileURL(path.join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES, "playwright/index.mjs")).href); }
const root = process.cwd();
const bundle = await build({ stdin: { resolveDir: root, sourcefile: "opening.tsx", loader: "tsx", contents: `
import React,{lazy,Suspense} from "react";import {createRoot} from "react-dom/client";import {MemoryRouter,Routes,Route,useNavigate,useLocation} from "react-router-dom";
import {RetainedWorkspaceOutlet} from "./src/components/common/RetainedWorkspaceOutlet";import {FullPageOpening,RouteMotion} from "./src/components/common/PageOpening";import {setPagerActive} from "./src/lib/pagerState";
const w=window as any;w.__log=[];const animate=Element.prototype.animate;
Element.prototype.animate=function(k:any,o:any){w.__log.push({text:(this as any).textContent,keys:[...new Set(k.flatMap((x:any)=>Object.keys(x)))],ms:o.duration});return animate.call(this,k,o);};
w.__pager=setPagerActive;const Slow=lazy(()=>new Promise<any>(r=>{w.__finish=()=>r({default:()=><section>Atribuir pronto</section>});}));
const Probe=()=>{const go=useNavigate();w.__go=go;w.__at=useLocation().pathname;return null;};
const Page=({name,fixed}:any)=><section><h1>{name}</h1><button onClick={()=>w.__taps=(w.__taps||0)+1}>Tocar em {name}</button>{fixed&&<div className="fixed" style={{position:"fixed",bottom:0}}>rodapé fixo</div>}</section>;
const Full=({children}:any)=><Suspense fallback={<p>carregando</p>}>{children}<FullPageOpening/></Suspense>;
const Motion=location.search ? RouteMotion : React.Fragment;
createRoot(document.getElementById("root")!).render(<MemoryRouter initialEntries={["/login"]}><Motion><Probe/><Routes>
<Route path="/login" element={<Full><main>Entrar</main></Full>}/><Route path="/apply" element={<Full><main>Inscrição</main></Full>}/>
<Route path="/admin" element={<main className="nvu-admin-main"><div className="nvu-route-content"><div><RetainedWorkspaceOutlet scope="u:c" role="admin"/></div></div></main>}>
<Route path="fleet" element={<Page name="Central"/>}/><Route path="news" element={<Page name="News"/>}/><Route path="chat" element={<Page name="Conversas"/>}/><Route path="manual" element={<Page name="Manual" fixed/>}/><Route path="assign" element={<Slow/>}/></Route></Routes></Motion></MemoryRouter>);` },
  bundle: true, write: false, format: "iife", platform: "browser", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' } });
const css = await fs.readFile("src/styles/Motion.css", "utf8");
const html = `<!doctype html><html><head><style>${css}</style></head><body><div id="root"></div><script>${bundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
const browser = await playwright.chromium.launch({ headless: true, ...(process.env.NVU_CHROMIUM_EXECUTABLE ? { executablePath: process.env.NVU_CHROMIUM_EXECUTABLE } : {}), args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const done = [], errors = [];
async function open(reducedMotion = "no-preference", routes = false) {
  const page = await browser.newPage({ reducedMotion }); page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", r => r.fulfill({ body: html, contentType: "text/html" })); await page.goto("http://127.0.0.1:43851" + (routes ? "/?motion" : "")); await page.getByText("Entrar").waitFor();
  const go = async (to, text) => { await page.evaluate(to => { window.__log.length = 0; window.__go(to); }, to); await page.getByText(text, { exact: true }).first().waitFor(); return page.evaluate(() => window.__log.slice()); };
  return { page, go };
}
try {
  const { page, go } = await open(), rise = ["opacity", "transform"], fade = ["opacity"];
  assert.deepEqual(await page.evaluate(() => window.__log), []); done.push("a primeira tela do app aparece direto");
  let [a] = await go("/apply", "Inscrição"); assert.deepEqual(a.keys, rise); assert.match(a.text, /Inscrição/);
  [a] = await go(-1, "Entrar"); assert.deepEqual(a.keys, fade); done.push("tela cheia: abre subindo, volta só aparecendo");
  await go("/admin/fleet", "Central");
  [a] = await go("/admin/news", "News"); assert.deepEqual([a.keys, a.ms], [fade, 320]); [a] = await go("/admin/fleet", "Central"); assert.deepEqual([a.keys, a.ms], [fade, 320]); done.push("abas: só aparecem, 320 ms");
  let log = await go("/admin/chat", "Conversas"); assert.equal(log.length, 1); assert.deepEqual([log[0].keys, log[0].ms], [rise, 360]);
  // O toque vale desde o primeiro quadro, com a página ainda chegando.
  const tap = await page.evaluate(async () => { window.__go("/admin/fleet"); await new Promise(r => setTimeout(r, 0)); window.__go("/admin/chat"); await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); const b = [...document.querySelectorAll("button")].find(b => b.textContent === "Tocar em Conversas" && b.checkVisibility()); const box = b.getBoundingClientRect(), hit = document.elementFromPoint(box.x + 5, box.y + 5); hit.click(); return [hit === b, window.__taps, document.getAnimations().length]; });
  assert.deepEqual(tap.slice(0, 2), [true, 1]); assert(tap[2] > 0); done.push("página nova: sobe em 360 ms e aceita toque enquanto chega");
  [a] = await go("/admin/manual", "Manual"); assert.deepEqual(a.keys, fade); done.push("página com elemento fixo não se desloca");
  await page.evaluate(() => { window.__log.length = 0; window.__go("/admin/assign"); }); await page.waitForTimeout(80); assert.deepEqual(await page.evaluate(() => window.__log), []);
  await page.evaluate(() => window.__finish()); await page.getByText("Atribuir pronto").waitFor(); log = await page.evaluate(() => window.__log); assert.equal(log.length, 1); assert.match(log[0].text, /Atribuir pronto/); done.push("código ainda chegando: a abertura toca com o conteúdo, uma vez");
  await page.evaluate(() => document.documentElement.setAttribute("data-nvu-desktop", "")); [a] = await go("/admin/chat", "Conversas"); assert.deepEqual(a.keys, fade); done.push("computador e celular deitado: só aparece");
  await page.evaluate(() => window.__pager(true)); assert.deepEqual(await go("/admin/news", "News"), []); await page.evaluate(() => window.__pager(false)); done.push("arraste entre abas: sem segunda animação");
  await page.waitForFunction(() => document.getAnimations().length === 0); assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("[data-nvu-active-route],.nvu-route-content > div")].map(e => { const s = getComputedStyle(e); return [s.opacity, s.transform, s.willChange]; })), [["1", "none", "auto"], ["1", "none", "auto"]]); done.push("nada sobra na página depois da abertura");
  const calm = await open("reduce"); assert.deepEqual(await calm.go("/apply", "Inscrição"), []); done.push("movimento reduzido: sem animação");
  // Com a navegação de produção, observe as animações efetivas do navegador.
  const { page: real } = await open("no-preference", true);
  const idle = () => real.waitForFunction(() => !document.documentElement.hasAttribute("data-nvu-page-change"));
  const exchange = async (back, tab) => {
    const names = await real.evaluate(async ({back, tab}) => {
      const seen = new Set(), start = performance.now();
      if (back) window.__go(-1);
      else window.__go("/admin/fleet", {state: tab ? {activeTab:"company"} : {}});
      while (performance.now() - start < 2500) {
        await new Promise(requestAnimationFrame);
        for (const a of document.getAnimations()) {
          const progress = a.effect?.getComputedTiming().progress;
          if (a.animationName && progress > 0 && progress < 1) seen.add(a.animationName);
        }
        if (seen.size >= 2) break;
      }
      return [...seen].sort();
    }, {back, tab});
    const prefix = back ? "nvu-page-back-" : "nvu-page-";
    assert.deepEqual(names, [prefix+"enter", prefix+"exit"]);
    await idle();
  };
  await exchange(false, false);
  await exchange(false, true);
  await exchange(true, false);
  done.push("entrada e saída simultâneas na ida, aba no mesmo endereço e volta");
  await real.evaluate(() => { window.__go("/admin/assign"); });
  await real.waitForFunction(() => window.__finish && !document.documentElement.hasAttribute("data-nvu-page-change"));
  await real.evaluate(() => { window.__log.length = 0; window.__finish(); });
  await real.getByText("Atribuir pronto").waitFor();
  assert.equal(await real.evaluate(() => window.__log.filter(l => l.text.includes("Atribuir pronto")).length), 1);
  done.push("carga lenta ainda anima o conteúdo depois de liberar a captura");
  await real.evaluate(() => { document.startViewTransition = undefined; window.__log.length = 0; window.__go("/admin/news"); });
  await real.getByText("News", { exact: true }).waitFor();
  assert.deepEqual(await real.evaluate(() => window.__log.map(a => a.ms)), [160, 320]);
  done.push("WebView sem captura também executa saída e entrada");
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
console.log(`page-opening-ui: PASS ${done.length}`); done.forEach(d => console.log(" ", d));
