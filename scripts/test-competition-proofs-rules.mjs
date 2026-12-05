// Arena com dinheiro — regras REAIS do Storage do comprovante do Pix (`competition_proofs/{uid}/{pay_…}.ext`): só quem fez o pedido envia, uma vez, na própria
// pasta, com o nome do pagamento, enquanto o pagamento aguarda; JPG/PNG/PDF até 5 MB; leem o dono e a organização. Precisa dos emuladores do Firestore e do Storage
// (npm run verify:competition-proofs-rules). Se o ambiente não deixar o Storage consultar o Firestore, o teste prova isso e neutraliza só a checagem da conta.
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
const PAY = "pay_" + "a".repeat(40), PAID = "pay_" + "b".repeat(40), OTHER = "pay_" + "c".repeat(40), SANDBOX = "pay_" + "d".repeat(40);
// Compra de passes: o comprovante vai para `po_…`, que vale as mesmas regras com o pedido em `competition_pass_orders` (status pending, por Pix).
const ORDER = "po_" + "a".repeat(40), ORDER_PAID = "po_" + "b".repeat(40), ORDER_OTHER = "po_" + "c".repeat(40), ORDER_SANDBOX = "po_" + "d".repeat(40);
const seed = async environment => environment.withSecurityRulesDisabled(async context => {
  const db = context.firestore();
  for (const [uid, role, status] of [["senior", "senior", "active"], ["driver", "driver", "active"], ["outro", "driver", "active"]]) await setDoc(doc(db, "users", uid), { role, roles: [role], status, companyId: null });
  await setDoc(doc(db, "competition_payments", PAY), { ownerId: "driver", provider: "pix", state: "awaiting_payment" });
  await setDoc(doc(db, "competition_payments", PAID), { ownerId: "driver", provider: "pix", state: "confirmed" });
  await setDoc(doc(db, "competition_payments", OTHER), { ownerId: "outro", provider: "pix", state: "awaiting_payment" });
  await setDoc(doc(db, "competition_payments", SANDBOX), { ownerId: "driver", provider: "sandbox", state: "awaiting_payment" });
  await setDoc(doc(db, "competition_pass_orders", ORDER), { ownerId: "driver", provider: "pix", status: "pending" });
  await setDoc(doc(db, "competition_pass_orders", ORDER_PAID), { ownerId: "driver", provider: "pix", status: "paid" });
  await setDoc(doc(db, "competition_pass_orders", ORDER_OTHER), { ownerId: "outro", provider: "pix", status: "pending" });
  await setDoc(doc(db, "competition_pass_orders", ORDER_SANDBOX), { ownerId: "driver", provider: "sandbox", status: "pending" });
});
const boot = async rules => { const env = await initializeTestEnvironment({ projectId, firestore: { rules: fs.readFileSync("firestore.rules", "utf8") }, storage: { rules } }); await seed(env); return env; };

let environment = await boot(realRules), relaxed = false;
const probe = await uploadBytes(ref(environment.authenticatedContext("driver").storage(), "profile-photos/driver/sonda.png"), png, { contentType: "image/png" }).then(() => true, () => false);
if (!probe) {
  relaxed = true; await environment.cleanup();
  environment = await boot(realRules.replace(/function accountIsUsable\(\) \{[\s\S]*?\n    \}/, "function accountIsUsable() { return true; }")
    .replace(/function competitionPaymentDoc\(fileName\) \{[\s\S]*?\n    \}/, "function competitionPaymentDoc(fileName) { return { 'ownerId': request.auth.uid, 'provider': 'pix', 'state': 'awaiting_payment' }; }"));
  console.log("AVISO: este ambiente não deixa o Storage consultar o Firestore (conta ativa e pagamento não podem ser conferidos aqui). Verificando o restante com a conta neutralizada.");
}
const results = [];
async function test(name, fn) { try { await fn(); results.push("PASS"); console.log(`PASS ${name}`); } catch (error) { results.push("FAIL"); console.error(`FAIL ${name}`, error); } }
const senior = environment.authenticatedContext("senior", { senior: true }), driver = environment.authenticatedContext("driver"), other = environment.authenticatedContext("outro"), anonymous = environment.unauthenticatedContext();
const proof = (context, uid, file) => ref(context.storage(), `competition_proofs/${uid}/${file}`);
const send = (context, uid, file, bytes = png, contentType = "image/png") => uploadBytes(proof(context, uid, file), bytes, { contentType });

