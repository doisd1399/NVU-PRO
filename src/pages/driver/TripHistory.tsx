import { CachedImage } from "../../components/common/CachedImage";
import { ModalPortal } from "../../components/ui/ModalPortal";
import "../../components/common/TripHistoryCard.css";
import { ModalSelect } from "../../components/ui/ModalSelect";
import React, { memo, useState, useEffect } from "react";
import { TripSendStatus } from "../../components/driver/TripSendStatus";
import { useLocalTripHistory } from "../../hooks/useLocalTripHistory";
import { useLocalTripReceipt } from "../../hooks/useLocalTripReceipt";
import { mergePendingHistoryTrips, isPendingHistoryTrip } from "../../lib/pendingHistoryTrips";
import { isDefinitelyOffline } from "../../lib/connectivity";
import { driverDateLabel, driverDayKey, driverMonthOptions, driverMonthRange } from "../../lib/driverWorkspace";
import { useLocation, useNavigate } from "react-router-dom";
import { GestaoThemeMarker, useGestaoPortrait, gxRoot } from "../../components/common/GestaoThemeMarker";
import { CompanyOperationHistory } from "../../components/admin/CompanyOperationHistory";
import "../../styles/GestaoPortrait.css";
import { WorkspaceProfileCover } from "../../components/common/WorkspaceProfileCover";
import { useHorizontalLayout } from "../../hooks/useLandscapeWorkspace";
import { handleSafeRouteBack } from "../../lib/safeBackNavigation";
import { PhotoProvider, PhotoView } from 'react-photo-view';
import 'react-photo-view/dist/react-photo-view.css';
import {
  ArrowLeft,
  Filter,
  Settings2,
  Eye,
  Truck,
  Package,
  FileText,
  File,
  X,
  Pencil,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  MoreVertical,
  Building2,
  User,
  Gamepad2,
  MapPin,
  ArrowRight,
  DollarSign,
  Route,
  ChevronUp,
  ChevronDown,
  ChevronsUpDown,
  ChevronsDownUp,
  ShieldAlert,
  Check,
  RefreshCw,
} from "lucide-react";

import { cn } from "../../lib/utils";
import { isSimpleAutomationNativeAvailable, SimpleAutomation, type SimpleAutomationNativeStatus } from "../../lib/simpleAutomationNative";
import { StableImage } from "../../components/common/StableImage";
import { ProPendingAuthButton } from "../../components/ProPendingAuthButton";
import { ProPendingRetryButton } from "../../components/ProPendingRetryButton";
import { ProAttemptDiagnosticDetails, copySafeDiagnosticToClipboard } from "../../components/ProAttemptDiagnosticDetails";
import { buildSafeProAttemptDiagnostic } from "../../lib/proAttemptDiagnostic";
import { presentProPendingTrip, canShowProPendingRetry } from "../../lib/proPendingPresentation";
import { resolveAuthenticatedDriverAliases, type NativeProQueueDiagnosticEntry } from "../../lib/localTripSyncDiagnostic";
import { doc } from "firebase/firestore";
import { toast } from "sonner";
import { db } from "../../lib/firebase";
import {
  removeTripHistoryOptimistically,
  updateTripHistoryOptimistically,
  useTripHistory,
} from "../../hooks/useTripHistory";
import { canonicalTripMigrationService } from "../../application/trip/CanonicalTripMigrationService";
import { canonicalTripCommandService } from "../../application/trip/CanonicalTripCommandService";
import { canonicalTripOperationService } from "../../application/trip/CanonicalTripOperationService";
import { SyncManager } from "../../services/syncManager";
import {
  applyDriverSuspension,
  deleteTripWithModeration,
} from "../../services/tripModerationService";
import {
  DRIVER_SUSPENSION_DURATION_OPTIONS,
  DRIVER_SUSPENSION_REASON_OPTIONS,
  TRIP_DELETION_REASON_OPTIONS,
  type DriverSuspensionDurationHours,
} from "../../lib/driverSuspension";
import { useOperationalStore, useSessionStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { onAuthTeardown } from "../../lib/authLifecycle";
import { withOperationVehicle } from "../../lib/operationVehicle";
import { normalizeTrip, parseTripValue, type NormalizedTrip, type TripCurrencyStatus } from "../../lib/tripNormalizer";
import { applySimulatorCurrencyContext } from "../../lib/metricsEngine";
import { formatHistoryMoney, formatTripHistoryMoney } from "../../lib/tripMoneyPresentation";
import { HistoryReadCoverageNotice } from "../../components/common/HistoryReadCoverageNotice";
import { FailedHistoryRegistrationRecovery } from "../../components/common/FailedHistoryRegistrationRecovery";
import { HistoryMoneySummary } from "../../components/common/HistoryMoneySummary";
import { OperationResultModal } from "../../components/OperationResultModal";
import { buildOperationInProgressSummary } from "../../lib/operationInProgressSummary";
import { isRunningJobStatus } from "../../lib/jobStatus";
import { summarizeTripMoney } from "../../lib/tripMoneySummary";
import {
  getCanonicalTripCompanyId,
  getCanonicalTripDriverId,
  getCanonicalTripDriverName,
} from "../../lib/tripIdentity";
import { buildTripNumberMap, buildTripOperationCounterMap } from "../../lib/tripSequence";
import {
  formatTripDistance,
  parseTripDistance,
  readTripDistance,
  requiresTripDistance,
  resolveTripSimulatorCode,
} from "../../lib/tripDistance";
import {
  filterAndSortTripHistory,
  getTripDisplayDate,
  summarizeTripHistory,
  getTripFinishedAtMs,
  findPreviousTripFinish,
  formatFinishInterval,
  historyPeriodWindow,
  isWithinHistoryPeriod,
} from "../../lib/tripHistoryEngine";
import { operationJobTimestamp } from "../../lib/operationResultSummary";
import { isTrailerlessSimulator } from "../../lib/resolveSimulator";
import { resolveTripTrailerName } from "../../lib/tripTrailer";
import { resolveProSimulatorCode } from "../../services/pro-universal/proUniversalContracts";
import { displayTripSimulatorName } from "../../lib/tripSimulatorLabel";
import { emitHistoryScopeDiagnostic } from "../../lib/historyScopeDiagnostic";
import { hasActionableProTimingReview, actionableProTimingFlags } from "../../lib/proTimingReview";


import {
  isTripReceiptExpired,
  shouldLoadTripReceipt,
  TRIP_RECEIPT_RETENTION_DAYS,
} from "../../lib/tripReceiptRetention";

export interface TripRecord {
  id: string;
  empresaId: string;
  empresaNome: string;
  motoristaId: string;
  motoristaNome: string;

  contratoId: string;
  contratoNumero: string;
  contratoDescricao?: string;

  veiculoId: string;
  veiculoNome: string;
  veiculoPlaca?: string;

  reboqueId: string;
  reboqueNome: string;

  simuladorNome?: string;
  simulatorId?: string;
  simulatorName?: string;
  distanciaPercorrida?: number;

  origem: string;
  destino: string;
  [key: string]: any;
  valor: number;
  comprovanteUrl: string;
  comprovanteTituloOriginal?: string;
  comprovanteNomeOriginal?: string;
  receiptOriginalName?: string;
  status: string;
  criadoPor: string;
  dataLancamento: any;
  createdAt: any;
  completedAt?: any;
  dataFechamento?: any;
  date?: any;
}

const getTripReceiptOriginalTitle = (trip: TripRecord | null | undefined) => {
  if (!trip) return "";

  const candidates = [
    trip.comprovanteTituloOriginal,
    trip.comprovanteNomeOriginal,
    trip.receiptOriginalName,
    (trip as any).comprovanteOriginalName,
    (trip as any).receiptFileName,
    (trip as any).receiptTitle,
    (trip as any).imageOriginalName,
    (trip as any).imageTitle,
    (trip as any).originalFileName,
    (trip as any).originalImageTitle,
  ];

  for (const candidate of candidates) {
    const text = String(candidate ?? "").trim();
    if (text) return text;
  }

  return "";
};


// --- Trip receipt image cache & progressive preloading ---
//
// A separate, bounded cache is used for trip receipts instead of sharing the
// avatar cache. This keeps a large history from evicting ranking/profile
// images, while keeping decoded receipts alive for back/next navigation.
// 1.0.716: um formatador por formato (toLocale*String cria um a cada chamada: centenas por lista). Mesmo texto.
const LOCAL_DATE_OPTIONS: Intl.DateTimeFormatOptions = { day: "2-digit", month: "short", year: "numeric" };
const LOCAL_TIME_OPTIONS: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit" };
const localDateFormat = new Intl.DateTimeFormat("pt-BR", LOCAL_DATE_OPTIONS);
const localTimeFormat = new Intl.DateTimeFormat("pt-BR", LOCAL_TIME_OPTIONS);
const formatLocalDate = (date: Date) => Number.isFinite(date.getTime()) ? localDateFormat.format(date) : date.toLocaleDateString("pt-BR", LOCAL_DATE_OPTIONS);
const formatLocalTime = (date: Date) => Number.isFinite(date.getTime()) ? localTimeFormat.format(date) : date.toLocaleTimeString("pt-BR", LOCAL_TIME_OPTIONS);

const MAX_COMPROVANTE_CACHE = 180;
const TRIP_IMAGE_BATCH_SIZE = 15;
const TRIP_IMAGE_CONCURRENCY = 3;
const imageCacheMap = new Map<
  string,
  { image: HTMLImageElement; promise: Promise<string>; ready: boolean }
>();

// A WebView can keep the module alive across logout/login. Clear receipt
// bitmaps at the auth boundary so one account can never reuse another
// account's historical evidence.
let tripImageTeardownAttached = false;
if (typeof window !== "undefined" && !tripImageTeardownAttached) {
  tripImageTeardownAttached = true;
  onAuthTeardown(() => {
    imageCacheMap.clear();
  });
}

const touchComprovante = (
  url: string,
  entry: { image: HTMLImageElement; promise: Promise<string>; ready: boolean },
) => {
  imageCacheMap.delete(url);
  imageCacheMap.set(url, entry);
};

const getCachedComprovante = (url: string) => {
  const entry = imageCacheMap.get(url);
  if (!entry) return undefined;

  if (
    !entry.ready &&
    entry.image.complete &&
    entry.image.naturalWidth > 0
  ) {
    entry.ready = true;
  }

  touchComprovante(url, entry);
  return entry.ready ? url : undefined;
};

const evictComprovantes = () => {
  if (imageCacheMap.size <= MAX_COMPROVANTE_CACHE) return;
  for (const [url, entry] of imageCacheMap) {
    // Never evict an in-flight receipt: a later navigation can reuse it.
    if (!entry.ready) continue;
    imageCacheMap.delete(url);
    if (imageCacheMap.size <= MAX_COMPROVANTE_CACHE) break;
  }
};

const decodeComprovante = (image: HTMLImageElement) =>
  new Promise<void>((resolve) => {
    if (typeof image.decode !== "function") {
      resolve();
      return;
    }

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      resolve();
    };
    const timeoutId = window.setTimeout(finish, 350);

    try {
      Promise.resolve(image.decode()).then(finish).catch(finish);
    } catch {
      finish();
    }
  });

export const preloadComprovante = (url: string): Promise<string> => {
  const normalizedUrl = String(url || "").trim();
  if (!normalizedUrl || typeof window === "undefined") {
    return Promise.resolve(normalizedUrl);
  }

  const cachedUrl = getCachedComprovante(normalizedUrl);
  if (cachedUrl) return Promise.resolve(cachedUrl);

  const existingEntry = imageCacheMap.get(normalizedUrl);
  if (existingEntry) return existingEntry.promise;

  const image = new Image();
  image.decoding = "async";
  image.loading = "eager";
  (image as HTMLImageElement & { fetchPriority?: string }).fetchPriority =
    "high";

  const entry = {
    image,
    ready: false,
    promise: Promise.resolve(normalizedUrl),
  };

  entry.promise = new Promise<string>((resolve) => {
    let settled = false;
    const finish = async (loaded: boolean) => {
      if (settled) return;
      settled = true;

      if (loaded) {
        await decodeComprovante(image);
        entry.ready = true;
        touchComprovante(normalizedUrl, entry);
        evictComprovantes();
      } else if (imageCacheMap.get(normalizedUrl) === entry) {
        // A transient failure must remain retryable on a later visit.
        imageCacheMap.delete(normalizedUrl);
      }

      resolve(normalizedUrl);
    };

    image.onload = () => void finish(true);
    image.onerror = () => void finish(false);
    image.src = normalizedUrl;
  });

  imageCacheMap.set(normalizedUrl, entry);
  evictComprovantes();
  return entry.promise;
};

const preloadComprovanteBatch = async (urls: string[]) => {
  const uniqueUrls = Array.from(
    new Set(urls.map((url) => String(url || "").trim()).filter(Boolean)),
  );
  if (uniqueUrls.length === 0) return;

  let cursor = 0;
  const worker = async () => {
    while (cursor < uniqueUrls.length) {
      const url = uniqueUrls[cursor++];
      await preloadComprovante(url);
    }
  };

  const workerCount = Math.min(TRIP_IMAGE_CONCURRENCY, uniqueUrls.length);
  await Promise.all(
    Array.from({ length: workerCount }, () => worker()),
  );
};

const CachedImageViewer = React.memo(
  ({ url, alt, className }: { url: string; alt?: string; className?: string }) => {
    const normalizedUrl = String(url || "").trim();
    const cachedInitialUrl = getCachedComprovante(normalizedUrl);
    const [displayUrl, setDisplayUrl] = useState<string>(
      cachedInitialUrl || "",
    );

    useEffect(() => {
      let active = true;
      const cachedUrl = getCachedComprovante(normalizedUrl);

      // Clear the previous receipt immediately. Keeping the old src while the
      // next trip is loading was the source of the visible image flash.
      setDisplayUrl(cachedUrl || "");

      if (!normalizedUrl) return () => {
        active = false;
      };

      void preloadComprovante(normalizedUrl).then((readyUrl) => {
        if (active && readyUrl) setDisplayUrl(readyUrl);
      });

      return () => {
        active = false;
      };
    }, [normalizedUrl]);

    if (!displayUrl) {
      return (
        <div
          aria-busy="true"
          className={cn(
            "w-full min-h-[180px] bg-gray-100/70 dark:bg-nvu-surface/50 animate-pulse",
            className,
          )}
        />
      );
    }

    return (
      <PhotoProvider>
        <PhotoView src={displayUrl}>
          <CachedImage
            src={displayUrl}
            alt={alt || "Comprovante"}
            loading="eager"
            decoding="async"
            fetchPriority="high"
            className={className}
          />
        </PhotoView>
      </PhotoProvider>
    );
  },
);
// -----------------------------------------


