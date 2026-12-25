// B163: só o mês atual do histórico da empresa fica em tempo real. Os blocos inteiros de meses que já fecharam são lidos
// uma vez: depois da primeira resposta confirmada pelo servidor a escuta deles é fechada e as viagens continuam na tela.
// Regras e adaptador reais no emulador, numa empresa com histórico de ~150 dias (vários blocos):
//   1. a leitura fecha completa com todas as viagens (nada some ao fechar as escutas antigas);
//   2. uma viagem do mês atual alterada no servidor chega na hora; uma de um mês fechado não chega na leitura aberta;
//   3. a próxima abertura (outra leitura) já traz a alteração da viagem antiga;
//   4. de volta ao app depois de 30 min fora, os meses fechados são lidos de novo e a alteração chega;
//   5. uma viagem antiga excluída neste aparelho some na hora (marca de exclusão local), sem esperar a escuta.
import assert from "node:assert/strict";
import fs from "node:fs";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, setDoc, Timestamp, writeBatch } from "firebase/firestore";
import {
  isClosedMonthSpan,
  listenCanonicalTripsForScope,
  OLD_BLOCK_REFRESH_AFTER_HIDDEN_MS,
  startOfLocalMonth,
} from "../src/application/trip/CanonicalTripRealtimeFirebaseAdapter";
import { canonicalTripCommandService } from "../src/application/trip/CanonicalTripCommandService";
import { tripMetricStamp } from "../functions/src/tripMetricDate";
import type { TripReadCoverage } from "../src/lib/tripReadCoverage";

// Regras puras do "mês fechado".
{
  const now = new Date(2026, 11, 25, 15, 0).getTime();
  const monthStart = new Date(2026, 11, 1).getTime();
  assert.equal(startOfLocalMonth(now), monthStart);
  assert.equal(isClosedMonthSpan({ fromMs: monthStart - 10 * 86_400_000, toMs: monthStart }, now), true, "bloco que termina no início do mês: fechado");
  assert.equal(isClosedMonthSpan({ fromMs: monthStart - 10 * 86_400_000, toMs: monthStart + 1 }, now), false, "bloco que cruza o início do mês: em tempo real");
  assert.equal(isClosedMonthSpan({ fromMs: monthStart }, now), false, "o bloco \"em diante\": em tempo real");
  assert.equal(isClosedMonthSpan({ toMs: monthStart - 5 }, now), true, "\"antes da mais antiga\" de um mês fechado: fechado");
  assert.equal(isClosedMonthSpan(undefined, now), false, "sem período conhecido: em tempo real");
}

const COMPANY = "closedmonths01";
const OWNER = "cmowner01";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const now = Date.now();
const stamped = (trip: Record<string, unknown>) => {
  const stamp = tripMetricStamp(trip);
  return { ...trip, metricAt: Timestamp.fromMillis(stamp.metricAtMs), metricAtSource: stamp.metricAtSource, metricAtVersion: stamp.metricAtVersion };
};
// i = 0 termina agora (sempre no mês atual); a cada viagem, 6 h mais antiga: ~150 dias de histórico.
const completedAtOf = (i: number) => (i === 0 ? now : now - i * 6 * HOUR);
const trip = (i: number, extra: Record<string, unknown> = {}) => stamped({
  companyId: COMPANY, empresaId: COMPANY, driverId: OWNER, motoristaId: OWNER, criadoPor: OWNER, userId: OWNER,
  status: "completed", valorCents: 1000 + i, completedAt: Timestamp.fromMillis(completedAtOf(i)), ...extra,
});
const N = 600;
const NEW = "cm-r0";
const OLD_INDEX = 480; // ~120 dias atrás: num mês que já fechou
const OLD = `cm-r${OLD_INDEX}`;
const GONE_INDEX = 520;
const GONE = `cm-r${GONE_INDEX}`;
assert.ok(completedAtOf(0) >= startOfLocalMonth(now), "a viagem nova é do mês atual");
assert.ok(completedAtOf(OLD_INDEX) < startOfLocalMonth(now) - 40 * DAY, "a viagem antiga é de um mês fechado");

const env = await initializeTestEnvironment({ projectId: "demo-nvu-v36-4-staging", firestore: { rules: fs.readFileSync("firestore.rules", "utf8") } });
await env.withSecurityRulesDisabled(async ctx => {
  const db = ctx.firestore();
  await setDoc(doc(db, "users", OWNER), { status: "active" });
  await setDoc(doc(db, "frotas", COMPANY), { ownerId: OWNER, userId: OWNER });
  for (let start = 0; start < N; start += 400) {
    const batch = writeBatch(db);
    for (let i = start; i < Math.min(N, start + 400); i++) batch.set(doc(db, "historico_viagens", `cm-r${i}`), trip(i));
    await batch.commit();
  }
});