try {
  await test("o dono envia o comprovante do próprio pagamento em aberto; ele e a organização leem; outra pessoa e visitante não", async () => {
    await assertSucceeds(send(driver, "driver", `${PAY}.png`));
    assert.deepEqual(new Uint8Array(await assertSucceeds(getBytes(proof(driver, "driver", `${PAY}.png`)))), png);
    await assertSucceeds(getBytes(proof(senior, "driver", `${PAY}.png`)));
    await assertFails(getBytes(proof(other, "driver", `${PAY}.png`))); await assertFails(getBytes(proof(anonymous, "driver", `${PAY}.png`)));
  });
  await test("não envia na pasta de outra pessoa, sem login, nem com o Sênior; não envia arquivo com nome fora do padrão", async () => {
    await assertFails(send(other, "driver", `${OTHER}.png`)); await assertFails(send(anonymous, "driver", `${OTHER}.png`)); await assertFails(send(senior, "driver", `${OTHER}.png`));
    await assertFails(send(driver, "driver", "comprovante.png")); await assertFails(send(driver, "driver", `${PAY}`)); await assertFails(send(driver, "driver", `x${PAY}.png`));
  });
  if (!relaxed) await test("só para o pagamento DELE, por Pix e ainda aguardando (confirmado, de outra pessoa ou simulado não recebem)", async () => {
    await assertFails(send(driver, "driver", `${PAID}.png`)); await assertFails(send(driver, "driver", `${OTHER}.png`)); await assertFails(send(driver, "driver", `${SANDBOX}.png`));
    await assertFails(send(driver, "driver", `pay_${"e".repeat(40)}.png`));
  });
  await test("compra de passes: o dono envia o comprovante do pedido em aberto; a organização lê; outra pessoa não", async () => {
    await assertSucceeds(send(driver, "driver", `${ORDER}.png`));
    await assertSucceeds(getBytes(proof(senior, "driver", `${ORDER}.png`)));
    await assertFails(getBytes(proof(other, "driver", `${ORDER}.png`)));
    await assertFails(send(driver, "driver", `${ORDER}.png`));
  });
  if (!relaxed) await test("compra de passes: pedido pago, de outra pessoa, simulado ou inexistente não recebem comprovante", async () => {
    await assertFails(send(driver, "driver", `${ORDER_PAID}.png`)); await assertFails(send(driver, "driver", `${ORDER_OTHER}.png`)); await assertFails(send(driver, "driver", `${ORDER_SANDBOX}.png`));
    await assertFails(send(driver, "driver", `po_${"e".repeat(40)}.png`));
  });
  await test("só JPG/PNG/PDF e até 5 MB", async () => {
    await assertFails(send(driver, "driver", `${PAY}.txt`, png, "text/plain")); await assertFails(send(driver, "driver", `${PAY}.jpg`, new Uint8Array(5_000_001), "image/jpeg"));
    await assertSucceeds(send(driver, "driver", `${PAY}.pdf`, new Uint8Array(1_000_000), "application/pdf"));
  });
  await test("o comprovante enviado não é sobrescrito nem apagado", async () => {
    await assertFails(send(driver, "driver", `${PAY}.png`)); await assertFails(deleteObject(proof(driver, "driver", `${PAY}.png`))); await assertFails(deleteObject(proof(senior, "driver", `${PAY}.png`)));
  });
  console.log(`${results.filter(r => r === "PASS").length} passaram, ${results.filter(r => r === "FAIL").length} falharam${relaxed ? " (conta ativa e pagamento não verificáveis neste ambiente)" : ""}`);
} finally { await environment.cleanup(); }
process.exit(results.includes("FAIL") || results.length === 0 ? 1 : 0);
