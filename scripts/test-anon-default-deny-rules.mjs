// Negacao PADRAO das regras reais (firestore.rules / storage.rules) no Emulator Suite, com codigo EXPLICITO:
// - Firestore: "permission-denied"; Storage: "storage/unauthorized". Qualquer outro erro (SDK, rede, argumento) FALHA o teste.
// - Cada negacao tem um controle positivo (a mesma ferramenta consegue uma operacao permitida), para nao confundir erro de ambiente com bloqueio.
// Rodar: firebase emulators:exec --only firestore,storage --project demo-nvu-v36-4-staging "node scripts/test-anon-default-deny-rules.mjs"
import assert from "node:assert/strict";
import fs from "node:fs";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, setDoc, deleteDoc } from "firebase/firestore";
import { ref, uploadBytes, getBytes, deleteObject } from "firebase/storage";

assert.match(process.env.FIRESTORE_EMULATOR_HOST || "", /^127\.0\.0\.1:\d+$/, "Firestore emulator on loopback required");
assert.match(process.env.FIREBASE_STORAGE_EMULATOR_HOST || "", /^127\.0\.0\.1:\d+$/, "Storage emulator on loopback required");
const env = await initializeTestEnvironment({ projectId: "demo-nvu-v36-4-staging",
  firestore: { rules: fs.readFileSync("firestore.rules", "utf8") }, storage: { rules: fs.readFileSync("storage.rules", "utf8") } });
const png = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64"));
const results = [];
async function denied(name, fn, code) {
  try { await fn(); results.push([false, name, "operation was ALLOWED"]); }
  catch (e) { const got = String(e.code || e.message); results.push([got.includes(code), name, got.includes(code) ? code : `wrong error: ${got.slice(0, 120)}`]); }
}
async function allowed(name, fn) { try { await fn(); results.push([true, name, "allowed (control)"]); } catch (e) { results.push([false, name, `control denied: ${String(e.code || e.message).slice(0, 120)}`]); } }
await env.clearFirestore();
await env.withSecurityRulesDisabled(async (ctx) => {
  await setDoc(doc(ctx.firestore(), "users/seed-user"), { companyId: "company-a", role: "driver" });
  await setDoc(doc(ctx.firestore(), "simulators/seed-sim"), { name: "seed" });
  // Conta ativa de user-b: a regra do Storage consulta users/{uid} (accountIsUsable). Sem isto a NEGACAO seria so efeito do ambiente.
  await setDoc(doc(ctx.firestore(), "users/user-b"), { companyId: "company-b", role: "driver", status: "active" });
});
const anon = env.unauthenticatedContext();
const userB = env.authenticatedContext("user-b");
const adb = anon.firestore(), bdb = userB.firestore();
const D = "permission-denied", U = "storage/unauthorized";

// Firestore
await allowed("controle: anonimo le a colecao publica simulators (tela de login)", () => getDocs(collection(adb, "simulators")));
await denied("firestore: anonimo NAO le users/{uid}", () => getDoc(doc(adb, "users/seed-user")), D);
await denied("firestore: anonimo NAO escreve em users/{uid}", () => setDoc(doc(adb, "users/seed-user"), { role: "senior" }), D);
await denied("firestore: anonimo NAO cria frotas/{id}", () => setDoc(doc(adb, "frotas/x"), { companyName: "X" }), D);
await denied("firestore: anonimo NAO lista a colecao users", () => getDocs(collection(adb, "users")), D);
await denied("firestore: colecao desconhecida e negada por padrao (anonimo, leitura)", () => getDoc(doc(adb, "colecao_inexistente_qa/doc")), D);
await denied("firestore: colecao desconhecida e negada por padrao (autenticado, escrita)", () => setDoc(doc(bdb, "colecao_inexistente_qa/doc"), { a: 1 }), D);
await denied("firestore: autenticado sem vinculo NAO le users de outro usuario", () => getDoc(doc(bdb, "users/seed-user")), D);
await denied("firestore: autenticado NAO apaga users de outro usuario", () => deleteDoc(doc(bdb, "users/seed-user")), D);

// Storage
const path = "profile-photos/user-b/a.png";
await allowed("controle storage: usuario autenticado envia a PROPRIA foto de perfil (png)", async () => { await uploadBytes(ref(userB.storage(), path), png, { contentType: "image/png" }); });
await denied("storage: anonimo NAO envia", () => uploadBytes(ref(anon.storage(), "profile-photos/user-b/anon.png"), png, { contentType: "image/png" }), U);
await denied("storage: anonimo NAO apaga", () => deleteObject(ref(anon.storage(), path)), U);
await denied("storage: caminho desconhecido negado por padrao (autenticado, escrita)", () => uploadBytes(ref(userB.storage(), "qa-desconhecido/a.png"), png, { contentType: "image/png" }), U);
await denied("storage: caminho desconhecido negado por padrao (anonimo, leitura)", () => getBytes(ref(anon.storage(), "qa-desconhecido/a.png")), U);
await denied("storage: autenticado NAO envia na pasta de OUTRO usuario", () => uploadBytes(ref(userB.storage(), "profile-photos/user-c/a.png"), png, { contentType: "image/png" }), U);
await denied("storage: tipo nao-imagem negado na foto de perfil", () => uploadBytes(ref(userB.storage(), "profile-photos/user-b/a.txt"), new TextEncoder().encode("x"), { contentType: "text/plain" }), U);

await env.cleanup();
let failed = 0;
for (const [ok, name, detail] of results) { console.log(`${ok ? "PASS" : "FAIL"} ${name} :: ${detail}`); if (!ok) failed++; }
console.log(`\n${results.length - failed} passaram, ${failed} falharam`);
process.exit(failed ? 1 : 0);
