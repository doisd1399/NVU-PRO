// Página de notificações: cabeçalho da Central, lista agrupada, cartões que saem deslizando (qualquer lado) ou pelo X. Componentes reais e CSS de produção, sem backend.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createServer } from "node:http";
import { build } from "esbuild";
let playwright;
try { playwright = await import(process.env.NVU_PLAYWRIGHT_MODULE || "playwright"); }
catch { playwright = await import(pathToFileURL(path.join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES, "playwright/index.mjs"))); }
const bundle = await build({ stdin: { sourcefile: "n.tsx", resolveDir: process.cwd(), loader: "tsx", contents: `
import React,{useState} from "react";import {createRoot} from "react-dom/client";
import {NotificationList} from "./src/components/NotificationList";
import {PageHeader} from "./src/components/partnerships/shared";
const mk=(id,tipo="SYSTEM")=>({id,userId:"u",titulo:"Aviso "+id,title:"Aviso "+id,mensagem:"Você não concluiu a operação BLS - 30 no prazo e perdeu o pagamento de R$ 1,25."+id,message:"Você não concluiu a operação BLS - 30 no prazo e perdeu o pagamento de R$ 1,25."+id,tipo,type:tipo,lida:false,read:false,createdAtIso:"2026-11-27T12:00:00Z"});
window.__read=[];window.__opened=[];
function App(){const [items,set]=useState([mk("a"),mk("b"),mk("c"),mk("d","NEW_OPERATION")]);
const read=id=>{window.__read.push(id);set(l=>l.filter(x=>x.id!==id));};
return <div className="nvu-central-page nvu-b2p"><div className="nvu-central-stack"><PageHeader title="Notificações" description="Avisos e novidades que precisam da sua atenção." companyName="Empresa Teste" />
<p data-testid="count">{items.length} pendentes</p><button onClick={()=>items.forEach(i=>read(i.id))}>Limpar todas</button>
<NotificationList notifications={items} onRead={read} onOpen={n=>window.__opened.push(n.id)} /></div></div>;}
createRoot(document.getElementById("root")).render(<App/>);` }, bundle: true, write: false, jsx: "automatic", platform: "browser", format: "iife", loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"development"', "import.meta.env": "{}" } });
const assets = "dist/assets";
const css = fs.existsSync(assets) ? fs.readdirSync(assets).filter(n => n.endsWith(".css")).map(n => fs.readFileSync(path.join(assets, n), "utf8")).join("\n") : "";
const html = '<!doctype html><html class="dark"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/s.css"></head><body><div id="root"></div><script src="/app.js"></script></body></html>';
const server = createServer((req, res) => { const t = req.url === "/app.js" ? "text/javascript" : req.url === "/s.css" ? "text/css" : "text/html"; res.writeHead(200, { "Content-Type": t }); res.end(req.url === "/app.js" ? bundle.outputFiles[0].text : req.url === "/s.css" ? css : html); });
await new Promise(r => server.listen(0, "127.0.0.1", r));
const browser = await playwright.chromium.launch({ headless: true, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const errors = []; page.on("pageerror", e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.getByTestId("notification-swipe").first().waitFor();
  await page.getByRole("heading", { name: "Notificações", level: 1 }).waitFor();
  await page.getByText("Avisos e novidades que precisam da sua atenção.").waitFor();
  if (process.env.SHOT_OUT) await page.screenshot({ path: process.env.SHOT_OUT, fullPage: true });
  assert.equal(await page.getByTestId("notification-swipe").count(), 4);
  // botão X
  await page.getByRole("button", { name: /Remover notificação: Aviso a/ }).click();
  await page.waitForFunction(() => window.__read.includes("a"));
  assert.deepEqual(await page.evaluate(() => window.__opened), [], "removing does not open the notification");
  // deslizar para a direita e para a esquerda
  const swipe = async (id, dx) => { const box = await page.getByText("Aviso " + id, { exact: true }).boundingBox(); const y = box.y + box.height / 2, x = box.x + 40;
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx / 2, y + 2, { steps: 4 }); await page.mouse.move(x + dx, y + 2, { steps: 4 }); await page.mouse.up(); };
  await swipe("b", 150); await page.waitForFunction(() => window.__read.includes("b"));
  await swipe("c", -150); await page.waitForFunction(() => window.__read.includes("c"));
  assert.deepEqual(await page.evaluate(() => window.__opened), [], "swiping never opens the notification");
  // abrir ao tocar
  await page.getByText("Aviso d", { exact: true }).click();
  await page.waitForFunction(() => window.__opened.includes("d"));
  // limpar todas
  await page.getByRole("button", { name: "Limpar todas" }).click();
  await page.waitForFunction(() => window.__read.includes("d"));
  await page.getByText("Nenhuma notificação pendente.").waitFor();
  assert.match(await page.getByTestId("notifications-empty").innerText(), /Quando algo precisar/);
  assert.deepEqual(errors, []);
  console.log("NOTIFICATION_DISMISS_PASS");
} finally { await browser.close(); server.close(); }
