import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

// Chegada: a tela da operação finalizada (OperationResultModal → OperationArrival) com os componentes reais e o CSS de produção.
//   telas: os três formatos, claro e escuro, no prazo e fora dele, com e sem WebGL — tudo na área visível, nada cortado.
//   fila: a próxima operação entregue pelo NVU Intelligence: conferindo, recebida, veículo, falha ao iniciar e sem fila.
//   acoes: a animação e o toque que a pula, viagens, compartilhar, pedido de novo trabalho, voltar e a foto que chega depois.
const what = process.argv[2] || "telas", shots = process.env.NVU_SHOTS || "";
let playwright;
try { playwright = await import("playwright"); }
catch { playwright = await import(pathToFileURL(path.join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES, "playwright/index.mjs")).href); }
const root = process.cwd(), errors = [], results = [];
const assets = await fs.readdir("dist/assets");
const rank = n => n.startsWith("vendor-") ? 0 : n.startsWith("index-") ? 1 : 2;
const css = (await Promise.all(assets.filter(n => n.endsWith(".css")).sort((a, b) => rank(a) - rank(b)).map(n => fs.readFile(path.join("dist/assets", n), "utf8")))).join("\n");
assert(css.includes(".nvu-ch"), "Run npm run build first");
const file = process.env.NVU_PHOTO || "scripts/fixtures/central-management/vehicle.jpg";
const photo = `data:image/${file.endsWith("webp") ? "webp" : "jpeg"};base64,` + (await fs.readFile(file)).toString("base64");
const bundle = await build({ stdin: { sourcefile: "arrival-qa.tsx", resolveDir: root, loader: "tsx", contents: `
import React,{useState} from "react";import {createRoot} from "react-dom/client";
import {OperationResultModal} from "./src/components/OperationResultModal";import {buildOperationResultSummary,refreshOperationResult} from "./src/lib/operationResultSummary";
const w=window as any;w.__events=[];w.__src=${JSON.stringify(photo)};
const START=Date.UTC(2026,11,23,11,4,7),DAY=864e5,DUE=START+6*DAY+3000;
/** O mesmo caminho do app: o trabalho e os recibos viram o resultado mostrado. */
w.__make=(o={} as any)=>{const late=!!o.late,n=o.trips??6,last=o.last??(late?DUE+31*36e5:DUE-26*36e5),values=o.values||[1840000,2210000,2785000,1990000,2460000,2105000];
  const trips=Array.from({length:n},(_,k)=>{const at=new Date(START+(last-START)*(k+1)/n+(k<n-1&&!o.even?((k*7919)%11-5)*18e5:0)).toISOString();return {id:"t"+k,jobId:"j",driverId:"d",companyId:"c",status:"completed",recordStatus:"completed",serverValidatedAt:at,completedAt:at,...(o.noValue?.includes(k)?{}:{valorCents:values[k%values.length],currency:o.currency?.[k%o.currency.length]||"BRL"})};});
  return buildOperationResultSummary({job:{id:"j",driverId:"d",companyId:"c",contractId:"k",status:"completed",progress:n,assignedAt:new Date(START).toISOString(),...(o.noDeadline?{}:{dueAt:new Date(DUE).toISOString()}),completedAt:new Date(last).toISOString()} as any,
    contract:{id:"k",companyId:"c",name:o.name||"BLS - 170",totalDeliveries:n} as any,trips,vehicleName:o.vehicle||"Scania 113",trailerName:o.trailer||"Baú 3 eixos",showTrailer:!o.noTrailer});};
w.__refresh=refreshOperationResult;
function App(){const [s,set]=useState({open:false,turn:0,data:null as any,src:w.__src as any,frames:undefined as any,name:"Seu nome",sent:true,incoming:undefined as any});w.__set=(p:any)=>set(c=>({...c,...p,turn:p.data||p.open?c.turn+1:c.turn}));
return <main className="nvu-workspace-theme nvu-driver-workspace"><button id="antes">Página</button><OperationResultModal key={s.turn} isOpen={s.open} resultData={s.data} photo={{src:s.src,frames:s.frames}} driverName={s.name} incoming={s.incoming?.state==="ready"?{...s.incoming,start:async(id:string)=>{w.__events.push("start:"+id);await new Promise(r=>setTimeout(r,80));if(s.incoming.fails)throw new Error("QUEUE_PREVIEW_STALE");}}:s.incoming}
  onClose={()=>{w.__events.push("close");w.__set({open:false});}} onRequestNewJob={async()=>{w.__events.push("request");await new Promise(r=>setTimeout(r,60));return s.sent;}}/></main>;}
createRoot(document.getElementById("root")!).render(<App/>);` }, bundle: true, write: false, format: "iife", platform: "browser", target: "es2022", jsx: "automatic", tsconfig: "tsconfig.json",
  loader: { ".css": "empty", ".webp": "dataurl" }, define: { "process.env.NODE_ENV": '"test"', "import.meta.env": "{}" } });