const DateRangeCalendar = ({
  startDate,
  endDate,
  onChange,
}: {
  startDate: Date | null;
  endDate: Date | null;
  onChange: (start: Date | null, end: Date | null) => void;
}) => {
  const [currentMonth, setCurrentMonth] = useState(startDate || new Date());

  const daysInMonth = new Date(
    currentMonth.getFullYear(),
    currentMonth.getMonth() + 1,
    0,
  ).getDate();
  const firstDayOfMonth = new Date(
    currentMonth.getFullYear(),
    currentMonth.getMonth(),
    1,
  ).getDay();

  const handleDateClick = (day: number) => {
    const clickedDate = new Date(
      currentMonth.getFullYear(),
      currentMonth.getMonth(),
      day,
    );
    clickedDate.setHours(12, 0, 0, 0); // avoid timezone bugs

    if (!startDate || (startDate && endDate) || clickedDate < startDate) {
      onChange(clickedDate, null);
    } else {
      onChange(startDate, clickedDate);
    }
  };

  const prevMonth = (e: any) => {
    e.preventDefault();
    setCurrentMonth(
      new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1),
    );
  };
  const nextMonth = (e: any) => {
    e.preventDefault();
    setCurrentMonth(
      new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1),
    );
  };

  const days = [];
  for (let i = 0; i < firstDayOfMonth; i++) {
    days.push(<div key={`empty-${i}`} className="w-8 h-8 md:w-9 md:h-9" />);
  }

  for (let i = 1; i <= daysInMonth; i++) {
    const date = new Date(
      currentMonth.getFullYear(),
      currentMonth.getMonth(),
      i,
    );
    date.setHours(12, 0, 0, 0);
    const dateMs = date.getTime();

    let startMs = null;
    if (startDate) {
      const startClone = new Date(startDate);
      startClone.setHours(12, 0, 0, 0);
      startMs = startClone.getTime();
    }

    let endMs = null;
    if (endDate) {
      const endClone = new Date(endDate);
      endClone.setHours(12, 0, 0, 0);
      endMs = endClone.getTime();
    }

    const isSelected = startMs === dateMs || endMs === dateMs;
    const isInRange = startMs && endMs && dateMs > startMs && dateMs < endMs;

    let roundedClass = "";
    if (isSelected && !endDate) roundedClass = "rounded-full";
    else if (startMs === dateMs && endMs) roundedClass = "rounded-l-full";
    else if (endMs === dateMs) roundedClass = "rounded-r-full";

    days.push(
      <button
        type="button"
        key={`day-${i}`}
        onClick={() => handleDateClick(i)}
        className={cn(
          "w-8 h-8 md:w-9 md:h-9 text-sm flex items-center justify-center transition-colors relative",
          isInRange ? "bg-blue-50 dark:bg-blue-900/30" : "",
          roundedClass,
          isSelected
            ? "bg-blue-600 text-white font-semibold shadow-sm z-10"
            : "text-gray-700 dark:text-nvu-text-soft hover:bg-gray-100 dark:hover:bg-nvu-surface rounded-full",
        )}
      >
        {i}
      </button>,
    );
  }

  const monthNames = [
    "Janeiro",
    "Fevereiro",
    "Março",
    "Abril",
    "Maio",
    "Junho",
    "Julho",
    "Agosto",
    "Setembro",
    "Outubro",
    "Novembro",
    "Dezembro",
  ];

  return (
    <div className="bg-white dark:bg-nvu-surface border border-gray-200 dark:border-nvu-line rounded-xl p-3 shadow-sm w-full select-none">
      <div className="flex justify-between items-center mb-4">
        <button
          type="button"
          onClick={prevMonth}
          className="p-1 rounded-full hover:bg-gray-100 dark:hover:bg-nvu-surface text-gray-500 transition-colors hidden sm:block"
        >
          <ChevronLeft size={18} />
        </button>
        <button
          type="button"
          onClick={prevMonth}
          className="p-2 rounded-full hover:bg-gray-100 dark:hover:bg-nvu-surface text-gray-500 transition-colors sm:hidden"
        >
          <ChevronLeft size={22} />
        </button>
        <span className="font-semibold text-sm text-gray-900 dark:text-white capitalize">
          {monthNames[currentMonth.getMonth()]} {currentMonth.getFullYear()}
        </span>
        <button
          type="button"
          onClick={nextMonth}
          className="p-1 rounded-full hover:bg-gray-100 dark:hover:bg-nvu-surface text-gray-500 transition-colors hidden sm:block"
        >
          <ChevronRight size={18} />
        </button>
        <button
          type="button"
          onClick={nextMonth}
          className="p-2 rounded-full hover:bg-gray-100 dark:hover:bg-nvu-surface text-gray-500 transition-colors sm:hidden"
        >
          <ChevronRight size={22} />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-y-1 mb-2 place-items-center">
        {["D", "S", "T", "Q", "Q", "S", "S"].map((d, i) => (
          <div
            key={`dow-${i}`}
            className="text-center font-medium text-[11px] text-gray-400 w-8 md:w-9"
          >
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-1 place-items-center">{days}</div>
    </div>
  );
};

const TripListItem = React.memo(({
  trip,
  comp,
  isExpanded,
  toggleExpand,
  setSelectedTrip,
  setEditingTrip,
  setDeletingTrip,
  setSuspendingTrip,
  canEdit,
  canDelete,
  canSuspend,
  formatCurrency,
  formatDate,
  formatTime,
  tripNumber,
  operationCounterLabel,
  distanceKm,
  showTrailer,
  trailerName,
  showSendStatus = false,
}: {
  trip: TripRecord;
  comp: any;
  isExpanded: boolean;
  toggleExpand: (id: string) => void;
  setSelectedTrip: (t: TripRecord) => void;
  setEditingTrip: (t: TripRecord) => void;
  setDeletingTrip: (t: TripRecord) => void;
  setSuspendingTrip: (t: TripRecord) => void;
  canEdit: boolean;
  canDelete: boolean;
  canSuspend: boolean;
  formatCurrency: (v: number | null, currency?: string, status?: TripCurrencyStatus) => string;
  formatDate: (d: any) => string;
  formatTime: (d: any) => string;
  tripNumber?: number;
  operationCounterLabel?: string;
  distanceKm?: number;
  showTrailer: boolean;
  trailerName: string;
  /** Atividade do motorista: mostra também "Enviada" nas viagens confirmadas, como a lista antiga fazia. */
  showSendStatus?: boolean;
}) => {
  const getCompanyColor = (name: string) => {
    const colors = [
      "bg-green-500",
      "bg-blue-500",
      "bg-purple-500",
      "bg-orange-500",
      "bg-pink-500",
    ];
    let hash = 0;
    for (let i = 0; i < name.length; i++)
      hash = name.charCodeAt(i) + ((hash << 5) - hash);
    return colors[Math.abs(hash) % colors.length];
  };

  const getInitials = (name: string) => {
    if (!name) return "E";
    const parts = name.trim().split(" ");
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  };

  return (
    <div
      onClick={() => toggleExpand(trip.id)}
      className={cn(
        "nvu-trip-card nvu-content-auto group relative bg-white dark:bg-nvu-surface p-2 sm:p-2.5 rounded-xl border border-gray-100 dark:border-nvu-line shadow-[0_1px_8px_-4px_rgba(0,0,0,0.05)] flex flex-col cursor-pointer transition-[border-color,box-shadow,background-color] hover:border-gray-200 dark:hover:border-nvu-line w-full"
      )}
    >
      {isPendingHistoryTrip(trip) && <div className="mb-1.5"><TripSendStatus trip={trip} /></div>}
      {!isPendingHistoryTrip(trip) && Boolean((trip as any).offlineSyncStatus && (trip as any).offlineSyncStatus !== "validated" && !(trip as any).serverValidatedAt && (trip as any).syncStatus !== "SERVER_CONFIRMED") && (
        <div className={cn(
          "mb-2 flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[10px] font-semibold",
          (trip as any).offlineSyncStatus === "validation_failed"
            ? "border-red-200 bg-red-50 text-red-800 dark:border-red-800/50 dark:bg-red-500/10 dark:text-red-300"
            : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/50 dark:bg-amber-500/10 dark:text-amber-300",
        )}>
          <span>
            {(trip as any).offlineSyncStatus === "uploading" && "Enviando comprovante e viagem"}
            {(trip as any).offlineSyncStatus === "awaiting_connection" && "Aguardando conexão para validar"}
            {(trip as any).offlineSyncStatus === "pending_sync" && "Aguardando sincronização"}
            {(trip as any).offlineSyncStatus === "syncing" && "Sincronizando viagem"}
            {(trip as any).offlineSyncStatus === "server_received" && "Recebida pelo servidor; aguardando validação"}
            {(trip as any).offlineSyncStatus === "validation_pending" && "Aguardando confirmação definitiva do servidor"}
            {(trip as any).offlineSyncStatus === "validation_failed" && "Falha na validação; viagem e comprovante preservados"}
            {!["uploading", "awaiting_connection", "pending_sync", "syncing", "auth_required", "server_received", "validation_pending", "validation_failed"].includes((trip as any).offlineSyncStatus) && "Pendente de sincronização e validação"}
            {(trip as any).offlineSyncStatus === "auth_required" && "Confirme sua conta para enviar a viagem"}
          </span>
          {(trip as any).offlineSyncStatus === "validation_failed" && (
            <span className="shrink-0 rounded-md border border-red-300 px-2 py-1 dark:border-red-700">Envio bloqueado; veja o diagnóstico</span>
          )}
        </div>
      )}
      {/* Top Bar */}
      <div className="nvu-trip-card-top flex items-center justify-between pb-1.5">
        <div className="nvu-trip-card-company flex items-center gap-2 min-w-0">
          {comp?.logoUrl ? (
            <StableImage
              src={comp.logoUrl}
              alt={trip.empresaNome || "Empresa"}
              loading="lazy"
              decoding="async"
              wrapperClassName="w-7 h-7 rounded-lg shrink-0"
              className="object-cover"
              fallback={
                <span
                  className={cn(
                    "h-full w-full flex items-center justify-center text-white text-[11px] font-bold tracking-wide",
                    getCompanyColor(trip.empresaNome || "Empresa"),
                  )}
                >
                  {getInitials(trip.empresaNome || "Empresa")}
                </span>
              }
            />
          ) : (
            <div
              className={cn(
                "w-7 h-7 rounded-lg flex items-center justify-center text-white shrink-0 text-[11px] font-bold tracking-wide",
                getCompanyColor(trip.empresaNome || "Empresa"),
              )}
            >
              {getInitials(trip.empresaNome || "Empresa")}
            </div>
          )}
          <div className="flex flex-col min-w-0">
            <span className="text-[13px] font-bold text-gray-900 dark:text-white leading-tight break-words whitespace-normal line-clamp-2">
              {trip.empresaNome}
            </span>
            <span className="text-[10px] font-medium text-gray-500 dark:text-nvu-muted mt-0.5 truncate">
              Contrato #
              {trip.contratoNumero ||
                trip.contratoId?.substring(0, 4) ||
                "-"}
            </span>
          </div>
        </div>
        <div className="nvu-trip-card-date flex items-center justify-end shrink-0 ml-2">
          <CalendarIcon
            size={10}
            className="text-gray-400 shrink-0"
          />
          <span className="text-[10px] font-normal text-gray-500 dark:text-nvu-muted ml-1 whitespace-nowrap">
            {formatDate(trip.metricDate)} &bull;{" "}
            {formatTime(trip.metricDate)}
          </span>
        </div>
      </div>

      {canSuspend && hasActionableProTimingReview(trip.proTimingAudit) && <div className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold px-1 pb-1">⚠ Revisão temporal PRO — consulte os detalhes (não comprova fraude)</div>}
      <div className="nvu-trip-card-rule w-full h-px bg-gray-50 dark:bg-nvu-line" />

      {/* Middle Grid Row 1 */}
      <div className="nvu-trip-card-meta grid grid-cols-2 py-1 sm:py-1.5 relative">
        <div className="nvu-trip-card-driver flex items-center gap-2 pr-2 min-w-0">
          <User
            size={12}
            className="text-gray-500 dark:text-nvu-muted shrink-0"
          />
          <div className="flex flex-col min-w-0">
            <span className="text-[9px] text-gray-400 font-medium leading-tight mb-[1px]">
              Motorista
            </span>
            <span className="text-[11px] font-medium text-gray-800 dark:text-nvu-text truncate">
              {trip.motoristaNome}
            </span>
          </div>
        </div>

        {/* Vertical Divider */}
        <div className="nvu-trip-card-divider absolute left-[50%] top-1.5 bottom-1.5 w-px bg-gray-50 dark:bg-nvu-line" />

        <div className="nvu-trip-card-sim flex items-center justify-between pl-3 min-w-0 w-full">
          <div className="flex items-center gap-2 min-w-0">
          <Gamepad2
            size={12}
            className="text-gray-500 dark:text-nvu-muted shrink-0"
          />
          <div className="flex flex-col min-w-0">
            <span className="text-[9px] text-gray-400 font-medium leading-tight mb-[1px]">
              Simulador
            </span>
            <span className="text-[11px] font-medium text-gray-800 dark:text-nvu-text truncate">
              {displayTripSimulatorName(trip as Record<string, any>)}
            </span>
          </div>
        </div>
          {tripNumber !== undefined && (
            <div className="nvu-trip-card-number flex flex-col items-center justify-center shrink-0 ml-1">
              <div className="flex items-center justify-center min-w-8 h-6 px-1 rounded bg-gray-100 dark:bg-nvu-surface/80 text-[11px] font-bold text-gray-700 dark:text-nvu-text-soft" aria-label={`Ordem ${tripNumber} no histórico do escopo`} title="Ordem cronológica no histórico do escopo">
                {tripNumber.toString()}
              </div>
            </div>
          )}
        </div>
      </div>

      {isExpanded && (
        <div className="nvu-trip-card-more flex flex-col animate-in fade-in slide-in-from-top-1 duration-200">
          <div className="w-full h-px bg-gray-50 dark:bg-nvu-line" />

          {/* Middle Grid Row 2 */}
          <div className="grid grid-cols-2 py-1 sm:py-1.5 relative">
            <div className="flex items-center gap-2 pr-2 min-w-0">
              <Truck
                size={12}
                className="text-gray-500 dark:text-nvu-muted shrink-0"
              />
              <div className="flex flex-col min-w-0">
                <span className="text-[9px] text-gray-400 font-medium leading-tight mb-[1px]">
                  Veículo
                </span>
                <span className="text-[11px] font-medium text-gray-800 dark:text-nvu-text truncate">
                  {trip.veiculoNome || "-"}
                </span>
              </div>
            </div>

            {showTrailer && (
              <>
                {/* Vertical Divider */}
                <div className="absolute left-[50%] top-1.5 bottom-1.5 w-px bg-gray-50 dark:bg-nvu-line" />

                <div className="flex items-center gap-2 pl-3 min-w-0">
                  <Package
                    size={12}
                    className="text-gray-500 dark:text-nvu-muted shrink-0"
                  />
                  <div className="flex flex-col min-w-0">
                    <span className="text-[9px] text-gray-400 font-medium leading-tight mb-[1px]">
                      Reboque
                    </span>
                    <span className="text-[11px] font-medium text-gray-800 dark:text-nvu-text truncate">
                      {trailerName || "-"}
                    </span>
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="w-full h-px bg-gray-50 dark:bg-nvu-line" />

          {/* Origin -> Destination */}
          <div className="flex items-center gap-2 py-1 sm:py-1.5">
            <div className="flex items-center gap-1.5 flex-1 min-w-0">
              <MapPin
                size={12}
                className="nvu-trip-route-pin shrink-0"
              />
              <div className="flex flex-col min-w-0">
                <span className="text-[9px] text-gray-400 font-medium leading-tight mb-[1px]">
                  Origem
                </span>
                <span className="text-[11px] font-medium text-gray-900 dark:text-nvu-text truncate">
                  {trip.origem || trip.gtoOriginCompany || "-"}
                </span>
              </div>
            </div>
            <ArrowRight
              size={10}
              className="text-gray-800 dark:text-nvu-muted shrink-0 mx-1"
            />
            <div className="flex items-center gap-1.5 flex-1 min-w-0">
              <MapPin
                size={12}
                className="nvu-trip-route-pin shrink-0"
              />
              <div className="flex flex-col min-w-0">
                <span className="text-[9px] text-gray-400 font-medium leading-tight mb-[1px]">
                  Destino
                </span>
                <span className="text-[11px] font-medium text-gray-900 dark:text-nvu-text truncate">
                  {trip.destino}
                </span>
              </div>
            </div>
          </div>

          {distanceKm !== undefined && distanceKm > 0 && (
            <>
              <div className="w-full h-px bg-gray-50 dark:bg-nvu-line" />
              <div className="flex items-center justify-between py-1.5">
                <span className="text-[10px] font-medium text-gray-500 dark:text-nvu-muted">
                  Distância percorrida
                </span>
                <span className="text-[11px] font-bold text-gray-900 dark:text-nvu-text">
                  {formatTripDistance(distanceKm)} km
                </span>
              </div>
            </>
          )}
        </div>
      )}

      {/* Bottom Row (Badges & Actions) */}
      <div className="nvu-trip-card-foot flex items-center justify-between pt-2 mt-2 border-t border-gray-100 dark:border-nvu-line/60">
        <div className="nvu-trip-card-money flex items-center gap-1 bg-green-50 dark:bg-green-500/10 px-2 py-0.5 rounded-full border border-green-100/50 dark:border-transparent">
          <div className="nvu-trip-money-icon w-3 h-3 rounded-full border-[1px] flex items-center justify-center shrink-0">
            <DollarSign
              size={8}
              className="stroke-[3] text-green-500"
            />
          </div>
          <span className="text-[12px] font-bold text-gray-900 dark:text-green-400 tracking-tight">
            {formatTripHistoryMoney(trip)}
          </span>
        </div>
        {showSendStatus && !isPendingHistoryTrip(trip) && <TripSendStatus trip={trip} showConfirmed />}
        {(trip as any).editPending === true && (
          <span className="text-[10px] text-amber-700 dark:text-amber-300" title="Aguardando confirmação do servidor">
            Edição pendente{Number.isFinite(Number((trip as any).pendingEditValue))
              ? ` · valor proposto ${formatTripHistoryMoney(trip, Number((trip as any).pendingEditValue))}` : ""}
          </span>
        )}

        <div className="nvu-trip-card-actions flex items-center gap-1">
          {operationCounterLabel && (
            <div
              className="min-w-[42px] h-6 px-2 rounded-md bg-gray-100 dark:bg-nvu-surface/80 text-[11px] font-bold text-gray-700 dark:text-nvu-text-soft flex items-center justify-center"
              aria-label={`Posição ${operationCounterLabel} dentro da operação física`}
              title={`Posição ${operationCounterLabel} dentro da operação física`}
            >
              {operationCounterLabel}
            </div>
          )}
          <div className="w-px h-4 bg-gray-200 dark:bg-nvu-line mx-1" />
          <button
            onClick={(e) => {
              e.stopPropagation();
              if (shouldLoadTripReceipt(trip)) void preloadComprovante(trip.comprovanteUrl);
              setSelectedTrip(trip);
            }}
            onMouseEnter={() => {
              if (shouldLoadTripReceipt(trip)) void preloadComprovante(trip.comprovanteUrl);
            }}
            title="Visualizar Detalhes" aria-label="Visualizar Detalhes" type="button"
            className="nvu-trip-action w-7 h-6 rounded-lg border flex items-center justify-center transition-colors"
          >
            <Eye size={12} className="stroke-[2]" />
          </button>
          {canEdit && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                setEditingTrip(trip);
              }}
              title="Editar origem e destino" aria-label="Editar origem e destino" type="button"
            className="nvu-trip-action w-7 h-6 rounded-lg border flex items-center justify-center transition-colors"
            >
              <Pencil size={11} className="stroke-[2]" />
            </button>
          )}
          {canSuspend && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                setSuspendingTrip(trip);
              }}
              title="Suspender motorista" aria-label="Suspender motorista" type="button"
            className="nvu-trip-action w-7 h-6 rounded-lg border flex items-center justify-center transition-colors"
            >
              <ShieldAlert size={11} className="stroke-[2]" />
            </button>
          )}
          {canDelete && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                setDeletingTrip(trip);
              }}
              title="Excluir Viagem" aria-label="Excluir Viagem" type="button"
            className="nvu-trip-action w-7 h-6 rounded-lg border flex items-center justify-center transition-colors"
            >
              <Trash2 size={11} className="stroke-[2]" />
            </button>
          )}
          <button
            aria-label={isExpanded ? "Recolher detalhes da viagem" : "Expandir detalhes da viagem"}
            aria-expanded={isExpanded}
            onClick={(e) => {
              e.stopPropagation();
              toggleExpand(trip.id);
            }}
            className="w-7 h-6 ml-0.5 rounded-lg flex items-center justify-center text-gray-500 hover:text-gray-900 dark:text-nvu-muted dark:hover:text-white hover:bg-gray-50 dark:hover:bg-nvu-surface transition-colors border border-transparent hover:border-gray-200 dark:hover:border-nvu-line"
          >
            {isExpanded ? (
              <ChevronUp size={14} />
            ) : (
              <ChevronDown size={14} />
            )}
          </button>
        </div>
      </div>
    </div>
  );
});

const CompactMultiSelect = ({
  options,
  selected,
  onToggle,
}: {
  options: readonly string[];
  selected: string[];
  onToggle: (option: string) => void;
}) => (
  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
    {options.map((option) => {
      const isSelected = selected.includes(option);
      return (
        <button
          key={option}
          type="button"
          onClick={() => onToggle(option)}
          className={cn(
            "min-h-10 rounded-xl border px-3 py-2 text-left text-[12px] font-semibold flex items-center gap-2 transition-colors",
            isSelected
              ? "border-blue-500 bg-blue-50 text-blue-800 dark:border-blue-400 dark:bg-blue-500/10 dark:text-blue-200"
              : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50 dark:border-nvu-line dark:bg-nvu-surface dark:text-nvu-text-soft dark:hover:bg-nvu-surface",
          )}
          aria-pressed={isSelected}
        >
          <span
            className={cn(
              "w-4 h-4 rounded border flex items-center justify-center shrink-0",
              isSelected
                ? "border-blue-600 bg-blue-600 text-white"
                : "border-gray-300 dark:border-nvu-line",
            )}
          >
            {isSelected && <Check size={11} strokeWidth={3} />}
          </span>
          <span>{option}</span>
        </button>
      );
    })}
  </div>
);

const SuspensionFields = ({
  duration,
  setDuration,
  reasons,
  toggleReason,
  message,
  setMessage,
}: {
  duration: DriverSuspensionDurationHours;
  setDuration: (duration: DriverSuspensionDurationHours) => void;
  reasons: string[];
  toggleReason: (reason: string) => void;
  message: string;
  setMessage: (message: string) => void;
}) => (
  <div className="space-y-4">
    <div>
      <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-nvu-muted">
        Duração da suspensão
      </p>
      <div className="grid grid-cols-3 gap-2">
        {DRIVER_SUSPENSION_DURATION_OPTIONS.map((hours) => (
          <button
            key={hours}
            type="button"
            onClick={() => setDuration(hours)}
            className={cn(
              "h-10 rounded-xl border text-[12px] font-bold transition-colors",
              duration === hours
                ? "border-amber-500 bg-amber-50 text-amber-800 dark:border-amber-400 dark:bg-amber-500/10 dark:text-amber-200"
                : "border-gray-200 bg-white text-gray-700 dark:border-nvu-line dark:bg-nvu-surface dark:text-nvu-text-soft",
            )}
          >
            {hours} horas
          </button>
        ))}
      </div>
    </div>

    <div>
      <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-nvu-muted">
        Motivo da suspensão
      </p>
      <CompactMultiSelect
        options={DRIVER_SUSPENSION_REASON_OPTIONS}
        selected={reasons}
        onToggle={toggleReason}
      />
    </div>

    <div>
      <label className="mb-2 block text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-nvu-muted">
        Mensagem opcional
      </label>
      <textarea
        value={message}
        onChange={(event) => setMessage(event.target.value.slice(0, 500))}
        rows={3}
        placeholder="Orientação que ficará visível no painel operacional do motorista."
        className="w-full resize-none rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-[13px] text-gray-900 outline-none focus:border-amber-500 dark:border-nvu-line dark:bg-nvu-surface dark:text-white"
      />
      <p className="mt-1 text-right text-[10px] text-gray-400">{message.length}/500</p>
    </div>
  </div>
);

