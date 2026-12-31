import React, { useCallback, useEffect, useState, useMemo, useRef } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useSessionStore } from "../context/AppContext";
import { useCompanyStore } from "../context/CompanyContext";
import { resolveProfilePhoto } from "../lib/resolveProfilePhoto";
import {
  Building2,
  ClipboardClock,
  ArrowLeft,
} from "lucide-react";
import { EntryStage } from "../components/entry/EntryStage";
import { EntryIcon, NvuLogo } from "../components/entry/EntryIcons";
import { entryFrame, HOME_VIEW, sideBoxes } from "../components/entry/layout";
import { useEntryVehicle } from "../components/entry/useEntryVehicle";
import { leadEntry, openEntrySide } from "../components/entry/world";
import { BackClose } from "../components/common/BackStep";
import { StableImage } from "../components/common/StableImage";
import { lazyPages } from "../lib/lazyPages";
import { preloadRoute } from "../lib/routePreload";
import { markProfilePerf } from "../lib/profilePerformanceTelemetry";
import { useCurrentUserPendingApplications } from "../hooks/useCurrentUserPendingApplications";
import { PendingApplicationsCarousel } from "../components/recruitment/PendingApplicationsCarousel";
import { sessionDiagnosticMessage } from "../services/sessionDiagnostic";
import { resolveProfileSessionGate } from "../services/profileSessionGate";
import type { ProfileIndexProfile } from "../services/profileIndex";

/** Enquanto não se sabe o que mostrar, o ambiente do Acesso continua no lugar: nada de tela de carregamento entre as duas páginas. */
const ProfileSelectionTransition = ({
  label = "Preparando seus perfis",
}: {
  label?: string;
}) => (
  <EntryStage view={HOME_VIEW} ready={false}>
    <main className="en-tela" role="status" aria-live="polite">
      <div className="en-in espera"><h1 className="en-marca"><NvuLogo /></h1><p className="en-sub">{label}</p></div>
    </main>
  </EntryStage>
);

const SessionDiagnosticCard = ({
  diagnostic,
  onRetry,
}: {
  diagnostic: NonNullable<ReturnType<typeof useSessionStore>["sessionDiagnostic"]>;
  onRetry: () => void;
}) => (
  <div className="min-h-screen bg-slate-50 dark:bg-nvu-page flex items-center justify-center p-4 font-sans">
    <div className="nvu-rota-plate w-full max-w-md rounded-3xl bg-white dark:bg-nvu-surface border border-amber-200 dark:border-amber-500/20 shadow-xl dark:shadow-none p-7">
      <div className="mx-auto mb-4 w-14 h-14 rounded-2xl bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-300 flex items-center justify-center">
        <Building2 size={28} />
      </div>
      <h2 className="text-xl font-bold text-slate-900 dark:text-nvu-text text-center">
        Não foi possível confirmar seus vínculos
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-slate-500 dark:text-nvu-muted text-center">
        {sessionDiagnosticMessage(diagnostic)}
      </p>
      <div className="mt-5 rounded-xl bg-slate-50 dark:bg-nvu-strip border border-slate-200 dark:border-nvu-line p-3 text-left text-[11px] leading-relaxed text-slate-500 dark:text-nvu-muted">
        <div><strong>Código:</strong> {diagnostic.code}</div>
        <div><strong>UID:</strong> {diagnostic.uidSuffix || "não autenticada"}</div>
        <div><strong>Geração:</strong> {diagnostic.generation}</div>
        <div><strong>Horário:</strong> {diagnostic.at}</div>
        {diagnostic.detail && <div><strong>Detalhe:</strong> {diagnostic.detail}</div>}
      </div>
      <button
        type="button"
        onClick={onRetry}
        className="mt-6 w-full rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-nvu-accent dark:text-nvu-on-accent dark:hover:bg-nvu-accent/90 dark:focus-visible:ring-2 dark:focus-visible:ring-nvu-accent dark:focus-visible:ring-offset-2 dark:ring-offset-nvu-surface"
      >
        Tentar novamente
      </button>
    </div>
  </div>
);

