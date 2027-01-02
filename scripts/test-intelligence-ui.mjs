import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import { missionChecks } from "./test-intelligence-mission.mjs";
import tailwind from "@tailwindcss/vite";
const require = createRequire(import.meta.url),
  playwright = process.env.NVU_PLAYWRIGHT_MODULE
    ? await import(pathToFileURL(process.env.NVU_PLAYWRIGHT_MODULE))
    : require("playwright");
const root = process.cwd(),
  evidence = path.resolve(process.env.NVU_UI_EVIDENCE || "../evidence"),
  fixture = path.join(root, "scripts/fixtures/queue-context.tsx");
fs.mkdirSync(evidence, { recursive: true });
const server = await createServer({
  configFile: false,
  root,
  plugins: [react(), tailwind()],
  optimizeDeps: {
    noDiscovery: true,
    entries: ["scripts/fixtures/intelligence.html"],
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "react-router-dom",
      "lucide-react",
      "sonner",
    ],
  },
  resolve: {
    alias: [
      {
        find: /^.*\/contexts\/AutomaticOperationsProvider(?:\.tsx)?$/,
        replacement: fixture,
      },
      { find: /^.*\/context\/AppContext(?:\.tsx)?$/, replacement: fixture },
      { find: /^.*\/context\/CompanyContext(?:\.tsx)?$/, replacement: fixture },
      { find: /^.*\/hooks\/useVehiclePhoto(?:\.tsx?)?$/, replacement: fixture },
      { find: /^.*\/hooks\/useTripHistory(?:\.tsx?)?$/, replacement: path.join(root, "scripts/fixtures/trip-history.ts") },
      // Atividade guardada no servidor: a apresentação não consulta o Firestore.
      { find: /^.*\/services\/assistantSyncService(?:\.ts)?$/, replacement: path.join(root, "scripts/fixtures/assistant-sync.ts") },
      { find: "@", replacement: root },
    ],
  },
  server: {
    host: "127.0.0.1",
    port: 4187,
    strictPort: true,
    watch: null,
    hmr: false,
  },
});
await server.listen();
const browser = await playwright.chromium.launch({
  headless: true,
  ...(process.env.NVU_CHROMIUM_PATH
    ? {
        executablePath: process.env.NVU_CHROMIUM_PATH,
        args: [
          "--no-sandbox",
          "--disable-dev-shm-usage",
          "--disable-gpu",
          "--no-zygote",
        ],
      }
    : {}),
});
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
});
let remoteBlocked = 0;
await context.route("**/*", (route) => {
  const u = new URL(route.request().url());
  if (!["127.0.0.1", "localhost"].includes(u.hostname)) {
    remoteBlocked++;
    return route.abort();
  }
  return route.continue();
});
const page = await context.newPage(),
  errors = [];
page.setDefaultTimeout(8000);
page.on("pageerror", (e) => {
  console.error(e);
  errors.push(e);
});
const click = (label) =>
  page.getByRole("button", { name: label }).first().click();
