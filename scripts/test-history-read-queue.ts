// B171: fila única do histórico e histórico do motorista em pacotes. No aparelho (B170), ao voltar a rede as operações
// abertas (82), dois períodos (99 + 76) e o histórico inteiro (150) responderam juntos: 407 viagens numa tarefa só (283 ms).
// Cada leitura já pedia um bloco por vez, mas só dentro dela. Regras e adaptador reais no emulador:
//   1. quatro leituras juntas (operações, período, histórico inteiro, motorista): nunca duas escutas esperando o servidor;
//   2. sem rede, as quatro entregam com uma escuta aberta só; ao voltar, uma por vez, e nada falta;
//   3. fechar a leitura que está esperando passa a vez para as outras;
//   4. motorista: a 1ª leitura é inteira e aprende os cortes; a 2ª vem em pacotes com as mesmas viagens, inclusive as sem
//      data carimbada (metricAt), e uma viagem nova sem carimbo aparece na hora.
import assert from "node:assert/strict";
import fs from "node:fs";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { disableNetwork, doc, enableNetwork, getCountFromServer, setDoc, Timestamp, writeBatch } from "firebase/firestore";
import { setPerfDataTap } from "../src/lib/perfTelemetry";
import * as adapter from "../src/application/trip/CanonicalTripRealtimeFirebaseAdapter";
import type { TripReadCoverage } from "../src/lib/tripReadCoverage";

const COMPANY = "fila01", DAY = 86_400_000, N = 420, OWN = 240, now = Date.now();
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, String(value)); },
  removeItem: (key: string) => { store.delete(key); },
};
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const until = async (ready: () => boolean, ms: number) => { const end = Date.now() + ms; while (!ready() && Date.now() < end) await wait(25); return ready(); };

// 0. Cortes do motorista: os pacotes cobrem qualquer identificador exatamente uma vez, para qualquer lista.
{
  const random = () => Math.random().toString(36).slice(2, 12);
  for (const size of [0, 1, 74, 112, 113, 150, 367, 5000]) {
    const ids = Array.from({ length: size }, random), cuts = adapter.driverPacketCuts(ids);
    const packetOf = (id: string) => [undefined, ...cuts].filter((from, at) => (from === undefined || id >= from) && (at >= cuts.length || id < cuts[at])).length;
    for (const id of [...ids, ...Array.from({ length: 200 }, random), "0", "~", "Zz"]) assert.equal(packetOf(id), 1, `${size}: ${id} em um pacote só`);
    const sizes = [undefined, ...cuts].map((from, at) => ids.filter(id => (from === undefined || id >= from) && (at >= cuts.length || id < cuts[at])).length);
    if (size === 367) { console.log("367 viagens em pacotes de", sizes.join("+")); assert.ok(Math.max(...sizes) <= 90); }
    if (size <= 112) assert.equal(cuts.length, 0, "pouca coisa: uma leitura só");
  }
}

// 0b. Primeira vez no aparelho: a cópia da tela sugere os cortes; cortes já aprendidos numa leitura confirmada ficam.
{
  const saved = () => JSON.parse(store.get("nvu.history.driverPackets.v1") || "{}").amostra?.cuts || [];
  adapter.suggestDriverPacketCuts("amostra", []);
  assert.equal(saved().length, 0);
  const ids = Array.from({ length: 180 }, (_, i) => `v${String(i).padStart(4, "0")}`);
  adapter.suggestDriverPacketCuts("amostra", ids);
  assert.equal(saved().length, 4, "180 guardadas (amostra) dividem em 5 pacotes");
  const first = saved().join();
  adapter.suggestDriverPacketCuts("amostra", ids.slice(0, 160));
  assert.equal(saved().join(), first, "os cortes existentes não são trocados por uma amostra");
  store.delete("nvu.history.driverPackets.v1");
}

// 0c. Sem conhecer a viagem mais antiga: os limites mensais e os cortes já aprendidos cobrem toda data exatamente uma vez.
for (const cuts of [[], [now - 5 * DAY, now - 40 * DAY], Array.from({ length: 96 }, (_, i) => now - i * 3 * DAY - 1)]) {
  const ranges = adapter.historyRangesFromBounds(adapter.monthlyHistoryBounds(now, cuts));
  assert.ok(ranges.length <= 48 && ranges.length >= 12, `${ranges.length} blocos`);
  for (let back = -2; back < 3000; back += 7) {
    const ms = now - back * DAY;
    assert.equal(ranges.filter(r => (r.fromMs === undefined || ms >= r.fromMs) && (r.toMs === undefined || ms < r.toMs)).length, 1);
  }
}

