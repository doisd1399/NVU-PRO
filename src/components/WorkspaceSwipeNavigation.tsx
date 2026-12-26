import { isRendered } from "../lib/rendered";
import { markPager, setPagerActive, unmarkPager } from "../lib/pagerState";
import { fluidityNoteActive, fluiditySwipeCommit, fluiditySwipeEnd, fluiditySwipeRelease, fluiditySwipeStart } from "../lib/fluidityMeter";
import { scheduleBackgroundWork } from "../lib/backgroundWork";
import { measureOperationalSpacing } from "../lib/operationalSpacing";
import { applyHeaderFrame, headerFrameFromClasses } from "../lib/workspaceFrame";
import { useEffect, useLayoutEffect, useRef } from "react";
import { useWorkspaceNavigation } from "../hooks/useWorkspaceNavigation";
import { workspaceDockTarget, type WorkspaceDockRole } from "../lib/workspaceDock";
import { pagerEdgeResistance, pagerSettle, pagerShouldCommit, releaseVelocity, workspaceNeighbor } from "../lib/workspacePager";
import { requestWorkspacePrerender } from "./common/RetainedWorkspaceOutlet";
import { readWorkspaceScrollPosition } from "./common/WorkspaceScrollMemory";
import "./WorkspaceSwipeNavigation.css";

const hasDialog = () => Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"],[aria-modal="true"]')).some(node => isRendered(node));
const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const shown = (node: Element | null): node is HTMLElement => node instanceof HTMLElement && isRendered(node);

/** B166: também usado pelo teste automático de fluidez para escolher onde o arraste começa. */
export function isSwipeIgnoredTarget(node: EventTarget | null) {
  if (!(node instanceof Element) || node.closest('input,textarea,select,[contenteditable="true"],[role="slider"],[data-nvu-swipe-ignore],.nvu-driver-dock,[role="menu"],aside')) return true;
  for (let parent: Element | null = node; parent && parent !== document.body; parent = parent.parentElement) {
    if (parent.scrollWidth > parent.clientWidth + 4 && /auto|scroll/.test(getComputedStyle(parent).overflowX)) return true;
  }
  return false;
}

/** Página visível da dock: a sobreposição do Ranking ou a entrada ativa do RetainedWorkspaceOutlet. */
// O React adia as atualizações de uma página oculta; por isso a página atual é a que está de fato visível.
const visibleOutletPage = () => Array.from(document.querySelectorAll<HTMLElement>("[data-nvu-retained-route]")).find(shown) ?? null;
function currentPage(active: string): HTMLElement | null {
  if (active !== "ranking") return visibleOutletPage();
  const overlay = document.querySelector('.nvu-ranking-overlay[data-nvu-swipe-page="ranking"]');
  return shown(overlay) ? overlay : null;
}

/** Página vizinha já pré-renderizada (oculta pelo React). */
function neighborPage(role: WorkspaceDockRole, id: string): HTMLElement | null {
  if (id === "ranking") return document.querySelector<HTMLElement>('.nvu-ranking-overlay[data-nvu-swipe-page="ranking"]');
  const target = workspaceDockTarget(role, id);
  return target ? document.querySelector<HTMLElement>(`[data-nvu-retained-route="${target.pathname}"][data-nvu-swipe-page="${id}"]`) : null;
}

type Saved = { node: HTMLElement; props: Array<[string, string, string]> };

/**
 * Onde cada página fica em repouso e como fica o cabeçalho nela (1.0.699+).
 *
 * A moldura do layout (espaço sob o cabeçalho, foto sob o cabeçalho transparente, capa) é da rota atual; a vizinha do
 * arraste é posicionada onde ela de fato fica quando é a página ativa, medido na última vez em que ela esteve em
 * repouso (no início de cada arraste a partir dela). O registro fica salvo no aparelho, por tamanho de tela e tema, e
 * páginas com a mesma moldura usam o mesmo lugar. Sem registro (primeira vez), ao concluir a página desliza até o lugar
 * em vez de pular.
 */
type Chrome = { background: string; border: string; shadow: string; filter: string; ink: string; brand: string };
type Rest = { top: number; left: number; width: number; height?: number; chrome?: Partial<Record<"light" | "dark", Chrome>> };
const REST_STORAGE = "nvu.workspace.swipe-rest.v3";
let restMemory: Record<string, Rest> | null = null;
let restSaveTimer = 0;
const restStore = (): Record<string, Rest> => {
  if (restMemory) return restMemory;
  try { restMemory = JSON.parse(localStorage.getItem(REST_STORAGE) || "{}") as Record<string, Rest>; } catch { restMemory = {}; }
  if (!restMemory || typeof restMemory !== "object") restMemory = {};
  return restMemory;
};
const saveRest = () => {
  window.clearTimeout(restSaveTimer);
  restSaveTimer = window.setTimeout(() => { try { localStorage.setItem(REST_STORAGE, JSON.stringify(restMemory ?? {})); } catch { /* armazenamento cheio ou bloqueado: vale só nesta sessão */ } }, 400);
};
const themeKey = (): "light" | "dark" => (document.documentElement.classList.contains("dark") ? "dark" : "light");
/** B165: o tamanho da tela fica guardado até o próximo `resize`. Ler `innerWidth`/`innerHeight` depois de mostrar a
 * vizinha forçava o recálculo de estilo e layout da tela inteira no primeiro quadro do arraste (laboratório, CPU 4×:
 * 30 a 95 ms por arraste, vindo das chaves do registro de repouso). */
let viewSize: string | null = null;
let viewWatched = false;
const currentViewSize = () => {
  if (viewSize !== null) return viewSize;
  if (!viewWatched && typeof window !== "undefined") {
    viewWatched = true;
    window.addEventListener("resize", () => { viewSize = null; }, { passive: true });
  }
  viewSize = `${innerWidth}x${innerHeight}:${devicePixelRatio}`;
  return viewSize;
};
const viewKey = () => `${currentViewSize()}:${themeKey()}`;
const pageKey = (role: string, id: string) => `${role}:${id}:${viewKey()}`;
const frameKey = (role: string, frame: string) => `${role}:#${frame}:${viewKey()}`;
const pageFrame = (node: HTMLElement) => node.getAttribute("data-nvu-frame") ?? "";

/** B167: a prévia (página vizinha no arraste) não recebe cliques nem toques que ativem algo, como antes com
 * `pointer-events: none`, mas sem mudar estilo (ver WorkspaceSwipeNavigation.css). Os eventos de toque continuam
 * subindo até o documento, onde o próprio arraste os ouve (um novo toque sobre a vizinha ainda pode segurar ou
 * inverter o gesto); só o que ativa um controle (clique, pressionar, menu de contexto) é barrado na raiz da prévia,
 * antes de chegar aos elementos da página e ao React. */
