// Editor da capa (ProfileCoverEditorModal REAL) no Chromium, celular 390×844: a imagem escolhida abre o enquadramento na própria tela,
// sem botões Cancelar/Usar enquadramento, e "Salvar capa" aplica o recorte (arquivo 8:3) ou a remoção.
// Uso: npx vite build (CSS) e depois node scripts/test-profile-cover-editor-crop-ui.mjs
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import http from "node:http";
import { build } from "esbuild";
import { chromium } from "playwright";

const root = path.resolve(".");
const output = await build({
  stdin: { resolveDir: root, sourcefile: "cover-editor.tsx", loader: "tsx", contents: `
import React, { useState } from "react"; import { createRoot } from "react-dom/client"; import { Toaster } from "sonner";
import ProfileCoverEditorModal from "./src/components/ProfileCoverEditorModal";
function App() { const [state, setState] = useState(null); window.__open = image => setState({ image });
  return <><Toaster />{state && <ProfileCoverEditorModal viewerId="driver" target={{ scope: "driver", profileId: "driver" }} image={state.image} onClose={() => { window.__closed = (window.__closed || 0) + 1; setState(null); }} />}</>; }
createRoot(document.getElementById("root")).render(<App />);` },
  bundle: true, write: false, format: "iife", platform: "browser", jsx: "automatic", loader: { ".css": "empty" },
  define: { "process.env.NODE_ENV": '"production"', "import.meta.env.DEV": "false" }, logLevel: "error",
  plugins: [{ name: "stubs", setup(b) {
    b.onLoad({ filter: /common\/CachedImage\.tsx$/ }, () => ({ loader: "tsx", contents: `import React from "react"; export const CachedImage = React.forwardRef((props, ref) => <img ref={ref} {...props} />);` }));
    b.onLoad({ filter: /services\/profileCoverService\.ts$/ }, () => ({ loader: "tsx", contents: `export async function saveProfileCover(viewerId, target, file) { window.__saved = (window.__saved || []).concat([{ viewerId, target, file }]); window.__lastSaved = { viewerId, target, name: file ? file.name : null, type: file ? file.type : null, size: file ? file.size : 0 }; }` }));
  } }],
});
const css = (await Promise.all((await fs.readdir(path.join(root, "dist/assets"))).filter(n => n.endsWith(".css")).map(n => fs.readFile(path.join(root, "dist/assets", n), "utf8")))).join("\n");
const html = `<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'><style>${css}</style></head><body><div id='root'></div><script>${output.outputFiles[0].text.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
const server = http.createServer((req, res) => { res.setHeader("Content-Type", "text/html"); res.end(html); });
await new Promise(r => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const context = await browser.newContext({ viewport: { width: 390, height: 844 } }), page = await context.newPage(), errors = [];
page.on("pageerror", e => errors.push(e.message));
let checks = 0;
const check = async (name, fn) => { await fn(); checks++; console.log("PASS", name); };
const avatar = path.join(root, "scripts/fixtures/central-management/avatar.png");
const dialog = () => page.getByRole("dialog", { name: "Capa do perfil" });
const reset = async image => { await page.evaluate(i => { window.__saved = []; window.__lastSaved = null; window.__closed = 0; window.__open(i); }, image); await dialog().waitFor(); };

try {
  await page.goto(`http://127.0.0.1:${server.address().port}`);

  await check("imagem escolhida abre o enquadramento na tela: gestos + barra, sem Cancelar do recorte nem Usar enquadramento", async () => {
    await reset("");
    assert.equal(await page.getByRole("button", { name: "Salvar capa" }).isDisabled(), true, "nada para salvar ainda");
    await dialog().locator("input[type=file]").setInputFiles(avatar);
    await page.getByLabel("Enquadrar imagem do banner").waitFor();
    await page.waitForFunction(() => document.querySelector("[data-testid=photo-crop-viewport] img")?.naturalWidth > 0);
    assert.equal(await page.getByRole("button", { name: "Usar enquadramento" }).count(), 0);
    assert.equal(await page.getByLabel("Enquadrar imagem do banner").getByRole("button", { name: "Cancelar" }).count(), 0);
    assert.equal(await page.getByLabel("Aproximar ou afastar").count(), 1);
    assert.equal(await page.getByRole("button", { name: "Trocar imagem" }).count(), 1);
    assert.equal(await page.getByRole("button", { name: "Salvar capa" }).isEnabled(), true, "Salvar capa disponível durante o enquadramento");
    const box = await page.getByTestId("photo-crop-viewport").boundingBox(); assert.ok(Math.abs(box.width / box.height - 8 / 3) < 0.05, `janela 8:3 (${box.width}×${box.height})`);
  });
  await check("Salvar capa aplica o recorte: arquivo WEBP 8:3 enviado, aviso e fechamento", async () => {
    await page.getByLabel("Aproximar ou afastar").fill("2");
    await page.getByRole("button", { name: "Salvar capa" }).click();
    await dialog().waitFor({ state: "detached", timeout: 8000 });
    const saved = await page.evaluate(() => window.__lastSaved);
    assert.equal(saved.type, "image/webp"); assert.match(saved.name, /^capa-\d+\.webp$/); assert.ok(saved.size > 100);
    assert.deepEqual(saved.target, { scope: "driver", profileId: "driver" });
  });
  await check("remover a capa atual e salvar envia a remoção (null); escolher uma imagem depois cancela a remoção", async () => {
    await reset("https://image.example.test/cover.webp");
    await page.getByRole("button", { name: "Remover capa" }).click();
    await page.getByRole("button", { name: "Salvar capa" }).click(); await dialog().waitFor({ state: "detached", timeout: 8000 });
    assert.equal((await page.evaluate(() => window.__lastSaved)).name, null, "capa removida");
    await reset("https://image.example.test/cover.webp");
    await page.getByRole("button", { name: "Remover capa" }).click();
    await dialog().locator("input[type=file]").setInputFiles(avatar); await page.getByLabel("Enquadrar imagem do banner").waitFor();
    await page.waitForFunction(() => document.querySelector("[data-testid=photo-crop-viewport] img")?.naturalWidth > 0);
    await page.getByRole("button", { name: "Salvar capa" }).click(); await dialog().waitFor({ state: "detached", timeout: 8000 });
    assert.equal((await page.evaluate(() => window.__lastSaved)).type, "image/webp", "a nova imagem vale mais que a remoção anterior");
  });
  await check("fechar sem salvar não envia nada", async () => {
    await reset("");
    await dialog().locator("input[type=file]").setInputFiles(avatar); await page.getByLabel("Enquadrar imagem do banner").waitFor();
    await page.getByRole("button", { name: "Cancelar", exact: true }).click(); await dialog().waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => window.__saved.length), 0);
  });
  assert.deepEqual(errors, [], "sem erros na página");
  console.log(`\n${checks} verificações do editor de capa passaram (componente real, celular 390×844).`);
} finally { await browser.close(); server.close(); }