const trip = (i: number, own: boolean) => {
  const ms = now - (i % 100) * DAY - i * 1000, uid = own ? "dono" : `m${i % 7}`;
  return { companyId: COMPANY, empresaId: COMPANY, driverId: uid, motoristaId: uid, criadoPor: uid, status: "completed", valorCents: 100 + i, jobId: `job${i % 4}`,
    completedAt: Timestamp.fromMillis(ms), metricAt: Timestamp.fromMillis(ms), metricAtSource: "completedAt", metricAtVersion: 1 };
};
const env = await initializeTestEnvironment({ projectId: "demo-nvu-v36-4-staging", firestore: { rules: fs.readFileSync("firestore.rules", "utf8") } });
await env.withSecurityRulesDisabled(async ctx => {
  const db = ctx.firestore();
  await setDoc(doc(db, "users", "dono"), { status: "active" });
  await setDoc(doc(db, "frotas", COMPANY), { ownerId: "dono", userId: "dono" });
  const batch = writeBatch(db);
  for (let i = 0; i < N; i++) batch.set(doc(db, "historico_viagens", `${((i * 7919) % 100_003).toString(36)}-${i}`), trip(i, i < OWN));
  await batch.commit();
});
let noNetwork = false;
const countFromServer = ((q: any) => noNetwork ? Promise.reject(Object.assign(new Error("offline"), { code: "unavailable" })) : getCountFromServer(q)) as typeof getCountFromServer;
type Reader = { rows: any[]; cov?: TripReadCoverage; errors: number; deliveries: number; stop: () => void };
const read = (firestore: any, scope: Record<string, unknown>): Reader => {
  const reader: Reader = { rows: [], errors: 0, deliveries: 0, stop: () => undefined };
  reader.stop = adapter.listenCanonicalTripsForScope(scope as never, next => { reader.rows = next; reader.deliveries += 1; }, () => { reader.errors += 1; },
    { firestore, getCurrentUser: () => ({ uid: "dono" }), readProjection: "history", countFromServer }, undefined, cov => { reader.cov = cov; });
  return reader;
};
const window = { startMs: now - 20 * DAY, endMs: now };
const all = (firestore: any) => ({
  whole: read(firestore, { companyId: COMPANY }), operations: read(firestore, { companyId: COMPANY, jobIds: ["job0", "job1"] }),
  period: read(firestore, { companyId: COMPANY, metricWindow: window }), driver: read(firestore, { driverId: "dono" }),
});
const complete = (readers: Record<string, Reader>) => Object.values(readers).every(reader => reader.cov?.status === "complete");
const brief = (readers: Record<string, Reader>) => Object.entries(readers).map(([name, r]) => `${name} ${r.rows.length} ${r.cov?.status}`).join(", ");
const answers: Array<{ label: string; docs: number }> = [];
setPerfDataTap((label, docs) => { answers.push({ label: label.replace("historico_viagens:", ""), docs }); });
const waits = adapter.historyListenersAwaitingServer;

// 1. Com rede, as quatro leituras juntas.
const online = env.authenticatedContext("dono").firestore() as any;
const first = all(online);
assert.ok(await until(() => complete(first), 40_000), `com rede: ${brief(first)}`);
const expected = Object.fromEntries(Object.entries(first).map(([name, r]) => [name, r.rows.length]));
console.log("com rede:", brief(first), "| esperando o servidor ao mesmo tempo, no máximo:", waits.peak, "| maior resposta:", Math.max(...answers.map(a => a.docs)));
assert.deepEqual([expected.whole, expected.operations, expected.driver], [N, N / 2, OWN]);
assert.equal(waits.peak, 1, "nunca duas escutas esperando o servidor");
assert.equal(waits.now, 0);
const wholeAnswers = answers.filter(a => a.label.startsWith("company:companyId:bloco"));
assert.ok(wholeAnswers.length >= 5 && Math.max(...wholeAnswers.map(a => a.docs)) <= 100, "o histórico inteiro veio em blocos de ~75");
assert.ok(answers.findIndex(a => a.label.includes("operacoes")) < answers.findIndex(a => a === wholeAnswers[1]), "as operações abertas passam na frente");
// O app guarda os cortes em segundo plano, no navegador (conferido no laboratório); aqui eles são guardados pelas mesmas
// funções, com as viagens que a primeira leitura trouxe.
const ids = first.driver.rows.map(r => String(r.physicalDocumentId)), cuts = adapter.driverPacketCuts(ids);
assert.ok(cuts.length >= 2, `cortes do motorista: ${cuts.length}`);
store.set("nvu.history.driverPackets.v1", JSON.stringify({ dono: { cuts, savedAt: now } }));
store.set("nvu.history-block-bounds.v1", JSON.stringify({ [`dono|${COMPANY}`]: { savedAt: now, target: adapter.LEARNED_BLOCK_TARGET_TRIPS,
  bounds: adapter.learnedHistoryBlockBounds(Array.from({ length: N }, (_, i) => trip(i, false).metricAt.toMillis())) } }));
Object.values(first).forEach(r => r.stop());
await online.terminate().catch(() => undefined);
assert.equal(adapter.historyBlockListenersOpen(), 0, "tudo fechado");

