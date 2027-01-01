import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

// Carteira: a folha da empresa (saldo por motorista, antecipar, pagar) e o saldo visto pelo motorista, com os componentes reais e o CSS de produção.
const shots = process.env.NVU_SHOTS || "", root = process.cwd(), errors = [];
let playwright;
try { playwright = await import("playwright"); }
catch { playwright = await import(pathToFileURL(path.join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES, "playwright/index.mjs")).href); }
const assets = await fs.readdir("dist/assets"), rank = n => n.startsWith("vendor-") ? 0 : n.startsWith("index-") ? 1 : 2;
const css = (await Promise.all(assets.filter(n => n.endsWith(".css")).sort((a, b) => rank(a) - rank(b)).map(n => fs.readFile(path.join("dist/assets", n), "utf8")))).join("\n");
assert(css.includes(".b2p-bal"), "Run npm run build first");
const bundle = await build({ stdin: { sourcefile: "payroll-qa.tsx", resolveDir: root, loader: "tsx", contents: `
import React from "react";import {createRoot} from "react-dom/client";import {flushSync} from "react-dom";
import {PayrollTab} from "./src/pages/admin/RewardPayroll";import {ReceiptsTab} from "./src/pages/driver/RewardPayments";import {normalizeOffer} from "./src/lib/rewards";import {normalizePayment} from "./src/lib/rewardPayments";
const w=window as any;w.__calls=[];const NOW=Date.parse("2027-01-01T15:00:00Z");Date.now=()=>NOW;
const W=["2026-12-14","2026-12-21","2026-12-28"],D=[["d1","Naylson da Silva Albuquerque"],["d2","Dudu"],["d3","Caio Lima"]];
const offer=(id:string,d:number,trips:number[],o={})=>normalizeOffer(id,{companyId:"c",companyName:"DC Transportes",driverId:D[d][0],driverName:D[d][1],status:"accepted",name:"Missão Ferrovia · BLS - "+id+" · Semanal",missionId:"m",perTripCents:24000,trips:trips.reduce((a,b)=>a+b),totalCents:trips.reduce((a,b)=>a+b)*24000,completedAtMs:NOW-864e5,weekTrips:Object.fromEntries(trips.map((t,i)=>[W[i],t]).filter(x=>x[1])),...o});
const pay=(id:string,d:number,status:string,cents:number,offerId:string,o={})=>normalizePayment(id,{companyId:"c",companyName:"DC Transportes",driverId:D[d][0],driverName:D[d][1],status,amountCents:cents,payrollAtMs:Date.parse("2026-12-25T11:00:00Z"),pixKey:"52998224725",pixType:"cpf",items:[{offerId,cents,campaignName:"Missão Ferrovia"}],...o});
const offers=[offer("170",0,[3,4,5],{settledCents:168000}),offer("210",0,[0,0,4],{missionReleaseMs:NOW+1e9,missionFrequency:"Mensal",name:"Missão Ferrovia · BLS - 210 · Mensal"}),offer("300",1,[1,0,2],{settledCents:24000}),offer("400",2,[0,2,0],{settledCents:48000}),normalizeOffer("x",{companyId:"c",companyName:"DC Transportes",driverId:"d3",driverName:"Caio Lima",status:"accepted",name:"Cargas SP",totalCents:5000,trips:2,maxTripsPerDriver:6})];
const payments=[pay("p1",0,"pending",168000,"170"),pay("p2",1,"contested",24000,"300",{contestReason:"não caiu"}),pay("p3",2,"paid",48000,"400")];
const r=createRoot(document.getElementById("root")!);
w.__show=(what:string,payDay:number|null,none=false)=>flushSync(()=>r.render(<main className={"nvu-workspace-theme "+(what==="empresa"?"nvu-admin-workspace":"nvu-driver-workspace")}><div className="nvu-central-page nvu-b2p" data-gx-page="rewards" data-gx-root=""><div className="nvu-central-stack">{what==="empresa"
 ?<PayrollTab key={String(payDay)} companyId="c" offers={none?[]:offers} payments={none?[]:payments} payDay={payDay} ready now={NOW} onOpen={id=>w.__calls.push(["open",id])}/>
 :<ReceiptsTab offers={offers.filter(o=>o.driverId==="d1")} payments={payments.filter(p=>p.driverId==="d1")} pix={null} ready onOpen={id=>w.__calls.push(["open",id])}/>}</div></div></main>));` },
  bundle: true, write: false, format: "iife", platform: "browser", target: "es2022", jsx: "automatic", tsconfig: "tsconfig.json", loader: { ".css": "empty", ".webp": "dataurl", ".png": "dataurl", ".jpg": "dataurl", ".svg": "dataurl" }, define: { "process.env.NODE_ENV": '"test"', "import.meta.env": "{}" },
  plugins: [{ name: "fixtures", setup(b) {
    b.onLoad({ filter: /services\/rewardService\.ts$/ }, () => ({ loader: "ts", contents: `const w=window as any;export const rewardService={generatePayroll:async(c:string,r:string,advance=false)=>{w.__calls.push(["generate",c,!!r,advance]);return {success:true,payments:2,totalCents:1,replayed:false,partial:false,advance:w.__old?undefined:advance};},setPayDay:async(c:string,d:number)=>{w.__calls.push(["day",d]);},setPix:async()=>{}} as any;` }));
    b.onLoad({ filter: /CompetitionPrizesSection\.tsx$/ }, () => ({ loader: "tsx", contents: "export const CompetitionPrizesSection=()=>null;" }));
    b.onResolve({ filter: /firebase(\/|$)|contexts?\/|ReceiptAttach$/ }, args => ({ path: args.path, namespace: "stub" })); b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ loader: "js", contents: "module.exports=new Proxy({},{get:(_,k)=>k==='__esModule'?true:()=>({})});" }));
  } }] });
