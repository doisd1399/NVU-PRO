// P3 (Etapa 4): leitura de assistantMemory inexistente nao e mais "permission-denied"; dados de terceiros seguem protegidos.
import fs from "node:fs";
import assert from "node:assert/strict";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc } from "firebase/firestore";
if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Firestore Emulator required");
const env = await initializeTestEnvironment({ projectId: "demo-nvu-v36-4-staging", firestore: { rules: fs.readFileSync("firestore.rules", "utf8") } });
await env.withSecurityRulesDisabled(async ctx => {
  await setDoc(doc(ctx.firestore(), "assistantMemory", "ana__escopo"), { accountId: "ana", scopeKey: "escopo", rev: 1 });
  await setDoc(doc(ctx.firestore(), "assistantMemory", "bia__escopo"), { accountId: "bia", scopeKey: "escopo", rev: 1 });
});
const ana = env.authenticatedContext("ana").firestore();
const anon = env.unauthenticatedContext().firestore();
const own = await assertSucceeds(getDoc(doc(ana, "assistantMemory", "ana__novo")));
assert.equal(own.exists(), false, "propria memoria inexistente: responde 'nao existe', sem erro");
assert.equal((await assertSucceeds(getDoc(doc(ana, "assistantMemory", "ana__escopo")))).exists(), true, "propria memoria existente le");
await assertFails(getDoc(doc(ana, "assistantMemory", "bia__escopo")));   // de outra pessoa, existente
await assertFails(getDoc(doc(ana, "assistantMemory", "bia__novo")));     // prefixo de outra pessoa, inexistente
await assertFails(getDoc(doc(anon, "assistantMemory", "ana__escopo")));  // sem login
await assertSucceeds(setDoc(doc(ana, "assistantMemory", "ana__novo"), { accountId: "ana", scopeKey: "novo", rev: 0 }));
await assertFails(setDoc(doc(ana, "assistantMemory", "bia__novo"), { accountId: "bia", scopeKey: "novo", rev: 0 }));
console.log("assistant-memory-rules: PASS (inexistente propria ok; terceiros e anonimo negados; escrita propria ok, de terceiros negada)");
await env.cleanup();
