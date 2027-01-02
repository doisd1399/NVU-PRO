import { BackClose, PageBack } from "../../components/common/BackStep";
import { isPartnershipContract } from "../../lib/partnerships";
import { ModalPortal } from "../../components/ui/ModalPortal";
import { useLocalOperationPending } from "../../hooks/useLocalOperationPending";
import { toast } from "sonner";
import { OperationSyncNotice } from "../../components/OperationSyncNotice";
import { DriverOperationCard, type DriverOperationCardProps } from "../../components/driver/DriverOperationCard";
import { DriverGuideCard } from "../../components/driver/guide/DriverGuideCard";
import { knowPhoto, warmGuide } from "../../components/driver/guide/stage";
import { scheduleBackgroundWork } from "../../lib/backgroundWork";
import { OperationDesk } from "../../components/operations/OperationDesk";
import { PartnershipStartSheet } from "../../components/driver/PartnershipStartSheet";
import { DriverRewardsEntry } from "../../components/driver/DriverRewardsEntry";
import { RewardStartSheet } from "../../components/driver/RewardStartSheet";
import { getDriverRewardOffers, useKeepDriverRewards } from "../../hooks/useRewards";
import type { RewardOffer } from "../../lib/rewards";
import { rewardService } from "../../services/rewardService";
import { RetainedPanel } from "../../components/common/RetainedPanel";
import { useIncomingOperation } from "../../hooks/useIncomingOperation";
import { AutomaticDriverQueue } from "../../components/operations/AutomaticDriverQueue";
import { DriverWorkRequest } from "../../components/driver/DriverWorkRequest";
import { DriverIdlePanel, PreviousWorkRows, DriverAssignedQueue } from "../../components/driver/DriverIdlePanel";
import { useOptionalAutomaticOperations } from "../../contexts/AutomaticOperationsProvider";
import { LandscapeOperationPanel } from "../../components/operations/LandscapeOperationPanel";
import { useDesktopLayout, useHorizontalLayout, useShortTouchLayout } from "../../hooks/useLandscapeWorkspace";
import { createPortal } from "react-dom";
import React, { useState, useMemo, useEffect, useRef } from "react";
import { PendingProOperationNotice } from "../../components/PendingProOperationNotice";
import { useLocation, useNavigate } from "react-router-dom";
import { useActivityStore, useOperationalStore, useSessionStore, type Job } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "../../components/ui/Card";
import { Button } from "../../components/ui/Button";
import {
  FileText,
  Calendar,
  Clock,
  Star,
  Play,
  Square,
  CheckCircle,
  Circle,
  MapPin,
  Building2,
  Search,
  ArrowRight,
  UserCog,
  Loader2,
  Eye,
  X,
  Navigation,
  Pencil,
  LayoutDashboard,
  User as UserIcon,
  ChevronDown,
  Lock,
  History, ListOrdered,
  Activity,
  Award,
  Check,
  CheckCircle2,
  TrendingUp,
  ChevronRight,
  CalendarDays,
  ChevronsUpDown,
  ChevronsDownUp,
  Wallet,
  ArrowLeft,
} from "lucide-react";
import { format, differenceInDays } from "date-fns";
import { prepareAndCommitNavigation } from "../../lib/navigationTransition";
import { ptBR } from "date-fns/locale";

import { db } from "../../lib/firebase";
import { query, collection, where, onSnapshot, doc } from "firebase/firestore";
import ErrorBoundary from "../../components/ErrorBoundary";
import { OperationalSuspensionNotice } from "../../components/OperationalSuspensionNotice";
import { useOperationalSuspension } from "../../hooks/useOperationalSuspension";
import TripHistory from "./TripHistory";
import { isClosedJobStatus, isRunningJobStatus, isTripRecordableJobStatus } from "../../lib/jobStatus";
import { getProLaunchAvailability } from "../../lib/proLaunchAvailability";
import {
  deriveCurrentOperationProgress,
  selectCanonicalOperationTrips,
  selectCurrentOperationJob,
} from "../../lib/currentOperation";
import { assertWorkModeEntryAllowed, prefetchWorkModeAvailability } from "../../services/workModeAvailabilityService";
import { isWorkModeMaintenanceError } from "../../lib/workModeMaintenanceError";
import { getSimulatorLabel } from "../../lib/workModeAvailability";
import { resolveWorkSimulator } from "../../lib/workSimulator";
import { isTrailerlessSimulator } from "../../lib/resolveSimulator";
import { launchGtoWork } from "../../services/gtoWorkLauncher";
import { playProIntro } from "../../lib/proIntro";
import { GtoWorkModeDialog, type GtoWorkMode } from "../../components/GtoWorkModeDialog";
import { type SimpleAutomationCity } from "../../lib/simpleAutomation";
import { getCachedSimpleAutomationCities, loadSimpleAutomationCities } from "../../services/simpleAutomationCityService";
import { launchSimpleAutomation, simpleAutomationStatusMessage } from "../../services/simpleAutomationLauncher";
import { ensureOperationIntegrity } from "../../services/operationIntegrityGuard";
import { rememberEntryVehicle } from "../../lib/entryVehicle";
import { useVehiclePhoto, type VehiclePhotoController } from "../../hooks/useVehiclePhoto";
import { VehiclePhotoReminder } from "../../components/driver/VehiclePhotoReminder";
import { workPhotoGate } from "../../lib/workPhotoGate";
import { resolveVehiclePhotoOperationSimulatorId, vehiclePhotoKey } from "../../lib/vehiclePhotoIdentity";
import GtoObserverSetup from "../../components/GtoObserverSetup";

import { cn, getNomeContratoHistorico } from "../../lib/utils";
import { buildOperationResultSummary, operationCompletedAtMs, refreshOperationResult, resolveOperationContract, selectCompletedOperationJobs } from "../../lib/operationResultSummary";
import { useDriverTrips } from "../../hooks/useDriverTrips";
import { normalizeTrip } from "../../lib/tripNormalizer";
import { applySimulatorCurrencyContext } from "../../lib/metricsEngine";
import { summarizeTripMoney } from "../../lib/tripMoneySummary";
import {
  OperationResultModal,
  OperationResultData,
} from "../../components/OperationResultModal";
import {
  consumeOperationCompletionResult,
  publishOperationCompletionResult,
  readOperationCompletionResult,
  OPERATION_RESULT_READY_EVENT,
} from "../../lib/operationCompletionResult";

const GTO_PREFERRED_DESTINATIONS = [
  "Itapetuna",
  "Nova Macaé",
  "Registro",
  "Águas Velhas",
  "Faz Areia Dourada",
  "Cruz do Oeste",
  "Cooperativa Agro Grão",
  "Curitiba",
  "Lages",
  "Lauro Muller",
] as const;

