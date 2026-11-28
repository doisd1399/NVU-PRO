import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { activityStore, createBusyVisibility } from "../../lib/activity";
import "./ActivityIndicator.css";

/**
 * Ícone discreto de "carregando": um pequeno círculo girando, fixo no topo e centralizado (na altura da barra do app),
 * acima de janelas e menus. Aparece quando qualquer ação (excluir, editar, confirmar, enviar…) está esperando o servidor.
 */
export function ActivityIndicator() {
  const busy = useSyncExternalStore(activityStore.subscribe, activityStore.getSnapshot, activityStore.getServerSnapshot);
  const [visible, setVisible] = useState(false);
  const gate = useRef<ReturnType<typeof createBusyVisibility> | null>(null);
  useEffect(() => {
    const created = createBusyVisibility(setVisible);
    gate.current = created;
    created.busy(activityStore.getSnapshot());
    return () => { created.dispose(); gate.current = null; };
  }, []);
  useEffect(() => { gate.current?.busy(busy); }, [busy]);
  return <div className={`nvu-activity${visible ? " is-on" : ""}`} role="status" aria-live="polite" aria-atomic="true" data-testid="activity-indicator" data-busy={visible ? "true" : "false"}>
    {visible && <><span className="nvu-activity-spinner" aria-hidden="true" /><span className="nvu-activity-label">Processando…</span></>}
  </div>;
}
