import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

// Luz-guia: "Trabalho atual" do motorista (DriverGuideCard + escolha do modo) com os componentes reais e o CSS de produção.
// Cobre os três formatos (em pé, Android deitado, computador), claro e escuro, com e sem WebGL: tudo na área visível, nada
// cortado, contraste, e todas as ações do cartão anterior.
let playwright;
try { playwright = await import("playwright"); }
catch { playwright = await import(pathToFileURL(path.join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES, "playwright/index.mjs")).href); }
const root = process.cwd(), errors = [], results = [];
const assets = await fs.readdir("dist/assets");
const rank = n => n.startsWith("vendor-") ? 0 : n.startsWith("index-") ? 1 : 2;
const css = (await Promise.all(assets.filter(n => n.endsWith(".css")).sort((a, b) => rank(a) - rank(b)).map(n => fs.readFile(path.join("dist/assets", n), "utf8")))).join("\n");
assert(css.includes(".nvu-lg"), "Run npm run build first");
const photo = "data:image/jpeg;base64," + (await fs.readFile("scripts/fixtures/central-management/vehicle.jpg")).toString("base64");
const stubs = {
  usePrintModeVisible: "export const usePrintModeVisible=()=>window.__print!==false;",
  simpleAutomationNative: "export const isSimpleAutomationNativeAvailable=()=>true;export const SimpleAutomation=new Proxy({},{get:()=>async()=>({})});",
  proOverlayProbe: "export const isProOverlayProbeAvailable=()=>true;export const ProOverlayProbe={getStatus:async()=>({persistentOverlay:false}),addListener:async()=>({remove(){}}),run:async()=>({}),cancel:async()=>({})};",
  routePreload: "export const preloadRoute=async()=>{};",
  AppContext: "export const useSessionStore=()=>({currentUser:{id:'driver'}});",
  useRewards: "export const useDriverRewards=()=>({offers:window.__offers||[{status:'accepted',endMs:Date.now()+9e8,totalCents:12500}],ready:window.__walletReady!==false,error:false});export const useDriverPayments=()=>({payments:window.__payments||[],pix:null,ready:window.__walletReady!==false,error:false});",
};
const bundle = await build({ stdin: { sourcefile: "guide-qa.tsx", resolveDir: root, loader: "tsx", contents: `
import React,{useState} from "react";import {createRoot} from "react-dom/client";import {flushSync} from "react-dom";
import {DriverGuideCard} from "./src/components/driver/guide/DriverGuideCard";import {MemoryRouter} from "react-router-dom";import {DriverRewardsEntry} from "./src/components/driver/DriverRewardsEntry";import {GtoWorkModeDialog} from "./src/components/GtoWorkModeDialog";import {playProIntro} from "./src/lib/proIntro";(window as any).__intro=playProIntro;
window.__events=[];const say=k=>()=>window.__events.push(k);
function App(){const [s,set]=useState({format:"v",finish:false,busy:false,error:"",missing:false,open:false,maintenance:"",done:4,total:6,name:"BLS - 150",vehicle:"Scania G",trailer:"Bitrem 4 eixos",routes:false,noPro:"",identity:"a",frames:{},src:${JSON.stringify(photo)}});
window.__guide=p=>set(c=>({...c,...p}));
return <main className="nvu-workspace-theme nvu-driver-workspace" data-testid="frame" style={{position:"fixed",inset:0}}>
<DriverGuideCard format={s.format as any}
 photo={{src:s.src,identity:s.identity,busy:false,canEdit:true,error:s.error,pending:false,missing:s.missing,inputRef:null,onFileSelected:()=>{},onPick:say("pick"),frames:s.frames,
  onPrepare:async file=>{const src=await new Promise(done=>{const r=new FileReader();r.onload=()=>done(r.result);r.readAsDataURL(file);});return {imageDataUrl:src,posterDataUrl:"",contentType:file.type};},
  onApply:async(bytes,frames)=>{if(window.__fail){set(c=>({...c,error:"Não foi possível salvar a foto."}));return false;}set(c=>({...c,error:""}));window.__events.push(["apply",frames]);set(c=>({...c,src:bytes.imageDataUrl,frames}));return true;},onReframe:async frames=>{window.__events.push(["reframe",frames]);set(c=>({...c,frames}));return true;}} as any}
 info={{id:"sheet",open:false,onOpen:say("info")}} results={{open:false,onOpen:say("results")} as any} onRoutes={s.routes?say("routes"):undefined}
 finish={s.finish?{heading:"Entregas concluídas!",description:"O servidor confirma as entregas.",label:"Finalizar Operação",disabled:false,onFinish:say("finish")}:null}
 vehicle={{name:s.vehicle,trailer:s.trailer,operationName:s.name,onPaints:say("paints")}}
 progress={{done:s.done,total:s.total,remaining:s.total-s.done,percent:s.done/s.total*100,replayKey:"qa"}}
 timing={{remaining:"1d · 2h · 10min",disabled:false,busy:s.busy,onStart:()=>{say("start")();set(c=>({...c,open:true}));}}}
 status={{online:s.online!==false,suspended:false,onChange:v=>window.__events.push("online:"+v)}}
 proInvite={{open:s.open,maintenanceMessage:s.maintenance,onCloseMaintenance:()=>set(c=>({...c,maintenance:""})),content:<GtoWorkModeDialog embedded look="guide" open={s.open} variant="gto" proUnavailable={s.noPro||undefined} onClose={()=>set(c=>({...c,open:false}))} onSelect={m=>{window.__events.push("mode:"+m);}}/>} as any}
 wallet={<DriverRewardsEntry look="guide"/>} />
</main>;}
const host=createRoot(document.getElementById("root"));let turn=0;const show=()=>host.render(<MemoryRouter key={turn}><App/></MemoryRouter>);show();window.__remount=()=>{const f=document.querySelector(".nvu-lg").dataset.format;turn++;flushSync(show);flushSync(()=>window.__guide({format:f}));};` }, bundle: true, write: false, format: "iife", platform: "browser", jsx: "automatic",
  loader: { ".css": "empty", ".webp": "dataurl" }, define: { "process.env.NODE_ENV": '"test"', "import.meta.env": "{}" },
  plugins: [{ name: "stubs", setup(b) {
    b.onResolve({ filter: /(usePrintModeVisible|simpleAutomationNative|proOverlayProbe|routePreload|AppContext|useRewards)$/ }, a => ({ path: a.path.split("/").pop(), namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: stubs[a.path], loader: "js" }));
  } }] });
