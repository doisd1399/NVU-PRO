import { getRuntimePerformanceProfile } from "./runtimePerformance";
import { runInBackground } from "./backgroundWork";
import { Capacitor } from "@capacitor/core";

import { markProfilePerf } from "./profilePerformanceTelemetry";
// Mesmo carregador da renderização: uma página pré-carregada abre sem suspender (ver lazyPages.ts).
import { lazyPages } from "./lazyPages";

type Loader = () => Promise<unknown>;

const routeLoaders: Record<string, Loader[]> = {
  // These two critical destinations are imported eagerly by App.tsx. Keeping
  // them in the registry as resolved routes lets callers use the same API
  // without creating redundant dynamic-import work during a click.
  "/login": [],
  "/select-profile": [],
  "/apply": [lazyPages.RecruitmentApply.preload],
  "/register-company": [lazyPages.RegisterCompany.preload],
  "/status": [lazyPages.ApplicationStatus.preload],
  "/pending-applications": [],
  "/audit": [lazyPages.AuditPage.preload],
  "/admin": [
    lazyPages.AdminLayout.preload,
    lazyPages.AdminFleet.preload,
    () => import("../pages/admin/fleet/OperationsTab"),
  ],
  "/admin/fleet": [
    // The layout is a separate lazy boundary in App.tsx. Warm it together
    // with the fleet page so selecting the company profile never has to fetch
    // the shell after the route has already changed.
    lazyPages.AdminLayout.preload,
    lazyPages.AdminFleet.preload,
    () => import("../pages/admin/fleet/OperationsTab"),
  ],
  "/admin/history": [lazyPages.TripHistory.preload],
  "/admin/reports": [lazyPages.Reports.preload],
  "/admin/news": [lazyPages.NewsFeed.preload],
  "/admin/manual": [lazyPages.Manual.preload],
  "/admin/senior": [lazyPages.SeniorPanel.preload],
  "/admin/assign": [lazyPages.AssignJob.preload],
  "/admin/parcerias": [lazyPages.Partnerships.preload],
  "/admin/recompensas": [lazyPages.Rewards.preload],
  "/admin/trabalhos-ativos": [lazyPages.ActiveJobs.preload],
  "/driver/recompensas": [lazyPages.DriverRewards.preload],
  "/admin/add-driver": [lazyPages.AddDriver.preload],
  "/driver": [
    lazyPages.DriverLayout.preload,
    lazyPages.DriverProfile.preload,
  ],
  "/driver/profile": [
    // Keep the driver shell and its first page in the same warm-up lane. The
    // previous registry warmed only Profile, leaving DriverLayout to load on
    // the click from SelectProfile.
    lazyPages.DriverLayout.preload,
    lazyPages.DriverProfile.preload,
  ],
  "/driver/trip": [lazyPages.RecordTrip.preload],
  "/driver/history": [lazyPages.TripHistory.preload],
  "/driver/reports": [lazyPages.Reports.preload],
  "/driver/news": [lazyPages.NewsFeed.preload],
  "/driver/manual": [lazyPages.Manual.preload],
  "/driver/join": [lazyPages.JoinCompany.preload],
  "/ranking": [lazyPages.RankingGlobal.preload],
  // Destinos do menu e da Central que antes não tinham pré-carregamento (abriam com tela de carregamento).
  "/admin/competicoes": [lazyPages.CompetitionsPage.preload],
  "/driver/competicoes": [lazyPages.CompetitionsPage.preload],
  "/admin/notificacoes": [lazyPages.NotificationsPage.preload],
  "/driver/notificacoes": [lazyPages.NotificationsPage.preload],
  "/admin/chat": [lazyPages.ChatPage.preload],
  "/driver/chat": [lazyPages.ChatPage.preload],
  "/admin/assistente": [lazyPages.AssistantPage.preload],
  "/driver/assistente": [lazyPages.AssistantPage.preload],
  "/driver/companies": [lazyPages.JoinCompany.preload],
};

const fleetPanelLoaders: Record<string, Loader> = {
  operations: () => import("../pages/admin/fleet/OperationsTab"),
  company: lazyPages.CompanyTab.preload,
  hr: lazyPages.RecruitmentTab.preload,
  history: lazyPages.TripHistory.preload,
  drivers: lazyPages.DriversTab.preload,
  contracts: lazyPages.ContractsTab.preload,
  vehicles: lazyPages.VehiclesTab.preload,
  trailers: lazyPages.TrailersTab.preload,
};

// Cache by destination rather than by function identity. This also deduplicates
// fleet panel loaders, which used to be recreated on every pointer event.
const preparedDestinations = new Map<string, Promise<void>>();

const normalizePath = (path: string) => {
  const pathname = path.split("?")[0].split("#")[0];
  if (pathname === "/admin") return "/admin";
  if (pathname === "/driver") return "/driver";
  return pathname.replace(/\/$/, "") || "/";
};

