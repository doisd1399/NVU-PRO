import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright";

// O dedo na tela segura a fila de fundo; soltar sempre a libera, mesmo se o elemento tocado saiu do documento no meio do
// toque (o `touchend` então não chega à janela). Toques reais do navegador (CDP), sem eventos fabricados.
// NVU_BACKGROUND_WORK aponta outra versão do módulo (comparação antes/depois).
const source = process.env.NVU_BACKGROUND_WORK || "./src/lib/backgroundWork.ts";
const bundle = await build({
  stdin: {
    contents: `import { scheduleBackgroundWork } from ${JSON.stringify(source)};
      import { resetBootSchedulerForTests } from "./src/lib/bootScheduler.ts";
      resetBootSchedulerForTests({ settled: true });
      window.queueTask = name => { window.ran ??= []; scheduleBackgroundWork(name, () => window.ran.push(name), { priority: "prepare" }); };`,
    resolveDir: process.cwd(), loader: "ts",
  },
  bundle: true, write: false, format: "iife", platform: "browser", logLevel: "error", define: { "import.meta.env": "{}" },
});
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 400, height: 700 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.setContent(`<body style="margin:0"><button id="stay" style="position:absolute;top:0;left:0;width:200px;height:200px">fica</button>
    <button id="gone" style="position:absolute;top:300px;left:0;width:200px;height:200px">some</button></body>`);
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const cdp = await context.newCDPSession(page);
  const touch = (type, ...points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const ran = () => page.evaluate(() => window.ran ?? []);
  const soon = name => page.waitForFunction(item => window.ran?.includes(item), name, { timeout: 2000 }).then(() => true, () => false);

  await page.evaluate(() => window.queueTask("sem-toque"));
  assert.equal(await soon("sem-toque"), true, "sem toque a fila roda");

  await touch("touchStart", [100, 100]);
  await page.evaluate(() => window.queueTask("segurando"));
  await page.waitForTimeout(700);
  assert.equal((await ran()).includes("segurando"), false, "com o dedo na tela nada roda");
  await touch("touchEnd");
  assert.equal(await soon("segurando"), true, "soltar libera a fila");

  await touch("touchStart", [100, 100]);
  await touch("touchStart", [100, 100], [100, 400]);
  await touch("touchEnd", [100, 100]);
  await page.evaluate(() => window.queueTask("um-dedo-ainda"));
  await page.waitForTimeout(500);
  assert.equal((await ran()).includes("um-dedo-ainda"), false, "com um dos dois dedos ainda na tela nada roda");
  await touch("touchEnd");
  assert.equal(await soon("um-dedo-ainda"), true, "soltar o último libera a fila");

  await page.evaluate(() => document.querySelector("#gone").addEventListener("touchstart", event => event.currentTarget.remove()));
  await touch("touchStart", [100, 400]);
  await page.evaluate(() => window.queueTask("elemento-removido"));
  await touch("touchEnd");
  assert.equal(await soon("elemento-removido"), true, "elemento removido durante o toque não prende a fila");
  console.log("BACKGROUND_FINGER_PASS");
} finally {
  await browser.close();
}
