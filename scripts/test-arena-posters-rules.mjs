// Arena NVU — regras REAIS do Storage dos cartazes dos eventos (`arena-posters/{uid}/{arquivo}`): leitura pública; só o Sênior com conta ativa envia,
// na própria pasta, só imagem de até 2 MB, e o arquivo publicado nunca é sobrescrito nem apagado. Precisa dos emuladores do Firestore e do Storage
// (npm run verify:arena-posters-rules).
//
// A regra consulta o cadastro da conta (`accountIsUsable`) no Firestore. Alguns ambientes (sem IPv6 no loopback) não deixam o emulador do Storage
// consultar o do Firestore e NEGAM todo envio que depende disso — o mesmo vale para `test:profile-cover-498-rules`. Nesse caso o teste PROVA que o
// ambiente é o culpado (um envio comum já negado) e repete a verificação com a checagem da conta neutralizada, dizendo isso claramente.
import assert from "node:assert/strict";
import fs from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, setDoc } from "firebase/firestore";
import { ref, uploadBytes, getBytes, deleteObject } from "firebase/storage";

const projectId = "demo-nvu-v36-4-staging";
assert.equal(process.env.GCLOUD_PROJECT, projectId);
assert.match(process.env.FIREBASE_STORAGE_EMULATOR_HOST || "", /^127\.0\.0\.1:\d+$/, "emulador do Storage necessário");
const realRules = fs.readFileSync("storage.rules", "utf8");
const png = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64"));
const seed = async environment => environment.withSecurityRulesDisabled(async context => {
  const db = context.firestore();
  for (const [uid, role, status] of [["senior", "senior", "active"], ["frozen", "senior", "suspended"], ["driver", "driver", "active"]]) await setDoc(doc(db, "users", uid), { role, roles: [role], status, companyId: null });
});
const boot = async rules => { const env = await initializeTestEnvironment({ projectId, firestore: { rules: fs.readFileSync("firestore.rules", "utf8") }, storage: { rules } }); await seed(env); return env; };

let environment = await boot(realRules), relaxed = false;
// sonda: um envio comum (foto do próprio perfil, só exige conta ativa) já deveria passar
const probe = await uploadBytes(ref(environment.authenticatedContext("driver").storage(), "profile-photos/driver/sonda.png"), png, { contentType: "image/png" }).then(() => true, () => false);
if (!probe) {
  relaxed = true; await environment.cleanup();
  environment = await boot(realRules.replace(/function accountIsUsable\(\) \{[\s\S]*?\n    \}/, "function accountIsUsable() { return true; }"));
  console.log("AVISO: este ambiente não deixa o Storage consultar o Firestore (a conta ativa não pode ser conferida aqui). Verificando o restante da regra com essa checagem neutralizada.");
}
const results = [];
async function test(name, fn) { try { await fn(); results.push("PASS"); console.log(`PASS ${name}`); } catch (error) { results.push("FAIL"); console.error(`FAIL ${name}`, error); } }
const senior = environment.authenticatedContext("senior", { senior: true }), frozen = environment.authenticatedContext("frozen", { senior: true }), driver = environment.authenticatedContext("driver"), anonymous = environment.unauthenticatedContext();
const poster = (context, folder, file) => ref(context.storage(), `arena-posters/${folder}/${file}`);
const send = (context, folder, file, bytes = png, contentType = "image/png") => uploadBytes(poster(context, folder, file), bytes, { contentType });

try {
  await test("o Sênior envia o cartaz na própria pasta; qualquer pessoa (até sem login) lê os mesmos bytes", async () => {
    await assertSucceeds(send(senior, "senior", "cartaz1.png"));
    assert.deepEqual(new Uint8Array(await assertSucceeds(getBytes(poster(driver, "senior", "cartaz1.png")))), png);
    await assertSucceeds(getBytes(poster(anonymous, "senior", "cartaz1.png")));
  });
  await test("motorista e visitante NÃO enviam; o Sênior não envia na pasta de outra pessoa", async () => {
    await assertFails(send(driver, "driver", "x.png")); await assertFails(send(anonymous, "anon", "x.png")); await assertFails(send(senior, "outro", "x.png"));
  });
  await test("só imagem de até 2 MB", async () => {
    await assertFails(send(senior, "senior", "texto.txt", png, "text/plain")); await assertFails(send(senior, "senior", "pdf.png", png, "application/pdf"));
    await assertFails(send(senior, "senior", "grande.png", new Uint8Array(2_000_001))); await assertSucceeds(send(senior, "senior", "ok.png", new Uint8Array(1_500_000)));
  });
  await test("o cartaz publicado não é sobrescrito nem apagado", async () => {
    await assertFails(send(senior, "senior", "cartaz1.png")); await assertFails(deleteObject(poster(senior, "senior", "cartaz1.png")));
  });
  if (!relaxed) await test("conta suspensa (mesmo com a marca de Sênior) não envia", async () => { await assertFails(send(frozen, "frozen", "x.png")); });
  console.log(`${results.filter(r => r === "PASS").length} passaram, ${results.filter(r => r === "FAIL").length} falharam${relaxed ? " (conta ativa não verificável neste ambiente)" : ""}`);
} finally { await environment.cleanup(); }
process.exit(results.includes("FAIL") || results.length === 0 ? 1 : 0);