const PREVIEW_BLOCKED = ["click", "dblclick", "auxclick", "contextmenu", "pointerdown", "pointerup", "mousedown", "mouseup"] as const;
let guardedPreview: HTMLElement | null = null;
const blockPreviewInput = (event: Event) => {
  event.stopPropagation();
  if (event.cancelable && event.type !== "pointerdown" && event.type !== "pointerup") event.preventDefault();
};
const unguardPreview = () => {
  if (!guardedPreview) return;
  for (const type of PREVIEW_BLOCKED) guardedPreview.removeEventListener(type, blockPreviewInput, true);
  guardedPreview = null;
};
const guardPreview = (node: HTMLElement) => {
  if (guardedPreview === node) return;
  unguardPreview();
  for (const type of PREVIEW_BLOCKED) node.addEventListener(type, blockPreviewInput, true);
  guardedPreview = node;
};
const appHeader = () => document.querySelector<HTMLElement>("header.nvu-native-header, header.nvu-admin-header");
function readChrome(header: HTMLElement): Chrome {
  const style = getComputedStyle(header);
  const button = header.querySelector<HTMLElement>("button");
  const brand = header.querySelector<HTMLElement>("[data-nvu-layout-brand]:not(.hidden), [data-nvu-background-brand]");
  return {
    background: style.background || `${style.backgroundImage === "none" ? "" : style.backgroundImage + ", "}${style.backgroundColor}`.replace(/^, /, ""),
    border: `${style.borderBottomWidth} ${style.borderBottomStyle} ${style.borderBottomColor}`,
    shadow: style.boxShadow, filter: style.backdropFilter || "none",
    ink: button ? getComputedStyle(button).color : style.color,
    // A cor visível é a da marca (.nvu-wordmark), que no claro é cinza e não herda do contêiner.
    brand: brand ? getComputedStyle(brand.querySelector<HTMLElement>(".nvu-wordmark") ?? brand).color : style.color,
  };
}
/** Registra a página atual em repouso (antes de ela se mover). */
function recordRest(role: string, id: string, node: HTMLElement): Rest {
  const box = node.getBoundingClientRect();
  const store = restStore();
  const previous = store[pageKey(role, id)];
  const header = appHeader();
  const rest: Rest = { top: box.top + scrollY, left: box.left + scrollX, width: box.width, height: box.height, chrome: { ...previous?.chrome, ...(header ? { [themeKey()]: readChrome(header) } : {}) } };
  store[pageKey(role, id)] = rest;
  store[frameKey(role, pageFrame(node))] = rest;
  saveRest();
  return rest;
}
/** A moldura medida (caixas vazias com as classes da rota) só muda com a tela, o tema, a moldura da rota ou o CSS do app.
 * O cabeçalho do admin é o real (pode mudar com a rolagem): a cor dele é lida a cada gesto.
 *
 * 1.0.716: medida em lote no ocioso (todas as páginas da dock de uma vez) e guardada no aparelho por versão do CSS.
 * Inserir e retirar a sonda faz os seletores `:has()` do `body` reavaliarem o documento inteiro (laboratório, CPU 4×:
 * ~190 ms cada, duas vezes no primeiro quadro do arraste até cada página); agora isso acontece no máximo uma vez por
 * versão, tela e tema, fora do gesto. */
type FrameEntry = { rest: Rest | null; admin: boolean };
type FrameProbe = { shell: HTMLElement; probe: HTMLElement; admin: boolean; read: () => Rest };
const FRAME_STORAGE = "nvu.workspace.swipe-frame.v1";
let frameMemory: { css: string; entries: Record<string, FrameEntry> } | null = null;
let frameSaveTimer = 0;
const cssRevision = () => {
  const sheet = document.querySelector<HTMLLinkElement>('link[rel="stylesheet"][href*="assets/index-"]');
  return `${import.meta.env?.VITE_NVU_RUNTIME_REVISION || ""}|${sheet?.getAttribute("href") ?? "dev"}`;
};
const frameStore = (): Record<string, FrameEntry> => {
  const css = cssRevision();
  if (frameMemory?.css === css) return frameMemory.entries;
  let entries: Record<string, FrameEntry> = {};
  try {
    const saved = JSON.parse(localStorage.getItem(FRAME_STORAGE) || "null") as { css?: string; entries?: Record<string, FrameEntry> } | null;
    if (saved?.css === css && saved.entries && typeof saved.entries === "object") entries = saved.entries;
  } catch { /* registro corrompido: medir de novo */ }
  frameMemory = { css, entries };
  return entries;
};
const saveFrames = () => {
  window.clearTimeout(frameSaveTimer);
  frameSaveTimer = window.setTimeout(() => {
    try { localStorage.setItem(FRAME_STORAGE, JSON.stringify(frameMemory ?? {})); } catch { /* só nesta sessão */ }
  }, 400);
};
const frameCacheKey = (role: string, node: HTMLElement) => {
  const shell = node.closest<HTMLElement>(".nvu-workspace-shell");
  return `${frameKey(role, pageFrame(node))}|${shell?.className ?? ""}|${node.dataset.nvuRetainedRoute ?? ""}|${node.dataset.nvuSwipePage ?? ""}`;
};
/** Mede de uma vez as molduras que faltam: monta todas as sondas, insere todas, lê todas e retira todas (um só
 * recálculo do documento para inserir e outro para retirar, em vez de dois por página). */
function measureFrames(role: string, nodes: HTMLElement[]) {
  const store = frameStore();
  const probes: Array<[string, FrameProbe]> = [];
  const seen = new Set<string>();
  for (const node of nodes) {
    const key = frameCacheKey(role, node);
    if (store[key] || seen.has(key)) continue;
    seen.add(key);
    const probe = driverFrameProbe(node) ?? adminFrameProbe(node);
    if (probe) probes.push([key, probe]); else store[key] = { rest: null, admin: false };
  }
  if (!probes.length) return;
  for (const [, item] of probes) item.shell.after(item.probe);
  try { for (const [key, item] of probes) store[key] = { rest: item.read(), admin: item.admin }; }
  finally { for (const [, item] of probes) item.probe.remove(); }
  if (Object.keys(store).length > 96) { for (const key of Object.keys(store).slice(0, 32)) delete store[key]; }
  saveFrames();
}
function measuredFrame(role: string, node: HTMLElement): Rest | null {
  const key = frameCacheKey(role, node);
  if (!frameStore()[key]) measureFrames(role, [node]);
  const cached = frameStore()[key];
  if (!cached) return null;
  const header = cached.admin && cached.rest ? appHeader() : null;
  return header && cached.rest ? { ...cached.rest, chrome: { [themeKey()]: readChrome(header) } } : cached.rest;
}
/** No ocioso, depois de a página assentar: deixa medidas as molduras de todas as páginas da dock já montadas. */
export function prewarmWorkspaceFrames(role: string) {
  if (typeof document === "undefined") return;
  const nodes = Array.from(document.querySelectorAll<HTMLElement>("[data-nvu-retained-route][data-nvu-swipe-page]")).filter(node => node.firstElementChild);
  if (nodes.length) measureFrames(role, nodes);
}
const knownRest = (role: string, id: string, node: HTMLElement): Rest | undefined => restStore()[pageKey(role, id)] ?? restStore()[frameKey(role, pageFrame(node))];
// Primeira visita: medir só as caixas vazias, com as classes da rota de destino.
// Sem duplicar as telas, carregar imagens ou mudar a moldura que está visível.
function driverFrameProbe(node: HTMLElement): FrameProbe | null {
  const shell = node.closest<HTMLElement>(".nvu-workspace-shell");
  const content = node.parentElement;
  const main = content?.parentElement;
  const wrap = main?.parentElement;
  const header = appHeader();
  if (!shell || !content || !main || !wrap?.classList.contains("nvu-native-shell") || !header) return null;
  const frame = pageFrame(node).split(" ");
  const hero = frame.includes("nvu-native-profile-route");
  const shallow = (original: HTMLElement) => {
    const copy = original.cloneNode(false) as HTMLElement;
    copy.removeAttribute("id");
    return copy;
  };
  const probe = shallow(shell), top = shallow(header), body = shallow(wrap), area = shallow(main), inner = shallow(content);
  for (const name of ["nvu-native-profile-route", "nvu-cover-page-shell", "nvu-landscape-dashboard", "nvu-landscape-profile"])
    probe.classList.toggle(name, frame.includes(name));
  applyHeaderFrame(top, headerFrameFromClasses(frame));
  // B164: a cópia do contêiner levava o estado da página atual. Saindo do Painel (data-nvu-shell-panel) a sonda da
  // Atividade lia a regra do cabeçalho do Painel (fio azul e outro fundo), que o cabeçalho dela não tem em repouso.
  probe.toggleAttribute("data-nvu-shell-panel", node.hasAttribute("data-nvu-panel"));
  top.toggleAttribute("data-nvu-header-panel", node.hasAttribute("data-nvu-panel"));
  if (hero) { probe.dataset.driverHero = "true"; top.dataset.nvuHeroChrome = "settled"; }
  else { delete probe.dataset.driverHero; delete top.dataset.nvuHeroChrome; }
  body.classList.toggle("nvu-native-profile-shell", hero);
  body.classList.toggle("pt-0", hero);
  body.classList.toggle("pt-11", !hero);
  body.classList.toggle("md:pt-12", !hero);
  inner.classList.toggle("nvu-native-profile-content", hero);
  for (const name of ["bg-transparent","border-transparent","text-white"]) top.classList.toggle(name, hero);
  for (const name of ["bg-white","dark:bg-nvu-page","border-b","border-gray-100","dark:border-nvu-line","md:border-b-0"]) top.classList.toggle(name, !hero);
  for (const el of header.querySelectorAll<HTMLElement>("button, [data-nvu-layout-brand], [data-nvu-background-brand]")) top.append(shallow(el));
  const page = document.createElement("div");
  page.dataset.nvuFrame = pageFrame(node);
  inner.append(page); area.append(inner); body.append(area); probe.append(top, body);
  probe.inert = true;
  Object.assign(probe.style, { position: "fixed", top: "0", left: shell.getBoundingClientRect().left+"px", width: shell.offsetWidth+"px", visibility: "hidden", pointerEvents: "none" });
  return { shell, probe, admin: false, read: () => {
    const box = page.getBoundingClientRect();
    return { top: box.top, left: box.left, width: box.width, chrome: { [themeKey()]: readChrome(top) } };
  } };
}
// O admin tem um nível a mais no contêiner e espaçamento próprio para cada destino.
function adminFrameProbe(node: HTMLElement): FrameProbe | null {
  const shell = node.closest<HTMLElement>(".nvu-workspace-shell");
  const inner = node.parentElement, content = inner?.parentElement, main = content?.parentElement;
  const body = main?.parentElement, header = appHeader();
  if (!shell || !inner || !content || !main || !body?.classList.contains("nvu-admin-shell-content") || !header) return null;
  const clone = (el: HTMLElement) => el.cloneNode(false) as HTMLElement;
  const probe = clone(shell), top = clone(header), wrap = clone(body), area = clone(main), box = clone(content), pad = clone(inner);
  const frame = pageFrame(node).split(" "), fleet = node.dataset.nvuRetainedRoute === "/admin/fleet";
  for (const name of ["nvu-central-shell","nvu-company-profile-route","nvu-native-profile-route","nvu-cover-page-shell","nvu-landscape-company"])
    probe.classList.toggle(name, frame.includes(name));
  applyHeaderFrame(top, headerFrameFromClasses(frame));
  wrap.classList.toggle("nvu-admin-company-content", frame.includes("nvu-admin-company-content"));
  box.className = "nvu-route-content flex-1 " + (fleet && shell.classList.contains("nvu-native-android") ? "p-0"
    : node.dataset.nvuSwipePage === "news" ? "p-2 sm:p-4 md:p-6" : "p-4 sm:p-6 md:p-10");
  pad.className = fleet ? "w-full" : "w-full max-w-6xl mx-auto";
  const page = document.createElement("div");
  page.dataset.nvuFrame = pageFrame(node);
  pad.append(page); box.append(pad); area.append(box); wrap.append(area); probe.append(top, wrap);
  probe.inert = true;
  Object.assign(probe.style, {position:"fixed", top:"0", left:shell.getBoundingClientRect().left+"px", width:shell.offsetWidth+"px", visibility:"hidden", pointerEvents:"none"});
  return { shell, probe, admin: true, read: () => {
    const rect = page.getBoundingClientRect();
    return { top:rect.top, left:rect.left, width:rect.width, chrome: { [themeKey()]: readChrome(header) } };
  } };
}
/** Um lado do cabeçalho no arraste: o registro do cabeçalho da página (cores e fundo em repouso), se ela está rolada
 * (conteúdo por baixo do cabeçalho) e se é o Ranking (fundo próprio, a parede do pódio). */
