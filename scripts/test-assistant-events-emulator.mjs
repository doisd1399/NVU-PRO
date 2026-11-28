import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, query, where, limit } from "firebase/firestore";

// Diário do assistente no emulador: gravação idempotente dos acontecimentos (função de servidor real) + regras reais do Firestore
// para assistantEvents, assistantEventCoverage, assistantMemory e assistantSettings. Dados fictícios; não substitui a publicação nem o aparelho real.
const projectId = "demo-nvu-v36-4-staging";
assert.equal(process.env.GCLOUD_PROJECT, projectId);
assert.match(process.env.FIRESTORE_EMULATOR_HOST || "", /^127\.0\.0\.1:\d+$/);
const require = createRequire(new URL("../functions/package.json", import.meta.url));
const admin = require(process.cwd() + "/functions/lib/firebaseAdmin.js");
if (!admin.apps.length) admin.initializeApp({ projectId });
const journal = require(process.cwd() + "/functions/lib/assistantEvents.js");
const environment = await initializeTestEnvironment({ projectId, firestore: { rules: fs.readFileSync("firestore.rules", "utf8") } });
const db = admin.firestore();
const client = uid => environment.authenticatedContext(uid).firestore();
const results = [];
async function test(name, fn) { try { await fn(); results.push("PASS"); console.log(`PASS ${name}`); } catch (error) { results.push("FAIL"); console.error(`FAIL ${name}`, error); } }
const T = Date.UTC(2026, 10, 22, 10), H = 3_600_000;
const snap = data => ({ exists: data !== undefined, data: () => data });
const fire = (jobId, before, after) => journal.recordAssistantJournal.run({ before: snap(before), after: snap(after) }, { params: { jobId } });
const all = async () => (await db.collection("assistantEvents").get()).docs.map(d => d.data());

