import { useEffect, useMemo, useState } from "react";
import type { ManagementOperation } from "../components/admin/management/ManagementOperationCard";
import { useOptionalAutomaticOperations } from "../contexts/AutomaticOperationsProvider";
import { useOperationalStore } from "../context/AppContext";
import { planOf } from "../lib/intelligenceBoard";
import { cachedCatalog, readCatalogCache, writeCatalogCache } from "../lib/operationalQueueCache";
import { bodyLabel, labels } from "../../functions/src/intelligenceModel";
import type { QueueCatalog } from "../../functions/src/operationalQueueModel";

export type JobSequence = { /** até duas, na ordem do motorista */ next: { id: string; name: string }[]; left: number };
/** "Carreta · Sider" vira "Sider". */
const plain = (name: string) => { const label = Object.values(labels).find((l) => name.startsWith(l + " · ")); return label ? bodyLabel(name.slice(label.length + 3)) : name; };

/**
 * O que cada motorista tem na fila depois do trabalho atual. Abre com o catálogo guardado e confere com o servidor em segundo plano;
 * sem catálogo (sem permissão, sem conexão) a página continua a mesma, só sem a sequência.
 */
export function useJobSequences(operations: ManagementOperation[]): ReadonlyMap<string, JobSequence> {
  const api = useOptionalAutomaticOperations(), { jobs } = useOperationalStore(), scope = api?.scopeKey || "", load = api?.loadCatalog;
  const [catalog, setCatalog] = useState<QueueCatalog | undefined>(() => cachedCatalog(scope)), some = operations.length > 0;
  useEffect(() => {
    if (!scope || !load || !some) return;
    let live = true; const known = cachedCatalog(scope); setCatalog(known);
    if (!known) void readCatalogCache(scope).then((saved) => { if (live && saved) setCatalog((now) => now || saved); });
    void load().then((fresh) => { void writeCatalogCache(scope, fresh); if (live) setCatalog(fresh); }).catch(() => undefined);
    return () => { live = false; };
  }, [scope, load, some]);
  return useMemo(() => {
    const out = new Map<string, JobSequence>(); if (!catalog) return out;
    const names = new Map(catalog.contracts.map((c) => [c.id, plain(c.name || "Operação")]));
    for (const op of operations) {
      if (!op.driverId || op.partnership || op.companyId !== catalog.companyId) continue;
      const job = (jobs as Record<string, any>[]).find((row) => row.id === op.id), now = String(job?.contractId || job?.contratoId || ""), plan = planOf(catalog, op.driverId, jobs as Record<string, any>[]);
      const rest = plan.ids.filter((id) => id !== now && !plan.finished.has(id));
      if (rest.length) out.set(op.id, { next: rest.slice(0, 2).map((id) => ({ id, name: names.get(id) || "Operação" })), left: rest.length });
    }
    return out;
  }, [catalog, operations, jobs]);
}
