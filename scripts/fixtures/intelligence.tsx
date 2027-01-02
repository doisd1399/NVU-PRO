import React from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import "../../src/index.css";
import "../../src/components/MenuRota.css";
import { AutomaticOperationsContext, seedDemoCompany } from "./queue-context";
import { Intelligence } from "../../src/components/intelligence/Intelligence";
import { emptyQueueSettings } from "../../functions/src/operationalQueueModel";
seedDemoCompany(false);
const api = {
  scopeKey: "demo",
  loadPreparation: async () => ({ ready: true, enabled: true }),
  loadCatalog: async () => ({
    settings: emptyQueueSettings("demo"),
    configRevision: 0,
    missionRewardsVersion: 1,
    companyId: "demo",
    folders: [],
    contracts: [],
    drivers: [{id:"demo-1",name:"Ana"},{id:"demo-2",name:"Carlos"}],
    vehicles: [{ id: "v", name: "Scania 113" }, { id: "w", name: "Volvo VM 270" }],
    trailers: [
      { id: "s", name: "Sider" },
      { id: "r", name: "Rodotrem" },
    ],
  }),
  save: async (input: unknown) => {
    (window as any).mission = input;
  },
};
document.documentElement.classList.add("dark");
createRoot(document.querySelector("#root")!).render(
  <MemoryRouter>
    <AutomaticOperationsContext.Provider value={api}>
      <Intelligence bus={false} companyName="Demo" onVoice={() => {}} />
    </AutomaticOperationsContext.Provider>
  </MemoryRouter>,
);