interface PendingApplicationsAccessProps {
  applications: Parameters<typeof PendingApplicationsCarousel>[0]["applications"];
  currentUser: Parameters<typeof PendingApplicationsCarousel>[0]["currentUser"];
  companies: Parameters<typeof PendingApplicationsCarousel>[0]["companies"];
}

/**
 * The pending page uses a native <dialog>. While closed the browser keeps it
 * out of layout/paint, avoiding the permanent full-screen transparent
 * compositing layer that previously existed above SelectProfile. showModal()
 * is synchronous and does not trigger navigation, Firestore or parent renders.
 */
const PendingApplicationsAccess = React.memo(function PendingApplicationsAccess({
  applications,
  currentUser,
  companies,
}: PendingApplicationsAccessProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  if (applications.length === 0) return null;

  const openPanel = (event?: React.SyntheticEvent) => {
    event?.preventDefault();
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
  };

  const closePanel = (event?: React.SyntheticEvent) => {
    event?.preventDefault();
    const dialog = dialogRef.current;
    if (!dialog?.open) return;
    dialog.close();
  };

  const handleOpenKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    openPanel(event);
  };

  return (
    <>
      <button
        type="button"
        onPointerDown={openPanel}
        onKeyDown={handleOpenKeyDown}
        className="en-pd select-none"
        title="Inscrições e cadastros pendentes"
        aria-label={`Abrir ${applications.length} ${applications.length > 1 ? "solicitações" : "solicitação"} pendente${applications.length > 1 ? "s" : ""}`}
      >
        <EntryIcon name="pend" size={25} />
        <b>
          {applications.length > 9 ? "9+" : applications.length}
        </b>
      </button>

      <dialog
        ref={dialogRef}
        data-nvu-pending-dialog
        aria-label="Inscrições e cadastros pendentes"
        className="fixed inset-0 m-0 h-[100dvh] max-h-none w-screen max-w-none border-0 p-0 overflow-y-auto overscroll-contain bg-slate-50 dark:bg-nvu-page text-slate-900 dark:text-nvu-text"
      >
        <div className="min-h-full flex items-center justify-center p-4 sm:p-6 font-sans">
          <div className="w-full max-w-md">
            <div className="relative text-center mb-6">
              <button
                type="button"
                onPointerDown={closePanel}
                className="absolute left-0 -top-2 w-11 h-11 inline-flex items-center justify-center text-slate-500 hover:text-slate-800 dark:text-nvu-muted dark:hover:text-nvu-text bg-white dark:bg-nvu-surface border border-slate-200 dark:border-nvu-line rounded-full shadow-sm touch-manipulation"
                aria-label="Voltar para seleção de perfil"
              >
                <ArrowLeft size={17} />
              </button>
              <h1 className="nvu-rota-title text-2xl font-bold text-slate-900 dark:text-nvu-text tracking-tight">
                Pendências
              </h1>
              <p className="text-sm text-slate-500 dark:text-nvu-muted mt-1">
                Inscrições e cadastros aguardando avaliação
              </p>
            </div>

            <div className="nvu-rota-plate bg-white dark:bg-nvu-surface rounded-3xl border border-slate-100 dark:border-nvu-line shadow-xl dark:shadow-none p-5 sm:p-6">
              <div className="w-12 h-12 bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-300 rounded-2xl flex items-center justify-center mx-auto mb-5 border border-amber-100 dark:border-amber-500/20">
                <ClipboardClock size={24} />
              </div>
              <PendingApplicationsCarousel
                applications={applications}
                currentUser={currentUser}
                companies={companies}
                deferImages
              />
              <p className="mt-5 text-center text-[11px] sm:text-xs text-slate-400 dark:text-nvu-muted leading-relaxed px-1">
                Você será notificado(a) quando houver uma resposta, se as notificações estiverem ativas.
              </p>
            </div>
          </div>
        </div>
      </dialog>
    </>
  );
});

