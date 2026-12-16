import { preloadableLazy } from "./preloadableLazy";

/**
 * Painéis da Central de gestão (Fleet.tsx), num módulo próprio: a Frota referencia só os próprios
 * painéis (como antes), sem puxar o registro de todas as páginas do app. O registro geral
 * (lazyPages.ts) reaproveita estes mesmos objetos, então renderização e pré-carregamento continuam
 * usando um único carregador por módulo.
 */
export const fleetPanels = {
  CompanyTab: preloadableLazy(() => import("../pages/admin/fleet/CompanyTab")),
  RecruitmentTab: preloadableLazy(() => import("../pages/admin/fleet/RecruitmentTab")),
  TripHistory: preloadableLazy(() => import("../pages/driver/TripHistory")),
  DriversTab: preloadableLazy(() => import("../pages/admin/fleet/DriversTab")),
  ContractsTab: preloadableLazy(() => import("../pages/admin/fleet/ContractsTab")),
  VehiclesTab: preloadableLazy(() => import("../pages/admin/fleet/VehiclesTab")),
  TrailersTab: preloadableLazy(() => import("../pages/admin/fleet/TrailersTab")),
  Reports: preloadableLazy(() => import("../pages/admin/Reports")),
};
