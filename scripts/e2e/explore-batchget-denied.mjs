// P3 (Etapa 4): descobre QUAIS documentos o cliente pede por BatchGetDocuments e sao negados na navegacao do administrador.
import { createRequire } from "node:module";
import { startApp, startBrowser, openUser } from "./harness.mjs";
import { seedScenario, PROJECT } from "./seed.mjs";
import { pushRoute } from "./lib.mjs";
const require = createRequire(new URL("../../functions/package.json", import.meta.url));
const admin = require(process.cwd() + "/functions/lib/firebaseAdmin.js");
if (!admin.apps.length) admin.initializeApp({ projectId: PROJECT });
await seedScenario({ admin });
const server = await startApp(), browser = await startBrowser();
const errors = [];
const david = await openUser(browser, "david", { errors });
const denied = new Map();
const seen = new Map();
david.page.on("console", m => { const t = m.text(); if (/BatchGetDocuments|permission-denied/.test(t)) console.log("CONSOLE@" + david.page.url().replace(/^https?:\/\/[^/]+/, ""), t.slice(0, 200).replace(/\s+/g, " ")); });
david.page.on("response", async r => {
  if (/:batchGet|:runQuery|:commit/.test(r.url())) seen.set(r.status(), (seen.get(r.status()) || 0) + 1);
  if (!/:batchGet|:runQuery|:commit/.test(r.url()) || r.status() < 400) return;
  let body = ""; try { body = r.request().postData() || ""; } catch {}
  const docs = (body.match(/documents\/[A-Za-z0-9_\-\/%.]+/g) || []).slice(0, 4).join(" | ");
  const key = `${r.status()} ${r.url().split(":").pop().split("?")[0]} ${docs || body.slice(0, 160)}`;
  denied.set(key, (denied.get(key) || 0) + 1);
});
await david.page.waitForTimeout(3000);
for (const [route, state] of [["/admin/fleet", { activeTab: "history" }], ["/admin/fleet", {}], ["/admin/reports"], ["/admin/operacoes"], ["/admin/notificacoes"], ["/admin/fleet", { activeTab: "recruitment" }]]) {
  try { await pushRoute(david.page, route, state); } catch (e) { console.log("rota falhou", route, String(e).slice(0, 80)); }
  await david.page.waitForTimeout(5000);
}
console.log("status vistos", JSON.stringify([...seen]));console.log("=== NEGADOS ==="); for (const [k, v] of denied) console.log(v + "x", k);
await browser.close(); await server.close?.();
process.exit(0);
