import ArenaBetaAccessGate from "./components/competitions/ArenaBetaAccessGate";
import { VoiceAssistantEvents } from './components/VoiceAssistantEvents';
import { VoiceAssistantBridge } from "./components/VoiceAssistantBridge";
import { VoiceContextBridge } from "./components/VoiceContextBridge";
import { WindowsAutomationBridge } from "./components/WindowsAutomationBridge";
import { WorkspaceSwipeNavigation } from "./components/WorkspaceSwipeNavigation";
import { FluidityAutoTestRunner } from "./components/FluidityAutoTestRunner";
import { FullPageOpening, RouteMotion } from "./components/common/PageOpening";
import { RetainedRankingOverlay } from "./components/common/RetainedRankingOverlay";
import { DesktopFrame } from "./components/desktop/DesktopFrame";
import { RealLocationContext } from "./lib/realLocation";
import { cacheProfileCover, startProfileCoverSync } from "./services/profileCoverService";
import { getProfileCover } from "./services/profileCoverStore";
import { resolveProfileCover } from "./lib/profileCover";
import { activateDisplayViewer, cacheDisplayImage, hydrateDisplayImages } from "./services/displayImageStore";
import { preloadImage } from "./lib/imageCache";
import { startCompanyDescriptionSync } from "./services/companyDescriptionService";
import { WorkspaceScrollMemory } from "./components/common/WorkspaceScrollMemory";
import { AutomaticOperationsProvider } from "./contexts/AutomaticOperationsProvider";
import React, { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { Capacitor } from "@capacitor/core";
import { App as CapacitorApp } from "@capacitor/app";
import { Toaster } from "sonner";
import { beginActivity } from "./lib/activity";
import { ActivityIndicator } from "./components/common/ActivityIndicator";
import NotificationNavigationListener from "./components/NotificationNavigationListener";
import NotificationToastListener from "./components/NotificationToastListener";
import OfflineSyncToastListener from "./components/OfflineSyncToastListener";
import InitialBootOverlay from "./components/common/InitialBootOverlay";
import RoleTransitionOverlay from "./components/common/RoleTransitionOverlay";
import LiveUpdateStatus from "./components/common/LiveUpdateStatus";
import NvuStatusBarController from "./components/common/NvuStatusBarController";
import Login from "./pages/Login";
import SelectProfile from "./pages/SelectProfile";
import PendingApplications from "./pages/PendingApplications";
import { AppProvider, useOperationalStore, useSessionStore } from "./context/AppContext";
import { AuthSessionProvider, useAuthSession } from "./contexts/AuthSessionProvider";
import { MembershipProvider, useMembershipSession } from "./contexts/MembershipProvider";
import { OperationalDataProvider, useOperationalData } from "./contexts/OperationalDataProvider";
import { ProfileSessionProvider, useProfileSession } from "./contexts/ProfileSessionProvider";
import { useCompanyStore } from "./context/CompanyContext";
import { isAuthTeardownActive, onAuthTeardown } from "./lib/authLifecycle";
import { preloadImages } from "./lib/imageCache";
import { resolveProfilePhoto } from "./lib/resolveProfilePhoto";
import { preloadRoleRoutes, preloadRoute } from "./lib/routePreload";
import { scheduleBackgroundWork } from "./lib/backgroundWork";
import { lazyPages } from "./lib/lazyPages";
import { membershipHasRole } from "./lib/membershipRoles";
import { writeBatch, doc } from "firebase/firestore";
import { db } from "./lib/firebase";
import { getRuntimePerformanceProfile } from "./lib/runtimePerformance";
import { useAndroidLook } from "./hooks/useLandscapeWorkspace";
import { announceForegroundRoute } from "./lib/foregroundRoute";
import { markSessionBootEvent } from "./lib/sessionBootTelemetry";
import { markProfilePerf } from "./lib/profilePerformanceTelemetry";
import {
  canResumeRoute,
  markSessionResumeHidden,
  resolveBackgroundResumeTarget,
  writeSessionResumeRoute,
} from "./lib/sessionResumeRoute";
import { notePerfRouteRestored } from "./lib/perfTelemetry";
import { handleSafeAppBack } from "./lib/safeBackNavigation";
import { cn } from "./lib/utils";
import { skipEntry, whenEntryRests } from "./components/entry/world";

// Placeholders for Pages
// Páginas sob demanda com pré-carregamento que conta na renderização (src/lib/lazyPages.ts).
const { Portal, NewsFeed, AssistantPage, NotificationsPage, CompetitionsPage, CompetitionDetailPage, CompetitiveProfilePage, ChallengeCreatePage, RoomsPage, ChatPage, CompanyProfilePage, DriverProfilePage, AdminLayout, DriverLayout, AdminFleet, DriverProfile, RankingGlobal, PublicProfile, SeniorPanel, DriverProfileIsolated, RecordTrip, RecruitmentApply, AuditPage, Diagnostics, ApplicationStatus, Manual, TripHistory, JoinCompany, RegisterCompany, AssignJob, Partnerships, Rewards, ActiveJobs, DriverRewards, AddDriver, ManageContract, ContractDetailsPage, Reports } = lazyPages;

// Keep the trip/ranking engines out of the first JavaScript bundle while still
// requesting this warm-up chunk immediately when the app mounts.
const RankingStartupWarmup = lazy(
  () => import("./components/common/RankingStartupWarmup"),
);

const ROUTE_LOADING_ROOT_CLASS = "nvu-route-loading-active";
const ROUTE_LOADING_COUNT_ATTRIBUTE = "data-nvu-route-loading-count";

const updateRouteLoadingRootClass = (delta: 1 | -1) => {
  if (typeof document === "undefined") return;

  const root = document.documentElement;
  const currentCount = Number(
    root.getAttribute(ROUTE_LOADING_COUNT_ATTRIBUTE) || "0",
  );
  const nextCount = Math.max(0, currentCount + delta);

  if (nextCount > 0) {
    root.setAttribute(ROUTE_LOADING_COUNT_ATTRIBUTE, String(nextCount));
  } else {
    root.removeAttribute(ROUTE_LOADING_COUNT_ATTRIBUTE);
  }
  root.classList.toggle(ROUTE_LOADING_ROOT_CLASS, nextCount > 0);
};

const RouteLoading = ({
  fullPage = false,
  reason = "unknown",
}: {
  fullPage?: boolean;
  reason?: string;
}) => {
  useLayoutEffect(() => {
    markProfilePerf("T8_ROUTE_LOADING_START", { reason });
    const stopActivity = beginActivity();
    updateRouteLoadingRootClass(1);
    return () => {
      markProfilePerf("T8_ROUTE_LOADING_END", { reason });
      stopActivity();
      updateRouteLoadingRootClass(-1);
    };
  }, [reason]);

  return (
    <div
      data-nvu-route-loading
      className={`${fullPage ? "min-h-screen" : "min-h-[38vh]"} relative flex items-center justify-center bg-gray-50 dark:bg-nvu-page`}
      role="status"
      aria-live="polite"
    >
      <div
        data-nvu-background-brand
        data-nvu-route-loading-brand
        className="flex flex-col items-center gap-2 opacity-70"
      >
        <span className="text-lg font-bold tracking-[0.22em] text-slate-800 dark:text-white">
          NVU
        </span>
        <span className="h-0.5 w-10 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
          <span className="block h-full w-1/2 rounded-full bg-blue-500 motion-safe:animate-[nvu-progress_900ms_ease-in-out_infinite]" />
        </span>
      </div>
      <span className="sr-only">Abrindo conteúdo</span>
    </div>
  );
};

/**
 * Páginas de tela cheia (login, seleção de perfil, layouts) têm o próprio limite de carregamento.
 * Páginas dentro do painel (Admin/Driver) NÃO criam um limite novo: um Suspense novo mostra a tela
 * de carregamento mesmo numa transição (e o React a mantém por ~300 ms). Sem ele, a espera fica no
 * limite já visível do RetainedWorkspaceOutlet e a navegação (sempre em transição) mantém a tela
 * anterior até o código da página chegar.
 */
const LazyRoute = ({
  children,
  fullPage = false,
  opening = false,
}: {
  children: React.ReactNode;
  fullPage?: boolean;
  /** Abertura suave (páginas fora dos painéis; a entrada e os painéis têm a própria). */
  opening?: boolean;
}) => fullPage ? (
  <Suspense fallback={<RouteLoading fullPage reason="lazy-chunk-pending" />}>
    {children}
    {opening && <FullPageOpening />}
  </Suspense>
) : <>{children}</>;


/** Aba do painel do motorista, que fica no estado da navegação (não no endereço). */
const readProfileTabState = (state: unknown): unknown =>
  state && typeof state === "object" && "profileTab" in state
    ? (state as { profileTab?: unknown }).profileTab
    : undefined;

/**
 * Persists the last valid in-app section and restores it only after the current
 * Firebase session and canonical memberships are ready. A direct refresh of a
 * workspace URL is never normalized to `/`; the browser/WebView route is
 * preserved and ProtectedRoute remains the authorization boundary.
 */
const SessionRouteMemory = () => {
  const location = useLocation();
  const { authInitialized, currentUser, sessionUiReady } = useSessionStore();

  useEffect(() => {
    // A direct refresh/deep link keeps its explicit URL. This component only
    // records it after Firebase has identified the same user; it never replaces
    // the route with `/` and never bypasses the explicit profile selector.
    if (!authInitialized || !sessionUiReady || !currentUser?.id) return;
    if (!canResumeRoute(location.pathname)) return;
    writeSessionResumeRoute(
      currentUser.id,
      location.pathname,
      location.search,
      readProfileTabState(location.state),
    );
  }, [
    authInitialized,
    currentUser?.id,
    location.pathname,
    location.search,
    location.state,
    sessionUiReady,
  ]);

  // Marca a saída para segundo plano na tela atual. Se o Android encerrar o app enquanto ele
  // está fora, a reabertura logo em seguida volta para esta tela (ver resolveBackgroundResumeTarget).
  // Ao voltar com o app vivo, a marca é desfeita regravando a rota.
  const uid = currentUser?.id || "";
  const resumable = Boolean(authInitialized && sessionUiReady && uid && canResumeRoute(location.pathname));
  useEffect(() => {
    if (!resumable) return;
    const markHidden = () => markSessionResumeHidden(uid);
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") markHidden();
      else writeSessionResumeRoute(uid, location.pathname, location.search, readProfileTabState(location.state));
    };
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("pagehide", markHidden);
    let nativeListener: { remove: () => Promise<void> } | null = null;
    let disposed = false;
    if (Capacitor.isNativePlatform()) {
      void CapacitorApp.addListener("appStateChange", ({ isActive }) => {
        if (!isActive) markHidden();
      }).then((listener) => {
        if (disposed) void listener.remove();
        else nativeListener = listener;
      }).catch(() => undefined);
    }
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("pagehide", markHidden);
      void nativeListener?.remove();
    };
  }, [location.pathname, location.search, location.state, resumable, uid]);

  return null;
};

