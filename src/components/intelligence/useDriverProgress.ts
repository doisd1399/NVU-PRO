import { useCallback, useEffect, useRef, useState } from "react";
import type { DriverQueueView } from "../../../functions/src/operationalQueueModel";

type Load = (driverId: string) => Promise<DriverQueueView>;
/** Última resposta de cada motorista nesta sessão: voltar a um deles não espera o servidor de novo. */
const views = new Map<string, DriverQueueView>(), flights = new Map<string, Promise<DriverQueueView>>();
let epoch = 0;

/**
 * Progresso por motorista. Tocar troca de motorista na hora e mostra a última resposta conhecida; a consulta segue em segundo
 * plano, sem travar a página, e só a do motorista aberto muda a tela.
 */
export function useDriverProgress({ scopeKey, load, onError }: { scopeKey: string; load: Load; onError: (error: unknown) => void }) {
  const [driverId, setDriverId] = useState(""), [, redraw] = useState(0), [pending, setPending] = useState(false);
  const port = useRef({ load, onError }); port.current = { load, onError };
  const open = useRef(""), alive = useRef(true), scope = useRef(scopeKey); scope.current = scopeKey;
  const key = useCallback((id: string) => scopeKey + "|" + id, [scopeKey]);

  /** Uma consulta por motorista de cada vez; quem pedir no meio espera a mesma. */
  const fetch = useCallback((id: string) => {
    const at = key(id), running = flights.get(at);
    if (running) return running;
    const born = epoch, task = port.current.load(id).then((view) => { if (born === epoch) views.set(at, view); return view; })
      .finally(() => { if (flights.get(at) === task) flights.delete(at); });
    flights.set(at, task);
    return task;
  }, [key]);
  const refresh = useCallback(async (id: string) => {
    const current = () => alive.current && open.current === id && scope.current === scopeKey;
    setPending(true);
    try { await fetch(id); } catch (error) { if (current()) port.current.onError(error); }
    finally { if (current()) { setPending(false); redraw((n) => n + 1); } }
  }, [fetch, scopeKey]);
  const select = useCallback((id: string) => { open.current = id; setDriverId(id); void refresh(id); }, [refresh]);
  /** Adianta a consulta de quem deve ser aberto a seguir; falha aqui não aparece, a abertura tenta de novo. */
  const prepare = useCallback((id?: string) => { if (id && !views.has(key(id))) void fetch(id).catch(() => {}); }, [fetch, key]);
  /** Depois de qualquer gravação as respostas guardadas deixam de valer. */
  const clear = useCallback(() => {
    epoch++;
    for (const map of [views, flights]) for (const at of [...map.keys()]) if (at.startsWith(scopeKey + "|")) map.delete(at);
  }, [scopeKey]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  // O escopo muda um instante depois da abertura (o simulador chega): a consulta passa a valer para o escopo novo.
  useEffect(() => { if (open.current) void refresh(open.current); }, [refresh]);
  return { driverId, view: driverId ? views.get(key(driverId)) : undefined, pending, select, refresh, prepare, clear, fetch };
}
