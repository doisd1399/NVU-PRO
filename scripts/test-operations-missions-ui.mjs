// Operações: títulos das operações criadas por uma missão e exclusão da pasta junto com as operações dela.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
const playwright = createRequire(import.meta.url)("playwright"), root = process.cwd(), fixture = (name) => path.join(root, "scripts/fixtures", name);
const evidence = path.resolve(process.env.NVU_UI_EVIDENCE || "../evidence"); fs.mkdirSync(evidence, { recursive: true });
const server = await createServer({ configFile: false, root, cacheDir: "node_modules/.vite-operations", plugins: [react(), tailwind()],
  optimizeDeps: { noDiscovery: true, entries: ["scripts/fixtures/contracts-tab.html"], include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime", "react-router-dom", "lucide-react", "sonner"] },
  resolve: { alias: [
    { find: /^.*\/contexts\/AutomaticOperationsProvider(?:\.tsx)?$/, replacement: fixture("queue-context.tsx") }, { find: /^.*\/context\/AppContext(?:\.tsx)?$/, replacement: fixture("queue-context.tsx") },
    { find: /^.*\/context\/CompanyContext(?:\.tsx)?$/, replacement: fixture("company-context.ts") }, { find: "@", replacement: root } ] },
  server: { host: "127.0.0.1", port: 4191, strictPort: true, watch: null, hmr: false } });
await server.listen();
const browser = await playwright.chromium.launch({ headless: true, ...(process.env.NVU_CHROMIUM_PATH ? { executablePath: process.env.NVU_CHROMIUM_PATH } : {}) });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } }), errors = [];
  await page.route("**/*", (route) => (/^(http:\/\/127\.0\.0\.1:4191|data:|blob:)/.test(route.request().url()) ? route.continue() : route.abort()));
  page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  const open = async (query = "") => { await page.goto("http://127.0.0.1:4191/scripts/fixtures/contracts-tab.html" + query, { timeout: 60000 }); await page.getByText("Missão 01").first().waitFor({ timeout: 20000 }).catch((e) => { throw new Error(e.message + errors.join("\n")); }); };
  await open();
  const cards = await page.locator("h3").evaluateAll((all) => all.map((el) => [el.textContent.trim(), el.nextElementSibling?.textContent.trim()]));
  for (const want of [["Truck", "Baú"], ["Carreta", "Rodocaçamba 6 eixos"], ["Truck", "Aberta"], ["Rota Sul", "Qualquer reboque"], ["Avulsa", "Rodocaçamba 6 eixos"]]) assert(cards.some((c) => c[0] === want[0] && c[1]?.startsWith(want[1])), want + " em " + JSON.stringify(cards));
  assert.equal(await page.getByText(/Truck ·|Carreta ·/).count(), 0, "nada de título repetindo o reboque");
  assert.equal(await page.getByText("Encerrada", { exact: true }).count(), 1, "só a sobra da missão excluída é marcada");
  await page.screenshot({ path: path.join(evidence, "operations-390.png"), fullPage: true });
  const remove = async (folder, label) => { await page.getByRole("button", { name: "Opções da pasta " + folder }).click(); await page.getByRole("button", { name: label }).click(); };
  await remove("Missão 01", "Excluir missão");
  await page.getByText("As 2 operações criadas pela missão também serão excluídas.").waitFor();
  await page.screenshot({ path: path.join(evidence, "operations-delete-390.png") });
  // Sem conexão: a pasta não sai antes de a missão parar.
  await page.evaluate(() => { window.failSave = true; }); await page.getByRole("button", { name: "Excluir", exact: true }).click(); await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => window.deletedSequences), undefined); await page.evaluate(() => { window.failSave = false; window.order = []; });
  await page.getByRole("button", { name: "Excluir", exact: true }).click(); await page.getByText("Missão e operações excluídas.").waitFor();
  assert.deepEqual(await page.evaluate(() => [window.order, window.deletedSequences, window.saves.at(-1)]), [["save:archived", "delete"], [{ id: "m1", withMission: true }], { action: "setState", queueId: "m1", state: "archived", expectedRevision: 4 }]);
  await remove("Missão antiga", "Excluir missão"); await page.getByText("A operação criada pela missão também será excluída.").waitFor();
  await page.getByRole("button", { name: "Excluir", exact: true }).click(); await page.waitForFunction(() => window.deletedSequences.length === 2);
  assert.deepEqual(await page.evaluate(() => window.order), ["save:archived", "delete", "delete"], "a missão já encerrada só perde a pasta e as operações");
  await remove("Pasta comum", "Excluir pasta"); await page.getByText("serão excluídas, apenas voltarão").waitFor();
  await page.getByRole("button", { name: "Excluir", exact: true }).click(); await page.waitForFunction(() => window.deletedSequences.length === 3);
  assert.deepEqual(await page.evaluate(() => window.deletedSequences.at(-1)), { id: "f1", withMission: false }, "pasta comum mantém as operações");
  await page.setViewportSize({ width: 1366, height: 768 }); await open("?desktop=1"); await page.screenshot({ path: path.join(evidence, "operations-1366.png") });
  assert.deepEqual(errors, []);
  console.log("PASS Operações • títulos das missões, sobra marcada e exclusão da missão com as operações dela");
} finally { await browser.close(); await server.close(); }
