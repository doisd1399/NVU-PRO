import { PageBack } from "../common/BackStep";
import React, { useEffect, useId, useState } from "react";
import { ArrowLeft, ClipboardList, History, ListOrdered, MapPin, type LucideIcon } from "lucide-react";
import { useOptionalAutomaticOperations } from "../../contexts/AutomaticOperationsProvider";
import { driverQueuePresentation } from "../../lib/driverQueuePresentation";
import { AutomaticDriverQueue } from "./AutomaticDriverQueue";
import "../driver/DriverLandscape.css";

type PanelTab = "operation" | "queue" | "routes" | "trips";

/**
 * Right-hand card of the horizontal "Painel do motorista". One fixed card with
 * tabs replaces the two collapsible sections used on portrait screens; the
 * queue, contract routes and trip history are the same components.
 *
 * Trabalho atual (1.0.682): com `operation` e variant "icons" o painel vira a área da direita da página. A operação é a tela
 * principal e os ícones trocam só essa área (fila, rotas, viagens); a seta volta para a operação. Tudo fica montado (hidden), então
 * trocar de tela não perde estado nem para o acompanhamento da viagem.
 */
export function LandscapeOperationPanel({ blocked = false, tripCount, routes = null, trips, operation = null, operationTitle = null, variant = "tabs", proInviteControl = null }: {
  blocked?: boolean;
  /** A operação atual (números, início e status): primeira tela quando existe. */
  operation?: React.ReactNode;
  /** Mostrado na linha dos ícones enquanto a operação está aberta (nome da operação e informações). */
  operationTitle?: React.ReactNode;
  proInviteControl?: React.ReactNode;
  variant?: "tabs" | "icons";
  tripCount: number;
  /** Detailed contracts only: the existing route card. */
  routes?: React.ReactNode;
  trips: React.ReactNode;
}) {
  const automatic = useOptionalAutomaticOperations();
  const view = automatic?.view;
  const presentation = view?.queues.length ? driverQueuePresentation(view) : null;
  const baseId = useId();
  const [chosen, setChosen] = useState<PanelTab | null>(null);
  const [tripsMounted, setTripsMounted] = useState(false);
  const [toolsSlot, setToolsSlot] = useState<HTMLElement | null>(null);

  const tabs: { id: PanelTab; label: string; count: string | null; icon: LucideIcon }[] = [];
  if (operation) tabs.push({ id: "operation", label: "Operação atual", count: null, icon: ClipboardList });
  if (presentation) tabs.push({ id: "queue", label: "Fila operacional", count: `${presentation.done}/${presentation.count}`, icon: ListOrdered });
  if (routes) tabs.push({ id: "routes", label: "Rotas do contrato", count: null, icon: MapPin });
  tabs.push({ id: "trips", label: "Viagens da operação", count: String(tripCount), icon: History });
  const icons = variant === "icons";

  // The operation (or else the queue) is the first view; a chosen tab only wins while it is available.
  const active: PanelTab = chosen && tabs.some(tab => tab.id === chosen) ? chosen : tabs[0].id;
  useEffect(() => { if (active === "trips") setTripsMounted(true); }, [active]);

  const tabId = (id: PanelTab) => `${baseId}-tab-${id}`;
  const panelId = (id: PanelTab) => `${baseId}-panel-${id}`;
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const index = tabs.findIndex(tab => tab.id === active);
    let next = -1;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    if (next < 0) return;
    event.preventDefault();
    const target = tabs[next].id;
    setChosen(target);
    document.getElementById(tabId(target))?.focus();
  };

  return (
    <section className="nvu-landscape-panel" data-variant={variant} data-view={active} aria-label="Fila e viagens da operação" data-testid="landscape-operation-panel">
      <div className="nvu-landscape-panel-card">
        <header className="nvu-landscape-panel-head">
          {icons && active !== "operation" && operation && <div className="nvu-current-op-view-head">
            <PageBack onBack={() => setChosen("operation")} />
            <button type="button" className="nvu-current-op-return" onClick={() => setChosen("operation")} aria-label="Voltar à operação atual" data-testid="current-op-return">
              <ArrowLeft size={17} aria-hidden="true" />
            </button>
            <h3>{tabs.find(tab => tab.id === active)?.label}</h3>
          </div>}
          {icons && active === "operation" && <>{operationTitle}{proInviteControl}</>}
          <div className="nvu-landscape-tabs" role="tablist" aria-label="Fila e viagens da operação" onKeyDown={onKeyDown}>
            {tabs.map(tab => {
              const Icon = tab.icon;
              return <button key={tab.id} type="button" role="tab" id={tabId(tab.id)} aria-selected={active === tab.id}
                aria-controls={panelId(tab.id)} tabIndex={active === tab.id ? 0 : -1} onClick={() => setChosen(tab.id)}
                aria-label={icons ? tab.label : undefined} title={icons ? tab.label : undefined} data-testid={icons ? `current-op-tab-${tab.id}` : undefined}>
                {icons ? <Icon size={17} strokeWidth={1.9} aria-hidden="true" /> : <span>{tab.label}</span>}
                {tab.count !== null && <span className="nvu-landscape-tab-count">{tab.count}</span>}
              </button>;
            })}
          </div>
          <div className="nvu-landscape-panel-tools" ref={setToolsSlot} hidden={active !== "queue"} />
        </header>
        {operation && (
          <div role="tabpanel" id={panelId("operation")} aria-labelledby={tabId("operation")} hidden={active !== "operation"} className="nvu-landscape-panel-body nvu-current-op-panel">
            {operation}
          </div>
        )}
        {presentation && (
          <div role="tabpanel" id={panelId("queue")} aria-labelledby={tabId("queue")} hidden={active !== "queue"} className="nvu-landscape-panel-body">
            <AutomaticDriverQueue blocked={blocked} variant="tab" toolsSlot={toolsSlot} />
          </div>
        )}
        {routes && (
          <div role="tabpanel" id={panelId("routes")} aria-labelledby={tabId("routes")} hidden={active !== "routes"} className="nvu-landscape-panel-body nvu-landscape-panel-scroll nvu-landscape-panel-routes">
            {routes}
          </div>
        )}
        <div role="tabpanel" id={panelId("trips")} aria-labelledby={tabId("trips")} hidden={active !== "trips"} className="nvu-landscape-panel-body nvu-landscape-panel-scroll">
          {tripsMounted && trips}
        </div>
      </div>
    </section>
  );
}
