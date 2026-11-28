import { doc, getDoc, runTransaction, serverTimestamp, collection, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import { db } from "../lib/firebase";
import { adoptDurable, durableEquals, memoryDocId, mergeDurable, toDurable, type DurableMemory } from "../lib/assistant/memorySync";
import type { AssistantMemory } from "../lib/assistant/memory";
import { type JournalEvent, type JournalType, JOURNAL_TYPES } from "../lib/assistant/journal";

/** Leitura da cópia remota (uma vez) e união com a local. Falha de rede/permissão nunca atrapalha o assistente: continua com a cópia local. */
export async function pullAssistantMemory(memory: AssistantMemory): Promise<boolean> {
  const accountId = memory.scope.accountId; if (!accountId) return false;
  try {
    const snap = await getDoc(doc(db, "assistantMemory", memoryDocId(accountId, memory.data.scopeKey)));
    if (!snap.exists()) return false;
    const remote = snap.data() as DurableMemory;
    const local = toDurable(accountId, memory.data), merged = mergeDurable(local, remote);
    if (durableEquals(merged, local)) return false;
    memory.data = adoptDurable(memory.data, merged); memory.save();
    return true;
  } catch { return false; }
}

/** Grava a união (transação: lê a remota, une, escreve). Dois aparelhos gravando ao mesmo tempo convergem pela regra de união. */
export async function pushAssistantMemory(memory: AssistantMemory): Promise<boolean> {
  const accountId = memory.scope.accountId; if (!accountId) return false;
  const ref = doc(db, "assistantMemory", memoryDocId(accountId, memory.data.scopeKey));
  try {
    const merged = await runTransaction(db, async tx => {
      const snap = await tx.get(ref), remote = snap.exists() ? snap.data() as DurableMemory : null;
      const local = toDurable(accountId, memory.data), out = mergeDurable(local, remote);
      if (remote && durableEquals(out, remote)) return out;   // nada a gravar: a cópia remota já tem tudo
      const next = { ...out, rev: (remote?.rev ?? 0) + 1, updatedAtMs: Date.now() };
      tx.set(ref, { ...next, updatedAt: serverTimestamp() });
      return next;
    });
    memory.data = adoptDurable(memory.data, merged); memory.save();
    return true;
  } catch { return false; }
}

export type JournalPage = { events: JournalEvent[]; coverageSinceMs: number | null; complete: boolean };
/**
 * Acontecimentos REGISTRADOS depois da referência (pela hora do registro, não da ocorrência: um fato que aconteceu antes mas só foi
 * gravado depois, por sincronização atrasada, também aparece). Administrador lê os da empresa; motorista lê os dele.
 * Nada de varrer o histórico: no máximo `pageSize` por chamada, só quando a pessoa pede.
 */
export async function loadJournal(input: { role: "admin" | "driver"; uid: string; companyId: string; sinceMs: number; pageSize?: number }): Promise<JournalPage> {
  const { role, uid, companyId, sinceMs, pageSize = 60 } = input;
  const base = role === "admin" ? where("companyId", "==", companyId) : where("driverId", "==", uid);
  const [rows, coverage] = await Promise.all([
    getDocs(query(collection(db, "assistantEvents"), base, where("recordedAtMs", ">", sinceMs), orderBy("recordedAtMs"), limit(pageSize))),
    getDoc(doc(db, "assistantEventCoverage", companyId)).catch(() => null),
  ]);
  const events: JournalEvent[] = [];
  for (const row of rows.docs) {
    const d = row.data() as Record<string, unknown>;
    if (!JOURNAL_TYPES.includes(d.type as JournalType) || typeof d.at !== "number") continue;
    events.push({ id: row.id, type: d.type as JournalType, workId: String(d.workId || ""), companyId: String(d.companyId || ""), driverId: String(d.driverId || ""), actorId: String(d.actorId || ""),
      at: d.at, name: String(d.name || ""), fromDueMs: (d.fromDueMs as number | null) ?? null, toDueMs: (d.toDueMs as number | null) ?? null, dueMs: (d.dueMs as number | null) ?? null, total: (d.total as number | null) ?? null, recordedAt: (d.recordedAtMs as number | null) ?? null, source: "server" });
  }
  const since = coverage && coverage.exists() ? Number((coverage.data() as { sinceMs?: number }).sinceMs) : null;
  return { events, coverageSinceMs: Number.isFinite(since as number) ? since : null, complete: rows.size < pageSize };
}