type ChromeSide = { chrome: Chrome | null; scrolled: boolean; ranking: boolean };
/** B164: no topo da página a camada fica vazia e o fundo da própria página aparece no cabeçalho (sem faixa, linha ou
 * sombra por cima dele). Rolada, a página leva o fundo do cabeçalho dela em repouso, para o conteúdo não passar por
 * trás dos ícones; o Ranking leva a parede dele (CSS: [data-nvu-swipe-ranking]). */
const backdrop = (layer: HTMLElement, side: ChromeSide | null) => {
  layer.style.cssText = "position:absolute;inset:0;";
  layer.removeAttribute("data-nvu-swipe-ranking");
  if (!side?.scrolled) return layer;
  if (side.ranking) { layer.setAttribute("data-nvu-swipe-ranking", ""); return layer; }
  const chrome = side.chrome;
  if (!chrome) return layer;
  layer.style.background = chrome.background;
  layer.style.borderBottom = chrome.border;
  layer.style.boxShadow = chrome.shadow;
  if (chrome.filter !== "none") layer.style.setProperty("backdrop-filter", chrome.filter);
  return layer;
};
/** Fundo do cabeçalho de cada página: durante o arraste o cabeçalho fica sem fundo e cada página leva o próprio. */
type ChromeSlide = { box: HTMLElement; current: HTMLElement; neighbor: HTMLElement; ink: Animation | null; header: HTMLElement };
/**
 * B165 (I-b): a camada fica no cabeçalho o tempo todo, escondida (display: none), e o arraste só a liga e desliga.
 * Colocar ou tirar qualquer elemento do cabeçalho refazia o estilo do documento (laboratório, CPU 4×: 22 a 51 ms no
 * início do arraste e de novo no fim); mudar o estilo de um elemento que já está lá custa menos de 1 ms. Fora do fluxo
 * (position: absolute) e escondida, não muda nada no cabeçalho em repouso. Criada no ocioso; um cabeçalho novo (outra
 * moldura) ganha a dele na primeira vez.
 */
const chromeBoxes = new WeakMap<HTMLElement, { box: HTMLElement; current: HTMLElement; neighbor: HTMLElement }>();
function chromeBox(header: HTMLElement) {
  const known = chromeBoxes.get(header);
  if (known && known.box.parentElement === header) return known;
  const box = document.createElement("div");
  box.className = "nvu-swipe-chrome";
  box.setAttribute("aria-hidden", "true");
  box.style.display = "none";
  const entry = { box, current: backdrop(document.createElement("div"), null), neighbor: backdrop(document.createElement("div"), null) };
  box.append(entry.current, entry.neighbor);
  header.prepend(box);
  chromeBoxes.set(header, entry);
  return entry;
}
export function prewarmSwipeChrome() {
  if (typeof document === "undefined") return;
  const header = appHeader();
  if (header) chromeBox(header);
}
/** O Ranking sobre outra página rola na própria camada; as demais páginas rolam o documento. */
/** Posição de `anchor` em relação à caixa de preenchimento de `parent`, que é o bloco de referência da vizinha. */
function anchorOffset(anchor: HTMLElement, parent: HTMLElement | null, parentStatic: boolean) {
  if (!parent || !parentStatic) return { top: anchor.offsetTop, left: anchor.offsetLeft };
  const box = anchor.getBoundingClientRect(), area = parent.getBoundingClientRect();
  return { top: Math.round(box.top - area.top - parent.clientTop), left: Math.round(box.left - area.left - parent.clientLeft) };
}
const rankingScrolled = (node: HTMLElement | null) => {
  const overlay = node?.closest<HTMLElement>(".nvu-ranking-overlay") ?? node?.querySelector<HTMLElement>(".nvu-ranking-overlay");
  return overlay ? overlay.scrollTop > 2 : window.scrollY > 2;
};
/** B165: oculta, a sobreposição do Ranking fica com display:none e a rolagem dela lê 0 (o navegador guarda a posição e
 * a devolve quando ela volta a aparecer). Ler depois de mostrá-la forçava o layout dela no primeiro quadro do arraste;
 * a vizinha "Ranking" usa a última rolagem vista. */
let rankingTop = 0;
let rankingWatched = false;
const watchRankingScroll = () => {
  if (rankingWatched || typeof document === "undefined") return;
  rankingWatched = true;
  document.addEventListener("scroll", event => {
    const target = event.target;
    if (target instanceof HTMLElement && target.classList.contains("nvu-ranking-overlay")) rankingTop = target.scrollTop;
  }, { capture: true, passive: true });
};

