import { preloadableLazy } from "./preloadableLazy";
import { fleetPanels } from "./fleetPanels";

/**
 * Páginas e painéis carregados sob demanda — um único carregador por módulo.
 * A renderização (App.tsx; Fleet.tsx via fleetPanels.ts) e o pré-carregamento (routePreload.ts) usam o
 * mesmo objeto, então uma página já baixada abre na hora, sem tela de carregamento.
 */
export const lazyPages = {
  Portal: preloadableLazy(() => import("../pages/Portal")),
  NewsFeed: preloadableLazy(() => import("../pages/NewsFeed")),
  AssistantPage: preloadableLazy(() => import("../pages/AssistantPage")),
  NotificationsPage: preloadableLazy(() => import("../pages/NotificationsPage")),
  CompetitionsPage: preloadableLazy(() => import("../pages/competitions/CompetitionsPage")),
  CompetitionDetailPage: preloadableLazy(() => import("../pages/competitions/CompetitionDetailPage")),
  CompetitiveProfilePage: preloadableLazy(() => import("../pages/competitions/CompetitiveProfilePage")),
  ChallengeCreatePage: preloadableLazy(() => import("../pages/competitions/ChallengeCreatePage")),
  RoomsPage: preloadableLazy(() => import("../pages/competitions/RoomsPage")),
  ChatPage: preloadableLazy(() => import("../pages/ChatPage")),
  CompanyProfilePage: preloadableLazy(() => import("../pages/profile/CompanyProfilePage")),
  DriverProfilePage: preloadableLazy(() => import("../pages/profile/DriverProfilePage")),
  AdminLayout: preloadableLazy(() => import("../layouts/AdminLayout")),
  DriverLayout: preloadableLazy(() => import("../layouts/DriverLayout")),
  AdminFleet: preloadableLazy(() => import("../pages/admin/Fleet")),
  DriverProfile: preloadableLazy(() => import("../pages/driver/Profile")),
  RankingGlobal: preloadableLazy(() => import("../pages/RankingGlobal")),
  PublicProfile: preloadableLazy(() => import("../pages/PublicProfile")),
  SeniorPanel: preloadableLazy(() => import("../pages/admin/SeniorPanel")),
  DriverProfileIsolated: preloadableLazy(() => import("../pages/admin/DriverProfileIsolated")),
  RecordTrip: preloadableLazy(() => import("../pages/driver/RecordTrip")),
  RecruitmentApply: preloadableLazy(() => import("../pages/RecruitmentApply")),
  AuditPage: preloadableLazy(() => import("../pages/AuditPage")),
  Diagnostics: preloadableLazy(() => import("../pages/Diagnostics")),
  ApplicationStatus: preloadableLazy(() => import("../pages/ApplicationStatus")),
  Manual: preloadableLazy(() => import("../pages/Manual")),
  JoinCompany: preloadableLazy(() => import("../pages/driver/JoinCompany")),
  RegisterCompany: preloadableLazy(() => import("../pages/RegisterCompany")),
  AssignJob: preloadableLazy(() => import("../pages/admin/AssignJob")),
  Partnerships: preloadableLazy(() => import("../pages/admin/Partnerships")),
  Rewards: preloadableLazy(() => import("../pages/admin/Rewards")),
  ActiveJobs: preloadableLazy(() => import("../pages/admin/ActiveJobs")),
  DriverRewards: preloadableLazy(() => import("../pages/driver/Rewards")),
  AddDriver: preloadableLazy(() => import("../pages/admin/AddDriver")),
  ManageContract: preloadableLazy(() => import("../pages/admin/ManageContract")),
  ContractDetailsPage: preloadableLazy(() => import("../pages/admin/ContractDetailsPage")),
  // Painéis da Central de gestão (Fleet.tsx), incluindo Viagens (TripHistory) e Relatórios (Reports),
  // que também são rotas próprias: mesmos objetos de src/lib/fleetPanels.ts.
  ...fleetPanels,
};
