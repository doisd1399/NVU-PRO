import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

// Entrada: Portal e Selecionar perfil reais, com o CSS de produção e a sessão simulada.
//   telas: formatos, claro e escuro, com e sem cena — tudo na área visível, nada cortado nem sobreposto.
//   acoes: cada botão faz o que fazia, a foto é a do veículo da pessoa e a página abre na hora.
const what = process.argv[2] || "telas", shots = process.env.NVU_SHOTS || "", only = process.argv[3] || "";
let playwright;
try { playwright = await import("playwright"); }
catch { playwright = await import(pathToFileURL(path.join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES, "playwright/index.mjs")).href); }
const root = process.cwd(), errors = [], results = [];
const assets = await fs.readdir("dist/assets");
const rank = n => n.startsWith("vendor-") ? 0 : n.startsWith("index-") ? 1 : 2;
const css = (await Promise.all(assets.filter(n => n.endsWith(".css")).sort((a, b) => rank(a) - rank(b)).map(n => fs.readFile(path.join("dist/assets", n), "utf8")))).join("\n");
assert(css.includes(".en-quadro"), "Run npm run build first");
const file = process.env.NVU_PHOTO || "scripts/fixtures/central-management/vehicle.jpg";
const photo = `data:image/${file.endsWith("webp") ? "webp" : "jpeg"};base64,` + (await fs.readFile(file)).toString("base64");
const session = `
import {useSyncExternalStore} from "react";
const w=window as any,listeners=new Set<any>();w.__events=[];
const both=[["a","DC Transportes - GTO"],["b","Rota Sul - ETS2"]];
const make=(s:any)=>({currentUser:s.user===false?null:{id:"u1",name:"Seu nome",companyId:"a"},sessionUiReady:s.user!==false,authInitialized:true,sessionReady:s.user!==false,sessionRecovering:false,membershipsLoaded:true,identityReconciliationStatus:"complete",sessionDiagnostic:null,
  activeRole:s.active??"driver",activeCompanyId:"a",memberships:[{id:"m"}],companiesLoading:false,companies:both.map(([id,name])=>({id,name})),allCompanies:both.map(([id,name])=>({id,name})),
  profileIndex:{status:s.status||"ready",profiles:s.profiles===0?[]:both.slice(0,s.companies??2).flatMap(([id,name])=>(s.roles||["admin","driver"]).map((role:any)=>({id:id+role,role,companyId:id,displayName:name,valid:true,destination:role==="admin"?"/admin/fleet":"/driver/profile"})))},
  switchRole:async(...a:any[])=>{w.__events.push(["switchRole",...a]);},logOutApp:async()=>{w.__events.push(["logout"]);w.__session({user:false});},refreshSession:(...a:any[])=>w.__events.push(["refresh",...a]),setSeniorCompanyId(){},setIsSeniorAuthenticated(){}});
let state=make({});w.__session=(s:any)=>{state=make(s);listeners.forEach(l=>l());};
const use=()=>useSyncExternalStore(l=>{listeners.add(l);return()=>listeners.delete(l);},()=>state);
export const useSessionStore=use as any,useCompanyStore=use as any;
let pending:any[]=[];w.__pending=(n:number)=>{pending=Array.from({length:n},(_,k)=>({id:"p"+k,companyId:"b",companyName:"Rota Sul - ETS2",status:"pending"}));w.__session({});};
export const useCurrentUserPendingApplications=()=>{use();return {applications:pending,loading:false,queryError:null} as any;};
export const PendingApplicationsCarousel=()=>null;export const preloadRoute=async()=>{};`;
const stub = { name: "sessao", setup(b) {
  b.onResolve({ filter: /(context\/AppContext|context\/CompanyContext|useCurrentUserPendingApplications|PendingApplicationsCarousel|lib\/routePreload)$/ }, () => ({ path: "sessao", namespace: "stub" }));
  b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: session, loader: "tsx", resolveDir: root }));
} };
const bundle = await build({ stdin: { sourcefile: "entry-qa.tsx", resolveDir: root, loader: "tsx", contents: `
import React from "react";import {createRoot} from "react-dom/client";import {BrowserRouter,Routes,Route,useNavigate} from "react-router-dom";
import Portal from "./src/pages/Portal";import SelectProfile from "./src/pages/SelectProfile";
import {entryRules} from "./src/components/entry/world";import {putVehiclePhotoRecord} from "./src/services/vehiclePhotoStore";import {vehiclePhotoKey} from "./src/lib/vehiclePhotoIdentity";import {rememberEntryVehicle} from "./src/lib/entryVehicle";
const w=window as any;entryRules.anyGpu=!location.search.includes("semgl");
w.__vehicle=async(id:string,src:string,revision="r1",company="a")=>{const v={userId:"u1",simulatorId:"gto",vehicleId:id} as any;await putVehiclePhotoRecord({...v,key:vehiclePhotoKey(v),companyId:company,revision,imageDataUrl:src,posterDataUrl:src,contentType:"image/jpeg",status:"synced",updatedAt:Date.now()});rememberEntryVehicle(company,v);};
const Page=({name}:{name:string})=>{const go=useNavigate();w.__go=go;if(w.__heavy){const until=performance.now()+w.__heavy;w.__heavy=0;while(performance.now()<until);}return <main style={{padding:60}}><h1>{name}</h1></main>;};
const Go=()=>{w.__go=useNavigate();return null;};
createRoot(document.getElementById("root")!).render(<BrowserRouter><Go/><Routes><Route path="/" element={<Portal/>}/><Route path="/select-profile" element={<SelectProfile/>}/><Route path="*" element={<Page name="Página aberta"/>}/></Routes></BrowserRouter>);` },
  bundle: true, write: false, format: "iife", platform: "browser", target: "es2022", jsx: "automatic", tsconfig: "tsconfig.json", plugins: [stub],
  loader: { ".css": "empty", ".webp": "dataurl", ".png": "dataurl", ".jpg": "dataurl", ".woff2": "empty" }, define: { "process.env.NODE_ENV": '"test"', "import.meta.env": "{}" } });