const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body><div id="root"></div><script>${bundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
const browser = await playwright.chromium.launch({ headless: true,
  ...(process.env.NVU_CHROMIUM_EXECUTABLE ? { executablePath: process.env.NVU_CHROMIUM_EXECUTABLE } : {}), args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const FORMATS = [["v", 412, 880], ["v", 360, 640], ["h", 915, 412], ["d", 1440, 810], ["d", 1280, 690]];
async function open({ noGl = false, moving = false, touch = false, android = false } = {}) {
  const context = await browser.newContext({ reducedMotion: moving ? "no-preference" : "reduce", hasTouch: touch });
  if (noGl) await context.addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return /webgl/.test(type) ? null : get.call(this, type, ...rest); }; });
  if (android) await context.addInitScript(() => { window.androidBridge = { postMessage() {} }; window.Capacitor = { PluginHeaders: [{ name: "NvuShare", methods: [{ name: "shareImage", rtype: "promise" }] }],
    nativePromise: async (plugin, method, input) => { window.__events.push([plugin, method, input.data.slice(0, 4), input.title]); if (window.__shareFails) throw new Error("SHARE_UNAVAILABLE"); } }; });
  await context.route("**/*", async route => {
    const u = new URL(route.request().url());
    assert.equal(u.hostname, "127.0.0.1", "Only isolated local assets are allowed");
    if (u.pathname.startsWith("/assets/")) { const name = path.join(root, "dist", u.pathname), found = await fs.access(name).then(() => name, () => path.join(root, "public", u.pathname)); return route.fulfill({ body: await fs.readFile(found), contentType: found.endsWith("woff2") ? "font/woff2" : "application/octet-stream" }); }
    return route.fulfill({ body: html, contentType: "text/html" });
  });
  const page = await context.newPage(); page.setDefaultTimeout(20000); page.on("pageerror", error => errors.push(error.message));
  await page.goto("http://127.0.0.1:43833/"); await page.waitForFunction(() => window.__set);
  return page;
}
const show = async (page, options, rest = {}) => { await page.evaluate(([options, rest]) => window.__set({ open: true, data: window.__make(options), ...rest }), [options, rest]); await page.getByTestId("operation-result").waitFor(); };
const act = (page, n) => page.waitForFunction(n => Number(document.querySelector(".nvu-ch")?.dataset.ato) >= n, n);
const theme = (page, dark) => page.evaluate(dark => { document.documentElement.classList.toggle("dark", dark); window.dispatchEvent(new CustomEvent("nvu:theme-change", { detail: dark ? "dark" : "light" })); }, dark);
/** Tudo o que se lê ou toca cabe na tela, sem corte e sem um texto por cima do outro. */
const audit = page => page.evaluate(async () => {
  await document.fonts.ready; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const host = document.querySelector(".nvu-ch"), out = [], live = [...host.querySelectorAll(".ch-tela")].filter(n => !n.inert).at(-1), box = n => n.getBoundingClientRect();
  const texts = [...live.querySelectorAll("button:not([role=radio]),h2,h3,.ch-nova,.ch-nova p,.ch-selo,.ch-ve,.ch-via,.ch-gan>*,.ch-fa>div,canvas,.ch-pz,.ch-dia")].filter(n => box(n).width);
  const roll = live.querySelector(".ch-rola"), scrolls = Boolean(roll && (roll.scrollWidth > roll.clientWidth + 1 || roll.scrollHeight > roll.clientHeight + 1));
  for (const n of texts) { const b = box(n); if ((!scrolls || !roll.contains(n)) && (b.left < -1 || b.right > innerWidth + 1 || b.top < -1 || b.bottom > innerHeight + 1)) out.push(["fora", n.className || n.tagName, b.left, b.top, b.right, b.bottom].map(v => typeof v === "number" ? Math.round(v) : v)); }
  const inner = n => { const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect(), slack = b.height * .16; /* a caixa da letra tem folga em cima e embaixo */ return { left: b.left, right: b.right, top: b.top + slack, bottom: b.bottom - slack }; };
  const words = [...live.querySelectorAll(".ch-marca,.ch-selo,.ch-nome,.ch-ve,.ch-gan span,.ch-gan b,.ch-gan small,.ch-fa>div,.ch-linha b,.ch-linha small,.ch-linha em,.ch-rot b,.ch-rot em,.ch-dia,.ch-pz,.ch-ac button:not([role=radio]),.ch-nova :is(header>span,header>b,small,h3,p),.ch-lado .ch-go")];
  for (let a = 0; a < words.length; a++) for (let b = a + 1; b < words.length; b++) { const p = inner(words[a]), q = inner(words[b]), x = Math.min(p.right, q.right) - Math.max(p.left, q.left), y = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top); if (x > 2 && y > 4) out.push(["sobreposto", words[a].innerText, words[b].innerText, Math.round(x), Math.round(y)]); }
  return { out, scrolls, side: document.documentElement.scrollWidth - innerWidth, text: live.innerText.replace(/\s+/g, " ") };
});
const shot = async (page, name) => { if (!shots) return; await page.waitForTimeout(1200); await page.screenshot({ path: path.join(shots, `${name}.png`) }); };

