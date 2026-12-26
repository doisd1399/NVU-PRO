// B152: no histórico do motorista, as escutas dos apelidos motoristaId, userId e criadoPor só abrem quando as contagens
// no servidor não provam que elas repetem a escuta do driverId. Regras e adaptador reais no emulador.
// Nenhuma viagem pode sumir: um documento que só o apelido aponta obriga a abrir a escuta daquele apelido.
import assert from "node:assert/strict";
import fs from "node:fs";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, setDoc } from "firebase/firestore";
import { listenCanonicalTripsForScope, planDriverHistoryReads } from "../src/application/trip/CanonicalTripRealtimeFirebaseAdapter";
import type { TripReadCoverage } from "../src/lib/tripReadCoverage";

// Armazenamento do aparelho (o campo aprendido da B169 fica aqui entre as aberturas).
const memory = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
  getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => { memory.set(k, String(v)); },
  removeItem: (k: string) => { memory.delete(k); }, clear: () => memory.clear(), key: () => null, get length() { return memory.size; },
} });

// 0. B169, decisão pura com os números do aparelho (motorista da exportação de 25/12 23:10): driverId 261 contido em
// motoristaId = criadoPor = 367; userId vazio. Primeira abertura: 2 escutas (261 + 367) em vez de 3 (995); a próxima começa
// pelo motoristaId e lê uma só (367).
{
  const single = { driverId: 261, motoristaId: 367, criadoPor: 367, userId: 0 };
  const pair = { "driverId|motoristaId": 261, "criadoPor|driverId": 261, "driverId|userId": 0, "criadoPor|motoristaId": 367, "motoristaId|userId": 0, "criadoPor|userId": 0 };
  const fields = ["driverId", "motoristaId", "userId", "criadoPor"] as const;
  const first = planDriverHistoryReads("driverId", fields, single, pair);
  assert.deepEqual(first.listened, ["driverId", "motoristaId"]);
  assert.equal(first.coveredBy.get("criadoPor"), "motoristaId");
  assert.equal(first.coveredBy.get("userId"), "driverId");
  assert.equal(first.nextBase, "motoristaId");
  const next = planDriverHistoryReads("motoristaId", fields, single, pair);
  assert.deepEqual(next.listened, ["motoristaId"]);
  assert.equal(next.coveredBy.get("driverId"), "motoristaId");
  assert.equal(next.nextBase, "motoristaId");
  // Um campo com viagem que nenhum outro tem continua escutado (nada some).
  const odd = planDriverHistoryReads("motoristaId", fields, { ...single, driverId: 262 }, { ...pair, "driverId|motoristaId": 261 });
  assert.deepEqual(odd.listened, ["motoristaId", "driverId"]);
  console.log("plano puro", first.listened.join("+"), "->", next.listened.join("+"));
}

const env = await initializeTestEnvironment({ projectId: "demo-nvu-v36-4-staging", firestore: { rules: fs.readFileSync("firestore.rules", "utf8") } });
await env.withSecurityRulesDisabled(async ctx => {
  const db = ctx.firestore();
  for (const id of ["mot1", "mot2", "mot3", "mot4"]) await setDoc(doc(db, "users", id), { status: "active" });
  // mot1: todas as viagens com os campos que o servidor grava juntos (driverId, motoristaId, criadoPor, userId).
  for (let i = 0; i < 9; i++) await setDoc(doc(db, "historico_viagens", `m1-${i}`), { driverId: "mot1", motoristaId: "mot1", criadoPor: "mot1", userId: "mot1", valorCents: 100 });
  // mot2: igual, mais uma viagem antiga que só tem motoristaId.
  for (let i = 0; i < 4; i++) await setDoc(doc(db, "historico_viagens", `m2-${i}`), { driverId: "mot2", motoristaId: "mot2", criadoPor: "mot2", valorCents: 100 });
  await setDoc(doc(db, "historico_viagens", "m2-old"), { motoristaId: "mot2", valorCents: 100 });
  // mot3: viagens gravadas sem userId (o apelido não aponta nada) e uma criada por mot3 para outro motorista.
  for (let i = 0; i < 3; i++) await setDoc(doc(db, "historico_viagens", `m3-${i}`), { driverId: "mot3", motoristaId: "mot3", criadoPor: "mot3", valorCents: 100 });
  // mot4: como no aparelho, 3 viagens com todos os campos e 2 antigas só com motoristaId e criadoPor (sem driverId).
  for (let i = 0; i < 3; i++) await setDoc(doc(db, "historico_viagens", `m4-${i}`), { driverId: "mot4", motoristaId: "mot4", criadoPor: "mot4", valorCents: 100 });
  for (let i = 0; i < 2; i++) await setDoc(doc(db, "historico_viagens", `m4-old${i}`), { motoristaId: "mot4", criadoPor: "mot4", valorCents: 100 });
});
const run = (uid: string, ms = 5000) => new Promise<{ cov: TripReadCoverage; confirmed: boolean; rows: number }>(resolve => {
  const firestore = env.authenticatedContext(uid).firestore() as never;
  let cov: TripReadCoverage | undefined; let confirmed = false; let rows = 0;
  const stop = listenCanonicalTripsForScope({ driverId: uid }, (trips) => { rows = trips.length; }, () => undefined,
    { firestore, getCurrentUser: () => ({ uid }), readProjection: "history" }, c => { confirmed = c; }, c => { cov = c; });
  setTimeout(() => { stop(); resolve({ cov: cov!, confirmed, rows }); }, ms);
});
const src = (cov: TripReadCoverage, field: string) => cov.sources.find(s => s.field === field)!;
const brief = (cov: TripReadCoverage) => cov.sources.map(s => `${s.field}:${s.status}:${s.rows}${s.coveredBy ? `>${s.coveredBy}` : ""}`).join(" ");