const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body><div id="root"></div><script>${bundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
const browser = await playwright.chromium.launch({ headless: true, ...(process.env.NVU_CHROMIUM_EXECUTABLE ? { executablePath: process.env.NVU_CHROMIUM_EXECUTABLE } : {}), args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const SIZES = [[360, 740], [412, 880], [915, 412], [1366, 768]];
async function run(dark) {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  await context.route("**/*", route => { const u = new URL(route.request().url()), name = path.join(root, "dist", u.pathname); return u.pathname.startsWith("/assets/") ? fs.readFile(name).then(body => route.fulfill({ body, contentType: name.endsWith("woff2") ? "font/woff2" : "application/octet-stream" }), () => route.abort()) : route.fulfill({ body: html, contentType: "text/html" }); });
  const page = await context.newPage(); page.setDefaultTimeout(8000); page.on("pageerror", e => errors.push(e.message)); await page.goto("http://127.0.0.1:43834/"); await page.evaluate(dark => document.documentElement.classList.toggle("dark", dark), dark);
  const calls = () => page.evaluate(() => window.__calls.splice(0)), show = (...a) => page.evaluate(a => window.__show(...a), a);
  const cut = () => page.evaluate(() => [...document.querySelectorAll(".b2p-bal *,.b2p-sum *,.b2p-btn,.b2p-check")].filter(n => n.getClientRects().length && !(n instanceof SVGElement) && n.tagName !== "I" && (n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).display !== "inline")).map(n => n.className + n.textContent).concat(document.documentElement.scrollWidth > innerWidth ? ["lateral"] : []));
  for (const [width, height] of SIZES) for (const what of ["empresa", "motorista"]) {
    await page.setViewportSize({ width, height }); await show(what, 1); await page.evaluate(() => document.fonts.ready);
    if (what === "empresa") await page.getByRole("button", { name: "Ver por semana" }).first().click();
    assert.deepEqual(await cut(), [], `${dark} ${width} ${what}`);
    if (shots) await page.screenshot({ path: path.join(shots, `${dark ? "n" : "d"}${width}-${what}.png`), fullPage: true });
  }
  await show("empresa", null); const text = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  assert.doesNotMatch(text, /8h/, "sem horário obrigatório"); assert.match(text, /Gerar folha de R\$ ?1\.680,00/); // 1.200 do Naylson (fora o mensal) + 480 do Dudu
  const card = async n => (await page.getByTestId("driver-balance").nth(n).innerText()).replace(/\s+/g, " ");
  // Naylson: 12 viagens semanais + 4 mensais de R$ 240; as 7 primeiras já estão em uma folha ainda não paga.
  assert.match(await card(0), /Esta semana R\$ ?2\.160,00 Acumulado R\$ ?1\.680,00 Total pendente R\$ ?3\.840,00/); assert.match(await card(0), /R\$ ?960,00 do mês em andamento/); assert.match(await card(0), /Pagar R\$ ?1\.680,00/);
  assert.match(await card(1), /Esta semana R\$ ?480,00 Acumulado R\$ ?240,00 Total pendente R\$ ?720,00/); assert.match(await card(1), /Contestado/);
  assert.match(await card(2), /Total pendente R\$ ?0,00/); assert.match(await card(2), /R\$ ?480,00 pago, aguardando confirmação/);
  await page.getByRole("button", { name: /^Naylson.*A pagar$/ }).click(); assert.deepEqual(await calls(), [["open", "p1"]]);
  await show("empresa", 1); await page.getByText("Próxima folha: segunda, 04/01. Gere antes, se quiser.").waitFor(); await page.getByRole("switch", { name: /Antecipar ganhos do mês/ }).click(); await page.getByRole("button", { name: /Antecipar folha de R\$\s?2\.640,00/ }).click(); await page.getByRole("button", { name: /Antecipar folha de R\$\s?1\.680,00/ }).waitFor(); assert.deepEqual(await calls(), [["generate", "c", true, true]]);
  await show("empresa", 5); await page.getByText("Hoje é dia de pagamento. Gere a qualquer hora.").waitFor(); await page.getByRole("button", { name: /^Gerar folha de/ }).click(); await page.waitForFunction(() => window.__calls.length); assert.deepEqual(await calls(), [["generate", "c", true, false]]);
  await show("empresa", 5, true); assert.equal(await page.getByRole("button", { name: "Nada novo para a folha" }).isDisabled(), true); await page.getByText("Nenhum ganho pendente.").waitFor();
  await context.close();
}
try { if (shots) await fs.mkdir(shots, { recursive: true }); await Promise.all([run(true), run(false)]); assert.deepEqual(errors, []); console.log("payroll-ui: PASS"); } finally { await browser.close(); }
