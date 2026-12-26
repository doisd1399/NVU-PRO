import { scheduleBackgroundWork } from "./backgroundWork";
import { workspaceNeighbor } from "./workspacePager";

/**
 * Parked workspace pages (1.0.716+).
 *
 * The dock pages and Central destinations are retained in a hidden React
 * <Activity>, which hides them with `display: none`. `display: none` throws the
 * page's style and layout away: every time a retained page came back (dock tap,
 * swipe preview, back), the browser rebuilt the style and layout of the whole
 * page in one frame (lab, CPU 4×: 150–450 ms per swipe, on every swipe, not only
 * the first one).
 *
 * A parked page stays in the document with `content-visibility: hidden`
 * instead: it is not painted, takes no space, is not focusable or hit-tested and
 * is skipped by style/layout updates, but its last layout is kept, so showing it
 * again costs a few milliseconds. React keeps owning the Activity: effects of the
 * hidden page stay suspended exactly as before; only the CSS used to hide the
 * wrapper changes.
 *
 * - The active page is never parked (unparked in the same commit that shows it).
 * - A page React has just hidden is parked at once, before the next frame, so its
 *   layout is kept.
 * - A page pre-rendered while hidden (never laid out) is laid out once in
 *   background idle time, positioned out of view, then parked.
 */

const PARK = "nvuPark";
const laidOut = new WeakSet<HTMLElement>();
const pendingWarm = new Map<HTMLElement, () => void>();
const pendingFlush = new Map<HTMLElement, () => void>();
let guard: MutationObserver | null = null;

/**
 * Decorative loops (CSS animations named `nvu-loop-*`, e.g. the pulse of the title bars) of a page laid out while
 * hidden. Nothing of that page was ever painted, so the compositor cannot run them: the main thread would tick them on
 * every frame while the page stays parked (lab: 90 empty frames in 1.5 s on the Central while Relatórios, never shown,
 * was parked). They are paused when the page is warmed and resumed when it is shown; once a page has been on screen its
 * loops run on the compositor and cost nothing while parked. Only `nvu-loop-*` animations are touched: pausing through
 * the API overrides `animation-play-state`, so loops that CSS pauses itself must not use the prefix.
 */
const LOOP_PREFIX = "nvu-loop-";
const pausedLoops = new WeakMap<HTMLElement, Animation[]>();

function pauseHiddenLoops(node: HTMLElement) {
  if (typeof node.getAnimations !== "function") return;
  const paused: Animation[] = [];
  for (const animation of node.getAnimations({ subtree: true })) {
    const name = (animation as Animation & { animationName?: string }).animationName;
    if (typeof name !== "string" || !name.startsWith(LOOP_PREFIX) || animation.playState !== "running") continue;
    animation.pause();
    paused.push(animation);
  }
  if (paused.length) pausedLoops.set(node, paused);
}

function resumeHiddenLoops(node: HTMLElement) {
  const paused = pausedLoops.get(node);
  if (!paused) return;
  pausedLoops.delete(node);
  // An animation CSS has removed meanwhile is idle (cancelled) and stays that way.
  for (const animation of paused) if (animation.playState === "paused") animation.play();
}

function supported(): boolean {
  return typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("content-visibility", "hidden");
}

function reHide(node: HTMLElement) {
  // React hides an inactive Activity with an inline `display: none !important`.
  if (node.style.display === "none") node.style.removeProperty("display");
}

function watch() {
  if (guard || typeof MutationObserver === "undefined") return;
  // React may apply `display: none` again to a hidden Activity (e.g. a nested
  // Suspense retry). A parked page keeps its layout: undo it before any frame.
  guard = new MutationObserver(records => {
    for (const record of records) {
      const node = record.target as HTMLElement;
      if (node.dataset[PARK]) reHide(node);
    }
  });
}

function park(node: HTMLElement) {
  watch();
  node.dataset[PARK] = "ready";
  reHide(node);
  guard?.observe(node, { attributes: true, attributeFilter: ["style"] });
}

function unpark(node: HTMLElement) {
  pendingWarm.get(node)?.();
  pendingWarm.delete(node);
  pendingFlush.get(node)?.();
  pendingFlush.delete(node);
  resumeHiddenLoops(node);
  if (node.dataset[PARK]) delete node.dataset[PARK];
  node.style.removeProperty("--nvu-park-width");
  laidOut.add(node);
}