// 1. Todos os documentos têm os quatro campos: os três apelidos ficam cobertos, só a escuta do driverId é lida.
const one = await run("mot1");
console.log("mot1", one.cov.status, brief(one.cov), "cobertos", one.cov.legacyAliasCovered);
assert.equal(one.cov.status, "complete");
assert.equal(one.confirmed, true);
assert.equal(one.cov.legacyAliasCovered, 3);
for (const field of ["motoristaId", "userId", "criadoPor"]) {
  assert.equal(src(one.cov, field).coveredBy, "driverId", `${field} coberto pelo driverId`);
  assert.equal(src(one.cov, field).rows, 0, `${field}: nenhuma escuta aberta`);
}
assert.equal(src(one.cov, "driverId").rows, 9);
assert.equal(one.rows, 9);

// 2. Uma viagem antiga só com motoristaId: as contagens diferem, a escuta do motoristaId abre e a viagem aparece.
const two = await run("mot2");
console.log("mot2", two.cov.status, brief(two.cov), "cobertos", two.cov.legacyAliasCovered);
assert.equal(two.cov.status, "complete");
assert.equal(src(two.cov, "motoristaId").coveredBy, undefined);
assert.equal(src(two.cov, "motoristaId").rows, 5, "a escuta do motoristaId trouxe as 5 viagens, incluindo a antiga");
assert.equal(src(two.cov, "criadoPor").coveredBy, "driverId");
assert.equal(two.cov.physicalRows, 5, "nenhuma viagem some");
assert.equal(two.rows, 5);

// 3. Apelido vazio (ninguém gravou userId): 0 == 0, coberto, e a leitura fecha completa com as 3 viagens.
const three = await run("mot3");
console.log("mot3", three.cov.status, brief(three.cov), "cobertos", three.cov.legacyAliasCovered);
assert.equal(three.cov.status, "complete");
assert.equal(src(three.cov, "userId").coveredBy, "driverId");
assert.equal(three.rows, 3);

// 3b. B169, caso do aparelho: na 1ª abertura driverId e motoristaId abrem, criadoPor fica coberto pelo motoristaId;
// na 2ª, a escuta do motoristaId (que contém as outras) abre sozinha e as 5 viagens aparecem.
const fourA = await run("mot4");
console.log("mot4 1a", fourA.cov.status, brief(fourA.cov), "cobertos", fourA.cov.legacyAliasCovered);
assert.equal(fourA.cov.status, "complete");
assert.equal(src(fourA.cov, "driverId").rows, 3);
assert.equal(src(fourA.cov, "motoristaId").rows, 5);
assert.equal(src(fourA.cov, "criadoPor").coveredBy, "motoristaId");
assert.equal(src(fourA.cov, "userId").coveredBy, "driverId");
assert.equal(fourA.rows, 5);
const fourB = await run("mot4");
console.log("mot4 2a", fourB.cov.status, brief(fourB.cov), "cobertos", fourB.cov.legacyAliasCovered);
assert.equal(fourB.cov.status, "complete");
assert.equal(fourB.confirmed, true);
assert.equal(src(fourB.cov, "driverId").coveredBy, "motoristaId");
assert.equal(src(fourB.cov, "driverId").rows, 0, "driverId: nenhuma escuta aberta");
assert.equal(src(fourB.cov, "criadoPor").coveredBy, "motoristaId");
assert.equal(src(fourB.cov, "motoristaId").rows, 5);
assert.equal(fourB.cov.legacyAliasCovered, 3);
assert.equal(fourB.rows, 5, "nenhuma viagem some");

// 4. Sem a prova (skipLegacyAliasProof): as quatro escutas abrem como antes e o resultado é o mesmo.
const plain = await new Promise<{ cov: TripReadCoverage; rows: number }>(resolve => {
  const firestore = env.authenticatedContext("mot2").firestore() as never;
  let cov: TripReadCoverage | undefined; let rows = 0;
  const stop = listenCanonicalTripsForScope({ driverId: "mot2" }, (trips) => { rows = trips.length; }, () => undefined,
    { firestore, getCurrentUser: () => ({ uid: "mot2" }), readProjection: "history", skipLegacyAliasProof: true }, () => undefined, c => { cov = c; });
  setTimeout(() => { stop(); resolve({ cov: cov!, rows }); }, 5000);
});
console.log("mot2 sem prova", plain.cov.status, brief(plain.cov));
assert.equal(plain.cov.status, "complete");
assert.equal(plain.cov.legacyAliasCovered, undefined);
assert.equal(plain.rows, two.rows, "com e sem a prova, as mesmas viagens");
console.log("driver-alias-proof: PASS");
await env.cleanup();
process.exit(0);
