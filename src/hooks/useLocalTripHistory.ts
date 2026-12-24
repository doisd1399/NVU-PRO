import { useEffect, useMemo, useRef, useState } from "react";
import { syncEngine } from "../services/sync/SyncEngine";
import { pendingRegistrationHistoryRows } from "../lib/pendingHistoryTrips";
import { isDefinitelyOffline } from "../lib/connectivity";
import { onAuthTeardown, isAuthTeardownActive } from "../lib/authLifecycle";

export function useLocalTripHistory(companyId: string, jobId?: string, ownerId?: string,
  source: Pick<typeof syncEngine, "getOwnedHistoryRegistrations"> = syncEngine) {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setRevision(value => value + 1);
    const events = ["nvu-canonical-trip-queued", "nvu-trip-sync-state-changed", "nvu-canonical-trip-updated", "nvu:canonical-trip-updated", "storage", "online", "offline"];
    events.forEach(event => window.addEventListener(event, refresh));
    const stop = onAuthTeardown(refresh);
    refresh();
    return () => { stop(); events.forEach(event => window.removeEventListener(event, refresh)); };
  }, [companyId, jobId, ownerId]);
  // 1.0.716 B151: the effect above runs again every time a retained page is shown (React Activity), and each refresh
  // used to return a new array even with the same rows (or a new `[]`). The whole history pipeline (filters, money,
  // numbering) depends on this array, so every return to Histórico/Atividade recomputed everything in the frame after
  // the swipe. Same content keeps the same array.
  const previous = useRef<{ key: string; rows: ReturnType<typeof pendingRegistrationHistoryRows> }>({ key: "[]", rows: EMPTY_ROWS });
  return useMemo(() => {
    void revision;
    let rows: ReturnType<typeof pendingRegistrationHistoryRows> = EMPTY_ROWS;
    if (companyId && !isAuthTeardownActive()) {
      try { rows = pendingRegistrationHistoryRows(source.getOwnedHistoryRegistrations(companyId, jobId), isDefinitelyOffline()); }
      catch { rows = EMPTY_ROWS; } // A damaged journal is diagnosed separately; history remains readable.
    }
    let key: string;
    try { key = rows.length ? JSON.stringify(rows) : "[]"; } catch { key = `${Math.random()}`; }
    if (key === previous.current.key) return previous.current.rows;
    previous.current = { key, rows };
    return rows;
  }, [companyId, jobId, ownerId, revision, source]);
}

const EMPTY_ROWS: ReturnType<typeof pendingRegistrationHistoryRows> = [];