const next = () => click("Continuar");
try {
  await page.goto("http://127.0.0.1:4187/scripts/fixtures/intelligence.html", {
    timeout: 60000,
  });
  await click("Criar com o Intelligence");
  const saveGoals = page.getByRole("button", { name: "Salvar e continuar", exact: true });
  await saveGoals.waitFor();
  assert(await saveGoals.isDisabled(), "metas obrigatórias para a primeira missão");
  assert.equal(await page.getByRole("spinbutton").count(), 2);
  await page.getByLabel("Semanal", { exact: true }).fill("12");
  await page.getByLabel("Mensal", { exact: true }).fill("0");
  assert(await saveGoals.isDisabled(), "não admite meta zero");
  await page.getByLabel("Mensal", { exact: true }).fill("50");
  await saveGoals.click();
  assert.deepEqual(await page.evaluate(() => window.savedGoals), { nvuTripGoals: { weekly: 12, monthly: 50 } });
  // Só aparecem os tipos que a frota tem: o único caminhão ainda está sem tipo, então Truck não é oferecido.
  assert.equal(await page.getByRole("button", { name: "Truck" }).count(), 0);
  await click("Carreta");
  await next();
  // Etapa 2: o Volvo é um cadastro antigo; o sistema pergunta o tipo antes de usar e guarda na frota.
  await click("Volvo VM 270");
  const sheet = page.getByRole("dialog", { name: /Volvo VM 270/ }),
    save = sheet.getByRole("button", { name: "Salvar e usar na missão" });
  assert.equal(await save.isDisabled(), true, "sem tipo não confirma");
  await sheet.getByRole("radio", { name: "Truck" }).click();
  await save.click();
  await sheet.waitFor({ state: "detached" });
  assert.deepEqual(await page.evaluate(() => window.savedTypes), [{ id: "w", vehicleCategory: "truck" }]);
  // Com o tipo salvo, Truck passa a existir na frota e a seleção vai para ele.
  await page.getByRole("group", { name: "Tipo" }).getByRole("button", { name: "Truck" }).waitFor();
  for (const t of ["Baú", "Aberta", "Caçamba"]) {
    await click(t);
    assert.equal(await page.getByRole("group", { name: "Tipo" }).getByRole("button", { name: "Truck" }).getAttribute("aria-pressed"), "true", "escolher a carroceria não troca de tipo");
  }
  await click("Caçamba");
  await click("Continuar para Carreta");
  for (const t of ["Scania 113", "Sider", "Rodotrem"]) await click(t);
  await next();
  await page.getByLabel("Truck Baú operações", { exact: true }).fill("2");
  await page.getByLabel("Carreta Sider operações", { exact: true }).fill("12");
  await page.getByLabel("Carreta Rodotrem dias", { exact: true }).fill("7");
  await click("Configurar pagamento de Baú");
  const config = page.getByRole("dialog", { name: "Configurar operação" });
  await config.getByRole("switch", { name: "Pagar por viagem" }).click();
  const confirm = config.getByRole("button", { name: "Salvar", exact: true });
  assert(await confirm.isDisabled());
  const amount = config.getByLabel("Valor por viagem");
  await amount.pressSequentially("50");
  assert.equal(await amount.inputValue(), "0,50");
  await config.locator("#min").fill("15.000");
  await config.locator("summary").click();
  await config.getByRole("button", {name: /^Operação 2/}).click();
  await amount.fill("1,25");
  await config.getByRole("button", { name: "Mensal" }).click();
  for (const width of [320, 390, 740]) {
    await page.setViewportSize({ width, height: width === 740 ? 360 : 810 });
    await confirm.scrollIntoViewIfNeeded();
    assert(await config.evaluate(el => el.scrollWidth <= el.clientWidth+1));
    await page.screenshot({path:path.join(evidence, "pay-" + width + ".png")});
  }
  await confirm.click();
  assert.equal(await page.locator(".budget .bigmoney").textContent(), "R$ 10,50");
  for (const width of [320, 390, 740]) {
    await page.setViewportSize({ width, height: width === 740 ? 360 : 810 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.screenshot({
      path: path.join(evidence, "intelligence-" + width + ".png"),
      fullPage: true,
    });
  }
  await next();
  await next();
  assert.equal(await page.locator(".checkcost .bigmoney").textContent(), "R$ 21,00");
  await click("Ordenar");
  await page.getByRole("list", { name: "Ordem das operações" }).getByRole("button", { name: "Arrastar operação 1", exact: true }).focus();
  await page.keyboard.press("ArrowDown");
  await click("Ativar missão");
  await page.waitForFunction(() => !!window.mission);
  const mission = await page.evaluate(() => window.mission);
  assert.equal(mission.operations.length, 16);
  assert.deepEqual(mission.operations.filter(o => o.item === "Baú").map(o => o.pay), [
    {on:true,cents:50,freq:"Semanal",floor:15000},
    {on:true,cents:125,freq:"Mensal",floor:15000},
  ]);
  assert.equal(mission.operations[0].item, "s");
  assert.deepEqual(mission.fleet.truck.vehicles, ["w"]);
  assert.deepEqual(mission.fleet.carreta.vehicles, ["v"]);
  assert.equal(mission.operations.find((t) => t.item === "r").days, 7);
  assert.equal(
    mission.operations.filter((t) => t.item === "s" && t.days === 4).length,
    12,
  );
  // Ativada, a missão não deixa rascunho: nem na página, nem ao abrir de novo.
  assert.equal(await page.getByText("Rascunho ·").count(), 0);
  await missionChecks(page, { evidence, click });
  assert.deepEqual(errors, []);
  assert.equal(remoteBlocked, 0);
  console.log(
    "PASS Intelligence • criação guiada, tipo do veículo perguntado e salvo, ordem, gravação única, telas compactas, rascunho descartado, voltar por etapas, progresso imediato, pagamentos, edição e exclusão da missão",
  );
} finally {
  await browser.close();
  await server.close();
}
