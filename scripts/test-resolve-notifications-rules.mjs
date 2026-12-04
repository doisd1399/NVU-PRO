// P2 (Etapa 4), contra as regras reais no emulador: a consulta do proprio usuario e permitida e atualiza; a sem userId e negada.
import fs from "node:fs";
import assert from "node:assert/strict";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDocs, query, setDoc, updateDoc, where } from "firebase/firestore";
if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Firestore Emulator required");
const env = await initializeTestEnvironment({ projectId: "demo-nvu-v36-4-staging", firestore: { rules: fs.readFileSync("firestore.rules", "utf8") } });
await env.withSecurityRulesDisabled(async ctx => {
  const db = ctx.firestore();
  await setDoc(doc(db, "users", "adm"), { status: "active" });
  await setDoc(doc(db, "notifications", "n1"), { userId: "adm", companyId: "C", type: "RH_APPLICATION", metadata: { applicationId: "a1" }, read: false });
  await setDoc(doc(db, "notifications", "n2"), { userId: "outro", companyId: "C", type: "RH_APPLICATION", metadata: { applicationId: "a1" }, read: false });
});
const db = env.authenticatedContext("adm").firestore();
const col = collection(db, "notifications");
await assert.rejects(getDocs(query(col, where("type", "==", "RH_APPLICATION"), where("companyId", "==", "C"))), /permission|PERMISSION/i);
const own = await getDocs(query(col, where("userId", "==", "adm"), where("type", "==", "RH_APPLICATION"), where("companyId", "==", "C")));
assert.equal(own.size, 1);
await updateDoc(own.docs[0].ref, { read: true, lida: true, resolvedAtIso: "x" });
console.log("resolve-notifications-rules: PASS (consulta propria permitida e resolvida; consulta ampla negada)");
await env.cleanup();