export default function SelectProfile() {
  const {
    currentUser,
    switchRole,
    membershipsLoaded,
    identityReconciliationStatus,
    sessionDiagnostic,
    sessionRecovering,
    activeRole,
    profileIndex,
    logOutApp,
    refreshSession,
    setSeniorCompanyId,
    setIsSeniorAuthenticated,
  } = useSessionStore();
  const {
    companies,
    allCompanies,
    activeCompanyId,
    memberships,
    companiesLoading,
  } = useCompanyStore();
  const navigate = useNavigate();
  // A empresa em uso já no primeiro quadro: a tela não troca de composição depois de aberta.
  const [selectedCompanyId, setSelectedCompanyId] = useState<string | null>(
    () => [activeCompanyId, currentUser?.companyId].find((id) => id && profileIndex.profiles.some((profile) => profile.companyId === id)) || null,
  );
  const [isSelectorOpen, setIsSelectorOpen] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [profileActionError, setProfileActionError] = useState("");
  const [focusedSide, setFocusedSide] = useState<"admin" | "driver" | "">("");
  const [place, setPlace] = useState(() => ({ frame: entryFrame(window.innerWidth, window.innerHeight), safe: { top: 0, bottom: 0, left: 0, right: 0 } }));
  const switchingRoleRef = useRef(false);

  useEffect(() => {
    if (profileIndex.status === "ready") setProfileActionError("");
  }, [profileIndex.status]);

  const availableCompanies = useMemo(() => {
    const grouped = new Map<
      string,
      { companyId: string; companyName: string; roles: string[] }
    >();
    profileIndex.profiles.forEach((profile) => {
      const existing = grouped.get(profile.companyId);
      if (existing) {
        if (!existing.roles.includes(profile.role)) existing.roles.push(profile.role);
        return;
      }
      grouped.set(profile.companyId, {
        companyId: profile.companyId,
        companyName: profile.displayName,
        roles: [profile.role],
      });
    });
    return Array.from(grouped.values());
  }, [profileIndex.profiles]);

  const {
    applications: pendingApplications,
    loading: pendingApplicationsLoading,
    queryError: pendingApplicationsQueryError,
  } = useCurrentUserPendingApplications(currentUser?.id, currentUser?.email);

  const pendingApplicationCompanies = useMemo(() => {
    const merged = new Map<string, (typeof allCompanies)[number]>();
    [...allCompanies, ...companies].forEach((company) => merged.set(company.id, company));
    return Array.from(merged.values());
  }, [allCompanies, companies]);

  // The access icon becomes interactive only after the small identity/company
  // snapshots that feed its already-mounted content have settled. This avoids
  // presenting a tappable control while an initial Firestore callback is still
  // scheduled to invalidate the same screen. Once visible, opening the panel is
  // a synchronous DOM-only operation.
  const pendingAccessReady =
    !pendingApplicationsLoading && !companiesLoading;

  // Handle default company selection only after every active membership has a
  // corresponding company document. This prevents a stale activeCompanyId from
  // becoming the visible "Empresa vinculada (carregando...)" profile.
  useEffect(() => {
    const selectedCompanyIsAvailable = availableCompanies.some(
      (company) => company.companyId === String(selectedCompanyId || "").trim(),
    );
    if (
      availableCompanies.length === 0 ||
      selectedCompanyIsAvailable
    ) {
      return;
    }
    const normalizedActiveCompanyId = String(activeCompanyId || "").trim();
    const normalizedUserCompanyId = String(currentUser?.companyId || "").trim();
    const lastUsed =
      availableCompanies.find((c) => c.companyId === normalizedActiveCompanyId) ||
      availableCompanies.find((c) => c.companyId === normalizedUserCompanyId);
    setSelectedCompanyId(
      lastUsed ? lastUsed.companyId : availableCompanies[0].companyId,
    );
  }, [
    activeCompanyId,
    availableCompanies,
    currentUser?.companyId,
    selectedCompanyId,
  ]);

  const activeCompany = availableCompanies.find(
    (c) => c.companyId === String(selectedCompanyId || "").trim(),
  );
  useEntryVehicle(currentUser?.id, activeCompany?.companyId || "");
  const activeCompanyIsCurrent =
    Boolean(activeCompany) &&
    String(activeCompanyId || "").trim() === activeCompany?.companyId;
  const profilesToSelect = activeCompany ? activeCompany.roles || [] : [];
  const profileGateState = resolveProfileSessionGate({
    // The selector is a visual session surface. A cached user/membership may
    // paint it immediately; protected navigation below still requires the
    // strict sessionReady flag backed by Firebase.
    authReady: Boolean(currentUser),
    identityReconciliationStatus,
    membershipsLoaded,
    membershipsCount: memberships.length,
    availableCompaniesCount: availableCompanies.length,
    sessionRecovering,
    diagnosticCode: sessionDiagnostic?.code,
    hasSessionDiagnostic: Boolean(sessionDiagnostic),
  });

  // Falha de confirmação de vínculo (normalmente internet fraca): repete sozinha ao voltar a conexão e a cada 10 s (até 8 vezes).
  // Esta rota pausa a recuperação automática da sessão, então sem este pedido a pessoa só saía da tela com o toque manual.
  const identityFailed = profileGateState === "identity-failed" || profileGateState === "diagnostic";
  useEffect(() => {
    if (!identityFailed) return;
    let attempts = 0;
    const retry = () => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      if (attempts >= 8) return;
      attempts += 1;
      refreshSession("manual");
    };
    const timer = window.setInterval(retry, 10_000);
    window.addEventListener("online", retry);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", retry);
    };
  }, [identityFailed]); // eslint-disable-line react-hooks/exhaustive-deps

  const commitProfileNavigation = useCallback(
    (profile: ProfileIndexProfile) => {
      if (
        switchingRoleRef.current ||
        !currentUser?.id ||
        profileIndex.status !== "ready" ||
        !profile.valid
      ) {
        return;
      }
      switchingRoleRef.current = true;
      setProfileActionError("");

      // ProfileIndex is already canonical here. switchRole performs the final
      // membership guard, while its persistence stays in the background.
      markProfilePerf("T1_SWITCH_ROLE_START", {
        route: profile.destination,
        role: profile.role,
      });
      void switchRole(profile.role, profile.companyId);
      markProfilePerf("T2_SWITCH_ROLE_RETURN", {
        route: profile.destination,
        role: profile.role,
      });
      markProfilePerf("T3_NAVIGATE_START", {
        route: profile.destination,
        role: profile.role,
      });
      navigate(profile.destination, { replace: true });
      markProfilePerf("T3_NAVIGATE_RETURN", {
        route: profile.destination,
        role: profile.role,
      });
      try {
        sessionStorage.removeItem("seniorAccess");
        sessionStorage.removeItem("seniorCompanyId");
      } catch {
        // React state remains authoritative in restricted previews.
      }
      setSeniorCompanyId(null);
      setIsSeniorAuthenticated(false);
      switchingRoleRef.current = false;
      void preloadRoute(profile.destination).catch(() => undefined);
    },
    [
      currentUser?.id,
      navigate,
      profileIndex.status,
      setIsSeniorAuthenticated,
      setSeniorCompanyId,
      switchRole,
    ],
  );

  useEffect(() => {
    if (
      profileIndex.status !== "ready" ||
      profileIndex.profiles.length !== 1 ||
      !currentUser?.id
    ) {
      return;
    }
    const [onlyProfile] = profileIndex.profiles;
    if (
      activeRole === onlyProfile.role &&
      activeCompanyId === onlyProfile.companyId
    ) {
      return;
    }
    commitProfileNavigation(onlyProfile);
  }, [
    activeCompanyId,
    activeRole,
    commitProfileNavigation,
    currentUser?.id,
    profileIndex.profiles,
    profileIndex.status,
  ]);

  const handleSelect = async (role: "admin" | "driver", companyId: string) => {
    if (switchingRoleRef.current || !currentUser?.id) return;
    const profile = profileIndex.profiles.find(
      (candidate) =>
        candidate.role === role && candidate.companyId === companyId,
    );
    if (!profile) {
      setProfileActionError("Este perfil não está disponível nesta sessão.");
      return;
    }
    markProfilePerf("T0_SELECT_PROFILE", { route: profile.destination, role });
    // O perfil escolhido começa a abrir no próprio toque; a página é montada com o movimento já nas mãos da placa de vídeo.
    if (profileIndex.status === "ready" && profile.valid && !(await openEntrySide(role))) return;
    commitProfileNavigation(profile);
  };

  const handleLogout = async () => {
    try {
      await logOutApp();
      navigate("/", { replace: true });
    } catch (error) {
      console.error("Error signing out:", error);
    }
  };

  useEffect(() => { void lazyPages.Portal.preload().catch(() => undefined); }, []);
  // As páginas dos perfis já ficam carregadas com a tela parada: no toque só resta montar a escolhida.
  const canOpenAdmin = profilesToSelect.includes("admin"), canOpenDriver = profilesToSelect.includes("driver");
  useEffect(() => {
    if (!canOpenAdmin && !canOpenDriver) return;
    const timer = window.setTimeout(() => {
      if (canOpenAdmin) void preloadRoute("/admin/fleet").catch(() => undefined);
      if (canOpenDriver) void preloadRoute("/driver/profile").catch(() => undefined);
    }, 1300);
    return () => window.clearTimeout(timer);
  }, [canOpenAdmin, canOpenDriver]);
  const handleBackToStart = async () => {
    await leadEntry(HOME_VIEW);
    navigate("/", { replace: true });
  };

  // A restored role/company may remain selected as a visual preference, but it
  // must never become navigation intent. Every startup therefore remains on
  // this selector until the user explicitly clicks a profile action.

  if (!currentUser) {
    return <ProfileSelectionTransition label="Identificando sua conta" />;
  }

  // The selector is reserved for canonical approved profiles. A ready empty
  // index means the account has no active membership; route it to the single
  // Pendências surface instead of exposing an empty profile chooser.
  if (profileIndex.status === "ready" && profileIndex.profiles.length === 0) {
    return <Navigate to="/pending-applications" replace />;
  }

  if (profileIndex.status === "resolving") {
    return <ProfileSelectionTransition label="Validando seus perfis" />;
  }

  if (profileIndex.status === "error") {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-nvu-page flex items-center justify-center p-4 font-sans">
        <div className="nvu-rota-plate w-full max-w-md rounded-3xl bg-white dark:bg-nvu-surface border border-amber-200 dark:border-amber-500/20 shadow-xl dark:shadow-none p-7 text-center">
          <div className="mx-auto mb-4 w-14 h-14 rounded-2xl bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-300 flex items-center justify-center">
            <Building2 size={28} />
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-nvu-text">
            Perfil operacional não resolvido
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-500 dark:text-nvu-muted">
            Nenhum perfil será aberto com empresa ou simulador não confirmado.
          </p>
          <button
            type="button"
            onClick={() => refreshSession("profile-index-retry")}
            className="mt-6 w-full rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-nvu-accent dark:text-nvu-on-accent dark:hover:bg-nvu-accent/90 dark:focus-visible:ring-2 dark:focus-visible:ring-nvu-accent dark:focus-visible:ring-offset-2 dark:ring-offset-nvu-surface"
          >
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }

  if (profileGateState === "diagnostic" && sessionDiagnostic) {
    return (
      <SessionDiagnosticCard
        diagnostic={sessionDiagnostic}
        onRetry={() => refreshSession()}
      />
    );
  }

  const profileHydrationPending =
    profileGateState === "identity-pending" ||
    profileGateState === "membership-pending";

  if (profileGateState === "identity-failed") {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-nvu-page flex items-center justify-center p-4 font-sans">
        <div className="nvu-rota-plate w-full max-w-md rounded-3xl bg-white dark:bg-nvu-surface border border-amber-200 dark:border-amber-500/20 shadow-xl dark:shadow-none p-7 text-center">
          <div className="mx-auto mb-4 w-14 h-14 rounded-2xl bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-300 flex items-center justify-center">
            <Building2 size={28} />
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-nvu-text">
            Não foi possível confirmar seu vínculo
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-500 dark:text-nvu-muted">
            A autenticação foi concluída, mas a leitura dos vínculos falhou. Tente novamente sem desconectar.
          </p>
          <button
            type="button"
            onClick={() => refreshSession()}
            className="mt-6 w-full rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-nvu-accent dark:text-nvu-on-accent dark:hover:bg-nvu-accent/90 dark:focus-visible:ring-2 dark:focus-visible:ring-nvu-accent dark:focus-visible:ring-offset-2 dark:ring-offset-nvu-surface"
          >
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }

  const trackedRecruitmentStatus = String(
    (currentUser as any).currentRecruitmentStatus || "",
  ).trim();
  const trackedRecruitmentApplicationId = String(
    (currentUser as any).currentRecruitmentApplicationId || "",
  ).trim();
  if (
    availableCompanies.length === 0 &&
    trackedRecruitmentStatus === "pending" &&
    trackedRecruitmentApplicationId &&
    pendingApplicationsLoading
  ) {
    return <ProfileSelectionTransition />;
  }

  const serverEmptyConfirmed =
    identityReconciliationStatus === "complete" &&
    membershipsLoaded &&
    !sessionRecovering &&
    !pendingApplicationsLoading &&
    !pendingApplicationsQueryError &&
    sessionDiagnostic?.code === "MEMBERSHIP_SERVER_EMPTY";

  // A membership-empty snapshot is not enough to conclude that the account has
  // no onboarding path. The user-scoped recruitment queries must settle first;
  // otherwise a newly submitted application briefly appears as "Sem vínculos".
  // Quem já tem perfil não espera por elas: o ícone de pendências entra quando a consulta termina.
  if (pendingApplicationsLoading && availableCompanies.length === 0) {
    return <ProfileSelectionTransition label="Consultando inscrições e cadastros" />;
  }

  if (pendingApplicationsQueryError && pendingApplications.length === 0 && availableCompanies.length === 0) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-nvu-page flex items-center justify-center p-4 font-sans">
        <div className="nvu-rota-plate w-full max-w-md rounded-3xl bg-white dark:bg-nvu-surface border border-amber-200 dark:border-amber-500/20 shadow-xl dark:shadow-none p-7 text-center">
          <div className="mx-auto mb-4 w-14 h-14 rounded-2xl bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-300 flex items-center justify-center">
            <Building2 size={28} />
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-nvu-text">
            Não foi possível consultar suas pendências
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-500 dark:text-nvu-muted">
            Sua sessão está preservada. Tente novamente para confirmar inscrições e cadastros antes de concluir que não há vínculo.
          </p>
          <button
            type="button"
            onClick={() => refreshSession("pending-applications-retry")}
            className="mt-6 w-full rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-nvu-accent dark:text-nvu-on-accent dark:hover:bg-nvu-accent/90 dark:focus-visible:ring-2 dark:focus-visible:ring-nvu-accent dark:focus-visible:ring-offset-2 dark:ring-offset-nvu-surface"
          >
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }

  // Handle empty state only after the server has confirmed zero memberships and
  // the pending-application queries have completed successfully.
  if (profileGateState === "empty" && serverEmptyConfirmed) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-nvu-page flex flex-col items-center justify-center p-4 font-sans">
        <div className="nvu-rota-plate w-full max-w-md bg-white dark:bg-nvu-surface p-6 sm:p-8 rounded-3xl shadow-xl dark:shadow-none border border-slate-100 dark:border-nvu-line text-center">
          <div className="w-14 h-14 bg-blue-50 dark:bg-nvu-accent-soft text-blue-600 dark:text-nvu-accent rounded-2xl flex items-center justify-center mx-auto mb-5">
            <Building2 size={28} />
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-nvu-text mb-2">
            Pendências
          </h2>
          <p className="text-sm text-slate-500 dark:text-nvu-muted mb-6 leading-relaxed px-1">
            Suas inscrições e cadastros são acompanhados nesta tela até que um perfil aprovado seja disponibilizado.
          </p>
          {pendingApplications.length > 0 && (
            <>
              <PendingApplicationsCarousel
                applications={pendingApplications}
                currentUser={currentUser}
                companies={pendingApplicationCompanies}
                className="mb-5"
              />
              <p className="text-[11px] sm:text-xs text-slate-400 dark:text-nvu-muted leading-relaxed mb-5 px-1">
                Você será notificado(a) assim que houver resposta (se as notificações estiverem ativas).
              </p>
            </>
          )}
          <div className="flex flex-col sm:grid sm:grid-cols-2 gap-3">
            {showLogoutConfirm ? (
              <div className="sm:col-span-2 flex flex-col gap-3 p-4 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-100 dark:border-red-500/20">
                <p className="text-[12px] sm:text-[13px] font-medium text-red-800 dark:text-red-200 leading-relaxed text-center">
                  Ao desconectar, você não receberá a notificação da resposta. Continuar?
                </p>
                <div className="grid grid-cols-2 gap-2 mt-1">
                  <button
                    onClick={() => setShowLogoutConfirm(false)}
                    className="w-full py-2.5 rounded-lg bg-white dark:bg-nvu-surface border border-red-200 dark:border-red-500/30 text-slate-700 dark:text-nvu-muted font-semibold text-sm transition-colors hover:bg-slate-50 dark:hover:bg-nvu-strip"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={handleLogout}
                    className="w-full py-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold text-sm transition-colors"
                  >
                    Desconectar
                  </button>
                </div>
              </div>
            ) : (
              <>
                <button
                  onClick={() => setShowLogoutConfirm(true)}
                  className="w-full py-3 sm:py-3.5 rounded-xl bg-red-50 dark:bg-red-500/10 hover:bg-red-100 dark:hover:bg-red-500/20 border border-red-200 dark:border-red-500/30 text-red-600 dark:text-red-400 font-semibold text-sm sm:text-base transition-colors"
                >
                  Desconectar
                </button>
                <button
                  onClick={handleBackToStart}
                  className="w-full py-3 sm:py-3.5 rounded-xl bg-slate-100 dark:bg-nvu-strip hover:bg-slate-200 dark:hover:bg-nvu-surface text-slate-700 dark:text-nvu-text font-semibold text-sm sm:text-base transition-colors"
                >
                  Ir para o início
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  const sides = { admin: !activeCompany || profilesToSelect.includes("admin"), driver: !activeCompany || profilesToSelect.includes("driver") };
  const boxes = sideBoxes(place.frame, sides, place.safe.bottom);
  const isCurrent = (role: "admin" | "driver") => activeRole === role && activeCompanyIsCurrent;
  const zone = (role: "admin" | "driver") => ({
    type: "button" as const,
    className: `en-zn ${role === "admin" ? "en-admin" : "en-motorista"}${sides.admin && sides.driver ? "" : " so"}${focusedSide === role ? " foco" : ""}`,
    style: boxes[role].zone,
    onPointerEnter: (event: React.PointerEvent) => { if (event.pointerType === "mouse") setFocusedSide(role); },
    onPointerLeave: () => setFocusedSide(""),
    onPointerCancel: () => setFocusedSide(""),
    onClick: () => handleSelect(role, activeCompany!.companyId),
  });
  const companyLogo = allCompanies.find((company) => company.id === activeCompany?.companyId)?.logoUrl;
  const driverPhoto = resolveProfilePhoto(currentUser);

  return (
    <EntryStage
      view={{ screen: "perfis", options: false, sides, current: isCurrent("admin") ? "admin" : isCurrent("driver") ? "driver" : "", focus: focusedSide }}
      onPlace={setPlace}
    >
      <section className="en-tela en-perfis" aria-label="Selecionar perfil">
        <div className="en-cb">
          <div className="en-vo">
            <button type="button" className="en-ib" onClick={handleBackToStart} aria-label="Voltar"><EntryIcon name="voltar" size={22} /></button>
            <p className="en-ola">Bem-vindo(a) de volta</p>
          </div>
          <h1>Selecionar Perfil</h1>
          {availableCompanies.length > 1 && (
            <button type="button" className="en-emp" aria-haspopup="dialog" aria-expanded={isSelectorOpen} onClick={() => setIsSelectorOpen(true)}>
              <EntryIcon name="predio" size={19} /><span>{activeCompany?.companyName}</span><EntryIcon name="baixo" size={17} />
            </button>
          )}
          {profileHydrationPending && (
            <p role="status" className="en-aviso">
              Seus perfis preservados estão visíveis. A autorização será confirmada em segundo plano antes da abertura.
            </p>
          )}
          {profileActionError && <p role="alert" className="en-aviso">{profileActionError}</p>}
          {pendingAccessReady && (
            <PendingApplicationsAccess
              applications={pendingApplications}
              currentUser={currentUser}
              companies={pendingApplicationCompanies}
            />
          )}
        </div>

        {profilesToSelect.includes("admin") && (
          <button
            {...zone("admin")}
            onPointerDown={() => { void preloadRoute("/admin/fleet").catch(() => undefined); }}
            onFocus={() => { void preloadRoute("/admin/fleet").catch(() => undefined); }}
          >
            <span className="en-ro" style={boxes.admin.text}>
              <span className="en-av">
                {companyLogo
                  ? <StableImage src={companyLogo} alt="Empresa" loading="eager" decoding="async" wrapperClassName="w-full h-full" className="object-cover" referrerPolicy="no-referrer" fallback={<EntryIcon name="predio" size={28} />} />
                  : <EntryIcon name="predio" size={28} />}
              </span>
              <span>
                <h2>Administrador</h2>
                <span className="en-ds">{isCurrent("admin") && <b>Atual</b>}Gestão e controle operacional</span>
              </span>
            </span>
          </button>
        )}
        {profilesToSelect.includes("driver") && (
          <button
            {...zone("driver")}
            onPointerDown={() => { void preloadRoute("/driver/profile").catch(() => undefined); }}
            onFocus={() => { void preloadRoute("/driver/profile").catch(() => undefined); }}
          >
            <span className="en-ro" style={boxes.driver.text}>
              <span className="en-av">
                {driverPhoto
                  ? <StableImage src={driverPhoto} alt="Motorista" loading="eager" decoding="async" wrapperClassName="w-full h-full" className="object-cover" referrerPolicy="no-referrer" fallback={<EntryIcon name="user" size={28} />} />
                  : <EntryIcon name="user" size={28} />}
              </span>
              <span>
                <h2>Motorista</h2>
                <span className="en-ds">{isCurrent("driver") && <b>Atual</b>}Rotas, entregas e checklist</span>
              </span>
            </span>
          </button>
        )}

        <div className="en-ro2">
          <span><EntryIcon name="escudo" size={17} />Sessão segura</span>
          <button type="button" onClick={handleLogout}>Sair desta conta</button>
        </div>
      </section>

      {isSelectorOpen && (
        <div className="en-folha" onClick={(event) => { if (event.target === event.currentTarget) setIsSelectorOpen(false); }}>
          <BackClose onClose={() => setIsSelectorOpen(false)} />
          <div role="dialog" aria-modal="true" aria-label="Sua empresa">
            <h2>Sua empresa</h2>
            <div className="rola" role="radiogroup">
              {availableCompanies.map((comp) => (
                <button
                  type="button"
                  key={comp.companyId}
                  className="en-cam"
                  role="radio"
                  aria-checked={selectedCompanyId === comp.companyId}
                  onClick={() => {
                    setSelectedCompanyId(comp.companyId);
                    setIsSelectorOpen(false);
                  }}
                >
                  <EntryIcon name="predio" size={22} /><b>{comp.companyName}</b>
                  {selectedCompanyId === comp.companyId && <EntryIcon name="ok" size={21} weight={2.4} />}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </EntryStage>
  );
}