try {
  await environment.clearFirestore();
  const user = (id, extra = {}) => db.doc(`users/${id}`).set({ name: id, role: "driver", status: "active", ...extra });
  await db.doc("frotas/a").set({ ownerId: "owner-a", userId: "owner-a", companyName: "A", simulatorId: "gto", status: "active" });
  await db.doc("frotas/b").set({ ownerId: "owner-b", userId: "owner-b", companyName: "B", simulatorId: "gto", status: "active" });
  await user("owner-a", { role: "admin", companyId: "a" }); await user("owner-b", { role: "admin", companyId: "b" }); await user("drv-a1", { companyId: "a" }); await user("drv-a2", { companyId: "a" }); await user("stranger");

  await test("gatilho: trabalho novo concluído gera atribuição, início e conclusão com horário da ocorrência", async () => {
    const job = { companyId: "a", driverId: "drv-a1", status: "completed", contractName: "Frete Norte", assignedAt: T, startedAt: T + H, completedAt: T + 5 * H, dueAt: T + 8 * H, userId: "owner-a", totalDeliveries: 10 };
    await fire("w1", undefined, job);
    const rows = (await all()).filter(e => e.workId === "w1").sort((a, b) => a.at - b.at);
    assert.deepEqual(rows.map(e => e.type), ["work_assigned", "work_started", "work_completed"]); assert.deepEqual(rows.map(e => e.at), [T, T + H, T + 5 * H]);
    assert.ok(rows.every(e => e.companyId === "a" && e.driverId === "drv-a1" && typeof e.recordedAtMs === "number" && e.v === 1));
    assert.equal((await db.doc("assistantEventCoverage/a").get()).exists, true);
  });
  await test("gatilho repetido (entrega 'pelo menos uma vez') não duplica nem altera a cobertura", async () => {
    const before = (await db.doc("assistantEventCoverage/a").get()).data().sinceMs, count = (await all()).length;
    await new Promise(r => setTimeout(r, 15));
    const job = { companyId: "a", driverId: "drv-a1", status: "completed", contractName: "Frete Norte", assignedAt: T, startedAt: T + H, completedAt: T + 5 * H, dueAt: T + 8 * H, userId: "owner-a", totalDeliveries: 10 };
    await fire("w1", undefined, job); await fire("w1", undefined, job);
    assert.equal((await all()).length, count); assert.equal((await db.doc("assistantEventCoverage/a").get()).data().sinceMs, before);
  });
  await test("mudança de prazo vira acontecimento único por novo prazo; apagar o trabalho não gera nada", async () => {
    const before = { companyId: "a", driverId: "drv-a2", status: "active", startedAt: T, assignedAt: T - H, dueAt: T + 10 * H, contractName: "Sul" };
    await fire("w2", undefined, before);
    const after = { ...before, dueAt: T + 14 * H }; await fire("w2", before, after); await fire("w2", before, after);
    const due = (await all()).filter(e => e.workId === "w2" && e.type === "work_due_changed"); assert.equal(due.length >= 1, true);
    assert.equal(new Set(due.map(e => e.id)).size, due.length); assert.ok(due.every(e => e.toDueMs === T + 14 * H));
    const n = (await all()).length; await fire("w2", after, undefined); assert.equal((await all()).length, n);
  });
  await test("recusa do próprio motorista e cancelamento da empresa são tipos distintos", async () => {
    await fire("w3", undefined, { companyId: "a", driverId: "drv-a1", status: "cancelled", assignedAt: T, cancelledAt: T + 1000, cancelledBy: "drv-a1", contractName: "X" });
    await fire("w4", undefined, { companyId: "a", driverId: "drv-a1", status: "cancelled", assignedAt: T, cancelledAt: T + 1000, cancelledBy: "owner-a", contractName: "Y" });
    const rows = await all();
    assert.ok(rows.some(e => e.workId === "w3" && e.type === "work_declined")); assert.ok(rows.some(e => e.workId === "w4" && e.type === "work_cancelled"));
  });
  await test("sem empresa o acontecimento não é gravado (nada vaza para fora de uma empresa)", async () => {
    const n = (await all()).length; await fire("w5", undefined, { driverId: "drv-a1", status: "active", startedAt: T, contractName: "Sem empresa" }); assert.equal((await all()).length, n);
  });

  const ev = async id => { const d = db.collection("assistantEvents").where("workId", "==", id).limit(1); return (await d.get()).docs[0]; };
  await test("regras de assistantEvents: gestor da empresa e o próprio motorista leem; outro motorista, outra empresa e estranho não; ninguém grava", async () => {
    const d = await ev("w1"), path = `assistantEvents/${d.id}`;
    await assertSucceeds(getDoc(doc(client("owner-a"), path))); await assertSucceeds(getDoc(doc(client("drv-a1"), path)));
    await assertFails(getDoc(doc(client("drv-a2"), path))); await assertFails(getDoc(doc(client("owner-b"), path))); await assertFails(getDoc(doc(client("stranger"), path)));
    await assertFails(getDoc(doc(environment.unauthenticatedContext().firestore(), path)));
    await assertSucceeds(getDocs(query(collection(client("drv-a1"), "assistantEvents"), where("driverId", "==", "drv-a1"), limit(10))));
    await assertSucceeds(getDocs(query(collection(client("owner-a"), "assistantEvents"), where("companyId", "==", "a"), limit(10))));
    await assertFails(getDocs(query(collection(client("drv-a2"), "assistantEvents"), where("companyId", "==", "a"), limit(10))));
    for (const uid of ["owner-a", "drv-a1", "stranger"]) { await assertFails(setDoc(doc(client(uid), "assistantEvents/forjado"), { companyId: "a", driverId: uid })); await assertFails(updateDoc(doc(client(uid), path), { type: "work_started" })); await assertFails(deleteDoc(doc(client(uid), path))); }
  });
  await test("regras de assistantEventCoverage: leitura autenticada, escrita só do servidor", async () => {
    await assertSucceeds(getDoc(doc(client("owner-a"), "assistantEventCoverage/a"))); await assertFails(getDoc(doc(environment.unauthenticatedContext().firestore(), "assistantEventCoverage/a")));
    await assertFails(setDoc(doc(client("owner-a"), "assistantEventCoverage/a"), { sinceMs: 1 })); await assertFails(updateDoc(doc(client("owner-a"), "assistantEventCoverage/a"), { sinceMs: 1 })); await assertFails(deleteDoc(doc(client("owner-a"), "assistantEventCoverage/a")));
  });
  await test("regras de assistantMemory: cada pessoa lê e grava só a sua; chaves e tamanho controlados; sem listar nem apagar", async () => {
    const mine = { accountId: "drv-a1", scopeKey: "drv-a1|driver|a|gto", rev: 1, updatedAtMs: T, referenceAt: T, presented: { x: T }, audio: {}, registry: {}, snoozed: {}, progressSnooze: {}, nudges: {} };
    const path = "assistantMemory/drv-a1__abc123";
    await assertSucceeds(setDoc(doc(client("drv-a1"), path), mine));
    await assertSucceeds(updateDoc(doc(client("drv-a1"), path), { rev: 2, referenceAt: T + 1 }));
    assert.equal((await db.doc(path).get()).data().rev, 2);
    await assertSucceeds(getDoc(doc(client("drv-a1"), path)));
    await assertFails(getDoc(doc(client("drv-a2"), path))); await assertFails(getDoc(doc(client("owner-a"), path)));
    await assertFails(setDoc(doc(client("drv-a2"), "assistantMemory/drv-a1__outro"), { ...mine })); // id de outra pessoa
    await assertFails(setDoc(doc(client("drv-a2"), "assistantMemory/drv-a2__x"), { ...mine, accountId: "drv-a1" })); // accountId de outra pessoa
    await assertFails(setDoc(doc(client("drv-a1"), "assistantMemory/drv-a1__intruso"), { ...mine, role: "senior" })); // campo fora da lista
    await assertFails(setDoc(doc(client("drv-a1"), "assistantMemory/drv-a1__longa"), { ...mine, scopeKey: "x".repeat(401) }));
    await assertFails(setDoc(doc(client("drv-a1"), "assistantMemory/drv-a1__rev"), { ...mine, rev: "1" }));
    await assertFails(updateDoc(doc(client("drv-a2"), path), { rev: 3 }));
    await assertFails(updateDoc(doc(client("drv-a1"), path), { accountId: "drv-a2" }));
    await assertFails(deleteDoc(doc(client("drv-a1"), path)));
    await assertFails(getDocs(collection(client("drv-a1"), "assistantMemory")));
    await assertFails(setDoc(doc(environment.unauthenticatedContext().firestore(), "assistantMemory/x__y"), mine));
  });
  await test("regras de assistantSettings: cada pessoa lê e grava só as suas preferências; valores controlados; sem listar nem apagar", async () => {
    const settings = { enabled: true, voice: "female", volume: 0.65, mode: "complete", context: true, assistant: "query", categories: { deadline: true }, maxVolume: 1, quietHours: { enabled: false, from: 1320, to: 420 }, respectPhone: true, hourlyLimit: 12, categoryVolume: { deadline: 1 } };
    const mine = { v: 1, updatedAtMs: T, settings };
    const path = "assistantSettings/drv-a1";
    await assertSucceeds(setDoc(doc(client("drv-a1"), path), mine));
    await assertSucceeds(setDoc(doc(client("drv-a1"), path), { ...mine, updatedAtMs: T + 5, settings: { ...settings, volume: 0.4, assistant: "interactive" } }));
    assert.equal((await db.doc(path).get()).data().settings.volume, 0.4);
    await assertSucceeds(getDoc(doc(client("drv-a1"), path)));
    await assertFails(getDoc(doc(client("drv-a2"), path))); await assertFails(getDoc(doc(client("owner-a"), path)));
    await assertFails(setDoc(doc(client("drv-a2"), path), mine));                                              // documento de outra pessoa
    await assertFails(setDoc(doc(client("drv-a1"), "assistantSettings/drv-a2"), mine));
    await assertFails(setDoc(doc(client("drv-a1"), path), { ...mine, role: "senior" }));                        // campo fora da lista
    await assertFails(setDoc(doc(client("drv-a1"), path), { ...mine, settings: { ...settings, isSenior: true } })); // configuração fora da lista
    await assertFails(setDoc(doc(client("drv-a1"), path), { ...mine, settings: { ...settings, volume: 1.5 } }));  // volume fora de 0–1
    await assertFails(setDoc(doc(client("drv-a1"), path), { ...mine, settings: { ...settings, assistant: "outro" } }));
    await assertFails(setDoc(doc(client("drv-a1"), path), { ...mine, settings: { ...settings, voice: "robo" } }));
    await assertFails(setDoc(doc(client("drv-a1"), path), { ...mine, updatedAtMs: "agora" }));
    await assertFails(setDoc(doc(client("drv-a1"), path), { ...mine, v: 2 }));
    await assertFails(deleteDoc(doc(client("drv-a1"), path)));
    await assertFails(getDocs(collection(client("drv-a1"), "assistantSettings")));
    await assertFails(setDoc(doc(environment.unauthenticatedContext().firestore(), "assistantSettings/x"), mine));
  });
} catch (error) { results.push("FAIL"); console.error(error); }
await environment.cleanup();
console.log(`${results.filter(r => r === "PASS").length} passaram, ${results.filter(r => r === "FAIL").length} falharam`);
process.exit(results.includes("FAIL") || results.length === 0 ? 1 : 0);
