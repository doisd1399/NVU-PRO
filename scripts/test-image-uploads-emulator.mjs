// Envio de imagens de ponta a ponta com o CÓDIGO REAL do app (uploadService, profileCoverService, Firebase Web SDK) no Chromium,
// contra os emuladores de Auth, Firestore e Storage com as regras do repositório (firestore.rules e storage.rules).
// Cobre: foto de perfil (adicionar e substituir), gravação do perfil, capa (fila local → Storage → documento), compressão de imagem
// grande pelo worker local, leitura pública da URL e as negações de segurança (outro usuário, sem login, tipo e tamanho).
// Rodar: npm run test:image-uploads-emulator (sobe os emuladores). Não substitui teste em aparelho real nem a produção.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_STORAGE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error("Emuladores de Auth, Firestore e Storage são necessários (use emulators:exec)");
let playwright;
try { playwright = await import(process.env.NVU_PLAYWRIGHT_MODULE || "playwright"); }
catch { playwright = await import(pathToFileURL(path.join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES, "playwright/index.mjs"))); }

const env = { VITE_USE_FIREBASE_EMULATORS: "true", VITE_FIREBASE_PROJECT_ID: "demo-nvu-v36-4-staging", BASE_URL: "/" };
const bundle = await build({
  stdin: { sourcefile: "uploads.ts", resolveDir: process.cwd(), loader: "ts", contents: `
import { auth, db, storage } from "./src/lib/firebase";
import { createUserWithEmailAndPassword, signOut } from "firebase/auth";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { ref, uploadBytes } from "firebase/storage";
import { uploadService } from "./src/services/uploadService";
import { saveProfileCover, startProfileCoverSync } from "./src/services/profileCoverService";
import { getProfileCover } from "./src/services/profileCoverStore";
const w = window as any;
/** Foto de teste desenhada no canvas (como a câmera/galeria entregaria) no formato pedido. */
w.__image = (width: number, height: number, type = "image/jpeg", noisy = false) => new Promise<File>(resolve => {
  const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
  const c = canvas.getContext("2d")!; const g = c.createLinearGradient(0, 0, width, height); g.addColorStop(0, "#08171f"); g.addColorStop(1, "#62dcd0"); c.fillStyle = g; c.fillRect(0, 0, width, height);
  if (noisy) { const data = c.getImageData(0, 0, width, height); for (let i = 0; i < data.data.length; i += 4) { data.data[i] = Math.random() * 255; data.data[i + 1] = Math.random() * 255; data.data[i + 2] = Math.random() * 255; } c.putImageData(data, 0, 0); }
  canvas.toBlob(blob => resolve(new File([blob!], "foto." + type.split("/")[1], { type })), type, .92);
});
w.__signup = async (email: string) => { const cred = await createUserWithEmailAndPassword(auth, email, "senha-de-teste-123"); return cred.user.uid; };
w.__createUser = (uid: string, name: string) => setDoc(doc(db, "users", uid), { name, email: auth.currentUser!.email, role: "driver", roles: ["driver"], status: "active", companyId: "" });
w.__uploadProfilePhoto = (uid: string, file: File) => uploadService.uploadImage({ file, companyId: uid, userId: uid, storageScope: "profile-photo", folder: "avatars", compressionMaxSizeMB: 1.7, maxWidthOrHeight: 1600, maxOutputBytes: 1_800_000 });
w.__saveProfile = (uid: string, url: string) => { const at = new Date().toISOString(); return setDoc(doc(db, "users", uid), { name: "Ana Teste", whatsapp: "", profilePhotoURL: url, authPhotoURL: null, profileNameSource: "user_edit", profileNameUpdatedAt: at, profilePhotoSource: "user_edit", profilePhotoUpdatedAt: at, updatedAt: at }, { merge: true }); };
w.__readUser = async (uid: string) => (await getDoc(doc(db, "users", uid))).data();
w.__saveCover = (uid: string, file: File) => saveProfileCover(uid, { scope: "driver", profileId: uid }, file);
w.__rawUpload = async (path: string, file: Blob, contentType: string) => { try { await uploadBytes(ref(storage, path), file, { contentType }); return "ok"; } catch (e: any) { return e.code || String(e); } };
w.__signOut = () => signOut(auth);
w.__coverRecord = async (uid: string) => { const r: any = await getProfileCover(uid, { scope: "driver", profileId: uid }); return r ? { status: r.status, failure: r.failure, failureMessage: r.failureMessage || "", remoteUrl: r.remoteUrl } : null; };
w.__uid = () => auth.currentUser?.uid || "";
startProfileCoverSync();
w.__ready = true;
` },
  bundle: true, write: false, platform: "browser", format: "iife", target: "es2020", loader: { ".css": "empty" },
  define: { "import.meta.env": JSON.stringify(env), "process.env.NODE_ENV": '"production"' },
});
const vendor = fs.readFileSync("public/vendor/browser-image-compression.js");
const server = createServer((req, res) => {
  const url = (req.url || "/").split("?")[0];
  if (url === "/app.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(bundle.outputFiles[0].text); return; }
  if (url === "/vendor/browser-image-compression.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(vendor); return; }
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); res.end('<!doctype html><html><head><meta charset="utf-8"></head><body><script src="/app.js"></script></body></html>');
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const browser = await playwright.chromium.launch({ headless: true, args: ["--no-sandbox"], ...(process.env.NVU_CHROMIUM ? { executablePath: process.env.NVU_CHROMIUM } : {}) });
let checks = 0;
const test = async (name, run) => { await run(); checks++; console.log("PASS", name); };
const page = await browser.newPage(), errors = [];
page.on("pageerror", e => errors.push(e.message));
await page.goto(`http://127.0.0.1:${server.address().port}/driver/perfil`);
await page.waitForFunction(() => window.__ready === true);
const run = (fn, ...args) => page.evaluate(([source, a]) => new Function("args", `return (${source})(...args)`)(a), [fn.toString(), args]);

let uid = "", firstUrl = "";
try {
  await test("motorista novo entra e tem o documento da conta (pré-requisito das regras: conta ativa)", async () => {
    uid = await run(email => window.__signup(email), `ana-${Date.now()}@teste.dev`);
    await run(id => window.__createUser(id, "Ana Teste"), uid);
    assert.equal((await run(id => window.__readUser(id), uid)).status, "active");
  });
  await test("foto de perfil: adiciona (recorte WebP 1560×1560 como o app gera) e o perfil guarda a URL", async () => {
    firstUrl = await run(async id => { const f = await window.__image(1560, 1560, "image/webp"); return window.__uploadProfilePhoto(id, f); }, uid);
    assert.match(firstUrl, /^http:\/\/127\.0\.0\.1:9199\/v0\/b\/.+\/o\/profile-photos%2F/, "URL de download do Storage");
    await run((id, url) => window.__saveProfile(id, url), uid, firstUrl);
    const user = await run(id => window.__readUser(id), uid);
    assert.equal(user.profilePhotoURL, firstUrl); assert.equal(user.profilePhotoSource, "user_edit");
  });
  await test("foto de perfil: substitui (novo arquivo, sem sobrescrever) e a URL nova vale", async () => {
    const second = await run(async id => { const f = await window.__image(900, 900, "image/jpeg"); return window.__uploadProfilePhoto(id, f); }, uid);
    assert.notEqual(second, firstUrl, "cada envio é um arquivo novo (as regras não permitem sobrescrever)");
    await run((id, url) => window.__saveProfile(id, url), uid, second);
    assert.equal((await run(id => window.__readUser(id), uid)).profilePhotoURL, second);
    const status = await page.evaluate(async url => (await fetch(url)).status, second); assert.equal(status, 200, "a URL nova abre (leitura pública da identidade)");
  });
  await test("foto grande (acima de 1,8 MB) é compactada pelo worker local antes do envio e passa", async () => {
    const result = await run(async id => { const f = await window.__image(1700, 1700, "image/jpeg", true); const size = f.size; const url = await window.__uploadProfilePhoto(id, f); return { size, url }; }, uid);
    assert.ok(result.size > 1_800_000, `arquivo de origem grande (${result.size} bytes)`); assert.match(result.url, /profile-photos%2F/);
  });
  await test("capa do perfil: fila local → Storage → documento (profileCoverURL) sem ação extra, e a URL abre", async () => {
    await run(async id => { const f = await window.__image(1560, 585, "image/webp"); await window.__saveCover(id, f); }, uid);
    let published = "";
    for (let i = 0; i < 40 && !/profile-covers%2Fdriver%2F/.test(published); i++) { await page.waitForTimeout(500); published = (await run(id => window.__readUser(id), uid))?.profileCoverURL || ""; }
    assert.match(published, /profile-covers%2Fdriver%2F/, `capa publicada pela fila (registro: ${JSON.stringify(await run(id => window.__coverRecord(id), uid))})`);
    assert.equal(await page.evaluate(async url => (await fetch(url)).status, published), 200);
    assert.equal((await run(id => window.__coverRecord(id), uid)).status, "synced", "o registro local fica sincronizado");
  });
  await test("segurança mantida: outro usuário não grava na pasta alheia; sem login não grava; tipo e tamanho são barrados", async () => {
    const tiny = await page.evaluateHandle(() => new Blob([new Uint8Array(64)], { type: "image/png" }));
    assert.equal(await page.evaluate(([b, p]) => window.__rawUpload(p, b, "image/png"), [tiny, `profile-photos/outro-usuario/x.png`]), "storage/unauthorized", "pasta de outro UID");
    assert.equal(await page.evaluate(([b, p]) => window.__rawUpload(p, b, "text/plain"), [tiny, `profile-photos/${uid}/x.txt`]), "storage/unauthorized", "não imagem");
    const big = await page.evaluateHandle(() => new Blob([new Uint8Array(2_100_000)], { type: "image/png" }));
    assert.equal(await page.evaluate(([b, p]) => window.__rawUpload(p, b, "image/png"), [big, `profile-photos/${uid}/grande.png`]), "storage/unauthorized", "acima de 2 MB");
    assert.equal(await page.evaluate(([b, p]) => window.__rawUpload(p, b, "image/png"), [tiny, `profile-covers/driver/outro/${uid}/x.png`]), "storage/unauthorized", "capa de outro perfil");
    await run(() => window.__signOut());
    assert.equal(await page.evaluate(([b, p]) => window.__rawUpload(p, b, "image/png"), [tiny, `profile-photos/${uid}/anon.png`]), "storage/unauthorized", "sem login");
  });
  await test("recusa do servidor deixa de ser silenciosa: conta suspensa não envia a capa e o MOTIVO fica registrado (aparece no perfil)", async () => {
    const other = await run(email => window.__signup(email), `bia-${Date.now()}@teste.dev`); await run(id => window.__createUser(id, "Bia Teste"), other);
    // a moderação (Sênior/servidor) suspende a conta: as regras do Storage exigem conta ativa para enviar
    const res = await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/demo-nvu-v36-4-staging/databases/(default)/documents/users/${other}?updateMask.fieldPaths=accountStatus`, { method: "PATCH", headers: { Authorization: "Bearer owner", "Content-Type": "application/json" }, body: JSON.stringify({ fields: { accountStatus: { stringValue: "suspended" } } }) });
    assert.equal(res.status, 200);
    await run(async id => { const f = await window.__image(1560, 585, "image/webp"); await window.__saveCover(id, f); }, other);
    let record = null;
    for (let i = 0; i < 30 && !record?.failure; i++) { await page.waitForTimeout(500); record = await run(id => window.__coverRecord(id), other); }
    assert.equal(record.status, "pending"); assert.equal(record.failure, true);
    assert.match(record.failureMessage, /storage\/unauthorized/, `motivo guardado: ${record.failureMessage}`);
    await run(() => window.__signOut());
  });
  assert.deepEqual(errors, [], "sem erros na página");
  console.log(`\n${checks} verificações de envio de imagens passaram (código real do app no Chromium + emuladores com as regras do repositório).`);
} finally { await browser.close(); server.close(); }