const preload = ((await fs.readFile("index.html", "utf8")).match(/<link rel="preload" as="image"[^>]+>/g) || []).join("");
const html = `<!doctype html><html lang="pt-BR" class="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${preload}<style>${css}</style></head><body><div id="root"></div><script>${bundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
const browser = await playwright.chromium.launch({ headless: true,
  ...(process.env.NVU_CHROMIUM_EXECUTABLE ? { executablePath: process.env.NVU_CHROMIUM_EXECUTABLE } : {}), args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const FORMATS = [["v", 412, 880], ["v", 360, 640], ["h", 915, 412], ["d", 1440, 810], ["d", 1100, 700]];
const TYPE = { webp: "image/webp", bin: "application/octet-stream", woff2: "font/woff2", png: "image/png", jpg: "image/jpeg", svg: "image/svg+xml" };
async function open({ gl = true, moving = false, touch = false, size = [412, 880], at = "/" } = {}) {
  const context = await browser.newContext({ reducedMotion: moving ? "no-preference" : "reduce", hasTouch: touch, viewport: { width: size[0], height: size[1] } });
  await context.route("**/*", async route => {
    const u = new URL(route.request().url());
    assert.equal(u.hostname, "127.0.0.1", "Only isolated local assets are allowed");
    if (u.pathname.startsWith("/assets/")) { const name = path.join(root, "dist", u.pathname), found = await fs.access(name).then(() => name, () => path.join(root, "public", u.pathname)); return route.fulfill({ body: await fs.readFile(found), contentType: TYPE[found.split(".").pop()] || "text/plain" }); }
    return route.fulfill({ body: html, contentType: "text/html" });
  });
  const page = await context.newPage(); page.setDefaultTimeout(30000); page.on("pageerror", error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:43834${at}${gl ? "" : "?semgl"}`); await page.locator(".en-tela, h1").first().waitFor();
  return page;
}
const theme = (page, dark) => page.evaluate(dark => { document.documentElement.classList.toggle("dark", dark); window.dispatchEvent(new CustomEvent("nvu:theme-change", { detail: dark ? "dark" : "light" })); }, dark);
const settled = page => page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => {}))).then(() => {}));
const ready = (page, gl) => page.waitForFunction(gl => document.querySelector(gl ? ".en-cena.viva" : ".en-mundo.parada"), gl, { timeout: 60000 });
/** Tudo o que se lê ou toca cabe na tela, sem corte e sem um texto por cima do outro. */
const audit = (page, least) => page.evaluate(async least => {
  await document.fonts.ready;
  const bad = [], boxes = [], seen = e => { for (let n = e; n; n = n.parentElement) { const s = getComputedStyle(n); if (s.visibility === "hidden" || s.display === "none" || Number(s.opacity) < .05) return false; } return true; };
  const walk = document.createTreeWalker(document.querySelector(".en"), NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) { if (!n.data.trim() || !seen(n.parentElement)) continue; const title = n.parentElement.closest("h1,h2"), r = document.createRange(); r.selectNodeContents(n); const b = (title || r).getBoundingClientRect(); boxes.push([n.data.trim(), b]); }
  for (const e of document.querySelectorAll(".en button, .en-logo, .en-av")) if (seen(e)) { const b = e.getBoundingClientRect(); if (b.left < -1 || b.top < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1) bad.push(["fora", e.getAttribute("aria-label") || e.textContent, b.left, b.top, b.right, b.bottom]); if (e.tagName === "BUTTON" && (b.height < least || b.width < least)) bad.push(["toque pequeno", e.textContent, b.width, b.height]); }
  for (const [text, b] of boxes) if (b.left < 0 || b.top < 0 || b.right > innerWidth || b.bottom > innerHeight) bad.push(["cortado", text]);
  boxes.forEach(([a, x], i) => boxes.slice(i + 1).forEach(([c, y]) => { if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 3) bad.push(["sobreposto", a, c]); }));
  return bad;
}, least);
const check = async (page, name) => { await settled(page); if (shots) { await page.waitForTimeout(Number(process.env.NVU_WAIT || 400)); await page.screenshot({ path: path.join(shots, `${name}.png`) }); } const bad = await audit(page, /-d\d/.test(name) ? 32 : 36); assert.deepEqual(bad, [], `${name}: ${JSON.stringify(bad)}`); results.push(name); };