/**
 * B165 (I-c): primeira pintura da Atividade e do Ranking no ocioso depois da abertura.
 *
 * No aparelho (medição de 25/12 06:22, B164, 18 primeiras entradas em 5 aberturas) a primeira entrada em cada página
 * travava a animação do arraste (mediana 120 ms, até 557 ms) e as entradas seguintes não (mediana 0). Os quadros lentos
 * não tinham script nem estilo: a espera é a primeira pintura da página (imagens decodificadas, letras e efeitos
 * desenhados pela primeira vez neste processo). Guardada, a página nunca foi pintada.
 *
 * Aqui a página é mostrada uma vez, no lugar em que o arraste a mostraria, com opacidade 1% e sem receber toques, por
 * alguns quadros; depois volta a ficar guardada. Uma vez por página e por papel em cada abertura do app (a memória da
 * pintura é do processo). Qualquer toque, troca de rota, app em segundo plano ou giro da tela desfaz na hora.
 */
const WARM_PAGES = ["activity", "ranking"] as const;
const warmedPages = new Set<string>();

/**
 * Navegação lateral interativa entre as páginas da dock.
 *
 * Durante o arraste a página atual e a vizinha (já pré-renderizada) acompanham o dedo 1:1, lado a lado, só com
 * `translate` (composição na GPU): nenhum render do React, nenhuma montagem e nenhuma leitura de layout por quadro.
 * Ao soltar, distância e velocidade decidem concluir ou voltar; a conclusão parte da velocidade do dedo (90–150 ms)
 * e só então a rota muda. A página que chega já está no lugar e na altura de rolagem em que vai ficar, então a troca
 * do React acontece sem salto, tela vazia ou recarga.
 */