const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body><div id="root"></div><script>${bundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
const browser = await playwright.chromium.launch({ headless: true,
  ...(process.env.NVU_CHROMIUM_EXECUTABLE ? { executablePath: process.env.NVU_CHROMIUM_EXECUTABLE } : {}), args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const FORMATS = [["v", 412, 800], ["v", 360, 640], ["h", 900, 400], ["d", 1440, 820], ["d", 1280, 690]];
async function open(noGl, moving = false) {
  const context = await browser.newContext({ reducedMotion: moving ? "no-preference" : "reduce" });
  if (noGl) await context.addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return /webgl/.test(type) ? null : get.call(this, type, ...rest); }; });
  await context.route("**/*", async route => {
    const u = new URL(route.request().url());
    assert.equal(u.hostname, "127.0.0.1", "Only isolated local assets are allowed");
    if (u.pathname.startsWith("/assets/")) { const file = await fs.access(path.join(root, "dist", u.pathname)).then(() => path.join(root, "dist", u.pathname), () => path.join(root, "public", u.pathname)); return route.fulfill({ body: await fs.readFile(file), contentType: "font/woff2" }); }
    return route.fulfill({ body: html, contentType: "text/html" });
  });
  const page = await context.newPage(); page.setDefaultTimeout(15000); page.on("pageerror", error => errors.push(error.message));
  await page.goto("http://127.0.0.1:43832/"); await page.getByTestId("driver-operation-card").waitFor();
  await page.evaluate(() => document.fonts.ready);
  return page;
}
const settle = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))));
const set = async (page, change) => { await page.evaluate(change => window.__guide(change), change); await settle(page); };
/** Tudo o que se lê ou toca cabe na tela, sem corte e sem texto por cima de texto. */
const audit = page => page.evaluate(() => {
  const host = document.querySelector(".nvu-lg"), home = host.querySelector(".lg-casa"), W = innerWidth, H = innerHeight, out = [];
  const box = n => n.getBoundingClientRect();
  for (const node of home.querySelectorAll("button,a,label,h2,.lg-num,.lg-via,.lg-sub,.lg-ve")) {
    const b = box(node); if (!b.width) continue;
    if (b.left < -1 || b.right > W + 1) out.push(["fora", node.className || node.tagName, b.left, b.right]);
    if (node.matches("button,a") && b.height < 30) out.push(["baixo", node.className, b.height]);
  }
  const name = home.querySelector(".lg-nome"), cut = name.scrollWidth > name.clientWidth + 2 && getComputedStyle(name).whiteSpace === "nowrap";
  const start = box(home.querySelector(".lg-go")), foot = box(home.querySelector(".lg-rod")), figures = box(home.querySelector(".lg-pg"));
  const rgb = c => (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number), lum = c => { const [r, g, b] = rgb(c); return .2126 * r + .7152 * g + .0722 * b; };
  const go = getComputedStyle(home.querySelector(".lg-go"));
  return { out, cut, scroll: home.scrollHeight - home.clientHeight, side: document.documentElement.scrollWidth - W, start: { top: start.top, bottom: start.bottom }, foot: { top: foot.top, bottom: foot.bottom }, figures: { top: figures.top, bottom: figures.bottom }, H,
    goContrast: Math.abs(lum(go.color) - lum(go.backgroundColor)), segments: [home.querySelectorAll(".lg-via i").length, home.querySelectorAll(".lg-via i.is-on").length], text: home.querySelector(".lg-num").innerText.replace(/\s+/g, " ") };
});
async function layouts(page, noGl) {
  for (const dark of [true, false]) for (const [format, width, height] of FORMATS) {
    const tag = `${noGl ? "sem WebGL " : ""}${dark ? "escuro" : "claro"} ${format} ${width}x${height}`;
    await page.setViewportSize({ width, height });
    await page.evaluate(dark => { document.documentElement.classList.toggle("dark", dark); window.dispatchEvent(new CustomEvent("nvu:theme-change", { detail: dark ? "dark" : "light" })); }, dark);
    await set(page, { format });
    await page.waitForSelector(noGl ? ".nvu-lg[data-flat]" : ".nvu-lg[data-live]", { state: "attached" });
    const m = await audit(page);
    assert.deepEqual(m.out, [], `${tag}: ${JSON.stringify(m.out)}`);
    assert(!m.cut, `${tag}: o nome da operação não é cortado`);
    assert(m.side <= 0, `${tag}: sem rolagem lateral`);
    assert(m.scroll <= 1, `${tag}: tudo na área visível (sobra ${m.scroll}px)`);
    assert(m.foot.bottom <= m.H + 1 && m.start.bottom <= m.H, `${tag}: rodapé e botão visíveis ${JSON.stringify(m)}`);
    assert(m.start.bottom <= m.foot.top + 1 || m.start.top >= m.foot.bottom, `${tag}: o botão não encosta no rodapé`);
    assert(m.goContrast > 120, `${tag}: contraste do botão ${m.goContrast}`);
    assert.deepEqual(m.segments, [6, 4], tag); assert.match(m.text, /4\/6 entregas 66%/, tag);
    results.push(tag);
  }
}
/** A Carteira é o caminho para os ganhos: aparece sempre, com ou sem oferta, e nada muda de lugar quando os dados chegam. */
async function wallet(page) {
  const day = 86400000, cases = [["carregando", { __offers: [], __walletReady: false }, /^Carteira$/], ["sem nada recente", { __offers: [], __walletReady: true }, /Ganhos e ofertas/], ["só ofertas antigas", { __offers: [{ status: "accepted", endMs: Date.now() - 30 * day, totalCents: 500 }] }, /Ganhos e ofertas/],
    ["ganhos", { __offers: [{ status: "accepted", endMs: Date.now() + day, totalCents: 123456700 }] }, /1\.234\.567,00/], ["ofertas", { __offers: Array(12).fill({ status: "pending", endMs: Date.now() + day, totalCents: 0 }) }, /12 ofertas novas/], ["pagamentos", { __offers: [], __payments: [{ status: "paid" }] }, /1 pagamento a confirmar/]];
  for (const dark of [true, false]) for (const [format, width, height] of FORMATS) for (const online of [true, false]) {
    await page.setViewportSize({ width, height }); await page.evaluate(dark => document.documentElement.classList.toggle("dark", dark), dark); let place = "";
    for (const [name, data, text] of cases) {
      const tag = `carteira ${name} ${format} ${width}x${height} ${online ? "" : "indisponível"}`;
      await page.evaluate(data => Object.assign(window, { __offers: [], __payments: [], __walletReady: true }, data), data); await set(page, { format, online });
      const m = await page.evaluate(() => { const box = s => { const b = document.querySelector(s).getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); }; const cart = document.querySelector(".lg-cart"); return { cart: cart && box(".lg-cart"), icon: cart && box(".lg-cartao"), status: box(".lg-sta"), text: cart?.innerText.replace(/\s+/g, " ").trim(), wide: cart && cart.querySelector("b").scrollWidth - cart.querySelector("b").clientWidth }; });
      assert(m.cart, `${tag}: aparece`); assert.match(m.text, text, tag); assert(m.icon[2] - m.icon[0] >= 40 && m.icon[0] >= 0 && m.cart[3] <= height, `${tag}: ícone na tela ${JSON.stringify(m)}`);
      assert(m.cart[2] <= m.status[0] + 1 && m.status[2] <= width && m.wide <= 1, `${tag}: não encosta no status ${JSON.stringify(m)}`); assert.deepEqual((await audit(page)).out, [], tag);
      if (name === "carregando") place = String(m.icon); else if (name === "sem nada recente") assert.equal(String(m.icon), place, `${tag}: o ícone não se move quando os dados chegam`);
      if (process.env.NVU_SHOTS && online && ["sem nada recente", "ofertas"].includes(name)) await page.screenshot({ path: path.join(process.env.NVU_SHOTS, `carteira-${format}${width}-${dark ? "n" : "d"}-${name.slice(0, 3)}.png`) });
    }
  }
  assert.equal(await page.getByTestId("driver-rewards-entry").getAttribute("href"), "/driver/recompensas"); results.push("carteira sempre visível");
}
async function actions(page) {
  const events = () => page.evaluate(() => window.__events.splice(0));
  await page.setViewportSize({ width: 412, height: 800 }); await set(page, { format: "v", routes: true });
  assert.equal(await page.evaluate(() => { const tops = [...document.querySelectorAll(".lg-ac button")].map(n => Math.round(n.getBoundingClientRect().top)); return new Set(tops).size + "/" + tops.length; }), "1/4", "as quatro ações em uma linha");
  await page.getByRole("button", { name: "Informações da operação em andamento" }).click();
  await page.getByTestId("driver-operation-results").click();
  await page.getByRole("button", { name: "Ver pinturas do veículo e reboque" }).click();
  await page.getByRole("button", { name: "Ver rotas do contrato" }).click();
  await page.getByRole("switch", { name: "Disponível para fretes" }).evaluate(n => n.click());
  assert.deepEqual(await events(), ["info", "results", "paints", "routes", "online:false"]);
  // Explorar o ambiente e voltar.
  await page.getByRole("button", { name: "Explorar" }).click();
  await page.getByText("Arraste para iluminar").waitFor();
  assert.equal(await page.locator(".lg-casa").evaluate(n => n.inert), true, "a tela de trás não recebe toque");
  await page.getByRole("button", { name: "Substituir foto do veículo" }).click();
  assert.deepEqual(await events(), ["pick"], "a troca da foto continua em Explorar");
  await page.getByRole("button", { name: "Voltar ao trabalho atual" }).click();
  await page.waitForFunction(() => document.querySelector(".nvu-lg").dataset.screen === "casa");
  // Iniciar trabalho → modos → bolha → voltar → print.
  await page.getByRole("button", { name: "Iniciar trabalho" }).click();
  await page.locator('[data-work-mode="pro"]').click();
  await page.getByTestId("pro-bubble-temporary").waitFor(); await page.getByTestId("pro-bubble-permanent").waitFor();
  await page.waitForFunction(() => document.querySelector(".nvu-lg").dataset.screen === "bolha");
  // Moldura desenhada na cena: quando um aviso empurra os cartões, ela acompanha (antes ficava no lugar antigo, cortando o texto).
  const edge = async () => {
    await settle(page); await page.waitForTimeout(250);
    const b = await page.getByTestId("pro-bubble-permanent").boundingBox();
    const png = (await page.screenshot({ clip: { x: b.x + b.width * .4, y: b.y - 3, width: 40, height: 7 } })).toString("base64");
    return { y: b.y, teal: await page.evaluate(async src => {
      const image = await createImageBitmap(await (await fetch("data:image/png;base64," + src)).blob()), c = new OffscreenCanvas(image.width, image.height).getContext("2d");
      c.drawImage(image, 0, 0); const d = c.getImageData(0, 0, image.width, image.height).data; let best = 0;
      for (let y = 0; y < image.height; y++) { let row = 0; for (let x = 0; x < image.width; x++) row += d[(y * image.width + x) * 4 + 1] - d[(y * image.width + x) * 4]; best = Math.max(best, row / image.width); }
      return best;
    }, png) };
  };
  const theme = dark => page.evaluate(dark => { document.documentElement.classList.toggle("dark", dark); window.dispatchEvent(new CustomEvent("nvu:theme-change", { detail: dark ? "dark" : "light" })); }, dark);
  await theme(true); await page.waitForTimeout(400);
  const before = await edge();
  await page.getByTestId("pro-bubble-permanent").evaluate(n => { const p = document.createElement("p"); p.id = "qa-aviso"; p.style.cssText = "height:44px;flex:none"; n.parentElement.append(p); });
  const after = await edge();
  assert(Math.abs(after.y - before.y) > 8, "o aviso de teste empurra os cartões"); assert(before.teal > 40 && after.teal > before.teal * .6, "moldura fora do cartão: " + JSON.stringify({ before, after }));
  await page.evaluate(() => document.getElementById("qa-aviso").remove()); await theme(false);
  await page.getByRole("button", { name: "Voltar à escolha do modo" }).click();
  await page.locator('[data-work-mode="print"]').click();
  assert.deepEqual(await events(), ["start", "mode:print"]);
  await page.getByRole("button", { name: "Voltar ao trabalho atual" }).click();
  // Simulador sem Modo PRO nesta plataforma: o cartão continua à vista e explica; o Print abre normalmente.
  await set(page, { noPro: "O Modo PRO do ATS funciona no NVU para Windows." });
  await page.getByRole("button", { name: "Iniciar trabalho" }).click(); await events();
  for (const [format, width, height] of FORMATS) {
    await page.setViewportSize({ width, height }); await set(page, { format });
    await page.getByText("O Modo PRO do ATS funciona no NVU para Windows.").waitFor();
    const cards = await page.evaluate(() => ["pro", "print"].map(mode => { const n = document.querySelector(`[data-work-mode="${mode}"]`), b = n.getBoundingClientRect(); return { off: n.disabled, inside: b.width > 60 && b.height > 40 && b.left >= -1 && b.right <= innerWidth + 1 && b.top >= 0 && b.bottom <= innerHeight + 1 }; }));
    assert.deepEqual(cards, [{ off: true, inside: true }, { off: false, inside: true }], `PRO e Print à vista ${format} ${width}x${height}`);
  }
  await page.locator('[data-work-mode="print"]').click(); assert.deepEqual(await events(), ["mode:print"]);
  await page.setViewportSize({ width: 412, height: 800 }); await set(page, { format: "v", noPro: "" });
  await page.getByRole("button", { name: "Voltar ao trabalho atual" }).click();
  // Animações desligadas no aparelho: a introdução não segura a abertura.
  assert(await page.evaluate(async () => { const t = performance.now(); await window.__intro(); return performance.now() - t; }) < 200, "sem animações o Modo PRO abre direto");
  // Aviso de manutenção no lugar do botão.
  await set(page, { maintenance: "Envio pausado por manutenção." });
  await page.getByText("Envio pausado por manutenção.").waitFor(); assert.equal(await page.locator(".lg-go").count(), 0);
  await page.getByRole("button", { name: "Entendi" }).click(); await page.locator(".lg-go").waitFor();
  // Entrega nova: o número acompanha a estrela e nunca fica preso.
  await set(page, { done: 5 });
  await page.waitForFunction(() => document.querySelector(".lg-num strong").textContent === "5/6", undefined, { timeout: 4000 });
  // Concluída, em todos os formatos.
  await set(page, { done: 6, finish: true, routes: false });
  for (const [format, width, height] of FORMATS) { await page.setViewportSize({ width, height }); await set(page, { format }); const m = await audit(page); assert.deepEqual(m.out, []); assert(m.scroll <= 1 && m.start.bottom <= m.H, `finalizar ${format} ${width}x${height}: ${JSON.stringify(m)}`); }
  await page.getByRole("button", { name: "Finalizar Operação" }).click();
  assert.deepEqual(await events(), ["finish"]);
  // Nome longo, muitas entregas e foto ausente.
  await set(page, { finish: false, done: 5, total: 62, name: "Transportadora Santa Catarina Alimentos - 1204", vehicle: "Mercedes-Benz Actros 2651 Evolution", trailer: "Graneleiro basculante 4 eixos" });
  for (const [format, width, height] of FORMATS) {
    await page.setViewportSize({ width, height }); await set(page, { format }); await page.waitForTimeout(60);
    const m = await audit(page), fit = await page.locator(".lg-nome").evaluate(n => (n.scrollHeight - n.clientHeight) / parseFloat(getComputedStyle(n).lineHeight)); // uma 3ª linha escondida daria ~1
    assert.deepEqual(m.out, [], `${format} ${width}: ${JSON.stringify(m.out)}`); assert(!m.cut && fit < .5, `nome longo inteiro ${format} ${width}x${height} (${fit})`); assert.equal(m.segments[0], 24);
  }
  await set(page, { src: "", missing: true });
  await page.getByTestId("vehicle-photo-alert").click();
  assert.deepEqual(await events(), ["pick"]);
  assert.equal(await page.getByRole("button", { name: "Explorar" }).count(), 0, "sem foto não há o que explorar");
  await set(page, { error: "Falha ao salvar a foto." }); await page.getByRole("alert").waitFor();
}
/** Introdução do Modo PRO: roda inteira e só então libera a abertura do jogo, com a cena ou sem ela. */
async function intro() {
  const page = await open(false, true), flat = await open(true, true);
  const play = target => target.evaluate(() => { window.__opened = 0; const t = performance.now(); void window.__intro().then(() => { window.__opened = performance.now() - t; }); });
  for (const [format, width, height] of [FORMATS[0], FORMATS[2], FORMATS[3]]) {
    await page.setViewportSize({ width, height }); await set(page, { format }); await page.locator(".nvu-lg[data-live]").waitFor(); await play(page);
    await page.waitForFunction(() => document.querySelector(".nvu-lg").dataset.screen === "partida");
    for (const i of [1, 2, 3, 4]) { await page.waitForTimeout(450); if (process.env.NVU_SHOTS) await page.screenshot({ path: path.join(process.env.NVU_SHOTS, `partida-${format}-${i}.png`) }); }
    await page.waitForFunction(() => window.__opened > 0, undefined, { timeout: 8000 });
    const at = await page.evaluate(() => window.__opened); assert(at >= 2600 && at < 5600, `a animação inteira antes de abrir ${format}: ${Math.round(at)} ms`);
    await page.waitForFunction(() => document.querySelector(".nvu-lg").dataset.screen === "casa"); assert.equal(await page.locator(".nvu-pro-intro").count(), 0);
  }
  await flat.setViewportSize({ width: 412, height: 800 }); await play(flat); const cover = flat.locator(".nvu-pro-intro"); await cover.waitFor();
  assert.deepEqual(await cover.evaluate(n => { const b = n.getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; }), [0, 0, 412, 800]);
  for (const i of [1, 2, 3]) { await flat.waitForTimeout(600); assert.equal(await flat.evaluate(() => window.__opened), 0, "não abre no meio"); if (process.env.NVU_SHOTS) await flat.screenshot({ path: path.join(process.env.NVU_SHOTS, `cortina-${i}.png`) }); }
  await flat.waitForFunction(() => window.__opened >= 2600); await cover.waitFor({ state: "detached" });
  await page.context().close(); await flat.context().close();
}
/** Nada na imagem muda depois que a página abre: com a cena ligada a foto é a mesma do primeiro quadro (lugar, cor e nitidez), nos dois temas.
    A página sem WebGL é exatamente o primeiro quadro; a cena só pode acrescentar a estrela e a luz dela. */