function warm(node: HTMLElement, width: number) {
  if (!node.isConnected || node.dataset.nvuActiveRouteKey === "active" || node.dataset[PARK] === "ready") return;
  if (node.style.display !== "none") return; // shown meanwhile (swipe preview, activation)
  // Laid out once out of view (absolute, hidden, above the page so it never
  // extends the scroll area), then parked in the same task with that layout kept.
  if (width > 0) node.style.setProperty("--nvu-park-width", `${Math.round(width)}px`);
  node.dataset[PARK] = "warm";
  reHide(node);
  void node.offsetHeight;
  laidOut.add(node);
  pauseHiddenLoops(node);
  park(node);
}

/**
 * B167: estilo das páginas guardadas em dia fora do gesto.
 *
 * Cada troca de página muda as classes de moldura do contêiner do app (ex.: `nvu-central-shell` ao sair da Central).
 * As regras escritas sob essas classes (centenas, várias terminando numa tag: `div`, `button`, `svg`, `span`) fazem o
 * navegador invalidar o estilo de quase todos os elementos abaixo do contêiner — inclusive das páginas guardadas, que
 * não usam essas regras (lib/workspaceFrameScope as exclui dentro de cada página). Numa página guardada
 * (`content-visibility: hidden`) o recálculo fica pendente e era pago no primeiro quadro do arraste seguinte
 * (laboratório, CPU 4×: 70–141 ms de estilo para 250–683 elementos, a cada troca, não só na primeira).
 *
 * Depois da troca, em tempo ocioso (fila de fundo, que pausa com o toque), cada página guardada tem o estilo posto em
 * dia com uma leitura de estilo: `getComputedStyle` dentro de um conteúdo oculto por `content-visibility` atualiza só o
 * estilo desse conteúdo, sem mostrar, sem layout e sem pintura. Sem nada pendente a leitura custa ~0. Se a pessoa
 * arrastar antes disso, o custo fica onde estava (no primeiro quadro), sem piora.
 *
 * B168: só as vizinhas da página ativa (as que o próximo arraste mostra). No aparelho (B167) cada leitura custava
 * 40–100 ms e rodava para todas as páginas guardadas a cada troca (3–4 por troca), caindo na chegada da página. As
 * outras acumulam o estilo pendente e o pagam uma vez só, quando virarem vizinhas (ou ao serem abertas pela dock,
 * como antes da B167).
 */
function scheduleStyleFlush(node: HTMLElement) {
  if (pendingFlush.has(node)) return;
  const cancel = scheduleBackgroundWork(`workspace-style:${node.dataset.nvuEntry ?? ""}`, () => {
    pendingFlush.delete(node);
    if (!node.isConnected || node.dataset[PARK] !== "ready" || node.hasAttribute("data-nvu-preview")) return;
    const probe = node.firstElementChild;
    if (probe) void getComputedStyle(probe).color;
  }, { priority: "high" });
  pendingFlush.set(node, cancel);
}

/**
 * B169: vizinhas da página ativa (as que o próximo arraste mostra), para refazer a limpeza ociosa quando o documento
 * muda depois dela.
 *
 * Laboratório (CPU 4×, rastreamento de invalidação): inserir ou retirar qualquer elemento, em qualquer ponto do
 * documento (até um `<span>` dentro da página visível), volta a deixar 50–100 ms de estilo pendente na página guardada.
 * O navegador invalida a subárvore inteira do `#root`/`body` pelas regras com `:has()` e `:last-child` cujo sujeito é
 * universal (`> *`), e numa página guardada (`content-visibility: hidden`) esse recálculo fica pendente até ela
 * aparecer — no primeiro quadro do arraste. Exemplo medido: a limpeza da Atividade roda (1 ms) e, logo depois, as
 * sondas de moldura do arraste (WorkspaceSwipeNavigation) entram e saem do documento e a deixam de novo com 79 ms
 * pendentes; o primeiro arraste pagava 109–182 ms de estilo para 674–687 elementos. Texto, classe ou estilo alterados
 * não causam isso; só elementos inseridos ou retirados.
 *
 * Em vez de depender de cada regra de CSS, a limpeza das vizinhas é reagendada (fila de fundo, pausa com o toque)
 * sempre que algum elemento entra ou sai do documento. Sem nada pendente a leitura custa ~0.
 */
const flushNeighbors = new Set<HTMLElement>();
let mutationWatch: MutationObserver | null = null;

