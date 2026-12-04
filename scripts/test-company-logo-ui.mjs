// Logo da empresa e foto do perfil pelo editor REAL (CompactProfileEditorModal + uploadService) no Chromium, num celular (360×640),
// com o Firebase substituído por portas observáveis (sem rede). Prova o que o usuário vê: troca, substituição, recusa, arquivo inválido,
// arquivo grande, falha do envio, falha da gravação, imagem nova na tela e aviso SEMPRE visível (antes ficava fora da tela).
// Uso: npx vite build (CSS) e depois node scripts/test-company-logo-ui.mjs
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import http from "node:http";
import { build } from "esbuild";
import { chromium } from "playwright";

const root = path.resolve(".");
const ports = `
const user = { id: "owner", name: "Dono", whatsapp: "", authPhotoURL: null };
const company = { id: "company", companyName: "Transportes Teste", ownerId: "owner", userId: "owner", ownerName: "", whatsapp: "", logoUrl: "https://image.example.test/old-logo.webp" };
const companies = [company];
const w = window;
w.__company = company; w.__user = user; w.__storageCalls = []; w.__ensureCalls = []; w.__companyUpdates = []; w.__writes = [];
w.__failUpload = ""; w.__denyEnsure = false; w.__failCompanyWrite = false; w.__failWrite = false;
export const auth = { currentUser: { uid: "owner", getIdToken: async () => "" }, authStateReady: async () => {} }, db = {}, storage = {}, functions = {};
export function useSessionStore() { return { currentUser: user, setCurrentUser: next => Object.assign(user, next), seniorCompanyId: "" }; }
export function useOperationalStore() { return { simulators: [] }; }
// Mesmo contrato do AppContext.updateCompany: grava no Firestore e só então atualiza o estado local.
export function useCompanyStore() { return { activeCompanyId: "company", companies, allCompanies: companies,
  updateCompany: async (id, updates) => { if (w.__failCompanyWrite) throw Object.assign(new Error("Missing or insufficient permissions."), { code: "permission-denied" }); w.__companyUpdates.push({ id, updates }); Object.assign(company, updates); } }; }
export const onSnapshot = () => () => {}; export const serverTimestamp = () => "ts"; export const updateDoc = async () => {};
export const doc = (db, ...parts) => ({ path: parts.join("/") });
export const setDoc = async (ref, data) => { if (w.__failWrite) throw new Error("Falha simulada ao gravar o perfil."); w.__writes.push({ path: ref.path, data }); };
export const getFunctions = () => functions;
export const httpsCallable = (functions, name) => async payload => { w.__ensureCalls.push({ name, payload });
  if (name === "ensureCompanyAccess" && w.__denyEnsure) throw Object.assign(new Error("Seu vínculo com esta empresa não está ativo."), { code: "functions/permission-denied" });
  if (name !== "ensureCompanyAccess") throw Object.assign(new Error("indisponível"), { code: "functions/not-found" });
  return { data: { active: true, companyId: payload.companyId } }; };
export const ref = (storage, path) => ({ path }); export const getDownloadURL = async ref => "https://image.example.test/" + ref.path;
export const uploadBytes = async (ref, file) => { w.__storageCalls.push({ path: ref.path, bytes: file.size }); return { ref }; };
export function uploadBytesResumable(ref, file, metadata) { w.__storageCalls.push({ path: ref.path, bytes: file.size, contentType: metadata?.contentType });
  const task = { snapshot: { ref }, cancel: () => {} };
  task.on = (event, progress, error, complete) => queueMicrotask(() => { if (w.__failUpload) error({ code: w.__failUpload }); else { progress({ bytesTransferred: file.size, totalBytes: file.size }); complete(); } });
  return task; }
`;
const stubbed = new Set(["AppContext.tsx", "CompanyContext.tsx", "firebase.ts"]);
const output = await build({
  stdin: { resolveDir: root, sourcefile: "company-logo.tsx", loader: "tsx", contents: `
import React, { useState } from "react"; import { createRoot } from "react-dom/client"; import { Toaster } from "sonner";
import { CompactProfileEditorModal } from "./src/components/CompactProfileEditorModal";
function App() { const [mode, setMode] = useState(null); window.__open = m => setMode(m);
  return <><Toaster />{mode && <CompactProfileEditorModal open mode={mode} onClose={() => setMode(null)} />}</>; }
createRoot(document.getElementById("root")).render(<App />);` },
  bundle: true, write: false, format: "iife", platform: "browser", jsx: "automatic", loader: { ".css": "empty" },
  define: { "process.env.NODE_ENV": '"production"', "import.meta.env.DEV": "false" }, logLevel: "error",
  plugins: [{ name: "logo-ports", setup(b) {
    b.onResolve({ filter: /^logo-ports$|^firebase\/(firestore|storage|functions)$/ }, () => ({ path: "ports", namespace: "logo" }));
    b.onLoad({ filter: /.*/, namespace: "logo" }, () => ({ contents: ports, loader: "tsx", resolveDir: root }));
    b.onLoad({ filter: /src\/.*\.tsx?$/ }, args => stubbed.has(path.basename(args.path)) ? { contents: 'export * from "logo-ports";', loader: "tsx", resolveDir: root } : undefined);
  } }],
});
const css = (await Promise.all((await fs.readdir(path.join(root, "dist/assets"))).filter(n => n.endsWith(".css")).map(n => fs.readFile(path.join(root, "dist/assets", n), "utf8")))).join("\n") + "\n" + await fs.readFile("src/components/ui/ModalPortal.css", "utf8");
const html = `<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'><style>${css}</style></head><body><div id='root'></div><script>${output.outputFiles[0].text.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
const server = http.createServer((req, res) => { res.setHeader("Content-Type", "text/html"); res.end(html); });
await new Promise(r => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const context = await browser.newContext({ viewport: { width: 360, height: 640 } }), page = await context.newPage(), errors = [];
page.on("pageerror", e => errors.push(e.message));
await context.route("**/*", r => new URL(r.request().url()).hostname === "127.0.0.1" ? r.continue() : r.abort());
let checks = 0;
const check = async (name, fn) => { await fn(); checks++; console.log("PASS", name); };
const avatar = path.join(root, "scripts/fixtures/central-management/avatar.png");
const state = () => page.evaluate(() => ({ storage: window.__storageCalls.length, updates: window.__companyUpdates, writes: window.__writes.length, logo: window.__company.logoUrl }));
const reset = (flags = {}) => page.evaluate(f => { Object.assign(window, { __failUpload: "", __denyEnsure: false, __failCompanyWrite: false, __failWrite: false }, f); }, flags);
const open = async (mode = "company") => { await page.evaluate(m => window.__open(null) || window.__open(m), mode); await page.getByRole("dialog").first().waitFor().catch(() => {}); await page.locator(".nvu-modal-body").waitFor(); };
const pick = async (label = "Escolher logo", file = avatar) => { await page.getByLabel(label, { exact: true }).setInputFiles(file); };
// A foto escolhida abre o enquadramento na própria tela (gestos e barra); não há botão de confirmar: o Salvar do rodapé aplica.
const crop = async () => { await page.getByTestId("profile-editor-avatar-crop").waitFor(); await page.waitForFunction(() => document.querySelector("[data-testid=profile-editor-avatar-crop] img")?.naturalWidth > 0); };
const fillOwner = value => page.locator('label:has-text("Proprietário") input').fill(value);
/** Como no celular: o usuário rolou até o fim do formulário para tocar em Salvar. */
const saveFromBottom = async () => { await page.locator(".nvu-modal-body").evaluate(el => { el.scrollTop = el.scrollHeight; }); await page.getByRole("button", { name: "Salvar", exact: true }).click(); };
/** O aviso (ou o campo que falta) precisa estar DENTRO da área visível do formulário. */
const visibleInBody = locator => locator.evaluate(el => { const r = el.getBoundingClientRect(), b = el.closest(".nvu-modal-body").getBoundingClientRect(); return r.top >= b.top - 1 && r.bottom <= b.bottom + 1; });
const alertText = () => page.locator(".nvu-modal-body [role=alert]").first().textContent();
const avatarSrc = () => page.getByTestId("profile-editor-avatar").locator("img").getAttribute("src");

try {
  await page.goto(`http://127.0.0.1:${server.address().port}`);

  await check("sem o responsável preenchido: nada é enviado e o campo que falta aparece na tela com o foco (antes o aviso ficava fora da tela)", async () => {
    await reset(); await open(); await pick(); await crop(); await saveFromBottom();
    const owner = page.locator('label:has-text("Proprietário") input');
    await page.waitForFunction(() => document.activeElement?.closest?.('label')?.textContent?.includes("Proprietário"));
    assert.equal(await visibleInBody(owner), true, "campo do responsável visível");
    assert.match(await alertText(), /Informe o proprietário/);
    assert.equal((await state()).storage, 0, "nenhum arquivo enviado antes de validar o formulário");
    assert.equal((await state()).logo, "https://image.example.test/old-logo.webp", "logo anterior preservado");
  });
  await check("a imagem escolhida abre o enquadramento na tela, com gestos e barra, SEM botões Cancelar/Usar enquadramento; o Salvar do rodapé continua ativo", async () => {
    const area = page.getByTestId("profile-editor-avatar-crop");
    assert.equal(await area.count(), 1);
    assert.equal(await page.getByRole("button", { name: "Usar enquadramento" }).count(), 0);
    assert.equal(await area.getByRole("button", { name: "Cancelar" }).count(), 0);
    assert.equal(await area.getByLabel("Aproximar ou afastar").count(), 1, "barra de zoom");
    assert.equal(await area.getByRole("button", { name: "Trocar imagem" }).count(), 1, "substituir a foto sem sair da tela");
    assert.equal(await page.getByRole("button", { name: "Salvar", exact: true }).isEnabled(), true, "Salvar disponível enquanto enquadra");
    assert.equal(await page.getByRole("button", { name: "Cancelar", exact: true }).count(), 1, "o único Cancelar é o do rodapé (fecha a edição)");
    const viewport = area.getByTestId("photo-crop-viewport"), box = await viewport.boundingBox();
    assert.ok(Math.abs(box.width - box.height) < 2, `janela quadrada (${box.width}×${box.height})`);
    const zoomBefore = Number(await area.getByLabel("Aproximar ou afastar").inputValue());
    await viewport.hover(); await page.mouse.wheel(0, -400);
    assert.ok(Number(await area.getByLabel("Aproximar ou afastar").inputValue()) > zoomBefore, "gesto de zoom funciona dentro do editor");
  });
  await check("troca do logo (substitui o existente): envio na pasta da empresa, vínculo conferido, Firestore atualizado e a imagem nova aparece ao reabrir", async () => {
    await fillOwner("Dono Teste"); await saveFromBottom();
    await page.locator(".nvu-modal-body").waitFor({ state: "detached", timeout: 5000 });
    const s = await state(), ensure = await page.evaluate(() => window.__ensureCalls.filter(c => c.name === "ensureCompanyAccess"));
    assert.equal(s.storage, 1); assert.match(await page.evaluate(() => window.__storageCalls[0].path), /^empresas\/company\/company-logos\/owner\/\d+_/);
    assert.deepEqual(ensure.at(-1).payload, { companyId: "company" });
    assert.equal(s.updates.length, 1); assert.match(s.updates[0].updates.logoUrl, /company-logos/); assert.notEqual(s.logo, "https://image.example.test/old-logo.webp");
    await open(); assert.equal(await avatarSrc(), s.logo, "o editor reaberto mostra o logo novo (estado atualizado sem recarregar)");
    await page.getByRole("button", { name: "Cancelar", exact: true }).click();
  });
  await check("segunda troca gera um arquivo NOVO (nada é sobrescrito) e passa a valer", async () => {
    const before = (await state()).logo; await reset(); await open(); await pick(); await crop(); await saveFromBottom();
    await page.locator(".nvu-modal-body").waitFor({ state: "detached", timeout: 5000 });
    const s = await state(); assert.equal(s.storage, 2); assert.notEqual(s.logo, before);
  });
  await check("sem autorização (vínculo recusado pelo servidor): nada é enviado nem gravado, o aviso fica visível e o logo anterior continua", async () => {
    const before = (await state()); await reset({ __denyEnsure: true }); await open(); await pick(); await crop(); await saveFromBottom();
    await page.waitForFunction(() => document.querySelector(".nvu-modal-body [role=alert]"));
    assert.match(await alertText(), /autorizar o envio/); assert.equal(await visibleInBody(page.locator(".nvu-modal-body [role=alert]").first()), true);
    const s = await state(); assert.equal(s.storage, before.storage); assert.equal(s.updates.length, before.updates.length); assert.equal(s.logo, before.logo);
    await page.getByRole("button", { name: "Cancelar", exact: true }).click();
  });
  await check("arquivo inválido (não é imagem) é recusado na escolha, com aviso visível", async () => {
    await reset(); await open();
    await pick("Escolher logo", { name: "logo.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") });
    assert.match(await alertText(), /JPG, PNG ou WEBP/); assert.equal(await visibleInBody(page.locator(".nvu-modal-body [role=alert]").first()), true);
    assert.equal(await page.getByTestId("profile-editor-avatar-crop").count(), 0, "não abre o recorte");
    await page.getByRole("button", { name: "Cancelar", exact: true }).click();
  });
  await check("arquivo acima de 10 MB é recusado na escolha, com aviso visível", async () => {
    await reset(); await open();
    await pick("Escolher logo", { name: "grande.png", mimeType: "image/png", buffer: Buffer.alloc(10 * 1024 * 1024 + 1) });
    assert.match(await alertText(), /10 MB/);
    await page.getByRole("button", { name: "Cancelar", exact: true }).click();
  });
  await check("falha durante o envio: aviso visível, formulário aberto, logo escolhido mantido e a nova tentativa funciona", async () => {
    const before = await state(); await reset({ __failUpload: "storage/unknown" }); await open(); await pick(); await crop();
    await saveFromBottom();
    await page.waitForFunction(() => document.querySelector(".nvu-modal-body [role=alert]"));
    assert.match(await alertText(), /storage\/unknown/); assert.equal(await visibleInBody(page.locator(".nvu-modal-body [role=alert]").first()), true);
    assert.equal(await page.getByTestId("profile-editor-avatar-crop").count(), 1, "o enquadramento escolhido continua na tela"); assert.equal((await state()).logo, before.logo, "logo anterior preservado");
    await reset(); await saveFromBottom(); await page.locator(".nvu-modal-body").waitFor({ state: "detached", timeout: 5000 });
    assert.notEqual((await state()).logo, before.logo, "nova tentativa grava o logo");
  });
  await check("falha ao gravar no Firestore: aviso visível, formulário aberto e o logo exibido continua o anterior", async () => {
    const before = await state(); await reset({ __failCompanyWrite: true }); await open(); await pick(); await crop(); await saveFromBottom();
    await page.waitForFunction(() => document.querySelector(".nvu-modal-body [role=alert]"));
    assert.match(await alertText(), /permissions/); assert.equal(await visibleInBody(page.locator(".nvu-modal-body [role=alert]").first()), true);
    assert.equal((await state()).logo, before.logo, "o estado da tela não muda sem a gravação");
    await page.getByRole("button", { name: "Cancelar", exact: true }).click();
  });
  await check("foto do perfil do motorista: mesmo editor, envio na pasta pessoal; falha de gravação também fica visível no celular", async () => {
    await reset({ __failWrite: true }); await open("driver"); await pick("Escolher foto"); await crop(); await saveFromBottom();
    await page.waitForFunction(() => document.querySelector(".nvu-modal-body [role=alert]"));
    assert.equal(await visibleInBody(page.locator(".nvu-modal-body [role=alert]").first()), true);
    assert.match(await page.evaluate(() => window.__storageCalls.at(-1).path), /^profile-photos\/owner\//);
    await reset(); await saveFromBottom(); await page.locator(".nvu-modal-body").waitFor({ state: "detached", timeout: 5000 });
    assert.match(await page.evaluate(() => window.__user.profilePhotoURL), /profile-photos\/owner\//);
  });
  assert.deepEqual(errors, [], "sem erros na página");
  console.log(`\n${checks} verificações do logo da empresa e da foto do perfil passaram (editor real, celular 360×640, portas simuladas).`);
} finally { await browser.close(); server.close(); }
