import assert from "node:assert/strict";
const { getTripFinishedAtMs, findPreviousTripFinish, formatFinishInterval } = await import("../src/lib/tripHistoryEngine");

const base = { companyId: "c1", recordStatus: "concluida", valor: 100, simpleAutomation: true };
const t = (id: string, driverId: string, capturedAt: string, extra: Record<string, unknown> = {}) =>
  ({ ...base, id, driverId, motoristaId: driverId, proTimingAudit: { capturedAt: Date.parse(capturedAt) }, data: capturedAt, ...extra });

const a = t("a", "d1", "2026-12-20T10:00:00Z");
const b = t("b", "d1", "2026-12-20T10:42:15Z");
const c = t("c", "d1", "2026-12-20T11:30:00Z");
const other = t("x", "d2", "2026-12-20T11:20:00Z");
const deleted = t("del", "d1", "2026-12-20T11:10:00Z", { deleted: true, recordStatus: "excluida" });
const trips = [c, other, b, a, deleted];

assert.equal(getTripFinishedAtMs(b), Date.parse("2026-12-20T10:42:15Z"), "PRO usa a captura original");
assert.equal(getTripFinishedAtMs({ ...base, id: "s", simpleReceiptCapturedAt: "2026-12-20T09:00:00Z" }), Date.parse("2026-12-20T09:00:00Z"));

const prevB = findPreviousTripFinish(trips, b);
assert.equal(prevB?.trip.id, "a", "anterior de b é a");
assert.equal(formatFinishInterval(Date.parse("2026-12-20T10:42:15Z") - prevB!.finishedAtMs), "42 min 15 s");

const prevC = findPreviousTripFinish(trips, c);
assert.equal(prevC?.trip.id, "b", "ignora outro motorista e viagem excluída");
assert.equal(formatFinishInterval(Date.parse(c.data) - prevC!.finishedAtMs), "47 min 45 s");

assert.equal(findPreviousTripFinish(trips, a), null, "primeira viagem não tem anterior");
assert.equal(formatFinishInterval(3 * 3600e3 + 5 * 60e3), "3 h 5 min");
assert.equal(formatFinishInterval(26 * 3600e3), "1 d 2 h 0 min");
assert.equal(formatFinishInterval(9e3), "9 s");
console.log("pro-finish-interval-712: PASS");
