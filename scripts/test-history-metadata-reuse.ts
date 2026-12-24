// B153: ao perder e recuperar a rede (sair e voltar ao app), o Firestore repete as respostas das escutas só com os
// metadados trocados (cache ↔ servidor). As viagens são as mesmas: o adaptador entrega as MESMAS linhas (os mesmos
// objetos), e as telas não recalculam nada. Uma viagem alterada no servidor ou uma escrita pendente no aparelho
// continuam chegando. Regras e adaptador reais no emulador, na leitura da empresa (em blocos) e na do motorista.
import assert from "node:assert/strict";
import fs from "node:fs";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, setDoc, Timestamp } from "firebase/firestore";
import { listenCanonicalTripsForScope } from "../src/application/trip/CanonicalTripRealtimeFirebaseAdapter";
import { tripMetricStamp } from "../functions/src/tripMetricDate";
import type { TripReadCoverage } from "../src/lib/tripReadCoverage";

const COMPANY = "reusecompany01";
const DAY = 86_400_000;
const now = Date.now();
const stamped = (trip: Record<string, unknown>) => {
  const stamp = tripMetricStamp(trip);
  return { ...trip, metricAt: Timestamp.fromMillis(stamp.metricAtMs), metricAtSource: stamp.metricAtSource, metricAtVersion: stamp.metricAtVersion };
};
const trip = (i: number) => stamped({
  companyId: COMPANY, empresaId: COMPANY, driverId: "reuseowner01", motoristaId: "reuseowner01", criadoPor: "reuseowner01", userId: "reuseowner01",
  status: "completed", valorCents: 1000 + i, completedAt: Timestamp.fromMillis(now - (i % 200) * DAY - i * 60_000),
});
const N = 160;
const env = await initializeTestEnvironment({ projectId: "demo-nvu-v36-4-staging", firestore: { rules: fs.readFileSync("firestore.rules", "utf8") } });
await env.withSecurityRulesDisabled(async ctx => {
  const db = ctx.firestore();
  await setDoc(doc(db, "users", "reuseowner01"), { status: "active" });
  await setDoc(doc(db, "frotas", COMPANY), { ownerId: "reuseowner01", userId: "reuseowner01" });
  for (let i = 0; i < N; i++) await setDoc(doc(db, "historico_viagens", `reuse-r${i}`), trip(i));
});

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
type Reader = { deliveries: any[][]; coverage: TripReadCoverage[]; stop: () => void; firestore: any };
function open(scope: Record<string, unknown>): Reader {
  const firestore = env.authenticatedContext("reuseowner01").firestore() as any;
  const reader: Reader = { deliveries: [], coverage: [], stop: () => undefined, firestore };
  reader.stop = listenCanonicalTripsForScope(scope as never, (rows) => { reader.deliveries.push(rows); }, () => undefined,
    { firestore, getCurrentUser: () => ({ uid: "reuseowner01" }), readProjection: "history" }, () => undefined, c => { reader.coverage.push(c); });
  return reader;
}
async function until(check: () => boolean, label: string, ms = 15_000) {
  const end = Date.now() + ms;
  while (!check()) { if (Date.now() > end) throw new Error(`tempo esgotado: ${label}`); await sleep(50); }
}
const last = <T>(list: T[]) => list[list.length - 1];
const complete = (reader: Reader) => last(reader.coverage)?.status === "complete";
const byId = (rows: any[]) => new Map(rows.map(row => [String(row.physicalDocumentId || row.id), row]));
const sameObjects = (left: any[], right: any[]) => {
  const a = byId(left), b = byId(right);
  return a.size === b.size && [...a].every(([id, row]) => b.get(id) === row);
};

for (const [label, scope] of [["empresa (blocos)", { companyId: COMPANY }], ["motorista", { driverId: "reuseowner01" }]] as const) {
  const reader = open(scope);
  await until(() => complete(reader) && last(reader.deliveries)?.length === N, `${label}: primeira leitura completa`);
  await sleep(500);
  const before = last(reader.deliveries);
  const deliveriesBefore = reader.deliveries.length, coverageBefore = reader.coverage.length;

  // 1. Rede cai e volta, sem nenhuma viagem mudar: a cobertura passa por "não confirmada" e volta a completa, e as
  //    linhas entregues são os MESMOS objetos de antes (nada foi convertido de novo).
  await reader.firestore.disableNetwork();
  await until(() => reader.coverage.length > coverageBefore && last(reader.coverage).fromCache === true, `${label}: resposta do cache`);
  await reader.firestore.enableNetwork();
  await until(() => complete(reader) && last(reader.coverage).fromCache === false, `${label}: de volta ao servidor`);
  await sleep(500);
  const after = last(reader.deliveries);
  console.log(label, "rede caiu e voltou:", reader.coverage.length - coverageBefore, "coberturas,",
    reader.deliveries.length - deliveriesBefore, "entregas, mesmas linhas:", sameObjects(before, after));
  assert.ok(reader.coverage.length - coverageBefore >= 2, "a cobertura acompanhou a troca cache → servidor");
  assert.equal(after.length, N);
  assert.ok(sameObjects(before, after), "mesmas viagens: os mesmos objetos, nada reconvertido");

  // 2. Uma viagem muda no servidor: a mudança chega (objeto novo com o valor novo).
  await env.withSecurityRulesDisabled(async ctx => { await setDoc(doc(ctx.firestore(), "historico_viagens", "reuse-r7"), { ...trip(7), valorCents: 777_777 }); });
  await until(() => byId(last(reader.deliveries)).get("reuse-r7")?.valorCents === 777_777, `${label}: viagem alterada chegou`);
  const changed = last(reader.deliveries);
  assert.notEqual(byId(changed).get("reuse-r7"), byId(after).get("reuse-r7"), "a viagem alterada é um objeto novo");
  assert.equal(changed.length, N);
  console.log(label, "viagem alterada no servidor: chegou com o valor novo");

  // 3. Escrita pendente no aparelho (sem rede): a linha chega marcada como pendente, nunca escondida pelo reaproveitamento.
  await reader.firestore.disableNetwork();
  await sleep(300);
  void setDoc(doc(reader.firestore, "historico_viagens", "reuse-r9"), { ...trip(9), valorCents: 999_999 }).catch(() => undefined);
  await until(() => byId(last(reader.deliveries)).get("reuse-r9")?.valorCents === 999_999 ||
    (last(reader.coverage)?.hasPendingWrites === true && last(reader.coverage)?.status !== "complete"), `${label}: escrita pendente`);
  const pendingCoverage = last(reader.coverage);
  assert.equal(pendingCoverage.status === "complete", false, "com escrita pendente a leitura não fecha completa");
  console.log(label, "escrita pendente:", pendingCoverage.status, "pendente", pendingCoverage.hasPendingWrites);
  reader.stop();
  await reader.firestore.terminate().catch(() => undefined);
  await env.withSecurityRulesDisabled(async ctx => { await setDoc(doc(ctx.firestore(), "historico_viagens", "reuse-r7"), trip(7)); });
}
console.log("history-metadata-reuse: PASS");
await env.cleanup();
process.exit(0);