/** Scope scroll offsets to the signed-in company, including route-state pages. */
const RouteScrollMemory = () => {
  const { currentUser } = useAuthSession();
  const { activeCompanyId } = useMembershipSession();
  return <WorkspaceScrollMemory scope={`${currentUser?.id || "guest"}:${activeCompanyId || ""}`} />;
};

const RouteWarmup = ({ pathname }: { pathname: string }) => {
  const {
    authInitialized,
    sessionUiReady,
    currentUser,
  } = useAuthSession();
  const { activeRole } = useProfileSession();
  const { activeCompanyId, allCompanies, companiesLoading } = useMembershipSession();
  const backgroundLogoSignatureRef = useRef("");
  const holdSpeculativeWarmup =
    pathname === "/login" ||
    pathname === "/select-profile" ||
    pathname === "/pending-applications" ||
    pathname === "/status";

  const activeCompany = useMemo(
    () => allCompanies.find((company) => company.id === activeCompanyId),
    [activeCompanyId, allCompanies],
  );
  const currentUserPhoto = resolveProfilePhoto(currentUser);
  const identityImages = useMemo(
    () =>
      Array.from(
        new Set(
          [
            currentUserPhoto,
            activeCompany?.logoUrl,
            activeCompany?.logoURL,
            (activeCompany as any)?.logo,
          ]
            .map((value) => String(value || "").trim())
            .filter(Boolean),
        ),
      ),
    [
      activeCompany?.logoURL,
      activeCompany?.logoUrl,
      (activeCompany as any)?.logo,
      currentUserPhoto,
    ],
  );
  const identityImageSignature = identityImages.join("|");

  useLayoutEffect(() => {
    activateDisplayViewer(currentUser?.id || "public");
    return onAuthTeardown(() => activateDisplayViewer("public"));
  }, [currentUser?.id]);

  useEffect(() => {
    if (!currentUser?.id) return;
    const uid = currentUser.id;
    // Hydrate disk bytes while the driver is still filling the trip form,
    // before History/Profile mounts. No waiting for the destination page.
    void hydrateDisplayImages(uid);
    identityImages.forEach(url => { void cacheDisplayImage(uid, url); });
    const warmCover = async (scope: "driver" | "company", profileId: string, profile: unknown) => {
      const target = { scope, profileId };
      const cached = await getProfileCover(uid, target);
      if (cached?.imageDataUrl) void preloadImage(cached.imageDataUrl, "high");
      const known = resolveProfileCover(profile);
      if (known.url) {
        await cacheProfileCover(uid, target, known);
        const saved = await getProfileCover(uid, target);
        if (saved?.imageDataUrl) void preloadImage(saved.imageDataUrl, "high");
      }
    };
    void warmCover("driver", uid, currentUser).catch(() => undefined);
    if (activeCompany?.id) void warmCover("company", activeCompany.id, activeCompany).catch(() => undefined);
  }, [currentUser?.id, (currentUser as any)?.profileCoverURL, (currentUser as any)?.profileCoverRevision,
    activeCompany?.id, (activeCompany as any)?.profileCoverURL, (activeCompany as any)?.profileCoverRevision, identityImageSignature]);

  useLayoutEffect(() => {
    if (!authInitialized || !currentUser) return;

    // SelectProfile remains interaction-first: preload only the two primary
    // workspace destinations while the user reads the selector. This moves
    // network/module work before the tap without starting operational listeners
    // or secondary pages, so clicking Admin/Motorista does not reveal a full
    // page Suspense fallback while its shell chunk is fetched.
    void preloadRoute("/select-profile");
    if (pathname === "/select-profile" && currentUser) {
      // Só com a entrada parada: interpretar os dois painéis na chegada da tela segurava a linha principal. O toque em um
      // perfil não espera por isto: ele pede a própria página no pointerdown.
      return whenEntryRests(() => {
        void preloadRoute("/admin/fleet").catch(() => undefined);
        void preloadRoute("/driver/profile").catch(() => undefined);
      });
    }
  }, [
    activeRole,
    authInitialized,
    currentUser?.id,
    holdSpeculativeWarmup,
    pathname,
    sessionUiReady,
  ]);

  useEffect(() => {
    if (!authInitialized || !activeRole || companiesLoading) return;

    // The selector/status surfaces must not spend their first interactive
    // frames decoding even "helpful" identity images in the background. The
    // visible StableImage instances load what is actually on screen; every
    // speculative image warm-up resumes after the user enters a workspace.
    if (holdSpeculativeWarmup) return;

    const runtime = getRuntimePerformanceProfile();
    if (identityImages.length > 0) {
      void preloadImages(
        identityImages,
        runtime.mobileViewport ? 1 : 2,
        "high",
      );
    }

    // While the lightweight selector/status screens are active, stop here.
    // Identity images above are part of the visible UI; the remaining catalog
    // logos are speculative and must not compete with taps or panel opening.
    if (runtime.backgroundImageLimit <= 0) return;

    const additionalLogos = Array.from(
      new Set(
        allCompanies
          .flatMap((company: any) => [
            company.logoUrl,
            company.logoURL,
            company.logo,
          ])
          .map((value) => String(value || "").trim())
          .filter(Boolean),
      ),
    )
      .filter((url) => !identityImages.includes(url))
      .slice(0, runtime.backgroundImageLimit);
    const signature = additionalLogos.join("|");
    if (!signature || backgroundLogoSignatureRef.current === signature) return;
    backgroundLogoSignatureRef.current = signature;

    const warmLogos = () =>
      void preloadImages(
        additionalLogos,
        runtime.backgroundImageConcurrency,
        "low",
      );
    // 1.0.716: pelo organizador único do trabalho de fundo (pausa enquanto a pessoa toca/rola).
    let cancelWork: (() => void) | null = null;
    const timer = window.setTimeout(() => {
      cancelWork = scheduleBackgroundWork("company-logos", warmLogos, { priority: "low" });
    }, runtime.backgroundWarmupDelayMs);

    return () => {
      window.clearTimeout(timer);
      cancelWork?.();
    };
  }, [
    activeRole,
    allCompanies,
    authInitialized,
    companiesLoading,
    identityImageSignature,
    identityImages,
    holdSpeculativeWarmup,
  ]);

  useEffect(() => {
    const nativeLocalCode = Capacitor.isNativePlatform();
    if (
      !authInitialized ||
      !sessionUiReady ||
      (!activeRole && !(nativeLocalCode && pathname === "/select-profile")) ||
      (holdSpeculativeWarmup && !(nativeLocalCode && pathname === "/select-profile"))
    ) return;

    const runtime = getRuntimePerformanceProfile();
    if (!runtime.allowSecondaryRouteWarmup && !nativeLocalCode) return;

    const warmRoutes = () => {
      void preloadRoleRoutes(activeRole || "driver");
    };
    // 1.0.716: cada módulo já passa pelo organizador único do trabalho de fundo (routePreload).
    // Em Selecionar perfil, as demais páginas vêm depois das duas que o toque pode abrir.
    let timer = 0;
    const start = () => { timer = window.setTimeout(warmRoutes, nativeLocalCode ? 150 : runtime.mobileViewport ? 3200 : 1400); };
    const cancelStart = pathname === "/select-profile" ? whenEntryRests(() => { start(); }) : (start(), () => undefined);

    return () => {
      cancelStart();
      window.clearTimeout(timer);
    };
  }, [
    authInitialized,
    sessionUiReady,
    activeRole,
    holdSpeculativeWarmup,
    pathname,
  ]);

  return null;
};

