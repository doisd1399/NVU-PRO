/**
 * Estado da página ativa publicado como atributos (1.0.716 B152).
 *
 * Algumas regras de estilo perguntavam ao navegador, com `:has()`, qual página está ativa: `body:has(...)`,
 * `.nvu-workspace-shell:has(...)`, `html:has(...)`, `.nvu-central-page:has(...)`. No Chrome todas as regras com
 * `:has()` dividem uma única lista de invalidação, e nela há regras que terminam em `*`, `div`, `span`… Então, a
 * cada troca de página (o atributo `data-nvu-active-route` muda dentro do body), o navegador recalculava o estilo do
 * documento inteiro, inclusive o das páginas guardadas, que pagavam a conta quando voltavam a aparecer
 * (aparelho: ~85 ms de estilo por entrada de página; laboratório, CPU 4×: 150–270 ms, até três vezes por troca).
 *
 * Aqui a mesma pergunta é feita uma vez, com o mesmo seletor (`element.matches(":has(...)")`, portanto com o mesmo
 * resultado), e a resposta vira um atributo. O CSS lê o atributo, repetido para manter a especificidade original.
 * O atributo só é escrito quando o resultado muda.
 *
 * Quem chama: o RetainedWorkspaceOutlet depois de cada commit (antes da pintura), a marca da gestão em pé, a Central
 * e os painéis retidos quando ficam ativos ou deixam de estar. Um MutationObserver cobre qualquer outro caminho.
 *
 * B162: as regras só rodam quando algo de que elas dependem mudou. Cada rodada custa ~9 ms no laboratório (CPU 4×,
 * documento com as páginas guardadas) e uma troca de página chamava 5 a 8 rodadas (o observador duas vezes, a marca
 * da gestão, o RetainedWorkspaceOutlet e a limpeza da marca), todas no quadro da troca. Agora quem chama primeiro pega
 * as mudanças pendentes do observador (`takeRecords`) e roda as regras uma vez; os demais, no mesmo quadro, não
 * encontram mais nada e não repetem. O observador vê os atributos das regras, a classe dos elementos (só conta quando
 * muda uma das classes usadas nas regras) e a inserção ou remoção de elementos que elas usam (RELEVANT). Os seletores
 * são os mesmos, portanto o resultado também.
 */

type Target = () => Iterable<Element>;
type Rule = { attr: string; targets: Target; when: string };

const ACTIVE_GX = ':is(.nvu-central-page, .nvu-company-profile-page, .nvu-gx-scope) > [data-gx="portrait"]:is([data-nvu-active-route="true"] *, :not([data-nvu-retained-route] *))';
const PANEL_ROUTE = "[data-nvu-panel][data-nvu-active-route]";
const CG_ON = ':is(.nvu-cg[data-cg-active="true"],[data-gx="portrait"])';
const IDLE_CHROME = '.nvu-profile-stack:not(.nvu-profile-cover-stack) > .nvu-driver-surface > .nvu-ops-card-panel[data-nvu-panel-active="true"] :is(.nvu-idle-view, .nvu-current-op-page)';

const body: Target = () => (document.body ? [document.body] : []);
const html: Target = () => [document.documentElement];
const all = (selector: string): Target => () => document.querySelectorAll(selector);

/** Cada regra: atributo, onde ele fica e a condição original (o que estava dentro do `:has()`). */
export const ROUTE_STATE_RULES: readonly Rule[] = [
  { attr: "data-nvu-gx-active", targets: body, when: `:has(${ACTIVE_GX})` },
  { attr: "data-nvu-idle-chrome", targets: body, when: `:has(${IDLE_CHROME})` },
  { attr: "data-nvu-panel-route", targets: html, when: `:has(${PANEL_ROUTE})` },
  { attr: "data-nvu-shell-panel", targets: all(".nvu-workspace-shell"), when: `:has(${PANEL_ROUTE})` },
  // B169: o mesmo estado no cabeçalho. A regra das cores dos ícones do cabeçalho (button > svg) presa ao contêiner
  // marcava para recálculo todo svg da tela, inclusive das páginas guardadas, a cada entrada e saída do Painel.
  { attr: "data-nvu-header-panel", targets: all(".nvu-workspace-shell > :is(.nvu-native-header, .nvu-admin-header)"), when: `.nvu-workspace-shell:has(${PANEL_ROUTE}) > *` },
  {
    attr: "data-nvu-shell-gx",
    targets: all(".nvu-workspace-shell"),
    when: `:is(:has([data-nvu-active-route] ${CG_ON}), :not(:has([data-nvu-retained-route])):has(${CG_ON}), :has([data-gx="portrait"]:not([data-nvu-retained-route] *)))`,
  },
  { attr: "data-nvu-cg-on", targets: all(".nvu-central-page"), when: `:has(${CG_ON})` },
];