const prepareDestination = (key: string, loaders: Loader[]): Promise<void> => {
  const existing = preparedDestinations.get(key);
  if (existing) {
    markProfilePerf("PRELOAD_CACHE_HIT", {
      route: key,
      cacheHit: true,
      preloaded: true,
    });
    markProfilePerf("CHUNK_CACHE_HIT", {
      route: key,
      cacheHit: true,
    });
    return existing;
  }
  if (loaders.length === 0) {
    markProfilePerf("PRELOAD_SUCCESS", {
      route: key,
      cacheHit: true,
      preloaded: true,
    });
    return Promise.resolve();
  }

  markProfilePerf("PRELOAD_START", { route: key, preloaded: false });
  markProfilePerf("T9_CHUNK_START", { route: key, preloaded: false });
  const promise = Promise.all(loaders.map((loader) => loader()))
    .then(() => {
      markProfilePerf("T10_CHUNK_END", { route: key, preloaded: true });
      markProfilePerf("PRELOAD_END", { route: key, preloaded: true });
      markProfilePerf("PRELOAD_SUCCESS", { route: key, preloaded: true });
      return undefined;
    })
    .catch((error) => {
      // Keep transient chunk/network failures retryable.
      markProfilePerf("T10_CHUNK_END", {
        route: key,
        preloaded: false,
        reason: "preload-failed",
      });
      markProfilePerf("PRELOAD_END", {
        route: key,
        preloaded: false,
        reason: "preload-failed",
      });
      markProfilePerf("PRELOAD_FAILED", {
        route: key,
        preloaded: false,
        reason: "preload-failed",
      });
      preparedDestinations.delete(key);
      throw error;
    });
  preparedDestinations.set(key, promise);
  return promise;
};

export function preloadRoute(path: string): Promise<void> {
  const normalized = normalizePath(path);

  let dynamicKey = normalized;
  let dynamicLoaders: Loader[] = [];

  if (normalized.startsWith("/apply/")) {
    dynamicKey = "/apply/:companyId";
    dynamicLoaders = [lazyPages.RecruitmentApply.preload];
  } else if (/^\/admin\/driver\/[^/]+\/perfil$/.test(normalized) || /^\/(admin|driver)\/motorista\/[^/]+$/.test(normalized)) {
    dynamicKey = "/profile/driver/:id";
    dynamicLoaders = [lazyPages.DriverProfilePage.preload, () => import("../pages/profile/ForeignDriverProfile"), () => import("../pages/admin/DriverProfileReference")];
  } else if (/^\/(admin|driver)\/empresa\/[^/]+$/.test(normalized)) {
    dynamicKey = "/profile/company/:id";
    dynamicLoaders = [lazyPages.CompanyProfilePage.preload];
  } else if (normalized.startsWith("/admin/driver/")) {
    dynamicKey = "/admin/driver/:id";
    dynamicLoaders = [lazyPages.DriverProfileIsolated.preload];
  } else if (normalized === "/admin/contract/new") {
    dynamicKey = "/admin/contract/new";
    dynamicLoaders = [lazyPages.ManageContract.preload];
  } else if (/^\/admin\/contract\/[^/]+\/edit$/.test(normalized)) {
    dynamicKey = "/admin/contract/:id/edit";
    dynamicLoaders = [lazyPages.ManageContract.preload];
  } else if (/^\/admin\/contract\/[^/]+$/.test(normalized)) {
    dynamicKey = "/admin/contract/:id";
    dynamicLoaders = [lazyPages.ContractDetailsPage.preload];
  }

  const loaders = routeLoaders[normalized] ?? dynamicLoaders;
  return prepareDestination(`route:${dynamicKey}`, loaders);
}

export function preloadFleetPanel(panel: string): Promise<void> {
  const loader = fleetPanelLoaders[panel];
  return loader
    ? prepareDestination(`fleet:${panel}`, [loader])
    : Promise.resolve();
}

/**
 * B153: uma cadeia de aquecimento por perfil e por sessão. O efeito que a chama roda de novo a cada troca de página, e
 * cada chamada enfileirava a lista inteira outra vez (no aparelho, 132 tarefas na fila, a mesma página até 45 vezes),
 * atrasando o resto do trabalho de fundo da abertura. O que já está aquecido ou na fila não volta para a fila.
 */
const roleWarmups = new Map<string, Promise<void>>();

export function preloadRoleRoutes(role: "admin" | "driver"): Promise<void> {
  const running = roleWarmups.get(role);
  if (running) return running;
  const warmup = warmRoleRoutes(role);
  roleWarmups.set(role, warmup);
  return warmup;
}