if (what === "telas") {
  await Promise.all([true, false].map(async gl => {
    for (const [f, w, h] of FORMATS) {
      const tag = `${f}${w}`; if (only && !tag.startsWith(only)) continue;
      const page = await open({ gl, size: [w, h], touch: f !== "d" }), g = gl ? "cena" : "parada";
      await page.evaluate(src => window.__vehicle("v1", src), photo);
      await ready(page, gl);
      for (const dark of [true, false]) {
        const t = dark ? "escuro" : "claro"; await theme(page, dark);
        await check(page, `acesso-${tag}-${g}-${t}`);
        await page.getByRole("button", { name: "Quero me inscrever" }).click(); await check(page, `inscrever-${tag}-${g}-${t}`);
        await page.getByRole("button", { name: "Voltar" }).click();
      }
      await page.evaluate(() => window.__pending(2));
      await page.getByRole("button", { name: "Escolher perfil" }).click(); await page.getByRole("heading", { name: "Motorista" }).waitFor();
      for (const dark of [true, false]) { await theme(page, dark); await check(page, `perfis-${tag}-${g}-${dark ? "escuro" : "claro"}`); }
      await page.getByRole("button", { name: /DC Transportes/ }).click(); if (shots) await check2(page, `folha-${tag}-${g}`); await page.getByRole("radio", { name: /Rota Sul/ }).click();
      for (const role of ["admin", "driver"]) { await page.evaluate(role => window.__session({ roles: [role], active: role }), role); await check(page, `so-${role}-${tag}-${g}`); }
      await page.context().close();
    }
  }));
}
async function check2(page, name) { await settled(page); await page.screenshot({ path: path.join(shots, `${name}.png`) }); }