async function screens(noGl, dark) {
  const page = await open({ noGl }), light = dark ? "escuro" : "claro";
  await theme(page, dark);
  for (const [format, width, height] of noGl ? FORMATS.filter((_, n) => n % 2 === 0) : FORMATS) for (const late of [false, true]) {
    const tag = `${noGl ? "sem WebGL " : ""}${light} ${format} ${width}x${height} ${late ? "fora do prazo" : "no prazo"}`, name = `${noGl ? "x" : ""}${dark ? "n" : "d"}${format}${width}${late ? "f" : "p"}`;
    await page.setViewportSize({ width, height }); await show(page, { late }); await act(page, 2);
    await page.waitForSelector(noGl ? ".nvu-ch[data-flat]" : ".nvu-ch[data-pronta] .lg-cena");
    assert.equal(await page.locator(".nvu-ch").getAttribute("data-format"), format, tag);
    let m = await audit(page);
    assert.deepEqual(m.out, [], tag); assert(m.side <= 0, `${tag}: sem rolagem lateral`);
    assert.match(m.text, late ? /Finalizada fora do prazo/ : /Finalizada no prazo/, tag); assert.match(m.text, /prazo de 6 dias/, `${tag}: 6 dias e 3 segundos continuam 6 dias`);
    assert.match(m.text, late ? /Atraso 1d 7h/i : /Sobrou 1d 2h/i, tag); assert.match(m.text, /R\$ ?133\.900,00/, tag);
    const orange = await page.locator(".ch-via i[data-late]").count(); assert(late ? orange >= 1 && orange < 6 : orange === 0, `${tag}: só as viagens depois do prazo em laranja (${orange})`);
    await shot(page, `${name}-fim`);
    await page.getByRole("button", { name: "Ver viagens" }).click(); m = await audit(page);
    assert.deepEqual(m.out, [], `${tag} viagens`); assert.match(m.text, /Melhor viagem/, tag); assert.match(m.text, /R\$ ?27\.850,00/, tag); assert.match(m.text, /Prazo: 29\/12/, tag);
    await shot(page, `${name}-viagens`);
    await page.getByRole("button", { name: "Voltar" }).click(); await page.getByRole("button", { name: "Compartilhar" }).click(); await page.locator(".ch-arte[data-pronto]").waitFor(); m = await audit(page);
    assert.deepEqual(m.out, [], `${tag} compartilhar`); await shot(page, `${name}-cartao`);
    results.push(tag);
  }
  await page.close();
}
async function odd() {
  // Casos menos comuns: nome comprido, sem prazo, muitas viagens, uma só, moedas diferentes, viagem sem valor e nenhuma viagem.
  const page = await open(); await theme(page, true);
  const cases = { longo: { name: "TRANSPORTE DE EQUIPAMENTOS ESPECIAIS NORTE - 1250", vehicle: "Mercedes-Benz Actros 2651 Evolution", trailer: "Prancha rebaixada extensível 4 eixos" }, semprazo: { noDeadline: true, trips: 3 }, muitas: { trips: 40, late: true }, uma: { trips: 1 },
    moedas: { currency: ["BRL", "USD"], trips: 5, values: [1234567890, 987654321] }, semvalor: { noValue: [1, 2], trips: 4 }, milhoes: { values: [9876543210] } };
  for (const [name, options] of Object.entries(cases)) for (const [format, width, height] of [FORMATS[1], FORMATS[2], FORMATS[4]]) {
    await page.setViewportSize({ width, height }); await show(page, options); await act(page, 2);
    let m = await audit(page); assert.deepEqual(m.out, [], `${name} ${format}`);
    if (name === "semprazo") { assert.match(m.text, /Operação finalizada/); assert.doesNotMatch(m.text, /prazo|Sobrou|Atraso/i, "sem prazo, nada fala de prazo"); }
    if (name === "semvalor") assert.match(m.text, /2 viagens ficaram fora dos ganhos/);
    if (name === "moedas") assert.match(m.text, /R\$[\s\S]*(US\$|\$)/);
    if (name === "muitas") assert.equal(await page.locator(".ch-via i").count(), 24);
    await shot(page, `caso-${name}-${format}-fim`);
    await page.getByRole("button", { name: "Ver viagens" }).click(); m = await audit(page); assert.deepEqual(m.out, [], `${name} ${format} viagens`);
    if (name === "muitas") { assert(m.scrolls, "40 viagens rolam"); await page.locator(".ch-linha,.ch-rot").last().scrollIntoViewIfNeeded(); }
    await shot(page, `caso-${name}-${format}-viagens`);
    results.push(`${name} ${format}`);
  }
  await page.setViewportSize({ width: 412, height: 880 }); await show(page, { trips: 0 }); await act(page, 2);
  assert.equal(await page.getByRole("button", { name: "Ver viagens" }).count(), 0, "sem viagens registradas não há o que abrir");
  assert.deepEqual((await audit(page)).out, []); await shot(page, "caso-nenhuma-v-fim");
  // Resultado guardado por uma versão anterior: sem as viagens e com o prazo contado errado.
  const old = await page.evaluate(() => { const now = window.__make({}), { trips, jobId, startAt, dueAt, ...saved } = now; return [window.__refresh({ ...saved, prazoTotal: "7 dias" }, now, false), window.__refresh({ ...saved, prazoTotal: "7 dias" }, now, true)].map(r => [r.prazoTotal, r.jobId, r.trips?.length ?? 0]); });
  assert.deepEqual(old, [["6 dias", "j", 0], ["6 dias", "j", 6]]);
  await page.close();
}
/** A próxima da fila chega sozinha, sem espera: o que o servidor responde aparece e já pode ser assumido. */
async function queue() {
  const NEXT = { state: "ready", key: "a", count: 7, mission: "Missão Ferrovia", position: 3, name: "BLS - 210", kind: "truck", trips: 5, days: 3, pay: 24000, detailed: false, vehicles: [{ id: "v1", name: "Volvo 113" }, { id: "v2", name: "Mercedes-Benz Axor 2544" }, { id: "v3", name: "Scania R450" }], vehicleId: "v1", locked: false };
  const LONG = { ...NEXT, key: "b", mission: "Contratos de transporte pesado do Norte e Nordeste", name: "TRANSPORTE DE EQUIPAMENTOS ESPECIAIS NORTE - 1250", kind: "carreta", detailed: true, vehicles: NEXT.vehicles.slice(1, 2), vehicleId: "v2", locked: true };
  await Promise.all([true, false].map(async dark => {
    const page = await open(); await theme(page, dark);
    for (const [format, width, height] of FORMATS) for (const [name, incoming] of [["nova", NEXT], ["longa", LONG], ["conferindo", { state: "checking" }]]) {
      const tag = `${dark ? "escuro" : "claro"} ${format} ${width}x${height} ${name}`;
      await page.setViewportSize({ width, height }); await show(page, { late: name === "longa" }, { incoming }); await act(page, 2);
      const m = await audit(page); assert.deepEqual(m.out, [], tag); assert(m.side <= 0, tag);
      assert.equal(await page.getByRole("button", { name: "Solicitar Novo Trabalho" }).count(), 0, `${tag}: a fila já traz a próxima, não há o que pedir`);
      if (name === "nova") { assert.match(m.text, /Nova operação recebida/); assert.match(m.text, /Missão Ferrovia, operação 3 de 7/); assert.match(m.text, /5 viagens · 3 dias/); assert.match(m.text, /R\$ ?240,00 por viagem/); }
      await shot(page, `fila-${dark ? "n" : "d"}${format}${width}-${name}`); results.push(tag);
    }
    await page.close();
  }));
  const page = await open({ moving: true }), events = () => page.evaluate(() => window.__events.splice(0)); await page.setViewportSize({ width: 412, height: 880 }); await theme(page, true);
  await show(page, {}, { incoming: { state: "checking" } }); await act(page, 2); assert.match(await page.getByTestId("incoming-operation").innerText(), /Conferindo a sua fila/);
  // Recebida: responde no mesmo instante, com a entrada ainda em movimento.
  const wait = await page.evaluate(async next => { window.__set({ incoming: next }); const from = performance.now(); while (!document.querySelector(".ch-nova .ch-go")) await new Promise(r => requestAnimationFrame(r)); return performance.now() - from; }, { ...NEXT, fails: true });
  assert(wait < 400, `aparece sem atraso (${Math.round(wait)} ms)`);
  await page.getByRole("radio", { name: "Mercedes-Benz Axor 2544" }).click(); await page.getByRole("button", { name: "Assumir operação" }).click(); await page.getByRole("button", { name: "Iniciando…" }).waitFor();
  await page.locator('.ch-aviso[data-on]').waitFor(); await page.getByRole("button", { name: "Assumir operação" }).waitFor(); assert.deepEqual(await events(), ["start:v2"], "falha avisa e deixa tentar de novo");
  // Outra operação no lugar: o veículo escolhido continua, se ainda estiver liberado.
  await page.evaluate(next => window.__set({ incoming: next }), { ...NEXT, key: "c", name: "BLS - 300" }); await page.getByText("BLS - 300").waitFor();
  assert.equal(await page.getByRole("radio", { name: "Mercedes-Benz Axor 2544" }).getAttribute("aria-checked"), "true");
  await page.evaluate(next => window.__set({ incoming: next }), { ...NEXT, key: "d", vehicles: NEXT.vehicles.slice(0, 2), vehicleId: "" });
  await page.evaluate(() => window.__set({ incoming: undefined })); await page.getByRole("button", { name: "Solicitar Novo Trabalho" }).waitFor();
  await page.evaluate(next => window.__set({ incoming: next }), { ...NEXT, key: "e", vehicleId: "" }); await page.getByRole("button", { name: "Escolha o veículo" }).waitFor(); assert.equal(await page.getByRole("button", { name: "Escolha o veículo" }).isDisabled(), true);
  await page.getByRole("button", { name: "Ver viagens" }).click(); await page.getByRole("button", { name: "Voltar" }).click(); await page.getByTestId("incoming-operation").waitFor();
  results.push("conferindo, recebida, veículo, falha, troca, sem fila"); await page.close();
}
/** Brilho médio da foto e quanto de laranja há em volta da estrela, lidos da tela. */
const light = async (page, clip) => { const png = (await page.screenshot({ clip })).toString("base64"); return page.evaluate(async src => {
  const image = await createImageBitmap(await (await fetch("data:image/png;base64," + src)).blob()), c = new OffscreenCanvas(image.width, image.height).getContext("2d"); c.drawImage(image, 0, 0);
  const d = c.getImageData(0, 0, image.width, image.height).data; let sum = 0, warm = 0, cold = 0; for (let n = 0; n < d.length; n += 4) { sum += d[n] + d[n + 1] + d[n + 2]; if (d[n] > d[n + 2] + 60) warm++; if (d[n + 2] > d[n] + 60) cold++; } return { mean: sum / (d.length / 4) / 3, warm, cold }; }, png); };
