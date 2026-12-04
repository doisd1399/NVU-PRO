// Diagnóstico: reproduz isoladamente as consultas de histórico da empresa (companyId/empresaId) contra as regras reais.
import fs from "node:fs";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDocs, query, setDoc, where } from "firebase/firestore";
if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Firestore Emulator required");
const env = await initializeTestEnvironment({ projectId: "demo-nvu-v36-4-staging", firestore: { rules: fs.readFileSync(process.env.RULES || "firestore.rules", "utf8") } });
const C = "dctransportes0001";
await env.withSecurityRulesDisabled(async ctx => {
  const db = ctx.firestore();
  for (const id of ["david", "solo"]) await setDoc(doc(db, "users", id), { status: "active" });
  await setDoc(doc(db, "frotas", C), { ownerId: "david", userId: "david" });
  await setDoc(doc(db, "company_access", C, "members", "david"), { userId: "david", companyId: C, roles: ["owner", "admin"], status: "active" });
  const N = Number(process.env.ROWS || 40);
  for (let i = 0; i < N; i++) await setDoc(doc(db, "historico_viagens", `t${i}`), { companyId: C, empresaId: C, driverId: i % 2 ? "solo" : "david", motoristaId: "x", valorCents: 100 });
});
const david = env.authenticatedContext("david").firestore();
for (const field of ["companyId", "empresaId"]) {
  try { const s = await getDocs(query(collection(david, "historico_viagens"), where(field, "==", C))); console.log(`OK   ${field} -> ${s.size} docs`); }
  catch (e) { console.log(`FAIL ${field} -> ${String(e.code || e.message).slice(0, 200)}`); }
}
await env.cleanup();
