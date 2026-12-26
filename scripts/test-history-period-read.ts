// B138: a leitura da empresa por período (metricAt) e por operação (jobId) devolve, para o que a tela mostra, exatamente
// as mesmas viagens da leitura inteira. Regras e adaptador reais no emulador. Sem a data em todas as viagens, a leitura
// volta a ser a inteira (como antes). O carimbo do servidor usa a mesma regra de data do app.
import assert from "node:assert/strict";
import fs from "node:fs";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getCountFromServer, getDocs, query, setDoc, Timestamp, where } from "firebase/firestore";
import { historyBlockRanges, historyRangesFromBounds, learnedHistoryBlockBounds, listenCanonicalTripsForScope, periodBlockRanges, refineRangesByCount, splitRangesAtCuts } from "../src/application/trip/CanonicalTripRealtimeFirebaseAdapter";
import { getTripMetricDate } from "../src/lib/tripNormalizer";
import {
  getTripMetricDateResult,
  isTripMetricStampOnlyChange,
  tripMetricStamp,
  tripMetricStampIsCurrent,
  TRIP_METRIC_AT_QUERY_MARGIN_MS,
} from "../functions/src/tripMetricDate";
import type { TripReadCoverage } from "../src/lib/tripReadCoverage";

const STAMPED = "periodstamped01";
const PARTIAL = "periodpartial01";
const DAY = 86_400_000;
const at = (iso: string) => new Date(iso).getTime();

// 1. Carimbo: mesma data e mesma origem da regra do app, para cada forma de data guardada.
const shapes: Record<string, unknown>[] = [
  { simpleAutomation: true, proTimingAudit: { version: 1, capturedAt: "2026-12-10T12:00:00.000Z" }, completedAt: Timestamp.fromMillis(at("2026-12-11T00:00:00Z")) },
  { createdAtLocal: "2026-12-05T08:00:00.000Z", completedAt: Timestamp.fromMillis(at("2026-12-06T00:00:00Z")) },
  { completedAt: Timestamp.fromMillis(at("2026-11-20T10:00:00Z")) },
  { completedAt: { seconds: Math.floor(at("2026-10-02T10:00:00Z") / 1000), nanoseconds: 0 } },
  { serverValidatedAt: "2026-09-15T10:00:00Z" },
  { dataFechamento: "2026-08-01" },
  { createdAt: Timestamp.fromMillis(at("2026-07-07T07:00:00Z")) },
  { status: "completed" },
];
for (const shape of shapes) {
  const policy = getTripMetricDateResult(shape), stamp = tripMetricStamp(shape);
  assert.equal(stamp.metricAtMs, policy.valid ? policy.date.getTime() : 0);
  assert.equal(stamp.metricAtSource, policy.valid ? policy.source : null);
  const stamped = { ...shape, metricAt: Timestamp.fromMillis(stamp.metricAtMs), metricAtSource: stamp.metricAtSource, metricAtVersion: stamp.metricAtVersion };
  assert.equal(tripMetricStampIsCurrent(stamped), true, "carimbo atual não é regravado");
  assert.equal(tripMetricStampIsCurrent(shape), false, "viagem sem carimbo precisa de carimbo");
  assert.equal(isTripMetricStampOnlyChange(shape, stamped), true, "gravar só o carimbo é reconhecido pelos gatilhos");
  assert.equal(isTripMetricStampOnlyChange(stamped, { ...stamped, valorCents: 1 }), false, "outra mudança não é ignorada");
  assert.equal(isTripMetricStampOnlyChange(stamped, { ...stamped }), false, "sem mudança não é carimbo");
}
assert.equal(isTripMetricStampOnlyChange(undefined, { metricAt: 1 }), false, "criação nunca é ignorada");
assert.equal(tripMetricStampIsCurrent({ ...shapes[2], metricAt: Timestamp.fromMillis(1), metricAtSource: "completedAt", metricAtVersion: 1 }), false, "data trocada é recarimbada");
console.log("stamp policy: PASS", shapes.length, "shapes");

