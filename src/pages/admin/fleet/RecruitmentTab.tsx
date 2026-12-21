import { coalescePageRead, isOnline, isPermissionFailure, isReadFresh, pageCacheKey, readPageSnapshot, removePageSnapshot, writePageSnapshot, withReadDeadline } from "../../../lib/pageReadCache";
import { useOnlineStatus } from "../../../hooks/useOnlineStatus";
import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import "./RecruitmentApplicationModal.css";
import { useNavigate } from "react-router-dom";
import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  startAfter,
  where,
  type DocumentData,
  type QueryConstraint,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from "firebase/firestore";
import { getDownloadURL, ref as storageRef } from "firebase/storage";
import {
  useOperationalStore,
  useSessionStore,
  RecruitmentApplication,
} from "../../../context/AppContext";
import { useCompanyStore } from "../../../context/CompanyContext";
import {
  Copy,
  Target,
  CheckCircle2,
  XCircle,
  Search,
  Save,
  LayoutTemplate,
  Users2,
  FileText,
  Check,
  ExternalLink,
  X,
  Mail,
  Phone,
  Gamepad2,
  Clock,
  Trash2,
  Loader2,
} from "lucide-react";
import { Button } from "../../../components/ui/Button";
import { Card, CardContent } from "../../../components/ui/Card";
import { StableImage } from "../../../components/common/StableImage";
import { db, storage } from "../../../lib/firebase";
import {
  getRecruitmentInitials,
  getRecruitmentPhotoCandidates,
  getRecruitmentPhotoStorageCandidates,
  resolveRecruitmentPhoto,
} from "../../../lib/recruitmentPhoto";
import { isCompanyRegistration } from "../../../lib/registrationImages";
import { resolveNotifications } from "../../../services/notificationService";
import { prepareFleetMembership } from "../../../services/fleetMembershipService";

type CandidateProfile = object | null;

const RECRUITMENT_HISTORY_PAGE_SIZE = 20;

function CandidateAvatar({
  name,
  srcCandidates = [],
  wrapperClassName,
  imageClassName = "rounded-full object-cover",
  muted = false,
}: {
  name: string;
  srcCandidates?: string[];
  wrapperClassName: string;
  imageClassName?: string;
  muted?: boolean;
}) {
  const initials = getRecruitmentInitials(name);
  const candidates = React.useMemo(
    () => Array.from(new Set(srcCandidates.filter(Boolean))),
    [srcCandidates],
  );
  const candidateKey = candidates.join("\u0000");
  const [candidateIndex, setCandidateIndex] = useState(0);

  useEffect(() => {
    setCandidateIndex(0);
  }, [candidateKey]);

  const src = candidates[candidateIndex] || null;
  return (
    <StableImage
      src={src}
      alt={name}
      referrerPolicy="no-referrer"
      wrapperClassName={wrapperClassName}
      className={`${imageClassName}${muted ? " opacity-80" : ""}`}
      onError={() => {
        setCandidateIndex((current) =>
          current < candidates.length - 1 ? current + 1 : current,
        );
      }}
      fallback={
        <span
          aria-hidden="true"
          className={`flex h-full w-full items-center justify-center rounded-full bg-indigo-50 text-[11px] font-bold text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300${muted ? " opacity-80" : ""}`}
        >
          {initials}
        </span>
      }
    />
  );
}