const TripHistorySkeleton = () => (
  <div className="flex flex-col gap-3" role="status" aria-live="polite">
    {[0, 1, 2].map((item) => (
      <div
        key={item}
        className="h-[112px] rounded-xl border border-gray-100 dark:border-nvu-line bg-white dark:bg-nvu-surface p-3 animate-pulse"
      >
        <div className="flex items-center gap-2 mb-3">
          <div className="w-7 h-7 rounded-lg bg-gray-200 dark:bg-nvu-surface" />
          <div className="space-y-1.5 flex-1">
            <div className="h-3 w-36 rounded bg-gray-200 dark:bg-nvu-surface" />
            <div className="h-2.5 w-20 rounded bg-gray-100 dark:bg-nvu-surface/70" />
          </div>
          <div className="h-2.5 w-24 rounded bg-gray-100 dark:bg-nvu-surface/70" />
        </div>
        <div className="grid grid-cols-2 gap-4 border-t border-gray-100 dark:border-nvu-line pt-3">
          <div className="h-8 rounded bg-gray-100 dark:bg-nvu-surface/70" />
          <div className="h-8 rounded bg-gray-100 dark:bg-nvu-surface/70" />
        </div>
      </div>
    ))}
    <span className="sr-only">Carregando histórico de viagens</span>
  </div>
);

