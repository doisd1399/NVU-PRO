import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

/** Portal, login e Selecionar perfil reais, com o CSS de produção, o começo de index.html e a sessão simulada, para os testes da entrada. */
let playwright;
try { playwright = await import("playwright"); }
catch { playwright = await import(pathToFileURL(path.join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES, "playwright/index.mjs")).href); }
const root = process.cwd();
export const errors = [];
const assets = await fs.readdir("dist/assets");
const rank = n => n.startsWith("vendor-") ? 0 : n.startsWith("index-") ? 1 : 2;
const css = (await Promise.all(assets.filter(n => n.endsWith(".css")).sort((a, b) => rank(a) - rank(b)).map(n => fs.readFile(path.join("dist/assets", n), "utf8")))).join("\n");
assert(css.includes(".en-quadro"), "Run npm run build first");
const file = process.env.NVU_PHOTO || "scripts/fixtures/central-management/vehicle.jpg";
export const photo = `data:image/${file.endsWith("webp") ? "webp" : "jpeg"};base64,` + (await fs.readFile(file)).toString("base64");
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
export const PendingApplicationsCarousel=()=>null;export const preloadRoute=async()=>{};export const lazyPages={Portal:{preload:async()=>{}}};`;
const stub = { name: "sessao", setup(b) {
  b.onResolve({ filter: /(context\/AppContext|context\/CompanyContext|useCurrentUserPendingApplications|PendingApplicationsCarousel|lib\/routePreload|lib\/lazyPages)$/ }, () => ({ path: "sessao", namespace: "stub" }));
  b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: session, loader: "tsx", resolveDir: root }));
  // A conta Google: `__google` diz o que a janela dela responde.
  b.onResolve({ filter: /services\/googleAuthService$/ }, () => ({ path: "google", namespace: "google" })); b.onResolve({ filter: /lib\/firebase$/ }, args => args.importer.endsWith("Login.tsx") ? { path: "auth", namespace: "google" } : undefined);
  b.onLoad({ filter: /^google$/, namespace: "google" }, () => ({ contents: `export const GOOGLE_AUTH_SESSION_NOT_CONFIRMED="a",GOOGLE_IDENTITY_NOT_DISPLAYED="b",NATIVE_GOOGLE_PLUGIN_UNAVAILABLE="c",preloadGoogleIdentityServices=()=>{},signInWithGoogleAccount=()=>new Promise((ok,no)=>{const w=window;(w.__events).push(["google"]);w.__google=code=>code?no(Object.assign(new Error(code),{code})):ok({uid:"u1"});});`, loader: "js" }));
  b.onLoad({ filter: /^auth$/, namespace: "google" }, () => ({ contents: `export const auth={authStateReady:async()=>{},currentUser:{uid:"u1"}};`, loader: "js" }));
} };
/**
 * As regras valem antes de a entrada começar. A placa daqui é um programa, muito mais lento que a de um aparelho: com prazo folgado (o
 * tempo dela depende da máquina do teste, não do app) se confere que a tela só abre com tudo pronto, e com `?curto` o que acontece quando o prazo chega antes da cena.
 */
const rules = { name: "regras", setup(b) {
  b.onResolve({ filter: /^regras$/ }, () => ({ path: "regras", namespace: "regras" }));
  b.onLoad({ filter: /.*/, namespace: "regras" }, () => ({ contents: `import {entryRules} from "./src/components/entry/world";entryRules.anyGpu=!location.search.includes("semgl");entryRules.limit=location.search.includes("curto")?600:20000;`, loader: "ts", resolveDir: root }));
} };
/** A linha separada da cena, como o Vite a entrega: o código dela dentro do próprio pacote. */
const worker = { name: "linha", setup(b) {
  b.onResolve({ filter: /\?worker&inline$/ }, args => ({ path: path.resolve(args.resolveDir, args.path.replace(/\?.*$/, "") + ".ts"), namespace: "worker" }));
  b.onLoad({ filter: /.*/, namespace: "worker" }, async args => { const made = await build({ entryPoints: [args.path], bundle: true, write: false, format: "iife", target: "es2022" }); return { contents: `const code=${JSON.stringify(made.outputFiles[0].text)};export default class extends Worker{constructor(){super(URL.createObjectURL(new Blob([code],{type:"text/javascript"})));}}`, loader: "js" }; });
} };
const bundle = await build({ stdin: { sourcefile: "entry-qa.tsx", resolveDir: root, loader: "tsx", contents: `
import "regras";import {skipEntry} from "./src/components/entry/world";import "./src/components/entry/early";
import React,{useEffect} from "react";import {createRoot} from "react-dom/client";import {BrowserRouter,Routes,Route,useNavigate} from "react-router-dom";
import Portal from "./src/pages/Portal";import SelectProfile from "./src/pages/SelectProfile";import Login from "./src/pages/Login";
import {putVehiclePhotoRecord} from "./src/services/vehiclePhotoStore";import {vehiclePhotoKey} from "./src/lib/vehiclePhotoIdentity";import {rememberEntryVehicle} from "./src/lib/entryVehicle";
const w=window as any;w.__skip=skipEntry;
w.__vehicle=async(id:string,src:string,revision="r1",company="a")=>{const v={userId:"u1",simulatorId:"gto",vehicleId:id} as any;await putVehiclePhotoRecord({...v,key:vehiclePhotoKey(v),companyId:company,revision,imageDataUrl:src,posterDataUrl:src,contentType:"image/jpeg",status:"synced",updatedAt:Date.now()});rememberEntryVehicle(company,v);};
const Page=({name}:{name:string})=>{const go=useNavigate();w.__go=go;useEffect(()=>{void skipEntry();},[]);if(w.__heavy){const until=performance.now()+w.__heavy;w.__heavy=0;while(performance.now()<until);}return <main style={{padding:60}}><h1>{name}</h1></main>;};
const Go=()=>{w.__go=useNavigate();return null;};
createRoot(document.getElementById("root")!).render(<BrowserRouter><Go/><Routes><Route path="/" element={<Portal/>}/><Route path="/login" element={<Login/>}/><Route path="/select-profile" element={<SelectProfile/>}/><Route path="*" element={<Page name="Página aberta"/>}/></Routes></BrowserRouter>);` },
  bundle: true, write: false, format: "iife", platform: "browser", target: "es2022", jsx: "automatic", tsconfig: "tsconfig.json", plugins: [rules, stub, worker],
  loader: { ".css": "empty", ".webp": "dataurl", ".png": "dataurl", ".jpg": "dataurl", ".woff2": "empty" }, define: { "process.env.NODE_ENV": '"test"', "import.meta.env": "{}" } });
// O começo de index.html como ele é: imagens pedidas antes, a cor da espera e a tela que só abre inteira.
const index = await fs.readFile("index.html", "utf8"), preload = [index.match(/<style>[\s\S]*?<\/style>/)[0], index.match(/<script>(?:(?!<\/script>)[\s\S])*data-nvu-fechada[\s\S]*?<\/script>/)[0].replace("}, 5000);", "}, 25000);")].join("");
assert(preload.includes("25000"), "a proteção de index.html, também com folga");
const html = `<!doctype html><html lang="pt-BR" class="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${preload}<style>${css}</style></head><body><div id="root"></div><script>${bundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
export const browser = await playwright.chromium.launch({ headless: true,
  ...(process.env.NVU_CHROMIUM_EXECUTABLE ? { executablePath: process.env.NVU_CHROMIUM_EXECUTABLE } : {}), args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const TYPE = { webp: "image/webp", bin: "application/octet-stream", woff2: "font/woff2", png: "image/png", jpg: "image/jpeg", svg: "image/svg+xml" };
export async function open({ gl = true, moving = false, touch = false, size = [412, 880], at = "/", before = null, dpr = 1, hour = 21.5 } = {}) {
  const context = await browser.newContext({ reducedMotion: moving ? "no-preference" : "reduce", hasTouch: touch, viewport: { width: size[0], height: size[1] }, deviceScaleFactor: dpr });
  await context.route("**/*", async route => {
    const u = new URL(route.request().url());
    assert.equal(u.hostname, "127.0.0.1", "Only isolated local assets are allowed");
    if (u.pathname.startsWith("/assets/")) { const name = path.join(root, "dist", u.pathname), found = await fs.access(name).then(() => name, () => path.join(root, "public", u.pathname)); return route.fulfill({ body: await fs.readFile(found), contentType: TYPE[found.split(".").pop()] || "text/plain" }); }
    return route.fulfill({ body: html, contentType: "text/html" });
  });
  const page = await context.newPage(); page.setDefaultTimeout(30000); page.on("pageerror", error => errors.push(error.message));
  // A paisagem acompanha o relógio do aparelho.
  // Só a hora do dia é fixa: o relógio de teste do navegador também mexeria no cronômetro da abertura.
  await page.context().addInitScript(at => { Date.prototype.getHours = () => Math.floor(at); Date.prototype.getMinutes = () => Math.round(at % 1 * 60); Date.prototype.getSeconds = () => 0; }, hour);
  if (before) await page.addInitScript(before);
  await page.goto(`http://127.0.0.1:43834${at}${gl ? "" : "?semgl"}`); await page.locator(".en-tela, h1").first().waitFor();
  return page;
}