function AdminRecruitment({ onFormOpen }: { onFormOpen?: (isOpen: boolean) => void }) {
  const navigate = useNavigate();
  const {
    activeCompanyId,
    companies,
    recruitmentApplications,
    driverRequests,
    updateRecruitmentSettings,
    approveRecruitmentApplication,
    rejectRecruitmentApplication,
    deleteRecruitmentApplication,
  } = useCompanyStore();
  const { users } = useOperationalStore();
  const { currentUser } = useSessionStore();
  const online = useOnlineStatus();
  useEffect(() => {
    if (!online || !currentUser?.id || !activeCompanyId) return;
    const pending = recruitmentApplications.find(row => row.companyId === activeCompanyId &&
      row.status === "pending" && row.isCurrent !== false && !isCompanyRegistration(row));
    if (pending) void prepareFleetMembership(activeCompanyId, pending.id);
  }, [online, currentUser?.id, activeCompanyId, recruitmentApplications]);
  const actionFlights = React.useRef(new Set<string>());
  const [processingApplications, setProcessingApplications] = useState<Set<string>>(new Set());
  const historyKey = pageCacheKey(currentUser?.id || "", "recruitment-history", activeCompanyId || "");
  const currentScopeRef = React.useRef(historyKey);
  currentScopeRef.current = historyKey;
  const [historyError, setHistoryError] = useState<string | null>(null);
  type HistoryCache = { rows: RecruitmentApplication[]; hasMore: boolean; cursor?: { createdAt: string; id: string } };
  const historyRowsRef = React.useRef<RecruitmentApplication[]>([]);
  const historySavedCursorRef = React.useRef<{ createdAt: string; id: string } | null>(null);

  const [activeTab, setActiveTab] = useState<"candidates" | "page">(
    "candidates",
  );
  const [search, setSearch] = useState("");
  const [historyApplications, setHistoryApplications] = useState<
    RecruitmentApplication[]
  >([]);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const historyCursorRef = React.useRef<
    QueryDocumentSnapshot<DocumentData> | null
  >(null);
  const historyLoadingRef = React.useRef(false);
  const historyRequestRef = React.useRef(0);
  const historyScopeRef = React.useRef<string | null>(null);
  const historyReadAtRef = React.useRef(0);

  const activeCompany = companies.find((c) => c.id === activeCompanyId);
  const [copiedLink, setCopiedLink] = useState(false);

  // Form for page settings
  const [settingsForm, setSettingsForm] = useState({
    about: "",
    rules: "",
    howItWorks: "",
    benefits: "",
    isActive: false,
  });
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [selectedHistoryApp, setSelectedHistoryApp] = useState<RecruitmentApplication | null>(null);

  // Pending applicants are not always present in the company-scoped users
  // listener yet. Keep both indexes so an application can still resolve its
  // explicit profile photo by UID or by normalized email.
  const usersByEmail = React.useMemo(
    () =>
      new Map(
        users
          .filter((user) => typeof user.email === "string")
          .map((user) => [user.email.trim().toLowerCase(), user]),
      ),
    [users],
  );
  const usersById = React.useMemo(
    () => new Map(users.map((user) => [user.id, user])),
    [users],
  );
  const [candidateProfiles, setCandidateProfiles] = useState<
    Record<string, CandidateProfile>
  >({});
  const [candidatePhotoUrls, setCandidatePhotoUrls] = useState<
    Record<string, string>
  >({});

  const handleSetSelectedHistoryApp = (app: RecruitmentApplication | null) => {
    setSelectedHistoryApp(app);
    if (app) {
      void resolveNotifications({
        companyId: app.companyId,
        type: "RH_APPLICATION",
        metadata: { applicationId: app.id },
      });
    }
    if (onFormOpen) {
      onFormOpen(app !== null);
    }
  };
  const [appToDelete, setAppToDelete] = useState<string | null>(null);

  const getTimeSince = (dateStr: string) => {
    const diff = Date.now() - new Date(dateStr).getTime();
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor(diff / (1000 * 60 * 60));
    if (days > 0) return `${days} dia${days > 1 ? "s" : ""}`;
    if (hours > 0) return `${hours} hora${hours > 1 ? "s" : ""}`;
    return "Agora mesmo";
  };

  useEffect(() => {
    if (activeCompany?.recruitmentSettings) {
      setSettingsForm({
        about: activeCompany.recruitmentSettings.about || "",
        rules: activeCompany.recruitmentSettings.rules || "",
        howItWorks: activeCompany.recruitmentSettings.howItWorks || "",
        benefits: activeCompany.recruitmentSettings.benefits || "",
        isActive: activeCompany.recruitmentSettings.isActive ?? true,
      });
    }
  }, [activeCompany?.recruitmentSettings]);

  const handleCopyLink = () => {
    if (!activeCompanyId) return;
    const url = `${window.location.origin}/apply/${activeCompanyId}`;
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleSaveSettings = async () => {
    if (!activeCompanyId || !isOnline()) return;
    setIsSavingSettings(true);
    try {
      await updateRecruitmentSettings(activeCompanyId, settingsForm);
      if (currentScopeRef.current !== historyKey) return;
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (e) {
      alert("Erro ao salvar as configurações.");
    } finally {
      if (currentScopeRef.current === historyKey) setIsSavingSettings(false);
    }
  };

  const loadRecruitmentHistory = React.useCallback(
    async (reset = false) => {
      if (!activeCompanyId || !historyKey || historyLoadingRef.current) return;
      if (!isOnline()) { setHistoryLoading(false); setHistoryError(null); return; }

      historyLoadingRef.current = true;
      setHistoryError(null);
      setHistoryLoading(true);
      const requestId = ++historyRequestRef.current;

      try {
        const constraints: QueryConstraint[] = [
          where("companyId", "==", activeCompanyId),
          orderBy("createdAt", "desc"),
          orderBy(documentId(), "desc"),
          limit(RECRUITMENT_HISTORY_PAGE_SIZE),
        ];
        const cursor = reset ? null : historyCursorRef.current || historySavedCursorRef.current;
        if (cursor) constraints.splice(3, 0, "createdAt" in cursor ? startAfter(cursor.createdAt, cursor.id) : startAfter(cursor));
        let fallback = false;

        let snapshot: QuerySnapshot<DocumentData>;
        try {
          snapshot = await coalescePageRead(`rh:${historyKey}:${reset ? "first" : cursor?.id || "next"}`, () => getDocsFromServer(
            query(collection(db, "recruitment_applications"), ...constraints),
          ));
        } catch (optimizedError) {
          if (!reset || !/failed-precondition$/.test(String((optimizedError as {code?: string})?.code || ""))) throw optimizedError;
          fallback = true;
          // Enquanto o índice composto ainda não foi publicado, preserve a
          // tela com uma consulta limitada e ordenação local. O deploy final
          // ativará a paginação por cursor sem tornar a interface dependente.
          console.warn(
            "[Recruitment] Paginação otimizada indisponível; usando fallback limitado.",
            optimizedError,
          );
          snapshot = await coalescePageRead(`rh:${historyKey}:fallback`, () => getDocsFromServer(
            query(
              collection(db, "recruitment_applications"),
              where("companyId", "==", activeCompanyId),
              limit(100),
            ),
          ));
        }

        if (requestId !== historyRequestRef.current || currentScopeRef.current !== historyKey) return;

        const rows = snapshot.docs
          .map(
            (applicationDocument) =>
              ({
                ...applicationDocument.data(),
                id: applicationDocument.id,
              }) as RecruitmentApplication,
          )
          .filter(
            (application) =>
              !isCompanyRegistration(application) &&
              (application.status !== "pending" ||
                application.isCurrent === false),
          )
          .sort(
            (a, b) =>
              new Date(b.createdAt).getTime() -
              new Date(a.createdAt).getTime(),
          );

        const merged = new Map<string, RecruitmentApplication>();
        (reset ? [] : historyRowsRef.current).forEach(application => merged.set(application.id, application));
        rows.forEach(application => merged.set(application.id, application));
        const next = Array.from(merged.values()).sort((a,b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        historyRowsRef.current = next;
        setHistoryApplications(next);
        historyCursorRef.current = snapshot.docs[snapshot.docs.length - 1] ?? null;
        const lastCreatedAt = snapshot.docs[snapshot.docs.length - 1]?.data().createdAt;
        historySavedCursorRef.current = typeof lastCreatedAt === "string" ? { createdAt: lastCreatedAt, id: snapshot.docs[snapshot.docs.length - 1].id } : null;
        const hasMore = !fallback && snapshot.docs.length === RECRUITMENT_HISTORY_PAGE_SIZE;
        setHistoryHasMore(hasMore);
        historyReadAtRef.current = Date.now();
        writePageSnapshot(historyKey, { rows: next, hasMore, cursor: historySavedCursorRef.current || undefined });

      } catch (error) {
        if (requestId !== historyRequestRef.current || currentScopeRef.current !== historyKey) return;
        setHistoryError("Não foi possível atualizar o histórico agora.");
        if (isPermissionFailure(error)) {
          removePageSnapshot(historyKey); historyRowsRef.current = []; setHistoryApplications([]); setHistoryHasMore(false);
          setHistoryError("Seu acesso a este histórico não está disponível.");
        }
        console.warn(
          "[Recruitment] Não foi possível carregar o histórico paginado:",
          error,
        );

      } finally {
        if (requestId === historyRequestRef.current) {
          historyLoadingRef.current = false;
          setHistoryLoading(false);
        }
      }
    },
    [activeCompanyId, historyKey],
  );

  React.useLayoutEffect(() => {
    historyScopeRef.current = historyKey;
    historyRequestRef.current += 1;
    historyCursorRef.current = null;
    historyLoadingRef.current = false;
    const cached = readPageSnapshot<HistoryCache>(historyKey);
    const rows = Array.isArray(cached?.value?.rows) ? cached.value.rows.filter(application => application && typeof application === "object" && application.companyId === activeCompanyId) : [];
    historyRowsRef.current = rows;
    historySavedCursorRef.current = cached?.value?.cursor || null;
    historyReadAtRef.current = cached?.savedAt || 0;
    setHistoryApplications(rows);
    setHistoryHasMore(Boolean(cached?.value?.hasMore));
    setHistoryLoading(false);
    setHistoryError(null);
    setCandidateProfiles({}); setCandidatePhotoUrls({}); setSelectedHistoryApp(null); setAppToDelete(null); setIsSavingSettings(false); setSaveSuccess(false);
    onFormOpen?.(false);
    if (historyKey && !isReadFresh(cached?.savedAt)) void loadRecruitmentHistory(true);
    return () => { historyRequestRef.current += 1; historyLoadingRef.current = false; };
  }, [historyKey, activeCompanyId, loadRecruitmentHistory]);

  useEffect(() => {
    const refreshIfStale = () => {
      if (document.visibilityState === "visible" && isOnline() && !isReadFresh(historyReadAtRef.current)) void loadRecruitmentHistory(true);
    };
    if (!online) {
      historyRequestRef.current += 1; historyLoadingRef.current = false; setHistoryLoading(false);
      setHistoryError(null);
    } else { setHistoryError(null); refreshIfStale(); }
    window.addEventListener("focus", refreshIfStale);
    document.addEventListener("visibilitychange", refreshIfStale);
    return () => { window.removeEventListener("focus", refreshIfStale); document.removeEventListener("visibilitychange", refreshIfStale); };
  }, [historyKey, online, loadRecruitmentHistory]);

  const applications = React.useMemo(() => {
    const merged = new Map<string, RecruitmentApplication>();
    recruitmentApplications.forEach((application) => merged.set(application.id, application));
    historyApplications.forEach((application) => merged.set(application.id, application));

    return Array.from(merged.values()).filter((application) => {
      if (activeCompanyId && application.companyId !== activeCompanyId)
        return false;
      if (isCompanyRegistration(application)) return false;
      return true;
    });
  }, [activeCompanyId, historyApplications, recruitmentApplications]);

  const updateHistoryApplicationStatus = React.useCallback(
    (applicationId: string, status: "approved" | "rejected") => {
      if (currentScopeRef.current !== historyKey) return;
      const source = applications.find(
        (application) => application.id === applicationId,
      );
      if (!source) return;
      const updated = { ...source, status };
      const rows = [updated, ...historyRowsRef.current.filter(application => application.id !== applicationId)];
      historyRowsRef.current = rows;
      setHistoryApplications(rows);
      const saved = readPageSnapshot<HistoryCache>(historyKey);
      writePageSnapshot(historyKey, { rows, hasMore: saved?.value?.hasMore || false, cursor: saved?.value?.cursor }, saved?.savedAt || Date.now());
      setSelectedHistoryApp((current) =>
        current?.id === applicationId ? updated : current,
      );
    },
    [applications, historyKey],
  );

  const handleApproveApplication = React.useCallback(
    async (applicationId: string, closeAfter = false) => {
      if (!isOnline() || actionFlights.current.has(applicationId)) return;
      actionFlights.current.add(applicationId);
      setProcessingApplications(new Set(actionFlights.current));
      if (closeAfter) handleSetSelectedHistoryApp(null);
      try {
        const application = applications.find((row) => row.id === applicationId);
        if (!application?.companyId) throw new Error("A inscrição não possui empresa válida.");
        await approveRecruitmentApplication(applicationId, application.companyId);
        if (currentScopeRef.current !== historyKey) return;
        updateHistoryApplicationStatus(applicationId, "approved");
        if (closeAfter) handleSetSelectedHistoryApp(null);
      } catch {
        // A ação do contexto já apresenta a mensagem adequada ao usuário.
      } finally {
        actionFlights.current.delete(applicationId);
        setProcessingApplications(new Set(actionFlights.current));
      }
    },
    [applications, approveRecruitmentApplication, updateHistoryApplicationStatus, historyKey],
  );

  const handleRejectApplication = React.useCallback(
    async (applicationId: string, closeAfter = false) => {
      if (!isOnline() || actionFlights.current.has(applicationId)) return;
      actionFlights.current.add(applicationId);
      setProcessingApplications(new Set(actionFlights.current));
      try {
        await rejectRecruitmentApplication(applicationId);
        if (currentScopeRef.current !== historyKey) return;
        updateHistoryApplicationStatus(applicationId, "rejected");
        if (closeAfter) handleSetSelectedHistoryApp(null);
      } catch {
        // A ação do contexto já apresenta a mensagem adequada ao usuário.
      } finally {
        actionFlights.current.delete(applicationId);
        setProcessingApplications(new Set(actionFlights.current));
      }
    },
    [rejectRecruitmentApplication, updateHistoryApplicationStatus, historyKey],
  );

  const handleDeleteApplication = React.useCallback(
    async (applicationId: string) => {
      if (!isOnline()) return;
      try {
        await deleteRecruitmentApplication(applicationId);
        if (currentScopeRef.current !== historyKey) return;
        const rows = historyRowsRef.current.filter(application => application.id !== applicationId);
        historyRowsRef.current = rows; setHistoryApplications(rows);
        const saved = readPageSnapshot<HistoryCache>(historyKey);
        writePageSnapshot(historyKey, { rows, hasMore: saved?.value?.hasMore || false, cursor: saved?.value?.cursor }, saved?.savedAt || Date.now());
        setAppToDelete(null);
      } catch {
        // Mantém a confirmação aberta para permitir nova tentativa.
      }
    },
    [deleteRecruitmentApplication, historyKey],
  );

  const getCandidateProfile = (app: RecruitmentApplication): CandidateProfile =>
    candidateProfiles[app.id] ??
    usersById.get(app.userId || "") ??
    usersByEmail.get(app.email.trim().toLowerCase()) ??
    null;

  const getCandidatePhotoCandidates = (
    app: RecruitmentApplication,
  ): string[] =>
    Array.from(
      new Set([
        candidatePhotoUrls[app.id],
        ...getRecruitmentPhotoCandidates(app, getCandidateProfile(app)),
      ].filter((value): value is string => Boolean(value))),
    );

  // Hydrate legacy storage paths and fetch a pending applicant's canonical
  // profile document when it is not yet part of the company-scoped users list.
  // This is read-only: it does not rewrite applications during rendering.
  useEffect(() => {
    let cancelled = false;

    const hydrateCandidatePhotos = async () => {
      if (!isOnline()) return;
      const pendingLookups = applications.filter((app) => {
        if (candidatePhotoUrls[app.id]) return false;
        const profile = getCandidateProfile(app);
        const profileLookupCompleted = Object.prototype.hasOwnProperty.call(
          candidateProfiles,
          app.id,
        );
        if (profileLookupCompleted) return false;
        const hasStoragePhoto =
          getRecruitmentPhotoStorageCandidates(app, profile).length > 0;
        return Boolean(
          hasStoragePhoto ||
            (app.userId && !profile && !profileLookupCompleted),
        );
      });

      if (pendingLookups.length === 0) return;

      const resolved = await Promise.all(
        pendingLookups.map(async (app) => {
          let profile = getCandidateProfile(app);

          if (!profile && app.userId) {
            try {
              const userDoc = await withReadDeadline(getDoc(doc(db, "public_users", app.userId)));
              profile = userDoc.exists() ? userDoc.data() : null;
            } catch (error) {
              console.debug(
                "[Recruitment] Não foi possível ler o perfil do candidato:",
                app.id,
                error,
              );
            }
          }

          let photo = resolveRecruitmentPhoto(app, profile);
          if (!photo) {
            for (const path of getRecruitmentPhotoStorageCandidates(
              app,
              profile,
            )) {
              try {
                photo = await withReadDeadline(getDownloadURL(storageRef(storage, path)));
                if (photo) break;
              } catch (error) {
                console.debug(
                  "[Recruitment] Foto armazenada não encontrada:",
                  app.id,
                  error,
                );
              }
            }
          }

          return { id: app.id, profile, photo };
        }),
      );

      if (cancelled) return;

      setCandidateProfiles((current) => {
        const next = { ...current };
        for (const item of resolved) next[item.id] = item.profile;
        return next;
      });
      setCandidatePhotoUrls((current) => {
        const next = { ...current };
        for (const item of resolved) {
          if (item.photo) next[item.id] = item.photo;
        }
        return next;
      });
    };

    void hydrateCandidatePhotos();
    return () => {
      cancelled = true;
    };
  }, [applications, candidatePhotoUrls, candidateProfiles, usersByEmail, usersById, online]);

  const filterFn = (app: RecruitmentApplication) => {
    if (!search.trim()) return true;
    const term = search.toLowerCase();
    return (
      app.fullName.toLowerCase().includes(term) ||
      app.email.toLowerCase().includes(term) ||
      (app.whatsapp && app.whatsapp.toLowerCase().includes(term)) ||
      (app.objective && app.objective.toLowerCase().includes(term))
    );
  };

  const pendingApps = applications
    .filter((a) => a.status === "pending" && a.isCurrent !== false && filterFn(a))
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  const historyApps = applications
    .filter((a) => (a.status !== "pending" || a.isCurrent === false) && filterFn(a))
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );

  const legacyRequestCount = (driverRequests || []).filter((request) => request.empresaId === activeCompanyId && request.status === "pending").length;

  // Quick action for auto save text area blurring
  const handleBlurSave = () => {
    handleSaveSettings();
  };

  const handleToggleHR = async () => {
    if (!isOnline()) return;
    if (!activeCompanyId) return;
    const newIsActive = !settingsForm.isActive;
    setSettingsForm((prev) => ({ ...prev, isActive: newIsActive }));
    
    // Save immediately
    try {
      await updateRecruitmentSettings(activeCompanyId, {
        ...settingsForm,
        isActive: newIsActive,
      });
      if (currentScopeRef.current !== historyKey) return;
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (e) {
      if (currentScopeRef.current !== historyKey) return;
      alert("Erro ao alterar o status.");
      // Revert on error
      setSettingsForm((prev) => ({ ...prev, isActive: !newIsActive }));
    }
  };

  return (
    <div className="nvu-rh-tab space-y-6">
      {/* Header and Actions */}
      <div className="nvu-rh-intro flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mt-2">
        <p className="text-[13px] text-gray-500 dark:text-nvu-muted font-medium text-center sm:text-left leading-normal w-full sm:w-auto">
          Gerencie novos candidatos<br />e a página de recrutamento.
        </p>

        <div className="flex items-center gap-2.5 bg-white dark:bg-nvu-surface px-3 py-1.5 rounded-xl border border-gray-200 dark:border-nvu-line shadow-sm w-full sm:w-auto">
          <div className="flex flex-col text-left sm:text-right flex-1 sm:flex-none">
            <span className="text-[12px] font-bold text-gray-900 dark:text-nvu-text leading-none mb-1">
              Portal de Vagas
            </span>
            <span className={`text-[10px] font-medium leading-none ${settingsForm.isActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-500 dark:text-nvu-muted'}`}>
              {settingsForm.isActive ? "Aberto para inscrições" : "Fechado"}
            </span>
          </div>
          
          <div className="h-6 w-[1px] bg-gray-100 dark:bg-nvu-strip mx-0.5"></div>

          <button
            type="button"
            onClick={handleToggleHR}
            disabled={!online}
            className={`relative inline-flex h-[24px] w-[44px] shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
              settingsForm.isActive ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-nvu-strip'
            }`}
            role="switch"
            aria-checked={settingsForm.isActive}
          >
            <span className="sr-only">Ativar recrutamento</span>
            <span
              className={`pointer-events-none inline-block h-[20px] w-[20px] transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                settingsForm.isActive ? 'translate-x-[20px]' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </div>

      {legacyRequestCount > 0 && (
        <div role="status" data-testid="legacy-requests-notice" className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-4 py-3">
          <p className="min-w-0 flex-1 text-[13px] font-medium text-amber-900 dark:text-amber-100">
            {legacyRequestCount === 1 ? "1 solicitação antiga de entrada aguarda" : `${legacyRequestCount} solicitações antigas de entrada aguardam`} na aba Motoristas.
            Novas candidaturas chegam aqui, em Candidatos.
          </p>
          <button type="button" onClick={() => navigate("/admin/fleet", { state: { activeTab: "drivers" } })}
            className="rounded-lg border border-amber-300 dark:border-amber-500/40 px-3 py-1.5 text-[12px] font-bold text-amber-900 dark:text-amber-100">Ver solicitações</button>
        </div>
      )}

      {/* Tabs */}
      <div className="nvu-rh-tabs flex items-center gap-6 border-b border-gray-100 dark:border-nvu-line mt-4">
        <button
          onClick={() => setActiveTab("candidates")}
          className={`pb-3 text-sm font-medium transition-colors relative ${activeTab === "candidates" ? "text-indigo-600" : "text-gray-500 dark:text-nvu-muted hover:text-gray-700 dark:hover:text-nvu-text-soft"}`}
        >
          <div className="flex items-center gap-2 px-1">
            <Users2 size={16} /> Candidatos
            {pendingApps.length > 0 && (
              <span className="bg-rose-100 text-rose-600 text-[10px] font-bold px-1.5 py-0.5 rounded flex items-center justify-center">
                {pendingApps.length}
              </span>
            )}
          </div>
          {activeTab === "candidates" && (
            <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-600 rounded-t-full" />
          )}
        </button>
        <button
          onClick={() => setActiveTab("page")}
          className={`pb-3 text-sm font-medium transition-colors relative ${activeTab === "page" ? "text-indigo-600" : "text-gray-500 dark:text-nvu-muted hover:text-gray-700 dark:hover:text-nvu-text-soft"}`}
        >
          <div className="flex items-center gap-2 px-1">
            <LayoutTemplate size={16} /> Página Física
          </div>
          {activeTab === "page" && (
            <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-600 rounded-t-full" />
          )}
        </button>
      </div>

      {/* Content */}
      {activeTab === "candidates" && (
        <div className="nvu-rh-candidates space-y-6 animate-in fade-in slide-in-from-bottom-2 mt-2">
          <div className="nvu-rh-search flex items-center">
            <div className="relative w-full sm:w-80">
              <Search
                size={16}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar candidatos..."
                className="w-full bg-white dark:bg-nvu-surface border border-gray-200 dark:border-nvu-line shadow-sm dark:shadow-none rounded-lg pl-9 pr-4 py-1.5 focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 transition-all text-sm outline-none"
              />
            </div>
          </div>

          <div className="nvu-rh-pending grid grid-cols-1 gap-3">
            <h3 className="font-semibold text-gray-900 dark:text-nvu-text border-b border-gray-100 dark:border-nvu-line pb-2 text-sm">
              Aguardando Avaliação ({pendingApps.length})
            </h3>
            {pendingApps.length === 0 ? (
              <div className="bg-gray-50 dark:bg-nvu-surface rounded-xl p-6 text-center text-gray-500 dark:text-nvu-muted border border-gray-100 dark:border-nvu-line text-sm">
                Nenhum candidato aguardando aprovação no momento.
              </div>
            ) : (
              <div className="space-y-2">
                {pendingApps.map((app) => {
                  return (
                    <div
                      key={app.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between p-3 bg-white dark:bg-nvu-surface rounded-lg border border-gray-200 dark:border-nvu-line shadow-sm dark:shadow-none cursor-pointer hover:border-indigo-200 hover:shadow-md dark:shadow-none transition-all gap-4"
                      onClick={() => handleSetSelectedHistoryApp(app)}
                    >
                      <div className="flex items-center gap-3 w-full sm:w-auto overflow-hidden">
                        <CandidateAvatar
                          name={app.fullName}
                          srcCandidates={getCandidatePhotoCandidates(app)}
                          wrapperClassName="w-9 h-9 rounded-full border border-gray-100 dark:border-nvu-line shrink-0"
                        />
                        <div className="min-w-0 pr-2">
                          <p className="font-medium text-gray-900 dark:text-nvu-text text-[13px] truncate">
                            {app.fullName}
                          </p>
                          <div className="items-center text-[11px] text-gray-500 dark:text-nvu-muted truncate flex gap-1">
                            <Clock size={10} className="shrink-0" />{" "}
                            <span className="truncate">
                              Há {getTimeSince(app.createdAt)} &middot;{" "}
                              {app.email}
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between sm:justify-end gap-3 w-full sm:w-auto pt-2 sm:pt-0 border-t sm:border-t-0 border-gray-50 dark:border-nvu-line mt-1 sm:mt-0 px-1 sm:px-0">
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-amber-50 dark:bg-amber-500/10 text-amber-700 border border-amber-200 dark:border-amber-500/30/60 uppercase tracking-widest shrink-0">
                          <Clock size={10} className="mr-1" /> Pendente
                        </span>
                        <Button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSetSelectedHistoryApp(app);
                          }}
                          className="bg-white dark:bg-nvu-surface border border-gray-200 dark:border-nvu-line text-gray-700 dark:text-nvu-text-soft hover:text-indigo-600 hover:bg-indigo-50 dark:bg-indigo-500/10 hover:border-indigo-200 dark:border-indigo-500/30 py-1 px-3 h-auto text-[11px] font-semibold flex-shrink-0"
                        >
                          Avaliar
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="nvu-rh-history grid grid-cols-1 gap-3 mt-6">
            <h3 className="font-semibold text-gray-900 dark:text-nvu-text border-b border-gray-100 dark:border-nvu-line pb-2 text-sm">
              Histórico Recente
            </h3>
            {historyError && <div className="flex items-center justify-between gap-3"><p role="status" className="text-xs text-gray-500 dark:text-nvu-muted">{historyError}</p>{online && <button type="button" disabled={historyLoading} onClick={() => void loadRecruitmentHistory(true)} className="shrink-0 text-xs underline">Tentar novamente</button>}</div>}
            {historyLoading && historyApps.length === 0 ? (
              <div className="bg-gray-50 dark:bg-nvu-surface rounded-xl p-6 text-center text-gray-500 dark:text-nvu-muted border border-gray-100 dark:border-nvu-line text-sm">
                <Loader2 size={18} className="mx-auto mb-2 animate-spin" />
                Carregando histórico...
              </div>
            ) : historyApps.length === 0 ? (
              <div className="bg-gray-50 dark:bg-nvu-surface rounded-xl p-6 text-center text-gray-500 dark:text-nvu-muted border border-gray-100 dark:border-nvu-line text-sm">
                {!online && !historyError ? "Sem conexão · conecte-se para carregar o histórico." : "Nenhum histórico disponível."}
              </div>
            ) : (
              <div className="space-y-2">
                {historyApps.map((app) => {
                  return (
                    <div
                      key={app.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between p-3 bg-white dark:bg-nvu-surface rounded-lg border border-gray-200 dark:border-nvu-line shadow-sm dark:shadow-none cursor-pointer hover:border-gray-300 dark:border-nvu-line transition-all gap-4"
                      onClick={() => handleSetSelectedHistoryApp(app)}
                    >
                      <div className="flex items-center gap-3 w-full sm:w-auto overflow-hidden">
                        <CandidateAvatar
                          name={app.fullName}
                          srcCandidates={getCandidatePhotoCandidates(app)}
                          muted
                          wrapperClassName="w-9 h-9 rounded-full border border-gray-100 dark:border-nvu-line shrink-0"
                        />
                        <div className="min-w-0 pr-2">
                          <p className="font-medium text-gray-900 dark:text-nvu-text text-[13px] truncate">
                            {app.fullName}
                          </p>
                          <div className="items-center text-[11px] text-gray-500 dark:text-nvu-muted truncate flex gap-1">
                            <Clock size={10} className="shrink-0" />{" "}
                            <span className="truncate">
                              Há {getTimeSince(app.createdAt)} &middot;{" "}
                              {app.email}
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between sm:justify-end gap-3 w-full sm:w-auto pt-2 sm:pt-0 border-t sm:border-t-0 border-gray-50 dark:border-nvu-line mt-1 sm:mt-0 px-1 sm:px-0">
                        {app.status === "approved" ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200/60 uppercase tracking-widest shrink-0">
                            <CheckCircle2 size={10} className="mr-1" /> Aprovado
                          </span>
                        ) : app.status === "withdrawn" ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-gray-50 dark:bg-nvu-surface text-gray-600 dark:text-nvu-muted border border-gray-200 dark:border-nvu-line uppercase tracking-widest shrink-0">
                            Retirada
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-rose-50 text-rose-700 border border-rose-200/60 uppercase tracking-widest shrink-0">
                            <XCircle size={10} className="mr-1" /> Recusado
                          </span>
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setAppToDelete(app.id);
                          }}
                          className="p-1 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded flex-shrink-0"
                          title="Excluir"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {historyHasMore && (
              <Button
                type="button"
                onClick={() => void loadRecruitmentHistory(false)}
                disabled={historyLoading || !online}
                className="mt-1 w-full bg-white dark:bg-nvu-surface border border-gray-200 dark:border-nvu-line text-gray-700 dark:text-nvu-text-soft hover:bg-gray-50 dark:hover:bg-nvu-strip shadow-none"
              >
                {historyLoading ? (
                  <>
                    <Loader2 size={15} className="mr-2 animate-spin" />
                    Carregando...
                  </>
                ) : (
                  "Carregar mais histórico"
                )}
              </Button>
            )}
          </div>
        </div>
      )}

      {activeTab === "page" && (
        <div className="animate-in fade-in slide-in-from-bottom-2">
          <Card className="rounded-3xl border-gray-200 dark:border-nvu-line shadow-sm dark:shadow-none">
            <CardContent className="p-6 sm:p-8">
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h2 className="text-xl font-bold text-gray-900 dark:text-nvu-text">
                    Editor da Página Pública
                  </h2>
                  <p className="text-sm text-gray-500 dark:text-nvu-muted mt-1">
                    Configure os textos da página que novos concorrentes verão
                    antes de preencher o formulário.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {saveSuccess && (
                    <span className="text-emerald-500 text-sm font-medium flex items-center animate-in fade-in">
                      <CheckCircle2 size={16} className="mr-1" /> Salvo com
                      sucesso!
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2 border-l-2 border-indigo-500 pl-3">
                  <label className="flex items-center gap-1.5 font-semibold text-gray-900 dark:text-nvu-text text-sm">
                    <FileText size={16} className="text-indigo-500" /> Sobre a
                    Empresa
                  </label>
                  <textarea
                    className="w-full bg-white dark:bg-nvu-surface border border-gray-200 dark:border-nvu-line rounded-lg p-3 focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 transition-all text-sm min-h-[100px] shadow-sm dark:shadow-none resize-none"
                    placeholder="Somos a logística XYZ... (Markdown)"
                    value={settingsForm.about}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({
                        ...prev,
                        about: e.target.value,
                      }))
                    }
                    onBlur={handleBlurSave}
                  />
                </div>

                <div className="space-y-2 border-l-2 border-rose-500 pl-3">
                  <label className="flex items-center gap-1.5 font-semibold text-gray-900 dark:text-nvu-text text-sm">
                    <Target size={16} className="text-rose-500" /> Regras da
                    Empresa
                  </label>
                  <textarea
                    className="w-full bg-white dark:bg-nvu-surface border border-gray-200 dark:border-nvu-line rounded-lg p-3 focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 transition-all text-sm min-h-[100px] shadow-sm dark:shadow-none resize-none"
                    placeholder="1. Respeito obrigatório... (Markdown)"
                    value={settingsForm.rules}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({
                        ...prev,
                        rules: e.target.value,
                      }))
                    }
                    onBlur={handleBlurSave}
                  />
                </div>

                <div className="space-y-2 border-l-2 border-sky-500 pl-3">
                  <label className="flex items-center gap-1.5 font-semibold text-gray-900 dark:text-nvu-text text-sm">
                    <Users2 size={16} className="text-sky-500" /> Como Funciona
                  </label>
                  <textarea
                    className="w-full bg-white dark:bg-nvu-surface border border-gray-200 dark:border-nvu-line rounded-lg p-3 focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 transition-all text-sm min-h-[100px] shadow-sm dark:shadow-none resize-none"
                    placeholder="As entregas deverão ser logadas... (Markdown)"
                    value={settingsForm.howItWorks}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({
                        ...prev,
                        howItWorks: e.target.value,
                      }))
                    }
                    onBlur={handleBlurSave}
                  />
                </div>

                <div className="space-y-2 border-l-2 border-emerald-500 pl-3">
                  <label className="flex items-center gap-1.5 font-semibold text-gray-900 dark:text-nvu-text text-sm">
                    <CheckCircle2 size={16} className="text-emerald-500" />{" "}
                    Benefícios
                  </label>
                  <textarea
                    className="w-full bg-white dark:bg-nvu-surface border border-gray-200 dark:border-nvu-line rounded-lg p-3 focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 transition-all text-sm min-h-[100px] shadow-sm dark:shadow-none resize-none"
                    placeholder="Comboios quinzenais... (Markdown)"
                    value={settingsForm.benefits}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({
                        ...prev,
                        benefits: e.target.value,
                      }))
                    }
                    onBlur={handleBlurSave}
                  />
                </div>

                <div className="md:col-span-2 pt-2 flex justify-end">
                  <Button
                    onClick={handleSaveSettings}
                    disabled={isSavingSettings || !online}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-2 h-auto text-sm shadow-sm dark:shadow-none font-semibold rounded-lg"
                  >
                    {isSavingSettings ? (
                      "Salvando..."
                    ) : (
                      <>
                        <Save size={16} className="mr-2" /> Salvar Alterações
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {selectedHistoryApp && createPortal(
        <div className="nvu-rap-layer fixed inset-0 z-[1200] flex items-end sm:items-center justify-center sm:p-4 animate-in fade-in duration-150" onMouseDown={(event) => { if (event.target === event.currentTarget) handleSetSelectedHistoryApp(null); }}>
          <div className="nvu-rap" role="dialog" aria-modal="true" aria-labelledby="nvu-rap-name">
            {/* Cabeçalho: candidato, situação e fechar */}
            <div className="nvu-rap-head">
              <CandidateAvatar
                name={selectedHistoryApp.fullName}
                srcCandidates={getCandidatePhotoCandidates(selectedHistoryApp)}
                wrapperClassName="nvu-rap-avatar w-11 h-11 rounded-full shrink-0"
              />
              <div className="min-w-0 flex-1">
                <h2 id="nvu-rap-name" className="nvu-rap-name">{selectedHistoryApp.fullName}</h2>
                <div className="nvu-rap-meta">
                  {selectedHistoryApp.status === "pending" && (
                    <span className="nvu-rap-status" data-tone="pending">
                      {selectedHistoryApp.isCurrent === false ? "Substituída" : "Pendente"}
                    </span>
                  )}
                  {selectedHistoryApp.status === "approved" && <span className="nvu-rap-status" data-tone="approved">Aprovado</span>}
                  {selectedHistoryApp.status === "rejected" && <span className="nvu-rap-status" data-tone="rejected">Recusado</span>}
                  {selectedHistoryApp.status === "withdrawn" && <span className="nvu-rap-status" data-tone="withdrawn">Retirada pelo candidato</span>}
                  <span className="nvu-rap-since">Há {getTimeSince(selectedHistoryApp.createdAt)}</span>
                </div>
              </div>
              <button type="button" className="nvu-rap-close" aria-label="Fechar" onClick={() => handleSetSelectedHistoryApp(null)}>
                <X size={18} />
              </button>
            </div>

            {/* Corpo: contato, informações operacionais e motivo, compactos */}
            <div className="nvu-rap-body">
              <div className="nvu-rap-contact">
                <div className="nvu-rap-field nvu-rap-field-wide">
                  <Mail size={15} aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="nvu-rap-label">Email</p>
                    <p className="nvu-rap-value nvu-rap-break" title={selectedHistoryApp.email}>{selectedHistoryApp.email || "Não informado"}</p>
                  </div>
                </div>
                <div className="nvu-rap-field">
                  <Phone size={15} aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="nvu-rap-label">WhatsApp</p>
                    <p className="nvu-rap-value truncate" title={selectedHistoryApp.whatsapp}>{selectedHistoryApp.whatsapp || "Não informado"}</p>
                  </div>
                </div>
                <div className="nvu-rap-field">
                  <Gamepad2 size={15} aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="nvu-rap-label">Simulador</p>
                    <p className="nvu-rap-value nvu-rap-clamp">{selectedHistoryApp.simulatorName || activeCompany?.simulatorName || "-"}</p>
                  </div>
                </div>
              </div>

              <section className="nvu-rap-section" aria-labelledby="nvu-rap-ops">
                <h3 id="nvu-rap-ops" className="nvu-rap-section-title">
                  <Target size={14} aria-hidden="true" /> Informações Operacionais
                </h3>
                <dl className="nvu-rap-facts">
                  {/* Objetivo e margem de viagens só vêm das inscrições antigas; o formulário atual não pergunta mais. */}
                  {selectedHistoryApp.objective?.trim() && (
                    <div>
                      <dt>Objetivo Logístico</dt>
                      <dd>{selectedHistoryApp.objective}</dd>
                    </div>
                  )}
                  {selectedHistoryApp.deliveriesPerWeek?.toString().trim() && (
                    <div>
                      <dt>Margem de Viagens</dt>
                      <dd className="flex items-center gap-1.5">
                        <Clock size={13} aria-hidden="true" /> {selectedHistoryApp.deliveriesPerWeek}
                        <span className="nvu-rap-unit">viagens/semana</span>
                      </dd>
                    </div>
                  )}
                  <div className="nvu-rap-facts-wide">
                    <dt>Experiência Prévia</dt>
                    <dd>
                      {selectedHistoryApp.hasExperience
                        ? "Sim, possui experiência com outras empresas (VTC)."
                        : "Não, primeira vez operando de forma organizada."}
                    </dd>
                  </div>
                </dl>
              </section>

              <section className="nvu-rap-section nvu-rap-reason" aria-labelledby="nvu-rap-reason">
                <h3 id="nvu-rap-reason" className="nvu-rap-section-title">Por que devemos aprovar sua inscrição?</h3>
                <p className="nvu-rap-quote">
                  {selectedHistoryApp.reason?.trim() ? `"${selectedHistoryApp.reason}"` : "Não informado"}
                </p>
              </section>
            </div>

            {/* Ações sempre visíveis no rodapé */}
            <div className="nvu-rap-actions">
              {selectedHistoryApp.status === "pending" && selectedHistoryApp.isCurrent !== false ? (
                <>
                  <Button
                    disabled={!online || processingApplications.has(selectedHistoryApp.id)}
                    onClick={() => {
                      void handleRejectApplication(
                        selectedHistoryApp.id,
                        true,
                      );
                    }}
                    className="nvu-rap-btn nvu-rap-btn-ghost"
                  >
                    <XCircle size={16} className="mr-2" /> Recusar Inscrição
                  </Button>
                  <Button
                    disabled={!online || processingApplications.has(selectedHistoryApp.id)}
                    onClick={() => {
                      void handleApproveApplication(
                        selectedHistoryApp.id,
                        true,
                      );
                    }}
                    className="nvu-rap-btn nvu-rap-btn-primary"
                  >
                    {processingApplications.has(selectedHistoryApp.id)
                      ? <><Loader2 size={16} className="mr-2 animate-spin" /> Aprovando…</>
                      : <><CheckCircle2 size={16} className="mr-2" /> Aprovar Inscrição</>}
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    onClick={() => handleSetSelectedHistoryApp(null)}
                    className="nvu-rap-btn nvu-rap-btn-ghost"
                  >
                    Fechar
                  </Button>
                  {selectedHistoryApp.status === "rejected" && (
                    <Button
                      disabled={!online || processingApplications.has(selectedHistoryApp.id)}
                      onClick={() => {
                        void handleApproveApplication(
                          selectedHistoryApp.id,
                        );
                      }}
                      className="nvu-rap-btn nvu-rap-btn-approve"
                    >
                      {processingApplications.has(selectedHistoryApp.id)
                        ? <><Loader2 size={16} className="mr-2 animate-spin" /> Aprovando…</>
                        : <><CheckCircle2 size={16} className="mr-2" /> Mudar para Aprovado</>}
                    </Button>
                  )}
                  {selectedHistoryApp.status === "approved" && (
                    <Button
                      disabled={!online || processingApplications.has(selectedHistoryApp.id)}
                      onClick={() => {
                        void handleRejectApplication(
                          selectedHistoryApp.id,
                        );
                      }}
                      className="nvu-rap-btn nvu-rap-btn-danger"
                    >
                      <XCircle size={16} className="mr-2" /> Revogar Aprovação
                    </Button>
                  )}
                  {(selectedHistoryApp.status === "rejected" || selectedHistoryApp.status === "approved") && (
                    <Button
                      onClick={() => {
                        setAppToDelete(selectedHistoryApp.id);
                        handleSetSelectedHistoryApp(null);
                      }}
                      className="nvu-rap-btn nvu-rap-btn-delete"
                      title="Excluir do Histórico"
                      aria-label="Excluir do Histórico"
                    >
                      <Trash2 size={16} className="mr-1.5" /> Excluir
                    </Button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}

      {appToDelete && (
        <div className="nvu-rap-layer fixed inset-0 z-[1210] flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="nvu-rap-confirm bg-white dark:bg-nvu-surface rounded-2xl w-full max-w-sm overflow-hidden flex flex-col shadow-xl animate-in zoom-in-95 duration-200">
            <div className="p-6 text-center">
              <div className="w-12 h-12 rounded-full bg-rose-100 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto mb-4">
                <Trash2 size={24} />
              </div>
              <h3 className="text-lg font-bold text-gray-900 dark:text-nvu-text mb-2">
                Excluir Inscrição
              </h3>
              <p className="text-sm text-gray-500 dark:text-nvu-muted">
                Tem certeza que deseja excluir esta inscrição do histórico? Esta
                ação não pode ser desfeita.
              </p>
            </div>
            <div className="p-4 bg-gray-50 dark:bg-nvu-surface flex gap-3">
              <Button
                onClick={() => setAppToDelete(null)}
                className="flex-1 bg-white dark:bg-nvu-surface border border-gray-200 dark:border-nvu-line text-gray-700 dark:text-nvu-text-soft hover:bg-gray-100 dark:hover:bg-nvu-strip/50 font-semibold"
              >
                Cancelar
              </Button>
              <Button
                onClick={() => {
                  if (appToDelete) {
                    void handleDeleteApplication(appToDelete);
                  }
                }}
                className="flex-1 bg-rose-600 hover:bg-rose-700 text-white font-semibold"
              >
                Excluir
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default React.memo(AdminRecruitment);
