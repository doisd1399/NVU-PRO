// Presentation fixture only. Operações com pastas de missão (ativa, sobra de missão excluída) e pasta comum. No Firebase or remote writes.
import "../../src/styles/desktop/index.css";
import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import "../../src/index.css";
import { AutomaticOperationsContext } from "./queue-context";
import ContractsTab from "../../src/pages/admin/fleet/ContractsTab";
const w = window as any, params = new URLSearchParams(location.search);
if (params.has("desktop")) document.documentElement.dataset.nvuDesktop = "";
if (!params.has("light")) document.documentElement.classList.add("dark");
const contract = (id: string, sequenceId: string | null, extra: object) => ({ id, companyId: "demo", sequenceId, simulator: "World Truck", totalDeliveries: 12, deadlineDays: 4, ...extra });
w.fixtureTrailers = [{ id: "r", name: "Rodocaçamba 6 eixos" }];
w.fixtureContracts = [
  contract("t1", "m1", { name: "Truck · Baú", intelligenceKind: "truck" }), contract("c1", "m1", { name: "Carreta · Rodocaçamba 6 eixos", intelligenceKind: "carreta", trailerId: "r" }),
  contract("t2", "m2", { name: "Truck · Carga aberta", intelligenceKind: "truck" }), contract("n1", "f1", { name: "Rota Sul" }), contract("n2", null, { name: "Avulsa", trailerId: "r" }),
];
w.fixtureSequences = [{ id: "m1", companyId: "demo", name: "Missão 01" }, { id: "m2", companyId: "demo", name: "Missão antiga" }, { id: "f1", companyId: "demo", name: "Pasta comum" }];
const api = { scopeKey: "demo", settings: { companyId: "demo", schemaVersion: 1, revision: 4, queues: [
  { id: "m1", folderId: "m1", state: "active", orderIds: ["t1", "c1"], audience: "all", driverIds: [], mission: { excluded: [] } }, { id: "m2", folderId: "m2", state: "archived", orderIds: ["t2"], audience: "all", driverIds: [], mission: { excluded: [] } } ] },
  save: async (input: any) => { (w.order ||= []).push("save:" + input.state); (w.saves ||= []).push(input); if (w.failSave) throw new Error("Sem conexão."); return { settings: api.settings }; } };
function App() { const [tick, set] = useState(0); w.refresh = () => set(tick + 1); return <MemoryRouter><AutomaticOperationsContext.Provider value={api}><main style={{ padding: 16 }}><ContractsTab /></main></AutomaticOperationsContext.Provider></MemoryRouter>; }
createRoot(document.querySelector("#root")!).render(<App />);
