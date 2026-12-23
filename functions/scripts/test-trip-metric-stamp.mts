// B138: carimbo `metricAt` no servidor (gatilho e preenchimento único das viagens antigas), contra o emulador do
// Firestore com o Admin SDK. Confere: a data gravada é a da regra do app; o gatilho converge sem laço; o preenchimento
// só conta no modo de ensaio, é retomável e não regrava o que já está certo; os outros gatilhos ignoram o carimbo.
import assert from "node:assert/strict";
import fs from "node:fs";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import * as functions from "firebase-functions/v1";
import { runTripMetricBackfillPage, stampTripMetricAtOnWrite } from "../src/tripMetricStamp";
import { getTripMetricDateResult, tripMetricStampIsCurrent } from "../src/tripMetricDate";

assert.ok(process.env.FIRESTORE_EMULATOR_HOST, "só roda no emulador");
// Os módulos do servidor já iniciam o app padrão ao serem importados.
if (!getApps().length) initializeApp({ projectId: "demo-nvu-v36-4-staging" });
const db = getFirestore();
const col = db.collection("historico_viagens");
const at = (iso: string) => new Date(iso).getTime();

const trips: Record<string, Record<string, unknown>> = {
  pro: { companyId: "c1", simpleAutomation: true, proTimingAudit: { version: 1, capturedAt: "2026-12-10T12:00:00.000Z" }, completedAt: Timestamp.fromMillis(at("2026-12-11T00:00:00Z")) },
  local: { companyId: "c1", createdAtLocal: "2026-12-05T08:00:00.000Z", completedAt: Timestamp.fromMillis(at("2026-12-06T00:00:00Z")) },
  closed: { companyId: "c1", completedAt: Timestamp.fromMillis(at("2026-11-20T10:00:00Z")) },
  legacyDate: { companyId: "c1", dataFechamento: "2026-08-01" },
  created: { companyId: "c1", createdAt: Timestamp.fromMillis(at("2026-07-07T07:00:00Z")) },
  noDate: { companyId: "c1", status: "completed" },
};
for (const [id, data] of Object.entries(trips)) await col.doc(id).set(data);

// 1. Preenchimento em modo de ensaio: conta e não grava nada.
const dry = await runTripMetricBackfillPage(db, { dryRun: true, pageSize: 4, cursor: "" });
assert.deepEqual({ scanned: dry.scanned, needing: dry.needingStamp, stamped: dry.stamped, cursor: !!dry.nextCursor }, { scanned: 4, needing: 4, stamped: 0, cursor: true });
for (const id of Object.keys(trips)) assert.equal((await col.doc(id).get()).get("metricAt"), undefined, "ensaio não grava");

// 2. Preenchimento real em páginas, retomando pelo cursor, até o fim.
let cursor = "", pages = 0, stamped = 0;
for (;;) {
  const page = await runTripMetricBackfillPage(db, { dryRun: false, pageSize: 4, cursor });
  pages++; stamped += page.stamped;
  if (!page.nextCursor) break;
  cursor = page.nextCursor;
}
assert.equal(pages, 2);
assert.equal(stamped, Object.keys(trips).length);
for (const [id, original] of Object.entries(trips)) {
  const snap = await col.doc(id).get(), data = snap.data()!;
  const policy = getTripMetricDateResult(original);
  assert.equal(data.metricAtVersion, 1);
  assert.equal(data.metricAtSource, policy.valid ? policy.source : null, `${id}: origem da data`);
  assert.equal((data.metricAt as Timestamp).toMillis(), policy.valid ? policy.date.getTime() : 0, `${id}: mesma data da regra do app`);
  for (const [key, value] of Object.entries(original)) assert.deepEqual(data[key], value, `${id}.${key} intacto`);
}
// Repetir não regrava nada.
const again = await runTripMetricBackfillPage(db, { dryRun: false, pageSize: 400, cursor: "" });
assert.equal(again.needingStamp, 0);
assert.equal(again.stamped, 0);

// 3. Gatilho: viagem nova sem carimbo é carimbada; com carimbo atual não escreve; trocar a data recarimba.
const runTrigger = async (id: string, before?: FirebaseFirestore.DocumentSnapshot) => {
  const after = await col.doc(id).get();
  const empty = { exists: false, data: () => undefined, ref: col.doc(id) } as unknown as FirebaseFirestore.DocumentSnapshot;
  await (stampTripMetricAtOnWrite as unknown as { run: (c: unknown, ctx: unknown) => Promise<unknown> })
    .run(functions.Change.fromObjects(before || empty, after), { params: { tripId: id } });
  return col.doc(id).get();
};
await col.doc("fresh").set({ companyId: "c1", completedAt: Timestamp.fromMillis(at("2026-12-20T10:00:00Z")) });
const fresh = await runTrigger("fresh");
assert.equal((fresh.get("metricAt") as Timestamp).toMillis(), at("2026-12-20T10:00:00Z"));
assert.equal(fresh.get("metricAtSource"), "completedAt");
const unchanged = await runTrigger("fresh", fresh);
assert.equal(unchanged.updateTime!.toMillis(), fresh.updateTime!.toMillis(), "carimbo atual: o gatilho não escreve (sem laço)");
await col.doc("fresh").update({ completedAt: Timestamp.fromMillis(at("2026-12-21T10:00:00Z")) });
const moved = await runTrigger("fresh", unchanged);
assert.equal((moved.get("metricAt") as Timestamp).toMillis(), at("2026-12-21T10:00:00Z"), "data trocada: recarimbada");
// Viagem mudou de novo antes do carimbo: o gatilho desiste (a nova escrita terá o próprio evento) sem erro.
await col.doc("race").set({ companyId: "c1", completedAt: Timestamp.fromMillis(at("2026-12-01T10:00:00Z")) });
const staleAfter = await col.doc("race").get();
await col.doc("race").update({ valorCents: 5 });
await (stampTripMetricAtOnWrite as unknown as { run: (c: unknown, ctx: unknown) => Promise<unknown> })
  .run(functions.Change.fromObjects({ exists: false, data: () => undefined } as never, staleAfter), { params: { tripId: "race" } });
assert.equal((await col.doc("race").get()).get("metricAt"), undefined, "escrita concorrente não é sobrescrita");
const raceFinal = await runTrigger("race");
assert.equal(tripMetricStampIsCurrent(raceFinal.data()!), true, "o evento seguinte carimba");
// Viagem apagada: nada a fazer.
await col.doc("race").delete();
await runTrigger("race");
assert.equal((await col.doc("race").get()).exists, false);

// 4. Todo gatilho de historico_viagens (fora o do carimbo) ignora a escrita que só carimbou, na primeira instrução.
const guarded = ["competitions", "rewards", "partnerships", "rankingAggregates", "nvuNewsBackfill", "achievements", "reconcileOperationProjectionOnTripWrite"];
const found: string[] = [];
for (const file of fs.readdirSync("functions/src").filter(name => name.endsWith(".ts"))) {
  const source = fs.readFileSync(`functions/src/${file}`, "utf8");
  for (const match of source.matchAll(/historico_viagens\/\{tripId\}"\)\s*\.on(?:Write|Update|Create)\(async[^{]*\{\s*\n([^\n]*\n[^\n]*)/g)) {
    found.push(file.replace(/\.ts$/, ""));
    assert.match(match[1], /isTripMetricStampOnlyChange\(/, `${file}: guarda na primeira instrução`);
  }
}
assert.deepEqual([...new Set(found)].sort(), [...guarded].sort(), "todos os gatilhos da coleção têm a guarda");
console.log("trip-metric-stamp: PASS");
process.exit(0);