async function actions() {
  const page = await open({ moving: true }), events = () => page.evaluate(() => window.__events.splice(0));
  await page.setViewportSize({ width: 412, height: 880 }); await theme(page, true);
  const truck = { x: 60, y: 200, width: 290, height: 150 };
  // A foto só aparece quando a luz da estrela a revela; antes disso nada de outra foto.
  await show(page, { late: false }); await page.waitForSelector(".nvu-ch[data-pronta]");
  const before = await light(page, truck); if (shots) await page.screenshot({ path: path.join(shots, "anim-0.png") });
  assert.equal(await page.locator(".nvu-ch").getAttribute("data-ato"), "0", "começa antes da linha de chegada");
  await act(page, 2); await page.waitForTimeout(1500);
  const after = await light(page, truck); assert(after.mean > before.mean + 12, `a luz revela o caminhão ${JSON.stringify([before, after])}`);
  // O primeiro toque durante a animação só a termina: não aciona o que está embaixo.
  await show(page, { late: true }); await page.waitForSelector(".nvu-ch[data-pronta]");
  await page.mouse.click(206, 700); await act(page, 2); assert.deepEqual(await events(), [], "o toque que pula a animação não aciona nada");
  await page.waitForTimeout(1200);
  const seal = await page.locator(".ch-nome").boundingBox(), star = { x: 300, y: Math.max(0, seal.y - 30), width: 110, height: seal.height + 60 };
  const orange = await light(page, star); assert(orange.warm > orange.cold * 4 && orange.warm > 60, `fora do prazo a estrela é laranja ${JSON.stringify(orange)}`);
  await show(page, { late: false }); await page.waitForSelector(".nvu-ch[data-pronta]"); await page.mouse.click(206, 300); await act(page, 2); await page.waitForTimeout(1200);
  const teal = await light(page, star); assert(teal.cold > teal.warm, `no prazo ela é turquesa ${JSON.stringify(teal)}`);
  // Segurar na foto: a estrela vai até lá.
  await page.waitForTimeout(600); const calm = await light(page, { x: 150, y: 190, width: 110, height: 90 }); await page.mouse.move(205, 235); await page.mouse.down(); await page.waitForTimeout(900);
  const lit = await light(page, { x: 150, y: 190, width: 110, height: 90 }); await page.mouse.up(); assert(lit.mean > calm.mean + 6, `segurar ilumina a foto ${JSON.stringify([calm, lit])}`);
  // Viagens: escolher outra leva a estrela até ela.
  await page.getByRole("button", { name: "Ver viagens" }).click();
  assert.equal(await page.locator(".ch-linha[data-me]").getAttribute("aria-pressed"), "true", "abre na melhor viagem");
  await page.locator(".ch-linha").first().click(); assert.equal(await page.locator(".ch-linha").first().getAttribute("aria-pressed"), "true");
  await page.keyboard.press("Escape"); assert.equal(await page.locator(".nvu-ch").getAttribute("data-tela"), "fim", "Voltar sai das viagens, não da tela"); assert.deepEqual(await events(), []);
  // Compartilhar: a imagem muda com as opções; no computador, copiar e salvar.
  await page.getByRole("button", { name: "Compartilhar" }).click(); const art = page.locator(".ch-arte"); await page.locator(".ch-arte[data-pronto]").waitFor();
  const picture = () => art.evaluate(async c => { await new Promise(r => setTimeout(r, 250)); return `${c.width}x${c.height}:${c.toDataURL("image/jpeg", .5).length}`; });
  const full = await picture(); assert.match(full, /^1080x1920/);
  await page.getByRole("switch", { name: "Mostrar ganhos" }).click(); const noMoney = await picture(); assert.notEqual(noMoney, full);
  await page.getByRole("switch", { name: "Mostrar meu nome" }).click(); assert.notEqual(await picture(), noMoney);
  await page.getByRole("button", { name: "Quadrado" }).click(); assert.match(await picture(), /^1080x1080/);
  const saved = page.waitForEvent("download"); await page.getByRole("button", { name: "Salvar imagem" }).click(); assert.equal((await saved).suggestedFilename(), "BLS-170.jpg"); await page.getByText("Imagem salva.").waitFor();
  await page.evaluate(() => { window.nvuWindows = { platform: "windows", version: 1, copyImage: async image => window.__events.push(["copy", image.slice(0, 23)]), saveImage: async input => { window.__events.push(["save", input.name]); return true; } }; });
  await page.getByRole("button", { name: "Copiar imagem" }).click(); await page.getByText("Imagem copiada.").waitFor(); await page.getByRole("button", { name: "Salvar imagem" }).click(); await page.getByText("Imagem salva.").waitFor();
  assert.deepEqual(await events(), [["copy", "data:image/jpeg;base64,"], ["save", "BLS-170.jpg"]]);
  await page.evaluate(() => { delete window.nvuWindows; });
  await page.getByRole("button", { name: "Voltar" }).click();
  // Pedido: falha avisa e deixa tentar de novo; enviado, a tela continua aberta e confirma.
  await page.evaluate(() => window.__set({ sent: false })); await page.getByRole("button", { name: "Solicitar Novo Trabalho" }).click(); await page.getByText("O pedido não foi enviado. Tente de novo.").waitFor();
  await page.evaluate(() => window.__set({ sent: true })); await page.getByRole("button", { name: "Solicitar Novo Trabalho" }).click();
  await page.getByRole("button", { name: "Pedido enviado à empresa" }).waitFor(); assert.equal(await page.getByRole("button", { name: "Pedido enviado à empresa" }).isDisabled(), true); assert.deepEqual(await events(), ["request", "request"]);
  // Girar o aparelho não recomeça a animação.
  await page.setViewportSize({ width: 915, height: 412 }); await page.waitForSelector('.nvu-ch[data-format="h"][data-ato="2"]'); await page.setViewportSize({ width: 412, height: 880 });
  await page.getByRole("button", { name: "Fechar" }).click(); await page.waitForFunction(() => !document.querySelector(".nvu-ch")); assert.deepEqual(await events(), ["close"]);
  assert.equal(await page.evaluate(() => "nvuChegada" in document.documentElement.dataset), false);
  // Foto que demora: a chegada começa sem ela (nunca com outra) e a luz a revela quando chega.
  await show(page, {}, { src: null }); await act(page, 2); const without = await light(page, truck);
  await page.evaluate(() => window.__set({ src: window.__src })); await page.waitForTimeout(2600); const late = await light(page, truck);
  assert(late.mean > without.mean + 12, `a foto que chega depois é revelada ${JSON.stringify([without, late])}`);
  // Android: um botão só, que entrega o JPEG ao menu do aparelho; se ele não abrir, avisa.
  const phone = await open({ touch: true, android: true }); await phone.setViewportSize({ width: 412, height: 880 }); await theme(phone, true); await show(phone, { late: true }); await act(phone, 2);
  await phone.getByRole("button", { name: "Compartilhar" }).click(); await phone.locator(".ch-arte[data-pronto]").waitFor();
  assert.equal(await phone.getByRole("button", { name: /imagem$/ }).count(), 0, "no celular não há copiar nem salvar"); if (shots) await phone.screenshot({ path: path.join(shots, "celular-cartao.png") });
  const send = phone.locator(".ch-tela:not([inert])").getByRole("button", { name: "Compartilhar", exact: true }); await send.click(); await phone.waitForFunction(() => window.__events.length);
  assert.deepEqual(await phone.evaluate(() => window.__events.splice(0)), [["NvuShare", "shareImage", "/9j/", "BLS - 170"]]);
  await phone.evaluate(() => { window.__shareFails = true; }); await send.click(); await phone.getByText(/não foi|não deu|Tente/i).first().waitFor(); await phone.close();
  results.push("animação, toque que pula, laranja, segurar, viagens, compartilhar, pedido, girar, fechar, foto que demora");
  await page.close();
}
try {
  if (shots) await fs.mkdir(shots, { recursive: true });
  if (what === "telas") await Promise.all([screens(false, true), screens(false, false), screens(true, true)]);
  else if (what === "casos") await odd();
  else if (what === "fila") await queue();
  else await actions();
  assert.deepEqual(errors, []);
  console.log(`operation-arrival ${what}: PASS (${results.length}) ${results.join(" · ")}`);
} finally { await browser.close(); }
