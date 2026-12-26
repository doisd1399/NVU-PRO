import { isProfileCoverPage, isProfileViewPath } from "./profileCover";

/**
 * Moldura de cada página do workspace (1.0.699+).
 *
 * Algumas páginas mudam a moldura do layout: o Painel do motorista em pé tem a foto sob o cabeçalho transparente, as
 * abas do perfil têm a capa sob um cabeçalho opaco, o Painel deitado tem colunas próprias. Essas classes ficam no
 * elemento do layout (o "shell"), porque o cabeçalho, o espaço sob ele e as margens são do layout.
 *
 * No arraste lateral as duas páginas aparecem juntas, mas o shell só tem a moldura da rota atual: a vizinha era
 * desenhada na moldura errada e pulava ao concluir. Por isso cada página retida carrega também a própria moldura
 * (`data-nvu-frame`, calculada por estas mesmas funções), e as regras de CSS do conteúdo das páginas valem pela
 * moldura da própria página (vite.config: workspaceFrameScope).
 *
 * As classes são exatamente as que o shell recebe; uma única função decide as duas, para não divergirem.
 */

/** Classes de moldura dos layouts: as regras de CSS do conteúdo das páginas que dependem delas passam a valer pela página. */
export const WORKSPACE_FRAME_CLASSES = [
  "nvu-native-profile-route",
  "nvu-native-profile-shell",
  "nvu-native-profile-content",
  "nvu-cover-page-shell",
  "nvu-landscape-dashboard",
  "nvu-landscape-profile",
  "nvu-company-profile-route",
  "nvu-admin-company-content",
  "nvu-landscape-company",
  "nvu-central-shell",
] as const;

/**
 * B169: classes do cabeçalho que espelham a moldura do shell. As regras das cores dos botões e ícones do cabeçalho
 * (button, svg) ficavam presas a uma classe do shell; trocar essa classe na navegação fazia o Chrome marcar para
 * recálculo de estilo todo button, svg e div da tela, inclusive das páginas guardadas (laboratório, CPU 4×: 658 a 711
 * elementos e ~113 ms pendentes na Atividade guardada). Presas ao cabeçalho, a troca só marca o que está nele.
 * Uma única função decide, para o layout e a sonda do arraste não divergirem.
 */
export const HEADER_FRAME_CLASSES = {
  central: "nvu-central-header",
  companyProfile: "nvu-company-profile-header",
  profileRoute: "nvu-profile-route-header",
  cover: "nvu-cover-page-header",
} as const;
export type HeaderFrame = Partial<Record<keyof typeof HEADER_FRAME_CLASSES, boolean>>;
export function headerFrameClasses(frame: HeaderFrame): string {
  return (Object.keys(HEADER_FRAME_CLASSES) as (keyof typeof HEADER_FRAME_CLASSES)[])
    .filter(key => frame[key]).map(key => HEADER_FRAME_CLASSES[key]).join(" ");
}
/** A moldura do cabeçalho a partir das classes de moldura de uma página (`data-nvu-frame`). */
export function headerFrameFromClasses(classes: readonly string[]): HeaderFrame {
  return {
    central: classes.includes("nvu-central-shell"),
    companyProfile: classes.includes("nvu-company-profile-route"),
    profileRoute: classes.includes("nvu-native-profile-route"),
    cover: classes.includes("nvu-cover-page-shell"),
  };
}
/** Aplica a moldura no elemento do cabeçalho (sonda do arraste). */
export function applyHeaderFrame(header: HTMLElement, frame: HeaderFrame) {
  for (const key of Object.keys(HEADER_FRAME_CLASSES) as (keyof typeof HEADER_FRAME_CLASSES)[])
    header.classList.toggle(HEADER_FRAME_CLASSES[key], Boolean(frame[key]));
}

export type DriverFrame = { hero: boolean; cover: boolean; landscapeDashboard: boolean; landscapeProfile: boolean };

/** Moldura de uma página do motorista. `horizontal`: useHorizontalLayout; `landscape`: useLandscapeWorkspace. */
export function driverWorkspaceFrame(pathname: string, state: unknown, { horizontal, landscape }: { horizontal: boolean; landscape: boolean }): DriverFrame {
  const coverTab = isProfileCoverPage(pathname, state);
  // Painel do motorista deitado: cabeçalho sólido e capa como as outras abas do perfil; em pé fica a foto sob o cabeçalho.
  const landscapeDashboard = horizontal && pathname === "/driver/profile" && !coverTab;
  const cover = coverTab || landscapeDashboard;
  return {
    hero: pathname.startsWith("/driver/profile") && !cover,
    cover,
    landscapeDashboard,
    landscapeProfile: landscape && pathname === "/driver/profile",
  };
}

export function driverFrameClasses(frame: DriverFrame): string {
  return [
    frame.hero && "nvu-native-profile-route nvu-native-profile-shell nvu-native-profile-content",
    frame.cover && "nvu-cover-page-shell",
    frame.landscapeDashboard && "nvu-landscape-dashboard",
    frame.landscapeProfile && "nvu-landscape-profile",
  ].filter(Boolean).join(" ");
}

export type AdminFrame = { companyRoute: boolean; companyProfile: boolean; driverProfileView: boolean; cover: boolean; landscapeCompany: boolean; central: boolean };

/** Moldura de uma página da empresa. `landscape`: useLandscapeWorkspace. */
export function adminWorkspaceFrame(pathname: string, state: unknown, { landscape }: { landscape: boolean }): AdminFrame {
  const companyRoute = pathname.startsWith("/admin/fleet");
  const fleetTab = (state as { activeTab?: string } | null | undefined)?.activeTab;
  const driverProfileView = isProfileViewPath(pathname);
  const companyProfile = (companyRoute && fleetTab === "company") || driverProfileView;
  const cover = isProfileCoverPage(pathname, state);
  return { companyRoute, companyProfile, driverProfileView, cover, landscapeCompany: landscape && cover, central: companyRoute && !companyProfile };
}

export function adminFrameClasses(frame: AdminFrame, nativeAndroid: boolean): string {
  return [
    frame.companyProfile && "nvu-company-profile-route nvu-native-profile-route",
    frame.cover && "nvu-cover-page-shell",
    frame.landscapeCompany && "nvu-landscape-company",
    frame.central && "nvu-central-shell",
    ((nativeAndroid && frame.companyRoute) || frame.driverProfileView) && "nvu-admin-company-content",
  ].filter(Boolean).join(" ");
}
