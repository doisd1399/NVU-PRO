// B137: a escuta do alias legado `empresaId` so abre quando as contagens no servidor nao provam que ela repete `companyId`.
// Regras e adaptador reais no emulador. Nenhuma viagem pode sumir: um documento so com `empresaId` obriga a abrir a escuta.
import assert from "node:assert/strict";
import fs from "node:fs";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, setDoc } from "firebase/firestore";
import { listenCanonicalTripsForScope } from "../src/application/trip/CanonicalTripRealtimeFirebaseAdapter";
import type { TripReadCoverage } from "../src/lib/tripReadCoverage";

const SAME = "aliasproofsame01";
const LEGACY = "aliasproofold001";
const env = await initializeTestEnvironment({ projectId: "demo-nvu-v36-4-staging", firestore: { rules: fs.readFileSync("firestore.rules", "utf8") } });
await env.withSecurityRulesDisabled(async ctx => {
  const db = ctx.firestore();
  for (const id of ["dono", "dono2", "estranho", "senior"]) await setDoc(doc(db, "users", id), { status: "active" });
  await setDoc(doc(db, "frotas", SAME), { ownerId: "dono", userId: "dono" });
  await setDoc(doc(db, "frotas", LEGACY), { ownerId: "dono2", userId: "dono2" });
  for (let i = 0; i < 8; i++) await setDoc(doc(db, "historico_viagens", `s${i}`), { companyId: SAME, empresaId: SAME, driverId: "dono", motoristaId: "dono", valorCents: 100 });
  for (let i = 0; i < 5; i++) await setDoc(doc(db, "historico_viagens", `o${i}`), { companyId: LEGACY, empresaId: LEGACY, driverId: "dono2", motoristaId: "dono2", valorCents: 100 });
  // Documento antigo: so o alias legado aponta a empresa.
  await setDoc(doc(db, "historico_viagens", "o-legacy-only"), { empresaId: LEGACY, driverId: "dono2", motoristaId: "dono2", valorCents: 100 });
});
const run = (uid: string, companyId: string, token?: Record<string, unknown>, ms = 5000) => new Promise<{ cov: TripReadCoverage; confirmed: boolean; rows: number }>(resolve => {
  const firestore = env.authenticatedContext(uid, token).firestore() as never;
  let cov: TripReadCoverage | undefined; let confirmed = false; let rows = 0;
  const stop = listenCanonicalTripsForScope({ companyId }, (trips) => { rows = trips.length; }, () => undefined,
    { firestore, getCurrentUser: () => ({ uid }), readProjection: "history" }, c => { confirmed = c; }, c => { cov = c; });
  setTimeout(() => { stop(); resolve({ cov: cov!, confirmed, rows }); }, ms);
});
const alias = (cov: TripReadCoverage) => cov.sources.find(s => s.field === "empresaId")!;

// As regras so deixam LISTAR pelo alias quem e do Painel Senior (os demais recebem permission-denied, como antes).
const SENIOR = { senior: true };
// 1. Todos os documentos tem os dois campos: o alias fica coberto, sem escuta, e a leitura fecha completa.
const same = await run("senior", SAME, SENIOR);
console.log("same", JSON.stringify({ status: same.cov.status, exp: same.cov.expectedSources, covered: same.cov.legacyAliasCovered, rows: same.cov.physicalRows, alias: alias(same.cov) }));
assert.equal(same.cov.status, "complete");
assert.equal(same.confirmed, true);
assert.equal(same.cov.legacyAliasCovered, 1, "alias coberto fica registrado na cobertura");
assert.equal(alias(same.cov).coveredBy, "companyId");
assert.equal(alias(same.cov).rows, 0, "a escuta do alias nao foi aberta (nenhuma linha por ela)");
assert.equal(same.cov.physicalRows, 8);
assert.equal(same.rows, 8);

// 2. Existe documento so com o alias: as contagens diferem, a escuta abre e a viagem antiga aparece.
const legacy = await run("senior", LEGACY, SENIOR);
console.log("legacy", JSON.stringify({ status: legacy.cov.status, covered: legacy.cov.legacyAliasCovered, rows: legacy.cov.physicalRows, alias: alias(legacy.cov) }));
assert.equal(legacy.cov.status, "complete");
assert.equal(legacy.cov.legacyAliasCovered, undefined);
assert.equal(alias(legacy.cov).coveredBy, undefined);
assert.equal(alias(legacy.cov).rows, 6, "a escuta do alias trouxe as 6 viagens, incluindo a antiga");
assert.equal(legacy.cov.physicalRows, 6, "nenhuma viagem some");

// 3. Dono sem token senior: a contagem do alias e negada -> mesmo caminho de antes (legacyAliasUnreadable), sem escuta.
const owner = await run("dono", SAME);
console.log("owner", JSON.stringify({ status: owner.cov.status, unreadable: owner.cov.legacyAliasUnreadable, covered: owner.cov.legacyAliasCovered, rows: owner.cov.physicalRows, alias: alias(owner.cov) }));
assert.equal(owner.cov.status, "complete");
assert.equal(owner.cov.legacyAliasUnreadable, 1);
assert.equal(owner.cov.legacyAliasCovered, undefined);
assert.equal(alias(owner.cov).rows, 0, "nenhuma escuta do alias aberta so para ser negada");
assert.equal(owner.cov.physicalRows, 8);

// 4. Sem acesso: nada e dado como completo nem coberto.
const outro = await run("estranho", SAME);
console.log("estranho", JSON.stringify({ status: outro.cov.status, failed: outro.cov.failedSources, covered: outro.cov.legacyAliasCovered, rows: outro.cov.physicalRows }));
assert.notEqual(outro.cov.status, "complete");
assert.equal(outro.confirmed, false);
assert.equal(outro.cov.legacyAliasCovered, undefined);
assert.equal(outro.cov.physicalRows, 0);
console.log("history-legacy-alias-proof: PASS");
await env.cleanup();
process.exit(0);