async function samePhoto(live, flat) {
  for (const dark of [true, false]) for (const [format, width, height] of FORMATS) {
    const shots = [];
    for (const page of [live, flat]) {
      await page.evaluate(dark => { document.documentElement.classList.toggle("dark", dark); window.dispatchEvent(new CustomEvent("nvu:theme-change", { detail: dark ? "dark" : "light" })); }, dark);
      await page.setViewportSize({ width, height }); await set(page, { format }); await page.waitForTimeout(150);
    }
    const b = await flat.locator(".lg-jan > img").boundingBox();
    for (const page of [live, flat]) {
      const left = Math.max(0, format === "d" ? width * .55 : b.x), right = Math.min(width, b.x + b.width) - (format === "h" ? width * .5 : 0), top = b.y + b.height * .3, bottom = b.y + b.height * .75;
      shots.push((await page.screenshot({ clip: { x: left, y: top, width: Math.max(80, right - left), height: bottom - top } })).toString("base64"));
    }
    if (process.env.NVU_SHOTS) for (const [i, shot] of shots.entries()) await fs.writeFile(path.join(process.env.NVU_SHOTS, `lugar-${format}-${width}-${i}.png`), Buffer.from(shot, "base64"));
    const match = await flat.evaluate(async shots => {
      const all = [], edges = await Promise.all(shots.map(async (src, n) => {
        const image = await createImageBitmap(await (await fetch("data:image/png;base64," + src)).blob()), c = new OffscreenCanvas(160, 90).getContext("2d");
        c.drawImage(image, 0, 0, 160, 90); const d = all[n] = c.getImageData(0, 0, 160, 90).data, l = i => d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2], out = [];
        for (let y = 1; y < 89; y++) for (let x = 1; x < 159; x++) { const i = y * 160 + x; out.push(l(i + 1) - l(i - 1), l(i + 160) - l(i - 160)); }
        return out;
      }));
      const [a, b] = edges, dot = (p, q) => p.reduce((s, v, i) => s + v * q[i], 0);
      return { shape: dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b)), tone: all[0].reduce((s, v, i) => s + Math.abs(v - all[1][i]), 0) / all[0].length };
    }, shots);
    const tag = `${dark ? "escuro" : "claro"} ${format} ${width}x${height}: ${JSON.stringify(match)}`;
    if (process.env.NVU_DEBUG) console.log(tag);
    assert(match.shape > .985 && match.tone < 2, `a imagem mudou quando a cena entrou ${tag}`);
  }
}
/** Trocar a foto: o botão só aparece ao tocar na imagem, some com outro toque, não cobre nada, e a foto nova toma o lugar da anterior. */
async function changePhoto(page) {
  const events = () => page.evaluate(() => window.__events.splice(0));
  const button = page.getByTestId("vehicle-photo-change");
  const visible = async () => { await page.waitForTimeout(320); return button.evaluate(n => { const s = getComputedStyle(n); return s.opacity === "1" && s.pointerEvents !== "none"; }); };
  for (const [format, width, height] of FORMATS) {
    await page.setViewportSize({ width, height }); await set(page, { format }); await events(page);
    const image = format === "d" ? [width * .7, height * .4] : format === "v" ? [width * .5, height * .38] : [width * .25, height * .55];
    assert.equal(await visible(), false, `trocar foto começa escondido ${format}`);
    await page.locator(".lg-nome").click({ position: { x: 20, y: 14 } }); assert.equal(await visible(), false, `tocar no texto não abre a troca ${format}`);
    await page.mouse.click(...image); assert.equal(await visible(), true, `tocar na imagem mostra trocar foto ${format}`);
    await page.mouse.click(...image); assert.equal(await visible(), false, `outro toque esconde ${format}`);
    await page.mouse.click(...image); assert.equal(await visible(), true); assert.deepEqual(await events(page), [], "tocar na imagem não aciona mais nada");
    const m = await page.evaluate(() => { const box = q => document.querySelector(q).getBoundingClientRect(), a = box(".lg-troca"), b = document.elementFromPoint(a.x + a.width / 2, a.y + a.height / 2), n = box(".lg-nome"), e = [...document.querySelectorAll(".lg-topo .lg-exb")].at(-1).getBoundingClientRect();
      return { inside: a.left >= 0 && a.right <= innerWidth && a.top >= 0, size: Math.min(a.width, a.height), hit: Boolean(b.closest(".lg-troca")), title: !(a.left < n.right && a.right > n.left && a.top < n.bottom && a.bottom > n.top), apart: a.right <= e.left }; });
    assert.deepEqual(m, { inside: true, size: m.size, hit: true, title: true, apart: true }, `trocar foto ${format} ${width}x${height}`); assert(m.size >= 34, `área de toque ${m.size}`);
    if (process.env.NVU_SHOTS) await page.screenshot({ path: path.join(process.env.NVU_SHOTS, `trocar-${format}-${width}.png`) });
    await button.click(); assert.deepEqual(await page.evaluate(() => window.__events.splice(0)), ["pick"]); assert.equal(await visible(), false, "some depois de usar");
  }
  const other = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 640; c.height = 400; const x = c.getContext("2d"); x.fillStyle = "#c02020"; x.fillRect(0, 0, 640, 400); return c.toDataURL("image/png"); });
  await set(page, { src: other }); await page.waitForTimeout(1500);
  assert.equal(await page.locator(".lg-jan > img").getAttribute("src"), other, "a foto nova fica no lugar da anterior");
  // A foto aparece com as cores em que foi anexada, nos dois temas e nos três formatos, só 14% mais escura para a estrela se destacar.
  for (const dark of [true, false]) for (const [format, width, height, x, y] of [["d", 1440, 820, .7, .4], ["v", 412, 800, .5, .38], ["h", 900, 400, .25, .5]]) {
    await page.setViewportSize({ width, height }); await set(page, { format });
    await page.evaluate(dark => { document.documentElement.classList.toggle("dark", dark); window.dispatchEvent(new CustomEvent("nvu:theme-change", { detail: dark ? "dark" : "light" })); }, dark); await page.waitForTimeout(700);
    const shot = (await page.screenshot({ type: "png" })).toString("base64"), color = await page.evaluate(async ([data, x, y]) => { const i = new Image(); i.src = "data:image/png;base64," + data; await i.decode(); const c = document.createElement("canvas"); c.width = i.width; c.height = i.height; const g = c.getContext("2d"); g.drawImage(i, 0, 0); return [...g.getImageData(Math.round(i.width * x), Math.round(i.height * y), 1, 1).data].slice(0, 3); }, [shot, x, y]);
    assert(color.every((v, n) => Math.abs(v - [192, 32, 32][n] * .86) <= 8), `foto fiel ${dark ? "escuro" : "claro"} ${format}: ${color}`);
  }
  if (process.env.NVU_SHOTS) await page.screenshot({ path: path.join(process.env.NVU_SHOTS, "trocada.png") });
  await set(page, { src: photo }); await page.waitForSelector(".nvu-lg[data-live]", { state: "attached" });
}
/** Trocar de veículo ou simulador nunca deixa a foto anterior na tela. */
async function otherVehicle(page) {
  await set(page, { identity: "b", src: "", missing: false });
  assert.deepEqual(await page.evaluate(() => { const n = document.querySelector(".nvu-lg"); return [n.dataset.live !== undefined, n.dataset.foto !== undefined, n.querySelectorAll(".lg-jan > img").length]; }), [false, false, 0], "a foto do outro veículo sai na hora");
  await set(page, { identity: "a", src: photo });
  await page.waitForSelector(".nvu-lg[data-live]", { state: "attached" });
}
/** A página abre pronta: no primeiro quadro a barra já está acesa, a estrela no fim dela e a foto no lugar; em pé, o alto é escuro nos dois temas. */
async function opening(page) {
  for (const [format, width, height] of FORMATS) {
    await page.setViewportSize({ width, height }); await set(page, { format, done: 4 });
    const first = await page.evaluate(() => new Promise(done => {
      window.__remount();
      requestAnimationFrame(() => { const lg = document.querySelector(".nvu-lg"), box = n => n.getBoundingClientRect(), bar = [...lg.querySelectorAll(".lg-via i")], star = lg.querySelector(".lg-estrela"), tip = box(bar[4]), s = box(star), live = lg.dataset.live !== undefined;
        done({ running: bar.slice(0, 4).flatMap(n => n.getAnimations()).length, equal: new Set(bar.slice(0, 4).map(n => getComputedStyle(n).backgroundColor)).size, off: getComputedStyle(bar[5]).backgroundColor !== getComputedStyle(bar[0]).backgroundColor,
          star: live || getComputedStyle(star).visibility === "visible", x: s.x + s.width / 2 - tip.x, y: s.y + s.height / 2 - (tip.y + tip.height / 2), live, photo: lg.dataset.foto !== undefined, title: box(lg.querySelector("h2")).width > 0 && getComputedStyle(lg.querySelector(".lg-casa")).opacity }); });
    }));
    const tag = `abertura ${format} ${width}x${height}: ${JSON.stringify(first)}`;
    assert.equal(first.running, 0, tag); assert.equal(first.equal, 1, tag); assert(first.off && first.star && first.photo, tag); assert.equal(first.title, "1", tag);
    if (!first.live) assert(Math.abs(first.x) < 8 && Math.abs(first.y) < 3, tag);
  }
  await page.setViewportSize({ width: 412, height: 800 }); await set(page, { format: "v" });
  for (const dark of [true, false]) {
    await page.evaluate(dark => { document.documentElement.classList.toggle("dark", dark); window.dispatchEvent(new CustomEvent("nvu:theme-change", { detail: dark ? "dark" : "light" })); }, dark); await page.waitForTimeout(1500);
    const shot = (await page.screenshot({ clip: { x: 0, y: 0, width: 412, height: 40 } })).toString("base64");
    const light = await page.evaluate(async data => { const i = new Image(); i.src = "data:image/png;base64," + data; await i.decode(); const c = document.createElement("canvas"); c.width = c.height = 1; const g = c.getContext("2d"); g.drawImage(i, 0, 0, 1, 1); return Math.max(...[...g.getImageData(0, 0, 1, 1).data].slice(0, 3)); }, shot);
    assert(light < 110, `alto escuro no tema ${dark ? "escuro" : "claro"}: ${light}`);
  }
  await page.context().close();
}
/** Ajustar a foto antes de aplicar: a prévia é a própria tela, nada muda até "Aplicar" e o fundo aplicado é igual ao que a pessoa viu. */
const placed = page => page.evaluate(() => { const n = [...document.querySelectorAll(".lg-jan > img")].at(-1).getBoundingClientRect(), j = [...document.querySelectorAll(".lg-jan")].at(-1).getBoundingClientRect(); return [n.x, n.y, n.width, n.height, j.x, j.y, j.width, j.height]; });
const near = (a, b, room, tag) => a.forEach((v, i) => assert(Math.abs(v - b[i]) <= room, `${tag}: ${a.map(Math.round)} x ${b.map(Math.round)}`));
async function adjust(page, format, width, height, tall) {
  const tag = `${format} ${width}x${height}${tall ? " foto em pé" : ""}`, editor = page.getByTestId("photo-adjust"), events = () => page.evaluate(() => window.__events.splice(0));
  await page.setViewportSize({ width, height }); await set(page, { format, src: photo, frames: {} }); await page.waitForTimeout(200);
  const file = tall ? { name: "alta.png", mimeType: "image/png", buffer: Buffer.from(await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 600; c.height = 1000; const g = c.getContext("2d"); for (let i = 0; i < 10; i++) { g.fillStyle = `hsl(${i * 36} 70% 45%)`; g.fillRect(0, i * 100, 600, 100); } return c.toDataURL("image/png").split(",")[1]; }), "base64") } : "scripts/fixtures/central-management/vehicle.jpg";
  const choose = async () => { await page.locator(".nvu-lg input[type=file]").setInputFiles(file); await editor.waitFor(); await page.waitForTimeout(260); };
  const before = await placed(page); await events();
  await choose();
  // Tudo na tela, sem corte, com área de toque, e o painel fora da área em que a foto é ajustada (no computador ele fica no canto).
  const look = await page.evaluate(() => { const box = n => { const b = n.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; }, q = s => document.querySelector(s);
    return { mark: box(q(".lg-aj-marca")), panel: box(q(".lg-aj-pn")), title: box(q(".lg-nome")), shown: getComputedStyle(q(".lg-op")).opacity, small: [...document.querySelectorAll(".lg-aj-pn button")].filter(n => n.offsetHeight < 38 || n.scrollWidth > n.clientWidth + 1).map(n => n.innerText), kids: [...document.querySelectorAll(".lg-aj-pn > *")].map(box), hidden: getComputedStyle(q(".lg-go:not(.lg-aj *)").closest(".lg-bt") || q(".lg-pg")).opacity }; });
  const inside = b => b[0] >= -1 && b[1] >= -1 && b[2] <= width + 1 && b[3] <= height + 1;
  assert(inside(look.mark) && inside(look.panel) && look.kids.every(b => inside(b) && b[3] <= look.panel[3] + 1), `${tag}: ${JSON.stringify(look)}`); assert.deepEqual(look.small, [], tag); assert.equal(look.hidden, "0", tag);
  assert(look.mark[2] - look.mark[0] > width * .5 && look.mark[3] - look.mark[1] > height * .22, `área visível ${tag}: ${look.mark}`);
  if (format === "v") assert(look.mark[3] <= look.title[1] + 2 && look.title[3] <= look.panel[1] && look.shown === "1", `nome da operação à vista ${tag}`);
  if (format === "h") assert(look.mark[2] <= look.panel[0] + 8, `painel ao lado da foto ${tag}`);
  const [cx, cy] = [(look.mark[0] + look.mark[2]) / 2, (look.mark[1] + look.mark[3]) / 2];
  // A foto acompanha o dedo, ponto por ponto, e nunca deixa lado vazio.
  const covered = b => { assert(b[0] <= b[4] + 1 && b[0] + b[2] >= b[4] + b[6] - 1, `sem lado vazio ${tag}: ${b.map(Math.round)}`); if (format !== "v") assert(b[1] <= b[5] + 1 && b[1] + b[3] >= b[5] + b[7] - 1, `sem alto ou pé vazio ${tag}`); };
  covered(await placed(page));
  await page.mouse.move(cx, cy); await page.mouse.wheel(0, -400); await page.waitForTimeout(240); const start = await placed(page);
  await page.mouse.down(); await page.mouse.move(cx + 12, cy + 7, { steps: 3 }); const moving = await placed(page); await page.mouse.up();
  near(moving.slice(0, 4), [start[0] + 12, start[1] + 7, start[2], start[3]], 1.2, `arraste ${tag}`);
  await page.waitForTimeout(700); near((await placed(page)).slice(0, 4), moving.slice(0, 4), 1.2, `soltar não desloca ${tag}`);
  await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + 4000, cy + 4000, { steps: 2 }); await page.mouse.up(); await page.waitForTimeout(260); covered(await placed(page));
  const slider = page.getByRole("slider", { name: "Zoom da foto" }), zoom = async () => Number(await slider.inputValue());
  const was = await zoom(); await page.getByRole("button", { name: "Aproximar" }).click(); await settle(page); assert(await zoom() > was, `botão + ${tag}`); await page.getByRole("button", { name: "Afastar" }).click();
  await page.getByTestId("photo-adjust-area").focus(); const left = (await placed(page))[0]; await page.keyboard.press("ArrowLeft"); assert((await placed(page))[0] < left - 8, `teclado ${tag}`);
  await slider.evaluate(n => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(n, n.min); n.dispatchEvent(new Event("input", { bubbles: true })); }); await page.waitForTimeout(260);
  const far = await placed(page); assert(far[0] <= Math.max(0, far[4]) + 1 && far[0] + far[2] >= Math.min(width, far[4] + far[6]) - 1, `afastada ainda cobre a largura ${tag}`); if (format === "v") assert(far[2] <= width + 2, `afastada mostra a largura inteira ${tag}: ${far}`);
  // Cancelar: a foto e a posição de antes voltam, e nada é salvo.
  await page.getByRole("button", { name: "Cancelar" }).click(); await editor.waitFor({ state: "detached" }); await page.waitForTimeout(120);
  assert.deepEqual(await events(), [], `cancelar não salva ${tag}`); near(await placed(page), before, .6, `cancelar devolve a foto ${tag}`); assert.equal(await page.locator(".lg-jan > img").getAttribute("src"), photo);
  // Aplicar: salva a foto com a posição, e do ajuste para o fundo nenhum quadro mostra a foto em outro lugar.
  await choose(); await page.mouse.move(cx, cy); await page.mouse.wheel(0, -300); await page.mouse.down(); await page.mouse.move(cx + 30, cy + 12, { steps: 3 }); await page.mouse.up(); await page.waitForTimeout(700);
  const seen = await placed(page), chosen = await page.locator(".lg-foto.is-nova .lg-jan > img").getAttribute("src");
  await page.evaluate(() => { window.__seen = false; const frames = window.__frames = []; const end = performance.now() + 900; const look = () => { frames.push([...document.querySelectorAll(".lg-foto")].filter(n => getComputedStyle(n).opacity !== "0").map(n => { const i = n.querySelector(".lg-jan > img"), b = i.getBoundingClientRect(); return [b.x, b.y, b.width, b.height, i.currentSrc.length]; }).at(-1)); if (performance.now() < end || frames.length < 8) requestAnimationFrame(look); else window.__seen = true; }; requestAnimationFrame(look); });
  await page.getByTestId("photo-adjust-apply").click(); await editor.waitFor({ state: "detached" }); await page.waitForFunction(() => window.__seen);
  const frames = await page.evaluate(() => window.__frames); assert(frames.every(f => f && f[4] === chosen.length), `a foto escolhida em todos os quadros ${tag}: ${chosen.length} ${JSON.stringify(frames)}`); for (const f of frames) near(f.slice(0, 4), seen.slice(0, 4), 1.2, `aplicar não desloca ${tag}`);
  const [saved] = await events(); assert.equal(saved[0], "apply"); assert.deepEqual(Object.keys(saved[1]), [format]); assert.equal(await page.locator(".lg-foto").count(), 1); assert.equal(await page.locator(".lg-jan > img").getAttribute("src"), chosen);
  // Ajustar de novo a foto que já está no fundo parte de onde ela está; só a posição é salva.
  await page.waitForSelector(".nvu-lg[data-live]", { state: "attached" }); const tap = () => page.mouse.click(...(format === "d" ? [width * .7, height * .4] : format === "v" ? [width * .5, height * .38] : [width * .25, height * .55])); await tap(); await page.waitForTimeout(320);
  const chips = await page.evaluate(() => { const box = q => document.querySelector(q).getBoundingClientRect(), a = [...document.querySelectorAll(".lg-topo .lg-exb")].map(n => n.getBoundingClientRect()), t = box(".lg-nome"); return a.every((b, i) => b.left >= 0 && b.right <= innerWidth && b.height >= 34 && (!i || a[i - 1].right <= b.left) && !(b.left < t.right && b.right > t.left && b.top < t.bottom && b.bottom > t.top)); });
  if (process.env.NVU_SHOTS) await page.screenshot({ path: path.join(process.env.NVU_SHOTS, `botoes-${format}-${width}.png`) });
  assert(chips, `Ajustar, Trocar foto e Explorar cabem lado a lado ${tag}`);
  // Os botões se escondem 6 s depois do toque; numa máquina lenta isso acontece antes do clique, e a pessoa toca na foto de novo.
  const button = page.getByTestId("vehicle-photo-adjust");
  for (const end = Date.now() + 40000; ;) { if (await button.evaluate(n => n.classList.contains("is-oculta"))) await tap(); try { await button.click({ timeout: 4000 }); break; } catch (error) { if (Date.now() > end) throw error; } }
  await editor.waitFor(); await page.waitForTimeout(200); near(await placed(page), seen, 1.2, `reabrir mantém a posição ${tag}`);
  await page.keyboard.press("ArrowRight"); await page.waitForTimeout(240); await page.getByTestId("photo-adjust-apply").click(); await editor.waitFor({ state: "detached" });
  const [again] = await events(); assert.equal(again[0], "reframe"); assert.notDeepEqual(again[1], saved[1]);
}
/** Dois dedos aproximam em volta do ponto entre eles; girar a tela no meio do ajuste guarda os dois formatos; falha ao salvar volta ao ajuste. */
async function gestures(page) {
  await page.setViewportSize({ width: 412, height: 800 }); await set(page, { format: "v", src: photo, frames: {} }); await page.waitForTimeout(200);
  const editor = page.getByTestId("photo-adjust"), fixture = "scripts/fixtures/central-management/vehicle.jpg", touch = await page.context().newCDPSession(page);
  const fingers = (type, points) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  await page.locator(".nvu-lg input[type=file]").setInputFiles(fixture); await editor.waitFor(); await page.waitForTimeout(260);
  // O navegador que recusa abrir a foto antes, ou nunca responde: a foto escolhida vale do mesmo jeito, nunca some calada.
  for (const answer of ["refuse", "never"]) {
    await page.getByRole("button", { name: "Cancelar" }).click(); await editor.waitFor({ state: "detached" });
    await page.evaluate(answer => { window.__decode ||= HTMLImageElement.prototype.decode; HTMLImageElement.prototype.decode = () => answer === "never" ? new Promise(() => {}) : Promise.reject(new DOMException("", "EncodingError")); }, answer);
    await page.locator(".nvu-lg input[type=file]").setInputFiles(fixture); await editor.waitFor(); await page.evaluate(() => { HTMLImageElement.prototype.decode = window.__decode; });
  }
  await page.waitForTimeout(260);
  const a = await placed(page); await fingers("touchStart", [[166, 260], [246, 260]]); for (const d of [10, 20, 30, 40]) await fingers("touchMove", [[166 - d, 260], [246 + d, 260]]);
  // O navegador entrega o último movimento só no quadro seguinte, que demora numa máquina ocupada.
  let b = await placed(page); for (const end = Date.now() + 5000; Math.abs(b[2] / a[2] - 2) >= .06 && Date.now() < end; b = await placed(page)) await page.waitForTimeout(50);
  await fingers("touchEnd", []); assert(Math.abs(b[2] / a[2] - 2) < .06, `pinça dobra o tamanho: ${b[2] / a[2]}`); await settle(page); near((await placed(page)).slice(0, 4), b.slice(0, 4), 1.2, "soltar a pinça não desloca"); assert(Math.abs((206 - b[0]) / b[2] - (206 - a[0]) / a[2]) < .01, "o ponto entre os dedos fica parado");
  await page.waitForTimeout(260); await page.setViewportSize({ width: 900, height: 400 }); await set(page, { format: "h" }); await page.waitForTimeout(300); assert.equal(await editor.count(), 1, "girar não fecha o ajuste");
  await page.evaluate(() => { window.__fail = true; }); await page.getByTestId("photo-adjust-apply").click(); await page.waitForTimeout(500);
  assert.equal(await editor.count(), 1, "falha ao salvar volta ao ajuste"); assert.match(await page.locator(".lg-aj [role=alert]").innerText(), /salvar/); assert.deepEqual(await page.evaluate(() => window.__events.splice(0)), []);
  await page.evaluate(() => { window.__fail = false; }); await page.getByTestId("photo-adjust-apply").click(); await editor.waitFor({ state: "detached" });
  const [saved] = await page.evaluate(() => window.__events.splice(0)); assert.deepEqual(Object.keys(saved[1]).sort(), ["h", "v"]); assert(saved[1].v.z > 1.5, "o zoom feito em pé continua valendo");
  // Outra foto no meio do ajuste começa do enquadramento dela, e outro veículo fecha o ajuste.
  await page.locator(".nvu-lg input[type=file]").setInputFiles(fixture); await editor.waitFor(); await page.waitForTimeout(200); const fresh = await placed(page);
  await page.getByRole("button", { name: "Aproximar" }).click(); await page.locator(".nvu-lg input[type=file]").setInputFiles(fixture); await page.waitForTimeout(500); near(await placed(page), fresh, 1, "a foto nova não herda a posição da outra");
  await set(page, { identity: "b", src: "", missing: false }); assert.equal(await editor.count(), 0); assert.equal(await page.locator(".lg-jan").count(), 0, "o ajuste não passa para outro veículo");
}
// Três partes independentes, cada uma no seu limite de tempo da QA: "tela" (formatos, foto, troca de foto e de veículo), "acoes" e "ajuste".
const part = process.argv[2] || "";
const parts = {
  async ajuste() {
    // Uma cena WebGL por vez. Em Chromium com GPU por software, as três
    // páginas disputavam os quadros usados para verificar a troca de foto.
    // Mantemos todos os tamanhos, gestos e a comparação com a cena plana.
    const selected = process.argv[3] || "all";
    assert(["v","h","d","all"].includes(selected), "formato de ajuste inválido");
    const sizesByFormat = [
      [["v", 412, 800], ["v", 360, 640]],
      [["h", 900, 400], ["h", 740, 360]],
      [["d", 1440, 820], ["d", 1280, 690]]
    ];
    for (const sizes of sizesByFormat) {
      const format = sizes[0][0];
      if (selected !== "all" && selected !== format) continue;
      const page = await open(false);
      try {
        for (const size of sizes) await adjust(page, ...size, false);
        await adjust(page, ...sizes[0], true);
        if (format === "v") await gestures(page);
        if (format === "h") {
          const flat = await open(true);
          const frames = { v: { x: .45, y: .5, z: 1.5 }, h: { x: .42, y: .55, z: 1.6 }, d: { x: .5, y: .5, z: 1.4 } };
          try {
            for (const view of [page, flat]) await set(view, { src: photo, frames });
            await samePhoto(page, flat);
          } finally { await flat.context().close(); }
        }
        console.log("DRIVER_ADJUST_PASS", format);
      } finally { await page.context().close(); }
    }
    if (selected === "v" || selected === "d") return "ajuste " + selected;
    return "ajuste " + selected + " e cena igual à prévia";
  },
  async tela() {
    const [live, flat, cart] = await Promise.all([open(false), open(true), open(true)]);
    await Promise.all([layouts(live, false), layouts(flat, true), wallet(cart)]);
    await samePhoto(live, flat); await changePhoto(live); await otherVehicle(live);
    return `${results.length} verificações de tela, com a Carteira sempre visível + a imagem não muda quando a cena entra, troca de foto e troca de veículo`;
  },
  async acoes() {
    await actions(await open(false)); await intro();
    await Promise.all([opening(await open(false, true)), opening(await open(true, true))]);
    return "PRO indisponível com Print, ações, explorar, modos, bolha, manutenção, entrega nova, conclusão, nome longo, foto ausente, abertura pronta no primeiro quadro e introdução inteira antes do Modo PRO";
  },
};
assert(!part || parts[part], `parte desconhecida: ${part}`);
try {
  for (const name of part ? [part] : Object.keys(parts)) {
    const done = await parts[name]();
    assert.deepEqual(errors, []);
    console.log(`DRIVER_GUIDE_UI_PASS ${name} (${done})`);
  }
} finally { await browser.close(); }