function warmRoleRoutes(role: "admin" | "driver"): Promise<void> {
  const runtime = getRuntimePerformanceProfile();
  const localBundle = Capacitor.isNativePlatform();
  if (!runtime.allowSecondaryRouteWarmup && !localBundle) return Promise.resolve();

  const desktopPaths =
    role === "admin"
      ? [
          "/admin/fleet",
          "/admin/history",
          "/admin/reports",
          "/ranking",
          "/admin/news",
          "/admin/assign",
        ]
      : [
          "/driver/profile",
          "/ranking",
          "/driver/news",
          "/driver/trip",
        ];

  // Native assets are local. Warm only the current role's dock destinations,
  // one module per idle slice, without mounting pages or fetching their data.
  // Mobile web keeps the smaller speculative network budget.
  // 1.0.707: no app nativo, depois das páginas da dock, também o código das funções abertas pela Central/Painel
  // (cadastros da frota, trabalhos ativos, parcerias, notificações…), para abrirem na hora. Só código local.
  const secondaryPaths =
    role === "admin"
      ? ["/admin/trabalhos-ativos", "/admin/parcerias", "/admin/recompensas", "/admin/notificacoes", "/admin/chat", "/admin/manual", "/admin/competicoes"]
      : ["/driver/history", "/driver/reports", "/driver/recompensas", "/driver/notificacoes", "/driver/chat", "/driver/manual", "/driver/competicoes"];
  const paths = localBundle ? [...desktopPaths, ...secondaryPaths] : runtime.mobileViewport
    ? desktopPaths.filter((path) => path.includes("ranking") || path.includes("news"))
    : desktopPaths;
  const workerCount = localBundle || runtime.mobileViewport ? 1 : 2;

  // 1.0.710: na partida a frio, o primeiro toque na Central costuma ser Operações, Trabalhos ativos, Designar, Equipes,
  // RH ou Frota. Antes esse código vinha por último na fila ociosa (até 4 s de espera por item) e o primeiro toque
  // esperava baixar e compilar a página. Agora ele é aquecido primeiro, logo depois da primeira tela.
  // 1.0.716: cada módulo é uma tarefa do organizador único do trabalho de fundo (uma por vez, em tempo ocioso, pausando
  // enquanto a pessoa toca/rola). Antes eram três filas próprias com tempo-limite (1,2 s e 4 s) que forçavam a
  // compilação dos módulos mesmo durante um toque, disputando a thread com as pré-renderizações das páginas.
  const priority: Array<[string, () => Promise<void>]> = localBundle
    ? role === "admin"
      ? [["/admin/fleet", () => preloadRoute("/admin/fleet")], ["fleet:contracts", () => preloadFleetPanel("contracts")],
          ["/admin/trabalhos-ativos", () => preloadRoute("/admin/trabalhos-ativos")], ["/admin/assign", () => preloadRoute("/admin/assign")],
          ["fleet:drivers", () => preloadFleetPanel("drivers")], ["fleet:hr", () => preloadFleetPanel("hr")], ["fleet:vehicles", () => preloadFleetPanel("vehicles")]]
      : [["/driver/profile", () => preloadRoute("/driver/profile")], ["/driver/history", () => preloadRoute("/driver/history")], ["/driver/trip", () => preloadRoute("/driver/trip")]]
    : [];
  // Melhor esforço: se falhar, o toque carrega de novo.
  const warm = (label: string, load: () => Promise<void>, level: "high" | "low") =>
    runInBackground(`code:${label}`, () => load().catch(() => undefined), { priority: level });
  // NVU Intelligence: o código da página e a primeira imagem da estrela e do cenário ficam prontos antes do primeiro toque.
  if (localBundle || !runtime.mobileViewport) priority.push([`/${role}/assistente`, () => preloadRoute(`/${role}/assistente`)], ["intelligence:scene", () => import("../components/intelligence/scene/engine").then((m) => m.warmScene())]);
  const warmPriority = async () => {
    for (const [label, load] of priority) await warm(label, load, "high");
  };

  let cursor = 0;
  const worker = async () => {
    while (cursor < paths.length) {
      const path = paths[cursor++];
      await warm(path, () => preloadRoute(path), "low");
    }
  };

  return warmPriority().then(() => Promise.all(
    Array.from({ length: workerCount }, () => worker()),
  )).then(async () => {
    if (!localBundle || role !== "admin") return;
    for (const panel of ["contracts", "drivers", "vehicles", "trailers", "hr", "company"]) {
      await warm(`fleet:${panel}`, () => preloadFleetPanel(panel), "low");
    }
  });
}

/** Código de uma página da dock antes de pré-renderizá-la oculta (o Perfil da empresa também carrega o painel). */
export function preloadWorkspacePage(pathname: string, id: string, role: "admin" | "driver"): Promise<unknown> {
  return Promise.all([preloadRoute(pathname), role === "admin" && id === "profile" ? preloadFleetPanel("company") : Promise.resolve()]);
}