/** Classes e atributos que aparecem nas regras (condições e alvos). Uma inserção ou remoção sem nenhum deles, ou uma
 * troca de classe que não envolve estas classes, não muda nenhum resultado. O teste test-route-state-attrs confere que
 * a lista cobre todas as regras. */
export const ROUTE_STATE_CLASSES: readonly string[] = [
  "nvu-central-page", "nvu-company-profile-page", "nvu-gx-scope", "nvu-cg", "nvu-profile-stack", "nvu-profile-cover-stack",
  "nvu-driver-surface", "nvu-ops-card-panel", "nvu-idle-view", "nvu-current-op-page", "nvu-workspace-shell",
  "nvu-native-header", "nvu-admin-header",
];
export const ROUTE_STATE_ATTRIBUTES: readonly string[] = [
  "data-nvu-active-route", "data-nvu-retained-route", "data-nvu-panel", "data-nvu-panel-active", "data-cg-active", "data-gx",
];
const RELEVANT = [...ROUTE_STATE_CLASSES.map(name => `.${name}`), ...ROUTE_STATE_ATTRIBUTES.map(name => `[${name}]`)].join(",");
const RELEVANT_CLASSES = new Set(ROUTE_STATE_CLASSES);

let supported: boolean | null = null;
let observer: MutationObserver | null = null;
let applied = false;
/** As regras já rodaram nesta tarefa (até a próxima microtarefa): o que mudou depois está na fila do observador. */
let fresh = false;

function hasSupport(): boolean {
  if (supported === null) {
    try { supported = typeof document !== "undefined" && typeof CSS !== "undefined" && CSS.supports("selector(:has(a))"); }
    catch { supported = false; }
  }
  return supported;
}

const relevantClasses = (value: string | null | undefined) =>
  (value || "").split(/\s+/).filter(name => RELEVANT_CLASSES.has(name)).sort().join(" ");

function relevantNode(node: Node): boolean {
  if (node.nodeType !== 1) return false;
  const element = node as Element;
  return element.matches(RELEVANT) || element.querySelector(RELEVANT) !== null;
}

/** Alguma das mudanças pode mudar o resultado de uma regra? */
function relevant(records: readonly MutationRecord[]): boolean {
  for (const record of records) {
    if (record.type === "attributes") {
      if (record.attributeName !== "class") return true;
      const target = record.target as Element;
      if (relevantClasses(record.oldValue) !== relevantClasses(target.getAttribute("class"))) return true;
      continue;
    }
    for (const node of record.addedNodes) if (relevantNode(node)) return true;
    for (const node of record.removedNodes) if (relevantNode(node)) return true;
  }
  return false;
}

function observe() {
  if (observer || typeof MutationObserver === "undefined" || !document.body) return;
  // O callback já roda numa microtarefa, antes da pintura; mudanças que outro chamador já pegou não chegam aqui.
  observer = new MutationObserver(records => { if (relevant(records)) apply(); });
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeOldValue: true,
    attributeFilter: [...ROUTE_STATE_ATTRIBUTES, "class"],
  });
}

function apply() {
  applied = true;
  if (!fresh) { fresh = true; queueMicrotask(() => { fresh = false; }); }
  for (const rule of ROUTE_STATE_RULES) {
    for (const element of rule.targets()) {
      const on = element.matches(rule.when);
      if (on !== element.hasAttribute(rule.attr)) {
        if (on) element.setAttribute(rule.attr, "");
        else element.removeAttribute(rule.attr);
      }
    }
  }
}

/**
 * Publica os atributos agora, antes da pintura, se algo de que as regras dependem mudou desde a última vez (barato
 * quando nada mudou: só lê a fila do observador). `force` roda as regras mesmo sem mudança vista, a menos que elas já
 * tenham rodado nesta mesma tarefa (o RetainedWorkspaceOutlet usa a cada navegação, como garantia).
 */
export function syncRouteStateAttrs(force = false): void {
  // Sem :has() as regras antigas eram descartadas pelo navegador; sem o atributo as novas também não valem.
  if (typeof document === "undefined" || !hasSupport()) return;
  const pending = observer ? observer.takeRecords() : [];
  if ((force && !fresh) || !applied || !observer || relevant(pending)) apply();
  observe();
}
