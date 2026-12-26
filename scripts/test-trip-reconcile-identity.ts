/** B172: a viagem reconciliada é a mesma enquanto a viagem lida for a mesma, com o mesmo conteúdo de antes. */
import assert from "node:assert/strict";
import { getTripLifecycle, reconcileTrips } from "../src/lib/tripReconciliationEngine";
import { getCanonicalTripId } from "../src/lib/tripCanonicalStore";

/** Cópia da versão anterior (sempre um objeto novo). */
function before(...sources: any[][]): any[] {
  const map = new Map<string, any>();
  for (const list of sources.flat()) {
    if (!list) continue;
    const id = getCanonicalTripId(list);
    if (!id) continue;
    if (getTripLifecycle(list) === "DELETED") { map.delete(id); continue; }
    const previous = map.get(id);
    map.set(id, previous ? { ...previous, ...list, tripLifecycleStatus: getTripLifecycle(list) } : { ...list, tripLifecycleStatus: getTripLifecycle(list) });
  }
  return Array.from(map.values());
}
const rows: any[] = [
  { id: "a", status: "concluida", valor: 10 }, { id: "b", status: "DELETED" }, { id: "c", offlineSyncStatus: "pending_sync" },
  { id: "a", valor: 12, extra: true }, { valor: 1 }, null, { id: "d", tripState: "CANCELLED" }, { id: "e", tripLifecycleStatus: "SERVER_RECEIVED" },
];
assert.deepEqual(reconcileTrips(rows), before(rows));
assert.deepEqual(reconcileTrips(rows.slice(3), rows.slice(0, 3)), before(rows.slice(3), rows.slice(0, 3)));
const [first] = reconcileTrips([rows[0]]), [again] = reconcileTrips([rows[0]]), [changed] = reconcileTrips([{ ...rows[0], valor: 11 }]);
assert.equal(first, again); // a mesma viagem lida: o mesmo objeto (o que foi calculado para ela continua valendo)
assert.notEqual(first, rows[0]);
assert.notEqual(changed, first);
assert.equal(changed.valor, 11);
assert.equal(first.valor, 10); // a mescla de duas leituras da mesma viagem não altera o objeto guardado
console.log("trip-reconcile-identity: PASS");
