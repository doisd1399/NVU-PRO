// Competições — regras REAIS do Firestore no emulador: quem lê o quê (participante, convidado, evento publicado, rascunho, passes, carteira) e que NINGUÉM escreve pelo app.
// Precisa do emulador do Firestore (npm run verify:competitions-rules). NÃO roda sem ele.
import assert from "node:assert/strict";
import fs from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, query, setDoc, updateDoc, where, limit } from "firebase/firestore";

const projectId = "demo-nvu-v36-4-staging";
assert.equal(process.env.GCLOUD_PROJECT, projectId);
assert.match(process.env.FIRESTORE_EMULATOR_HOST || "", /^127\.0\.0\.1:\d+$/);
const environment = await initializeTestEnvironment({ projectId, firestore: { rules: fs.readFileSync("firestore.rules", "utf8") } });
const as = (uid, token = {}) => environment.authenticatedContext(uid, token).firestore();
const results = [];
async function test(name, fn) { try { await fn(); results.push("PASS"); console.log(`PASS ${name}`); } catch (error) { results.push("FAIL"); console.error(`FAIL ${name}`, error); } }
const VISIBLE = ["invited", "confirmed", "live", "preliminary", "review", "completed"];

await environment.clearFirestore();
await environment.withSecurityRulesDisabled(async context => {
  const db = context.firestore();
  await setDoc(doc(db, "users/org"), { name: "Organização", status: "active", role: "senior" });
  const base = { kind: "challenge", status: "invited", participantIds: ["u1", "u2"], invitedIds: ["u9"], simulatorId: "sim1", modality: "duel", endsAtMs: 1, startsAtMs: 1 };
  await setDoc(doc(db, "competitions/c1"), base);
  await setDoc(doc(db, "competitions/ev1"), { ...base, kind: "event", modality: "event", participantIds: ["u5"], invitedIds: [] });
  await setDoc(doc(db, "competitions/evd"), { ...base, kind: "event", modality: "event", status: "draft", participantIds: [], invitedIds: [] });
  await setDoc(doc(db, "competition_progress/c1"), { participantIds: ["u1", "u2"], kind: "challenge", members: {} });
  await setDoc(doc(db, "competition_progress/ev1"), { participantIds: ["u5"], kind: "event", members: {} });
  await setDoc(doc(db, "competition_passes/p1"), { ownerId: "u1", state: "available" });
  await setDoc(doc(db, "competition_pass_orders/o1"), { ownerId: "u1", status: "pending" });
  await setDoc(doc(db, "competition_refund_requests/r1"), { ownerId: "u1" });
  await setDoc(doc(db, "competition_wallet_entries/w1"), { userId: "u1", amountCents: 1000, state: "available" });
  await setDoc(doc(db, "competition_payouts/pay1"), { userId: "u1", amountCents: 1000 });
  await setDoc(doc(db, "competition_settings/global"), { passPriceCents: 1500 });
  await setDoc(doc(db, "competition_settings/pix_receiver"), { type: "cnpj", key: "12345678000199", holder: "NVU", city: "BRASIL" });
  await setDoc(doc(db, "competition_payments/pm1"), { ownerId: "u1", state: "confirmed", amountCents: 1000, proof: { storagePath: "competition_proofs/u1/pm1.jpg", sha256: "a" } });
  await setDoc(doc(db, "competition_ledger/ld1"), { competitionId: "c1", userId: "u1", type: "hold", amountCents: 1000 });
  await setDoc(doc(db, "competition_ledger/ld2"), { competitionId: "c1", userId: "nvu", type: "fee", amountCents: 300 });
  await setDoc(doc(db, "competition_audit/au1"), { type: "money_settings", by: "org" });
  await setDoc(doc(db, "competition_money_pairs/u1__u2"), { entries: [{ atMs: 1, competitionId: "c1" }] });
  await setDoc(doc(db, "competition_settings/money"), { enabled: true, pilotUids: ["u1"] });
  await setDoc(doc(db, "competition_profiles/driver_u1"), { favorites: [] });
  await setDoc(doc(db, "competition_trip_ledger/l1"), { competitionId: "c1" });
  await setDoc(doc(db, "competition_stats_ledger/s1"), { competitionId: "c1" });
  await setDoc(doc(db, "competition_invite_quota/u1"), { entries: [{ atMs: 1, count: 3 }] });
});

