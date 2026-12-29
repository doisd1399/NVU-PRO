import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { orderQueueContracts, type QueueCatalog, type QueueSettings } from "../../functions/src/operationalQueueModel";
import type { QueueMutation, QueueMutationResult } from "../application/operation/OperationalQueueClient";

type Save = (input: Omit<QueueMutation, "companyId">) => Promise<QueueMutationResult>;
/** Espera curta para juntar vários arrastes seguidos em uma gravação só. */
const WAIT_MS = 600;

/**
 * Ordem das filas e das operações: a tela muda na hora e a gravação segue em segundo plano, uma por vez, sempre com a
 * revisão mais nova. Se o servidor recusar, a ordem confirmada volta (reload). Quem grava outra coisa chama `flush` antes.
 */
export function useQueueOrder({ catalog, setCatalog, save, reload, onError, scopeKey }: {
  catalog: QueueCatalog | null | undefined; setCatalog: (catalog: QueueCatalog) => void; save: Save;
  reload: () => Promise<unknown>; onError: (error: unknown) => void; scopeKey: string;
}) {
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  /** Qual lista mudou por último: só ela mostra "Salvando ordem…". */
  const [touched, setTouched] = useState("");
  const at = useRef(catalog); at.current = catalog;
  const port = useRef({ setCatalog, save, reload, onError }); port.current = { setCatalog, save, reload, onError };
  /** "" = ordem entre as filas; senão, o id da fila cujas operações mudaram. */
  const sender = useRef(save), dirty = useRef(new Set<string>()), timer = useRef(0), chain = useRef<Promise<void>>(Promise.resolve()), alive = useRef(true);

  const put = (next: QueueCatalog) => { at.current = next; if (alive.current) port.current.setCatalog(next); };
  const note = (next: "idle" | "saving" | "saved") => { if (alive.current) setState(next); };

  const flush = useCallback((): Promise<void> => {
    window.clearTimeout(timer.current); timer.current = 0;
    if (!dirty.current.size) return chain.current;
    const send = sender.current;
    chain.current = chain.current.then(async () => {
      note("saving");
      try {
        while (dirty.current.size) {
          const [key] = dirty.current, now = at.current;
          dirty.current.delete(key);
          if (!now) return;
          const queue = now.settings.queues.find((q) => q.id === key);
          if (key && !queue) continue;
          const result = await send(key
            ? { action: "saveQueue", expectedRevision: now.settings.revision, queue: { ...queue, driverIds: queue!.driverIds.filter((id) => now.drivers.some((d) => d.id === id)) }, folderToken: now.folders.find((f) => f.id === queue!.folderId)?.token }
            : { action: "reorderQueues", expectedRevision: now.settings.revision, queueIds: now.settings.queues.filter((q) => q.state !== "archived").map((q) => q.id) });
          // Só a revisão vem do servidor: a pessoa pode ter arrastado de novo enquanto esta gravação andava.
          const local = at.current!;
          put({ ...local, configRevision: result.settings.revision, settings: { ...local.settings, revision: result.settings.revision } });
        }
        note("saved");
      } catch (error) {
        dirty.current.clear(); note("idle");
        if (!alive.current) return;
        port.current.onError(error);
        await port.current.reload().catch(() => {});
      }
    });
    return chain.current;
  }, []);

  const change = useCallback((key: string, settings: QueueSettings) => {
    if (!at.current) return;
    put({ ...at.current, settings });
    sender.current = port.current.save; dirty.current.add(key); setTouched(key); note("saving");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), WAIT_MS);
  }, [flush]);
  const moveQueues = useCallback((ids: string[]) => {
    const settings = at.current?.settings;
    if (!settings) return;
    const live = settings.queues.filter((q) => q.state !== "archived"), sorted = ids.map((id) => live.find((q) => q.id === id)!).filter(Boolean);
    if (sorted.length === live.length) change("", { ...settings, queues: [...sorted, ...settings.queues.filter((q) => q.state === "archived")] });
  }, [change]);
  const moveOperations = useCallback((queueId: string, ids: string[]) => {
    const now = at.current, queue = now?.settings.queues.find((q) => q.id === queueId);
    if (!now || !queue) return;
    // A pasta pode ter ganhado operações depois da última gravação: a ordem enviada é sempre a da pasta inteira.
    const inFolder = now.contracts.filter((c) => c.sequenceId === queue.folderId);
    const orderIds = inFolder.length ? orderQueueContracts(inFolder, ids).map((c) => c.id) : ids;
    change(queueId, { ...now.settings, queues: now.settings.queues.map((q) => (q.id === queueId ? { ...q, orderIds } : q)) });
  }, [change]);

  useEffect(() => {
    alive.current = true;
    const hidden = () => { if (document.visibilityState === "hidden") void flush(); };
    document.addEventListener("visibilitychange", hidden);
    // Sair da página (ou trocar de empresa) não perde a ordem: grava na hora, com a sessão que fez a mudança.
    return () => { document.removeEventListener("visibilitychange", hidden); void flush(); alive.current = false; };
  }, [scopeKey, flush]);
  useEffect(() => {
    if (state !== "saved") return;
    const id = window.setTimeout(() => setState("idle"), 1800);
    return () => window.clearTimeout(id);
  }, [state]);
  /** Aviso curto para a lista `key` ("" = ordem entre as filas). */
  const noteFor = useCallback((key: string) => (key !== touched ? "" : state === "saving" ? "Salvando ordem…" : state === "saved" ? "Ordem salva" : ""), [state, touched]);
  return useMemo(() => ({ state, flush, moveQueues, moveOperations, noteFor }), [state, flush, moveQueues, moveOperations, noteFor]);
}