function TripHistory({
  embeddedJob,
  hideHeader = false,
  hideHeaderActions = false,
  hideFloatingSummary = false,
  compactDriverView = false,
  isInsideAdminTab = false,
  externalExpandAllState,
  onTripDetailsOpen,
  defaultDriverName,
  defaultDriverId,
  hideDriverFilter = false,
  mode,
  companyId,
  historicoTripsOverride,
  canonicalOperationTripsOverride,
  historyLoadingOverride,
  historyErrorOverride,
}: {
  embeddedJob?: any;
  hideHeader?: boolean;
  hideHeaderActions?: boolean;
  hideFloatingSummary?: boolean;
  compactDriverView?: boolean;
  isInsideAdminTab?: boolean;
  externalExpandAllState?: boolean;
  onTripDetailsOpen?: (isOpen: boolean) => void;
  defaultDriverName?: string;
  defaultDriverId?: string;
  hideDriverFilter?: boolean;
  mode?: "driver" | "company";
  companyId?: string;
  historicoTripsOverride?: TripRecord[];
  /**
   * Authoritative trip projection for the embedded current-operation surface.
   * When supplied, TripHistory MUST NOT rediscover operation membership from
   * legacy driver/company/contract/date heuristics.
   */
  canonicalOperationTripsOverride?: any[];
  historyLoadingOverride?: boolean;
  historyErrorOverride?: unknown;
} = {}) {
  const horizontalHistoryLayout = useHorizontalLayout();
  const navigate = useNavigate();
  const routeLocation = useLocation();
  const companyHistory = routeLocation.pathname === "/admin/history" && !isInsideAdminTab && !embeddedJob && !hideHeader;
  // 1.0.712: na empresa esta página é a "Atividade": Viagens (o Histórico de sempre) e Operações (histórico com o motorista).
  const [companyActivityView, setCompanyActivityView] = useState<"trips" | "operations">(
    () => (routeLocation.state as { activityTab?: string } | null)?.activityTab === "operations" ? "operations" : "trips");
  const companyOperationsView = companyHistory && companyActivityView === "operations";
  const gestaoPortrait = useGestaoPortrait(companyHistory);
  useEffect(() => {
    const onEditRejected = (event: Event) => {
      const detail = (event as CustomEvent<{ tripId?: string; reason?: string }>).detail;
      toast.error("A edição da viagem não foi confirmada. Os dados anteriores foram restaurados.", {
        id: `trip-edit-${detail?.tripId || "unknown"}`,
      });
    };
    window.addEventListener("nvu-trip-edit-rejected", onEditRejected);
    return () => window.removeEventListener("nvu-trip-edit-rejected", onEditRejected);
  }, []);
  const { currentUser, activeRole, isSeniorAuthenticated } = useSessionStore();
  const {
    activeCompanyId: contextActiveCompanyId,
    companies,
    allCompanyMembers,
  } = useCompanyStore();
  const { contracts, jobs, users, simulators, vehicles, trailers } = useOperationalStore();
  const activeCompanyId = companyId || contextActiveCompanyId;
  const diagnosticOwnerKey = resolveAuthenticatedDriverAliases(currentUser?.id || "", currentUser, allCompanyMembers as any[]).sort().join("|");
  const diagnosticOwnerDriverIds = React.useMemo(() => diagnosticOwnerKey.split("|").filter(Boolean), [diagnosticOwnerKey]);
  const [pendingProTrips, setPendingProTrips] = useState<NonNullable<SimpleAutomationNativeStatus["pendingProTrips"]>>([]);
  const [pendingProOwnerAuthenticated, setPendingProOwnerAuthenticated] = useState(false);
  const [nativeQueueDiagnostics, setNativeQueueDiagnostics] = useState<NativeProQueueDiagnosticEntry[]>([]);
  const nativeDiagnosticScope = `${currentUser?.id || ""}:${activeCompanyId || ""}:${embeddedJob?.id || ""}:${diagnosticOwnerKey}`;
  const nativeDiagnosticSnapshot = React.useRef({ scope: nativeDiagnosticScope, signature: "" });
  useEffect(() => {
    if (nativeDiagnosticSnapshot.current.scope !== nativeDiagnosticScope) {
      nativeDiagnosticSnapshot.current = { scope: nativeDiagnosticScope, signature: "" };
      setPendingProOwnerAuthenticated(false); setPendingProTrips([]); setNativeQueueDiagnostics([]);
    }
    if (!isSimpleAutomationNativeAvailable() || !currentUser?.id) return;
    let active = true;
    const refresh = async () => {
      try {
        const status = await SimpleAutomation.getReadOnlyProQueueDiagnostics({
          authenticatedUserId: currentUser.id,
          authorizedDriverIds: diagnosticOwnerDriverIds,
        });
        if (!active) return;
        const signature = JSON.stringify([status.ownerAuthenticated, status.pendingProTrips || []]);
        if (nativeDiagnosticSnapshot.current.signature === signature) return;
        nativeDiagnosticSnapshot.current.signature = signature;
        setPendingProOwnerAuthenticated(status.ownerAuthenticated);
        if (!status.ownerAuthenticated) { setPendingProTrips([]); setNativeQueueDiagnostics([]); return; }
        const ownerRows = status.pendingProTrips || [];
        setNativeQueueDiagnostics(ownerRows);
        setPendingProTrips((status.pendingProTrips || []).filter((trip) =>
          diagnosticOwnerDriverIds.includes(trip.driverId)
          && (!activeCompanyId || trip.companyId === activeCompanyId)
          && (!embeddedJob?.id || trip.jobId === embeddedJob.id)));
      } catch { /* Keep the last local snapshot while the bridge reconnects. */ }
    };
    void refresh();
    const interval = window.setInterval(() => { if (!document.hidden) void refresh(); }, 5000);
    window.addEventListener("nvu-completed-operation-queue-cleaned", refresh);
    return () => { active = false; window.clearInterval(interval); window.removeEventListener("nvu-completed-operation-queue-cleaned", refresh); };
  }, [nativeDiagnosticScope]);
  const currentCompany = companies.find((c: any) => c.id === activeCompanyId);
  // Firebase-validated Senior session is the authorization source of truth.
  // Keep the legacy flag only as a compatibility hint for the company-preview
  // flow; Firestore rules remain the final authority for every write.
  const legacySeniorAccess = sessionStorage.getItem("seniorAccess") === "true";
  const isSeniorAccess = isSeniorAuthenticated || legacySeniorAccess;
  const isAdminOrSenior = activeRole === "admin" || isSeniorAccess;

  const initialFilters = {
    simulador: currentCompany?.simulatorName || "",
    empresa: currentCompany?.companyName || "",
    motoristaId: mode === "company" ? "" : (defaultDriverId !== undefined 
      ? defaultDriverId 
      : (isAdminOrSenior ? "" : (currentUser?.id || ""))),
    motorista: mode === "company" ? "" : (defaultDriverName !== undefined 
      ? defaultDriverName 
      : (isAdminOrSenior ? "" : (currentUser?.name || ""))),
    periodoPreset: "mes", // 'todos', 'hoje', 'semana', 'mes', 'data'
    periodoInicio: "",
    periodoFim: "",
  };

  const [pendingFilters, setPendingFilters] = useState(initialFilters);
  const [appliedFilters, setAppliedFilters] = useState(initialFilters);

  const hasHistoryOverride = Array.isArray(historicoTripsOverride);
  // 1.0.716: a Atividade lê só o período escolhido (mês, semana, hoje ou datas); "Todo o período" lê o histórico inteiro.
  const historyDayKey = driverDayKey(new Date());
  const periodWindow = React.useMemo(() => embeddedJob || hasHistoryOverride ? undefined : historyPeriodWindow({
    periodPreset: appliedFilters.periodoPreset as any, customStartDate: appliedFilters.periodoInicio, customEndDate: appliedFilters.periodoFim,
  }), [embeddedJob, hasHistoryOverride, appliedFilters.periodoPreset, appliedFilters.periodoInicio, appliedFilters.periodoFim, historyDayKey]);
  const {
    historicoTrips: companyHistoryTripsFromHook = [],
    loading: historyLoadingFromHook,
    error: historyErrorFromHook,
    coverage: historyCoverageFromHook = "unknown",
    readCoverage: historyReadCoverageFromHook,
    historyReady: historyReadyFromHook,
  } = useTripHistory(activeCompanyId, {
    enabled: !hasHistoryOverride,
    userId: currentUser?.id,
    diagnosticOwnerDriverIds,
    metricWindow: periodWindow,
  });
  const companyHistoryTrips = hasHistoryOverride
    ? historicoTripsOverride
    : companyHistoryTripsFromHook;
  // O contador "3/12" de cada operação e as Operações concluídas contam as viagens da operação inteira, inclusive as de
  // antes do período: as operações do período (com viagem nele ou concluídas nele) são lidas por inteiro (jobId), não o
  // histórico todo.
  const periodJobKey = React.useMemo(() => {
    if (!periodWindow) return "";
    const ids = new Set(companyHistoryTrips.map((trip: any) => String(trip?.jobId || trip?.trabalhoId || "").trim()).filter(Boolean));
    const period = { periodPreset: appliedFilters.periodoPreset as any, customStartDate: appliedFilters.periodoInicio, customEndDate: appliedFilters.periodoFim };
    for (const job of jobs as any[]) {
      if (job?.status === "completed" && job.companyId === activeCompanyId && isWithinHistoryPeriod(operationJobTimestamp(job, new Map()), period)) ids.add(String(job.id));
    }
    return [...ids].sort().join(",");
  }, [activeCompanyId, appliedFilters.periodoFim, appliedFilters.periodoInicio, appliedFilters.periodoPreset, companyHistoryTrips, jobs, periodWindow]);
  const periodJobIds = React.useMemo(() => periodJobKey ? periodJobKey.split(",") : [], [periodJobKey]);
  const { historicoTrips: periodJobTrips = [] } = useTripHistory(activeCompanyId, {
    enabled: Boolean(periodWindow) && !hasHistoryOverride,
    userId: currentUser?.id,
    diagnosticOwnerDriverIds,
    jobIds: periodJobIds,
  });
  // Viagens do período e as das suas operações inteiras (contadores e Operações concluídas).
  const periodOperationTrips = React.useMemo(() => {
    if (!periodWindow || !periodJobTrips.length) return companyHistoryTrips;
    const byId = new Map<string, any>();
    for (const trip of periodJobTrips as any[]) byId.set(String(trip?.id || ""), trip);
    for (const trip of companyHistoryTrips as any[]) byId.set(String(trip?.id || ""), trip);
    return [...byId.values()];
  }, [companyHistoryTrips, periodJobTrips, periodWindow]);
  const pendingHistoryTrips = useLocalTripHistory(activeCompanyId || "", embeddedJob?.id, currentUser?.id);
  const historyLoading = hasHistoryOverride
    ? Boolean(historyLoadingOverride)
    : historyLoadingFromHook;
  const historyError = hasHistoryOverride
    ? historyErrorOverride
    : historyErrorFromHook;
  const historyCoverage = hasHistoryOverride ? "unknown" : historyCoverageFromHook;
  const historyReadCoverage = hasHistoryOverride ? null : historyReadCoverageFromHook;
  const [selectedTrip, setSelectedTrip] = useState<TripRecord | null>(null);
  const [editingTrip, setEditingTrip] = useState<TripRecord | null>(null);
  const [deletingTrip, setDeletingTrip] = useState<TripRecord | null>(null);
  const [suspendingTrip, setSuspendingTrip] = useState<TripRecord | null>(null);
  const [deletionReasons, setDeletionReasons] = useState<string[]>([]);
  const [suspendWithDeletion, setSuspendWithDeletion] = useState(false);
  const [suspensionDuration, setSuspensionDuration] =
    useState<DriverSuspensionDurationHours>(24);
  const [suspensionReasons, setSuspensionReasons] = useState<string[]>([]);
  const [suspensionMessage, setSuspensionMessage] = useState("");
  const [moderationBusy, setModerationBusy] = useState(false);
  const [deletedTripIds, setDeletedTripIds] = useState<Set<string>>(new Set());
  const [selectedTripOptionsOpen, setSelectedTripOptionsOpen] = useState(false);
  const [selectedTripTransition, setSelectedTripTransition] = useState<{
    direction: -1 | 1;
    token: number;
  } | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [isSummaryExpanded, setIsSummaryExpanded] = useState(false);
  const [summaryNow, setSummaryNow] = useState(Date.now);
  const summaryId = React.useId();
  const operationSummaryJob = embeddedJob && isRunningJobStatus(embeddedJob.status) ? embeddedJob : null;
  const summaryScope = `${embeddedJob?.id || ""}:${embeddedJob?.status || ""}:${activeCompanyId || ""}:${currentUser?.id || ""}`;
  const previousSummaryScope = React.useRef(summaryScope);
  useEffect(() => {
    if (previousSummaryScope.current === summaryScope) return;
    previousSummaryScope.current = summaryScope;
    setIsSummaryExpanded(false);
  }, [summaryScope]);
  useEffect(() => {
    if (!isSummaryExpanded || !operationSummaryJob) return;
    setSummaryNow(Date.now());
    const refreshTime = () => setSummaryNow(Date.now());
    const interval = window.setInterval(refreshTime, 60_000);
    window.addEventListener('focus', refreshTime);
    document.addEventListener('visibilitychange', refreshTime);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshTime);
      document.removeEventListener('visibilitychange', refreshTime);
    };
  }, [isSummaryExpanded, operationSummaryJob?.id]);
  const [expandedTrips, setExpandedTrips] = useState<Set<string>>(new Set());
  const [visibleTripCount, setVisibleTripCount] = useState(30);
  const selectedTripOptionsRef = React.useRef<HTMLDivElement | null>(null);
  const selectedTripSwipeRef = React.useRef<{
    active: boolean;
    startX: number;
    startY: number;
  }>({
    active: false,
    startX: 0,
    startY: 0,
  });
  const observerTarget = React.useRef<HTMLDivElement>(null);
  const imagePrefetchBatchesRef = React.useRef<Set<string>>(new Set());
  const imagePrefetchScopeRef = React.useRef("");

  const canonicalDriverNames = React.useMemo(() => {
    const names = new Map<string, string>();
    (users || []).forEach((user: any) => {
      const id = String(user?.id || "").trim();
      const name = String(user?.name || "").trim();
      if (id && name) names.set(id, name);
    });
    const ownId = String(currentUser?.id || "").trim();
    const ownName = String(currentUser?.name || "").trim();
    if (ownId && ownName) names.set(ownId, ownName);
    return names;
  }, [currentUser?.id, currentUser?.name, users]);

  const [offline, setOffline] = useState(() => isDefinitelyOffline());
  useEffect(() => {
    const update = () => setOffline(isDefinitelyOffline());
    window.addEventListener("online", update); window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);
  // Receipts saved on this device and not yet confirmed by the server. Both the full history and the "Viagens da operação"
  // list show them (with their send status) so a trip made offline is never invisible while it waits for the network.
  const nativePendingRows = React.useMemo(
    () => {
      const pendingRows = pendingProTrips
        .filter((pending) =>
          diagnosticOwnerDriverIds.includes(pending.driverId)
          && (!activeCompanyId || pending.companyId === activeCompanyId)
          && (!embeddedJob?.id || pending.jobId === embeddedJob.id),
        )
        .map((pending) => ({
          id: `pending-pro-${pending.attemptId}`,
          tripId: `pending-pro-${pending.attemptId}`,
          canonicalTripId: `pending-pro-${pending.attemptId}`,
          jobId: pending.jobId,
          operationId: pending.jobId,
          companyId: pending.companyId,
          empresaId: pending.companyId,
          driverId: pending.driverId,
          motoristaId: pending.driverId,
          origem: pending.origin || "—",
          destino: pending.destination || "—",
          valor: Number(pending.amountCents || 0) / 100,
          valorCents: Number(pending.amountCents || 0),
          status: "aguardando_envio",
          offlineSyncStatus: pending.queueStatus === "SENDING"
            ? "syncing"
            : (pending.queueStatus === "FAILED" ? "validation_failed" : pending.queueStatus === "AUTH_REQUIRED" ? "auth_required"
              : offline ? "awaiting_connection" : "pending_sync"),
          createdAt: pending.receiptCapturedAt || pending.queuedAt || 0,
          completedAt: pending.receiptCapturedAt || pending.queuedAt || 0,
          ...(pending.receiptCapturedAt ? {
            createdAtLocal: new Date(pending.receiptCapturedAt).toISOString(),
            completedAtLocal: new Date(pending.receiptCapturedAt).toISOString(),
            simpleReceiptCapturedAt: pending.receiptCapturedAt,
          } : {}),
          simpleAutomation: true,
          pendingNativePro: true,
          localPendingRegistration: true,
          historyLocalCommandOnly: true,
          currency: pending.currency,
        }));
      return pendingRows;
    },
    [activeCompanyId, diagnosticOwnerDriverIds, embeddedJob?.id, offline, pendingProTrips],
  );

  // Trip documents keep the name captured at completion for audit history,
  // while the active approved user profile is the canonical display identity.
  // Normalize the display field before filtering so an old Google name cannot
  // hide or relabel the current user's trips.
  const identityNormalizedHistoryTrips = React.useMemo(
    () => {
      const pendingRows = nativePendingRows;
      const pendingIds = new Set(pendingRows.map((trip) => trip.id));
      const observedAttempts = new Set(companyHistoryTrips.map((trip: any) => String(trip.simpleReceiptCaptureAttemptId || "")).filter(Boolean));
      return mergePendingHistoryTrips(companyHistoryTrips, [...pendingHistoryTrips,
        ...pendingRows.filter((trip: any) => !observedAttempts.has(trip.id.slice("pending-pro-".length)))])
        .filter((trip: any) => !pendingIds.has(trip.id) || trip.pendingNativePro)
        .filter((trip: any) => !deletedTripIds.has(trip.id))
        .map((trip: any) => {
        const driverId = getCanonicalTripDriverId(trip);
        const canonicalName = driverId
          ? canonicalDriverNames.get(driverId)
          : undefined;
        const named = canonicalName
          ? { ...trip, motoristaNome: canonicalName, driverName: canonicalName }
          : trip;
        // O veículo é o determinado pela operação (a telemetria do jogo não informa qual caminhão é).
        return withOperationVehicle(named, jobs, vehicles);
        });
    },
    [activeCompanyId, canonicalDriverNames, companyHistoryTrips, currentUser?.id, diagnosticOwnerDriverIds,
      deletedTripIds, embeddedJob?.id, jobs, nativePendingRows, pendingHistoryTrips, vehicles],
  );

  // "Desde a anterior" no detalhe: a anterior do mesmo motorista costuma estar no período ou na mesma operação; quando
  // não está (primeira viagem do período), o histórico inteiro é lido só nesse momento (em blocos), sob demanda.
  const selectedNeedsPrevious = Boolean(selectedTrip && (selectedTrip.simpleAutomation === true || selectedTrip.proTimingAudit)
    && getTripFinishedAtMs(selectedTrip));
  const loadedPrevious = React.useMemo(() => selectedNeedsPrevious
    ? findPreviousTripFinish([...identityNormalizedHistoryTrips, ...(periodWindow ? periodJobTrips : [])] as any[], selectedTrip) : null,
  [identityNormalizedHistoryTrips, periodJobTrips, periodWindow, selectedNeedsPrevious, selectedTrip]);
  const previousNeedsWhole = Boolean(periodWindow && selectedNeedsPrevious && !loadedPrevious);
  const wholeForPrevious = useTripHistory(activeCompanyId, {
    enabled: previousNeedsWhole && !hasHistoryOverride,
    userId: currentUser?.id,
    diagnosticOwnerDriverIds,
  });
  const selectedPrevious = !previousNeedsWhole ? { ready: true, previous: loadedPrevious }
    : wholeForPrevious.coverage === "complete" && !wholeForPrevious.loading
      ? { ready: true, previous: findPreviousTripFinish(wholeForPrevious.historicoTrips as any[], selectedTrip) }
      : { ready: false, previous: null };

  const toggleExpand = React.useCallback((tripId: string) => {
    setExpandedTrips((prev) => {
      const next = new Set(prev);
      if (next.has(tripId)) next.delete(tripId);
      else next.add(tripId);
      return next;
    });
  }, []);


  const needsLegacyEnrichment = React.useMemo(
    () =>
      companyHistoryTrips.some((trip: any) => {
        const vehicleName = String(trip?.veiculoNome || "").trim();
        const contractNumber = String(trip?.contratoNumero || "").trim();
        return (
          !vehicleName ||
          vehicleName === "-" ||
          !contractNumber ||
          contractNumber === "-"
        );
      }),
    [companyHistoryTrips],
  );

  // Legacy enrichment is a migration-only path. Do not scan the company's
  // legacy trips again on every fresh session when the already-confirmed
  // history shows that the enrichment fields are complete. When old records
  // still need migration, preserve the existing idle/background behavior.
  useEffect(() => {
    if (!activeCompanyId || historyLoading || !needsLegacyEnrichment) return;

    let cancelled = false;
    const runBackfill = () => {
      if (!cancelled) void canonicalTripMigrationService.runBackfill(activeCompanyId);
    };
    const idleApi = window as Window & {
      requestIdleCallback?: (
        callback: () => void,
        options?: { timeout: number },
      ) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    if (idleApi.requestIdleCallback) {
      const idleId = idleApi.requestIdleCallback(runBackfill, { timeout: 5000 });
      return () => {
        cancelled = true;
        idleApi.cancelIdleCallback?.(idleId);
      };
    }

    const timer = window.setTimeout(runBackfill, 2500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeCompanyId, historyLoading, needsLegacyEnrichment]);

  const canonicalHistoryTrips = React.useMemo(
    () => {
      // The embedded "Viagens da operação" surface consumes the exact same
      // canonical projection as the operation counter.  It must never infer
      // membership again from legacy contract/date heuristics, otherwise the
      // card can show 0/N while the list manufactures 1/N, 2/N, ... labels.
      if (embeddedJob && Array.isArray(canonicalOperationTripsOverride)) {
        // A receipt already confirmed on the server (same capture attempt) is not shown again as pending.
        const observedAttempts = new Set(canonicalOperationTripsOverride.map((trip: any) => String(trip.simpleReceiptCaptureAttemptId || "")).filter(Boolean));
        const awaitingNative = nativePendingRows.filter((trip: any) => !observedAttempts.has(String(trip.id).slice("pending-pro-".length)));
        return filterAndSortTripHistory(mergePendingHistoryTrips(canonicalOperationTripsOverride, [...pendingHistoryTrips, ...awaitingNative]),
          { periodPreset: "todos", embeddedJob, includePending: true })
          .map((trip) => applySimulatorCurrencyContext(trip, companies, simulators));
      }

      return filterAndSortTripHistory(identityNormalizedHistoryTrips, {
        includePending: true,
        periodPreset: embeddedJob ? "todos" : appliedFilters.periodoPreset,
        customStartDate: appliedFilters.periodoInicio,
        customEndDate: appliedFilters.periodoFim,
        driverId: embeddedJob ? undefined : appliedFilters.motoristaId,
        driverName: embeddedJob ? undefined : appliedFilters.motorista,
        embeddedJob,
      }).map((trip) => applySimulatorCurrencyContext(trip as NormalizedTrip, companies, simulators));
    },
    [
      appliedFilters.motorista,
      appliedFilters.motoristaId,
      appliedFilters.periodoFim,
      appliedFilters.periodoInicio,
      appliedFilters.periodoPreset,
      embeddedJob,
      canonicalOperationTripsOverride,
      companies,
      identityNormalizedHistoryTrips,
      nativePendingRows,
      simulators,
      deletedTripIds,
      pendingHistoryTrips,
    ],
  );

  const listScope = JSON.stringify([activeCompanyId, appliedFilters.motorista, appliedFilters.motoristaId, appliedFilters.periodoFim, appliedFilters.periodoInicio, appliedFilters.periodoPreset, embeddedJob?.id]);
  const previousListScope = React.useRef(listScope);
  useEffect(() => {
    // Activity re-runs effects on reveal. Back must not reset pagination or
    // expanded receipts unless the actual company/filter/operation changed.
    if (previousListScope.current === listScope) return;
    previousListScope.current = listScope;
    setVisibleTripCount(30);
    setExpandedTrips(new Set());
  }, [listScope]);

  const finalTrips = React.useMemo(
    () => canonicalHistoryTrips.slice(0, visibleTripCount),
    [canonicalHistoryTrips, visibleTripCount],
  );

  const historyImageScopeKey = React.useMemo(
    () =>
      [
        activeCompanyId || "",
        embeddedJob?.id || "",
        appliedFilters.motoristaId || "",
        appliedFilters.motorista || "",
        appliedFilters.periodoPreset || "",
        appliedFilters.periodoInicio || "",
        appliedFilters.periodoFim || "",
        canonicalHistoryTrips.map((trip) => String(trip.id || "")).join(","),
      ].join("|"),
    [
      activeCompanyId,
      appliedFilters.motorista,
      appliedFilters.motoristaId,
      appliedFilters.periodoFim,
      appliedFilters.periodoInicio,
      appliedFilters.periodoPreset,
      canonicalHistoryTrips,
      embeddedJob?.id,
    ],
  );

  const prefetchTripImageWindow = React.useCallback(
    (tripIndex: number) => {
      const startIndex =
        Math.max(0, Math.floor(Math.max(0, tripIndex) / TRIP_IMAGE_BATCH_SIZE)) *
        TRIP_IMAGE_BATCH_SIZE;
      const scopeKey = historyImageScopeKey;
      imagePrefetchScopeRef.current = scopeKey;

      // Warm the current batch immediately and queue one complete lookahead
      // batch shortly afterwards. This keeps the first 15 images ready without
      // opening dozens of concurrent requests during the first frame.
      [startIndex, startIndex + TRIP_IMAGE_BATCH_SIZE].forEach(
        (batchStart, batchOffset) => {
          const batch = canonicalHistoryTrips.slice(
            batchStart,
            batchStart + TRIP_IMAGE_BATCH_SIZE,
          );
          const urls = batch
            .filter((trip) => shouldLoadTripReceipt(trip))
            .map((trip) => String((trip as any).comprovanteUrl || "").trim())
            .filter(Boolean);
          if (urls.length === 0) return;

          const batchKey = `${scopeKey}:${batchStart}:${urls.join("|")}`;
          if (imagePrefetchBatchesRef.current.has(batchKey)) return;
          imagePrefetchBatchesRef.current.add(batchKey);

          const warm = () => {
            if (imagePrefetchScopeRef.current !== scopeKey) return;
            void preloadComprovanteBatch(urls);
          };

          if (batchOffset === 0 || typeof window === "undefined") {
            warm();
          } else {
            window.setTimeout(warm, 150);
          }
        },
      );
    },
    [canonicalHistoryTrips, historyImageScopeKey],
  );

  // A filter/company change starts a fresh progressive image window. The
  // first 15 receipts begin warming as soon as the filtered history exists.
  const previousImageScopeRef = React.useRef("");
  useEffect(() => {
    if (previousImageScopeRef.current === historyImageScopeKey) return;
    previousImageScopeRef.current = historyImageScopeKey;
    imagePrefetchBatchesRef.current.clear();
    prefetchTripImageWindow(0);
  }, [historyImageScopeKey, prefetchTripImageWindow]);

  useEffect(() => {
    if (typeof externalExpandAllState !== "boolean") return;
    if (externalExpandAllState) {
      setExpandedTrips(new Set(finalTrips.map((trip) => trip.id)));
    } else {
      setExpandedTrips(new Set());
    }
  }, [externalExpandAllState, finalTrips]);

  const tripNumberById = React.useMemo(
    () => buildTripNumberMap(canonicalHistoryTrips, { singleSequence: true }),
    [canonicalHistoryTrips],
  );

  const contractsById = React.useMemo(
    () => new Map((contracts || []).map((contract: any) => [String(contract.id), contract])),
    [contracts],
  );

  const plannedTotalsByJobId = React.useMemo(() => {
    const totals = new Map<string, number>();
    (jobs || []).forEach((job: any) => {
      const contract = contractsById.get(String(job.contractId));
      const configuredTotal = Number(
        job.totalDeliveries || contract?.totalDeliveries || 0,
      );
      if (job.id && configuredTotal > 0) {
        totals.set(String(job.id), configuredTotal);
      }
    });
    return totals;
  }, [contractsById, jobs]);

  const embeddedOperationTotal = React.useMemo(() => {
    if (!embeddedJob) return 0;
    const contract = contractsById.get(String(embeddedJob.contractId || ""));
    return Number(
      embeddedJob.totalDeliveries || contract?.totalDeliveries || 0,
    );
  }, [contractsById, embeddedJob]);

  const operationCounterById = React.useMemo(
    () =>
      buildTripOperationCounterMap(
        embeddedJob ? canonicalHistoryTrips : periodOperationTrips,
        {
          singleSequence: Boolean(embeddedJob),
          plannedTotal: embeddedOperationTotal,
          plannedTotalsByJobId,
        },
      ),
    [
      canonicalHistoryTrips,
      companyHistoryTrips,
      embeddedJob,
      embeddedOperationTotal,
      periodOperationTrips,
      plannedTotalsByJobId,
    ],
  );

  const hasMore = visibleTripCount < canonicalHistoryTrips.length;
  const loading = historyLoading;
  const { totalViagens } = React.useMemo(
    () => summarizeTripHistory(canonicalHistoryTrips),
    [canonicalHistoryTrips],
  );

  useEffect(() => {
    const capture = () => {
      const activeMembers = (allCompanyMembers || []).filter(
        (member) => member.companyId === activeCompanyId && member.status === "active",
      );
      const allowedPeriods = ["todos", "hoje", "semana", "mes", "data"] as const;
      const requestedPeriod = appliedFilters.periodoPreset;
      const period = allowedPeriods.includes(requestedPeriod as (typeof allowedPeriods)[number])
        ? requestedPeriod as (typeof allowedPeriods)[number]
        : "mes";

      emitHistoryScopeDiagnostic({
        view: "history",
        authenticatedUserPresent: Boolean(currentUser?.id),
        activeCompanySelected: Boolean(activeCompanyId),
        currentUserActiveCompanyMember: activeMembers.some(
          (member) => member.userId === currentUser?.id,
        ),
        activeCompanyMemberCount: activeMembers.length,
        role: activeRole === "admin" || activeRole === "driver" || activeRole === "manager"
          ? activeRole
          : "other",
        period,
        mode: mode || "driver",
        driverFilterActive: Boolean(appliedFilters.motoristaId || appliedFilters.motorista),
        simulatorFilter: "all",
        sourceRows: companyHistoryTrips.length,
        identityRows: identityNormalizedHistoryTrips.length,
        eligibleRows: filterAndSortTripHistory(identityNormalizedHistoryTrips, { periodPreset: "todos" }).length,
        filteredRows: canonicalHistoryTrips.length,
        visibleRows: finalTrips.length,
        sourceKind: hasHistoryOverride ? "override" : "hook",
        embeddedOperation: Boolean(embeddedJob),
        loading: historyLoading,
        hasError: Boolean(historyError),
        cacheMetadata: historyReadCoverage ? "exposed" : "not_exposed_by_history_hook",
        selectedCompanyId: activeCompanyId,
        selectedDriverId: appliedFilters.motoristaId,
        authenticatedUserId: currentUser?.id,
        customStartDate: appliedFilters.periodoInicio,
        customEndDate: appliedFilters.periodoFim,
        coverage: historyCoverage,
        readCoverage: historyReadCoverage,
      });
    };

    capture();
    window.addEventListener("nvu:history-scope-diagnostic-request", capture);
    return () => window.removeEventListener("nvu:history-scope-diagnostic-request", capture);
  }, [
    activeCompanyId,
    activeRole,
    allCompanyMembers,
    appliedFilters.motoristaId,
    appliedFilters.motorista,
    appliedFilters.periodoFim,
    appliedFilters.periodoInicio,
    appliedFilters.periodoPreset,
    canonicalHistoryTrips.length,
    companyHistoryTrips.length,
    currentCompany?.simulatorName,
    currentUser?.id,
    embeddedJob?.id,
    finalTrips.length,
    hasHistoryOverride,
    historyError,
    historyLoading,
    historyCoverage,
    historyReadCoverage,
    identityNormalizedHistoryTrips.length,
    mode,
  ]);

  const ganhosPorMoeda = React.useMemo(() => summarizeTripMoney(canonicalHistoryTrips.filter(trip => trip.isValid)), [canonicalHistoryTrips]);
  const operationSummaryData = React.useMemo(() => {
    if (!operationSummaryJob || !isSummaryExpanded) return null;
    const contract = contractsById.get(String(operationSummaryJob.contractId || ''));
    const vehicle = vehicles.find((item) => item.id === operationSummaryJob.vehicleId);
    const trailer = trailers.find((item) => item.id === (operationSummaryJob.trailerId || contract?.trailerId));
    const company = companies.find((item) => item.id === operationSummaryJob.companyId);
    return buildOperationInProgressSummary({
      job: operationSummaryJob,
      contract,
      totalViagens,
      moneyGroups: ganhosPorMoeda,
      vehicleName: vehicle?.name,
      trailerName: trailer?.name,
      showTrailer: !isTrailerlessSimulator(contract || company || operationSummaryJob, simulators),
      now: summaryNow,
    });
  }, [companies, contractsById, ganhosPorMoeda, isSummaryExpanded, operationSummaryJob, simulators, summaryNow, totalViagens, trailers, vehicles]);

  useEffect(() => {
    const target = observerTarget.current;
    if (!target || !hasMore || loading || compactDriverView) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0].isIntersecting) return;
        setVisibleTripCount((current) =>
          Math.min(current + 30, canonicalHistoryTrips.length),
        );
      },
      { threshold: 0.1 },
    );

    observer.observe(target);
    return () => observer.disconnect();
  }, [canonicalHistoryTrips.length, hasMore, loading, compactDriverView]);

  // The dropdown catalog follows the applied period, but the actual history list
  // remains governed by canonicalHistoryTrips and is never truncated by this catalog.
  const periodCatalogTrips = React.useMemo(
    () => filterAndSortTripHistory(identityNormalizedHistoryTrips, {
      includePending: true,
      periodPreset: appliedFilters.periodoPreset,
      customStartDate: appliedFilters.periodoInicio,
      customEndDate: appliedFilters.periodoFim,
    }),
    [identityNormalizedHistoryTrips, appliedFilters.periodoFim, appliedFilters.periodoInicio, appliedFilters.periodoPreset],
  );

  const uniqueMotoristas = React.useMemo(() => {
    const uniqueMap = new Map<string, string>();

    if (horizontalHistoryLayout) {
      // Landscape: the dropdown catalog follows the applied period, not the selected driver.
      periodCatalogTrips.forEach((trip) => {
        const driverId = getCanonicalTripDriverId(trip) || "";
        const driverName = getCanonicalTripDriverName(trip) || "";
        if (driverId && driverName && driverName !== "-") uniqueMap.set(driverId, driverName);
      });

      // Preserve the selected option if the period changes while a driver is selected.
      if (appliedFilters.motoristaId && !uniqueMap.has(appliedFilters.motoristaId)) {
        const selectedUser = users.find((user) => user.id === appliedFilters.motoristaId);
        const selectedName = selectedUser?.name || appliedFilters.motorista;
        if (selectedName) uniqueMap.set(appliedFilters.motoristaId, selectedName);
      }
    } else {
      // Portrait: retain the previous member + full-history catalog exactly as before R2.
      const activeDriverIds = new Set(
        (allCompanyMembers || [])
          .filter((member) => {
            const hasDriverRole = member?.roles?.includes?.("driver");
            return member?.companyId === activeCompanyId &&
              member?.status === "active" &&
              hasDriverRole &&
              member?.userId;
          })
          .map((member) => member.userId),
      );

      users.forEach((user) => {
        if (activeDriverIds.has(user.id) && user.name) uniqueMap.set(user.id, user.name);
      });

      companyHistoryTrips
        .map((trip) => normalizeTrip(trip as any))
        .filter((trip) => trip.isValid)
        .forEach((trip) => {
          const historyDriverId = getCanonicalTripDriverId(trip) || "";
          const historyDriverName = getCanonicalTripDriverName(trip) || "";
          if (historyDriverId && historyDriverName && historyDriverName !== "-" && !uniqueMap.has(historyDriverId)) {
            uniqueMap.set(historyDriverId, historyDriverName);
          }
        });
    }

    return Array.from(uniqueMap.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [horizontalHistoryLayout, periodCatalogTrips, appliedFilters.motorista, appliedFilters.motoristaId, activeCompanyId, allCompanyMembers, companyHistoryTrips, users]);

  const companiesMap = React.useMemo(
    () => new Map(companies.map((company) => [company.id, company])),
    [companies],
  );
  // Motoristas para o filtro e para o nome em cada operação: os do Histórico mais os donos de operações da empresa.
  const companyDriverNames = React.useMemo(() => {
    const names = new Map<string, string>(uniqueMotoristas.map(item => [item.id, item.name]));
    if (!companyHistory) return names;
    for (const job of jobs as any[]) {
      const id = String(job.driverId || "");
      if (!id || job.companyId !== activeCompanyId || names.has(id)) continue;
      const name = users.find(user => user.id === id)?.name || job.driverName || job.motoristaName;
      if (name) names.set(id, name);
    }
    return names;
  }, [uniqueMotoristas, companyHistory, jobs, activeCompanyId, users]);
  const driverFilterOptions = React.useMemo(() => companyOperationsView
    ? [...companyDriverNames.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))
    : uniqueMotoristas, [companyOperationsView, companyDriverNames, uniqueMotoristas]);

  const getTripCompany = React.useCallback(
    (trip: TripRecord) =>
      companiesMap.get(getCanonicalTripCompanyId(trip) || ""),
    [companiesMap],
  );

  const getVisibleTripDistance = React.useCallback(
    (trip: TripRecord): number | undefined => {
      const tripCode = resolveTripSimulatorCode(trip as any, simulators as any[]);
      const simulatorSource = tripCode ? trip : getTripCompany(trip);

      if (!requiresTripDistance(simulatorSource as any, simulators as any[])) {
        return undefined;
      }

      const distance = readTripDistance(trip as any);
      return distance > 0 ? distance : undefined;
    },
    [getTripCompany, simulators],
  );

  const distanciaTotal = React.useMemo(() => {
    return canonicalHistoryTrips.reduce((total, trip) => {
      if (!trip.isValid) return total;
      const distance = getVisibleTripDistance(trip as unknown as TripRecord);
      return total + (distance || 0);
    }, 0);
  }, [canonicalHistoryTrips, getVisibleTripDistance]);

  const selectedTripDistance = selectedTrip
    ? getVisibleTripDistance(selectedTrip)
    : undefined;
  const selectedTripTrailerlessSimulator = selectedTrip
    ? isTrailerlessSimulator(selectedTrip, simulators as unknown[]) ||
      isTrailerlessSimulator(getTripCompany(selectedTrip), simulators as unknown[])
    : false;
  const selectedTripTrailerName = resolveTripTrailerName({
    trip: selectedTrip,
    trailers: trailers as unknown[],
    jobs: jobs as unknown[],
    contracts: contracts as unknown[],
  });
  const selectedTripReceiptTitle = React.useMemo(
    () => getTripReceiptOriginalTitle(selectedTrip),
    [selectedTrip],
  );
  const selectedTripReceiptUrl = useLocalTripReceipt(selectedTrip);
  // Keep an open detail sheet on the same row as its pending status changes.
  useEffect(() => {
    if (!selectedTrip) return;
    const current = canonicalHistoryTrips.find(trip => trip.id === selectedTrip.id);
    if (current && (current.offlineSyncStatus !== selectedTrip.offlineSyncStatus ||
      current.serverValidatedAt !== selectedTrip.serverValidatedAt || current.comprovanteUrl !== selectedTrip.comprovanteUrl))
      setSelectedTrip(current as unknown as TripRecord);
  }, [canonicalHistoryTrips, selectedTrip]);
  const selectedTripReceiptExpired = selectedTrip
    ? isTripReceiptExpired(selectedTrip)
    : false;
  const selectedTripIndex = React.useMemo(
    () =>
      selectedTrip
        ? canonicalHistoryTrips.findIndex((trip) => trip.id === selectedTrip.id)
        : -1,
    [canonicalHistoryTrips, selectedTrip],
  );
  const selectedTripProgress =
    canonicalHistoryTrips.length > 0 && selectedTripIndex >= 0
      ? Math.min(
          100,
          Math.max(0, ((selectedTripIndex + 1) / canonicalHistoryTrips.length) * 100),
        )
      : 0;
  // --- Image Preloading Logic ---
  useEffect(() => {
    // Notify parent when trip details are opened/closed
    if (onTripDetailsOpen) {
      onTripDetailsOpen(!!selectedTrip);
    }
    // Keep the current 15-trip window and the following 15-trip window warm.
    // This makes rapid next/previous navigation reuse decoded images rather
    // than waiting for a new request at the moment of the click.
    if (selectedTrip) {
      const idx = canonicalHistoryTrips.findIndex(t => t.id === selectedTrip.id);
      if (idx !== -1) prefetchTripImageWindow(idx);
    }
  }, [
    selectedTrip,
    canonicalHistoryTrips,
    onTripDetailsOpen,
    prefetchTripImageWindow,
  ]);

  useEffect(() => {
    setSelectedTripOptionsOpen(false);
  }, [selectedTrip?.id]);

  useEffect(() => {
    if (!selectedTripTransition || typeof window === "undefined") return;

    const timer = window.setTimeout(() => {
      setSelectedTripTransition(null);
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [selectedTripTransition]);

  useEffect(() => {
    if (!selectedTripOptionsOpen) return;

    const isInsideOptions = (event: Event) => {
      const optionsElement = selectedTripOptionsRef.current;
      if (!optionsElement) return false;

      const eventPath = event.composedPath?.();
      if (eventPath?.includes(optionsElement)) return true;

      return event.target instanceof Node && optionsElement.contains(event.target);
    };

    const handleOutsidePress = (event: Event) => {
      if (!isInsideOptions(event)) {
        setSelectedTripOptionsOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelectedTripOptionsOpen(false);
      }
    };

    const pressEvents = ["pointerdown", "mousedown", "touchstart", "click"] as const;
    pressEvents.forEach((eventName) => {
      document.addEventListener(eventName, handleOutsidePress, true);
    });
    document.addEventListener("keydown", handleEscape);

    return () => {
      pressEvents.forEach((eventName) => {
        document.removeEventListener(eventName, handleOutsidePress, true);
      });
      document.removeEventListener("keydown", handleEscape);
    };
  }, [selectedTripOptionsOpen]);
  // ------------------------------

  const formatCurrency = React.useCallback((value: number | null, currency?: string, status?: TripCurrencyStatus) => {
    return formatHistoryMoney(value, currency, status);
  }, []);

  const formatDate = React.useCallback((timestamp: any) => {
    if (!timestamp) return "";
    const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
    return formatLocalDate(date)
      .replace(". de ", " ")
      .replace(" de ", " ");
  }, []);

  const formatTime = React.useCallback((timestamp: any) => {
    if (!timestamp) return "";
    const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
    return formatLocalTime(date);
  }, []);

  // Route editing is available to every authenticated user for trips they
  // are allowed to operate: the driver owns their own trip, company admins
  // manage trips in the active company, and Senior retains global access.
  // The edit flow below sends only origem/destino; valor is never exposed.
  const canEditTrip = React.useCallback((trip: TripRecord) => {
    if (isPendingHistoryTrip(trip)) return false;
    if (!currentUser || !trip.id) return false;
    if (isSeniorAccess) return true;
    if (getCanonicalTripDriverId(trip) === currentUser.id) return true;
    return (
      activeRole === "admin" &&
      getCanonicalTripCompanyId(trip) === activeCompanyId
    );
  }, [currentUser, isSeniorAccess, activeRole, activeCompanyId]);

  const canDeleteTrip = React.useCallback((trip: TripRecord) => {
    if (isPendingHistoryTrip(trip)) return false;
    if (!currentUser) return false;
    if (isSeniorAccess) return true;
    if (activeRole === "admin") {
      return getCanonicalTripCompanyId(trip) === activeCompanyId;
    }
    if (activeRole === "driver") {
      return getCanonicalTripDriverId(trip) === currentUser.id;
    }
    return false;
  }, [currentUser, activeRole, activeCompanyId, isSeniorAccess]);

  const canModerateTrip = React.useCallback((trip: TripRecord) => {
    if (!currentUser || !getCanonicalTripDriverId(trip)) return false;
    if (isSeniorAccess) return true;
    return (
      activeRole === "admin" &&
      getCanonicalTripCompanyId(trip) === activeCompanyId
    );
  }, [currentUser, activeRole, activeCompanyId, isSeniorAccess]);

  const canSuspendTripDriver = canModerateTrip;

  const resetModerationForm = React.useCallback(() => {
    setDeletionReasons([]);
    setSuspendWithDeletion(false);
    setSuspensionDuration(24);
    setSuspensionReasons([]);
    setSuspensionMessage("");
  }, []);

  const toggleOption = React.useCallback((
    option: string,
    setter: React.Dispatch<React.SetStateAction<string[]>>,
  ) => {
    setter((current) =>
      current.includes(option)
        ? current.filter((item) => item !== option)
        : [...current, option],
    );
  }, []);

  const handleEditSelectedTrip = React.useCallback(() => {
    if (!selectedTrip || !canEditTrip(selectedTrip)) return;
    setSelectedTripOptionsOpen(false);
    setEditingTrip(selectedTrip);
  }, [canEditTrip, selectedTrip]);

  const handleDeleteSelectedTrip = React.useCallback(() => {
    if (!selectedTrip || !canDeleteTrip(selectedTrip)) return;
    resetModerationForm();
    setSelectedTripOptionsOpen(false);
    setDeletingTrip(selectedTrip);
  }, [canDeleteTrip, resetModerationForm, selectedTrip]);

  const handleSuspendSelectedTripDriver = React.useCallback(() => {
    if (!selectedTrip || !canSuspendTripDriver(selectedTrip)) return;
    resetModerationForm();
    setSelectedTripOptionsOpen(false);
    setSuspendingTrip(selectedTrip);
  }, [canSuspendTripDriver, resetModerationForm, selectedTrip]);

  const handleSelectedTripStep = React.useCallback(
    (direction: -1 | 1) => {
      if (selectedTripIndex === -1) return;

      const nextIndex = selectedTripIndex + direction;
      if (nextIndex < 0 || nextIndex >= canonicalHistoryTrips.length) return;

      setSelectedTripOptionsOpen(false);
      setSelectedTripTransition((current) => ({
        direction,
        token: (current?.token || 0) + 1,
      }));
      setSelectedTrip(canonicalHistoryTrips[nextIndex] as any);
    },
    [canonicalHistoryTrips, selectedTripIndex],
  );

  const isTripSwipeIgnoredTarget = React.useCallback((target: EventTarget | null) => {
    if (!(target instanceof Element)) return false;

    return Boolean(
      target.closest(
        "button, [role='button'], a, input, textarea, select, [contenteditable='true'], [data-no-swipe='true']",
      ),
    );
  }, []);

  const confirmDeleteTrip = async () => {
    if (!deletingTrip || moderationBusy) return;

    const tripToDelete = deletingTrip;
    const isModeratedDeletion = canModerateTrip(tripToDelete);
    if (isModeratedDeletion && deletionReasons.length === 0) {
      toast.error("Selecione ao menos um motivo para excluir a viagem.");
      return;
    }
    if (
      isModeratedDeletion &&
      suspendWithDeletion &&
      suspensionReasons.length === 0
    ) {
      toast.error("Selecione ao menos um motivo para a suspensão.");
      return;
    }

    const driverId = getCanonicalTripDriverId(tripToDelete);
    const companyId = getCanonicalTripCompanyId(tripToDelete) || activeCompanyId || "";
    const tripNumber =
      tripNumberById.get(String(tripToDelete.id)) ??
      (tripToDelete as any).tripNumber ??
      (tripToDelete as any).numeroViagem;

    if (!driverId) {
      toast.error("Não foi possível identificar o motorista desta viagem.");
      return;
    }

    setModerationBusy(true);
    setDeletedTripIds((prev) => new Set(prev).add(tripToDelete.id));
    setDeletingTrip(null);
    setSelectedTrip(null);
    setSelectedTripTransition(null);

    try {
      if (isModeratedDeletion) {
        await deleteTripWithModeration({
          tripId: tripToDelete.id,
          driverId,
          companyId,
          tripNumber: String(tripNumber ?? tripToDelete.id.slice(0, 8)),
          tripDateLabel: formatDate(
            (tripToDelete as any).metricDate || getTripDisplayDate(tripToDelete as any),
          ),
          tripValue: Number((tripToDelete as any).normalizedValor ?? parseTripValue(tripToDelete.valor)),
          tripCurrency: (tripToDelete as any).normalizedCurrency || (tripToDelete as any).currency,
          tripCurrencyStatus: (tripToDelete as any).currencyStatus,
          tripCurrencySource: (tripToDelete as any).currencySource,
          reasons: deletionReasons,
          suspension: suspendWithDeletion
            ? {
                driverId,
                companyId,
                tripId: tripToDelete.id,
                durationHours: suspensionDuration,
                reasons: suspensionReasons,
                message: suspensionMessage,
              }
            : null,
        });
      } else {
        await canonicalTripCommandService.deleteTrip(tripToDelete.id);
      }

      await canonicalTripCommandService.markTripDeleted(tripToDelete.id);
      removeTripHistoryOptimistically(
        { userId: driverId, companyId },
        tripToDelete.id,
      );

      if (tripToDelete.jobId) {
        try {
          await canonicalTripOperationService.syncJobProgress(tripToDelete.jobId);
        } catch (progressError) {
          console.warn(
            "A exclusão foi concluída, mas o progresso da operação não pôde ser reconciliado imediatamente.",
            progressError,
          );
        }
      }

      toast.success(
        isModeratedDeletion
          ? suspendWithDeletion
            ? "Viagem excluída, motorista notificado e suspensão aplicada."
            : "Viagem excluída e motorista notificado."
          : "Viagem excluída com sucesso.",
      );
      resetModerationForm();
    } catch (error: any) {
      console.error("Erro ao moderar exclusão de viagem:", error);
      setDeletedTripIds((prev) => {
        const next = new Set(prev);
        next.delete(tripToDelete.id);
        return next;
      });
      const denied = String(error?.code || error?.message || "").includes("permission-denied");
      toast.error(denied
        ? "Exclusão negada pelo servidor. A viagem foi preservada; verifique as regras de acesso publicadas."
        : error?.message || (isModeratedDeletion
          ? "Não foi possível excluir a viagem e concluir a notificação."
          : "Não foi possível excluir a viagem."));
    } finally {
      setModerationBusy(false);
    }
  };

  const confirmDriverSuspension = async () => {
    if (!suspendingTrip || moderationBusy) return;
    if (suspensionReasons.length === 0) {
      toast.error("Selecione ao menos um motivo para a suspensão.");
      return;
    }

    const driverId = getCanonicalTripDriverId(suspendingTrip);
    const companyId =
      getCanonicalTripCompanyId(suspendingTrip) || activeCompanyId || "";
    if (!driverId) {
      toast.error("Não foi possível identificar o motorista desta viagem.");
      return;
    }

    setModerationBusy(true);
    try {
      await applyDriverSuspension({
        driverId,
        companyId,
        tripId: suspendingTrip.id,
        durationHours: suspensionDuration,
        reasons: suspensionReasons,
        message: suspensionMessage,
      });
      toast.success("Suspensão aplicada e motorista notificado.");
      setSuspendingTrip(null);
      resetModerationForm();
    } catch (error: any) {
      console.error("Erro ao suspender motorista:", error);
      toast.error(error?.message || "Não foi possível aplicar a suspensão.");
    } finally {
      setModerationBusy(false);
    }
  };

  // 1.0.716: sem "Todo o período" a Atividade lê só o mês escolhido; a lista oferece os últimos 12 meses (além dos meses
  // das viagens já lidas), para que meses anteriores continuem acessíveis sem baixar o histórico inteiro.
  const activityMonths = React.useMemo(() => {
    if (!compactDriverView) return [];
    const loaded = driverMonthOptions(filterAndSortTripHistory(identityNormalizedHistoryTrips, { periodPreset: "todos", includePending: true }), new Date(), { includePending: true });
    const known = new Set(loaded.map(month => month.id));
    const [year, month] = driverDayKey(new Date()).slice(0, 7).split("-").map(Number);
    const recent = Array.from({ length: 12 }, (_, index) => {
      const date = new Date(Date.UTC(year, month - 1 - index, 15, 12));
      return { id: date.toISOString().slice(0, 7), label: driverDateLabel(date, { month: "long", year: "numeric" }) };
    }).filter(item => !known.has(item.id));
    return [...loaded, ...recent].sort((a, b) => b.id.localeCompare(a.id));
  }, [compactDriverView, identityNormalizedHistoryTrips]);
  const currentMonth = driverDayKey(new Date()).slice(0, 7);
  const appliedMonth = appliedFilters.periodoInicio.slice(0, 7);
  const appliedMonthRange = driverMonthRange(appliedMonth);
  const selectedActivityMonth = appliedFilters.periodoPreset === "mes" || appliedFilters.periodoPreset === "todos" ? currentMonth
    : appliedFilters.periodoPreset === "data" && appliedMonthRange?.start === appliedFilters.periodoInicio && appliedMonthRange?.end === appliedFilters.periodoFim
      ? appliedMonth : "custom";

  // 1.0.716: nome curto do período aplicado, ao lado dos botões da lista (antes não aparecia em lugar nenhum).
  const activityPeriodLabel = React.useMemo(() => {
    const preset = appliedFilters.periodoPreset;
    const monthLabel = (date: Date) => {
      const name = driverDateLabel(date, { month: "long" });
      return `${name.charAt(0).toUpperCase()}${name.slice(1, 3)} ${driverDateLabel(date, { year: "numeric" })}`;
    };
    if (preset === "hoje") return "Hoje";
    if (preset === "semana") return "Esta semana";
    if (preset === "data") {
      const { periodoInicio: start, periodoFim: end } = appliedFilters;
      const range = driverMonthRange(start.slice(0, 7));
      if (range && range.start === start && range.end === end) return monthLabel(new Date(`${start.slice(0, 7)}-15T12:00:00Z`));
      const day = (value: string) => value ? value.slice(8, 10) + "/" + value.slice(5, 7) : "…";
      if (start || end) return `${day(start)} – ${day(end)}`;
    }
    return monthLabel(new Date());
  }, [appliedFilters]);

  // 1.0.712: o mesmo card do Histórico de Viagens na Atividade do motorista e no Histórico da empresa (antes a Atividade tinha uma lista própria).
  const renderTripCard = (trip: (typeof finalTrips)[number]) => {
    const tripCompanyId =
      trip.empresaId ||
      (trip as any).companyId ||
      (trip as any).company_id;
    const comp = companiesMap.get(tripCompanyId);
    const tripTrailerlessSimulator =
      isTrailerlessSimulator(trip, simulators as unknown[]) ||
      isTrailerlessSimulator(comp, simulators as unknown[]);
    const isExpanded = expandedTrips.has(trip.id);

    return (
      <TripListItem
        key={trip.id}
        trip={trip as any}
        comp={comp}
        isExpanded={isExpanded}
        toggleExpand={toggleExpand}
        setSelectedTrip={setSelectedTrip}
        setEditingTrip={setEditingTrip}
        setDeletingTrip={(targetTrip) => {
          resetModerationForm();
          setDeletingTrip(targetTrip);
        }}
        setSuspendingTrip={(targetTrip) => {
          resetModerationForm();
          setSuspendingTrip(targetTrip);
        }}
        canEdit={canEditTrip(trip as any)}
        canDelete={canDeleteTrip(trip as any)}
        canSuspend={canSuspendTripDriver(trip as any)}
        formatCurrency={formatCurrency}
        formatDate={formatDate}
        formatTime={formatTime}
        tripNumber={tripNumberById.get(String(trip.id))}
        operationCounterLabel={operationCounterById.get(String(trip.id))?.label}
        distanceKm={getVisibleTripDistance(trip as any)}
        showTrailer={!tripTrailerlessSimulator}
        trailerName={resolveTripTrailerName({
          trip: trip as any,
          trailers: trailers as unknown[],
          jobs: jobs as unknown[],
          contracts: contracts as unknown[],
        })}
        showSendStatus={compactDriverView}
      />
    );
  };

  return (
    <div
      data-nvu-history-mode={compactDriverView ? "activity" : "trips"}
      data-nvu-history-summary={hideFloatingSummary || compactDriverView ? "hidden" : "visible"}
      data-gx-root={gxRoot(gestaoPortrait)}
      className={cn(
        "nvu-trip-history flex flex-col w-full relative",
        gestaoPortrait && "nvu-gx-scope",
        compactDriverView || hideFloatingSummary ? "pb-0" : !embeddedJob && !isInsideAdminTab
          ? "w-full max-w-7xl mx-auto min-h-[calc(100vh-64px)] bg-gray-50/50 dark:bg-nvu-page pb-6"
          : "pb-24" // Extra padding for the fixed footer in tab view
      )}
    >
      {gestaoPortrait && <GestaoThemeMarker />}
      {compactDriverView && <div className="nvu-driver-activity-controls">
        <ModalSelect title="Período das viagens" description="Escolha o mês das viagens."
          className="nvu-driver-period-select" icon={<CalendarIcon size={16} aria-hidden="true" />}
          value={selectedActivityMonth} onChange={event => {
            const range = driverMonthRange(event.target.value);
            if (!range) return;
            const filters = { ...appliedFilters, periodoPreset: "data", periodoInicio: range.start, periodoFim: range.end };
            setPendingFilters(filters); setAppliedFilters(filters);
          }}>
            {selectedActivityMonth === "custom" && <option value="custom" disabled>Filtro personalizado</option>}
            {activityMonths.map(month => <option value={month.id} key={month.id}>{month.label}</option>)}
        </ModalSelect>
        <button type="button" className="nvu-driver-filter-toggle" aria-expanded={showFilters}
          onClick={() => { setPendingFilters(appliedFilters); setShowFilters(value => !value); }}><Settings2 size={17} />Filtros</button>
      </div>}
      {/* Header Section */}
      {(!hideHeader || !hideHeaderActions) && (
      <div className={cn(companyHistory && "nvu-company-history-heading", "nvu-trip-history-header flex items-start mb-4 pt-2", hideHeader ? "justify-end" : "justify-between")}>
        {!hideHeader && (
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center gap-2">
              {!isInsideAdminTab && (
                <button
                  onClick={() =>
                    handleSafeRouteBack(navigate, "/driver/profile", {
                      profileTab: "operations",
                    })
                  }
                  className="p-1 -ml-1 text-gray-700 dark:text-nvu-text-soft hover:bg-gray-100 dark:hover:bg-nvu-surface rounded-lg transition-colors"
                >
                  <ArrowLeft size={20} className="stroke-[2.5]" />
                </button>
              )}
              <h1 className="nvu-rota-title text-lg md:text-xl font-bold text-gray-900 dark:text-white tracking-tight">
                {companyHistory ? "Atividade" : "Histórico"}
              </h1>
            </div>
            {companyHistory && <>
              <p className="nvu-page-description text-slate-500 dark:text-nvu-muted">Viagens e operações da sua empresa.</p>
              <div className="nvu-company-report-identity"><WorkspaceProfileCover scope="company" compact/></div>
              <div className="nvu-driver-tabs nvu-company-activity-tabs" aria-label="Tipo de atividade">
                <button type="button" aria-pressed={companyActivityView === "trips"} onClick={() => setCompanyActivityView("trips")}>Viagens</button>
                <button type="button" aria-pressed={companyActivityView === "operations"} onClick={() => setCompanyActivityView("operations")}>Operações</button>
              </div>
            </>}
            {!hideDriverFilter && (
              <div className="nvu-trip-history-driver-filter flex items-center pl-8 mt-1.5">
                <div className="flex items-center bg-transparent border border-gray-200 dark:border-nvu-line rounded-lg px-2 py-0.5 hover:bg-gray-50 dark:hover:bg-nvu-surface transition-colors max-w-[160px] sm:max-w-[200px]">
                  <ModalSelect title="Filtrar por motorista"
                    value={pendingFilters.motoristaId}
                    onChange={(e) => {
                      const selectedId = e.target.value;
                      const selectedMotorista = driverFilterOptions.find(m => m.id === selectedId);
                      const selectedName = selectedMotorista ? selectedMotorista.name : "";
                      setPendingFilters({ ...pendingFilters, motoristaId: selectedId, motorista: selectedName });
                      setAppliedFilters({ ...appliedFilters, motoristaId: selectedId, motorista: selectedName });
                    }}
                    className="border-0 bg-transparent p-0 text-[11px] sm:text-[12px] font-semibold text-gray-700 dark:bg-transparent dark:text-nvu-text-soft outline-none cursor-pointer truncate w-full"
                  >
                    <option value="" className="bg-white dark:bg-nvu-surface">
                      Todos os Motoristas
                    </option>
                    {driverFilterOptions.map((m) => (
                      <option
                        key={m.id}
                        value={m.id}
                        className="bg-white dark:bg-nvu-surface"
                      >
                        {m.name}
                      </option>
                    ))}
                  </ModalSelect>
                </div>
              </div>
            )}
          </div>
        )}
        {!hideHeaderActions && (
        <div className="nvu-trip-history-header-actions flex items-center gap-4 mt-1 mr-2">
          {!embeddedJob && !compactDriverView && (
            <button type="button" data-testid="history-period-chip" className="nvu-history-period-chip"
              aria-label={`Período: ${activityPeriodLabel}. Alterar período`}
              onClick={() => { setPendingFilters(appliedFilters); setShowFilters(value => !value); }}>
              <CalendarIcon size={13} aria-hidden="true" /><span>{activityPeriodLabel}</span>
            </button>
          )}
          {!companyOperationsView && <button
            onClick={() => {
              if (expandedTrips.size > 0) {
                setExpandedTrips(new Set());
              } else {
                setExpandedTrips(new Set(finalTrips.map((t) => t.id)));
              }
            }}
            title={expandedTrips.size > 0 ? "Recolher Todos" : "Expandir Todos"}
            className="flex justify-center items-center text-gray-400 hover:text-gray-600 dark:text-nvu-muted dark:hover:text-nvu-text-soft transition-colors"
          >
            {expandedTrips.size > 0 ? (
              <ChevronsDownUp size={18} className="stroke-[2.5]" />
            ) : (
              <ChevronsUpDown size={18} className="stroke-[2.5]" />
            )}
          </button>}
          {!embeddedJob && (
            <button
              onClick={() => setShowFilters(!showFilters)}
              className={cn(
                "flex justify-center items-center transition-colors",
                showFilters
                  ? "text-blue-600 dark:text-blue-400"
                  : "text-gray-400 hover:text-gray-600 dark:text-nvu-muted dark:hover:text-nvu-text-soft",
              )}
            >
              <Settings2 size={18} className="stroke-[2.5]" />
            </button>
          )}
        </div>
        )}
      </div>
      )}

      {/* Filter Card inline */}
      {showFilters && !embeddedJob && (
        <div className="nvu-trip-history-filter-panel bg-white dark:bg-nvu-surface border border-gray-200 dark:border-nvu-line rounded-xl p-3 mb-5 shadow-sm flex flex-col gap-3 animate-in fade-in slide-in-from-top-2 duration-200">
          <div className="nvu-trip-history-period-options">
            <label className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider mb-1 block">
              Período
            </label>
            <div className="flex bg-gray-100/80 dark:bg-nvu-surface/80 p-0.5 rounded-lg overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
              {[
                { id: "hoje", label: "Hoje" },
                { id: "semana", label: "Esta Semana" },
                { id: "mes", label: "Esse mês" },
                { id: "data", label: "Data" },
              ].map((preset) => (
                <button
                  key={preset.id}
                  onClick={() =>
                    setPendingFilters({ ...pendingFilters, periodoPreset: preset.id })
                  }
                  className={cn(
                    "flex-1 px-2 py-1 text-[11px] font-semibold rounded-md transition-all whitespace-nowrap",
                    pendingFilters.periodoPreset === preset.id
                      ? "bg-white dark:bg-nvu-strip text-gray-900 dark:text-white shadow-sm"
                      : "text-gray-500 dark:text-nvu-muted hover:text-gray-700 dark:hover:text-nvu-text hover:bg-black/5 dark:hover:bg-white/5",
                  )}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {pendingFilters.periodoPreset === "data" && (
            <div className="nvu-trip-history-date-range pt-2 animate-in fade-in duration-200 flex justify-center">
              <DateRangeCalendar
                startDate={
                  pendingFilters.periodoInicio
                    ? new Date(pendingFilters.periodoInicio + "T12:00:00")
                    : null
                }
                endDate={
                  pendingFilters.periodoFim
                    ? new Date(pendingFilters.periodoFim + "T12:00:00")
                    : null
                }
                onChange={(start, end) =>
                  setPendingFilters({
                    ...pendingFilters,
                    periodoInicio: start
                      ? start.toISOString().split("T")[0]
                      : "",
                    periodoFim: end ? end.toISOString().split("T")[0] : "",
                  })
                }
              />
            </div>
          )}
          <button
            onClick={() => {
              setAppliedFilters(pendingFilters);
              setShowFilters(false);
            }}
            className="nvu-trip-history-filter-apply w-full mt-2 bg-blue-600 hover:bg-blue-700 text-white text-[13px] font-semibold py-2 px-4 rounded-lg transition-colors flex items-center justify-center gap-2"
          >
            Aplicar Filtros
          </button>
        </div>
      )}

      {companyOperationsView ? (
        <CompanyOperationHistory companyId={String(activeCompanyId || "")} trips={periodOperationTrips as any[]}
          driverId={appliedFilters.motoristaId || undefined} driverNames={companyDriverNames}
          period={{ periodPreset: appliedFilters.periodoPreset, customStartDate: appliedFilters.periodoInicio, customEndDate: appliedFilters.periodoFim }} />
      ) : <>
      {/* List Section */}
      {pendingProTrips.some(trip => ["FAILED", "AUTH_REQUIRED", "PERMISSION_PAUSED"].includes(trip.queueStatus)) && (
        <section className="mb-4 rounded-2xl border border-amber-300/70 bg-amber-50 p-4 text-slate-800 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-nvu-text" aria-label="Viagens Pro salvas neste aparelho">
          <h3 className="text-sm font-bold">Viagens Pro salvas neste aparelho</h3>
          <p className="mt-1 text-xs text-amber-800 dark:text-amber-200">Há {pendingProTrips.length} {pendingProTrips.length === 1 ? "viagem salva" : "viagens salvas"} neste aparelho. O ranking será atualizado após a confirmação do servidor.</p>
          {pendingProTrips.filter(trip => ["FAILED", "AUTH_REQUIRED", "PERMISSION_PAUSED"].includes(trip.queueStatus)).map((trip) => {
            const diagnostic = buildSafeProAttemptDiagnostic(trip, currentUser?.id, pendingProOwnerAuthenticated, diagnosticOwnerDriverIds);
            const presentation = presentProPendingTrip(trip);
            return (
              <div key={trip.attemptId} className="mt-3 rounded-xl bg-white/80 px-3 py-2 dark:bg-nvu-page/70">
                <div className="text-sm font-semibold">{trip.origin} → {trip.destination}</div>
                <div className="text-xs">Ganhos {formatHistoryMoney(trip.amountCents / 100, trip.currency)}</div>
                <div className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">{presentation.label ? presentation.label : trip.queueStatus === "FAILED" ? "Registro exige revisão; recibo preservado" : trip.queueStatus === "PERMISSION_PAUSED" ? "Envio pausado por permissão; evidência local disponível" : trip.queueStatus === "AUTH_REQUIRED" ? "Autenticação Google necessária" : trip.queueStatus === "SENDING" ? "Enviando sua viagem…" : navigator.onLine ? "Aguardando nova tentativa automática" : "Aguardando rede para o registro"}</div>
                {presentation.failureMessage && <div className="mt-1 text-[11px] text-slate-600 dark:text-nvu-muted">Motivo da última tentativa: {presentation.failureMessage}</div>}
                {presentation.hint && <div className="mt-1 text-[11px] text-amber-800 dark:text-amber-200">{presentation.hint}</div>}
                {diagnostic && <ProAttemptDiagnosticDetails diagnostic={diagnostic} onCopy={(safeDiagnostic) => {
                  void copySafeDiagnosticToClipboard(safeDiagnostic)
                    .then(() => toast.success("Diagnóstico seguro copiado."))
                    .catch(() => toast.error("Não foi possível copiar o diagnóstico seguro."));
                }} />}
                {(trip.queueStatus === "AUTH_REQUIRED" || String(trip.lastQueueError || "").includes("Autenticação nativa não corresponde")) && currentUser?.id === trip.driverId && <ProPendingAuthButton driverId={trip.driverId} attemptIds={[trip.attemptId]} />}
                {canShowProPendingRetry(trip, currentUser?.id, navigator.onLine)
                  && <ProPendingRetryButton attemptId={trip.attemptId} recoverContract={presentation.recoveryAvailable} integrityReview={presentation.integrityReview} />}
              </div>
            );
          })}
        </section>
      )}
      <div
        className={cn(
          "flex flex-col gap-3 md:gap-5 w-full",
          compactDriverView || hideFloatingSummary ? "pb-0 px-0" : "pb-4 px-0",
          !compactDriverView && "nvu-trip-history-list nvu-company-fill"
        )}
      >
        {!embeddedJob && !compactDriverView && <HistoryReadCoverageNotice
          coverage={historyCoverage} hasError={Boolean(historyError)} error={historyError}
          backgroundRefresh={Boolean(historyReadyFromHook || hasHistoryOverride)}
          readCoverage={historyReadCoverage} nativeQueueDiagnostics={nativeQueueDiagnostics}
          nativeOwnerAuthenticated={pendingProOwnerAuthenticated}
          authenticatedUserId={currentUser?.id}
          authorizedDriverIds={diagnosticOwnerDriverIds}
        />}
        {(embeddedJob || !hasHistoryOverride) && activeCompanyId && <FailedHistoryRegistrationRecovery companyId={activeCompanyId} jobId={embeddedJob?.id} refreshKey={historyReadCoverage} onlyFailures />}

        {loading && finalTrips.length === 0 ? (
          <TripHistorySkeleton />
        ) : finalTrips.length === 0 ? (
          <div className="text-center p-8 text-gray-500 bg-white dark:bg-nvu-surface rounded-2xl border border-gray-100 dark:border-nvu-line">
            {pendingProTrips.length > 0
              ? "As viagens acima estão salvas no aparelho e aguardam confirmação do servidor."
              : "Nenhum histórico de viagens encontrado."}
          </div>
        ) : compactDriverView ? (
          <div className="nvu-driver-activity-cards flex flex-col gap-3">
            {finalTrips.map(trip => renderTripCard(trip))}
          </div>
        ) : (
          <>
            {finalTrips.map(trip => renderTripCard(trip))}
          </>
        )}
        {compactDriverView ? <>
          {hasMore && <button type="button" className="nvu-driver-more-trips"
            onClick={() => setVisibleTripCount(value => Math.min(value + 30, canonicalHistoryTrips.length))}>Ver mais viagens</button>}
          {totalViagens > 0 && <p className="nvu-driver-trip-count">{finalTrips.length} de {totalViagens} viagens no período</p>}
        </> : <div ref={observerTarget} className="h-10 w-full shrink-0" />}
      </div>

      {/* Fixed Bottom Summary Bar */}
      </>}

      {!hideFloatingSummary && !compactDriverView && !companyOperationsView && (!hideHeader || embeddedJob || isInsideAdminTab) && (
        <div className="nvu-trip-history-summary fixed bottom-6 md:bottom-8 z-30 flex flex-col items-end pointer-events-none right-4 md:right-8 pb-[env(safe-area-inset-bottom,0px)]">
          {operationSummaryJob && (
            <OperationResultModal
              id={summaryId}
              status="in_progress"
              isOpen={isSummaryExpanded}
              onClose={() => setIsSummaryExpanded(false)}
              resultData={operationSummaryData}
            />
          )}
          {/* Expanded Summary Card */}
          {!operationSummaryJob && <div
            id={summaryId}
            role="region"
            aria-label="Resumo financeiro e de viagens"
            aria-hidden={!isSummaryExpanded}
            className={cn(
              "bg-white dark:bg-nvu-strip rounded-xl border border-gray-100 dark:border-nvu-line shadow-[0_8px_24px_-8px_rgba(0,0,0,0.15)] transition-all duration-300 overflow-hidden pointer-events-auto origin-bottom-right mb-3",
              isSummaryExpanded
                ? "w-[min(78vw,15rem)] max-h-[min(70vh,500px)] overflow-y-auto opacity-100 scale-100"
                : "max-w-0 max-h-0 opacity-0 scale-95",
            )}
          >
            <div className="flex flex-col gap-px bg-gray-100 dark:bg-nvu-surface/80">
              <div className="bg-gray-50/50 dark:bg-nvu-strip px-3.5 py-2.5 flex flex-col min-w-0">
                <span className="text-[10px] uppercase tracking-wider font-semibold text-gray-500 dark:text-nvu-muted mb-0.5">
                  Viagens
                </span>
                <span className="text-[16px] font-bold text-gray-900 dark:text-white leading-tight">
                  {totalViagens}
                </span>
              </div>
              <div className="bg-gray-50/50 dark:bg-nvu-strip px-3.5 py-2.5 flex flex-col min-w-0">
                <span className="text-[10px] uppercase tracking-wider font-semibold text-gray-500 dark:text-nvu-muted mb-0.5">
                  Ganhos
                </span>
                <div className="text-[16px] leading-tight">
                  <HistoryMoneySummary groups={ganhosPorMoeda} totalEligibleTrips={totalViagens} />
                </div>
              </div>
              {distanciaTotal > 0 && (
                <div className="bg-gray-50/50 dark:bg-nvu-strip px-3 py-2.5 flex flex-row items-center gap-3 border-t border-gray-100 dark:border-nvu-line">
                  <Route size={18} className="text-gray-500" />
                  <div className="flex flex-col">
                    <span className="text-[10px] uppercase tracking-wider font-semibold text-gray-500 dark:text-nvu-muted">
                      Distância percorrida
                    </span>
                    <span className="text-[15px] font-bold text-gray-900 dark:text-white">
                      {distanciaTotal.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>}

          {/* Toggle Button */}
          <button
            type="button"
            aria-expanded={isSummaryExpanded}
            aria-controls={summaryId}
            aria-haspopup={operationSummaryJob ? "dialog" : undefined}
            aria-label={operationSummaryJob ? (isSummaryExpanded ? "Fechar resumo da operação" : "Abrir resumo da operação em andamento") : (isSummaryExpanded ? "Recolher resumo de viagens e ganhos" : "Expandir resumo de viagens e ganhos")}
            onClick={() => {
              setSummaryNow(Date.now());
              setIsSummaryExpanded((expanded) => !expanded);
            }}
            className="w-10 h-10 rounded-xl shadow-[0_4px_12px_rgba(0,0,0,0.12)] flex items-center justify-center transition-all pointer-events-auto bg-white dark:bg-nvu-strip text-gray-700 dark:text-nvu-text hover:bg-gray-50 dark:hover:bg-nvu-strip border border-gray-200/60 dark:border-nvu-line"
          >
            <ChevronUp
              size={20}
              className={cn(
                "transition-transform duration-300",
                isSummaryExpanded && "rotate-180",
              )}
            />
          </button>
        </div>
      )}

      {/* Modal Detailed View */}
      {selectedTrip &&
        (() => {
          const selectedTripNumber = tripNumberById.get(String(selectedTrip.id));
          const selectedOperationCounter = operationCounterById.get(String(selectedTrip.id));
          const canEditSelectedTrip = canEditTrip(selectedTrip);
          const canDeleteSelectedTrip = canDeleteTrip(selectedTrip);
          const canSuspendSelectedTrip = canSuspendTripDriver(selectedTrip);
          const canManageSelectedTrip =
            canEditSelectedTrip || canDeleteSelectedTrip || canSuspendSelectedTrip;

          const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
            if (event.touches.length !== 1) return;
            if (isTripSwipeIgnoredTarget(event.target)) return;

            const touch = event.touches[0];
            selectedTripSwipeRef.current = {
              active: true,
              startX: touch.clientX,
              startY: touch.clientY,
            };
          };

          const handleTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
            if (!selectedTripSwipeRef.current.active || event.touches.length !== 1) return;

            const touch = event.touches[0];
            const deltaX = touch.clientX - selectedTripSwipeRef.current.startX;
            const deltaY = touch.clientY - selectedTripSwipeRef.current.startY;

            if (Math.abs(deltaY) > Math.abs(deltaX) * 1.25) {
              selectedTripSwipeRef.current.active = false;
            }
          };

          const handleTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
            if (!selectedTripSwipeRef.current.active) return;

            const touch = event.changedTouches[0];
            selectedTripSwipeRef.current.active = false;
            if (!touch) return;

            const deltaX = touch.clientX - selectedTripSwipeRef.current.startX;
            const deltaY = touch.clientY - selectedTripSwipeRef.current.startY;

            if (Math.abs(deltaX) < 60 || Math.abs(deltaX) < Math.abs(deltaY) * 1.25) return;
            handleSelectedTripStep(deltaX < 0 ? 1 : -1);
          };

          const handleTouchCancel = () => {
            selectedTripSwipeRef.current.active = false;
          };

          return (
            <ModalPortal label="Detalhes da viagem" onClose={() => { setSelectedTrip(null); }}><div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 md:p-4 bg-gray-900/40 backdrop-blur-sm sm:pb-8">
              <div
                data-nvu-trip-modal="details" className="nvu-viewport-modal-card bg-white dark:bg-nvu-surface w-full max-w-md rounded-t-3xl sm:rounded-2xl shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
                style={{ touchAction: "pan-y" }}
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
                onTouchCancel={handleTouchCancel}
              >
                <div className="px-5 py-4 border-b border-gray-100 dark:border-nvu-line sticky top-0 bg-white dark:bg-nvu-surface z-10">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                    <h3 className="font-bold text-gray-900 dark:text-white text-[14px] sm:text-[15px] shrink-0">
                      Detalhes da Viagem
                    </h3>
                    {selectedTripNumber !== undefined && (
                      <div
                        className="flex items-center justify-center min-w-8 h-8 px-2 rounded-lg bg-gray-100 dark:bg-nvu-surface/80 text-[12px] font-bold text-gray-700 dark:text-nvu-text-soft border border-gray-200/70 dark:border-nvu-line shrink-0"
                        aria-label={`Viagem número ${selectedTripNumber}`}
                        title={`Viagem ${selectedTripNumber}`}
                      >
                        {selectedTripNumber.toString().padStart(2, "0")}
                      </div>
                    )}
                    {canManageSelectedTrip && (
                      <div ref={selectedTripOptionsRef} className="relative shrink-0">
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            setSelectedTripOptionsOpen((isOpen) => !isOpen);
                          }}
                          aria-haspopup="menu"
                          aria-expanded={selectedTripOptionsOpen}
                          title="Opções da viagem"
                          className="w-8 h-8 rounded-lg border border-gray-200 dark:border-nvu-line bg-white dark:bg-nvu-surface text-gray-600 dark:text-nvu-text-soft flex items-center justify-center hover:bg-gray-50 dark:hover:bg-nvu-surface transition-colors"
                        >
                          <MoreVertical size={16} />
                        </button>
                        {selectedTripOptionsOpen && (
                          <div
                            role="menu"
                            className="absolute left-0 top-10 z-20 w-48 overflow-hidden rounded-xl border border-gray-200 dark:border-nvu-line bg-white dark:bg-nvu-surface shadow-lg"
                          >
                            {canEditSelectedTrip && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={handleEditSelectedTrip}
                                className="w-full px-3 py-2.5 text-left text-[13px] font-semibold text-gray-700 dark:text-nvu-text hover:bg-gray-50 dark:hover:bg-nvu-surface flex items-center gap-2 transition-colors"
                              >
                                <Pencil size={13} />
                                Editar rota
                              </button>
                            )}
                            {canSuspendSelectedTrip && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={handleSuspendSelectedTripDriver}
                                className="w-full px-3 py-2.5 text-left text-[13px] font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-500/10 flex items-center gap-2 transition-colors"
                              >
                                <ShieldAlert size={13} />
                                Suspender motorista
                              </button>
                            )}
                            {canDeleteSelectedTrip && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={handleDeleteSelectedTrip}
                                className="w-full px-3 py-2.5 text-left text-[13px] font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 flex items-center gap-2 transition-colors"
                              >
                                <Trash2 size={13} />
                                Excluir
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => handleSelectedTripStep(-1)}
                      disabled={selectedTripIndex <= 0}
                      className={cn(
                        "p-1.5 rounded-lg border transition-colors",
                        selectedTripIndex <= 0
                          ? "text-gray-300 border-gray-100 bg-gray-50/50 dark:border-nvu-line/50 dark:text-gray-700" 
                          : "text-gray-600 border-gray-200 hover:bg-gray-50 dark:border-nvu-line dark:text-nvu-text-soft dark:hover:bg-nvu-surface"
                      )}
                    >
                      <ChevronLeft size={16} />
                    </button>
                    <button
                      onClick={() => handleSelectedTripStep(1)}
                      disabled={selectedTripIndex === -1 || selectedTripIndex >= canonicalHistoryTrips.length - 1}
                      className={cn(
                        "p-1.5 rounded-lg border transition-colors",
                        selectedTripIndex === -1 || selectedTripIndex >= canonicalHistoryTrips.length - 1
                          ? "text-gray-300 border-gray-100 bg-gray-50/50 dark:border-nvu-line/50 dark:text-gray-700" 
                          : "text-gray-600 border-gray-200 hover:bg-gray-50 dark:border-nvu-line dark:text-nvu-text-soft dark:hover:bg-nvu-surface"
                      )}
                    >
                      <ChevronRight size={16} />
                    </button>
                    <button
                      onClick={() => {
                        setSelectedTripOptionsOpen(false);
                        setSelectedTripTransition(null);
                        setSelectedTrip(null);
                      }}
                      className="p-2 -mr-2 text-gray-400 hover:text-gray-600 dark:hover:text-nvu-text hover:bg-gray-50 dark:hover:bg-nvu-surface rounded-full transition-colors"
                    >
                      <X size={20} />
                    </button>
                  </div>
                  </div>
                  {canonicalHistoryTrips.length > 1 && selectedTripIndex >= 0 && (
                    <div className="mt-3" aria-live="polite">
                      <div className="flex items-center justify-between gap-3 text-[10px] font-bold uppercase tracking-[0.14em] text-gray-400 dark:text-nvu-muted">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 transition-colors duration-200",
                            selectedTripTransition
                              ? "text-gray-700 dark:text-nvu-text"
                              : "text-gray-400 dark:text-nvu-muted",
                          )}
                        >
                          {selectedTripTransition?.direction === -1 && <ChevronLeft size={12} />}
                          {selectedTripTransition
                            ? selectedTripTransition.direction === 1
                              ? "Avançou"
                              : "Voltou"
                            : "Navegação"}
                          {selectedTripTransition?.direction === 1 && <ChevronRight size={12} />}
                        </span>
                        <span>
                          Viagem {selectedTripIndex + 1} de {canonicalHistoryTrips.length}
                        </span>
                      </div>
                      <div className="relative mt-2 h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-nvu-surface">
                        <div
                          className={cn(
                            "h-full rounded-full transition-[width,background-color] duration-300 ease-out",
                            selectedTripTransition
                              ? "bg-gray-900 dark:bg-gray-100"
                              : "bg-gray-400/70 dark:bg-gray-600",
                          )}
                          style={{ width: `${selectedTripProgress}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="nvu-modal-body p-3 sm:p-4 overflow-y-auto w-full">
                  {/* Trip General Information Compact */}
                  <div className="mb-4">
                    {/* Header Row (Company, Driver, Date) */}
                    <div className="flex justify-between items-start mb-3">
                      <div className="flex flex-col">
                        <div className="flex items-center gap-1.5 mb-1">
                          <Building2 size={12} className="text-blue-500" />
                          <span className="text-[12px] font-bold text-gray-900 dark:text-white leading-none">
                            {selectedTrip.empresaNome}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <User size={12} className="text-gray-400" />
                          <span className="text-[11px] font-medium text-gray-600 dark:text-nvu-muted">
                            {selectedTrip.motoristaNome}
                          </span>
                        </div>
                      </div>
                      
                      <div className="flex flex-col items-end">
                        <div className="flex items-center justify-center gap-1 bg-gray-100/80 dark:bg-nvu-surface/80 text-gray-600 dark:text-nvu-text-soft px-1.5 py-0.5 rounded text-[10px] font-semibold mb-1 border border-gray-200 dark:border-nvu-line">
                          <CalendarIcon size={11} className="shrink-0" />
                          <span className="whitespace-nowrap">
                            {formatDate(getTripDisplayDate(selectedTrip))}
                          </span>
                        </div>
                        <span className="text-[10px] text-gray-500 dark:text-nvu-muted font-medium">
                          {formatTime(getTripDisplayDate(selectedTrip))}
                        </span>
                      </div>
                    </div>

                    {(selectedTrip.simpleAutomation === true || selectedTrip.proTimingAudit) && (() => {
                      // 1.0.712: o card de horário mostra somente a finalização desta viagem e o intervalo
                      // desde a finalização anterior do mesmo motorista.
                      const finishedAt = getTripFinishedAtMs(selectedTrip);
                      const previous = finishedAt ? selectedPrevious.previous : null;
                      return <div className="nvu-pro-finish-card mb-3 grid grid-cols-2 gap-2 rounded-lg border border-gray-200 dark:border-nvu-line p-2 text-xs" data-nvu-pro-finish-card>
                        <div className="min-w-0">
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-gray-500 dark:text-nvu-muted">Finalização</div>
                          <div className="mt-0.5 font-semibold tabular-nums text-gray-900 dark:text-nvu-text">{finishedAt ? new Date(finishedAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "medium" }) : "Não disponível"}</div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-gray-500 dark:text-nvu-muted">Desde a anterior</div>
                          <div className="mt-0.5 font-semibold tabular-nums text-gray-900 dark:text-nvu-text">{finishedAt && previous ? formatFinishInterval(finishedAt - previous.finishedAtMs) : finishedAt && !selectedPrevious.ready ? "Carregando…" : "Sem viagem anterior"}</div>
                        </div>
                      </div>;
                    })()}
                    {isAdminOrSenior && (selectedTrip.proTimingAudit?.captureDiagnostic || hasActionableProTimingReview(selectedTrip.proTimingAudit)) && <div className="mb-3 rounded-lg border border-amber-200 dark:border-amber-500/30 p-2 text-xs space-y-1">
                      {isAdminOrSenior && selectedTrip.proTimingAudit?.captureDiagnostic && <div>Simulador (diagnóstico): {({identified:"Identificado",divergent:"Divergente",indeterminate:"Indeterminado"} as Record<string,string>)[selectedTrip.proTimingAudit.captureDiagnostic.simulatorObservation] || "Indeterminado"}</div>}
                      {isAdminOrSenior && hasActionableProTimingReview(selectedTrip.proTimingAudit) && <div className="text-amber-600 dark:text-amber-400">Revisar: {actionableProTimingFlags(selectedTrip.proTimingAudit).map(flag => (({CAPTURE_TIME_MISSING:"captura sem horário", START_NOT_RECORDED:"início ausente", DEVICE_CLOCK_AHEAD:"relógio adiantado", DELAYED_SYNC:"sincronização tardia", LOCAL_TIME_DIFFERS:"datas divergentes", SHORT_REPORTED_DURATION:"duração informada curta", CAPTURES_UNDER_ONE_MINUTE:"capturas em menos de 1 minuto", REPEATED_OCR_NEARBY:"texto do valor repetido em intervalo curto", SAME_CAPTURE_IMAGE:"recorte da tela idêntico", VISUALLY_SIMILAR_CAPTURE:"recorte da tela semelhante", SAME_FULL_OCR_EVIDENCE:"texto OCR completo semelhante", LEGACY_GUARD_COVERAGE_INCOMPLETE:"histórico anterior não totalmente verificado", CAPTURE_DURING_REPORTED_CYCLE:"sobreposição temporal"} as Record<string,string>)[flag] || flag)).join(" · ")}. Não comprova fraude.</div>}
                    </div>}
                    <div className="flex flex-col rounded-lg border border-gray-200 dark:border-nvu-line/80 bg-white dark:bg-nvu-surface overflow-hidden shadow-sm">
                      {/* Grid details */}
                      <div className="grid grid-cols-2 relative">
                        {/* Contract */}
                        <div className="flex items-center gap-2.5 p-2 sm:p-2.5 min-w-0 bg-slate-50/50 dark:bg-nvu-surface">
                          <div className="w-7 h-7 rounded-md bg-indigo-50 dark:bg-indigo-500/10 flex items-center justify-center shrink-0 border border-indigo-100 dark:border-indigo-500/20">
                            <FileText size={12} className="text-indigo-600 dark:text-indigo-400" />
                          </div>
                          <div className="flex flex-col min-w-0">
                            <span className="text-[9px] text-gray-500 dark:text-nvu-muted font-medium leading-tight mb-[2px]">
                              Contrato
                            </span>
                            <span className="text-[11px] font-semibold text-gray-800 dark:text-nvu-text truncate">
                              {selectedTrip.contratoNumero || "-"}
                            </span>
                          </div>
                        </div>

                        <div className="absolute left-[50%] top-2 bottom-2 w-px bg-gray-100 dark:bg-nvu-line" />

                        {/* Simulator */}
                        <div className="flex items-center justify-between gap-2.5 p-2 sm:p-2.5 min-w-0 bg-slate-50/50 dark:bg-nvu-surface">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-7 h-7 rounded-md bg-orange-50 dark:bg-orange-500/10 flex items-center justify-center shrink-0 border border-orange-100 dark:border-orange-500/20">
                              <Gamepad2 size={12} className="text-orange-600 dark:text-orange-400" />
                            </div>
                            <div className="flex flex-col min-w-0">
                              <span className="text-[9px] text-gray-500 dark:text-nvu-muted font-medium leading-tight mb-[2px]">
                                Simulador
                              </span>
                              <span className="text-[11px] font-semibold text-gray-800 dark:text-nvu-text truncate">
                                {displayTripSimulatorName(selectedTrip as Record<string, any>)}
                              </span>
                            </div>
                          </div>
                          {selectedOperationCounter?.label && (
                            <div className="min-w-[44px] h-7 px-2 rounded-md bg-gray-100 dark:bg-nvu-surface/80 text-[11px] font-bold text-gray-700 dark:text-nvu-text-soft flex items-center justify-center shrink-0">
                              {selectedOperationCounter.label}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="w-full h-px bg-gray-100 dark:bg-nvu-line" />

                      <div className={cn(
                        "grid relative",
                        selectedTripTrailerlessSimulator ? "grid-cols-1" : "grid-cols-2",
                      )}>
                        {/* Vehicle */}
                        <div className="flex items-center gap-2.5 p-2 sm:p-2.5 min-w-0 bg-slate-50/50 dark:bg-nvu-surface">
                          <div className="w-7 h-7 rounded-md bg-blue-50 dark:bg-blue-500/10 flex items-center justify-center shrink-0 border border-blue-100 dark:border-blue-500/20">
                            <Truck size={12} className="text-blue-600 dark:text-blue-400" />
                          </div>
                          <div className="flex flex-col min-w-0">
                            <span className="text-[9px] text-gray-500 dark:text-nvu-muted font-medium leading-tight mb-[2px]">
                              Veículo
                            </span>
                            <span className="text-[11px] font-semibold text-gray-800 dark:text-nvu-text truncate">
                              {selectedTrip.veiculoNome || "-"}
                            </span>
                          </div>
                        </div>

                        {!selectedTripTrailerlessSimulator && (
                          <>
                            <div className="absolute left-[50%] top-2 bottom-2 w-px bg-gray-100 dark:bg-nvu-line" />

                            {/* Trailer */}
                            <div className="flex items-center gap-2.5 p-2 sm:p-2.5 min-w-0 bg-slate-50/50 dark:bg-nvu-surface">
                              <div className="w-7 h-7 rounded-md bg-purple-50 dark:bg-purple-500/10 flex items-center justify-center shrink-0 border border-purple-100 dark:border-purple-500/20">
                                <Package size={12} className="text-purple-600 dark:text-purple-400" />
                              </div>
                              <div className="flex flex-col min-w-0">
                                <span className="text-[9px] text-gray-500 dark:text-nvu-muted font-medium leading-tight mb-[2px]">
                                  Reboque
                                </span>
                                <span className="text-[11px] font-semibold text-gray-800 dark:text-nvu-text truncate">
                                  {selectedTripTrailerName || "-"}
                                </span>
                              </div>
                            </div>
                          </>
                        )}
                      </div>

                      <div className="w-full h-px bg-gray-100 dark:bg-nvu-line" />

                      {/* Route */}
                      <div className="flex items-center justify-between p-2 sm:p-2.5 bg-slate-50/50 dark:bg-nvu-surface">
                        <div className="flex items-center gap-2 flex-1 min-w-0">
                          <MapPin size={14} className="text-green-500 shrink-0" />
                          <div className="flex flex-col min-w-0">
                            <span className="text-[9px] text-gray-500 dark:text-nvu-muted font-medium leading-tight mb-[2px]">
                              Origem
                            </span>
                            <span className="text-[11px] font-semibold text-gray-900 dark:text-nvu-text truncate">{selectedTrip.origem || selectedTrip.gtoOriginCompany || "-"}</span>
                          </div>
                        </div>
                        <ArrowRight size={12} className="text-gray-400 shrink-0 mx-1.5" />
                        <div className="flex items-center gap-2 flex-1 min-w-0">
                          <MapPin size={14} className="text-blue-500 shrink-0" />
                          <div className="flex flex-col min-w-0">
                            <span className="text-[9px] text-gray-500 dark:text-nvu-muted font-medium leading-tight mb-[2px]">Destino</span>
                            <span className="text-[11px] font-semibold text-gray-900 dark:text-nvu-text truncate">{selectedTrip.destino}</span>
                          </div>
                        </div>
                      </div>

                      {selectedTripDistance !== undefined && (
                        <>
                          <div className="w-full h-px bg-gray-100 dark:bg-nvu-line" />
                          <div className="flex items-center justify-between p-2.5 sm:p-3 bg-slate-50/50 dark:bg-nvu-surface">
                            <span className="text-[11px] font-medium text-gray-500 dark:text-nvu-muted">
                              Distância percorrida
                            </span>
                            <span className="text-[12px] font-bold text-gray-900 dark:text-nvu-text">
                              {formatTripDistance(selectedTripDistance)} km
                            </span>
                          </div>
                        </>
                      )}

                      <div className="w-full h-px bg-gray-100 dark:bg-nvu-line" />

                      {/* Earnings */}
                      <div className="flex items-center justify-between p-2.5 sm:p-3 bg-white dark:bg-nvu-surface">
                        <span className="text-[11px] font-medium text-gray-500 dark:text-nvu-muted">Valor Recebido</span>
                        <div className="flex items-center gap-1 bg-green-50 dark:bg-green-500/10 px-2 py-1.5 rounded-md border border-green-100 dark:border-transparent">
                          <DollarSign size={12} className="stroke-[3] text-green-500" />
                          <span className="text-[13px] font-bold text-gray-900 dark:text-green-400 tracking-tight">
                            {formatTripHistoryMoney(selectedTrip)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Receipt Image / retention notice */}
                  <TripSendStatus trip={selectedTrip} showConfirmed />
                  {selectedTripReceiptUrl && (
                    <div className="mt-4 mb-2">
                      {selectedTripReceiptExpired ? (
                        <div className="rounded-xl border border-emerald-100 bg-emerald-50/60 px-4 py-4 dark:border-emerald-900/40 dark:bg-emerald-500/5">
                          <div className="flex items-start gap-3">
                            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-emerald-200 bg-white text-emerald-600 dark:border-emerald-800 dark:bg-nvu-surface dark:text-emerald-400">
                              <Check size={15} strokeWidth={2.5} />
                            </div>
                            <div className="min-w-0">
                              <p className="text-[12px] font-bold text-gray-900 dark:text-white">
                                Viagem verificada
                              </p>
                              <p className="mt-1 text-[11px] leading-relaxed text-gray-600 dark:text-nvu-muted">
                                A validação desta viagem foi concluída. Após {TRIP_RECEIPT_RETENTION_DAYS} dias, o print deixa de ser necessário e é removido da consulta, enquanto os dados da viagem permanecem preservados no histórico.
                              </p>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 mb-2">
                            <span className="text-[12px] font-semibold text-gray-800 dark:text-nvu-text">
                              Comprovante da Viagem
                            </span>
                            {selectedTripReceiptTitle && (
                              <span className="text-[10px] sm:text-[11px] font-medium text-gray-500 dark:text-nvu-muted leading-tight break-all">
                                {selectedTripReceiptTitle}
                              </span>
                            )}
                          </div>
                          <div className="rounded-lg overflow-hidden border border-gray-200 dark:border-nvu-line bg-gray-50 dark:bg-nvu-page z-0 relative flex justify-center items-center min-h-[180px]">
                            <CachedImageViewer
                              url={selectedTripReceiptUrl}
                              alt={selectedTripReceiptTitle || "Comprovante da Viagem"}
                              className="w-full h-auto object-contain max-h-[180px] cursor-pointer"
                            />
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>

                <div className="p-4 border-t border-gray-100 dark:border-nvu-line bg-gray-50 dark:bg-nvu-page">
                  <button
                    onClick={() => setSelectedTrip(null)}
                    className="w-full bg-white dark:bg-nvu-surface hover:bg-gray-100 dark:hover:bg-nvu-strip border border-gray-200 dark:border-nvu-line text-gray-800 dark:text-white font-semibold py-3 rounded-xl transition-colors"
                  >
                    Fechar Detalhes
                  </button>
                </div>
              </div>
            </div></ModalPortal>
          );
        })()}

      {/* Driver Suspension Modal */}
      {suspendingTrip && (
        <ModalPortal label="Suspender atividades" onClose={() => { setSuspendingTrip(null); resetModerationForm(); }} busy={moderationBusy}><div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-gray-900/45 backdrop-blur-sm">
          <div className="nvu-viewport-modal-card bg-white dark:bg-nvu-surface w-full max-w-lg rounded-t-3xl sm:rounded-2xl shadow-xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="px-5 py-4 border-b border-gray-100 dark:border-nvu-line flex items-center justify-between">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300 flex items-center justify-center shrink-0">
                  <ShieldAlert size={18} />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-gray-900 dark:text-white text-[15px]">
                    Suspender atividades
                  </h3>
                  <p className="text-[11px] text-gray-500 dark:text-nvu-muted truncate">
                    {suspendingTrip.motoristaNome || "Motorista"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={moderationBusy}
                onClick={() => {
                  setSuspendingTrip(null);
                  resetModerationForm();
                }}
                className="p-2 -mr-2 text-gray-400 hover:text-gray-600 dark:hover:text-nvu-text disabled:opacity-50"
              >
                <X size={20} />
              </button>
            </div>

            <div className="nvu-modal-body p-5 overflow-y-auto">
              <p className="mb-4 text-[12px] leading-relaxed text-gray-600 dark:text-nvu-text-soft">
                O motorista ficará impedido de solicitar trabalhos e lançar viagens até o término automático da suspensão.
              </p>
              <SuspensionFields
                duration={suspensionDuration}
                setDuration={setSuspensionDuration}
                reasons={suspensionReasons}
                toggleReason={(reason) => toggleOption(reason, setSuspensionReasons)}
                message={suspensionMessage}
                setMessage={setSuspensionMessage}
              />
            </div>

            <div className="p-4 border-t border-gray-100 dark:border-nvu-line flex gap-3 bg-gray-50 dark:bg-nvu-page">
              <button
                type="button"
                disabled={moderationBusy}
                onClick={() => {
                  setSuspendingTrip(null);
                  resetModerationForm();
                }}
                className="flex-1 bg-white dark:bg-nvu-surface border border-gray-200 dark:border-nvu-line text-gray-800 dark:text-white font-semibold py-2.5 px-3 text-[14px] rounded-xl disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={moderationBusy || suspensionReasons.length === 0}
                onClick={confirmDriverSuspension}
                className="flex-1 bg-amber-600 hover:bg-amber-700 text-white font-semibold py-2.5 px-3 text-[14px] rounded-xl disabled:cursor-not-allowed disabled:opacity-50"
              >
                {moderationBusy ? "Aplicando..." : "Aplicar suspensão"}
              </button>
            </div>
          </div>
        </div></ModalPortal>
      )}

      {/* Delete Confirmation Modal */}
      {deletingTrip && (
        <ModalPortal label="Excluir viagem" onClose={() => { setDeletingTrip(null); resetModerationForm(); }} busy={moderationBusy}><div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-gray-900/45 backdrop-blur-sm">
          <div className="nvu-viewport-modal-card bg-white dark:bg-nvu-surface w-full max-w-lg rounded-t-3xl sm:rounded-2xl shadow-xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="px-5 py-4 border-b border-gray-100 dark:border-nvu-line flex items-center justify-between">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-300 flex items-center justify-center shrink-0">
                  <Trash2 size={18} />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-gray-900 dark:text-white text-[15px]">
                    Excluir viagem
                  </h3>
                  <p className="text-[11px] text-gray-500 dark:text-nvu-muted truncate">
                    {deletingTrip.motoristaNome || "Motorista"} • {formatTripHistoryMoney(deletingTrip)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={moderationBusy}
                onClick={() => {
                  setDeletingTrip(null);
                  resetModerationForm();
                }}
                className="p-2 -mr-2 text-gray-400 hover:text-gray-600 dark:hover:text-nvu-text disabled:opacity-50"
              >
                <X size={20} />
              </button>
            </div>

            <div className="nvu-modal-body p-5 overflow-y-auto space-y-5">
              {canModerateTrip(deletingTrip) ? (
                <div>
                  <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-nvu-muted">
                    Motivo da exclusão
                  </p>
                  <p className="mb-3 text-[12px] leading-relaxed text-gray-600 dark:text-nvu-text-soft">
                    Selecione uma ou mais opções. Os motivos serão enviados ao motorista na Central de Notificações.
                  </p>
                  <CompactMultiSelect
                    options={TRIP_DELETION_REASON_OPTIONS}
                    selected={deletionReasons}
                    onToggle={(reason) => toggleOption(reason, setDeletionReasons)}
                  />
                </div>
              ) : (
                <p className="text-[12px] leading-relaxed text-gray-600 dark:text-nvu-text-soft">
                  Confirme a exclusão permanente desta viagem do seu histórico.
                </p>
              )}

              {canSuspendTripDriver(deletingTrip) && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 dark:border-amber-500/20 dark:bg-amber-500/5">
                  <button
                    type="button"
                    onClick={() => setSuspendWithDeletion((current) => !current)}
                    className="w-full flex items-start gap-3 text-left"
                    aria-pressed={suspendWithDeletion}
                  >
                    <span
                      className={cn(
                        "mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0",
                        suspendWithDeletion
                          ? "border-amber-600 bg-amber-600 text-white"
                          : "border-amber-300 bg-white dark:border-amber-500/40 dark:bg-nvu-surface",
                      )}
                    >
                      {suspendWithDeletion && <Check size={13} strokeWidth={3} />}
                    </span>
                    <span>
                      <span className="block text-[13px] font-bold text-amber-900 dark:text-amber-200">
                        Suspender também as atividades do motorista
                      </span>
                      <span className="mt-1 block text-[11px] leading-relaxed text-amber-800/80 dark:text-amber-300/80">
                        A exclusão, a notificação e a suspensão serão confirmadas na mesma operação.
                      </span>
                    </span>
                  </button>

                  {suspendWithDeletion && (
                    <div className="mt-4 border-t border-amber-200/80 pt-4 dark:border-amber-500/20">
                      <SuspensionFields
                        duration={suspensionDuration}
                        setDuration={setSuspensionDuration}
                        reasons={suspensionReasons}
                        toggleReason={(reason) => toggleOption(reason, setSuspensionReasons)}
                        message={suspensionMessage}
                        setMessage={setSuspensionMessage}
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="rounded-xl border border-red-100 bg-red-50 px-3 py-2.5 text-[11px] leading-relaxed text-red-700 dark:border-red-500/20 dark:bg-red-500/5 dark:text-red-300">
                {canModerateTrip(deletingTrip)
                  ? "A viagem será removida permanentemente. A exclusão só será concluída se o registro de auditoria e a notificação do motorista também forem gravados."
                  : "A viagem será removida permanentemente do histórico."}
              </div>
            </div>

            <div className="p-4 border-t border-gray-100 dark:border-nvu-line flex gap-3 bg-gray-50 dark:bg-nvu-page">
              <button
                type="button"
                disabled={moderationBusy}
                onClick={() => {
                  setDeletingTrip(null);
                  resetModerationForm();
                }}
                className="flex-1 bg-white dark:bg-nvu-surface border border-gray-200 dark:border-nvu-line text-gray-800 dark:text-white font-semibold py-2.5 px-3 text-[14px] rounded-xl disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={
                  moderationBusy ||
                  (canModerateTrip(deletingTrip) && deletionReasons.length === 0) ||
                  (canModerateTrip(deletingTrip) &&
                    suspendWithDeletion &&
                    suspensionReasons.length === 0)
                }
                onClick={confirmDeleteTrip}
                className="flex-1 bg-red-600 hover:bg-red-700 text-white font-semibold py-2.5 px-3 text-[14px] rounded-xl disabled:cursor-not-allowed disabled:opacity-50"
              >
                {moderationBusy ? "Processando..." : "Excluir viagem"}
              </button>
            </div>
          </div>
        </div></ModalPortal>
      )}

      {/* Edit Modal */}
      {editingTrip && canEditTrip(editingTrip) && (
        <ModalPortal label="Editar viagem" onClose={() => { setEditingTrip(null); }}><div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 md:p-4 bg-gray-900/40 backdrop-blur-sm sm:pb-8">
          <div className="nvu-viewport-modal-card bg-white dark:bg-nvu-surface w-full max-w-md rounded-t-3xl sm:rounded-2xl shadow-xl overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-gray-100 dark:border-nvu-line flex items-center justify-between">
              <h3 className="font-bold text-gray-900 dark:text-white text-[15px]">
                Editar Viagem
              </h3>
              <button
                onClick={() => setEditingTrip(null)}
                className="p-2 -mr-2 text-gray-400 hover:text-gray-600 dark:hover:text-nvu-text transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            <form className="nvu-modal-form"
              onSubmit={async (e: any) => {
                e.preventDefault();
                if (!editingTrip || !canEditTrip(editingTrip)) {
                  alert("Você não pode editar a rota desta viagem.");
                  setEditingTrip(null);
                  return;
                }
                try {
                  const form = e.target;
                                    const origem = String(form.origem.value || "").trim();
                  const destino = String(form.destino.value || "").trim();
                  if (!origem || !destino) {
                    alert("Informe origem e destino válidos.");
                    return;
                  }

                  const updateData: Record<string, unknown> = { origem, destino };
                  let optimisticUpdate: Record<string, unknown> = { origem, destino };
                  if (isSeniorAccess) {
                    const valor = parseTripValue(form.valor?.value);
                    const valorCents = Math.round(valor * 100);
                    if (!Number.isFinite(valor) || valor <= 0 || valorCents <= 0) {
                      alert("Informe um valor recebido válido.");
                      return;
                    }
                    updateData.valor = valorCents / 100;
                    updateData.valorCents = valorCents;
                    updateData.valorEditadoNoPainelSenior = true;
                    updateData.valorEditadoPor = currentUser?.id || "";
                    updateData.valorEditadoEm = new Date();
                    optimisticUpdate = {
                      ...optimisticUpdate,
                      valor: valorCents / 100,
                      valorCents,
                      valorEditadoNoPainelSenior: true,
                      valorEditadoPor: currentUser?.id || "",
                    };
                  }

                  const savedTrip = await canonicalTripCommandService.update(editingTrip.id, updateData);
                  const confirmed = savedTrip.editPending !== true;
                  const driverId = getCanonicalTripDriverId(editingTrip);
                  const companyId =
                    getCanonicalTripCompanyId(editingTrip) || activeCompanyId || "";
                  if (driverId && companyId && confirmed) {
                    updateTripHistoryOptimistically(
                      { userId: driverId, companyId },
                      editingTrip.id,
                      optimisticUpdate,
                    );
                  }
                  if (confirmed) toast.success(isSeniorAccess ? "Viagem confirmada pelo servidor." : "Rota confirmada pelo servidor.");
                  else toast.message("Edição salva neste dispositivo. Aguardando confirmação do servidor.");

                  setEditingTrip(null);
                } catch (error) {
                  console.error("Erro ao editar viagem:", error);
                  toast.error("A edição não foi confirmada. Verifique a conexão e suas permissões.", {
                    id: `trip-edit-${editingTrip?.id || "unknown"}`,
                  });
                }
              }}
            >
              <div className="nvu-modal-body p-5 space-y-4">
                <div>
                  <label className="text-sm font-medium text-gray-700 dark:text-nvu-text-soft block mb-1">
                    Origem
                  </label>
                  <input
                    name="origem"
                    defaultValue={editingTrip.origem}
                    required
                    className="w-full border border-gray-200 dark:border-nvu-line bg-gray-50 dark:bg-nvu-surface rounded-xl px-3 py-2 text-gray-900 dark:text-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700 dark:text-nvu-text-soft block mb-1">
                    Destino
                  </label>
                  <input
                    name="destino"
                    defaultValue={editingTrip.destino}
                    required
                    className="w-full border border-gray-200 dark:border-nvu-line bg-gray-50 dark:bg-nvu-surface rounded-xl px-3 py-2 text-gray-900 dark:text-white outline-none"
                  />
                </div>
                {isSeniorAccess && (
                  <div>
                    <label className="text-sm font-medium text-gray-700 dark:text-nvu-text-soft block mb-1">
                      Valor recebido
                    </label>
                    <input
                      name="valor"
                      type="text"
                      inputMode="decimal"
                      defaultValue={parseTripValue(editingTrip.valor).toFixed(2).replace(".", ",")}
                      required
                      className="w-full border border-amber-300 dark:border-amber-500/50 bg-amber-50/60 dark:bg-amber-500/10 rounded-xl px-3 py-2 text-gray-900 dark:text-white outline-none"
                    />
                    <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
                      Edição exclusiva do painel Senior. O sistema salvará valor e centavos de forma consistente.
                    </p>
                  </div>
                )}
                <p className="rounded-xl border border-blue-100 bg-blue-50 px-3 py-2.5 text-[12px] leading-relaxed text-blue-800 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-200">
                  {isSeniorAccess
                    ? "Senior pode corrigir origem, destino e valor recebido. Os demais perfis não podem alterar o valor."
                    : "Apenas origem e destino podem ser alterados. O valor recebido permanece protegido."}
                </p>
              </div>

              <div className="p-4 border-t border-gray-100 dark:border-nvu-line flex gap-3 bg-gray-50 dark:bg-nvu-page">
                <button
                  type="button"
                  onClick={() => setEditingTrip(null)}
                  className="flex-1 bg-white dark:bg-nvu-surface hover:bg-gray-100 dark:hover:bg-nvu-strip border border-gray-200 dark:border-nvu-line text-gray-800 dark:text-white font-semibold py-2.5 rounded-xl transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2.5 rounded-xl transition-colors"
                >
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </div></ModalPortal>
      )}
    </div>
  );
}

// Memorizado: as abas do painel (Trabalho, Atividade, Resultados, Perfil) ficam retidas e o pai renderiza de novo
// a cada troca de aba; sem memo, a lista inteira era recalculada e redesenhada a cada toque na dock.
export default memo(TripHistory);
