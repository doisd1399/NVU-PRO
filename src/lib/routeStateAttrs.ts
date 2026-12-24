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
  {
    attr: "data-nvu-shell-gx",
    targets: all(".nvu-workspace-shell"),
    when: `:is(:has([data-nvu-active-route] ${CG_ON}), :not(:has([data-nvu-retained-route])):has(${CG_ON}), :has([data-gx="portrait"]:not([data-nvu-retained-route] *)))`,
  },
  { attr: "data-nvu-cg-on", targets: all(".nvu-central-page"), when: `:has(${CG_ON})` },
];

let supported: boolean | null = null;
let observer: MutationObserver | null = null;
let queued = false;

function hasSupport(): boolean {
  if (supported === null) {
    try { supported = typeof document !== "undefined" && typeof CSS !== "undefined" && CSS.supports("selector(:has(a))"); }
    catch { supported = false; }
  }
  return supported;
}

function observe() {
  if (observer || typeof MutationObserver === "undefined" || !document.body) return;
  observer = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; syncRouteStateAttrs(); });
  });
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["data-nvu-active-route", "data-nvu-retained-route", "data-nvu-panel", "data-nvu-panel-active", "data-cg-active", "data-gx"],
  });
}

/** Recalcula os atributos agora (barato: um `matches` por elemento-alvo; escreve só o que mudou). */
export function syncRouteStateAttrs(): void {
  // Sem :has() as regras antigas eram descartadas pelo navegador; sem o atributo as novas também não valem.
  if (typeof document === "undefined" || !hasSupport()) return;
  for (const rule of ROUTE_STATE_RULES) {
    for (const element of rule.targets()) {
      const on = element.matches(rule.when);
      if (on !== element.hasAttribute(rule.attr)) {
        if (on) element.setAttribute(rule.attr, "");
        else element.removeAttribute(rule.attr);
      }
    }
  }
  observe();
}