try {
  await test("competição: participante e convidado por proposta leem; quem não participa não lê; evento publicado é público; rascunho só a organização", async () => {
    await assertSucceeds(getDoc(doc(as("u1"), "competitions/c1"))); await assertSucceeds(getDoc(doc(as("u9"), "competitions/c1")));
    await assertFails(getDoc(doc(as("u3"), "competitions/c1"))); await assertFails(getDoc(doc(environment.unauthenticatedContext().firestore(), "competitions/c1")));
    await assertSucceeds(getDoc(doc(as("u3"), "competitions/ev1"))); await assertFails(getDoc(doc(as("u3"), "competitions/evd")));
    await assertSucceeds(getDoc(doc(as("org", { senior: true }), "competitions/evd"))); await assertSucceeds(getDoc(doc(as("org", { senior: true }), "competitions/c1")));
  });
  await test("listas filtradas: só as próprias consultas passam; consulta ampla é negada", async () => {
    await assertSucceeds(getDocs(query(collection(as("u1"), "competitions"), where("participantIds", "array-contains", "u1"), where("status", "in", VISIBLE), limit(20))));
    await assertFails(getDocs(query(collection(as("u3"), "competitions"), where("participantIds", "array-contains", "u1"), limit(20))));
    await assertFails(getDocs(query(collection(as("u3"), "competitions"), limit(20))));
    await assertSucceeds(getDocs(query(collection(as("u3"), "competitions"), where("kind", "==", "event"), where("status", "in", VISIBLE), limit(20))));
    await assertFails(getDocs(query(collection(as("u3"), "competitions"), where("kind", "==", "event"), limit(20))));
    await assertSucceeds(getDocs(query(collection(as("u1"), "competition_passes"), where("ownerId", "==", "u1"), limit(20)))); await assertFails(getDocs(query(collection(as("u3"), "competition_passes"), where("ownerId", "==", "u1"), limit(20))));
    await assertSucceeds(getDocs(query(collection(as("u1"), "competition_wallet_entries"), where("userId", "==", "u1"), limit(20)))); await assertFails(getDocs(query(collection(as("u3"), "competition_wallet_entries"), where("userId", "==", "u1"), limit(20))));
  });
  await test("dados privados: progresso só dos participantes; passes, pedidos, reembolsos, carteira e pagamentos só do dono (e da organização)", async () => {
    await assertSucceeds(getDoc(doc(as("u1"), "competition_progress/c1"))); await assertFails(getDoc(doc(as("u3"), "competition_progress/c1")));
    await assertSucceeds(getDoc(doc(as("u3"), "competition_progress/ev1"))); await assertFails(getDoc(doc(environment.unauthenticatedContext().firestore(), "competition_progress/ev1")));
    for (const path of ["competition_passes/p1", "competition_pass_orders/o1", "competition_refund_requests/r1", "competition_wallet_entries/w1", "competition_payouts/pay1"]) {
      await assertSucceeds(getDoc(doc(as("u1"), path))); await assertFails(getDoc(doc(as("u3"), path))); await assertSucceeds(getDoc(doc(as("org", { senior: true }), path)));
    }
    for (const path of ["competition_trip_ledger/l1", "competition_stats_ledger/s1", "competition_invite_quota/u1"]) { await assertFails(getDoc(doc(as("u1"), path))); await assertFails(getDoc(doc(as("org", { senior: true }), path))); }
  });
  await test("dinheiro da Arena: pagamentos e lançamentos só do dono e da organização; auditoria só da organização; pares e parâmetros do dinheiro nunca pelo app", async () => {
    for (const path of ["competition_payments/pm1", "competition_ledger/ld1"]) { await assertSucceeds(getDoc(doc(as("u1"), path))); await assertFails(getDoc(doc(as("u3"), path))); await assertSucceeds(getDoc(doc(as("org", { senior: true }), path))); }
    await assertFails(getDoc(doc(as("u1"), "competition_ledger/ld2"))); await assertSucceeds(getDoc(doc(as("org", { senior: true }), "competition_ledger/ld2")));
    await assertSucceeds(getDocs(query(collection(as("u1"), "competition_payments"), where("ownerId", "==", "u1"), limit(20)))); await assertFails(getDocs(query(collection(as("u3"), "competition_payments"), where("ownerId", "==", "u1"), limit(20))));
    await assertSucceeds(getDocs(query(collection(as("u1"), "competition_ledger"), where("userId", "==", "u1"), limit(20)))); await assertFails(getDocs(collection(as("u3"), "competition_ledger")));
    await assertSucceeds(getDoc(doc(as("org", { senior: true }), "competition_audit/au1"))); await assertFails(getDoc(doc(as("u1"), "competition_audit/au1")));
    await assertFails(getDoc(doc(as("u1"), "competition_money_pairs/u1__u2"))); await assertFails(getDoc(doc(as("org", { senior: true }), "competition_money_pairs/u1__u2")));
    await assertSucceeds(getDoc(doc(as("org", { senior: true }), "competition_settings/money"))); await assertFails(getDoc(doc(as("u1"), "competition_settings/money"))); await assertFails(getDoc(doc(as("u3"), "competition_settings/money")));
  });
  await test("configurações e perfil competitivo: leitura autenticada de um documento; sem listagem; sem login nada", async () => {
    await assertSucceeds(getDoc(doc(as("u3"), "competition_settings/global"))); await assertSucceeds(getDoc(doc(as("u3"), "competition_profiles/driver_u1")));
    await assertFails(getDoc(doc(environment.unauthenticatedContext().firestore(), "competition_settings/global")));
    await assertFails(getDocs(collection(as("u3"), "competition_settings"))); await assertFails(getDocs(collection(as("u3"), "competition_profiles")));
  });
  await test("conta Pix da NVU: só a organização lê; motorista, dono de empresa e visitante não", async () => {
    await assertSucceeds(getDoc(doc(as("org", { senior: true }), "competition_settings/pix_receiver")));
    await assertFails(getDoc(doc(as("u3"), "competition_settings/pix_receiver"))); await assertFails(getDoc(doc(as("u1"), "competition_settings/pix_receiver")));
    await assertFails(getDoc(doc(environment.unauthenticatedContext().firestore(), "competition_settings/pix_receiver")));
    await assertFails(setDoc(doc(as("org", { senior: true }), "competition_settings/pix_receiver"), { key: "outra" }));
  });
  await test("NINGUÉM escreve pelo app (nem participante, nem dono, nem a organização): tudo passa pelo servidor", async () => {
    const writes = [["competitions/c1", { status: "live" }], ["competition_progress/c1", { members: { u1: { valid: 99 } } }], ["competition_passes/p1", { state: "used" }], ["competition_pass_orders/o1", { status: "paid" }],
      ["competition_wallet_entries/w1", { amountCents: 999999 }], ["competition_payouts/pay1", { state: "paid" }], ["competition_settings/global", { passPriceCents: 1 }], ["competition_profiles/driver_u1", { stats: { wins: 99 } }], ["competition_invite_quota/u1", { entries: [] }],
      ["competition_payments/pm1", { state: "confirmed", amountCents: 1 }], ["competition_ledger/ld1", { amountCents: 999999 }], ["competition_audit/au1", { by: "x" }], ["competition_money_pairs/u1__u2", { entries: [] }], ["competition_settings/money", { enabled: false }]];
    for (const [path, patch] of writes) for (const db of [as("u1"), as("org", { senior: true })]) { await assertFails(updateDoc(doc(db, path), patch)); await assertFails(setDoc(doc(db, `${path}_novo`), patch)); }
  });
  console.log(`${results.filter(r => r === "PASS").length} passaram, ${results.filter(r => r === "FAIL").length} falharam`);
} finally { await environment.cleanup(); }
process.exit(results.includes("FAIL") || results.length === 0 ? 1 : 0);