/**
 * Ranking data and photo warm-up is intentionally not part of the first
 * authenticated render. It opens several Firestore listeners and decodes
 * many images, so starting it immediately after login makes the first profile
 * feel slower even when the route itself is ready. Once the shell has had an
 * idle window, the existing account-scoped warm-up can proceed normally.
 */
const DeferredRankingWarmup = ({ pathname }: { pathname: string }) => {
  const { authInitialized, sessionReady, currentUser, activeRole } =
    useSessionStore();
  const [enabled, setEnabled] = useState(false);
  const runtime = useMemo(getRuntimePerformanceProfile, []);
  const holdRankingWarmup =
    pathname === "/login" ||
    pathname === "/select-profile" ||
    pathname === "/pending-applications" ||
    pathname === "/status";

  useEffect(() => {
    if (
      !authInitialized ||
      !sessionReady ||
      !currentUser ||
      !activeRole ||
      holdRankingWarmup
    ) {
      setEnabled(false);
      return;
    }

    let cancelled = false;
    const enable = () => {
      if (!cancelled) setEnabled(true);
    };

    // Code-only hot routes are warmed separately. On constrained devices the
    // hidden ranking must not open history/profile listeners during operation
    // entry; the ranking page owns its visible reads and persistent snapshot.
    if (!runtime.allowRankingWarmup) { setEnabled(false); return; }

    // 1.0.716: pelo organizador único do trabalho de fundo (pausa enquanto a pessoa toca/rola).
    let cancelWork: (() => void) | null = null;
    const timer = window.setTimeout(() => {
      cancelWork = scheduleBackgroundWork("ranking-warmup", enable, { priority: "low" });
    }, runtime.rankingWarmupDelayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      cancelWork?.();
    };
  }, [
    activeRole,
    authInitialized,
    currentUser?.id,
    holdRankingWarmup,
    runtime.allowRankingWarmup,
    runtime.mobileViewport,
    runtime.rankingWarmupDelayMs,
    sessionReady,
  ]);

  if (holdRankingWarmup || !enabled) return null;
  return (
    <Suspense fallback={null}>
      <RankingStartupWarmup />
    </Suspense>
  );
};

