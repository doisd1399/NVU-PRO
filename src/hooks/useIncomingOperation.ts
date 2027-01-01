import { useEffect, useRef, useState } from "react";
import { useOptionalAutomaticOperations } from "../contexts/AutomaticOperationsProvider";
import { useOperationalStore, useSessionStore } from "../context/AppContext";
import { driverQueuePresentation, reconcileQueueViewWithJobs } from "../lib/driverQueuePresentation";
import { incomingFrom, type Incoming } from "../lib/incomingOperation";

/** Conferindo por mais tempo que isto (servidor lento), a tela volta a oferecer o pedido manual; se a resposta vier depois, ela ainda aparece. */
const PATIENCE = 12_000;

/** A próxima operação da fila, entregue na tela da operação que acabou de terminar assim que o servidor a confirma. */
export function useIncomingOperation({ open, jobId, blocked, onStarted }: { open: boolean; jobId: string; blocked: boolean; onStarted: () => void }): Incoming | undefined {
  const api = useOptionalAutomaticOperations(), { startAutomaticOperation, jobs } = useOperationalStore(), { currentUser, activeCompanyId } = useSessionStore();
  const [tired, setTired] = useState(false), starting = useRef(false);
  const view = open && !blocked && api ? reconcileQueueViewWithJobs(api.view, jobs, currentUser?.id, activeCompanyId) : null;
  const found = incomingFrom(view, { finishedJobId: jobId, fresh: !!api?.fresh, offline: !!api?.offline, offlineAvailable: !!api?.offlineAvailable, failed: !!api?.error, pending: !!api?.localCommandPending });
  const checking = found === "checking";
  useEffect(() => { setTired(false); if (!checking) return; const timer = window.setTimeout(() => setTired(true), PATIENCE); return () => window.clearTimeout(timer); }, [checking]);
  if (!found || !view) return undefined;
  if (found === "checking") return tired ? undefined : { state: "checking" };
  const next = view.next!, { count } = driverQueuePresentation(view);
  return { state: "ready", ...found, count, start: async (vehicleId) => {
    if (starting.current) return;
    starting.current = true;
    try { await startAutomaticOperation(next, vehicleId); onStarted(); void api!.refresh(); } catch (error) { void api!.refresh(); throw error; } finally { starting.current = false; }
  } };
}