if (what === "acoes") {
  const page = await open({ moving: true, touch: true }), where = () => page.evaluate(() => location.pathname), back = async () => { await page.getByRole("heading", { name: "Página aberta" }).waitFor(); await page.evaluate(() => window.__go("/")); await page.locator(".en-in").waitFor(); };
  // Funciona antes de a cena existir.
  await page.evaluate(() => window.__session({ user: false }));
  await page.getByRole("button", { name: "Fazer Login" }).click(); assert.equal(await where(), "/login"); await back();
  await page.evaluate(() => window.__session({ profiles: 0 }));
  await page.getByRole("button", { name: "Pendências" }).click(); assert.equal(await where(), "/pending-applications"); await back();
  for (const [name, to] of [["Inscrição para Motoristas", "/apply"], ["Cadastro de Empresa", "/register-company"]]) {
    await page.getByRole("button", { name: "Quero me inscrever" }).click(); await page.getByRole("button", { name }).click(); assert.equal(await where(), to); await back();
  }
  await page.getByRole("button", { name: "Diagnóstico de Conectividade" }).click(); assert.equal(await where(), "/diagnostics"); await back();
  results.push("acesso: login, pendências, inscrições e diagnóstico");
  // Um só ambiente nas duas telas, com a foto da pessoa.
  await page.evaluate(() => window.__session({})); await ready(page, true);
  await page.evaluate(src => window.__vehicle("v1", src), photo);
  await page.evaluate(() => { window.__canvas = document.querySelector(".en-cena"); });
  await page.getByRole("button", { name: "Escolher perfil" }).click(); await page.getByRole("heading", { name: "Motorista" }).waitFor();
  assert(await page.evaluate(() => window.__canvas === document.querySelector(".en-cena")), "a cena deve ser a mesma nas duas telas");
  await page.waitForFunction(() => document.querySelector(".en-plano i + i img").src.startsWith("data:image"));
  assert.equal(await page.evaluate(() => document.documentElement.dataset.nvuAcesso), "v");
  results.push("uma cena só, com a foto do veículo da pessoa");
  // Voltar, empresa, sair.
  await page.getByRole("button", { name: "Voltar", exact: true }).click(); assert.equal(await where(), "/"); await page.getByRole("button", { name: "Escolher perfil" }).click();
  await page.getByRole("button", { name: /DC Transportes/ }).click(); await page.getByRole("radio", { name: /Rota Sul/ }).click(); assert.equal(await page.getByRole("dialog").count(), 0);
  // A escolha navega no próprio toque, sem esperar animação.
  const spent = await page.evaluate(() => { const from = performance.now(); document.querySelector(".en-motorista").click(); return [location.pathname, performance.now() - from]; });
  assert.equal(spent[0], "/driver/profile"); assert.deepEqual(await page.evaluate(() => window.__events.filter(e => e[0] === "switchRole")), [["switchRole", "driver", "b"]]);
  await page.getByRole("heading", { name: "Página aberta" }).waitFor(); await page.waitForFunction(() => !document.querySelector(".en-mundo"));
  assert.equal(await page.evaluate(() => document.documentElement.dataset.nvuAcesso), undefined);
  await page.waitForFunction(() => !document.querySelector(".en.saindo") && document.documentElement.dataset.nvuSaida === undefined);
  results.push(`escolher perfil: página aberta no toque (${Math.round(spent[1])} ms) e a cena sai sozinha`);
  await page.evaluate(() => { window.__events.length = 0; window.__go("/select-profile"); }); await page.getByRole("heading", { name: "Administrador" }).waitFor();
  await page.locator(".en-admin").click(); assert.equal(await where(), "/admin/fleet"); await page.getByRole("heading", { name: "Página aberta" }).waitFor();
  await page.evaluate(() => { window.__pending(12); window.__go("/select-profile"); }); await page.getByRole("button", { name: /Abrir 12 solicitações pendentes/ }).click(); await page.locator("dialog[open]").waitFor();
  await page.getByRole("button", { name: "Voltar para seleção de perfil" }).click(); await page.waitForFunction(() => !document.querySelector("dialog[open]"));
  await page.getByRole("button", { name: "Sair desta conta" }).click(); await page.getByRole("button", { name: "Fazer Login" }).waitFor(); assert.equal(await where(), "/");
  results.push("pendências, administrador e sair da conta");
  // Abertura: serra, estrela e veículos já estão no primeiro quadro pintado, e a cena ao vivo parte da mesma posição.
  const fresh = await page.context().newPage(); fresh.on("pageerror", error => errors.push(error.message));
  await fresh.addInitScript(() => { const look = () => { const all = [...document.querySelectorAll(".en-plano i:first-child img, .en-estrela")]; if (!all.length) return requestAnimationFrame(look); requestAnimationFrame(() => { window.__first = { n: all.length, ready: all.every(i => i.complete && i.naturalWidth > 0), live: !!document.querySelector(".en-cena.viva") }; }); }; look(); });
  await fresh.goto("http://127.0.0.1:43834/"); await fresh.reload(); await fresh.waitForFunction(() => window.__first);
  assert.deepEqual(await fresh.evaluate(() => window.__first), { n: 3, ready: true, live: false });
  assert(await fresh.evaluate(() => { const [a, b] = [...document.querySelectorAll(".en-plano i:first-child img")].map(i => i.getBoundingClientRect()); return b.width > 300 && b.bottom > innerHeight * .8 && b.left >= a.left - 1 && b.right <= a.right + 1; }), "veículos na estrada");
  results.push("abertura: serra, estrela e veículos juntos, antes da cena ao vivo");
  // Escolher o perfil com a página pesada: o retrato cobre a montagem, só opacity/transform se movem, e no toque nada muda de lugar.
  await fresh.evaluate(() => window.__go("/select-profile")); await fresh.getByRole("heading", { name: "Motorista" }).waitFor(); await ready(fresh, true);
  const place = () => fresh.evaluate(() => [".en-admin .en-ro", ".en-cb h1"].map(q => { const r = document.querySelector(q).getBoundingClientRect(); return [r.left, r.top].map(Math.round); })), rested = await (await settled(fresh), place());
  const spot = await fresh.locator(".en-motorista .en-ro").boundingBox(); await fresh.mouse.move(spot.x + 20, spot.y + 20); await fresh.mouse.down(); await settled(fresh);
  assert.deepEqual(await place(), rested, "tocar em um perfil não mexe no outro");
  await fresh.evaluate(() => { window.__heavy = 700; window.__log = []; const old = MutationObserver; new old(() => { const c = document.querySelector(".en.saindo"); window.__log.push([!!c, c ? getComputedStyle(c).opacity : "", !!document.querySelector("#root h1") && document.querySelector("#root h1").textContent]); }).observe(document.body, { childList: true, subtree: true }); });
  await fresh.mouse.up(); await fresh.waitForFunction(() => window.__log.some(l => l[2] === "Página aberta"));
  const opened = await fresh.evaluate(() => window.__log.find(l => l[2] === "Página aberta")); assert.deepEqual(opened.slice(0, 2), [true, "1"], "o retrato ainda cobre a tela quando a página acaba de montar");
  const moved = await fresh.evaluate(() => [...new Set(document.getAnimations().filter(a => a.effect.target?.closest?.(".saindo")).flatMap(a => a.effect.getKeyframes().flatMap(k => Object.keys(k))))].filter(k => !["offset", "computedOffset", "easing", "composite"].includes(k)).sort());
  assert(moved.length > 0 && moved.every(k => k === "opacity" || k === "transform"), moved.join());
  await fresh.waitForFunction(() => !document.querySelector(".en.saindo")); assert.equal(await fresh.evaluate(() => document.querySelector("#root main").getAnimations().length), 0);
  results.push("perfil com página pesada: retrato cobre a montagem, sem movimento no outro lado"); await fresh.close();
  // Placa que não dá conta: as mesmas telas, com as imagens paradas e nenhum quadro gasto.
  const weak = await open({ gl: false, moving: true }); await ready(weak, false);
  assert.equal(await weak.evaluate(() => getComputedStyle(document.querySelector(".en-cena")).display), "none"); await weak.getByRole("button", { name: "Escolher perfil" }).click(); await weak.getByRole("heading", { name: "Motorista" }).waitFor();
  results.push("sem placa de vídeo: imagens paradas, mesmas funções");
}
await browser.close();
assert.deepEqual(errors, []);
console.log(`entry-ui ${what}: PASS ${results.length}`); results.forEach(r => console.log(" ", r));
