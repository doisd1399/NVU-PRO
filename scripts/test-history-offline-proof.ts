// B168: aberto sem rede, a prova de carimbo (metricAt) confirmada antes neste aparelho vale de forma provisória: a leitura
// por período continua (em vez de abrir a empresa inteira, que no aparelho chegava de uma vez ao voltar a rede). Sem
// prova guardada, lê inteira como antes. Se a prova refeita no servidor não bater, quem usou a provisória volta a ler
// a empresa inteira e nenhuma viagem some. Regras e adaptador reais no emulador.
import assert from "node:assert/strict";
import fs from "node:fs";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { disableNetwork, doc, enableNetwork, getCountFromServer, setDoc, Timestamp } from "firebase/firestore";
import { setPerfDataTap } from "../src/lib/perfTelemetry";
import { listenCanonicalTripsForScope } from "../src/application/trip/CanonicalTripRealtimeFirebaseAdapter";
import type { TripReadCoverage } from "../src/lib/tripReadCoverage";

const STAMPED = "offlineproof01";
const LATER = "offlineproof02";
const DAY = 86_400_000;
const now = Date.now();
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => { store.set(key, String(value)); },
  removeItem: (key: string) => { store.delete(key); },
};
const trip = (i: number, companyId: string, stamped = true) => {
  const ms = now - (i % 40) * DAY;
  return { companyId, empresaId: companyId, driverId: "dono", motoristaId: "dono", status: "completed", valorCents: 100 + i,
    completedAt: Timestamp.fromMillis(ms), ...(stamped ? { metricAt: Timestamp.fromMillis(ms), metricAtSource: "completedAt", metricAtVersion: 1 } : {}) };
};
const env = await initializeTestEnvironment({ projectId: process.env.PROOF_PROJECT || "demo-nvu-v36-4-staging", firestore: { rules: fs.readFileSync("firestore.rules", "utf8") } });
await env.withSecurityRulesDisabled(async ctx => {
  const db = ctx.firestore();
  await setDoc(doc(db, "users", "dono"), { status: "active" });
  for (const id of [STAMPED, LATER]) await setDoc(doc(db, "frotas", id), { ownerId: "dono", userId: "dono" });
  for (let i = 0; i < 30; i++) await setDoc(doc(db, "historico_viagens", `s${i}`), trip(i, STAMPED));
  for (let i = 0; i < 10; i++) await setDoc(doc(db, "historico_viagens", `l${i}`), trip(i, LATER));
});

const window = { startMs: now - 15 * DAY, endMs: now + DAY };
type Read = { firestore: any; covs: TripReadCoverage[]; trips: () => any[]; stop: () => void; online: () => Promise<void> };
// Sem rede de verdade a contagem do servidor falha; disableNetwork não impede a contagem no SDK, então ela é simulada.
const open = async (companyId: string, offline: boolean, withWindow = true): Promise<Read> => {
  const firestore = env.authenticatedContext("dono").firestore() as any; // instância nova: sem prova da sessão
  let noNetwork = offline;
  if (offline) await disableNetwork(firestore);
  const countFromServer = ((q: any) => noNetwork ? Promise.reject(Object.assign(new Error("offline"), { code: "unavailable" })) : getCountFromServer(q)) as typeof getCountFromServer;
  const covs: TripReadCoverage[] = []; let rows: any[] = [];
  const stop = listenCanonicalTripsForScope({ companyId, ...(withWindow ? { metricWindow: window } : {}) } as never, (next) => { rows = next; }, () => undefined,
    { firestore, getCurrentUser: () => ({ uid: "dono" }), readProjection: "history", countFromServer }, undefined, c => { covs.push(c); });
  return { firestore, covs, trips: () => rows, stop, online: async () => { noNetwork = false; await enableNetwork(firestore); } };
};
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const until = async (ready: () => boolean, ms: number) => { const end = Date.now() + ms; while (!ready() && Date.now() < end) await wait(100); return ready(); };
const last = (read: Read) => read.covs.at(-1)?.metricWindow;