// Um "document" mínimo para o adaptador ouvir a volta ao app (no Node não existe).
const fakeDocument = Object.assign(new EventTarget(), {
  visibilityState: "visible" as "visible" | "hidden",
  get hidden() { return this.visibilityState === "hidden"; },
  documentElement: { classList: { contains: () => false } },
});
(globalThis as any).document = fakeDocument;
const setVisibility = (state: "visible" | "hidden") => {
  fakeDocument.visibilityState = state;
  fakeDocument.dispatchEvent(new Event("visibilitychange"));
};

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
type Reader = { deliveries: any[][]; coverage: TripReadCoverage[]; stop: () => void; firestore: any };
function open(): Reader {
  const firestore = env.authenticatedContext(OWNER).firestore() as any;
  const reader: Reader = { deliveries: [], coverage: [], stop: () => undefined, firestore };
  reader.stop = listenCanonicalTripsForScope({ companyId: COMPANY } as never, (rows) => { reader.deliveries.push(rows); }, () => undefined,
    { firestore, getCurrentUser: () => ({ uid: OWNER }), readProjection: "history" }, () => undefined, c => { reader.coverage.push(c); });
  return reader;
}
async function until(check: () => boolean, label: string, ms = 30_000) {
  const end = Date.now() + ms;
  while (!check()) { if (Date.now() > end) throw new Error(`tempo esgotado: ${label}`); await sleep(50); }
}
const last = <T>(list: T[]) => list[list.length - 1];
const complete = (reader: Reader) => last(reader.coverage)?.status === "complete";
const row = (reader: Reader, id: string) => (last(reader.deliveries) || []).find(r => String(r.physicalDocumentId || r.id) === id);
const valueOf = (reader: Reader, id: string) => row(reader, id)?.valorCents;
const close = async (reader: Reader) => { reader.stop(); await reader.firestore.terminate().catch(() => undefined); };

// 1. Leitura inteira, em blocos, completa.
const a = open();
await until(() => complete(a) && last(a.deliveries)?.length === N, "primeira leitura completa");
await sleep(1500); // as escutas dos meses fechados fecham logo depois da resposta do servidor
assert.equal(last(a.deliveries).length, N, "fechar as escutas antigas não tira nenhuma viagem da tela");
assert.equal(valueOf(a, OLD), 1000 + OLD_INDEX);
console.log("1. leitura completa:", N, "viagens, cobertura", last(a.coverage).status);

// 2. Mês atual em tempo real; mês fechado não fica escutando.
await env.withSecurityRulesDisabled(async ctx => {
  const db = ctx.firestore();
  await setDoc(doc(db, "historico_viagens", OLD), trip(OLD_INDEX, { valorCents: 4_444_444 }));
  await setDoc(doc(db, "historico_viagens", NEW), trip(0, { valorCents: 5_555_555 }));
});
await until(() => valueOf(a, NEW) === 5_555_555, "viagem do mês atual alterada chegou");
await sleep(2500);
assert.equal(valueOf(a, OLD), 1000 + OLD_INDEX, "a viagem de um mês fechado não chega na leitura aberta (a escuta foi fechada)");
assert.equal(last(a.deliveries).length, N);
assert.equal(complete(a), true, "a cobertura continua completa");
console.log("2. mês atual: chegou na hora; mês fechado: sem escuta aberta (valor guardado)");

// 3. A próxima abertura traz a alteração antiga.
const b = open();
await until(() => complete(b) && last(b.deliveries)?.length === N, "segunda leitura completa");
assert.equal(valueOf(b, OLD), 4_444_444, "a próxima abertura traz a viagem antiga alterada");
await close(b);
console.log("3. próxima abertura: alteração da viagem antiga presente");

// 4. De volta ao app depois de 30 min fora: os meses fechados são lidos de novo.
const realNow = Date.now;
setVisibility("hidden");
Date.now = () => realNow() + OLD_BLOCK_REFRESH_AFTER_HIDDEN_MS + 60_000;
setVisibility("visible");
Date.now = realNow;
await until(() => valueOf(a, OLD) === 4_444_444, "releitura dos meses fechados ao voltar ao app");
await until(() => complete(a), "cobertura completa depois da releitura");
assert.equal(last(a.deliveries).length, N);
console.log("4. volta ao app após 30 min: meses fechados relidos, alteração chegou");
// Volta rápida (menos de 30 min): nada é relido.
await env.withSecurityRulesDisabled(async ctx => {
  await setDoc(doc(ctx.firestore(), "historico_viagens", OLD), trip(OLD_INDEX, { valorCents: 6_666_666 }));
});
await sleep(1500);
setVisibility("hidden");
setVisibility("visible");
await sleep(2500);
assert.equal(valueOf(a, OLD), 4_444_444, "volta rápida ao app: os meses fechados não são relidos (e a escuta fechou de novo)");
console.log("4b. volta rápida: nada relido");

// 5. Viagem antiga excluída neste aparelho (o mesmo caminho do Histórico: a exclusão no servidor e depois a marca local):
//    o mês fechado dela é relido na hora e a viagem some.
await env.withSecurityRulesDisabled(async ctx => {
  await setDoc(doc(ctx.firestore(), "historico_viagens", GONE), trip(GONE_INDEX, { deleted: true, status: "DELETED" }));
});
await sleep(1500);
assert.ok(row(a, GONE), "antes da marca local, a exclusão no servidor não chega no mês fechado");
await canonicalTripCommandService.markTripDeleted(GONE);
await until(() => !row(a, GONE) && last(a.deliveries)?.length === N - 1, "viagem antiga excluída sumiu");
console.log("5. exclusão local de viagem antiga: sumiu na hora");

await close(a);
await env.withSecurityRulesDisabled(async ctx => {
  const db = ctx.firestore();
  await setDoc(doc(db, "historico_viagens", OLD), trip(OLD_INDEX));
  await setDoc(doc(db, "historico_viagens", NEW), trip(0));
  await setDoc(doc(db, "historico_viagens", GONE), trip(GONE_INDEX));
});
console.log("history-closed-months: PASS");
await env.cleanup();
process.exit(0);
