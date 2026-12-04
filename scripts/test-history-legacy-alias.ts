// P1 (Etapa 4): admin NAO-proprietario no historico, contra as regras reais e o adaptador real.
// Antes: a fonte `empresaId` recebia permission-denied e o historico inteiro virava "parcial".
// Agora: o alias legado negado nao reprova a leitura, mas (a) segue visivel na cobertura e (b) falha real da fonte canonica reprova.
import assert from "node:assert/strict";
import fs from "node:fs";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, setDoc } from "firebase/firestore";
import { listenCanonicalTripsForScope } from "../src/application/trip/CanonicalTripRealtimeFirebaseAdapter";
import type { TripReadCoverage } from "../src/lib/tripReadCoverage";

const C = "dctransportes0001";
const env = await initializeTestEnvironment({ projectId: "demo-nvu-v36-4-staging", firestore: { rules: fs.readFileSync("firestore.rules", "utf8") } });
await env.withSecurityRulesDisabled(async ctx => {
  const db = ctx.firestore();
  for (const id of ["dono", "adm", "estranho"]) await setDoc(doc(db, "users", id), { status: "active" });
  await setDoc(doc(db, "frotas", C), { ownerId: "dono", userId: "dono" });
  await setDoc(doc(db, "company_access", C, "members", "adm"), { userId: "adm", companyId: C, roles: ["admin"], status: "active" });
  for (let i = 0; i < 6; i++) await setDoc(doc(db, "historico_viagens", `t${i}`), { companyId: C, empresaId: C, driverId: "dono", motoristaId: "dono", valorCents: 100 });
});
const run = (uid: string, ms = 6000) => new Promise<{ cov: TripReadCoverage; confirmed: boolean }>(resolve => {
  const firestore = env.authenticatedContext(uid).firestore() as never;
  let cov: TripReadCoverage | undefined; let confirmed = false;
  const stop = listenCanonicalTripsForScope({ companyId: C }, () => undefined, () => undefined,
    { firestore, getCurrentUser: () => ({ uid }), readProjection: "history" }, c => { confirmed = c; }, c => { cov = c; });
  setTimeout(() => { stop(); resolve({ cov: cov!, confirmed }); }, ms);
});

const adm = await run("adm");
console.log("adm", JSON.stringify({ status: adm.cov.status, exp: adm.cov.expectedSources, conf: adm.cov.confirmedSources, failed: adm.cov.failedSources, legacy: adm.cov.legacyAliasUnreadable, rows: adm.cov.physicalRows, sources: adm.cov.sources }));
assert.equal(adm.cov.failedSources, 0, "admin nao-proprietario: nenhuma fonte reprovada");
assert.equal(adm.cov.status, "complete", "cobertura fecha pela fonte canonica");
assert.equal(adm.cov.physicalRows, 6, "as 6 viagens chegam");
assert.equal(adm.confirmed, true);
const alias = adm.cov.sources.find(s => s.field === "empresaId");
if (alias?.status === "failed") assert.equal(adm.cov.legacyAliasUnreadable, 1, "alias negado fica registrado, nao some");

// Sem acesso nenhum: a fonte canonica tambem e negada -> tem que reprovar (nao pode virar "completo").
const outro = await run("estranho");
console.log("estranho", JSON.stringify({ status: outro.cov.status, failed: outro.cov.failedSources, rows: outro.cov.physicalRows }));
assert.notEqual(outro.cov.status, "complete");
assert.ok(outro.cov.failedSources >= 1);
assert.equal(outro.confirmed, false);
assert.equal(outro.cov.physicalRows, 0);
console.log("history-legacy-alias: PASS");
await env.cleanup();
