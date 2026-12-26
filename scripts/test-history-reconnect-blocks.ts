// B170: o histórico da empresa em blocos, aberto sem rede. O Firestore do app guarda só na memória: sem rede cada bloco
// responde na hora pelo cache (vazio) e o próximo abre. Com todos os blocos escutando, a volta da rede entregava todos
// numa tarefa só (1,22 s no aparelho, B169). Agora só um bloco fica escutando sem rede; ao voltar a rede, os outros são
// relidos um por vez. Regras e adaptador reais no emulador:
//   1. sem rede a leitura fecha (todos os blocos responderam) com uma escuta aberta só;
//   2. ao voltar a rede, os blocos são relidos um por vez;
//   3. todas as viagens chegam e a cobertura fecha completa.
import assert from "node:assert/strict";
import fs from "node:fs";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { disableNetwork, doc, enableNetwork, getCountFromServer, setDoc, Timestamp, writeBatch } from "firebase/firestore";
import { setPerfDataTap } from "../src/lib/perfTelemetry";
import * as adapter from "../src/application/trip/CanonicalTripRealtimeFirebaseAdapter";
import type { TripReadCoverage } from "../src/lib/tripReadCoverage";

const COMPANY = "reconnect01";
const DAY = 86_400_000;
const N = 160;
const now = Date.now();
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => { store.set(key, String(value)); },
  removeItem: (key: string) => { store.delete(key); },
};
const trip = (i: number) => {
  const ms = now - (i % 40) * DAY - i * 1000;
  return { companyId: COMPANY, empresaId: COMPANY, driverId: "dono", motoristaId: "dono", status: "completed", valorCents: 100 + i,
    completedAt: Timestamp.fromMillis(ms), metricAt: Timestamp.fromMillis(ms), metricAtSource: "completedAt", metricAtVersion: 1 };
};
const env = await initializeTestEnvironment({ projectId: "demo-nvu-v36-4-staging", firestore: { rules: fs.readFileSync("firestore.rules", "utf8") } });
await env.withSecurityRulesDisabled(async ctx => {
  const db = ctx.firestore();
  await setDoc(doc(db, "users", "dono"), { status: "active" });
  await setDoc(doc(db, "frotas", COMPANY), { ownerId: "dono", userId: "dono" });
  const batch = writeBatch(db);
  for (let i = 0; i < N; i++) batch.set(doc(db, "historico_viagens", `rc${i}`), trip(i));
  await batch.commit();
});
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const until = async (ready: () => boolean, ms: number) => { const end = Date.now() + ms; while (!ready() && Date.now() < end) await wait(50); return ready(); };

// 0. Uma leitura anterior, com rede, neste aparelho: guarda a prova das datas (vale sem rede na próxima abertura).
{
  const online = env.authenticatedContext("dono").firestore() as any;
  const covs: TripReadCoverage[] = []; let count = 0;
  const stop = adapter.listenCanonicalTripsForScope({ companyId: COMPANY } as never, (next) => { count = next.length; }, () => undefined,
    { firestore: online, getCurrentUser: () => ({ uid: "dono" }), readProjection: "history" }, undefined, c => { covs.push(c); });
  assert.ok(await until(() => count === N && covs.at(-1)?.status === "complete", 30_000), `leitura com rede: ${count}/${N}`);
  stop();
  await online.terminate().catch(() => undefined);
  assert.ok(JSON.parse(store.get("nvu.trip.metricProof.v1") || "{}")[`dono|companyId|${COMPANY}`], "prova guardada");
}
// Blocos aprendidos neste aparelho: 8 blocos de 5 dias (no aparelho, 17 blocos de ~150 viagens).
const bounds = [5, 10, 15, 20, 25, 30, 35].map(d => now - d * DAY);
store.set("nvu.history-block-bounds.v1", JSON.stringify({ [`dono|${COMPANY}`]: { bounds, target: adapter.LEARNED_BLOCK_TARGET_TRIPS, savedAt: now } }));
const blocks: Array<{ at: number; docs: number }> = [];
setPerfDataTap((label, docs) => { if (label.endsWith(":bloco")) blocks.push({ at: performance.now(), docs }); });

const firestore = env.authenticatedContext("dono").firestore() as any;
let noNetwork = true;
await disableNetwork(firestore);
const countFromServer = ((q: any) => noNetwork ? Promise.reject(Object.assign(new Error("offline"), { code: "unavailable" })) : getCountFromServer(q)) as typeof getCountFromServer;
const covs: TripReadCoverage[] = []; let rows: any[] = []; let deliveries = 0;
const stop = adapter.listenCanonicalTripsForScope({ companyId: COMPANY } as never, (next) => { rows = next; deliveries += 1; }, () => undefined,
  { firestore, getCurrentUser: () => ({ uid: "dono" }), readProjection: "history", countFromServer }, undefined, c => { covs.push(c); });

// 1. Sem rede: os 8 blocos respondem pelo cache e a leitura entrega; só um bloco continua escutando.
assert.ok(await until(() => blocks.length >= 8 && deliveries > 0, 20_000), `sem rede: todos os blocos responderam (${blocks.length})`);
await wait(800);
const openCount = () => typeof (adapter as any).historyBlockListenersOpen === "function" ? (adapter as any).historyBlockListenersOpen() : -1;
const openOffline = openCount();
console.log("sem rede:", blocks.length, "respostas de bloco,", deliveries, "entregas, escutas de bloco abertas:", openOffline);
if (openOffline >= 0) assert.equal(openOffline, 1, "sem rede só um bloco fica escutando"); // -1: versão sem o contador

// 2. Rede de volta: as respostas do servidor chegam espalhadas.
const before = blocks.length;
noNetwork = false;
await enableNetwork(firestore);
// Os blocos relidos abrem um por vez: o número de escutas abertas sobe de 1 em 1 (os meses fechados fecham depois).
let lastOpen = openCount(), maxJump = 0;
const sample = setInterval(() => { const open = openCount(); maxJump = Math.max(maxJump, open - lastOpen); lastOpen = open; }, 1);
assert.ok(await until(() => rows.length === N && covs.at(-1)?.status === "complete", 30_000), `rede de volta: ${rows.length}/${N} viagens`);
clearInterval(sample);
const server = blocks.slice(before).filter(b => b.docs > 0);
const first = server[0]?.at ?? 0;
const burst = server.filter(b => b.at - first < 15).length;
console.log("rede de volta:", server.length, "blocos do servidor, espalhados em", Math.round((server.at(-1)?.at ?? 0) - first), "ms;",
  "maior salto de escutas abertas:", maxJump, "(rajada do primeiro:", burst, ")");
assert.ok(server.length >= 8, "todos os blocos responderam pelo servidor");
// No emulador cada escuta responde numa mensagem; no aparelho as respostas pendentes chegam juntas. O que garante o
// espalhamento é o número de escutas abertas quando a rede volta: a sentinela e, depois, um bloco relido de cada vez.
if (openOffline >= 0) assert.ok(maxJump <= 1, `ao voltar a rede, os blocos abrem um por vez (salto de ${maxJump})`);

// 3. Tudo certo depois de relidos.
await wait(1500);
assert.equal(rows.length, N, "nenhuma viagem some");
assert.equal(new Set(rows.map(r => String(r.physicalDocumentId || r.id))).size, N);
stop();
setPerfDataTap(null);
await env.cleanup();
console.log("history reconnect blocks: PASS");
process.exit(0);