export function WorkspaceSwipeNavigation() {
  const navigation = useWorkspaceNavigation();
  const latest = useRef(navigation);
  useLayoutEffect(() => { latest.current = navigation; });
  const pending = useRef<{ id: string; finish: () => void; timer: number } | null>(null);
  const resumeGesture = useRef<(() => void) | null>(null);
  const abortGesture = useRef<(() => void) | null>(null);
  const warmPaint = useRef<((id: string) => Promise<"done" | "later"> | "done" | "later") | null>(null);

  // A rota mudou (pelo arraste ou por outro caminho): o React já mostrou a página nova e ocultou a anterior neste commit;
  // tira os ajustes temporários antes da pintura (a rolagem já foi restaurada pelo WorkspaceScrollMemory).
  useLayoutEffect(() => {
    fluidityNoteActive(navigation.active || "");
    const arrival = pending.current;
    if (arrival) {
      pending.current = null;
      window.clearTimeout(arrival.timer);
      arrival.finish();
      if (arrival.id === navigation.active) resumeGesture.current?.();
      else abortGesture.current?.();
      return;
    }
    abortGesture.current?.();
  }, [navigation.active, navigation.role, navigation.currentUser?.id]);

  // Molduras de todas as páginas da dock medidas no ocioso (e guardadas no aparelho), nunca no primeiro quadro do arraste.
  useEffect(() => {
    if (!navigation.currentUser || !navigation.active) return;
    const role = navigation.role;
    return scheduleBackgroundWork("workspace-swipe-frames", () => { prewarmWorkspaceFrames(role); prewarmSwipeChrome(); }, { priority: "prepare" });
  }, [navigation.active, navigation.role, navigation.currentUser]);

  // B165 (I-c): primeira pintura no ocioso (ver WARM_PAGES). Página ainda não pré-renderizada: tenta de novo mais tarde.
  useEffect(() => {
    if (!navigation.currentUser || !navigation.active || navigation.active === "ranking") return;
    const role = navigation.role;
    const cancels = new Set<() => void>();
    let stopped = false;
    const queue = (id: string, tries: number) => {
      const cancel = scheduleBackgroundWork(`workspace-first-paint:${id}`, async () => {
        cancels.delete(cancel);
        const result = await warmPaint.current?.(id);
        // A pré-renderização das páginas também roda no ocioso e pode levar dezenas de segundos numa abertura lenta.
        if (result === "later" && !stopped && tries < 10) {
          const timer = window.setTimeout(() => { cancels.delete(clear); if (!stopped) queue(id, tries + 1); }, 3000);
          const clear = () => window.clearTimeout(timer);
          cancels.add(clear);
        }
      }, { priority: "low" });
      cancels.add(cancel);
    };
    for (const id of WARM_PAGES) if (id !== navigation.active && !warmedPages.has(`${role}:${id}`)) queue(id, 0);
    return () => { stopped = true; for (const cancel of cancels) cancel(); cancels.clear(); };
  }, [navigation.active, navigation.role, navigation.currentUser]);

  useEffect(() => {
    watchRankingScroll();
    type Gesture = {
      x: number; y: number; width: number; active: string; role: WorkspaceDockRole;
      current: HTMLElement | null; surface: HTMLElement | null; recognized: boolean;
      /** Página visível do RetainedWorkspaceOutlet no toque (sob o Ranking, a página de fundo). Lida no toque, com o
       * estilo em dia: no primeiro quadro do arraste (depois de nvu-pager-active) a mesma leitura forçava o recálculo
       * do estilo do documento inteiro antes de mostrar a vizinha. */
      outlet: HTMLElement | null;
      samples: Array<{ x: number; t: number }>; dx: number;
      requested?: string; neighborId: string | null; neighbor: HTMLElement | null; offsetY: number; inFlow: boolean;
      saved: Saved[]; animations: Animation[]; dock: HTMLElement | null; clip: HTMLElement | null;
      cancelled: boolean; previewWatch: MutationObserver | null;
      /** Largura da área das páginas (no celular deitado a dock lateral fica fora dela). */
      area: number;
      /** Posição de arraste de cada elemento, aplicada por animação pausada: mudar o atributo `style` a cada quadro
       * reavaliaria os seletores `[style*=...]` (`:has` do layout deitado) na página inteira, ~50 ms por quadro. */
      drag: Map<HTMLElement, Animation>;
      /** Repouso da página atual (medido no reconhecimento) e da vizinha (registro anterior), em coordenadas do documento. */
      rest: Rest | null;
      chromeFrom: Chrome | null; slide: ChromeSlide | null;
      /** Leituras da vizinha feitas no reconhecimento (antes das escritas do gesto); valem para o primeiro quadro. */
      plan: NeighborPlan | null;
    };
    type NeighborPlan = {
      id: string; node: HTMLElement; inFlow: boolean; parentStatic: boolean;
      placement: { top: number; left: number; width: number; chrome: Chrome | undefined; hide: HTMLElement | null } | null;
      currentScroll: number; saved: number; docRest: number; neighborHeight: number | null; viewHeight: number;
      current: ChromeSide; neighbor: ChromeSide;
    };
    let gesture: Gesture | null = null;
    let settling: Gesture | null = null;
    // Um segundo gesto pode começar antes de o React confirmar a rota. Conservar apenas
    // coordenadas, sem reter elementos, eventos nativos ou a árvore da página anterior.
    type Point = { x: number; y: number; t: number };
    let queued: { start: Point; last?: Point; ended?: number; role: WorkspaceDockRole; uid: string } | null = null;
    const point = (event: TouchEvent): Point => ({
      x: event.touches[0].clientX, y: event.touches[0].clientY, t: event.timeStamp,
    });
    let frame = 0, suppressUntil = 0;

    const save = (g: Gesture, node: HTMLElement, names: string[]) => {
      let entry = g.saved.find(item => item.node === node);
      if (!entry) { entry = { node, props: [] }; g.saved.push(entry); }
      for (const name of names) if (!entry.props.some(([saved]) => saved === name)) entry.props.push([name, node.style.getPropertyValue(name), node.style.getPropertyPriority(name)]);
    };
    const restore = (g: Gesture, keepDisplay: (node: HTMLElement) => boolean) => {
      unguard(g);
      stopDrag(g);
      endChrome(g);
      for (const animation of g.animations) animation.cancel();
      g.animations = [];
      for (const { node, props } of g.saved) for (const [name, value, priority] of props) {
        // Depois do commit o React já decidiu quem fica visível; o display dele vale.
        if (name === "display" && keepDisplay(node)) continue;
        if (value) node.style.setProperty(name, value, priority); else node.style.removeProperty(name);
      }
      g.saved = []; g.clip = null;
      document.documentElement.classList.remove("nvu-pager-ranking", "nvu-pager-ranking-out");
      setPagerActive(false);
    };

    const unguard = (g: Gesture) => {
      g.previewWatch?.disconnect();
      g.previewWatch = null;
      unguardPreview();
      g.neighbor?.removeAttribute("data-nvu-preview");
    };
    // Activity escreve display:none!important na raiz. Liberar só a raiz já preparada,
    // mantendo as abas internas inativas. No cancelamento volta inclusive a prioridade.
    const preview = (g: Gesture, node: HTMLElement) => {
      save(g, node, ["display"]);
      node.setAttribute("data-nvu-preview", "");
      guardPreview(node);
      const show = () => {
        if (node.hasAttribute("data-nvu-preview") && node.style.display === "none") node.style.removeProperty("display");
      };
      show();
      g.previewWatch = new MutationObserver(show);
      g.previewWatch.observe(node, {attributes:true, attributeFilter:["style"]});
    };

    /** Deslocamento de arraste sem tocar no atributo `style`: só o elemento movido recalcula, nenhum seletor da página. */
    const moveTo = (g: Gesture, node: HTMLElement, value: string) => {
      const effect = g.drag.get(node)?.effect as KeyframeEffect | null | undefined;
      if (effect) { effect.setKeyframes([{ translate: value }, { translate: value }]); return; }
      if (typeof node.animate !== "function" || typeof KeyframeEffect === "undefined") { node.style.translate = value; return; }
      const animation = node.animate([{ translate: value }, { translate: value }], { duration: 1000, fill: "both" });
      animation.pause();
      animation.currentTime = 0;
      g.drag.set(node, animation);
    };
    const stopDrag = (g: Gesture, node?: HTMLElement) => {
      for (const [target, animation] of g.drag) if (!node || target === node) { animation.cancel(); g.drag.delete(target); }
    };
    // Com o Ranking (tela cheia) a distância é a largura da tela; entre as páginas do layout, a largura da área delas.
    const span = (g: Gesture) => (g.active === "ranking" || g.neighborId === "ranking" ? g.width : g.area);

    /** As páginas fora da tela (a vizinha à direita, a atual saindo para a direita) não podem alargar o documento:
     * no Android isso aumenta a área de layout (412 → 805 px na Central) e recalcula a página inteira a cada quadro.
     * `overflow-x: clip` na área das páginas corta só o que sai pelos lados, sem criar rolagem nem afetar o sticky. */
    const clipPages = (g: Gesture, node: HTMLElement | null) => {
      if (g.clip || !node || node.closest(".nvu-ranking-overlay")) return;
      const area = node.closest<HTMLElement>("main") ?? node.parentElement;
      if (!area) return;
      save(g, area, ["overflow-x"]);
      area.style.overflowX = "clip";
      g.clip = area;
    };

    const endChrome = (g: Gesture) => {
      const slide = g.slide;
      if (!slide) return;
      g.slide = null;
      stopDrag(g, slide.current); stopDrag(g, slide.neighbor);
      slide.ink?.cancel();
      slide.box.style.display = "none";
      backdrop(slide.current, null);
      backdrop(slide.neighbor, null);
      slide.header.removeAttribute("data-nvu-swipe-ink");
      slide.header.removeAttribute("data-nvu-swipe-chrome");
    };
    /** B164: em todo arraste o cabeçalho fica transparente e o fundo de cada página aparece nele, deslizando com ela
     * (antes, entre cabeçalhos iguais, a faixa do cabeçalho ficava parada por cima das duas páginas, e saindo do Ranking
     * a parede dele ia por cima da outra página). A cor dos ícones acompanha o arraste; ao concluir o cabeçalho já é o
     * da página nova, sem troca brusca. */
    const startChrome = (g: Gesture, currentSide: ChromeSide, neighborSide: ChromeSide) => {
      const header = appHeader();
      if (!header || g.slide || reduced()) return;
      // Lido antes de marcar o cabeçalho (depois disso ele fica transparente).
      const from = currentSide.chrome ?? readChrome(header);
      const to = neighborSide.chrome ?? from;
      // Dentro do cabeçalho, atrás do conteúdo dele (z-index -1 no contexto do próprio cabeçalho).
      const { box, current, neighbor } = chromeBox(header);
      backdrop(current, { ...currentSide, chrome: from });
      backdrop(neighbor, { ...neighborSide, chrome: to });
      box.style.display = "";
      header.setAttribute("data-nvu-swipe-chrome", "");
      // A cor dos ícones só é conduzida quando muda entre as páginas (foto x cabeçalho opaco); senão os botões ficam
      // com as cores deles (o avatar e o sino não mudam de cor no arraste).
      let ink: Animation | null = null;
      if ((from.ink !== to.ink || from.brand !== to.brand) && typeof header.animate === "function") {
        header.setAttribute("data-nvu-swipe-ink", "");
        ink = header.animate([
          { "--nvu-swipe-ink": from.ink, "--nvu-swipe-brand": from.brand },
          { "--nvu-swipe-ink": to.ink, "--nvu-swipe-brand": to.brand },
        ] as Keyframe[], { duration: 1000, fill: "both" });
        ink.pause();
        ink.currentTime = 0;
      }
      g.slide = { box, current, neighbor, ink, header };
    };

    /** B165: tudo o que a vizinha precisa ler do layout, lido ANTES de qualquer escrita do gesto. No reconhecimento o
     * estilo ainda está em dia (nada mudou desde o último quadro); depois de mostrar a vizinha, cada leitura (tamanho da
     * tela nas chaves do registro, rolagem da janela, rolagem do Ranking, cor do cabeçalho) refazia o estilo e o layout
     * da tela inteira com a vizinha recém-mostrada (laboratório, CPU 4×: 40 a 250 ms no primeiro quadro do arraste). */
    const planNeighbor = (g: Gesture, id: string): NeighborPlan | null => {
      const node = neighborPage(g.role, id);
      if (!node || node === g.current || !node.isConnected || !node.firstElementChild) return null;
      if (id === "ranking" && !node.querySelector(".nvu-ranking-page")) return null;
      const outletAnchor = g.outlet?.isConnected ? g.outlet : null;
      const inFlow = node === outletAnchor && g.active === "ranking";
      const theme = themeKey();
      let placement: NeighborPlan["placement"] = null;
      let parentStatic = false;
      const parent = node.parentElement;
      if (id !== "ranking" && !inFlow) {
        parentStatic = Boolean(parent && getComputedStyle(parent).position === "static");
        // Com o Ranking por cima, a página de fundo do layout não é a vizinha: some durante o arraste.
        const anchor = outletAnchor && outletAnchor !== node ? outletAnchor : null;
        // No lugar em que a vizinha fica quando é a página ativa (a moldura dela pode ser outra: foto sob o cabeçalho,
        // capa abaixo dele, margens); sem registro, no lugar da página atual.
        // Referência: o repouso da página atual. Saindo do Ranking a página de fundo está presa sob ele (sem referência):
        // a vizinha usa a posição da página de fundo.
        const rest = anchor ? measuredFrame(g.role, node) ?? knownRest(g.role, id, node) : null;
        const anchorBox = anchor && rest && !g.rest ? anchor.getBoundingClientRect() : null;
        const base = rest && anchor ? g.rest ?? { top: anchorBox!.top + window.scrollY, left: anchorBox!.left + window.scrollX } : null;
        // A vizinha fica em position:absolute dentro do pai (que passa a relative se for static). A posição da página atual
        // é lida agora em relação ao pai, sem esperar a escrita: com o pai ainda static, offsetTop seria medido a partir
        // de outro ancestral (no Painel do motorista, 44 px a mais: a altura do cabeçalho).
        const at = anchor ? anchorOffset(anchor, parent, parentStatic) : null;
        placement = {
          top: at ? at.top + (rest && base ? rest.top - base.top : 0) : parent ? parseFloat(getComputedStyle(parent).paddingTop) || 0 : 0,
          left: at ? at.left + (rest && base ? rest.left - base.left : 0) : 0,
          width: anchor ? (rest && base ? rest.width : anchor.offsetWidth) : parent?.clientWidth || g.width,
          chrome: rest && base && g.active !== "ranking" ? rest.chrome?.[theme] : undefined,
          hide: Boolean(anchor && g.active === "ranking") ? anchor : null,
        };
      }
      const currentScroll = window.scrollY;
      const known = id === "ranking" ? undefined : knownRest(g.role, id, node);
      let saved = 0, docRest = 0, neighborHeight: number | null = null;
      if (id !== "ranking") {
        const target = workspaceDockTarget(g.role, id);
        saved = target ? readWorkspaceScrollPosition(target.pathname, "", target.state) : 0;
        if (saved > 0) {
          // Altura do documento sem a página atual (lida agora) mais a altura da vizinha em repouso (do registro).
          // Sem registro, ou com a rolagem guardada perto do fim, a altura da vizinha é lida depois de mostrá-la.
          docRest = document.documentElement.scrollHeight - (inFlow || !outletAnchor ? 0 : outletAnchor.offsetHeight);
          if (inFlow) neighborHeight = 0;
          else if (known?.height !== undefined && saved <= docRest + known.height - innerHeight - 200) neighborHeight = known.height;
        }
      }
      const header = appHeader();
      const fromChrome = (g.active === "ranking" ? null : g.chromeFrom) ?? (header ? readChrome(header) : null);
      return {
        id, node, inFlow, parentStatic, placement, currentScroll, saved, docRest, neighborHeight,
        current: { chrome: fromChrome, scrolled: g.active === "ranking" ? rankingScrolled(g.surface) : currentScroll > 2, ranking: g.active === "ranking" },
        neighbor: { chrome: id === "ranking" ? null : known?.chrome?.[theme] ?? placement?.chrome ?? null,
          scrolled: id === "ranking" ? rankingTop > 2 : saved > 2, ranking: id === "ranking" },
        viewHeight: innerHeight,
      };
    };

    /** Mostra a vizinha ao lado da página atual, na altura de rolagem em que ela vai abrir. Só escritas: as leituras
     * vêm do plano (feito no reconhecimento do gesto, ou na inversão). */
    const showNeighbor = (g: Gesture, plan: NeighborPlan): HTMLElement | null => {
      const { id, node, inFlow, placement } = plan;
      if (!node.isConnected || !node.firstElementChild) return null;
      save(g, node, ["position", "top", "left", "width", "translate", "will-change", "z-index", "visibility"]);
      const parent = node.parentElement;
      if (plan.parentStatic && parent) { save(g, parent, ["position"]); parent.style.position = "relative"; }
      // B168: a página de fundo (sob o Ranking) some com opacidade 0, não com `visibility: hidden`. `visibility` é
      // herdada: escrever na raiz obrigava o navegador a recalcular o estilo da página inteira no primeiro quadro do
      // arraste e de novo ao soltar (laboratório, CPU 4×: 517–547 elementos, ~90–97 ms). A opacidade não é herdada
      // (só a raiz recalcula) e o toque na página de fundo já é barrado durante o arraste.
      if (placement?.hide) { save(g, placement.hide, ["opacity"]); placement.hide.style.opacity = "0"; }

      if (!inFlow) preview(g, node);
      node.style.setProperty("visibility", "visible");
      // Um painel retido já está aberto quando entra pelo gesto. Não repetir
      // a entrada dos cartões ao reativar o React Activity.
      node.querySelector(".nvu-opg")?.setAttribute("data-swipe-revealed", "");

      g.offsetY = 0;
      if (placement) {
        clipPages(g, node);
        node.style.position = "absolute";
        node.style.top = placement.top + "px";
        node.style.left = placement.left + "px";
        node.style.width = placement.width + "px";
        node.style.zIndex = "1";
      }
      if (id !== "ranking") {
        const grid = node.querySelector<HTMLElement>(".nvu-opg");
        if (grid) measureOperationalSpacing(grid);
        // A maioria das abas abre no topo. Medir a altura da vizinha recém-exibida
        // nesse caso forçava o layout da lista inteira antes do primeiro movimento.
        g.offsetY = plan.currentScroll;
        if (plan.saved > 0) {
          const below = plan.docRest + (plan.neighborHeight ?? node.offsetHeight);
          g.offsetY -= Math.max(0, Math.min(plan.saved, below - plan.viewHeight));
        }
      }
      // Cabeçalho de cada lado: o registro real da vizinha (lido do cabeçalho quando ela esteve em repouso) vale mais
      // que a sonda; a vizinha abre na rolagem guardada.
      startChrome(g, plan.current, plan.neighbor);
      if (id === "ranking") document.documentElement.classList.add("nvu-pager-ranking");
      markPager(node);
      node.style.willChange = "translate";
      g.inFlow = inFlow;
      return node;
    };
    const hideNeighbor = (g: Gesture) => {
      const node = g.neighbor;
      if (!node) return;
      unguard(g);
      stopDrag(g, node);
      endChrome(g);
      const entry = g.saved.find(item => item.node === node);
      if (entry) {
        for (const [name, value, priority] of entry.props) if (value) node.style.setProperty(name, value, priority); else node.style.removeProperty(name);
        g.saved = g.saved.filter(item => item !== entry);
      }
      for (const item of [...g.saved]) if (item.node !== g.current && item.node !== g.surface && item.node !== g.dock && item.node !== node.parentElement && item.node !== g.clip) {
        for (const [name, value, priority] of item.props) if (value) item.node.style.setProperty(name, value, priority); else item.node.style.removeProperty(name);
        g.saved = g.saved.filter(saved => saved !== item);
      }
      unmarkPager(node);
      g.neighbor = null; g.neighborId = null;
      document.documentElement.classList.remove("nvu-pager-ranking");
    };

    const position = (g: Gesture, dx: number) => {
      const surface = g.surface;
      if (!surface) return;
      moveTo(g, surface, `${dx}px 0px`);
      // Ranking saindo: a dock dele fica parada no lugar (a dock acompanha a página atual até concluir).
      if (g.dock) moveTo(g, g.dock, `${-dx}px 0px`);
      if (g.neighbor) moveTo(g, g.neighbor, `${dx + (dx < 0 ? span(g) : -span(g))}px ${g.neighborId === "ranking" ? 0 : g.offsetY}px`);
      if (g.slide) {
        moveTo(g, g.slide.current, `${dx}px 0px`);
        moveTo(g, g.slide.neighbor, `${dx + (dx < 0 ? span(g) : -span(g))}px 0px`);
        if (g.slide.ink) g.slide.ink.currentTime = Math.min(1, Math.abs(dx) / Math.max(1, span(g))) * 1000;
      }
    };

    const paint = () => {
      frame = 0;
      const g = gesture;
      if (!g || !g.recognized || !g.surface) return;
      const raw = g.samples[g.samples.length - 1].x - g.x;
      const wanted = workspaceNeighbor(g.active, raw);
      const first = g.plan;
      g.plan = null;
      if (wanted !== g.neighborId) {
        hideNeighbor(g);
        if (wanted && g.current && !reduced()) {
          const plan = first?.id === wanted ? first : planNeighbor(g, wanted);
          const node = plan ? showNeighbor(g, plan) : null;
          if (node) { g.neighbor = node; g.neighborId = wanted; }
          else if (g.requested !== wanted) {
            g.requested = wanted;
            requestWorkspacePrerender(wanted);
          }
        }
      }
      // Sem vizinha (primeira/última página, ou ainda não pronta): resistência curta, sem elástico exagerado.
      g.dx = g.neighbor ? Math.max(-span(g), Math.min(span(g), raw)) : pagerEdgeResistance(raw, span(g));
      position(g, g.dx);
    };

    const end = (restoreAll = true) => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      const g = gesture;
      gesture = null;
      if (g?.recognized) fluiditySwipeEnd();
      if (g && restoreAll) restore(g, () => false);
    };
    const interrupt = () => {
      endWarm();
      queued = null;
      end(true);
      if (settling) {
        const old = settling;
        settling = null;
        old.cancelled = true;
        restore(old, () => false);
      }
      if (pending.current) {
        window.clearTimeout(pending.current.timer);
        pending.current.finish();
        pending.current = null;
      }
    };
    abortGesture.current = interrupt;

    /** B165 (I-c): primeira pintura no ocioso (ver WARM_PAGES). */
    let warming: { g: Gesture; node: HTMLElement; id: string; done: () => void } | null = null;
    const endWarm = () => {
      const w = warming;
      if (!w) return;
      warming = null;
      // Se a rota mudou para esta página no meio, o React já a mostrou: o display dele vale.
      restore(w.g, node => node === w.node && latest.current.active === w.id);
      w.done();
    };
    warmPaint.current = (id: string) => {
      const nav = latest.current;
      if (!nav.currentUser || !nav.active || nav.active === "ranking" || nav.active === id) return "done";
      const key = `${nav.role}:${id}`;
      if (warmedPages.has(key)) return "done";
      if (warming || gesture || settling || pending.current || queued || hasDialog() || reduced() || document.hidden) return "later";
      const current = currentPage(nav.active);
      if (!current) return "later";
      const g: Gesture = {
        x: 0, y: 0, width: innerWidth, active: nav.active, role: nav.role,
        current, surface: current, recognized: false, outlet: current, samples: [], dx: 0,
        neighborId: null, neighbor: null, offsetY: 0, inFlow: false, saved: [], animations: [], dock: null, clip: null, cancelled: false, previewWatch: null,
        area: innerWidth, drag: new Map(), rest: null, chromeFrom: null, slide: null, plan: null,
      };
      const plan = planNeighbor(g, id);
      if (!plan || plan.inFlow) return "later";
      const { node, placement } = plan;
      warmedPages.add(key);
      save(g, node, ["position", "top", "left", "width", "z-index", "visibility", "opacity", "pointer-events"]);
      const parent = node.parentElement;
      if (plan.parentStatic && parent) { save(g, parent, ["position"]); parent.style.position = "relative"; }
      preview(g, node);
      g.neighbor = node;
      if (placement) {
        node.style.position = "absolute";
        node.style.top = placement.top + "px";
        node.style.left = placement.left + "px";
        node.style.width = placement.width + "px";
        node.style.zIndex = "1";
      }
      node.style.setProperty("visibility", "visible");
      node.style.setProperty("pointer-events", "none");
      // 1% e não 0: com opacidade 0 o navegador nem desenha a camada (e nada fica pronto); 1% não muda a cor na tela.
      node.style.setProperty("opacity", "0.01");
      return new Promise<"done">(resolve => {
        const w = { g, node, id, done: () => resolve("done") };
        warming = w;
        // Dois quadros com a página na tela (desenho e pintura) e uma pausa para a GPU terminar; depois volta a guardar.
        requestAnimationFrame(() => requestAnimationFrame(() => window.setTimeout(() => { if (warming === w) endWarm(); }, 120)));
      });
    };

    const begin = (start: Point) => {
      const nav = latest.current;
      if (!nav.currentUser || !nav.active || hasDialog()) return;
      const current = currentPage(nav.active);
      const surface = current || Array.from(document.querySelectorAll<HTMLElement>("main")).find(node => shown(node) && !node.closest("[inert],[hidden]")) || null;
      if (!surface) return;
      gesture = {
        x: start.x, y: start.y, width: innerWidth, active: nav.active, role: nav.role,
        current, surface, recognized: false, outlet: nav.active === "ranking" ? visibleOutletPage() : current, samples: [{ x: start.x, t: start.t }], dx: 0,
        neighborId: null, neighbor: null, offsetY: 0, inFlow: false, saved: [], animations: [], dock: null, clip: null, cancelled: false, previewWatch: null,
        area: innerWidth, drag: new Map(), rest: null, chromeFrom: null, slide: null, plan: null,
      };
    };

    const onStart = (event: TouchEvent) => {
      endWarm();
      queued = null;
      if (gesture) end(true);
      if (event.touches.length !== 1) return;
      suppressUntil = 0; // Um novo toque real não é o clique sintético do arraste anterior.
      if (settling) for (const animation of settling.animations) animation.finish();
      const nav = latest.current;
      if (!nav.currentUser || !nav.active || isSwipeIgnoredTarget(event.target)) return;
      const start = point(event);
      if (start.x < 20 || start.x > innerWidth - 20) return;
      if (settling || pending.current) {
        if (!hasDialog()) queued = { start, role: nav.role, uid: nav.currentUser.id };
      } else begin(start);
    };

    const move = (sample: Point, event?: TouchEvent) => {
      const g = gesture;
      if (!g) return;
      if (!g.surface?.isConnected) { end(true); return; }
      const x = sample.x - g.x, y = Math.abs(sample.y - g.y);
      if (!g.recognized) {
        if (y >= 7 && y >= Math.abs(x)) { end(true); return; }
        if (Math.abs(x) < 7 || Math.abs(x) < y * 1.3) return;
        g.recognized = true;
        const main = g.surface.closest("main");
        if (main && main.clientWidth > 0) g.area = main.clientWidth;
        // A página atual está em repouso: guarda onde ela fica e o cabeçalho dela (vale para quando ela for a vizinha).
        if (g.current && g.active !== "ranking" && g.current.matches("[data-nvu-retained-route]")) {
          g.rest = recordRest(g.role, g.active, g.current);
          g.chromeFrom = g.rest.chrome?.[themeKey()] ?? null;
        }
        // B165: as leituras da vizinha deste lado também agora, com o estilo ainda em dia (antes das escritas abaixo).
        const side = workspaceNeighbor(g.active, x);
        g.plan = side && g.current && !reduced() ? planNeighbor(g, side) : null;
        save(g, g.surface, ["translate", "will-change"]);
        g.surface.style.willChange = "translate";
        clipPages(g, g.surface);
        if (g.active === "ranking") {
          document.documentElement.classList.add("nvu-pager-ranking-out");
          g.dock = g.surface.querySelector<HTMLElement>(".nvu-workspace-dock-region");
          if (g.dock) save(g, g.dock, ["translate"]);
        }
        // B167: sem classe no <html> (ver lib/pagerState): só o que se move recebe o CSS do arraste.
        setPagerActive(true);
        markPager(g.surface);
        markPager(appHeader());
        markPager(g.surface.closest<HTMLElement>(".nvu-native-content"));
        fluiditySwipeStart(g.active, sample.t);
      }
      if (event?.cancelable) event.preventDefault();
      g.samples.push({ x: sample.x, t: sample.t });
      if (g.samples.length > 8) g.samples.shift();
      // Uma escrita de composição por quadro; nenhum render do React durante o arraste.
      if (!frame) frame = requestAnimationFrame(paint);
    };

    const onMove = (event: TouchEvent) => {
      if (!gesture && !queued) return;
      if (event.touches.length !== 1) { queued = null; end(true); return; }
      const sample = point(event);
      if (!queued) { move(sample, event); return; }
      const dx = Math.abs(sample.x - queued.start.x), dy = Math.abs(sample.y - queued.start.y);
      if (!queued.last && dy >= 7 && dy >= dx) { queued = null; return; }
      if (queued.last || (dx >= 7 && dx >= dy * 1.3)) {
        if (event.cancelable) event.preventDefault();
        queued.last = sample;
      }
    };

    const settle = (g: Gesture, commit: boolean, velocity: number) => {
      const surface = g.surface!;
      const toward = g.dx < 0 ? -1 : 1;
      const width = span(g);
      const finalX = commit ? toward * width : 0;
      const { duration, easing } = pagerSettle(finalX - g.dx, commit ? velocity : Math.sign(velocity) === -toward ? velocity : 0);
      const neighborFrom = g.neighbor ? `${g.dx - toward * width}px ${g.neighborId === "ranking" ? 0 : g.offsetY}px` : "";
      const neighborTo = g.neighbor ? `${finalX - toward * width}px ${g.neighborId === "ranking" ? 0 : g.offsetY}px` : "";
      // Daqui em diante a posição final fica no style (uma escrita por gesto) e a conclusão anima até ela.
      stopDrag(g);
      surface.style.translate = `${finalX}px 0`;
      if (g.dock) g.dock.style.translate = `${-finalX}px 0`;
      if (g.neighbor) g.neighbor.style.translate = neighborTo;
      const slide = g.slide;
      if (slide) {
        stopDrag(g, slide.current); stopDrag(g, slide.neighbor);
        const sideFrom = g.dx - toward * width, sideTo = finalX - toward * width;
        slide.current.style.translate = `${finalX}px 0`;
        slide.neighbor.style.translate = `${sideTo}px 0`;
        const progress = Math.min(1, Math.abs(g.dx) / Math.max(1, width));
        if (slide.ink) { slide.ink.currentTime = (commit ? 1 : 0) * 1000; }
        if (duration > 0 && slide.current.animate && !reduced()) {
          g.animations.push(slide.current.animate([{ translate: `${g.dx}px 0` }, { translate: `${finalX}px 0` }], { duration, easing }));
          g.animations.push(slide.neighbor.animate([{ translate: `${sideFrom}px 0` }, { translate: `${sideTo}px 0` }], { duration, easing }));
          if (slide.ink && slide.ink.effect) {
            const from = (slide.ink.effect as KeyframeEffect).getKeyframes();
            const ink = slide.header.animate(commit ? from : [...from].reverse(), { duration: duration / Math.max(0.05, commit ? 1 - progress : progress), easing, fill: "both" });
            ink.currentTime = (commit ? progress : 1 - progress) * (duration / Math.max(0.05, commit ? 1 - progress : progress));
            g.animations.push(ink);
            slide.ink.cancel();
            slide.ink = ink;
          }
        }
      }
      if (duration > 0 && surface.animate && !reduced()) {
        g.animations.push(surface.animate([{ translate: `${g.dx}px 0` }, { translate: `${finalX}px 0` }], { duration, easing }));
        if (g.dock) g.animations.push(g.dock.animate([{ translate: `${-g.dx}px 0` }, { translate: `${-finalX}px 0` }], { duration, easing }));
        if (g.neighbor) g.animations.push(g.neighbor.animate([{ translate: neighborFrom }, { translate: neighborTo }], { duration, easing }));
      }
      settling = g;
      return Promise.all(g.animations.map(animation => animation.finished.catch(() => undefined))).then(() => { if (settling === g) settling = null; });
    };

    const complete = (releasedAt: number) => {
      const g = gesture;
      if (!g) return;
      if (frame) { cancelAnimationFrame(frame); frame = 0; }
      if (!g.recognized) { end(true); return; }
      suppressUntil = performance.now() + 120;
      paint();
      gesture = null;
      const velocity = releaseVelocity(g.samples, releasedAt);
      const raw = g.samples[g.samples.length - 1].x - g.x;
      const nextId = workspaceNeighbor(g.active, raw);
      const stillHere = latest.current.active === g.active && !hasDialog();
      const interactive = Boolean(g.neighbor && g.neighborId === nextId);
      const commit = Boolean(nextId) && stillHere && pagerShouldCommit({ dx: interactive ? g.dx : raw, velocity, width: span(g), hasNeighbor: true })
        && (interactive || Math.abs(raw) >= span(g) * 0.18 || Math.abs(velocity) >= 0.45);
      if (!commit || !nextId) {
        // Volta: as duas páginas retornam juntas e a vizinha é ocultada de novo.
        fluiditySwipeRelease(null);
        void settle(g, false, velocity).then(() => { fluiditySwipeEnd(); if (!g.cancelled) { restore(g, () => false); resumeGesture.current?.(); } });
        return;
      }
      fluiditySwipeRelease(nextId);
      const select = () => {
        if (g.cancelled) { fluiditySwipeEnd(); return; }
        if (latest.current.active !== g.active || hasDialog()) {
          queued = null;
          fluiditySwipeEnd();
          restore(g, () => false);
          return;
        }
        fluiditySwipeCommit();
        pending.current = {
          id: nextId,
          finish: () => restore(g, node => node === g.neighbor || node === g.current),
          timer: window.setTimeout(() => {
            if (pending.current?.id !== nextId) return;
            pending.current = null;
            queued = null;
            restore(g, () => false);
          }, 1500),
        };
        latest.current.select(nextId);
      };
      if (interactive) void settle(g, true, velocity).then(select);
      else {
        // Sem prévia, abrir o destino já, sem esperar uma animação de retorno.
        restore(g, () => false);
        select();
      }
    };

    const onEnd = (event: TouchEvent) => {
      if (!event.changedTouches.length) { queued = null; end(true); return; }
      if (queued) {
        if (queued.last) { queued.ended = event.timeStamp; suppressUntil = performance.now() + 120; }
        else queued = null;
        return;
      }
      complete(event.timeStamp);
    };
    resumeGesture.current = () => {
      const next = queued;
      queued = null;
      if (!next || next.uid !== latest.current.currentUser?.id || next.role !== latest.current.role) return;
      begin(next.start);
      if (next.last) move(next.last);
      if (next.ended !== undefined) complete(next.ended);
    };

    const onCancel = () => {
      queued = null;
      const g = gesture;
      if (!g) return;
      gesture = null;
      if (frame) { cancelAnimationFrame(frame); frame = 0; }
      restore(g, () => false);
    };
    /**
     * 1.0.714: o elemento sob o dedo pode sair do documento no meio do gesto (slides do pódio, números e cartões que o
     * React troca). Os eventos seguintes do toque continuam indo para ele, mas sem chegar ao `document`: o arraste ficava
     * parado no meio, com as duas páginas deslocadas. O alvo do toque também ouve o gesto, só enquanto estiver fora do
     * documento (dentro dele o evento já sobe até o `document`, sem tratar duas vezes).
     */
    let touchTarget: EventTarget | null = null;
    const detached = (event: Event) => event.currentTarget instanceof Node && !event.currentTarget.isConnected;
    const onTargetMove = (event: Event) => { if (detached(event)) onMove(event as TouchEvent); };
    const onTargetEnd = (event: Event) => { if (detached(event)) { onEnd(event as TouchEvent); release(); } };
    const onTargetCancel = (event: Event) => { if (detached(event)) { onCancel(); release(); } };
    const release = () => {
      if (!touchTarget) return;
      touchTarget.removeEventListener("touchmove", onTargetMove);
      touchTarget.removeEventListener("touchend", onTargetEnd);
      touchTarget.removeEventListener("touchcancel", onTargetCancel);
      touchTarget = null;
    };
    const follow = (event: TouchEvent) => {
      release();
      if ((!gesture && !queued) || !event.target || event.target === document) return;
      touchTarget = event.target;
      touchTarget.addEventListener("touchmove", onTargetMove, { passive: false });
      touchTarget.addEventListener("touchend", onTargetEnd, { passive: true });
      touchTarget.addEventListener("touchcancel", onTargetCancel, { passive: true });
    };
    const onStartFollow = (event: TouchEvent) => { onStart(event); follow(event); };
    const onEndRelease = (event: TouchEvent) => { onEnd(event); if (!event.touches.length) release(); };
    const onCancelRelease = () => { onCancel(); release(); };
    // App em segundo plano no meio do gesto: o fim do toque não chega; as páginas voltam para o lugar.
    const onHidden = () => { if (document.hidden) { release(); interrupt(); } };
    const onClick = (event: MouseEvent) => { if (event.detail && performance.now() < suppressUntil) { event.preventDefault(); event.stopImmediatePropagation(); } };
    const onResize = interrupt;
    document.addEventListener("touchstart", onStartFollow, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: false });
    document.addEventListener("touchend", onEndRelease, { passive: true });
    document.addEventListener("touchcancel", onCancelRelease, { passive: true });
    document.addEventListener("click", onClick, true);
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("resize", onResize);
    return () => {
      release(); interrupt(); abortGesture.current = null; resumeGesture.current = null; warmPaint.current = null;
      document.removeEventListener("touchstart", onStartFollow); document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEndRelease); document.removeEventListener("touchcancel", onCancelRelease);
      document.removeEventListener("click", onClick, true); document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("resize", onResize);
    };
  }, []);
  return null;
}
