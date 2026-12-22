import React, { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { KeyRound, Container } from "lucide-react";
import { useOperationalStore, useSessionStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { RetainedPanel } from "../../components/common/RetainedPanel";
import { WorkspaceProfileCover } from "../../components/common/WorkspaceProfileCover";
import { WorkspacePageHeader } from "../../components/common/WorkspacePageHeader";
import { SimulatorSelectionModal } from "../../components/SimulatorSelectionModal";
import { resolveSimulatorDisplayLabel } from "../../lib/simulatorOptions";
import { isTrailerlessSimulator } from "../../lib/resolveSimulator";
import { commitNavigation } from "../../lib/navigationTransition";
import { afterBootSettled } from "../../lib/bootScheduler";
import { fleetPanels } from "../../lib/fleetPanels";
import OperationsTab from "./fleet/OperationsTab";
import { useHorizontalLayout } from "../../hooks/useLandscapeWorkspace";
import "../../components/driver/DriverWorkspace.css";
import { DriverProfileToolbar } from "../../components/driver/DriverProfileToolbar";
import type { DriverProfileView } from "../../components/driver/DriverProfileSummary";
import { canManageCompanyProfile } from "../../lib/companyProfileDescription";
import { GestaoThemeMarker } from "../../components/common/GestaoThemeMarker";
import "../../styles/GestaoPortrait.css";

// Painéis sob demanda (src/lib/fleetPanels.ts): o aquecimento abaixo e o pré-carregamento da dock usam o
// mesmo carregador da renderização, então um painel já baixado abre sem suspender.
const { CompanyTab, RecruitmentTab, TripHistory, DriversTab, ContractsTab, VehiclesTab, TrailersTab, Reports } = fleetPanels;
const loaders = {
  company: CompanyTab.preload, hr: RecruitmentTab.preload, history: TripHistory.preload, drivers: DriversTab.preload,
  contracts: ContractsTab.preload, vehicles: VehiclesTab.preload, trailers: TrailersTab.preload, reports: Reports.preload,
};
type Tab = "operations" | "company" | "fleet" | "hr" | "history" | "reports";
type FleetTab = "drivers" | "contracts" | "vehicles" | "trailers";
const tabs: readonly string[] = ["operations", "company", "fleet", "hr", "history", "reports"];
const fleetTabs: readonly string[] = ["drivers", "contracts", "vehicles", "trailers"];

/** Accept older deep links, but never default Frota to employees. */
export function getFleetNavigation(state: unknown) {
  const value = state && typeof state === "object" ? state as Record<string, unknown> : {};
  const legacy = fleetTabs.includes(String(value.activeTab));
  return {
    activeTab: (legacy ? "fleet" : tabs.includes(String(value.activeTab)) ? value.activeTab : "operations") as Tab,
    activeFleetTab: (legacy ? value.activeTab : fleetTabs.includes(String(value.activeFleetTab ?? value.fleetTab)) ? value.activeFleetTab ?? value.fleetTab : "vehicles") as FleetTab,
    editContractId: typeof value.editContractId === "string" ? value.editContractId : null,
    openCompanyEditor: value.openCompanyEditor === true,
  };
}

export default function Fleet() {
  const location = useLocation(), navigate = useNavigate();
  const { currentUser, seniorCompanyId } = useSessionStore();
  const { simulators } = useOperationalStore();
  const { companies, allCompanies, activeCompanyId, setActiveCompanyId, memberships } = useCompanyStore();
  const activeCompany = companies.find(company => company.id === activeCompanyId) || allCompanies.find(company => company.id === activeCompanyId);
  const canEditCompany = canManageCompanyProfile(currentUser?.id || "", activeCompany, memberships, seniorCompanyId);
  const [profileView, setProfileView] = useState<DriverProfileView>("summary");
  useEffect(() => { setProfileView("summary"); }, [activeCompanyId]);
  const navigation = getFleetNavigation(location.state);
  const { activeTab } = navigation;
  const trailerless = isTrailerlessSimulator(activeCompany, simulators as unknown[]);
  const activeFleetTab = trailerless && navigation.activeFleetTab === "trailers" ? "vehicles" : navigation.activeFleetTab;
  const visited = useRef(new Set<Tab>()), visitedFleet = useRef(new Set<FleetTab>());
  visited.current.add(activeTab);
  if (activeTab === "fleet") visitedFleet.current.add(activeFleetTab);
  // 1.0.713: as ferramentas mais tocadas da Central (Operações, Equipes, Frota) são montadas ocultas em tempo ocioso, uma
  // por vez, depois da abertura. O toque só torna visível um painel pronto; antes, o primeiro toque montava o painel inteiro
  // no próprio toque. Painéis ocultos não rodam efeitos (sem escutas a mais) até aparecerem.
  const [prerenderedFleet, setPrerenderedFleet] = useState<ReadonlySet<FleetTab>>(() => new Set());
  const centralVisible = activeTab === "operations" && Boolean(activeCompanyId);
  useEffect(() => {
    if (!centralVisible) return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (connection?.saveData) return;
    const queue: FleetTab[] = (["contracts", "drivers", "vehicles"] as FleetTab[]).filter(tab => !visitedFleet.current.has(tab) && !prerenderedFleet.has(tab));
    if (!queue.length) return;
    let stopped = false, cancelIdle: (() => void) | null = null;
    const idle = (run: () => void) => {
      const api = window as Window & { requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
      if (api.requestIdleCallback) { const id = api.requestIdleCallback(run, { timeout: 1500 }); return () => api.cancelIdleCallback?.(id); }
      const timer = window.setTimeout(run, 120); return () => window.clearTimeout(timer);
    };
    const tab = queue[0];
    const cancelBoot = afterBootSettled("fleet-panel-prerender", () => {
      cancelIdle = idle(() => {
        // O código precisa estar carregado: um painel oculto não pode suspender a Central visível.
        void loaders[tab]().then(() => {
          if (!stopped) startTransition(() => setPrerenderedFleet(current => new Set(current).add(tab)));
        }, () => undefined);
      });
    });
    return () => { stopped = true; cancelBoot(); cancelIdle?.(); };
  }, [centralVisible, prerenderedFleet]);
  const fleetMounted = (tab: FleetTab) => visitedFleet.current.has(tab) || prerenderedFleet.has(tab);
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const [recruitmentFormOpen, setRecruitmentFormOpen] = useState(false);
  const [tripDetailsOpen, setTripDetailsOpen] = useState(false);
  const [editing, setEditing] = useState(navigation.openCompanyEditor);
  const [viewing, setViewing] = useState(false);
  const [editContractId, setEditContractId] = useState(navigation.editContractId);
  const editComplete = useCallback(() => setEditContractId(null), []);
  useEffect(() => {
    setEditContractId(navigation.editContractId);
    if (navigation.openCompanyEditor) setEditing(true);
    setSimulatorOpen(false);
  }, [location.key]);
  // Load code, not data, in small idle slices. Navigation never waits for this.
  useEffect(() => {
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (connection?.saveData || connection?.effectiveType === "2g") return;
    let stopped = false, timer = 0;
    const queue = [loaders.vehicles, loaders.trailers, loaders.drivers, loaders.contracts, loaders.company, loaders.hr, loaders.history];
    const warm = async () => {
      const next = queue.shift();
      if (stopped || !next) return;
      try { await next(); } catch { /* Intent/click can retry. */ }
      if (!stopped) timer = window.setTimeout(warm, 180);
    };
    timer = window.setTimeout(warm, 600);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, []);
  const simulatorLabel = (company: any) => resolveSimulatorDisplayLabel(company, simulators as any[], companies as any[]) || company?.simulatorName || "Simulador";
  const descriptions = {
    operations: ["Central de gestão", "Resultados e ferramentas da sua empresa."],
    company: ["Meu perfil", "Informações e resultados da empresa."],
    hr: ["Recursos humanos", "Acompanhe candidaturas e contratações."],
    history: ["Viagens", "Consulte as viagens da sua empresa."],
    reports: ["Relatórios", "Acompanhe os resultados da empresa."],
    fleet: activeFleetTab === "drivers" ? ["Equipes", "Gerencie os funcionários da sua empresa."] : activeFleetTab === "contracts" ? ["Operações", "Organize as operações da sua empresa."] : ["Frota", "Gerencie veículos e reboques da sua empresa."],
  };
  const [title, description] = descriptions[activeTab];
  const isProfile = activeTab === "company" && Boolean(activeCompany);
  // 1.0.682: só o perfil da empresa mostra a capa; Viagens e Relatórios usam a faixa de título das ferramentas (empresa e simulador).
  const hasCover = activeTab === "company" && Boolean(activeCompany);
  const showHeading = activeCompany && !(activeTab === "hr" && recruitmentFormOpen) && !(activeTab === "history" && tripDetailsOpen);
  // Horizontal screens split the management center in two columns of equal height (see ManagementDashboard.css).
  const landscapeWorkspace = useHorizontalLayout();
  const landscapeCentral = landscapeWorkspace && activeTab === "operations" && !hasCover && Boolean(activeCompanyId);
  const selectAsset = (tab: "vehicles" | "trailers") => {
    if (tab === activeFleetTab) return;
    commitNavigation(() => navigate("/admin/fleet", { state: { activeTab: "fleet", activeFleetTab: tab } }));
    void loaders[tab]().catch(() => undefined);
  };
  // 1.0.711: cada painel retido recebe o mesmo elemento enquanto as suas props não mudam. Trocar de aba (Central →
  // Operações → Viagens…) renderiza só o painel que aparece e o que sai, não todos os painéis já visitados.
  const operationsActive = activeTab === "operations";
  const operationsPanel = useMemo(() => <OperationsTab active={operationsActive} />, [operationsActive]);
  const recruitmentPanel = useMemo(() => <RecruitmentTab onFormOpen={setRecruitmentFormOpen} />, []);
  const historyPanel = useMemo(() => <TripHistory isInsideAdminTab onTripDetailsOpen={setTripDetailsOpen} mode="company" companyId={activeCompanyId || undefined} />, [activeCompanyId]);
  const reportsPanel = useMemo(() => <Reports />, []);
  const driversPanel = useMemo(() => <DriversTab />, []);
  const contractsPanel = useMemo(() => <ContractsTab editContractId={editContractId} onEditComplete={editComplete} />, [editContractId, editComplete]);
  const vehiclesPanel = useMemo(() => <VehiclesTab />, []);
  const trailersPanel = useMemo(() => <TrailersTab />, []);
  const simulatorItems = companies.filter(company => company.ownerId === currentUser?.id || company.userId === currentUser?.id || memberships?.some(member => member.companyId === company.id && member.status === "active" && (member.roles?.includes("admin") || member.roles?.includes("owner" as any))));

  // Sem Suspense próprio: um limite aqui dentro, numa página retida que volta a aparecer, é tratado pelo
  // React como conteúdo novo e mostrava "Abrindo conteúdo…" no lugar da tela anterior. A espera fica no
  // limite do RetainedWorkspaceOutlet, que numa transição mantém a tela atual visível.
  return <div className={hasCover ? "nvu-company-profile-page nvu-driver-workspace nvu-workspace-theme" : `nvu-central-page nvu-company-tools-page${landscapeCentral ? " nvu-landscape-central" : ""}`}>
    <GestaoThemeMarker />
    <div className={hasCover ? "nvu-profile-stack nvu-profile-cover-stack" : "nvu-central-stack"}>
      {hasCover && <WorkspaceProfileCover scope="company" onEditProfile={canEditCompany ? () => { if (activeTab === "company") setEditing(true); else commitNavigation(() => navigate("/admin/fleet", { state: { activeTab: "company", openCompanyEditor: true } })); } : undefined}/>}
      {showHeading && !hasCover && <WorkspacePageHeader key="tool-heading" title={title} description={description} companyName={activeCompany.companyName || "Empresa"} simulator={simulatorLabel(activeCompany)} onSimulator={() => setSimulatorOpen(true)} />}
      <SimulatorSelectionModal open={simulatorOpen} items={simulatorItems.map(company => ({ id: company.id, label: simulatorLabel(company) }))} selectedId={activeCompanyId || ""} onSelect={setActiveCompanyId} onClose={() => setSimulatorOpen(false)} description="Escolha o ambiente da empresa." />
      <div key="company-content" className={hasCover ? "nvu-driver-surface" : "nvu-central-content"} data-page={isProfile ? "profile" : activeTab} data-fleet-tab={activeTab === "fleet" ? activeFleetTab : undefined}>
        {isProfile && !editing && <DriverProfileToolbar company view={profileView} onViewChange={setProfileView} infoOpen={viewing}
          onInfo={() => setViewing(value => !value)} onEdit={() => setEditing(true)} canEdit={canEditCompany}/>}
        {activeTab === "fleet" && (activeFleetTab === "vehicles" || activeFleetTab === "trailers") && <div role="group" aria-label="Tipo de frota" className="nvu-fleet-assets-switch" data-nvu-swipe-ignore>
          <button type="button" aria-pressed={activeFleetTab === "vehicles"} onClick={() => selectAsset("vehicles")} onPointerDown={() => void loaders.vehicles()}><KeyRound size={17} />Veículos</button>
          {!trailerless && <button type="button" aria-pressed={activeFleetTab === "trailers"} onClick={() => selectAsset("trailers")} onPointerDown={() => void loaders.trailers()}><Container size={17} />Reboques</button>}
        </div>}
        {!activeCompanyId ? <CompanyTab /> : <>
          {visited.current.has("operations") && <RetainedPanel active={operationsActive} keepEffects>{operationsPanel}</RetainedPanel>}
          {visited.current.has("company") && <RetainedPanel active={activeTab === "company"}><CompanyTab key={activeCompanyId} profileView={profileView} isEditingProp={editing} setIsEditingProp={setEditing} isViewingProp={viewing} setIsViewingProp={setViewing} /></RetainedPanel>}
          {visited.current.has("hr") && <RetainedPanel active={activeTab === "hr"}>{recruitmentPanel}</RetainedPanel>}
          {visited.current.has("history") && <RetainedPanel active={activeTab === "history"}>{historyPanel}</RetainedPanel>}
          {visited.current.has("reports") && <RetainedPanel active={activeTab === "reports"}>{reportsPanel}</RetainedPanel>}
          {(visited.current.has("fleet") || prerenderedFleet.size > 0) && <RetainedPanel active={activeTab === "fleet"}>
            {fleetMounted("drivers") && <RetainedPanel active={activeFleetTab === "drivers"}>{driversPanel}</RetainedPanel>}
            {fleetMounted("contracts") && <RetainedPanel active={activeFleetTab === "contracts"}>{contractsPanel}</RetainedPanel>}
            {fleetMounted("vehicles") && <RetainedPanel active={activeFleetTab === "vehicles"}>{vehiclesPanel}</RetainedPanel>}
            {!trailerless && visitedFleet.current.has("trailers") && <RetainedPanel active={activeFleetTab === "trailers"}>{trailersPanel}</RetainedPanel>}
          </RetainedPanel>}
        </>}
      </div>
    </div>
  </div>;
}