// 2. Viagens variadas: datas em todas as formas, três operações, algumas antigas. O "servidor" carimba em UTC e o
// "aparelho" filtra num fuso de +14 h: as datas locais sem fuso diferem entre os dois e nenhuma pode sumir.
const rand = (() => { let seed = 716138; return () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648; })();
const pad = (n: number) => String(n).padStart(2, "0");
function randomTrip(i: number, companyId: string) {
  const ms = at("2026-06-01T00:00:00Z") + Math.floor(rand() * 220 * DAY);
  const d = new Date(ms), kind = i % 9;
  const localNoZone = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00`;
  const base: Record<string, unknown> = {
    companyId, empresaId: companyId, driverId: "dono", motoristaId: "dono", status: "completed", valorCents: 100 + i,
    ...(i % 4 === 0 ? { jobId: ["J1", "J2", "J3"][i % 3] } : {}),
  };
  if (kind === 0) return { ...base, simpleAutomation: true, proTimingAudit: { version: 1, capturedAt: d.toISOString() } };
  if (kind === 1) return { ...base, createdAtLocal: localNoZone, completedAt: Timestamp.fromMillis(ms + 5 * DAY) };
  if (kind === 2) return { ...base, completedAtLocal: d.toISOString() };
  if (kind === 3) return { ...base, completedAt: Timestamp.fromMillis(ms) };
  if (kind === 4) return { ...base, serverValidatedAt: d.toISOString() };
  if (kind === 5) return { ...base, dataFechamento: d.toISOString().slice(0, 10) };
  if (kind === 6) return { ...base, offlineCreatedAt: localNoZone, createdAt: Timestamp.fromMillis(ms + 30 * DAY) };
  if (kind === 7) return { ...base, createdAt: Timestamp.fromMillis(ms) };
  return { ...base };
}
const N = 450;
const stampOnServer = (trip: Record<string, unknown>) => {
  const previous = process.env.TZ;
  process.env.TZ = "UTC";
  const stamp = tripMetricStamp(trip);
  process.env.TZ = previous;
  return { ...trip, metricAt: Timestamp.fromMillis(stamp.metricAtMs), metricAtSource: stamp.metricAtSource, metricAtVersion: stamp.metricAtVersion };
};
const env = await initializeTestEnvironment({ projectId: "demo-nvu-v36-4-staging", firestore: { rules: fs.readFileSync("firestore.rules", "utf8") } });
await env.withSecurityRulesDisabled(async ctx => {
  const db = ctx.firestore();
  for (const id of ["dono", "dono2", "estranho", "senior"]) await setDoc(doc(db, "users", id), { status: "active" });
  await setDoc(doc(db, "frotas", STAMPED), { ownerId: "dono", userId: "dono" });
  await setDoc(doc(db, "frotas", PARTIAL), { ownerId: "dono2", userId: "dono2" });
  for (let i = 0; i < N; i++) await setDoc(doc(db, "historico_viagens", `p${i}`), stampOnServer(randomTrip(i, STAMPED)));
  for (let i = 0; i < 12; i++) await setDoc(doc(db, "historico_viagens", `q${i}`), stampOnServer(randomTrip(i, PARTIAL)));
  // Viagem antiga ainda sem carimbo: a leitura por período não pode ser usada nesta empresa.
  await setDoc(doc(db, "historico_viagens", "q-unstamped"), { ...randomTrip(3, PARTIAL) });
});
process.env.TZ = "Pacific/Kiritimati";

type Read = { cov: TripReadCoverage; confirmed: boolean; trips: any[] };
const read = (uid: string, scope: Record<string, unknown>, token?: Record<string, unknown>, ms = 6000) => new Promise<Read>(resolve => {
  const firestore = env.authenticatedContext(uid, token).firestore() as never;
  let cov: TripReadCoverage | undefined; let confirmed = false; let trips: any[] = [];
  const stop = listenCanonicalTripsForScope(scope as never, (rows) => { trips = rows; }, () => undefined,
    { firestore, getCurrentUser: () => ({ uid }), readProjection: "history" }, c => { confirmed = c; }, c => { cov = c; });
  setTimeout(() => { stop(); resolve({ cov: cov!, confirmed, trips }); }, ms);
});
const idsIn = (trips: any[], start: number, end: number) => trips
  .filter(trip => { const t = getTripMetricDate(trip).getTime(); return Number.isFinite(t) && t >= start && t <= end; })
  .map(trip => String(trip.physicalDocumentId || trip.id)).sort();

// 1b. Blocos da leitura inteira (1.0.716): cobrem a linha do tempo inteira, sem buraco nem sobreposição, do mais novo
// ao mais antigo, com tamanho pela densidade da empresa.
for (const [oldestDaysAgo, total] of [[0, 1], [3, 5], [180, 2400], [400, 300], [2000, 50_000], [30, 100_000]] as const) {
  const now = at("2026-12-23T15:00:00Z"), oldest = now - oldestDaysAgo * DAY;
  const ranges = historyBlockRanges(oldest, now, total);
  assert.equal(ranges[0].toMs, undefined, "o bloco mais novo não tem fim (viagens novas e datas futuras)");
  assert.equal(ranges.at(-1)!.fromMs, undefined, "o último bloco não tem início (antes da mais antiga)");
  for (let i = 1; i < ranges.length; i++) assert.equal(ranges[i].toMs, ranges[i - 1].fromMs, "blocos contíguos");
  for (let i = 0; i < ranges.length - 1; i++) assert.ok(i === 0 || ranges[i].fromMs! < ranges[i].toMs!, "bloco não vazio");
  assert.ok(ranges.at(-2)!.fromMs! <= oldest, "a viagem mais antiga está coberta");
  assert.ok(ranges.length <= 50, `no máximo 48 blocos de período + o último (${ranges.length})`);
  const perDay = total / Math.max(1, oldestDaysAgo + 1);
  const days = (ranges[0].fromMs !== undefined && ranges.length > 2) ? (ranges[1].toMs! - ranges[1].fromMs!) / DAY : 0;
  if (days) assert.ok(Math.round(days) >= 7 && (Math.round(days) <= 8 || perDay * days <= 260 || ranges.length >= 40), `bloco de ${days} dias para ${perDay.toFixed(1)} viagens/dia`);
}
console.log("history blocks: PASS");

// 1b2. B154: blocos pelas datas reais (aprendidas na última leitura inteira). Cada viagem cai em exatamente um bloco,
// nenhum bloco passa de ~75 viagens daquela leitura (meses movimentados viram vários blocos) e a linha do tempo inteira
// continua coberta (viagens novas caem no primeiro bloco, sem fim; as anteriores à mais antiga, no último).
{
  const inRange = (ms: number, range: { fromMs?: number; toMs?: number }) => (range.fromMs === undefined || ms >= range.fromMs) && (range.toMs === undefined || ms < range.toMs);
  const burst = (count: number, startMs: number, spanMs: number) => Array.from({ length: count }, () => startMs + Math.floor(rand() * spanMs));
  const now = at("2026-12-23T15:00:00Z");
  const cases: number[][] = [
    [], [now], Array(500).fill(now - DAY), // todas no mesmo instante: um bloco só, sem bloco vazio
    [...burst(887, now - 200 * DAY, 20 * DAY), ...burst(613, now - 120 * DAY, 15 * DAY), ...burst(40, now - 400 * DAY, 200 * DAY), ...burst(145, now - 10 * DAY, 10 * DAY)],
    burst(20_000, now - 3 * 365 * DAY, 3 * 365 * DAY),
  ];
  for (const values of cases) {
    const bounds = learnedHistoryBlockBounds(values);
    for (let i = 1; i < bounds.length; i++) assert.ok(bounds[i] < bounds[i - 1], "limites do mais novo ao mais antigo");
    const ranges = historyRangesFromBounds(bounds);
    assert.equal(ranges[0].toMs, undefined); assert.equal(ranges.at(-1)!.fromMs, undefined);
    for (let i = 1; i < ranges.length; i++) assert.equal(ranges[i].toMs, ranges[i - 1].fromMs, "blocos contíguos");
    assert.ok(ranges.length <= 49, `no máximo 48 limites (${ranges.length})`);
    const counts = ranges.map(() => 0);
    for (const ms of [...values, now + 30 * DAY, 0]) {
      const hits = ranges.filter(range => inRange(ms, range)).length;
      assert.equal(hits, 1, "cada data em exatamente um bloco");
    }
    for (const ms of values) counts[ranges.findIndex(range => inRange(ms, range))]++;
    const target = Math.max(75, Math.ceil(values.length / 47));
    const distinct = new Set(values).size === values.length;
    if (distinct) assert.ok(Math.max(0, ...counts) <= target, `bloco de ${Math.max(...counts)} viagens (alvo ${target})`);
    if (values.length) assert.ok(counts.every((count, i) => count > 0 || i === 0 || i === ranges.length - 1), "nenhum bloco do meio vazio");
  }
}
console.log("learned history blocks: PASS");

// 1b3. B156: primeira leitura inteira do aparelho (sem blocos aprendidos). Os blocos pela média são divididos pelas
// contagens (sem baixar viagens): mesma linha do tempo, cada data em exatamente um bloco, nenhum bloco acima do alvo
// (75 desde a B171, com 15% de folga ao juntar vizinhos) quando há blocos e contagens sobrando; com limite de contagens ou erro, nada de errado é inventado.
{
  const inRange = (ms: number, range: { fromMs?: number; toMs?: number }) => (range.fromMs === undefined || ms >= range.fromMs) && (range.toMs === undefined || ms < range.toMs);
  const burst = (count: number, startMs: number, spanMs: number) => Array.from({ length: count }, () => startMs + Math.floor(rand() * spanMs));
  const now = at("2026-12-23T15:00:00Z");
  const scenarios: number[][] = [
    [...burst(887, now - 200 * DAY, 20 * DAY), ...burst(613, now - 120 * DAY, 15 * DAY), ...burst(40, now - 400 * DAY, 200 * DAY), ...burst(145, now - 10 * DAY, 10 * DAY), ...burst(656, now - 90 * DAY, 3 * DAY)],
    burst(300, now - 30 * DAY, 30 * DAY),
    [now - 5 * DAY],
  ];
  for (const values of scenarios) {
    const oldest = Math.min(...values);
    const base = historyBlockRanges(oldest, now, values.length);
    let counted = 0;
    const countRange = async (range: { fromMs?: number; toMs?: number }) => { counted++; return values.filter(ms => inRange(ms, range)).length; };
    const ranges = await refineRangesByCount(base, countRange, { nowMs: now });
    assert.equal(ranges[0].toMs, undefined, "o mais novo continua sem fim"); assert.equal(ranges.at(-1)!.fromMs, undefined, "o mais antigo continua sem início");
    for (let i = 1; i < ranges.length; i++) assert.equal(ranges[i].toMs, ranges[i - 1].fromMs, "blocos contíguos");
    for (let i = 1; i < ranges.length - 1; i++) assert.ok(ranges[i].fromMs! < ranges[i].toMs!, "nenhum bloco do meio invertido ou vazio no tempo");
    assert.ok(ranges.length <= 48, `${ranges.length} blocos`);
    for (const ms of [...values, now + 30 * DAY, 0]) assert.equal(ranges.filter(range => inRange(ms, range)).length, 1, "cada data em exatamente um bloco");
    const biggest = Math.max(...ranges.map(range => values.filter(ms => inRange(ms, range)).length));
    assert.ok(biggest <= 87, `maior bloco ${biggest} viagens (antes, pela média: ${Math.max(...base.map(range => values.filter(ms => inRange(ms, range)).length))})`);
    assert.ok(counted <= 96, `${counted} contagens`);
    // Vizinhos pequenos juntados: nenhum par de blocos contados vizinhos caberia junto no alvo.
    const sizes = ranges.map(range => values.filter(ms => inRange(ms, range)).length);
    for (let i = 1; i < ranges.length - 1; i++) if (i > 1 || ranges[0].fromMs !== undefined) assert.ok(sizes[i - 1] + sizes[i] > 86 || i === ranges.length - 1, `blocos ${i - 1} e ${i} (${sizes[i - 1]}+${sizes[i]}) caberiam juntos`);
    if (values === scenarios[0]) console.log("  primeira leitura:", base.length, "blocos pela média, maior", Math.max(...base.map(range => values.filter(ms => inRange(ms, range)).length)),
      "→", ranges.length, "blocos contados, maior", biggest, "|", counted, "contagens");
  }
  // Poucas contagens permitidas: para de dividir, a união continua a mesma.
  const values = scenarios[0];
  const base = historyBlockRanges(Math.min(...values), now, values.length);
  const few = await refineRangesByCount(base, async range => values.filter(ms => inRange(ms, range)).length, { nowMs: now, maxCounts: base.length });
  for (const ms of values) assert.equal(few.filter(range => inRange(ms, range)).length, 1, "limite de contagens: cada data em um bloco");
  // Contagem com erro: a promessa falha e quem chama usa os blocos pela média (como antes).
  await assert.rejects(refineRangesByCount(base, async () => { throw new Error("offline"); }, { nowMs: now }));
}
console.log("counted history blocks: PASS");

// 1c. Período longo (Relatórios: mês atual + 3 anteriores) em blocos de um mês; até ~40 dias, uma consulta só.
for (const [start, end, count] of [
  [at("2026-12-01T03:00:00Z"), at("2027-01-01T03:00:00Z"), 1],
  [at("2026-09-01T03:00:00Z"), at("2027-01-01T03:00:00Z"), 4],
  [at("2026-06-15T00:00:00Z"), at("2026-08-20T23:59:59.999Z"), 3],
  [at("2025-01-01T03:00:00Z"), at("2027-01-01T03:00:00Z"), 24],
] as const) {
  const blocks = periodBlockRanges(start, end);
  assert.equal(blocks.length, count, `${new Date(start).toISOString()}: ${blocks.length} blocos`);
  assert.equal(blocks[0].toMs, end, "o mais novo termina no fim do período");
  assert.equal(blocks.at(-1)!.fromMs, start, "o mais antigo começa no início do período");
  for (let i = 1; i < blocks.length; i++) assert.equal(blocks[i].toMs, blocks[i - 1].fromMs, "blocos contíguos");
  assert.ok(blocks.every(block => block.fromMs < block.toMs), "nenhum bloco vazio");
}
// 1d. B154: o período dividido nos cortes aprendidos cobre exatamente o mesmo intervalo, em blocos contíguos.
for (const [start, end] of [[at("2026-09-01T03:00:00Z"), at("2027-01-01T03:00:00Z")], [at("2026-12-01T03:00:00Z"), at("2027-01-01T03:00:00Z")]] as const) {
  const monthly = periodBlockRanges(start, end);
  const cuts = [start - DAY, start, end, end + DAY, ...Array.from({ length: 30 }, (_, i) => start + Math.floor((i + 0.5) * (end - start) / 30)), start + 3 * DAY, start + 3 * DAY];
  const split = splitRangesAtCuts(monthly, cuts);
  assert.equal(split[0].toMs, end); assert.equal(split.at(-1)!.fromMs, start);
  for (let i = 1; i < split.length; i++) assert.equal(split[i].toMs, split[i - 1].fromMs, "blocos contíguos");
  assert.ok(split.every(block => block.fromMs < block.toMs), "nenhum bloco vazio");
  assert.ok(split.length > monthly.length && split.length <= 48, `${split.length} blocos`);
  assert.deepEqual(splitRangesAtCuts(monthly, []), monthly, "sem cortes: como antes");
  assert.deepEqual(splitRangesAtCuts(monthly, Array.from({ length: 200 }, (_, i) => start + (i + 1) * 3_600_000)), monthly, "cortes demais: como antes");
}
console.log("period blocks: PASS");

// 3. Leitura inteira (referência). Com a data em todas as viagens ela é feita em blocos de período; o resultado tem de
// ser exatamente o da consulta única de antes.
const full = await read("dono", { companyId: STAMPED });
assert.equal(full.cov.status, "complete");
assert.equal(full.trips.length, N);
let singleQueryIds: string[] = [];
await env.withSecurityRulesDisabled(async ctx => {
  singleQueryIds = (await getDocs(query(collection(ctx.firestore(), "historico_viagens"), where("companyId", "==", STAMPED)))).docs.map(item => item.id).sort();
});
assert.equal(singleQueryIds.length, N);
assert.deepEqual(full.trips.map(trip => String(trip.physicalDocumentId || trip.id)).sort(), singleQueryIds, "blocos = consulta única");
console.log("full read", full.trips.length, "trips (blocos)");
// B156: o dono da empresa pode contar cada bloco (a primeira leitura inteira divide os blocos pelas contagens; negado,
// ela voltaria em silêncio aos blocos pela média, então a permissão é conferida aqui).
{
  const firestore = env.authenticatedContext("dono").firestore() as never;
  const count = (await getCountFromServer(query(collection(firestore, "historico_viagens"), where("companyId", "==", STAMPED),
    where("metricAt", ">=", Timestamp.fromMillis(0)), where("metricAt", "<", Timestamp.fromMillis(Date.now() + 365 * DAY))))).data().count;
  assert.equal(count, N, "contagem de um bloco permitida ao dono e exata");
}

// 3b. B154: a próxima abertura usa os blocos aprendidos (datas reais da última leitura); o resultado é o mesmo.
{
  const memory = new Map<string, string>();
  (globalThis as any).localStorage = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => { memory.set(k, String(v)); }, removeItem: (k: string) => { memory.delete(k); } };
  const metricMs = full.trips.map(trip => getTripMetricDate(trip).getTime());
  // Alvo pequeno de propósito (40 viagens): força muitos blocos nesta base de teste de 450 viagens.
  const bounds = learnedHistoryBlockBounds(metricMs, 40);
  assert.ok(bounds.length >= 8, `${bounds.length} limites`);
  memory.set("nvu.history-block-bounds.v1", JSON.stringify({ [`dono|${STAMPED}`]: { bounds, trips: metricMs.length, savedAt: Date.now() } }));
  const learned = await read("dono", { companyId: STAMPED });
  assert.equal(learned.cov.status, "complete");
  assert.deepEqual(learned.trips.map(trip => String(trip.physicalDocumentId || trip.id)).sort(), singleQueryIds, "blocos aprendidos = consulta única");
  // Limites estragados não são usados: volta aos blocos pela média, mesmo resultado.
  memory.set("nvu.history-block-bounds.v1", JSON.stringify({ [`dono|${STAMPED}`]: { bounds: [1, 2, "x"] } }));
  const broken = await read("dono", { companyId: STAMPED });
  assert.deepEqual(broken.trips.map(trip => String(trip.physicalDocumentId || trip.id)).sort(), singleQueryIds, "limites inválidos = blocos pela média");
  delete (globalThis as any).localStorage;
  console.log("learned blocks read", learned.trips.length, "trips,", bounds.length + 1, "blocos");
}

// 4. Por período: os mesmos ids que a leitura inteira dá para o período, em meses, semanas e períodos personalizados.
const windows: [string, number, number][] = [
  ["dezembro", at("2026-12-01T00:00:00Z"), at("2026-12-31T23:59:59.999Z")],
  ["novembro", at("2026-11-01T03:00:00Z"), at("2026-12-01T02:59:59.999Z")],
  ["semana", at("2026-10-05T03:00:00Z"), at("2026-10-12T02:59:59.999Z")],
  ["um dia", at("2026-09-09T00:00:00Z"), at("2026-09-09T23:59:59.999Z")],
  ["personalizado", at("2026-06-15T00:00:00Z"), at("2026-08-20T23:59:59.999Z")],
  ["relatórios (4 meses em blocos)", at("2026-09-01T03:00:00Z"), at("2027-01-01T02:59:59.999Z")],
];
for (const [label, start, end] of windows) {
  const windowed = await read("dono", { companyId: STAMPED, metricWindow: { startMs: start, endMs: end } });
  const expected = idsIn(full.trips, start, end), actual = idsIn(windowed.trips, start, end);
  console.log(label, JSON.stringify({ status: windowed.cov.status, downloaded: windowed.trips.length, inPeriod: actual.length, metricWindow: windowed.cov.metricWindow }));
  assert.equal(windowed.cov.status, "complete", `${label}: completa`);
  assert.equal(windowed.confirmed, true);
  assert.equal(windowed.cov.metricWindow?.windowedSources, 1, `${label}: lida por período`);
  assert.deepEqual(actual, expected, `${label}: mesmas viagens do período que a leitura inteira`);
  assert.ok(windowed.trips.length < N, `${label}: baixou menos que a empresa inteira`);
  const margin = TRIP_METRIC_AT_QUERY_MARGIN_MS + DAY;
  for (const trip of windowed.trips) {
    const t = tripMetricStamp(trip).metricAtMs;
    assert.ok(t >= start - margin && t <= end + margin, `${label}: só viagens do período e da margem`);
  }
}

// 4b. B154: com cortes aprendidos (meses movimentados divididos), cada período dá exatamente as mesmas viagens.
{
  const memory = new Map<string, string>();
  (globalThis as any).localStorage = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => { memory.set(k, String(v)); }, removeItem: (k: string) => { memory.delete(k); } };
  const cuts = learnedHistoryBlockBounds(full.trips.map(trip => getTripMetricDate(trip).getTime()), 12);
  memory.set("nvu.history-block-bounds.v1", JSON.stringify({ [`dono|${STAMPED}`]: { cuts: cuts.slice(0, 96), savedAt: Date.now() } }));
  for (const [label, start, end] of windows) {
    const windowed = await read("dono", { companyId: STAMPED, metricWindow: { startMs: start, endMs: end } });
    assert.equal(windowed.cov.status, "complete", `${label} (cortes): completa`);
    assert.equal(windowed.cov.metricWindow?.windowedSources, 1, `${label} (cortes): lida por período`);
    assert.deepEqual(idsIn(windowed.trips, start, end), idsIn(full.trips, start, end), `${label} (cortes): mesmas viagens`);
  }
  delete (globalThis as any).localStorage;
  console.log("períodos com cortes aprendidos: PASS", cuts.length, "cortes");
}

// 5. Empresa com uma viagem sem carimbo: a contagem prova que falta, e a leitura volta a ser inteira (como antes).
const partialFull = await read("dono2", { companyId: PARTIAL });
const partial = await read("dono2", { companyId: PARTIAL, metricWindow: { startMs: at("2026-12-01T00:00:00Z"), endMs: at("2026-12-31T23:59:59Z") } });
console.log("sem carimbo", JSON.stringify({ status: partial.cov.status, rows: partial.trips.length, metricWindow: partial.cov.metricWindow }));
assert.equal(partial.cov.status, "complete");
assert.equal(partial.cov.metricWindow?.windowedSources, 0);
assert.equal(partial.cov.metricWindow?.fallbackSources, 1, "lida inteira");
assert.equal(partial.trips.length, partialFull.trips.length, "nenhuma viagem some");

// 6. Por operação: todas as viagens das operações pedidas, inclusive as antigas; nada de outras operações.
// (O esperado vem do que foi gravado: jobId do documento.)
const seededJob = (i: number) => (i % 4 === 0 ? ["J1", "J2", "J3"][i % 3] : "");
const seededIdsOf = (jobIds: string[]) => Array.from({ length: N }, (_, i) => i).filter(i => jobIds.includes(seededJob(i))).map(i => `p${i}`).sort();
const physicalIds = (trips: any[]) => trips.map(trip => String(trip.physicalDocumentId || trip.id)).sort();
for (const jobIds of [["J1"], ["J2", "J3"], ["J1", "J2", "J3"]]) {
  const byJob = await read("dono", { companyId: STAMPED, jobIds });
  const expected = seededIdsOf(jobIds), actual = physicalIds(byJob.trips);
  console.log("operações", jobIds.join("+"), JSON.stringify({ status: byJob.cov.status, rows: actual.length, operationScope: byJob.cov.operationScope }));
  assert.equal(byJob.cov.status, "complete");
  assert.ok(expected.length > 0);
  assert.deepEqual(actual, expected, "todas as viagens das operações, e só elas");
  // Os mesmos objetos que a leitura inteira entrega para esses documentos.
  const fullById = new Map(full.trips.map(trip => [String(trip.physicalDocumentId || trip.id), trip]));
  for (const trip of byJob.trips) {
    const other = fullById.get(String(trip.physicalDocumentId || trip.id));
    // O normalizador preenche estes campos com a hora da leitura quando a viagem não os tem gravados.
    const readTime = new Set(["clientRequestId", "idempotencyKey", "createdAt", "updatedAt", "clientUpdatedAt"]);
    const diff = Object.keys({ ...trip, ...other }).filter(key => JSON.stringify(trip[key]) !== JSON.stringify(other?.[key]))
      .filter(key => !(readTime.has(key) && trip.metricAtSource !== key));
    assert.deepEqual(diff, [], "mesma viagem normalizada");
  }
}
// Mais de 30 operações: várias consultas (o "in" do Firestore aceita 30 valores), ainda completa e exata.
const many = ["J1", ...Array.from({ length: 40 }, (_, i) => `X${i}`), "J3"];
const byMany = await read("dono", { companyId: STAMPED, jobIds: many });
assert.equal(byMany.cov.status, "complete");
assert.equal(byMany.cov.operationScope?.queries, 2);
assert.deepEqual(physicalIds(byMany.trips), seededIdsOf(["J1", "J3"]));

// 7. Painel Sênior (alias coberto) e sem acesso.
const senior = await read("senior", { companyId: STAMPED, metricWindow: { startMs: at("2026-12-01T00:00:00Z"), endMs: at("2026-12-31T23:59:59Z") } }, { senior: true });
assert.equal(senior.cov.status, "complete");
assert.equal(senior.cov.legacyAliasCovered, 1);
assert.deepEqual(idsIn(senior.trips, at("2026-12-01T00:00:00Z"), at("2026-12-31T23:59:59Z")), idsIn(full.trips, at("2026-12-01T00:00:00Z"), at("2026-12-31T23:59:59Z")));
const stranger = await read("estranho", { companyId: STAMPED, metricWindow: { startMs: at("2026-12-01T00:00:00Z"), endMs: at("2026-12-31T23:59:59Z") } });
assert.notEqual(stranger.cov.status, "complete");
assert.equal(stranger.trips.length, 0);
const strangerJobs = await read("estranho", { companyId: STAMPED, jobIds: ["J1"] });
assert.notEqual(strangerJobs.cov.status, "complete");
assert.equal(strangerJobs.trips.length, 0);
console.log("history-period-read: PASS");
await env.cleanup();
process.exit(0);