// 2. Sem rede: todas entregam, com uma escuta aberta só. Rede de volta: uma resposta por vez e nada falta.
const firestore = env.authenticatedContext("dono").firestore() as any;
noNetwork = true;
await disableNetwork(firestore);
answers.length = 0; waits.peak = 0;
const second = all(firestore);
assert.ok(await until(() => Object.values(second).every(r => r.deliveries > 0 && r.cov!.respondedSources > 0), 20_000), `sem rede todas respondem: ${brief(second)}`);
await wait(1000);
console.log("sem rede:", brief(second), "| escutas abertas:", adapter.historyBlockListenersOpen());
assert.equal(adapter.historyBlockListenersOpen(), 1, "sem rede só uma escuta fica aberta, entre todas as leituras");
answers.length = 0;
noNetwork = false;
await enableNetwork(firestore);
assert.ok(await until(() => complete(second), 40_000), `rede de volta: ${brief(second)}`);
for (const [name, r] of Object.entries(second)) assert.equal(r.rows.length, expected[name], `${name}: nenhuma viagem some`);
const biggest = Math.max(...answers.map(a => a.docs));
console.log("rede de volta:", brief(second), "| no máximo esperando:", waits.peak, "|", answers.length, "respostas, maior:", biggest);
assert.equal(waits.peak, 1, "ao voltar a rede, uma resposta por vez entre todas as leituras");
assert.equal(new Set(second.whole.rows.map(r => String(r.physicalDocumentId))).size, N);

// 4. Motorista em pacotes: as mesmas viagens da leitura inteira; uma viagem nova sem carimbo aparece na hora.
const packets = answers.filter(a => a.label.startsWith("driver:driverId"));
assert.ok(packets.length >= 3 && packets.every(a => a.docs <= 100), `motorista em pacotes: ${packets.map(a => a.docs).join("+")}`);
const { metricAt, metricAtSource, metricAtVersion, ...unstamped } = trip(3, true);
const writtenAt = Date.now();
await env.withSecurityRulesDisabled(async ctx => { await setDoc(doc(ctx.firestore(), "historico_viagens", "nova-sem-carimbo"), unstamped); });
assert.ok(await until(() => second.driver.rows.length === OWN + 1, 5_000), "viagem nova sem carimbo aparece");
console.log("motorista:", packets.map(a => a.docs).join("+"), "| viagem nova sem data carimbada na tela em", Date.now() - writtenAt, "ms");
Object.values(second).forEach(r => r.stop());

// 3. A leitura que está esperando fecha (a pessoa saiu da página): as outras seguem.
await disableNetwork(firestore);
noNetwork = true;
const holder = read(firestore, { companyId: COMPANY, jobIds: ["job2"] });
const other = read(firestore, { driverId: "dono" });
await wait(500);
holder.stop();
noNetwork = false;
await enableNetwork(firestore);
assert.ok(await until(() => other.cov?.status === "complete" && other.rows.length === OWN + 1, 20_000), `a vez passou adiante: ${other.rows.length}`);
other.stop();
await wait(200);
assert.equal(waits.now, 0);
assert.equal(adapter.historyBlockListenersOpen(), 0);

// 5. Aberto sem rede, com as datas já confirmadas neste aparelho mas sem limites aprendidos: blocos mensais, e não a
// empresa inteira numa resposta só quando a rede volta.
{
  const saved = JSON.parse(store.get("nvu.history-block-bounds.v1")!);
  // O servidor já carimbou a data da viagem nova (sem isso a prova cai e a leitura inteira é o comportamento certo).
  await env.withSecurityRulesDisabled(async ctx => { await setDoc(doc(ctx.firestore(), "historico_viagens", "nova-sem-carimbo"), trip(3, true)); });
  store.set("nvu.history-block-bounds.v1", "{}");
  await firestore.terminate().catch(() => undefined);
  const later = env.authenticatedContext("dono").firestore() as any;
  await disableNetwork(later);
  noNetwork = true;
  answers.length = 0;
  const whole = read(later, { companyId: COMPANY });
  await wait(7_500);
  noNetwork = false;
  await enableNetwork(later);
  assert.ok(await until(() => whole.cov?.status === "complete" && whole.rows.length === N + 1, 30_000), `sem limites: ${whole.rows.length} ${whole.cov?.status}`);
  const sizes = answers.filter(a => a.docs > 0).map(a => a.docs);
  console.log("sem limites aprendidos, rede de volta:", sizes.length, "respostas, maior:", Math.max(...sizes));
  assert.ok(sizes.length >= 4 && Math.max(...sizes) <= N / 2, `a empresa inteira não vem de uma vez (${sizes.join("+")})`);
  whole.stop();
  store.set("nvu.history-block-bounds.v1", JSON.stringify(saved));
}
setPerfDataTap(null);
await env.cleanup();
console.log("history read queue: PASS");
process.exit(0);