// 1. Sem prova guardada e sem rede: lê inteira (como antes).
{
  const read = await open(STAMPED, true);
  assert.ok(await until(() => Boolean(last(read)?.fallbackSources), 12_000), "sem prova guardada: leitura inteira");
  assert.equal(last(read)?.windowedSources, 0);
  read.stop();
  console.log("sem rede, sem prova guardada: inteira PASS");
}
// 2. Com rede: prova confirmada, por período, e guardada no aparelho.
{
  const read = await open(STAMPED, false);
  assert.ok(await until(() => last(read)?.windowedSources === 1, 12_000), "com rede: por período");
  assert.ok(await until(() => read.covs.at(-1)?.status === "complete", 12_000));
  const expected = read.trips().length;
  read.stop();
  assert.ok(expected > 0);
  const saved = JSON.parse(store.get("nvu.trip.metricProof.v1") || "{}");
  assert.equal(saved[`dono|companyId|${STAMPED}`]?.count, 30, "prova guardada com a contagem");
  console.log("com rede: por período e prova guardada PASS", expected, "viagens no período");
  // 3. Sem rede, com a prova guardada: continua por período (provisória). Ao voltar a rede, confirma e segue por período.
  const offline = await open(STAMPED, true);
  assert.ok(await until(() => last(offline)?.windowedSources === 1, 12_000), "sem rede com prova guardada: por período");
  assert.equal(last(offline)?.fallbackSources, 0, "sem leitura da empresa inteira");
  await offline.online();
  assert.ok(await until(() => offline.covs.at(-1)?.status === "complete" && offline.trips().length === expected, 30_000), "rede de volta: mesmas viagens");
  await wait(1500);
  assert.equal(last(offline)?.windowedSources, 1, "prova confirmada: segue por período");
  offline.stop();
  console.log("sem rede com prova guardada: por período PASS; rede de volta: mesmas", expected, "viagens PASS");
}
// 4. Prova guardada que deixou de valer (uma viagem sem carimbo chegou depois): sem rede usa a provisória; ao voltar
// a rede a contagem não bate, a prova guardada é apagada e a leitura volta a ser inteira, com a viagem nova.
{
  const first = await open(LATER, false);
  assert.ok(await until(() => last(first)?.windowedSources === 1, 12_000));
  first.stop();
  await env.withSecurityRulesDisabled(async ctx => { await setDoc(doc(ctx.firestore(), "historico_viagens", "l-unstamped"), trip(2, LATER, false)); });
  const read = await open(LATER, true);
  assert.ok(await until(() => last(read)?.windowedSources === 1, 12_000), "provisória sem rede");
  await read.online();
  assert.ok(await until(() => last(read)?.fallbackSources === 1 && last(read)?.windowedSources === 0, 40_000), "prova não confirmada: leitura inteira");
  assert.ok(await until(() => read.trips().some(row => String(row.physicalDocumentId || row.id) === "l-unstamped"), 15_000), "a viagem sem carimbo aparece");
  read.stop();
  const saved = JSON.parse(store.get("nvu.trip.metricProof.v1") || "{}");
  assert.equal(saved[`dono|companyId|${LATER}`], undefined, "prova guardada apagada");
  console.log("prova que não se confirma: volta a ler inteira PASS");
}
// 5. Leitura inteira em blocos (perfil, relatórios), aberta sem rede: com os blocos aprendidos neste aparelho ela segue
// em blocos; a busca da viagem mais antiga (que sem rede não responde) não é usada. No aparelho (B167) ela esperava 6 s
// e abria a empresa inteira, que chegava de uma vez (2.348 viagens) ao voltar a rede.
{
  const labels: string[] = [];
  setPerfDataTap((label) => { labels.push(label); });
  // Blocos aprendidos numa leitura anterior deste aparelho (a leitura com rede os grava; aqui, direto).
  store.set("nvu.history-block-bounds.v1", JSON.stringify({ [`dono|${STAMPED}`]: { bounds: [now - 10 * DAY, now - 20 * DAY, now - 30 * DAY], savedAt: now } }));
  labels.length = 0;
  const offline = await open(STAMPED, true, false);
  assert.ok(await until(() => labels.some(label => label.endsWith(":bloco")), 15_000), "sem rede: em blocos");
  await wait(7000);
  assert.ok(!labels.includes("historico_viagens:company:companyId"), `sem leitura da empresa inteira (${[...new Set(labels)].join(", ")})`);
  await offline.online();
  await wait(2000);
  assert.ok(!labels.includes("historico_viagens:company:companyId"), "rede de volta: segue em blocos");
  offline.stop();
  setPerfDataTap(null);
  console.log("leitura em blocos sem rede, com blocos aprendidos: em blocos PASS");
}
await env.cleanup();
console.log("history offline proof: PASS");
process.exit(0);