const touchesElements = (records: MutationRecord[]) => {
  for (const record of records) {
    for (const added of record.addedNodes) if (added.nodeType === 1) return true;
    for (const removed of record.removedNodes) if (removed.nodeType === 1) return true;
  }
  return false;
};

function watchDocumentChanges() {
  if (mutationWatch || typeof MutationObserver === "undefined" || typeof document === "undefined" || !document.body) return;
  mutationWatch = new MutationObserver(records => {
    if (!flushNeighbors.size || !touchesElements(records)) return;
    for (const node of flushNeighbors) {
      if (node.isConnected && node.dataset[PARK] === "ready") scheduleStyleFlush(node);
    }
  });
  mutationWatch.observe(document.body, { childList: true, subtree: true });
}

let lastSync: { scope: string; activeKey: string } | null = null;
let overlayPage: string | null = null;

/**
 * B168: página da dock mostrada por cima do contêiner (o Ranking), ou null. O contêiner das páginas não muda ao abrir
 * o Ranking (a página de fundo segue ativa por baixo), então quem abre a sobreposição avisa aqui para que as vizinhas
 * certas tenham o estilo posto em dia.
 */
export function setWorkspaceOverlayPage(page: string | null): void {
  if (overlayPage === page) return;
  overlayPage = page;
  if (lastSync) syncWorkspaceParking(lastSync.scope, lastSync.activeKey);
}

/**
 * Called by RetainedWorkspaceOutlet after each commit, before paint. `activeKey`
 * is the entry React shows now ("" when the route is not retained).
 */
export function syncWorkspaceParking(scope: string, activeKey: string): void {
  if (typeof document === "undefined") return;
  lastSync = { scope, activeKey };
  const canPark = supported();
  const nodes = Array.from(document.querySelectorAll<HTMLElement>("[data-nvu-entry-scope]"))
    .filter(node => node.dataset.nvuEntryScope === scope);
  let active: HTMLElement | null = null;
  for (const node of nodes) {
    if (node.dataset.nvuEntry === activeKey) {
      active = node;
      node.dataset.nvuActiveRouteKey = "active";
      if (canPark) unpark(node);
    } else if (node.dataset.nvuActiveRouteKey) delete node.dataset.nvuActiveRouteKey;
  }
  if (!canPark) return;
  const pageOf = (node: HTMLElement) => (node.dataset.nvuEntry ?? "").split("|").pop() ?? "";
  // Com o Ranking aberto por cima, a página de fundo continua a ativa do contêiner, mas as vizinhas do próximo arraste
  // são as do Ranking (News e Perfil).
  const activePage = overlayPage ?? (active ? pageOf(active) : "");
  const neighbors = new Set([workspaceNeighbor(activePage, -1), workspaceNeighbor(activePage, 1)].filter(Boolean) as string[]);
  flushNeighbors.clear();
  watchDocumentChanges();
  const flushIfNeighbor = (node: HTMLElement) => {
    if (neighbors.has(pageOf(node))) { flushNeighbors.add(node); scheduleStyleFlush(node); }
    else { pendingFlush.get(node)?.(); pendingFlush.delete(node); }
  };
  for (const node of nodes) {
    if (node !== active && node.dataset[PARK] === "ready") flushIfNeighbor(node);
    if (node === active || node.dataset[PARK] === "ready") continue;
    // Shown by the swipe preview right now: the gesture restores it and the next
    // sync parks it.
    if (node.hasAttribute("data-nvu-preview")) continue;
    if (laidOut.has(node)) { park(node); flushIfNeighbor(node); continue; }
    if (pendingWarm.has(node)) continue;
    const cancel = scheduleBackgroundWork(`workspace-park:${node.dataset.nvuEntry ?? ""}`, () => {
      pendingWarm.delete(node);
      const current = Array.from(document.querySelectorAll<HTMLElement>("[data-nvu-entry-scope]"))
        .find(item => item.dataset.nvuEntryScope === scope && item.dataset.nvuActiveRouteKey === "active");
      warm(node, current?.offsetWidth ?? node.parentElement?.clientWidth ?? 0);
    }, { priority: "prepare" });
    pendingWarm.set(node, cancel);
  }
}

/** Test/diagnostic hook: the parking state of a retained page wrapper. */
export function workspaceParkState(node: HTMLElement): "active" | "parked" | "warming" | "hidden" {
  if (node.dataset.nvuActiveRouteKey === "active") return "active";
  if (node.dataset[PARK] === "ready") return "parked";
  if (node.dataset[PARK] === "warm") return "warming";
  return "hidden";
}