const ProtectedRoute = ({
  children,
  allowedRole,
}: {
  children: React.ReactNode;
  allowedRole: "admin" | "driver";
}) => {
  const location = useLocation();
  const {
    currentUser,
    authInitialized,
    sessionUiReady,
    profileIndex,
    activeProfileContext,
    activeRole,
    isSeniorAuthenticated,
    seniorCompanyId,
  } = useSessionStore();
  const { activeCompanyId, memberships, companies } = useCompanyStore();
  const previousSessionUiReadyRef = useRef<boolean | null>(null);

  useLayoutEffect(() => {
    markProfilePerf("T4_PROTECTED_ROUTE_ENTER", {
      route: location.pathname,
      reason: `allowed-role:${allowedRole}`,
    });
  }, [allowedRole, location.pathname]);

  useEffect(() => {
    if (previousSessionUiReadyRef.current === sessionUiReady) return;
    previousSessionUiReadyRef.current = sessionUiReady;
    markProfilePerf(
      sessionUiReady ? "T5_SESSION_UI_READY" : "T5_SESSION_UI_NOT_READY",
      { route: location.pathname },
    );
  }, [location.pathname, sessionUiReady]);

  // A direct refresh must preserve the current URL while Firebase restores
  // Auth. Once Auth is definitively signed out, return to the public Portal;
  // a cached identity never bypasses the strict sessionUiReady boundary.
  if (!authInitialized) {
    return <RouteLoading fullPage reason="auth-not-initialized" />;
  }

  if (!currentUser) return <Navigate to="/" replace />;

  // A cached active membership may paint the shell while the canonical listener reconnects;
  // membership confirmation remains the backend authorization authority. The
  // explicit Profile Index selection is the only visual fast path, while the
  // membership/role checks below remain authoritative for protected access.
  const hasCanonicalSelectedProfile = Boolean(
    currentUser &&
      profileIndex.uid === currentUser.id &&
      profileIndex.status === "ready" &&
      activeProfileContext &&
      activeProfileContext.role === activeRole &&
      activeProfileContext.companyId === activeCompanyId,
  );
  if (!sessionUiReady) {
    if (!hasCanonicalSelectedProfile) {
      return <RouteLoading fullPage reason="session-ui-not-ready" />;
    }
  }
  // The legacy password gate lives inside SeniorPanel. Let the route render
  // its login form before a role is configured; Firestore rules temporarily
  // mirror the old authenticated-only access policy.
  const isSeniorPanelRoute = location.pathname.startsWith("/admin/senior");
  const hasSeniorRole = Boolean(
    (currentUser as any).role === "senior" ||
      (Array.isArray((currentUser as any).roles) &&
        (currentUser as any).roles.includes("senior")),
  );
  const hasVerifiedSeniorSession =
    isSeniorAuthenticated && Boolean(seniorCompanyId);
  // Do not create a global membership-loading gate. Without a safe visible
  // membership there is no workspace to select, so return to the lightweight
  // selector, which owns the local membership-verification state.
  if (
    (!activeCompanyId || !activeRole) &&
    !hasSeniorRole &&
    !isSeniorPanelRoute &&
    !hasVerifiedSeniorSession
  )
    return <Navigate to="/select-profile" replace />;

  const activeMembership = memberships.find(
    (membership) =>
      membership.companyId === activeCompanyId &&
      membership.status === "active",
  );
  const activeCompany = companies.find((company) => company.id === activeCompanyId);
  const isOwner = Boolean(
    activeCompany &&
      (activeCompany.ownerId === currentUser.id ||
        activeCompany.userId === currentUser.id),
  );
  // `isSeniorAuthenticated` is set only after Firebase custom-claim
  // validation in the shared session boundary. The company id binds that
  // verified session to the selected Senior workspace; sessionStorage alone
  // never satisfies this guard.
  let hasRoleForCompany = false;

  if (allowedRole === "admin") {
    hasRoleForCompany = Boolean(
      hasSeniorRole ||
        hasVerifiedSeniorSession ||
        isSeniorPanelRoute ||
        membershipHasRole(activeMembership, "admin") ||
        isOwner,
    );
  } else if (allowedRole === "driver") {
    hasRoleForCompany = Boolean(
      membershipHasRole(activeMembership, "driver"),
    );
  }

  if (!hasRoleForCompany) {
    return <Navigate to="/select-profile" replace />;
  }

  if (!hasSeniorRole && !hasVerifiedSeniorSession && !isSeniorPanelRoute && activeRole && activeRole !== allowedRole) {
    return (
      <Navigate to={activeRole === "admin" ? "/admin" : "/driver"} replace />
    );
  }

  return <>{children}</>;
};

