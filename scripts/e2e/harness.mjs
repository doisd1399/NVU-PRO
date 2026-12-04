import path from "node:path";
import fs from "node:fs";
import { createServer } from "vite";
import { chromium } from "playwright";
import { SCENARIO_IMAGES } from "./images.mjs";
import { PASSWORD, PROJECT, emailOf } from "./seed.mjs";

export const BASE = "http://127.0.0.1:4190";
const root = process.cwd();

/** Servidor do app real (código-fonte, sem mocks) apontado para os emuladores (Auth, Firestore, Storage, Functions). */
export async function startApp() {
  const server = await createServer({
    configFile: path.join(root, "vite.config.ts"), root, envFile: false,
    define: {
      "import.meta.env.VITE_USE_FIREBASE_EMULATORS": '"true"', "import.meta.env.VITE_FIREBASE_PROJECT_ID": JSON.stringify(PROJECT),
      "import.meta.env.VITE_FIREBASE_STORAGE_BUCKET": JSON.stringify(`${PROJECT}.appspot.com`),
    },
    plugins: [{
      name: "e2e-login", transformIndexHtml: () => [{ tag: "script", attrs: { type: "module", src: "/scripts/e2e/page-login.ts" }, injectTo: "body" }],
    }],
    server: { host: "127.0.0.1", port: 4190, strictPort: true, hmr: false, warmup: { clientFiles: [] } },
    logLevel: "error", clearScreen: false,
  });
  await server.listen();
  return server;
}

export async function startBrowser() {
  return chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined, args: ["--no-sandbox"] });
}

/**
 * Uma pessoa, um contexto de navegador. `role`/`companyId` reproduzem o perfil ativo salvo no aparelho (como o app faz ao reabrir).
 * Imagens do cenário são servidas localmente; qualquer outro endereço externo é bloqueado.
 */
export async function openUser(browser, uid, { role, companyId = "", viewport = { width: 412, height: 915 }, errors = [], requests = [] } = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await context.addInitScript(({ uid, role, companyId }) => {
    try {
      if (!localStorage.getItem("nvu.e2e.seeded")) {
        localStorage.setItem("nvu.session.uid", uid);
        if (role) localStorage.setItem(`nvu.session.v5.active-role.${uid}`, role);
        if (companyId) localStorage.setItem(`nvu.session.v5.active-company.${uid}`, companyId);
        localStorage.setItem("nvu.e2e.seeded", "1");
      }
    } catch { /* ignore */ }
  }, { uid, role, companyId });
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.hostname === "img.test") {
      const body = SCENARIO_IMAGES[url.pathname];
      return body ? route.fulfill({ status: 200, contentType: "image/png", body, headers: { "access-control-allow-origin": "*", "cache-control": "public, max-age=60" } }) : route.fulfill({ status: 404, body: "" });
    }
    if (["127.0.0.1", "localhost"].includes(url.hostname)) return route.continue();
    return route.abort();
  });
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(`pageerror: ${error.message}`));
  page.on("console", message => { if (message.type() === "error") errors.push(`console: ${message.text().slice(0, 300)}`); });
  if (process.env.E2E_NET_DENIED_LOG) page.on("response", async response => {
    if (response.status() < 400 || !/:batchGet|:runQuery|:commit/.test(response.url())) return;
    let body = ""; try { body = response.request().postData() || ""; } catch { /* sem corpo */ }
    const docs = (body.match(/documents\/[A-Za-z0-9_\-\/%.]+/g) || []).slice(0, 4).join(" | ");
    console.log(`NET-DENIED ${uid} ${response.status()} ${page.url().replace(/^https?:\/\/[^/]+/, "")} :: ${docs || body.slice(0, 200)}`);
  });
  page.on("request", request => { if (request.url().includes("/sendChatMessage") || request.url().includes("/ensure")) requests.push(request.url()); });
  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__e2eReady === true, null, { timeout: 60_000 });
  await page.evaluate(([email, password]) => window.__e2eLogin(email, password), [emailOf(uid), PASSWORD]);
  return { context, page, errors };
}

export const shotDir = (name = "v105-e2e") => { const dir = path.join(root, "reports", name); fs.mkdirSync(dir, { recursive: true }); return dir; };