function DashboardComponent({
  isIntegrated = false,
  operationCardOnly = false,
  tripHistoryOverride,
  tripHistoryLoadingOverride,
  tripHistoryReadyOverride,
  progressAnimationKey,
  vehiclePhotoOverride,
  simulatorControl,
  onResult,
}: {
  onResult: (result: React.ReactNode) => void;
  isIntegrated?: boolean;
  operationCardOnly?: boolean;
  tripHistoryOverride?: any[];
  tripHistoryLoadingOverride?: boolean;
  tripHistoryReadyOverride?: boolean;
  progressAnimationKey?: string;
  vehiclePhotoOverride?: VehiclePhotoController;
  /** Troca de simulador no topo do Trabalho atual em pé (a capa, que a mostrava, dá lugar à cena). */
  simulatorControl?: { label: string; open: boolean; onOpen: () => void };
}) {
  const { currentUser } = useSessionStore();
  const {
    companies,
    activeCompanyId,
    requestJoinCompany,
    cancelRequestJoinCompany,
    allCompanyMembers,
    driverRequests,
  } = useCompanyStore();
  const automatic=useOptionalAutomaticOperations();
  const hasAutomaticQueues=Boolean(automatic?.view?.queues.length);
  // Deitado ou tela larga: Trabalho atual dividido (foto | operação). Em pé fica a composição de sempre.
  const landscapeWorkspace = useHorizontalLayout();
  // Horizontal "Painel do motorista" layout; portrait keeps the original structure.
  const { suspension: operationalSuspension } = useOperationalSuspension(
    currentUser as any,
  );
  const {
    jobs,
    requestNewJobDemand,
    cancelJobDemand,
    contracts,
    vehicles,
    trailers,
    startJob,
    finishJob,
    users,
    updateUserOnlineStatus,
    jobsReady,
    contractsReady,
    simulators,
  } = useOperationalStore();
  const { jobDemands } = useActivityStore();
  // The integrated profile already owns the company-trip cache. Reusing that
  // snapshot avoids mounting a second listener and a second state update while
  // the operational header is opening.
  const driverTripsState = useDriverTrips(
    isIntegrated ? null : currentUser?.id,
    { enabled: !isIntegrated },
  );
  const historicoTrips = isIntegrated
    ? tripHistoryOverride || []
    : driverTripsState.trips;
  const tripHistoryLoading = isIntegrated
    ? Boolean(tripHistoryLoadingOverride)
    : driverTripsState.loading;
  const normalizedCompanyTrips = useMemo(
    () => historicoTrips.map((trip: any) => normalizeTrip(trip)).filter((trip) => trip.isValid),
    [historicoTrips],
  );

  const [searchTerm, setSearchTerm] = useState("");
  const [now, setNow] = useState(new Date());

  React.useEffect(() => {
    const timerId = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timerId);
  }, []);

  const [isRequestingId, setIsRequestingId] = useState<string | null>(null);
  const [startingJobId, setStartingJobId] = useState<string | null>(null);
  const [partnershipStartJob, setPartnershipStartJob] = useState<Job | null>(null);
  // Trabalho encaminhado com pagamento: as condições aparecem antes de iniciar (aceite).
  // A oferta é lida na hora do toque (escuta compartilhada, mantida pelo layout): o painel não refaz a tela a cada atualização dos pagamentos.
  const [rewardStart, setRewardStart] = useState<{ job: Job; offer: RewardOffer } | null>(null);
  useKeepDriverRewards(currentUser?.id);
  const rewardOfferFor = (job: Job) => getDriverRewardOffers(currentUser?.id).find(offer => offer.jobId === job.id && offer.status === "pending");
  const [isContractModalOpen, setIsContractModalOpen] = useState(false);
  const [operationInfoScope, setOperationInfoScope] = useState<string | null>(null);
  /** Face aberta da folha da operação: informações ou resultados. */
  const [operationTab, setOperationTab] = useState<"info" | "results">("info");
  const operationInfoId = React.useId();
  const [isSubmittingDemand, setIsSubmittingDemand] = useState(false);
  const [isGtoModeDialogOpen, setIsGtoModeDialogOpen] = useState(false);
  const [maintenanceMode, setMaintenanceMode] = useState<GtoWorkMode | null>(null);
  useEffect(() => { setIsGtoModeDialogOpen(false); }, [landscapeWorkspace]);
  const [isSimpleAutomationStarting, setIsSimpleAutomationStarting] = useState(false);
  const [isWorkModeChecking, setIsWorkModeChecking] = useState(false);
  const workModePendingRef = React.useRef(false);
  const [simpleAutomationCities, setSimpleAutomationCities] = useState<SimpleAutomationCity[]>([]);
  const [demandSuccess, setDemandSuccess] = useState(false);

  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [paintDialogOpen, setPaintDialogOpen] = useState(false);
  const photoInputRef = React.useRef<HTMLInputElement>(null);

  const [isFinishing, setIsFinishing] = useState(false);
  const [showOperationResultModal, setShowOperationResultModal] =
    useState(false);
  const [operationResultData, setOperationResultData] =
    useState<OperationResultData | null>(null);
  const resultScope = `${currentUser?.id || ""}|${activeCompanyId || ""}`;
  const [operationResultScope, setOperationResultScope] = useState("");

  React.useEffect(() => {
    const consumeResult = () => {
      const userId = String(currentUser?.id || "").trim();
      if (!userId) return;
      if (!activeCompanyId) return;
      const handoff = consumeOperationCompletionResult(userId, activeCompanyId);
      if (!handoff) return;
      setOperationResultData({ ...handoff.data, jobId: handoff.jobId });
      setOperationResultScope(`${userId}|${activeCompanyId}`);
      setShowOperationResultModal(true);
    };

    consumeResult();
    window.addEventListener(OPERATION_RESULT_READY_EVENT, consumeResult);
    return () => {
      window.removeEventListener(OPERATION_RESULT_READY_EVENT, consumeResult);
    };
  }, [currentUser?.id, activeCompanyId]);

  const navigate = useNavigate();
  const location = useLocation();
  const [isPageSelectorOpen, setIsPageSelectorOpen] = useState(false);

  React.useEffect(() => {
    const routeState = location.state as
      | { nvuOperationResult?: OperationResultData; userId?: string; companyId?: string }
      | null;
    if (!routeState?.nvuOperationResult || routeState.userId !== currentUser?.id || routeState.companyId !== activeCompanyId) return;
    setOperationResultData(routeState.nvuOperationResult);
    setOperationResultScope(resultScope);
    setShowOperationResultModal(true);
    navigate(location.pathname, { replace: true, state: null });
  }, [location.pathname, location.state, navigate, currentUser?.id, activeCompanyId, resultScope]);

  // --- MOVED HOOKS TO TOP ---
  const myJob = useMemo(
    () => selectCurrentOperationJob(jobs, currentUser?.id, activeCompanyId),
    [activeCompanyId, currentUser?.id, jobs],
  );
  const localPendingTrips = useLocalOperationPending(currentUser?.id, myJob?.companyId, myJob?.id);

  const currentOperationProgress = useMemo(
    () =>
      deriveCurrentOperationProgress(
        myJob,
        isIntegrated ? historicoTrips : driverTripsState.trips,
        currentUser?.id,
      ),
    [currentUser?.id, driverTripsState.trips, historicoTrips, isIntegrated, myJob],
  );

  const pendingDriverJobs = useMemo(() => {
    const valid = jobs.filter(
      (j) =>
        j.driverId === currentUser?.id &&
        j.companyId === activeCompanyId &&
        j.status === "pending",
    );
    valid.sort((a, b) => {
      const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return dateB - dateA; // Oldest first? Actually dateA - dateB means oldest is first.
    });
    return valid;
  }, [jobs, currentUser?.id, activeCompanyId]);

  const contract = useMemo(
    () => resolveOperationContract(myJob, contracts),
    [myJob, contracts],
  );

  // O Painel do motorista abre no menu (mesmo com operação em andamento); "Trabalho atual" abre a operação.
  const [currentOpen, setCurrentOpen] = useState(false);
  const desktopLayout = useDesktopLayout(), shortTouchLayout = useShortTouchLayout();
  const baselineJobRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (operationCardOnly) return;
    if (!(jobsReady && (!myJob || Boolean(contract) || contractsReady))) return;
    const id = myJob?.id || null;
    if (baselineJobRef.current === undefined) { baselineJobRef.current = id; return; } // operação que já existia ao abrir: fica no menu
    if (!id) { baselineJobRef.current = null; setCurrentOpen(false); return; }
    if (id !== baselineJobRef.current) { baselineJobRef.current = id; setCurrentOpen(true); } // iniciou um trabalho agora: abre a operação
  }, [operationCardOnly, jobsReady, contractsReady, myJob, contract]);
  // Notificação, Intelligence ou chat: abre direto na operação. Cada visita conta (a página fica guardada entre uma e outra).
  const openCurrentRequested = new URLSearchParams(location.search).get("current") === "1";
  useEffect(() => { if (openCurrentRequested && myJob) setCurrentOpen(true); }, [openCurrentRequested, myJob?.id, location.key]);
  /** Operação recebida e ainda não iniciada: o mesmo atalho abre a lista onde ela é iniciada. */
  const openWorksRequested = openCurrentRequested && !myJob && (pendingDriverJobs.length > 0 || hasAutomaticQueues);
  const panelMenuStamp = (location.state as { panelMenu?: number } | null)?.panelMenu;
  useEffect(() => { if (panelMenuStamp) setCurrentOpen(false); }, [panelMenuStamp]);

  const currentOperationTrips = useMemo(() => {
    if (!myJob) return [];
    return selectCanonicalOperationTrips(myJob, historicoTrips, String(currentUser?.id || myJob.driverId || ""))
      .map((trip) => applySimulatorCurrencyContext(normalizeTrip(trip), companies, simulators));
  }, [companies, currentUser?.id, historicoTrips, myJob, simulators]);

  const vehicle = useMemo(() => {
    if (!myJob) return null;
    return vehicles.find((v) => v.id === myJob.vehicleId)
      || ((myJob as any).vehicleName
        ? ({
            id: myJob.vehicleId,
            name: (myJob as any).vehicleName,
            plate: (myJob as any).vehiclePlate || "",
            companyId: myJob.companyId,
          } as any)
        : null);
  }, [myJob, vehicles]);

  const trailerlessSimulator = isTrailerlessSimulator(
    contract,
    simulators as unknown[],
  );

  const trailer = useMemo(() => {
    if (trailerlessSimulator) return null;
    const tId = myJob?.trailerId || contract?.trailerId;
    const foundTrailer = tId ? trailers.find((t) => t.id === tId) : null;
    // Operação em parceria: o reboque é o da CONTRATANTE (só o nome no trabalho), sem registro na frota desta empresa.
    return foundTrailer
      || ((myJob as any)?.trailerName
        ? ({ id: tId || "partnership-trailer", name: (myJob as any).trailerName, companyId: myJob?.companyId } as any)
        : null);
  }, [myJob, contract, trailers, trailerlessSimulator]);

  const currentCompany = useMemo(
    () => companies.find((company) => company.id === (myJob?.companyId || activeCompanyId)) || null,
    [companies, myJob?.companyId, activeCompanyId],
  );
  const currentOperationInfoScope = `${resultScope}|${myJob?.id || ""}|${location.key}|${operationCardOnly}`;
  const [workPanel, setWorkPanel] = useState<"photo" | "queue" | "trips" | "routes" | null>(null);
  const [workQueueTools, setWorkQueueTools] = useState<HTMLDivElement | null>(null);
  const workDetail = workPanel === "queue" || workPanel === "trips" || workPanel === "routes";
  useEffect(() => { if (!currentOpen) setWorkPanel(null); }, [currentOpen]);
  const isOperationInfoOpen = operationInfoScope === currentOperationInfoScope;
  useEffect(() => {
    setOperationInfoScope(null);
    setWorkPanel(null);
    setIsGtoModeDialogOpen(false);
  }, [currentOperationInfoScope, myJob?.vehicleId]);
  const vehiclePhotoSimulatorId = resolveVehiclePhotoOperationSimulatorId(
    myJob, currentCompany, "",
    simulators as unknown as Record<string, unknown>[],
    companies as unknown as Record<string, unknown>[], [contract],
  );
  const activeVehiclePhotoIdentity = currentUser?.id && myJob?.vehicleId && vehiclePhotoSimulatorId
    ? { userId: currentUser.id, simulatorId: vehiclePhotoSimulatorId, vehicleId: myJob.vehicleId, vehicleName: vehicle?.name || "Veículo atual" }
    : null;
  const ownVehiclePhoto = useVehiclePhoto(
    vehiclePhotoOverride ? null : activeVehiclePhotoIdentity,
    currentCompany?.id || "",
    !vehiclePhotoOverride,
  );
  const {
    src: displayedVehiclePhoto, busy: vehiclePhotoBusy, pending: vehiclePhotoPending,
    error: vehiclePhotoError, save: saveVehiclePhoto,
  } = vehiclePhotoOverride || ownVehiclePhoto;
  // Selecionar perfil mostra a foto deste veículo: fica anotado, no aparelho, qual é o atual em cada empresa.
  const entryVehicleKey = !vehiclePhotoOverride && activeVehiclePhotoIdentity && currentCompany?.id ? `${currentCompany.id}|${activeVehiclePhotoIdentity.simulatorId}|${activeVehiclePhotoIdentity.vehicleId}` : "";
  useEffect(() => { if (entryVehicleKey && activeVehiclePhotoIdentity) rememberEntryVehicle(currentCompany!.id, activeVehiclePhotoIdentity); }, [entryVehicleKey]);
  // Trabalho atual abre já desenhado: com o Painel aberto, a cena e a foto do veículo ficam prontas em segundo plano.
  const guidePhoto = isIntegrated && !operationCardOnly && !landscapeWorkspace && myJob && !displayedVehiclePhoto?.startsWith("blob:") ? displayedVehiclePhoto || "" : "";
  useEffect(() => {
    if (!guidePhoto) return;
    knowPhoto(guidePhoto);
    let free = () => {};
    const cancel = scheduleBackgroundWork("guide-scene", () => { free = warmGuide(guidePhoto); }, { priority: "high" });
    return () => { cancel(); free(); };
  }, [guidePhoto]);
  // Operação em andamento com veículo sem foto (já conferido no servidor e no aparelho): pede a foto até ser adicionada (ou "Depois" nesta operação).
  const [photoReminderLater, setPhotoReminderLater] = useState<string>(() => { try { return sessionStorage.getItem("nvu:vehicle-photo-later") || ""; } catch { return ""; } });
  const needsVehiclePhoto = Boolean(!vehiclePhotoOverride && myJob && vehicle?.id && ownVehiclePhoto.remoteStatus === "missing" && !displayedVehiclePhoto && !vehiclePhotoPending && !vehiclePhotoBusy);
  const showVehiclePhotoReminder = needsVehiclePhoto && photoReminderLater !== myJob?.id;
  // O aviso dentro da região da foto não depende de "Depois": a operação só começa de verdade depois dela, e o aviso some quando a foto é adicionada.
  const operationPhoto = vehiclePhotoOverride || ownVehiclePhoto;
  const photoGate = workPhotoGate(activeVehiclePhotoIdentity ? vehiclePhotoKey(activeVehiclePhotoIdentity) : "", operationPhoto);
  const vehiclePhotoMissing = photoGate === "missing";
  const requireWorkPhoto = () => {
    if (photoGate === "ready") return true;
    setIsGtoModeDialogOpen(false);
    if (photoGate === "identity") toast.message("Aguarde a identificação do veículo da operação.");
    else if (photoGate === "saving") toast.message("Aguarde o salvamento da foto do veículo.");
    else if (photoGate === "loading") toast.message("Verificando a foto do veículo. Tente novamente em instantes.");
    else setWorkPanel("photo");
    return false;
  };
  const postponeVehiclePhotoReminder = () => { const id = myJob?.id || ""; setPhotoReminderLater(id); try { sessionStorage.setItem("nvu:vehicle-photo-later", id); } catch { /* sem armazenamento: vale só nesta tela */ } };

  const onVehiclePhotoSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) await saveVehiclePhoto(file);
  };

  // The active contract is the spelling authority: the simulator displays the route
  // generated from this operation, so its literal city names must win over built-in
  // fallback names even when only accents/case differ. Fixed GTO names are fallback only;
  // previous OCR/history is deliberately excluded from the authority set.
  const trustedGtoCities = useMemo(() => {
    const values: string[] = [];
    const add = (value: unknown) => {
      const city = String(value || "").trim().replace(/\s+/g, " ");
      if (city && !values.some((item) => item.localeCompare(city, "pt-BR", { sensitivity: "base" }) === 0)) {
        values.push(city);
      }
    };

    contract?.deliveries?.forEach((route) => {
      add(route.origin);
      add(route.destination);
    });
    GTO_PREFERRED_DESTINATIONS.forEach(add);
    return values.slice(0, 120);
  }, [contract?.deliveries]);

  // The current delivery is the authority for native GTO reconciliation in every
  // contract mode. Legacy/simple contracts can still carry deliveries; omitting this
  // context makes the emulator fall back to noisy OCR for city names.
  const activeDetailedGtoRoute = useMemo(() => {
    const deliveries = contract?.deliveries || [];
    if (!deliveries.length) return undefined;
    const progress = currentOperationProgress;
    return deliveries[Math.min(progress, deliveries.length - 1)];
  }, [contract?.deliveries, currentOperationProgress]);
  const trustedGtoCitiesJson = JSON.stringify(trustedGtoCities);

  const workSimulator = useMemo(
    () => resolveWorkSimulator([currentCompany, contract, myJob], simulators as unknown[]),
    [currentCompany, contract, myJob, simulators],
  );
  const isGtoWork = workSimulator.isGto, simpleAutomationSimulator = workSimulator.pro;
  // An operation resolved as GTO must also have the Pro service identity.
  const isSimpleAutomationWork = Boolean(simpleAutomationSimulator);

  React.useEffect(() => {
    let cancelled = false;
    if (!simpleAutomationSimulator) {
      setSimpleAutomationCities([]);
      return () => {
        cancelled = true;
      };
    }
    setSimpleAutomationCities(getCachedSimpleAutomationCities(simpleAutomationSimulator.key));
    void loadSimpleAutomationCities(simpleAutomationSimulator.key)
      .then((cities) => {
        if (!cancelled) setSimpleAutomationCities(cities);
      })
      .catch((error) => {
        console.error("[NVU] Falha ao carregar cidades do Modo Pro", error);
        // Offline refresh does not erase the last known list.
      });
    return () => {
      cancelled = true;
    };
  }, [simpleAutomationSimulator?.key]);

  const handleTripAction = async () => {
    if (operationalSuspension.active) {
      alert(
        isGtoWork
          ? "Suas atividades operacionais estão suspensas. Aguarde a liberação para iniciar o trabalho."
          : "Suas atividades operacionais estão suspensas. Aguarde o término da suspensão para lançar viagens.",
      );
      return;
    }
    const proAvailability = getProLaunchAvailability({
      job: myJob,
      confirmedTripCount: currentOperationProgress,
      totalDeliveries: contract?.totalDeliveries,
      hasContract: Boolean(contract),
      hasUser: Boolean(currentUser),
      hasCompany: Boolean(currentCompany),
    });

    if ((isSimpleAutomationWork || myJob?.operationSyncState === "pending_finish" || myJob?.operationSyncState === "start_rejected") && !proAvailability.canLaunch) {
      alert(proAvailability.message);
      return;
    }

    if (!isSimpleAutomationWork && (!myJob || !contract || !currentUser || !currentCompany)) {
      alert(
        isGtoWork
          ? "Inicie uma operação para começar o trabalho no GTO."
          : "Inicie uma operação para lançar viagens.\n\n1. Receba um contrato.\n2. Inicie o contrato.\n3. Após iniciar a operação você poderá registrar suas viagens.",
      );
      return;
    }

    if (!requireWorkPhoto()) return;
    // PRO e Print aparecem sempre, em qualquer simulador e plataforma: a escolha explica quando o PRO não existe aqui.
    prefetchWorkModeAvailability();
    setIsGtoModeDialogOpen(true);
  };

  const startGtoAutomatic = async () => {
    if (!myJob || !contract || !currentUser || !currentCompany) {
      alert("Inicie uma operação para começar o trabalho no GTO.");
      return;
    }

    try {
      if (myJob.operationSyncState !== "pending_start") void ensureOperationIntegrity(myJob.id, contract.totalDeliveries || 0, "pro-entry").catch((error) =>
        console.warn("[NVU] Integrity Guard do GTO não concluiu; o fluxo continuará protegido pelo ACK:", error),
      );
      await playProIntro();
      const result = await launchGtoWork({
        driverId: currentUser.id,
        driverName: currentUser.name,
        companyId: currentCompany.id,
        companyName: currentCompany.companyName || currentCompany.name || "Empresa",
        jobId: myJob.id,
        jobStatus: myJob.status,
        confirmedTripCount: currentOperationProgress,
        jobProgress: currentOperationProgress,
        jobTotalDeliveries: contract.totalDeliveries || 0,
        contractId: contract.id,
        contractName: contract.name || "",
        contractMode: contract.mode,
        vehicleId: vehicle?.id || "",
        vehicleName: vehicle?.name || "",
        trailerId: trailer?.id || "",
        trailerName: trailer?.name || "",
        expectedGtoOrigin: activeDetailedGtoRoute?.origin || "",
        expectedGtoDestination: activeDetailedGtoRoute?.destination || "",
        trustedGtoCitiesJson,
      });

      if (result.status === "not-native") {
        alert("Iniciar trabalho GTO está disponível no aplicativo Android NVU.");
      } else if (result.status === "module-missing") {
        alert("Este APK não possui o módulo GTO atualizado. Instale a versão atual do aplicativo.");
      } else if (result.status === "gto-missing") {
        alert("Global Truck Online não foi encontrado neste aparelho.");
      } else if (result.status === "screen-capture-denied") {
        alert("Autorize a leitura da tela para iniciar o trabalho GTO. O simulador só será aberto depois que o Android confirmar essa autorização.");
      } else if (result.status === "job-not-ready") {
        alert("Inicie a operação antes de abrir o trabalho GTO.");
      } else if (result.status === "job-closed") {
        alert("Operação concluída. Inicie uma nova operação para continuar.");
      } else if (result.status === "observer-failed") {
        alert(result.message || "O Observador GTO não conseguiu iniciar corretamente.");
      }
    } catch (error) {
      console.error("Falha ao iniciar trabalho GTO:", error);
      alert(error instanceof Error ? error.message : "Não foi possível abrir o trabalho GTO. Tente novamente.");
    }
  };

  const startSimpleAutomation = async (entryCheck: Promise<void>) => {
    if (!simpleAutomationSimulator) return;
    if (myJob && myJob.operationSyncState !== "pending_start" && typeof navigator !== "undefined" && navigator.onLine) {
      void ensureOperationIntegrity(myJob.id, contract?.totalDeliveries || 0, "pro-entry").catch((error) =>
        console.warn("[NVU] Integrity Guard do Modo Pro não concluiu; o fluxo continuará protegido pelo ACK:", error),
      );
    }
    const proAvailability = getProLaunchAvailability({
      job: myJob,
      confirmedTripCount: currentOperationProgress,
      totalDeliveries: contract?.totalDeliveries,
      hasContract: Boolean(contract),
      hasUser: Boolean(currentUser),
      hasCompany: Boolean(currentCompany),
    });
    if (!proAvailability.canLaunch) {
      alert(proAvailability.message);
      return;
    }
    const visibleOperationProgress = currentOperationProgress;
    if (isClosedJobStatus(myJob?.status, visibleOperationProgress, contract?.totalDeliveries || 0)) {
      alert("Operação concluída. Solicite uma nova operação para continuar.");
      return;
    }
    // A ausência de cidades não deve bloquear a abertura do Modo Pro.
    // A validação de origem/destino deve ocorrer somente no início da operação,
    // quando o usuário realmente precisar selecionar uma rota.
    setIsSimpleAutomationStarting(true);
    try {
      // A introdução roda inteira; só depois o Modo PRO abre o jogo.
      await playProIntro();
      const cachedCities = getCachedSimpleAutomationCities(simpleAutomationSimulator.key);
      const result = await launchSimpleAutomation(
        simpleAutomationSimulator.key,
        cachedCities.length ? cachedCities : simpleAutomationCities,
        currentCompany.companyName || currentCompany.name || "Empresa",
        {
          companyId: currentCompany.id,
          driverId: currentUser?.id,
          jobId: myJob?.id,
          contractId: contract?.id,
          operationName: contract?.name || "Operação atual",
          contractName: contract?.name || "",
          confirmedTripCount: currentOperationProgress,
          jobProgress: currentOperationProgress,
          jobTotalDeliveries: contract?.totalDeliveries || 0,
          jobStatus: myJob?.status || "",
          operationClosed: isClosedJobStatus(
            myJob?.status,
            currentOperationProgress,
            contract?.totalDeliveries || 0,
          ),
          vehicleName: vehicle?.name || "",
          trailerName: trailer?.name || "",
          historyTrips: currentOperationTrips,
          historyReady: Boolean(isIntegrated ? tripHistoryReadyOverride : driverTripsState.historyReady)
            && (!driverTripsState.error || currentOperationTrips.length > 0),
        },
        entryCheck,
      );
      if (result.status === "opened") {
        setIsGtoModeDialogOpen(false);
        return;
      }
      alert(simpleAutomationStatusMessage(result));
    } finally {
      setIsSimpleAutomationStarting(false);
    }
  };

  const selectWorkMode = async (mode: GtoWorkMode) => {
    if (["pending_finish", "start_rejected"].includes(myJob?.operationSyncState || "")) {
      setIsGtoModeDialogOpen(false);
      toast.message("A ação da operação aguarda sincronização. Os registros locais foram preservados.");
      return;
    }
    const simulatorKey = workSimulator.key;
    if (mode === "print") {
      try {
        await assertWorkModeEntryAllowed("print", simulatorKey);
      } catch (error) {
        if (isWorkModeMaintenanceError(error)) {
          setIsGtoModeDialogOpen(false);
          setMaintenanceMode(mode);
          return;
        }
        alert(error instanceof Error ? error.message : "Não foi possível verificar a disponibilidade do modo.");
        return;
      }
      setIsGtoModeDialogOpen(false);
      navigate("/driver/trip?mode=print");
      return;
    }
    const entryCheck = assertWorkModeEntryAllowed(mode === "simple" ? "pro" : "max", simulatorKey);
    try {
      await entryCheck;
    } catch (error) {
      if (isWorkModeMaintenanceError(error)) {
        setIsGtoModeDialogOpen(false);
        setMaintenanceMode(mode);
        return;
      }
      alert(error instanceof Error ? error.message : "Não foi possível verificar a disponibilidade do modo.");
      return;
    }
    setIsGtoModeDialogOpen(false);
    if (mode === "simple") {
      await startSimpleAutomation(entryCheck);
      return;
    }
    await startGtoAutomatic();
  };

  const handleGtoModeSelect = async (mode: GtoWorkMode) => {
    if (workModePendingRef.current || !requireWorkPhoto()) return;
    workModePendingRef.current = true;
    setIsWorkModeChecking(true);
    try { await selectWorkMode(mode); }
    finally {
      workModePendingRef.current = false;
      setIsWorkModeChecking(false);
    }
  };

  const unassignedContracts = useMemo(
    () => {
      const assignedContractIds = new Set(jobs.map(j => j.contractId));
      return contracts.filter(
        (c) =>
          c.companyId === activeCompanyId &&
          !isPartnershipContract(c as any) &&
          !assignedContractIds.has(c.id),
      );
    },
    [contracts, jobs, activeCompanyId],
  );

  const completedJobs = useMemo(
    () => selectCompletedOperationJobs(jobs, historicoTrips, String(currentUser?.id || ""), activeCompanyId),
    [jobs, currentUser?.id, activeCompanyId, historicoTrips],
  );
  const lastCompletedJob = completedJobs[0];
  const lastCompletedTrips = useMemo(() => lastCompletedJob
    ? selectCanonicalOperationTrips(lastCompletedJob, historicoTrips, String(currentUser?.id || ""))
        .map(trip => applySimulatorCurrencyContext(trip, companies, simulators))
    : [], [lastCompletedJob, historicoTrips, currentUser?.id, companies, simulators]);
  const lastCompletedResult = useMemo(() => {
    if (!lastCompletedJob || !currentUser?.id || !activeCompanyId) return null;
    const cached = readOperationCompletionResult(currentUser.id, activeCompanyId, lastCompletedJob.id);
    const rebuilt = buildOperationResultSummary({
      job: lastCompletedJob, contract: resolveOperationContract(lastCompletedJob, contracts), trips: lastCompletedTrips,
      vehicleName: vehicles.find(value => value.id === lastCompletedJob.vehicleId)?.name,
      trailerName: trailers.find(value => value.id === lastCompletedJob.trailerId)?.name,
      showTrailer: !isTrailerlessSimulator(String((lastCompletedJob as any).simulatorId || currentCompany?.simulatorId || "")),
    });
    // Fresh history reflects later edits/deletions. The archive preserves the
    // confirmed result while history is unavailable, without freezing totals.
    const historyReady = isIntegrated ? tripHistoryReadyOverride : driverTripsState.historyReady;
    return refreshOperationResult(cached, rebuilt, Boolean(historyReady));
  }, [lastCompletedJob, lastCompletedTrips, currentUser?.id, activeCompanyId, contracts, vehicles, trailers, currentCompany?.simulatorId, isIntegrated, tripHistoryReadyOverride, driverTripsState.historyReady]);
  const reviewPreviousWork = (job: (typeof completedJobs)[number]) => {
    const trips = selectCanonicalOperationTrips(job, historicoTrips, String(currentUser?.id || ""))
      .map(trip => applySimulatorCurrencyContext(trip, companies, simulators));
    const rebuilt = buildOperationResultSummary({
      job, contract: resolveOperationContract(job, contracts), trips,
      vehicleName: vehicles.find(value => value.id === job.vehicleId)?.name,
      trailerName: trailers.find(value => value.id === job.trailerId)?.name,
      showTrailer: !isTrailerlessSimulator(String(job.simulatorId || currentCompany?.simulatorId || "")),
    });
    const cached = currentUser && activeCompanyId ? readOperationCompletionResult(currentUser.id, activeCompanyId, job.id) : null;
    const ready = isIntegrated ? tripHistoryReadyOverride : driverTripsState.historyReady;
    const result = job.id === lastCompletedJob?.id && lastCompletedResult ? lastCompletedResult
      : refreshOperationResult(cached, rebuilt, Boolean(ready));
    setOperationResultData(result);
    setOperationResultScope(resultScope);
    setShowOperationResultModal(true);
  };
  // -------------------------

  const pageOptions = [
    { id: "/driver", label: "Painel Operacional", icon: LayoutDashboard },
    { id: "/driver/profile", label: "Meu Perfil", icon: UserIcon },
    { id: "/driver/history", label: "Histórico de Viagens", icon: History },
    { id: "/driver/reports", label: "Relatórios", icon: Activity },
    { id: "/driver/recompensas", label: "Carteira", icon: Wallet },
  ];

  const activePageDetails =
    pageOptions.find((p) => p.id === location.pathname) || pageOptions[0];
  const ActiveIcon = activePageDetails.icon;

  const renderTopControls = (showLaunchTrip = false) => {
    if (isIntegrated) return null;

    return (
      <div className="w-full flex flex-col gap-2 sm:gap-3 mb-0">
        <div
          className={cn(
            "w-full flex flex-row flex-nowrap items-stretch gap-2 sm:gap-4",
            !showLaunchTrip && "max-w-sm",
          )}
        >
          {!isIntegrated && (
            <div
              className={cn(
                "min-w-0 sm:flex-1",
                showLaunchTrip ? "flex-[4.5]" : "flex-1",
              )}
            >
              <button
                onClick={() => setIsPageSelectorOpen(!isPageSelectorOpen)}
                className="w-full h-9 sm:h-[56px] bg-white dark:bg-nvu-surface border border-slate-200 dark:border-nvu-line rounded-lg sm:rounded-[12px] px-2 sm:px-4 flex items-center justify-center gap-1.5 sm:gap-[12px] shadow-sm active:scale-[0.99] transition-transform"
              >
                <ActiveIcon
                  size={14}
                  className="text-slate-600 dark:text-nvu-muted shrink-0 sm:!w-[20px] sm:!h-[20px]"
                />
                <span className="text-[11px] sm:text-[16px] font-semibold text-slate-800 dark:text-nvu-text truncate leading-none sm:leading-none">
                  {activePageDetails.label}
                </span>
                <ChevronDown
                  size={14}
                  className={cn(
                    "text-slate-400 shrink-0 transition-transform sm:!w-[20px] sm:!h-[20px]",
                    isPageSelectorOpen && "rotate-180",
                  )}
                />
              </button>
            </div>
          )}

          {showLaunchTrip && (
            <div
              className={cn(
                "min-w-0 sm:flex-1",
                isIntegrated ? "flex-1" : "flex-[5.5]",
              )}
            >
              <button
                onClick={() => void handleTripAction()}
                className={cn(
                  "w-full h-9 sm:h-[56px] rounded-lg sm:rounded-[12px] shadow-sm flex items-center justify-center gap-1.5 sm:gap-[12px] transition-colors",
                  myJob && !operationalSuspension.active
                    ? "bg-[#232528] hover:bg-[#2c2f32] active:bg-[#171717] text-white dark:bg-slate-200 dark:hover:bg-slate-300 dark:text-slate-800"
                    : "bg-gray-400 dark:bg-gray-600 text-white cursor-not-allowed opacity-80",
                )}
              >
                {myJob && !operationalSuspension.active ? (
                  <Navigation
                    size={14}
                    className="shrink-0 sm:!w-[20px] sm:!h-[20px]"
                  />
                ) : (
                  <Lock
                    size={14}
                    className="shrink-0 sm:!w-[20px] sm:!h-[20px]"
                  />
                )}
                <span className="text-[11px] sm:text-[16px] font-semibold tracking-wide sm:tracking-normal leading-none sm:leading-none">
                Iniciar trabalho
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Dropdown in normal document flow */}
        {!isIntegrated && isPageSelectorOpen && (
          <div className="w-full bg-white dark:bg-nvu-surface border border-slate-200 dark:border-nvu-line rounded-lg shadow-sm overflow-hidden animate-in fade-in slide-in-from-top-2">
            {pageOptions.map((opt) => {
              const Icon = opt.icon;
              return (
                <button
                  key={opt.id}
                  onClick={() => {
                    setIsPageSelectorOpen(false);
                    void prepareAndCommitNavigation(
                      () => {},
                      () => navigate(opt.id)
                    );
                  }}
                  className={cn(
                    "w-full flex items-center gap-2 px-3 py-2 sm:px-4 sm:py-3 border-b border-slate-100 dark:border-nvu-line last:border-0 hover:bg-slate-50 dark:hover:bg-nvu-strip transition-colors text-left",
                    location.pathname === opt.id
                      ? "bg-slate-50 dark:bg-nvu-strip"
                      : "",
                  )}
                >
                  <Icon
                    size={16}
                    className={cn(
                      location.pathname === opt.id
                        ? "text-blue-600 dark:text-[#1e9ba6]"
                        : "text-slate-500",
                    )}
                  />
                  <span
                    className={cn(
                      "text-[13px] sm:text-[14px] font-semibold",
                      location.pathname === opt.id
                        ? "text-blue-700 dark:text-[#1e9ba6]"
                        : "text-slate-600 dark:text-nvu-text-soft",
                    )}
                  >
                    {opt.label}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const handleCopyPaintCode = (paintCode?: string) => {
    if (paintCode) {
      const finishCopy = () => {
        setCopiedCode("Código copiado: " + paintCode);
        setTimeout(() => setCopiedCode(null), 3000);
      };
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(paintCode).then(finishCopy).catch(() => {
          const textarea = document.createElement("textarea");
          textarea.value = paintCode;
          textarea.setAttribute("readonly", "");
          textarea.style.position = "fixed";
          textarea.style.opacity = "0";
          document.body.appendChild(textarea);
          textarea.select();
          try { document.execCommand("copy"); } finally { textarea.remove(); }
          finishCopy();
        });
        return;
      }
      const textarea = document.createElement("textarea");
      textarea.value = paintCode;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      try { document.execCommand("copy"); } finally { textarea.remove(); }
      finishCopy();
    } else {
      setCopiedCode("Nenhum código de pintura cadastrado");
      setTimeout(() => setCopiedCode(null), 3000);
    }
  };

  /** Devolve se o pedido foi enviado. */
  const handleRequestDemand = async () => {
    try {
      if (operationalSuspension.active) {
        alert(
          "Suas atividades operacionais estão suspensas. Aguarde o término da suspensão para solicitar um novo trabalho.",
        );
        return false;
      }
      setIsSubmittingDemand(true);
      await requestNewJobDemand();
      setDemandSuccess(true);
      setTimeout(() => setDemandSuccess(false), 3000);
      return true;
    } catch (e) {
      console.error(e);
      return false;
    } finally {
      setIsSubmittingDemand(false);
    }
  };

  // Chegada da operação: a tela fica aberta depois do pedido, confirmando o envio; ao fechar, volta ao Painel.
  const resultRequestedRef = React.useRef(false);
  const handleResultRequestNewJob = async () => {
    const sent = await handleRequestDemand();
    if (sent) resultRequestedRef.current = true;
    return sent;
  };
  const closeOperationResult = () => {
    setShowOperationResultModal(false);
    if (!resultRequestedRef.current) return;
    resultRequestedRef.current = false;
    window.dispatchEvent(new CustomEvent("app-navigate", { detail: { to: "dashboard" } }));
  };
  const resultOpen = showOperationResultModal && operationResultScope === resultScope && operationResultData !== null;
  const incoming = useIncomingOperation({ open: resultOpen, jobId: String(operationResultData?.jobId || ""), blocked: operationalSuspension.active,
    onStarted: () => { resultRequestedRef.current = true; closeOperationResult(); setCurrentOpen(true); } });
  const resultJob = resultOpen ? jobs.find(value => value.id === operationResultData.jobId) : undefined;
  const resultSimulatorId = resultJob ? resolveVehiclePhotoOperationSimulatorId(
    resultJob, currentCompany, "", simulators as unknown as Record<string, unknown>[],
    companies as unknown as Record<string, unknown>[], [resolveOperationContract(resultJob, contracts)],
  ) : "";
  // Quem desenha é o Dashboard, por fora: ao concluir, esta página troca do Trabalho atual para o painel sem operação, e a
  // animação da chegada não pode recomeçar no meio por causa disso.
  React.useLayoutEffect(() => {
    onResult(resultOpen ? <OperationResultModal
      key={`${resultScope}|${operationResultData.jobId || ""}`}
      isOpen
      onClose={closeOperationResult}
      onRequestNewJob={handleResultRequestNewJob}
      incoming={incoming}
      resultData={operationResultData}
      vehicle={currentUser?.id && resultJob?.vehicleId && resultSimulatorId ? { userId: currentUser.id, simulatorId: resultSimulatorId, vehicleId: resultJob.vehicleId, vehicleName: operationResultData.vehicleName || "" } : null}
      companyId={resultJob?.companyId || activeCompanyId || ""}
      driverName={currentUser?.name || ""}
    /> : null);
  });

  // Check if there is an active request
  const myPendingRequest = driverRequests.find(
    (r) => r.motoristaId === currentUser?.id && r.status === "pending",
  );

  // myPendingRequest and !activeCompanyId logical blocks removed from here.
  // They are now isolated into JoinCompany.tsx and handled by DriverLayout.tsx router.

  const activeOperationResolved =
    jobsReady && (!myJob || Boolean(contract) || contractsReady);

  // Never paint the actionable "Solicitar Novo Trabalho" state before the
  // scoped job/contract snapshots have settled. A cached operation remains
  // visible immediately; only a first-ever uncached entry receives this
  // neutral, fixed-height synchronization card.
  if ((!myJob || !contract) && !activeOperationResolved) {
    return (
      <div className="space-y-3 sm:space-y-4 w-full max-w-7xl mx-auto pb-4 pt-0">
        {!isIntegrated && renderTopControls(false)}
        <OperationalSuspensionNotice user={currentUser as any} />
        <Card className="border border-slate-200 dark:border-nvu-line shadow-sm bg-white dark:bg-nvu-surface rounded-2xl overflow-hidden">
          <CardContent className="p-4 sm:p-5">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-white/5 flex items-center justify-center shrink-0">
                <Loader2 size={17} className="animate-spin text-slate-500 dark:text-nvu-muted" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] sm:text-sm font-bold text-slate-800 dark:text-nvu-text">
                  Sincronizando operação atual
                </p>
                <p className="text-[11px] sm:text-xs text-slate-500 dark:text-nvu-muted mt-0.5">
                  Confirmando seu trabalho ativo sem alterar a tela.
                </p>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2" aria-hidden="true">
              <div className="h-12 rounded-xl bg-slate-100/80 dark:bg-white/5 animate-pulse" />
              <div className="h-12 rounded-xl bg-slate-100/80 dark:bg-white/5 animate-pulse" />
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const targetDateString = myJob?.dueAt || myJob?.deadlineDate || "";
  const deadlineDate = new Date(targetDateString);
  const diffMs = deadlineDate.getTime() - now.getTime();
  const daysLeft = Math.ceil(diffMs / (1000 * 60 * 60 * 24)); // Replaced differenceInDays

  let timeRemainingText = "Atrasado";
  const hasValidDeadline = Boolean(targetDateString);

  if (!hasValidDeadline) {
    timeRemainingText = "Não definido";
  } else if (diffMs > 0) {
    const d = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    const h = Math.floor((diffMs / (1000 * 60 * 60)) % 24);
    const m = Math.floor((diffMs / 1000 / 60) % 60);
    timeRemainingText = `${d}d · ${h}h · ${m}min`;
  }

  if (!myJob || !contract || (!operationCardOnly && !currentOpen)) {
    if (operationCardOnly) {
      return <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-6 text-center text-[13px] text-slate-500 dark:border-nvu-line dark:bg-nvu-surface dark:text-nvu-muted">Nenhuma operação em andamento.</div>;
    }
    const myDemand = jobDemands.find(
      (d) =>
        d.driverId === currentUser?.id &&
        d.status === "pending" &&
        d.companyId === activeCompanyId,
    );

    const solicitarTrabalhoCard = <DriverWorkRequest
      variant="panel" online={Boolean(currentUser?.isOnline)} suspended={operationalSuspension.active}
      busy={isSubmittingDemand} pending={Boolean(myDemand)}
      requestedAt={myDemand ? format(new Date(myDemand.createdAt), "HH:mm") : undefined}
      success={demandSuccess} onRequest={() => void handleRequestDemand()} onCancel={() => void cancelJobDemand().catch(() => {})}
    />;

    const filaOperacionalSection = pendingDriverJobs.length > 0 && <DriverAssignedQueue
      key={`assigned:${resultScope}`} jobs={pendingDriverJobs} contracts={contracts} companyName={currentCompany?.companyName || currentCompany?.name} suspended={operationalSuspension.active}
      trailers={trailers} vehicles={vehicles} trailerless={trailerlessSimulator}
      startingJobId={startingJobId} onStart={async job => {
        if (operationalSuspension.active || startingJobId) return;
        if (myJob && contract) { toast.error("Finalize o trabalho atual antes de iniciar outro."); return; }
        if (job.partnershipId) { setPartnershipStartJob(job); return; }
        { const offer = rewardOfferFor(job); if (offer) { setRewardStart({ job, offer }); return; } }
        setStartingJobId(job.id);
        try { await startJob(job.id); }
        catch (error: any) { toast.error(error?.message || "Não foi possível iniciar a operação."); }
        finally { setStartingJobId(current => current === job.id ? null : current); }
      }} />;

    return (
      <DriverIdlePanel
        key={openWorksRequested ? `works:${location.key}` : "menu"} defaultView={openWorksRequested ? "works" : "menu"}
        horizontal={isIntegrated && landscapeWorkspace}
        online={Boolean(currentUser?.isOnline)} suspended={operationalSuspension.active}
        onAvailabilityChange={updateUserOnlineStatus}
        onProfile={() => navigate("/driver/profile", { state: { profileTab: "profile" } })} onWallet={() => navigate("/driver/recompensas")} onCompetitions={() => navigate("/driver/competicoes")}
        current={myJob && contract ? {
          vehicleName: vehicle?.name, photo: displayedVehiclePhoto, remaining: timeRemainingText,
          done: currentOperationProgress, total: contract.totalDeliveries,
          name: String(contract.name || "Operação"), progress: `${currentOperationProgress}${contract.totalDeliveries ? ` de ${contract.totalDeliveries}` : ""} entregas` } : null}
        onCurrent={() => setCurrentOpen(true)}
        workJobIds={pendingDriverJobs.map(job => job.id)}
        works={<>
          {myJob && contract ? <section className="nvu-idle-empty-queue" aria-label="Trabalho em andamento"><h2>Trabalho em andamento</h2><p>Finalize o trabalho atual para solicitar ou iniciar outro.</p></section> : solicitarTrabalhoCard}
          {filaOperacionalSection}
          {hasAutomaticQueues && <AutomaticDriverQueue blocked={operationalSuspension.active} />}
          {!hasAutomaticQueues && !pendingDriverJobs.length && <section className="nvu-idle-empty-queue" aria-label="Fila operacional">
            <h2>Fila operacional</h2><p>A empresa ainda não encaminhou operações para a sua fila.</p>
          </section>}
        </>}
        history={<section className="nvu-idle-history-view" data-testid="driver-previous-work" aria-label="Histórico de operações">
          <PreviousWorkRows key={`history:${resultScope}`} jobs={completedJobs} contracts={contracts} trips={historicoTrips}
            driverId={String(currentUser?.id || "")} historyReady={Boolean(isIntegrated ? tripHistoryReadyOverride : driverTripsState.historyReady)}
            onReview={reviewPreviousWork} />
        </section>}>
        {showVehiclePhotoReminder && <VehiclePhotoReminder vehicleName={vehicle?.name} actionLabel="Abrir operação e adicionar" onAdd={() => setCurrentOpen(true)} onLater={postponeVehiclePhotoReminder} />}
        {!isIntegrated && renderTopControls(true)}
        <OperationalSuspensionNotice user={currentUser as any} />
        <PartnershipStartSheet open={Boolean(partnershipStartJob)} partnershipId={String(partnershipStartJob?.partnershipId || "")}
          operationName={String(resolveOperationContract(partnershipStartJob as any, contracts)?.name || partnershipStartJob?.contractNameSnapshot || "")}
          onClose={() => setPartnershipStartJob(null)}
          onConfirm={async startPhotoUrl => {
            const job = partnershipStartJob;
            if (!job) return;
            // A foto já foi enviada: fecha a janela e inicia na hora (a tela da operação aparece sem precisar fechar nada).
            setPartnershipStartJob(null);
            setStartingJobId(job.id);
            try { await startJob(job.id, { startPhotoUrl }); }
            catch (error: any) { toast.error(error?.message || "Não foi possível iniciar a operação."); }
            finally { setStartingJobId(current => current === job.id ? null : current); }
          }} />
        <RewardStartSheet offer={rewardStart?.offer || null} onClose={() => setRewardStart(null)} onConfirm={async () => {
          if (!rewardStart) return;
          const { job, offer } = rewardStart;
          if (!(offer.deadlineMs > 0 && offer.deadlineMs < Date.now())) await rewardService.respond(offer.id, "accept"); // aceita as condições e, em seguida, inicia (prazo vencido: inicia sem pagamento)
          setRewardStart(null); setStartingJobId(job.id);
          try { await startJob(job.id); }
          catch (error: any) { toast.error(error?.message || "Não foi possível iniciar a operação."); }
          finally { setStartingJobId(current => current === job.id ? null : current); }
        }} />
      </DriverIdlePanel>
    );
  }

  const isAwaitingCompletion = myJob.status === "awaiting_completion";
  const isActive = isRunningJobStatus(myJob.status);
  const realProgress = currentOperationProgress;
  const progressPercent =
    Math.round(
      (realProgress / Math.max(1, contract.totalDeliveries || 1)) * 100,
    ) || 0;
  const operationReadyForManualFinish =
    isAwaitingCompletion || myJob.operationSyncState === "pending_finish" || (Number(contract.totalDeliveries || 0) > 0 &&
    realProgress + localPendingTrips >= Number(contract.totalDeliveries || 0));

  const assignedAtDate = myJob.assignedAt
    ? new Date(myJob.assignedAt)
    : myJob.createdAt
      ? new Date(myJob.createdAt)
      : new Date();
  const calculatedTotalDays = Math.ceil(
    (deadlineDate.getTime() - assignedAtDate.getTime()) / (1000 * 60 * 60 * 24),
  );
  const totalDays =
    calculatedTotalDays > 0
      ? calculatedTotalDays
      : contract.deadlineDays > 0
        ? contract.deadlineDays
        : 1;
  const daysElapsed = Math.max(0, totalDays - daysLeft);

  const expectedDeliveries =
    (daysElapsed / totalDays) * contract.totalDeliveries;

  let currentRating = 5.0;
  if (expectedDeliveries > 0) {
    const ratio = realProgress / expectedDeliveries;
    currentRating = Math.min(5.0, Math.max(1.0, 5.0 * ratio));
  } else if (daysElapsed > 0 && realProgress === 0) {
    currentRating = 4.0;
  }

  let ratingText = "";
  if (currentRating >= 4.5) ratingText = "Excelente";
  else if (currentRating >= 4.0) ratingText = "Muito bom";
  else if (currentRating >= 3.0) ratingText = "Bom";
  else if (currentRating >= 2.0) ratingText = "Regular";
  else ratingText = "Ruim";

  const handleFinishJob = async () => {
    if (!myJob) return;
    setIsFinishing(true);
    try {
      const completion = await finishJob(myJob.id);
      if (completion.pendingSync) {
        toast.message("Finalização salva no aparelho. Aguardando sincronização das viagens.");
        return;
      }
      const resultData = buildOperationResultSummary({
        job: { ...myJob, status: "completed", completedAt: new Date().toISOString(),
          progress: completion.progress, totalDeliveries: completion.total },
        contract, trips: currentOperationTrips,
        vehicleName: vehicle?.name, trailerName: trailerlessSimulator ? undefined : trailer?.name,
        showTrailer: !trailerlessSimulator,
      });

      if (currentUser?.id && activeCompanyId) publishOperationCompletionResult({
        userId: currentUser.id, companyId: activeCompanyId, jobId: myJob.id, data: resultData,
      });
    } catch (error) {
      console.error(error);
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar a finalização.");
      // finishJob presents the server failure once. No blocking browser alert
      // keeps the button in Processando while the message is open.
    } finally {
      setIsFinishing(false);
    }
  };

  // Trabalho atual aberto no Painel do motorista, deitado ou em tela larga (1.0.682): foto e veículo numa área, a operação e as outras
  // telas (fila, rotas, viagens) na outra, trocadas por ícones, sem a capa (CSS em DriverOperationCard.css). Em pé (1.0.684) volta a
  // composição de antes: capa, o cartão inteiro e Fila operacional e Viagens da operação recolhíveis embaixo.
  const currentOperationPage = landscapeWorkspace && isIntegrated && !operationCardOnly;
  // Luz-guia: em pé, no computador e no Android deitado (página de 1024px ou mais). As Operações, o painel antigo fora do perfil e
  // o deitado estreito continuam com o DriverOperationCard.
  const guideWork = isIntegrated && !operationCardOnly && !landscapeWorkspace;
  const guideFormat = !desktopLayout ? "v" : shortTouchLayout ? "h" : "d";
  const operationControls = (
      <>
        <div className="order-1 sm:order-2 w-full">
          {renderTopControls(true)}
        </div>
        <div className="order-2 sm:order-2 w-full">
          <OperationalSuspensionNotice user={currentUser as any} />
        </div>
        {isGtoWork && currentCompany && (
          <div className="hidden" aria-hidden="true">
            <GtoObserverSetup
              context={{
                driverId: currentUser.id,
                driverName: currentUser.name,
                companyId: currentCompany.id,
                companyName: currentCompany.companyName || currentCompany.name || "Empresa",
                jobId: myJob.id,
                jobStatus: myJob.status,
                confirmedTripCount: currentOperationProgress,
                jobProgress: currentOperationProgress,
                jobTotalDeliveries: contract.totalDeliveries || 0,
                contractId: contract.id,
                contractName: contract.name || "",
                contractMode: contract.mode,
                vehicleId: vehicle?.id || "",
                vehicleName: vehicle?.name || "",
                trailerId: trailer?.id || "",
                trailerName: trailer?.name || "",
                expectedGtoOrigin: activeDetailedGtoRoute?.origin || "",
                expectedGtoDestination: activeDetailedGtoRoute?.destination || "",
                trustedGtoCitiesJson,
              }}
            />
          </div>
        )}
        {!guideWork && <DriverRewardsEntry />}
      </>
  );
  const contractRoutesCard = (contract.mode === "detailed" &&
    contract.deliveries &&
    contract.deliveries.length > 0
    ? (
          <Card className="border border-gray-100 dark:border-nvu-line shadow-sm bg-white dark:bg-nvu-surface">
            <CardContent className="p-3 sm:p-4">
              <h3 className="text-[13px] sm:text-[14px] font-bold text-gray-900 dark:text-nvu-text mb-3 uppercase tracking-wide flex items-center gap-2">
                <MapPin size={16} className="text-blue-500" />
                Rotas do Contrato
              </h3>
              <div className="flex flex-col gap-2 relative">
                {/* Connecting line for desktop/tablet */}
                <div className="hidden sm:block absolute top-4 bottom-4 left-[23px] w-px bg-gray-200 dark:bg-nvu-line z-0"></div>

                {contract.deliveries.map((del, idx) => {
                  const isCompleted = idx < realProgress;
                  return (
                    <div
                      key={del.id || idx}
                      className={cn(
                        "flex items-center gap-3 p-3 rounded-xl border transition-colors text-[13px] sm:text-[14px] relative z-10",
                        isCompleted
                          ? "bg-green-50/80 dark:bg-green-500/10 border-green-100 dark:border-green-500/20"
                          : "bg-gray-50/80 dark:bg-nvu-surface border-gray-100 dark:border-nvu-line",
                      )}
                    >
                      <div className="shrink-0 flex items-center justify-center w-6 h-6 bg-white dark:bg-nvu-surface rounded-full sm:shadow-sm">
                        {isCompleted ? (
                          <CheckCircle
                            size={18}
                            className="text-green-600 dark:text-green-400"
                          />
                        ) : (
                          <div className="w-[14px] h-[14px] rounded-full border-2 border-gray-300 dark:border-nvu-line"></div>
                        )}
                      </div>
                      <div className="flex-1 flex flex-row items-center min-w-0 gap-2 sm:gap-3">
                        <span
                          className={cn(
                            "font-semibold truncate",
                            isCompleted
                              ? "text-green-800 dark:text-green-400"
                              : "text-gray-900 dark:text-nvu-text",
                          )}
                        >
                          {del.origin}
                        </span>
                        <span className="text-gray-300 dark:text-nvu-muted shrink-0">
                          →
                        </span>
                        <span
                          className={cn(
                            "font-semibold truncate",
                            isCompleted
                              ? "text-green-800 dark:text-green-400"
                              : "text-gray-900 dark:text-nvu-text",
                          )}
                        >
                          {del.destination}
                        </span>
                      </div>
                      <div className="shrink-0">
                        <span className="text-[10px] font-bold text-gray-400 dark:text-nvu-muted uppercase tracking-wider">
                          #{idx + 1}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        )
    : null);
  const tripsWaitingUpload = localPendingTrips > 0 && realProgress < Number(contract.totalDeliveries || 0) ? localPendingTrips : 0;
  const operationTripsSummary = `${currentOperationTrips.length} registradas${tripsWaitingUpload ? ` · ${tripsWaitingUpload} aguardando envio` : ""}`;
  const operationTripHistory = (
        <TripHistory embeddedJob={myJob} hideHeader hideHeaderActions hideFloatingSummary
          historicoTripsOverride={historicoTrips}
          canonicalOperationTripsOverride={currentOperationTrips}
          historyLoadingOverride={tripHistoryLoading} />
  );
  // Main Job Card: the same card as "Trabalhos ativos" (without the driver row). O aviso de foto fica na própria região da foto.
  const workModeChooser = (embedded: boolean) => (
    <GtoWorkModeDialog
        look={embedded && guideWork ? "guide" : undefined}
        embedded={embedded}
        vehiclePhoto={displayedVehiclePhoto}
        vehicleName={vehicle?.name}
        vehiclePhotoPending={vehiclePhotoPending}
        open={isGtoModeDialogOpen}
        variant={isGtoWork ? "gto" : "simple"}
        simulatorLabel={workSimulator.label}
        proUnavailable={workSimulator.proUnavailable}
        busy={isWorkModeChecking || isSimpleAutomationStarting}
        onClose={() => setIsGtoModeDialogOpen(false)}
        onSelect={handleGtoModeSelect}
      />
  );
  const operationCardProps: Omit<DriverOperationCardProps, "layout" | "side"> = {
    proInvite: {
            enabled: !maintenanceMode,
            open: isGtoModeDialogOpen,
            content: workModeChooser(true),
            onToggle: () => { if (isGtoModeDialogOpen) setIsGtoModeDialogOpen(false); else void handleTripAction(); },
            onClose: () => setIsGtoModeDialogOpen(false),
            onOpen: () => { void handleTripAction(); },
            // Em pé e deitado o aviso aparece no próprio cartão, no lugar da escolha do modo (1.0.691).
            maintenanceMessage: maintenanceMode
              ? `Modo ${maintenanceMode === "max" ? "automático" : maintenanceMode === "simple" ? "pro" : maintenanceMode} · ${getSimulatorLabel(workSimulator.key)}: o envio de viagens está temporariamente pausado para manutenção. Novas operações não podem ser iniciadas enquanto ela estiver ativa.`
              : undefined,
            onCloseMaintenance: () => setMaintenanceMode(null),
          },
    photo: { onLoad: operationPhoto.onImageLoad, onError: operationPhoto.onImageError, src: displayedVehiclePhoto, busy: vehiclePhotoBusy, canEdit: Boolean(vehicle?.id), error: vehiclePhotoError || undefined, pending: vehiclePhotoPending, identity: operationPhoto.identityKey, missing: vehiclePhotoMissing,
            frames: operationPhoto.frames, onPrepare: operationPhoto.prepare, onApply: operationPhoto.save, onReframe: operationPhoto.reframe,
            inputRef: photoInputRef, onFileSelected: onVehiclePhotoSelected, onPick: () => photoInputRef.current?.click() },
    info: { id: operationInfoId, open: isOperationInfoOpen && operationTab === "info", onOpen: () => { setOperationTab("info"); setOperationInfoScope(currentOperationInfoScope); } },
    results: { open: isOperationInfoOpen && operationTab === "results", onOpen: () => { setOperationTab("results"); setOperationInfoScope(currentOperationInfoScope); } },
    finish: operationReadyForManualFinish ? {
            // "Salvas no aparelho" only while the server still needs those receipts; once it confirmed every delivery, any leftover
            // local attempt is redundant and the operation simply is complete.
            heading: localPendingTrips > 0 && realProgress < Number(contract.totalDeliveries || 0) ? "Entregas salvas no aparelho" : "Entregas concluídas!",
            description: guideWork ? (myJob.operationSyncState === "pending_finish" ? "O servidor confirma após validar as viagens." : myJob.operationSyncState === "finish_rejected" ? "O servidor não confirmou. Veja o aviso." : "O servidor confirma as entregas.")
              : myJob.operationSyncState === "pending_finish" ? "Finalização solicitada. O servidor confirma assim que validar as viagens."
              : myJob.operationSyncState === "finish_rejected" ? "O servidor não confirmou a finalização. Veja a mensagem abaixo." : undefined,
            label: myJob.operationSyncState === "pending_finish" ? "Finalização salva" : isFinishing ? "Salvando…" : "Finalizar Operação",
            disabled: isFinishing || myJob.operationSyncState === "pending_finish", onFinish: handleFinishJob } : null,
    partnership: Boolean(myJob?.partnershipId),
    notice: <PendingProOperationNotice jobId={myJob?.id} driverId={currentUser?.id}
            companyId={activeCompanyId} confirmed={currentOperationProgress}
            serverProgress={Number(myJob?.progress || 0)}
            total={contract?.totalDeliveries || 0}
            visibleHistoryCount={currentOperationTrips.length}
            historyReady={Boolean(isIntegrated ? tripHistoryReadyOverride : driverTripsState.historyReady)} />,
    vehicle: { name: vehicle?.name || "Veículo não informado", trailer: !trailerlessSimulator ? trailer?.name || "Reboque não informado" : "",
            operationName: contract.name, onPaints: () => setPaintDialogOpen(true) },
    progress: { done: realProgress, total: contract.totalDeliveries, remaining: Math.max(0, contract.totalDeliveries - realProgress), percent: progressPercent,
            replayKey: `${progressAnimationKey ?? location.pathname}:${myJob.id}` },
    sync: <OperationSyncNotice job={myJob} />,
    timing: { remaining: timeRemainingText, onStart: () => void handleTripAction(),
            disabled: !isTripRecordableJobStatus(myJob.status, realProgress, contract.totalDeliveries) || operationReadyForManualFinish || isWorkModeChecking || isSimpleAutomationStarting || Boolean(maintenanceMode),
            busy: isWorkModeChecking || isSimpleAutomationStarting },
    status: { online: Boolean(currentUser?.isOnline), suspended: operationalSuspension.active, onChange: updateUserOnlineStatus },
  };
  const renderOperationCard = (split: boolean) => (
        <DriverOperationCard
          {...operationCardProps}
          layout={split ? "split" : "stack"}
          side={split ? (operation, title, proInviteControl) => <LandscapeOperationPanel key={`${activeCompanyId}:${myJob.id}`} variant="icons" blocked={operationalSuspension.active}
            tripCount={currentOperationTrips.length} routes={contractRoutesCard} trips={operationTripHistory} operationTitle={title} proInviteControl={proInviteControl}
            operation={<><div className="nvu-current-op-controls" data-testid="operation-controls-and-card">{operationControls}</div>{operation}</>} /> : undefined}
        />
  );
  const guideCard = guideWork && <DriverGuideCard {...operationCardProps} format={guideFormat} wallet={<DriverRewardsEntry look="guide" />} controls={operationControls}
    onRoutes={contractRoutesCard ? () => setWorkPanel("routes") : undefined}
    paused={workPanel !== null || isOperationInfoOpen || paintDialogOpen || showOperationResultModal} />;
  const controlsAndCard = guideCard || (
      <div className="flex flex-col w-full gap-1.5 sm:gap-2" data-testid="operation-controls-and-card">
        {operationControls}
        {renderOperationCard(false)}
      </div>
  );

  return (
    <div className={cn("space-y-3 sm:space-y-4 w-full max-w-7xl mx-auto pb-4 pt-0", currentOperationPage && "nvu-current-op-page", isIntegrated && !operationCardOnly && !landscapeWorkspace && "nvu-work-portrait", guideWork && "nvu-work-guide")}>
      {!operationCardOnly && <PageBack onBack={() => { if (workDetail) setWorkPanel(null); else setCurrentOpen(false); }} />}
      {operationCardOnly && workDetail && <PageBack onBack={() => setWorkPanel(null)} />}
      {!operationCardOnly && <div className="nvu-current-back" data-testid="current-operation-back">
        <button type="button" className="nvu-page-back" onClick={() => { if (workDetail) setWorkPanel(null); else setCurrentOpen(false); }} aria-label={workDetail ? "Voltar ao trabalho atual" : "Voltar ao painel do motorista"}><ArrowLeft size={18} aria-hidden="true" /></button>
        <h2>Trabalho atual</h2>
        <div className="nvu-work-tools">
          {guideWork && guideFormat === "v" && simulatorControl && <button type="button" className="nvu-work-sim" data-nvu-simulator-trigger="" aria-label={`Simulador: ${simulatorControl.label}`} aria-haspopup="dialog" aria-expanded={simulatorControl.open} onClick={simulatorControl.onOpen}>{simulatorControl.label}<ChevronDown size={15} aria-hidden="true" /></button>}
          <button type="button" title="Fila operacional" aria-label="Ver fila operacional" aria-pressed={workPanel === "queue"} aria-controls={workPanel === "queue" ? "nvu-work-detail" : undefined} onClick={() => setWorkPanel("queue")}><ListOrdered size={19} /></button>
          <button type="button" title={`Viagens da operação · ${operationTripsSummary}`} aria-label={`Ver histórico de viagens da operação atual (${operationTripsSummary})`} aria-pressed={workPanel === "trips"} aria-controls={workPanel === "trips" ? "nvu-work-detail" : undefined} onClick={() => setWorkPanel("trips")}><History size={19} />{tripsWaitingUpload > 0 && <span className="nvu-work-tool-badge" data-testid="trips-waiting-upload" aria-hidden="true">{tripsWaitingUpload}</span>}</button>
        </div>
      </div>}
      {workPanel === "photo" && <ModalPortal label="Foto do veículo obrigatória" onClose={() => setWorkPanel(null)}>
        <div className="fixed inset-0 grid place-items-center bg-black/65 p-3" onClick={e => { if (e.target === e.currentTarget) setWorkPanel(null); }}>
          <section className="nvu-work-dialog nvu-central-palette nvu-viewport-modal-card" data-panel="photo">
            <header><h2>Foto do veículo obrigatória</h2>
              <button type="button" aria-label="Fechar" onClick={() => setWorkPanel(null)}><X size={20}/></button>
            </header>
            <div className="nvu-modal-body">
              <p role="alert">{photoGate === "unavailable" ? "Não foi possível conferir a foto salva. Verifique a conexão ou escolha outra foto." : "Adicione a foto do veículo em Trabalho atual para iniciar os trabalhos."}</p>
              <footer><button type="button" onClick={() => setWorkPanel(null)}>Voltar</button>
                <button type="button" onClick={() => { setWorkPanel(null); photoInputRef.current?.click(); }}>Adicionar foto</button></footer>
            </div>
          </section>
        </div>
      </ModalPortal>}
      {workDetail && guideWork && <div className="nvu-work-scrim" aria-hidden="true" onClick={() => setWorkPanel(null)} />}
      {workDetail && <section id="nvu-work-detail" className={cn("nvu-work-detail nvu-central-palette", guideWork && "is-guide")} aria-labelledby="nvu-work-detail-title" data-testid="work-detail-panel">
        <header className="nvu-work-detail-header">
          <h3 id="nvu-work-detail-title">{workPanel === "queue" ? "Fila operacional" : workPanel === "routes" ? "Rotas do contrato" : "Viagens da operação"}</h3>
          {workPanel === "trips" && <span className="nvu-work-detail-summary" data-testid="operation-trips-summary">{operationTripsSummary}</span>}
          {workPanel === "queue" && <div ref={setWorkQueueTools} className="nvu-work-detail-tools" />}
          {(operationCardOnly || guideWork) && <button type="button" className="nvu-work-detail-close" aria-label="Fechar" onClick={() => setWorkPanel(null)}><X size={18} aria-hidden="true" /></button>}
        </header>
        {workPanel === "routes" ? contractRoutesCard : workPanel === "trips" ? operationTripHistory : <>
          {hasAutomaticQueues
            ? <AutomaticDriverQueue variant="tab" blocked={operationalSuspension.active} toolsSlot={workQueueTools} initialShowAll />
            : <p className="nvu-work-detail-empty">{automatic?.loading ? "Carregando fila…" : automatic?.error ? "Não foi possível carregar a fila." : "Nenhuma operação automática na fila."}</p>}
          {pendingDriverJobs.length > 0 && <DriverAssignedQueue jobs={pendingDriverJobs} contracts={contracts}
            companyName={currentCompany?.companyName || currentCompany?.name} suspended={operationalSuspension.active}
            trailers={trailers} vehicles={vehicles} trailerless={trailerlessSimulator} startingJobId={startingJobId}
            onStart={() => toast.error("Finalize o trabalho atual antes de iniciar outro.")} />}
          <section className="nvu-idle-history-view" aria-label="Resultados das operações concluídas" data-testid="work-completed-results">
            <h3>Operações concluídas · resultados</h3>
            <PreviousWorkRows key={`work-results:${resultScope}`} jobs={completedJobs} contracts={contracts} trips={historicoTrips}
              driverId={String(currentUser?.id || "")} historyReady={Boolean(isIntegrated ? tripHistoryReadyOverride : driverTripsState.historyReady)}
              onReview={reviewPreviousWork} />
          </section>
        </>}
      </section>}
        {paintDialogOpen && createPortal(
        <div className="fixed inset-0 z-[200] flex items-end sm:items-center justify-center bg-black/70 p-3" onClick={() => setPaintDialogOpen(false)}><BackClose onClose={() => setPaintDialogOpen(false)} />
          <section role="dialog" aria-modal="true" aria-label="Pinturas disponíveis" className="w-full max-w-md max-h-[85dvh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-nvu-line bg-white dark:bg-nvu-surface p-5 text-slate-900 dark:text-white shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4"><h3 className="font-semibold text-lg text-slate-900 dark:text-white">Pinturas disponíveis</h3><button className="text-slate-600 dark:text-nvu-text" aria-label="Fechar" onClick={() => setPaintDialogOpen(false)}><X size={20}/></button></div>
            {([{ label: "Veículo", name: vehicle?.name, value: vehicle?.paintCode }, ...(!trailerlessSimulator ? [{ label: "Reboque", name: trailer?.name, value: trailer?.paintCode }] : [])]).map((item, index) => {
              const value = String(item.value || "").trim();
              const isLink = /^https:\/\//i.test(value);
              return <div key={index} className="mb-3 rounded-xl border border-slate-200 dark:border-nvu-line bg-slate-50 dark:bg-transparent p-3">
                <p className="text-xs text-slate-500 dark:text-nvu-muted">{item.label}</p><p className="font-semibold text-sm break-words">{item.name || "Não informado"}</p>
                {value ? <><p className="mt-2 text-xs text-slate-600 dark:text-nvu-muted break-all">{value}</p><button className="mt-3 rounded-lg bg-slate-200 dark:bg-nvu-strip text-slate-900 dark:text-white px-3 py-2 text-sm" onClick={() => { if (isLink) window.open(value, "_blank", "noopener,noreferrer"); else handleCopyPaintCode(value); }}>{isLink ? "Abrir link da pintura" : "Copiar código da pintura"}</button></> : <p className="mt-2 text-xs text-slate-500 dark:text-nvu-muted">Nenhuma pintura disponibilizada.</p>}
              </div>;
            })}
          </section>
        </div>, document.body
      )}
      {isOperationInfoOpen && myJob && <OperationDesk key={`${currentOperationInfoScope}:${operationTab}`} jobId={String(myJob.id)} own start={operationTab} now={now.getTime()}
        sheetId={operationInfoId} history={{ trips: historicoTrips as any[], loading: tripHistoryLoading }} onClose={() => setOperationInfoScope(null)} />}
      <div className="nvu-current-work-body" hidden={workDetail && !guideWork} inert={workDetail}>
      {currentOperationPage ? renderOperationCard(true) : (
        <>
          {controlsAndCard}
      {/* 1.0.699: a Fila operacional e as Viagens da operação abrem pelos ícones do topo do Trabalho atual;
          os cartões recolhíveis que repetiam as duas abaixo do cartão saíram. */}
      <RetainedPanel active={!operationCardOnly} className="space-y-3 sm:space-y-4">
      {/* Contract Routes (Detailed Mode) */}
      {!guideWork && contractRoutesCard}
      </RetainedPanel>
        </>
      )}

      </div>

      {isContractModalOpen && (
        <ModalPortal label="Detalhes do contrato" onClose={() => setIsContractModalOpen(false)} busy={false}><div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 min-h-[100dvh]">
          <div className="nvu-viewport-modal-card flex flex-col bg-white dark:bg-nvu-surface rounded-2xl w-full max-w-lg shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="px-6 py-4 flex items-center justify-between border-b border-gray-100 dark:border-nvu-line">
              <h3 className="text-xl font-bold text-gray-900 dark:text-nvu-text">
                Detalhes do Contrato
              </h3>
              <button
                onClick={() => setIsContractModalOpen(false)}
                className="p-2 text-gray-400 hover:text-gray-600 dark:text-nvu-text-soft dark:hover:text-nvu-muted hover:bg-gray-100 dark:bg-nvu-strip dark:hover:bg-nvu-strip/50 rounded-full transition-colors"
                title="Fechar"
              >
                <X size={20} />
              </button>
            </div>

            <div className="nvu-modal-body p-6 overflow-y-auto max-h-[70vh] space-y-6">
              <div>
                <p className="text-sm font-medium text-gray-500 dark:text-nvu-muted mb-1">
                  Nome do Contrato
                </p>
                <p className="text-base font-semibold text-gray-900 dark:text-nvu-text">
                  {contract.name}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-sm font-medium text-gray-500 dark:text-nvu-muted mb-1">
                    ID do Contrato
                  </p>
                  <p className="text-sm font-semibold text-gray-900 dark:text-nvu-text truncate">
                    {contract.id}
                  </p>
                </div>
                <div>
                  <p className="text-sm font-medium text-gray-500 dark:text-nvu-muted mb-1">
                    Prazo Restante
                  </p>
                  <p className="text-sm font-semibold text-gray-900 dark:text-nvu-text">
                    {daysLeft} dias
                  </p>
                </div>
                <div>
                  <p className="text-sm font-medium text-gray-500 dark:text-nvu-muted mb-1">
                    Total de Entregas
                  </p>
                  <p className="text-sm font-semibold text-gray-900 dark:text-nvu-text">
                    {contract.totalDeliveries}
                  </p>
                </div>
                <div>
                  <p className="text-sm font-medium text-gray-500 dark:text-nvu-muted mb-1">
                    Status
                  </p>
                  <p
                    className={cn(
                      "text-sm font-semibold",
                      isActive
                        ? diffMs < 0
                          ? "text-red-600 dark:text-red-400"
                          : "text-blue-600 dark:text-blue-400"
                        : "text-yellow-600 dark:text-yellow-400",
                    )}
                  >
                    {isAwaitingCompletion
                      ? "Aguardando Finalização"
                      : isActive
                        ? diffMs < 0
                          ? "Atrasado"
                          : "Em andamento"
                        : "Pendente"}
                  </p>
                </div>
              </div>

              <div>
                <p className="text-sm font-medium text-gray-500 dark:text-nvu-muted mb-2">
                  Simulador
                </p>
                <div className="bg-gray-50 dark:bg-nvu-surface p-3 rounded-lg border border-gray-100 dark:border-nvu-line">
                  <p className="font-medium text-gray-900 dark:text-nvu-text">
                    {contract.simulator}
                  </p>
                </div>
              </div>
            </div>

            <div className="bg-gray-50 dark:bg-nvu-surface px-6 py-4 flex justify-end border-t border-gray-100 dark:border-nvu-line">
              <Button onClick={() => setIsContractModalOpen(false)}>
                Fechar
              </Button>
            </div>
          </div>
        </div></ModalPortal>
      )}

      {/* Snackbar for Copied Paint Code */}
      {copiedCode && (
        <div className="fixed bottom-4 sm:bottom-8 left-1/2 -translate-x-1/2 z-50 animate-in fade-in slide-in-from-bottom-5">
          <div className="bg-gray-900 text-white px-4 py-3 rounded-xl shadow-lg dark:shadow-none font-medium text-sm flex items-center gap-2">
            <CheckCircle size={16} className="text-green-400" />
            {copiedCode}
          </div>
        </div>
      )}
    </div>
  );
}

const DashboardBody = React.memo(DashboardComponent);

export default function Dashboard(props: {
  isIntegrated?: boolean;
  operationCardOnly?: boolean;
  tripHistoryOverride?: any[];
  tripHistoryLoadingOverride?: boolean;
  tripHistoryReadyOverride?: boolean;
  progressAnimationKey?: string;
  vehiclePhotoOverride?: VehiclePhotoController;
  /** Troca de simulador no topo do Trabalho atual em pé (a capa, que a mostrava, dá lugar à cena). */
  simulatorControl?: { label: string; open: boolean; onOpen: () => void };
}) {
  const [result, setResult] = useState<React.ReactNode>(null);
  return (
    <ErrorBoundary>
      <DashboardBody {...props} onResult={setResult} />
      {result}
    </ErrorBoundary>
  );
}