function AppRouteContent() {
  const location = useLocation();
  const navigate = useNavigate();
  const androidLook = useAndroidLook();
  const { currentUser, profileIndex } = useSessionStore();
  const { activeRole } = useProfileSession();
  const { activeCompanyId } = useMembershipSession();
  const rankingScope = currentUser?.id ? `${currentUser.id}:${activeCompanyId || ""}:${activeRole || ""}` : "";
  const isOnboardingSurface =
    location.pathname === "/select-profile" ||
    location.pathname === "/status" ||
    location.pathname === "/pending-applications" ||
    location.pathname === "/register-company" ||
    location.pathname === "/apply" ||
    location.pathname.startsWith("/apply/");

  useEffect(() => {
    // A previous APK could leave the native projection service alive while a
    // user enters the public recruitment flow. Never request or preserve screen
    // sharing on onboarding surfaces; operational routes remain untouched.
    const shouldCleanResidualProjection =
      isOnboardingSurface &&
      (location.pathname !== "/select-profile" ||
        profileIndex.status !== "ready" ||
        profileIndex.profiles.length === 0);
    if (!shouldCleanResidualProjection || !Capacitor.isNativePlatform()) return;

    let cancelled = false;
    void import("./lib/gtoObserver").then(async ({ GtoObserver, isGtoObserverAvailable }) => {
      if (cancelled || !isGtoObserverAvailable()) return;
      try {
        await GtoObserver.logoutCleanup();
      } catch (cleanupError) {
        // APKs predating logoutCleanup still expose stopObserver. This fallback
        // is deliberately limited to onboarding and remains best-effort.
        try {
          await GtoObserver.stopObserver();
        } catch (fallbackError) {
          console.info("[NVU Onboarding] Projeção residual não estava disponível.", {
            cleanupError,
            fallbackError,
          });
        }
      }
    }).catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [
    isOnboardingSurface,
    location.key,
    location.pathname,
    profileIndex.profiles.length,
    profileIndex.status,
  ]);
  const initialSessionSelectorRedirectRef = useRef(false);
  const backgroundLocation = (
    location.state as { backgroundLocation?: typeof location } | null
  )?.backgroundLocation;

  // AppProvider intentionally lives outside BrowserRouter. Mirror only the
  // foreground pathname to it so expensive account-scoped realtime work can
  // be paused while interaction-first screens (notably Select Profile) are
  // visible. useLayoutEffect publishes before the next paint on route changes.
  useLayoutEffect(() => {
    announceForegroundRoute(location.pathname);
    markSessionBootEvent(
      "FIRST_RENDER",
      {
        uidPresent: Boolean(currentUser?.id),
        role: activeRole,
        routePresent: Boolean(location.pathname),
      },
      "FIRST_RENDER",
    );
  }, [activeRole, currentUser?.id, location.pathname]);

  // O app reabriu direto numa página de trabalho: a tela de entrada, que ia abrir, dá lugar a ela já pintada.
  useEffect(() => { if (!["/", "/login", "/select-profile"].includes(location.pathname)) void skipEntry(); }, [location.pathname]);

  useLayoutEffect(() => {
    if (initialSessionSelectorRedirectRef.current) return;
    if (!currentUser?.id) return;

    const navigationState = location.state as
      | { nvuExplicitProfileSelection?: boolean }
      | null;
    if (
      location.pathname === "/select-profile" &&
      navigationState?.nvuExplicitProfileSelection
    ) {
      initialSessionSelectorRedirectRef.current = true;
      return;
    }
    // This resolver is only for an authenticated boot already occurring on a
    // session-entry route. Public recruitment/cadastro routes must remain the
    // current intent after Google Auth so their own handler can open step 2.
    if (
      location.pathname !== "/" &&
      location.pathname !== "/login" &&
      location.pathname !== "/select-profile"
    ) {
      return;
    }
    if (profileIndex.status === "resolving") return;

    initialSessionSelectorRedirectRef.current = true;
    const singleProfileDestination =
      profileIndex.status === "ready" && profileIndex.profiles.length === 1
        ? profileIndex.profiles[0].destination
        : null;
    // Android encerrou o app em segundo plano e ele reabriu na raiz: volta para a tela em que a
    // pessoa estava, como numa recarga da própria tela. Vale só para o perfil que já estava em uso
    // (o único perfil, ou o perfil ativo gravado desta conta e ainda válido no índice); sem ele, o
    // seletor aparece como antes. /login e /select-profile explícitos nunca são desviados.
    const activeProfileDestination =
      profileIndex.status === "ready" && profileIndex.profiles.length > 1
        ? profileIndex.profiles.find(
            (profile) =>
              profile.valid &&
              profile.role === activeRole &&
              profile.companyId === activeCompanyId,
          )?.destination || null
        : null;
    const resumeProfileDestination =
      singleProfileDestination || activeProfileDestination;
    const backgroundResumeTarget =
      resumeProfileDestination &&
      location.pathname === "/" &&
      Capacitor.isNativePlatform()
        ? resolveBackgroundResumeTarget({
            uid: currentUser.id,
            destination: resumeProfileDestination,
          })
        : null;
    const targetPath = backgroundResumeTarget
      ? backgroundResumeTarget.path
      : singleProfileDestination
        ? singleProfileDestination
        : "/select-profile";
    if (backgroundResumeTarget) notePerfRouteRestored();
    void preloadRoute(targetPath).catch(() => undefined);
    navigate(targetPath, {
      replace: true,
      state: {
        nvuNativeSessionResume: true,
        nvuBackgroundRouteResume: Boolean(backgroundResumeTarget),
        ...(backgroundResumeTarget?.profileTab
          ? { profileTab: backgroundResumeTarget.profileTab }
          : {}),
        profileIndexStatus: profileIndex.status,
      },
    });
    markSessionBootEvent(
      "ROUTE_RESTORED",
      {
        uidPresent: true,
        role: profileIndex.profiles[0]?.role || activeRole,
        companyPresent: Boolean(profileIndex.profiles[0]?.companyId),
        routePresent: Boolean(targetPath),
      },
      "ROUTE_RESTORED",
    );
  }, [
    activeCompanyId,
    activeRole,
    currentUser?.id,
    location.pathname,
    location.state,
    navigate,
    profileIndex,
  ]);

  return (
    <RealLocationContext.Provider value={location}>
      <WindowsAutomationBridge />
      <VoiceAssistantBridge />
      <VoiceAssistantEvents />
      <VoiceContextBridge />
      <NvuStatusBarController />
      <SessionRouteMemory />
      <RouteWarmup pathname={location.pathname} />
      <DeferredRankingWarmup pathname={location.pathname} />
      <NotificationToastListener />
      <NotificationNavigationListener />
      <OfflineSyncToastListener />
      <RoleTransitionOverlay />
      <RouteScrollMemory />
      <WorkspaceSwipeNavigation />
      <FluidityAutoTestRunner />
      <Routes location={backgroundLocation ?? location}>
        {/* Public Routes */}
        <Route path="/" element={<LazyRoute fullPage><Portal /></LazyRoute>} />
        <Route path="/login" element={<LazyRoute fullPage><Login /></LazyRoute>} />
        <Route path="/select-profile" element={<LazyRoute fullPage><SelectProfile /></LazyRoute>} />
        <Route path="/apply" element={<LazyRoute fullPage opening><RecruitmentApply /></LazyRoute>} />
        <Route path="/apply/:companyId" element={<LazyRoute fullPage opening><RecruitmentApply /></LazyRoute>} />
        <Route path="/register-company" element={<LazyRoute fullPage opening><RegisterCompany /></LazyRoute>} />
        <Route path="/status" element={<LazyRoute fullPage opening><ApplicationStatus /></LazyRoute>} />
        <Route path="/diagnostics" element={<LazyRoute fullPage opening><Diagnostics /></LazyRoute>} />
        <Route path="/pending-applications" element={<LazyRoute fullPage opening><PendingApplications /></LazyRoute>} />
        <Route path="/audit" element={<LazyRoute fullPage opening><AuditPage /></LazyRoute>} />
        <Route path="/public/company/:companyId" element={<LazyRoute fullPage opening><PublicProfile /></LazyRoute>} />
        <Route path="/public/driver/:driverId" element={<LazyRoute fullPage opening><PublicProfile /></LazyRoute>} />

        {/* Admin Routes */}
        <Route
          path="/admin"
          element={
            <ProtectedRoute allowedRole="admin">
              <LazyRoute fullPage><AdminLayout /></LazyRoute>
            </ProtectedRoute>
          }
        >
          <Route index element={<Navigate to="fleet" replace />} />
          <Route path="fleet" element={<AdminFleet />} />
          <Route path="operations" element={<Navigate to="fleet" replace />} />
          <Route path="assign" element={<LazyRoute><AssignJob /></LazyRoute>} />
          <Route path="parcerias" element={<LazyRoute><Partnerships /></LazyRoute>} />
          <Route path="recompensas" element={<LazyRoute><Rewards /></LazyRoute>} />
          <Route path="trabalhos-ativos" element={<LazyRoute><ActiveJobs /></LazyRoute>} />
          <Route path="assistente" element={<LazyRoute><AssistantPage /></LazyRoute>} />
          <Route path="notificacoes" element={<LazyRoute><NotificationsPage /></LazyRoute>} />
          <Route path="competicoes" element={<LazyRoute><ArenaBetaAccessGate><CompetitionsPage /></ArenaBetaAccessGate></LazyRoute>} />
          <Route path="competicoes/novo" element={<LazyRoute><ArenaBetaAccessGate><ChallengeCreatePage /></ArenaBetaAccessGate></LazyRoute>} />
          <Route path="competicoes/salas" element={<LazyRoute><ArenaBetaAccessGate><RoomsPage /></ArenaBetaAccessGate></LazyRoute>} />
          <Route path="competicoes/perfil/:kind/:id" element={<LazyRoute><ArenaBetaAccessGate><CompetitiveProfilePage /></ArenaBetaAccessGate></LazyRoute>} />
          <Route path="competicoes/:id" element={<LazyRoute><ArenaBetaAccessGate><CompetitionDetailPage /></ArenaBetaAccessGate></LazyRoute>} />
          <Route path="chat" element={<LazyRoute><ChatPage /></LazyRoute>} />
          <Route path="chat/:threadId" element={<LazyRoute><ChatPage /></LazyRoute>} />
          <Route path="empresa/:id" element={<LazyRoute><CompanyProfilePage /></LazyRoute>} />
          <Route path="motorista/:id" element={<LazyRoute><DriverProfilePage /></LazyRoute>} />
          <Route path="add-driver" element={<LazyRoute><AddDriver /></LazyRoute>} />
          <Route path="contract/new" element={<LazyRoute><ManageContract /></LazyRoute>} />
          <Route path="contract/:id" element={<LazyRoute><ContractDetailsPage /></LazyRoute>} />
          <Route path="contract/:id/edit" element={<LazyRoute><ManageContract /></LazyRoute>} />
          <Route path="senior" element={<LazyRoute><SeniorPanel /></LazyRoute>} />
          <Route path="reports" element={<Reports />} />
          <Route path="history" element={<TripHistory />} />
          <Route path="news" element={<NewsFeed />} />
          <Route path="manual" element={<LazyRoute><Manual /></LazyRoute>} />
          <Route path="driver/:id" element={<LazyRoute><DriverProfileIsolated /></LazyRoute>} />
          <Route path="driver/:id/perfil" element={<LazyRoute><DriverProfilePage /></LazyRoute>} />
        </Route>

        {/* Driver Routes */}
        <Route path="/ranking" element={<LazyRoute fullPage><RankingGlobal /></LazyRoute>} />
        <Route
          path="/driver"
          element={
            <ProtectedRoute allowedRole="driver">
              <LazyRoute fullPage><DriverLayout /></LazyRoute>
            </ProtectedRoute>
          }
        >
          <Route index element={<Navigate to="profile" replace />} />
          <Route path="profile" element={<DriverProfile />} />
          <Route path="join" element={<LazyRoute><JoinCompany /></LazyRoute>} />
          <Route path="companies" element={<LazyRoute><JoinCompany mode="browse" /></LazyRoute>} />
          <Route path="trip" element={<LazyRoute><RecordTrip /></LazyRoute>} />
          <Route path="recompensas" element={<LazyRoute><DriverRewards /></LazyRoute>} />
          <Route path="assistente" element={<LazyRoute><AssistantPage /></LazyRoute>} />
          <Route path="notificacoes" element={<LazyRoute><NotificationsPage /></LazyRoute>} />
          <Route path="competicoes" element={<LazyRoute><ArenaBetaAccessGate><CompetitionsPage /></ArenaBetaAccessGate></LazyRoute>} />
          <Route path="competicoes/novo" element={<LazyRoute><ArenaBetaAccessGate><ChallengeCreatePage /></ArenaBetaAccessGate></LazyRoute>} />
          <Route path="competicoes/salas" element={<LazyRoute><ArenaBetaAccessGate><RoomsPage /></ArenaBetaAccessGate></LazyRoute>} />
          <Route path="competicoes/perfil/:kind/:id" element={<LazyRoute><ArenaBetaAccessGate><CompetitiveProfilePage /></ArenaBetaAccessGate></LazyRoute>} />
          <Route path="competicoes/:id" element={<LazyRoute><ArenaBetaAccessGate><CompetitionDetailPage /></ArenaBetaAccessGate></LazyRoute>} />
          <Route path="chat" element={<LazyRoute><ChatPage /></LazyRoute>} />
          <Route path="chat/:threadId" element={<LazyRoute><ChatPage /></LazyRoute>} />
          <Route path="empresa/:id" element={<LazyRoute><CompanyProfilePage /></LazyRoute>} />
          <Route path="motorista/:id" element={<LazyRoute><DriverProfilePage /></LazyRoute>} />
          <Route path="history" element={<TripHistory />} />
          <Route path="news" element={<NewsFeed />} />
          <Route path="reports" element={<Reports />} />
          <Route path="manual" element={<LazyRoute><Manual /></LazyRoute>} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {/* Ranking: página da dock retida e pré-renderizada (entra junto com o dedo no arraste lateral). */}
      <RetainedRankingOverlay
        open={Boolean(backgroundLocation) && location.pathname === "/ranking"}
        scope={rankingScope}
        activeRole={activeRole}
        className={cn(
          "nvu-ranking-overlay fixed inset-0 z-[2000] overflow-y-auto overscroll-contain bg-gray-50 dark:bg-nvu-page",
          androidLook && "nvu-native-android",
        )}
      />
      <DesktopFrame pathname={location.pathname} />
    </RealLocationContext.Provider>
  );
}

function AppRoutes() {
  return (
    <BrowserRouter>
      <RouteMotion><AppRouteContent /></RouteMotion>
    </BrowserRouter>
  );
}

const LegacyMigration = () => {
  const { jobs, contracts } = useOperationalData();

  useEffect(() => {
    if (jobs.length === 0 || contracts.length === 0) return;
    
    // Usando uma nova chave para garantir a execução
    if (localStorage.getItem("legacy_migration_v2_done")) return;

    let cancelled = false;
    const removeTeardownListener = onAuthTeardown(() => {
      cancelled = true;
    });

    const runMigration = async () => {
      try {
        if (cancelled || isAuthTeardownActive()) return;
        const batch = writeBatch(db);
        let updates = 0;

        const startDate = new Date("2026-06-01T00:00:00-03:00");
        const endDate = new Date("2026-06-12T23:59:59-03:00");

        console.log("=== RELATÓRIO DE MIGRAÇÃO DE CONTRATOS LEGADOS ===");
        let totalAnalyzed = 0;
        let metCriteria = 0;
        let actuallyUpdated = 0;

        for (const job of jobs) {
          if (cancelled || isAuthTeardownActive()) return;
          totalAnalyzed++;
          
          if (job.status !== "completed") {
            continue;
          }

          const contract = contracts.find((c) => c.id === job.contractId);
          if (!contract) {
             continue;
          }

          const TARGET_CONTRACT_IDS = ["id_do_contrato_bs10", "id_do_contrato_bs20"];
          const isTargetContract = TARGET_CONTRACT_IDS.includes(contract.id);

          if (!isTargetContract) {
            continue;
          }

          const hasNewTemporalFields = !!job.completedAt || !!job.assignedAt || !!job.dueAt;
          
          const dateStr = job.createdAt || job.deadlineDate || "";
          const jobDate = dateStr ? new Date(dateStr) : null;
          let isWithinDateRange = false;
          if (jobDate && !isNaN(jobDate.getTime())) {
             isWithinDateRange = jobDate >= startDate && jobDate <= endDate;
          }

          if (isTargetContract && !hasNewTemporalFields && isWithinDateRange) {
              metCriteria++;
              
              if (job.completionStatus !== "on_time") {
                console.log(`[Job ${job.id}] Elegível. Alterando para 'on_time'. (Contrato ID: ${contract.id}, Data: ${dateStr})`);
                const ref = doc(db, "trabalhos", job.id);
                batch.update(ref, { completionStatus: "on_time" });
                updates++;
                actuallyUpdated++;
              } else {
                console.log(`[Job ${job.id}] Elegível, mas já testava como 'on_time'.`);
              }
          } else {
             console.log(`[Job ${job.id}] Contrato ${contract.id} ignorado. Motivos: 
               - Campos novos detectados: ${hasNewTemporalFields}
               - Pertence ao intervalo (01 a 12 Jun): ${isWithinDateRange} (${jobDate})`);
          }
        }

        console.log(`- Contratos analisados (total de trabalhos): ${totalAnalyzed}`);
        console.log(`- Contratos que atenderam aos critérios (elegíveis): ${metCriteria}`);
        console.log(`- Contratos efetivamente atualizados para 'on_time': ${actuallyUpdated}`);
        console.log("==================================================");

        if (updates > 0) {
          if (cancelled || isAuthTeardownActive()) return;
          await batch.commit();
          console.log(`[Legacy Migration] Lote com ${updates} contratos concluído com sucesso.`);
        }
        if (!cancelled && !isAuthTeardownActive()) {
          localStorage.setItem("legacy_migration_v2_done", "true");
        }
      } catch (e) {
        if (!cancelled && !isAuthTeardownActive()) {
          console.warn("Migration error:", e);
        }
      }
    };

    void runMigration();
    return () => {
      cancelled = true;
      removeTeardownListener();
    };
  }, [jobs, contracts]);

  return null;
};

const ContractSnapshotMigration = () => {
  const { jobs, contracts } = useOperationalData();

  useEffect(() => {
    if (jobs.length === 0 || contracts.length === 0) return;

    if (localStorage.getItem("contract_snapshot_migration_v1_done")) return;

    let cancelled = false;
    const removeTeardownListener = onAuthTeardown(() => {
      cancelled = true;
    });

    const runMigration = async () => {
      try {
        if (cancelled || isAuthTeardownActive()) return;
        const batch = writeBatch(db);
        let updates = 0;

        console.log("=== INICIANDO MIGRAÇÃO DE CONTRATOS (SNAPSHOTS) ===");

        for (const job of jobs) {
          if (cancelled || isAuthTeardownActive()) return;
          if (job.status !== "completed") continue;
          if (job.contractNameSnapshot) continue; // Already migrated

          const contract = contracts.find((c) => c.id === job.contractId);
          const finalName = contract?.name || (contract as any)?.nome || (job as any).contractName || (job as any).nomeContrato || "Contrato não identificado";
          const ref = doc(db, "trabalhos", job.id);
          batch.update(ref, { contractNameSnapshot: finalName });
          updates++;
          console.log(`[Snapshot Migration] Atualizando job ${job.id} com contrato: ${finalName}`);
        }

        if (updates > 0) {
          if (cancelled || isAuthTeardownActive()) return;
          await batch.commit();
          console.log(`[Snapshot Migration] ${updates} jobs atualizados.`);
        } else {
          console.log(`[Snapshot Migration] Nenhum job precisava ser atualizado.`);
        }

        if (!cancelled && !isAuthTeardownActive()) {
          localStorage.setItem("contract_snapshot_migration_v1_done", "true");
        }
      } catch (e) {
        if (!cancelled && !isAuthTeardownActive()) {
          console.warn("[Snapshot Migration] Erro:", e);
        }
      }
    };

    void runMigration();
    return () => {
      cancelled = true;
      removeTeardownListener();
    };
  }, [jobs, contracts]);

  return null;
};

const CLIENT_MIGRATIONS_ENABLED =
  String(import.meta.env.VITE_ENABLE_CLIENT_MIGRATIONS).toLowerCase() === "true";

export default function App() {
  useEffect(() => startProfileCoverSync(), []);
  useEffect(() => startCompanyDescriptionSync(), []);
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let disposed = false;
    let backButtonListener: { remove: () => Promise<void> } | null = null;
    let appStateListener: { remove: () => Promise<void> } | null = null;

    void import("@capacitor/app")
      .then(async ({ App: CapacitorApp }) => {
        if (disposed) return;

        let inactiveAt: number | null = null;
        [backButtonListener, appStateListener] = await Promise.all([
          CapacitorApp.addListener("backButton", ({ canGoBack }) => {
            handleSafeAppBack({
              canGoBack,
              exitApp: () => void CapacitorApp.exitApp(),
            });
          }),
          CapacitorApp.addListener("appStateChange", ({ isActive }) => {
            if (!isActive) {
              inactiveAt = Date.now();
              return;
            }

            const wasInactiveForMs = inactiveAt ? Date.now() - inactiveAt : 0;
            inactiveAt = null;
            // A long Android activity pause is an auth recovery event. Keep the
            // existing threshold so short focus changes remain lightweight.
            if (wasInactiveForMs >= 12_000) {
              window.dispatchEvent(new Event("nvu-session-refresh"));
            }
          }),
        ]);

        if (disposed) {
          void backButtonListener?.remove();
          void appStateListener?.remove();
        }
      })
      .catch((error) => {
        console.warn("[NVU Native] Capacitor App listeners unavailable:", error);
      });

    return () => {
      disposed = true;
      void backButtonListener?.remove();
      void appStateListener?.remove();
    };
  }, []);

  return (
    <AppProvider>
      <AuthSessionProvider>
        <MembershipProvider>
          <ProfileSessionProvider>
            <OperationalDataProvider>
              <AutomaticOperationsProvider>
              <InitialBootOverlay />
              {CLIENT_MIGRATIONS_ENABLED && (
                <>
                  <ContractSnapshotMigration />
                  <LegacyMigration />
                </>
              )}
              <Toaster position="top-right" richColors />
              <ActivityIndicator />
              <LiveUpdateStatus />
              <AppRoutes />
              </AutomaticOperationsProvider>
            </OperationalDataProvider>
          </ProfileSessionProvider>
        </MembershipProvider>
      </AuthSessionProvider>
    </AppProvider>
  );
}
