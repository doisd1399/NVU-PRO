// Logo da empresa de ponta a ponta com o CÓDIGO REAL do app (uploadService + Firebase Web SDK) no Chromium, contra os emuladores de
// Auth, Firestore, Storage e Functions (ensureCompanyAccess e a projeção pública reais), com firestore.rules e storage.rules do repositório.
// Cobre: troca e substituição pelo dono, URL pública, projeção em public_companies, persistência após sair e entrar, imagens antigas
// continuam abrindo, motorista da empresa e gestor de outra empresa não trocam, e foto de veículo do motorista continua permitida.
// Uso: node scripts/emulators-exec-clean.mjs auth,firestore,storage,functions "node scripts/test-company-logo-emulator.mjs"
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { build } from "esbuild";
import { chromium } from "playwright";

const P = "demo-nvu-v36-4-staging";
for (const key of ["FIRESTORE_EMULATOR_HOST", "FIREBASE_STORAGE_EMULATOR_HOST", "FIREBASE_AUTH_EMULATOR_HOST"]) assert.match(process.env[key] || "", /^127\.0\.0\.1:\d+$/, `${key} precisa apontar para o emulador local`);
const FS = `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${P}/databases/(default)/documents`;
const val = v => typeof v === "string" ? { stringValue: v } : typeof v === "boolean" ? { booleanValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(val) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, val(x)])) } };
const seed = async (p, data) => { const r = await fetch(`${FS}/${p}`, { method: "PATCH", headers: { Authorization: "Bearer owner", "Content-Type": "application/json" }, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, val(v)])) }) }); assert.ok(r.ok, await r.text()); };
const read = async p => { const r = await fetch(`${FS}/${p}`, { headers: { Authorization: "Bearer owner" } }); if (!r.ok) return null; const f = (await r.json()).fields || {}; return Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.stringValue ?? v.booleanValue ?? v])); };
const env = { VITE_USE_FIREBASE_EMULATORS: "true", VITE_FIREBASE_PROJECT_ID: P, BASE_URL: "/" };
const bundle = await build({
  stdin: { sourcefile: "logo.ts", resolveDir: process.cwd(), loader: "ts", contents: `
import { auth, db } from "./src/lib/firebase";
import { createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { doc, getDoc, updateDoc } from "firebase/firestore";
import { uploadService } from "./src/services/uploadService";
const w = window as any;
w.__image = (s: number, color: string) => new Promise<File>(r => { const c = document.createElement("canvas"); c.width = s; c.height = s; const g = c.getContext("2d")!; g.fillStyle = color; g.fillRect(0, 0, s, s); c.toBlob(b => r(new File([b!], "logo.webp", { type: "image/webp" })), "image/webp", .9); });
w.__signup = async (e: string) => (await createUserWithEmailAndPassword(auth, e, "senha-de-teste-123")).user.uid;
w.__signin = async (e: string) => (await signInWithEmailAndPassword(auth, e, "senha-de-teste-123")).user.uid;
w.__signout = () => signOut(auth);
const failure = (e: any) => ({ error: String(e?.code || ""), message: String(e?.message || e) });
w.__uploadLogo = async (companyId: string, color: string) => { try { return { url: await uploadService.uploadImage({ file: await w.__image(600, color), companyId, userId: auth.currentUser!.uid, folder: "company-logos", compressionMaxSizeMB: 1.7, maxWidthOrHeight: 1600, maxOutputBytes: 1_800_000 }) }; } catch (e) { return failure(e); } };
w.__uploadVehicle = async (companyId: string) => { try { return { url: await uploadService.uploadImage({ file: await w.__image(400, "#888"), companyId, userId: auth.currentUser!.uid, folder: "vehicle-photos-ets2-v1", maxOutputBytes: 1_800_000 }) }; } catch (e) { return failure(e); } };
// Mesma gravação do AppContext.updateCompany (frotas/{id} com logo, contato e responsável).
w.__saveCompany = async (id: string, logoUrl: string) => { try { await updateDoc(doc(db, "frotas", id), { logoUrl, whatsapp: "", ownerName: "Dono Teste" }); return "ok"; } catch (e) { return failure(e).error; } };
w.__readCompany = async (id: string) => { try { return (await getDoc(doc(db, "frotas", id))).data() || null; } catch (e) { return failure(e); } };
w.__ready = true;` },
  bundle: true, write: false, platform: "browser", format: "iife", target: "es2020", loader: { ".css": "empty" }, logLevel: "error",
  define: { "import.meta.env": JSON.stringify(env), "process.env.NODE_ENV": '"production"' },
});
const server = createServer((q, s) => { if (q.url === "/app.js") { s.writeHead(200, { "Content-Type": "text/javascript" }); s.end(bundle.outputFiles[0].text); return; } s.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); s.end('<!doctype html><meta charset="utf-8"><script src="/app.js"></script>'); });
await new Promise(r => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const page = await browser.newPage(), errors = [];
page.on("pageerror", e => errors.push(e.message));
await page.goto(`http://127.0.0.1:${server.address().port}/`); await page.waitForFunction(() => window.__ready === true);
const run = (fn, ...args) => page.evaluate(([source, a]) => new Function("args", `return (${source})(...args)`)(a), [fn.toString(), args]);
const opens = url => page.evaluate(async u => (await fetch(u)).status, url);
let checks = 0;
const check = async (name, fn) => { await fn(); checks++; console.log("PASS", name); };

const tag = Date.now(), A = `logo-a-${tag}`, B = `logo-b-${tag}`, mail = who => `${who}-${tag}@teste.dev`;
const LEGACY = "https://firebasestorage.googleapis.com/v0/b/vtc-frota-log.appspot.com/o/empresas%2Fcompany_registrations%2Frecruitment_photos%2Flegado.png?alt=media";
async function account(who, companyId, roles) {
  const uid = await run(e => window.__signup(e), mail(who));
  await seed(`users/${uid}`, { name: who, email: mail(who), role: roles.includes("admin") ? "admin" : "driver", roles, status: "active", companyId });
  await seed(`companyMembers/${uid}_${companyId}`, { userId: uid, companyId, roles, role: roles[0], status: "active" });
  await run(() => window.__signout());
  return uid;
}
try {
  const owner = await account("dono", A, ["admin", "driver"]), driver = await account("motorista", A, ["driver"]), rival = await account("rival", B, ["admin", "driver"]);
  await seed(`frotas/${A}`, { companyName: "Transportes A", ownerId: owner, userId: owner, ownerName: "Dono Teste", simulatorId: "ets2", status: "active", logoURL: LEGACY, logoUrl: LEGACY });
  await seed(`frotas/${B}`, { companyName: "Transportes B", ownerId: rival, userId: rival, ownerName: "Rival", simulatorId: "ets2", status: "active" });
  let first = "", second = "";

  await check("dono troca o logo: vínculo criado pelo servidor, arquivo na pasta da empresa, frotas e public_companies atualizados, URL pública abre", async () => {
    await run(e => window.__signin(e), mail("dono"));
    assert.equal(await read(`company_access/${A}/members/${owner}`), null, "pré-condição: sem índice de acesso (é o servidor que cria)");
    const up = await run(c => window.__uploadLogo(c, "#2a6"), A); assert.ok(up.url, JSON.stringify(up)); first = up.url;
    assert.match(first, /empresas%2Flogo-a-\d+%2Fcompany-logos%2F/);
    assert.equal((await read(`company_access/${A}/members/${owner}`)).status, "active");
    assert.equal(await run((c, u) => window.__saveCompany(c, u), A, first), "ok");
    assert.equal((await run(c => window.__readCompany(c), A)).logoUrl, first);
    let pub = null; for (let i = 0; i < 40 && pub?.logoUrl !== first; i++) { await page.waitForTimeout(250); pub = await read(`public_companies/${A}`); }
    assert.equal(pub?.logoUrl, first, "perfil público da empresa com o logo novo"); assert.equal(await opens(first), 200);
  });
  await check("substituição: arquivo NOVO, referência trocada, e o arquivo anterior continua abrindo (nada apagado de quem ainda o usa)", async () => {
    const up = await run(c => window.__uploadLogo(c, "#a26"), A); assert.ok(up.url, JSON.stringify(up)); second = up.url;
    assert.notEqual(second, first); assert.equal(await run((c, u) => window.__saveCompany(c, u), A, second), "ok");
    assert.equal((await run(c => window.__readCompany(c), A)).logoUrl, second); assert.equal(await opens(first), 200);
  });
  await check("persistência: depois de sair e entrar de novo, a empresa continua com o logo novo", async () => {
    await run(() => window.__signout()); await run(e => window.__signin(e), mail("dono"));
    assert.equal((await run(c => window.__readCompany(c), A)).logoUrl, second);
  });
  await check("compatibilidade: o campo antigo (logoURL) fica intacto; a gravação só troca logoUrl", async () => {
    const company = await run(c => window.__readCompany(c), A); assert.equal(company.logoURL, LEGACY); assert.equal(company.logoUrl, second);
  });
  await check("motorista da própria empresa NÃO troca o logo (Storage recusa a pasta de logos; frotas recusa a gravação) e segue enviando foto de veículo", async () => {
    await run(() => window.__signout()); await run(e => window.__signin(e), mail("motorista"));
    const up = await run(c => window.__uploadLogo(c, "#000"), A); assert.equal(up.error, "storage/unauthorized", JSON.stringify(up));
    assert.equal(await run((c, u) => window.__saveCompany(c, u), A, LEGACY), "permission-denied");
    const vehicle = await run(c => window.__uploadVehicle(c), A); assert.ok(vehicle.url, `foto de veículo continua: ${JSON.stringify(vehicle)}`);
  });
  await check("gestor de OUTRA empresa não troca o logo (vínculo recusado pelo servidor; frotas recusa a gravação)", async () => {
    await run(() => window.__signout()); await run(e => window.__signin(e), mail("rival"));
    const up = await run(c => window.__uploadLogo(c, "#000"), A); assert.equal(up.error, "storage/unauthorized", JSON.stringify(up));
    assert.equal(await run((c, u) => window.__saveCompany(c, u), A, LEGACY), "permission-denied");
    assert.equal((await read(`frotas/${A}`)).logoUrl, second, "logo da empresa A inalterado");
  });
  assert.deepEqual(errors, [], "sem erros na página");
  console.log(`\n${checks} verificações do logo da empresa passaram (código real do app + Auth/Firestore/Storage/Functions do emulador).`);
} finally { await browser.close(); server.close(); }
