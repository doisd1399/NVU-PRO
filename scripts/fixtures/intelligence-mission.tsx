// Presentation fixture only. Missão ativa com vários reboques, dois motoristas e servidor lento. No Firebase or remote writes.
import "../../src/styles/desktop/index.css";
import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import "../../src/index.css";
import "../../src/components/MenuRota.css";
import { AutomaticOperationsContext } from "./queue-context";
import { Intelligence } from "../../src/components/intelligence/Intelligence";
import { WindowsBackButton } from "../../src/components/WindowsBackButton";
import { hasPageBack, runPageBack, subscribePageBack } from "../../src/lib/pageBackStack";
import { handleSafeAppBack } from "../../src/lib/safeBackNavigation";
const w = window as any, params = new URLSearchParams(location.search);
import { seedDemoCompany } from "./queue-context";
seedDemoCompany(true);
const company = "demo", names = ["Ana Souza", "Carlos Lima", "Bruno Reis"];
const trailers = [{ id: "s", name: "Rodocaçamba 6 eixos" }, { id: "r", name: "Baú 3 eixos" }];
const contracts = Array.from({ length: 9 }, (_, i) => {
  const kind = i % 3 === 2 ? "truck" : "carreta", trailer = trailers[i % 2];
  return { id: "c" + i, companyId: company, sequenceId: "f", sequenceOrder: i, intelligenceKind: kind, trailerId: kind === "truck" ? null : trailer.id,
    name: kind === "truck" ? "Truck · Baú" : "Carreta · " + trailer.name, totalDeliveries: kind === "truck" ? 6 : 12, deadlineDays: kind === "truck" ? 2 : 4 };
});
let settings: any = { companyId: company, schemaVersion: 1, revision: 5, vehicleIds: null, driverVehicles: [], plan: { repeat: false, decisions: [] }, queues: [{
  id: "f", folderId: "f", state: "active", audience: "all", driverIds: [], orderIds: contracts.map((c) => c.id),
  mission: { newcomers: true, excluded: [], rewards: { c0: { on: true, cents: 200, freq: "Semanal", floor: 0 } }, fleet: { carreta: { vehicles: ["v", "x"], minimum: 3 }, truck: { vehicles: ["w"], minimum: 0 } } } }] };
w.fixtureCompany = company; w.fixtureContracts = contracts; w.fixtureTrailers = trailers;
w.fixtureJobs = [{ id: "j1", companyId: company, driverId: "d0", contractId: "c1", vehicleId: "v", status: "active", totalDeliveries: 12, intelligenceKind: "carreta", trailerId: "r", assignedAt: Date.now() - 3600_000, dueAt: Date.now() + 2 * 86_400_000 }];
w.calls = []; w.progressDelay = 900;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const catalog = () => ({ settings: structuredClone(settings), configRevision: settings.revision, missionRewardsVersion: 1, companyId: company, viewToken: "c" + settings.revision,
  folders: [{ id: "f", name: "Missão 01", token: "t" }], contracts, drivers: names.map((name, i) => ({ id: "d" + i, name })),
  vehicles: [{ id: "v", name: "Scania 113" }, { id: "x", name: "Iveco S Way" }, { id: "w", name: "Volvo VM 270" }], trailers });
const api = {
  settings, loadPreparation: async () => ({ ready: true, enabled: true }), loadCatalog: async () => catalog(),
  loadProgress: async (driverId: string) => {
    w.calls.push(driverId); await wait(w.progressDelay);
    const current = driverId === "d0" ? 1 : -1, done = driverId === "d0" ? 1 : driverId === "d1" ? 4 : 0;
    return { companyId: company, driverId, simulatorId: "", configRevision: settings.revision, viewToken: driverId + settings.revision, historyToken: "", generatedAt: "", vehicles: [], next: null, manualPendingIds: [], reason: "ready",
      currentJob: current >= 0 ? { id: "j1", contractId: "c1", status: "active" } : null, intelligence: { cycle: 1, missionName: "Missão 01" },
      queues: [{ id: "f", name: "Missão 01", state: "active", audience: "all", count: 9, done, review: 0 }],
      items: contracts.map((c, i) => ({ ...c, queueId: "f", folderName: "Missão 01", position: i, state: i < done ? "done" : i === current ? "current" : "pending" })) };
  },
  save: async (input: any) => {
    (w.saves ||= []).push(input);
    if (input.expectedRevision !== settings.revision) throw new Error("Revisão antiga.");
    settings = { ...structuredClone(settings), revision: settings.revision + 1 };
    if (input.action === "missionReward") settings.queues[0].mission.rewards[input.contractId] = input.pay;
    if (input.action === "missionFleet") settings.queues[0].mission.fleet = input.fleet;
    if (input.action === "setState") settings.queues[0].state = input.state;
    return { settings };
  },
};
if (params.has("windows")) document.documentElement.dataset.nvuDesktop = "";
if (!params.has("light")) document.documentElement.classList.add("dark");
/** O simulador só é conhecido um instante depois da abertura: o escopo muda com a página aberta, como no app. */
function App() {
  const [simulator, setSimulator] = useState(params.get("simulator") || "unknown"), [shown, setShown] = useState(true);
  w.setSimulator = setSimulator; w.setShown = setShown;
  const inner = React.useSyncExternalStore(subscribePageBack, hasPageBack);
  const store = React.useMemo(() => ({ ...api, scopeKey: JSON.stringify(["u1", company, "admin", simulator]) }), [simulator]);
  w.androidBack = () => handleSafeAppBack({ exitApp: () => { w.exited = (w.exited || 0) + 1; } });
  return <MemoryRouter><AutomaticOperationsContext.Provider value={store}>
    {/* No app a seta fica no cabeçalho, em uma camada acima do título da página. */}
    {params.has("windows") && inner && <div style={{ position: "fixed", top: 10, left: 16, zIndex: 60 }}><WindowsBackButton onClick={() => runPageBack()} /></div>}
    {/* Margens da moldura do app: a página começa abaixo do cabeçalho. */}
    <div style={params.has("windows") ? { padding: "var(--dk-top) var(--dk-pr) var(--dk-bottom) var(--dk-pl)" } : undefined}><React.Activity mode={shown ? "visible" : "hidden"}><Intelligence bus={false} companyName="Demo" onVoice={() => {}} /></React.Activity></div>
  </AutomaticOperationsContext.Provider></MemoryRouter>;
}
createRoot(document.querySelector("#root")!).render(<App />);
