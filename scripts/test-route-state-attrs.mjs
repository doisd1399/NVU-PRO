// B162: lib/routeStateAttrs só roda as regras quando algo de que elas dependem mudou. Este teste confere, no Chromium:
//  (a) as listas ROUTE_STATE_CLASSES / ROUTE_STATE_ATTRIBUTES cobrem todas as classes e atributos usados nas regras;
//  (b) depois de mudanças aleatórias no DOM (atributos, classes, inserção, remoção, mudanças irrelevantes), os atributos
//      publicados são sempre iguais à avaliação completa de cada regra (`element.matches(when)`), tanto por chamada
//      direta (com e sem `force`) quanto só pelo observador;
//  (c) chamadas sem mudança relevante não rodam as regras de novo (nenhum `matches(":has(...)")`).
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { build } from "esbuild";
import { chromium } from "playwright";

const source = await fs.readFile("src/lib/routeStateAttrs.ts", "utf8");
const rulesSource = source.slice(source.indexOf("const ACTIVE_GX"), source.indexOf("export const ROUTE_STATE_CLASSES"));
assert.ok(rulesSource.length > 200, "trecho das regras não encontrado");
const literals = [...rulesSource.matchAll(/(["'`])((?:\\.|(?!\1).)*)\1/gs)].map((match) => match[2]);
const usedClasses = new Set(literals.flatMap((text) => [...text.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((match) => match[1])));
const usedAttributes = new Set(literals.flatMap((text) => [...text.matchAll(/\[([a-zA-Z][\w-]*)/g)].map((match) => match[1])));

const bundle = await build({
  entryPoints: ["src/lib/routeStateAttrs.ts"], bundle: true, write: false, format: "iife", globalName: "RSA", target: "es2020",
});
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent("<!doctype html><html><head></head><body></body></html>");
  // Conta as rodadas de regras: toda regra usa :has() e nada mais no módulo usa.
  await page.addScriptTag({ content: `
    window.hasMatches = 0;
    const original = Element.prototype.matches;
    Element.prototype.matches = function (selector) {
      if (String(selector).includes(":has(")) window.hasMatches++;
      return original.call(this, selector);
    };
  ` });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });

  // (a) cobertura das listas
  const lists = await page.evaluate(() => ({
    classes: [...window.RSA.ROUTE_STATE_CLASSES], attributes: [...window.RSA.ROUTE_STATE_ATTRIBUTES],
    written: window.RSA.ROUTE_STATE_RULES.map((rule) => rule.attr),
  }));
  for (const name of usedClasses) assert.ok(lists.classes.includes(name), `classe .${name} usada nas regras e fora de ROUTE_STATE_CLASSES`);
  for (const name of usedAttributes) {
    assert.ok(!lists.written.includes(name), `a condição de uma regra lê o atributo ${name}, escrito por outra regra`);
    assert.ok(lists.attributes.includes(name), `atributo [${name}] usado nas regras e fora de ROUTE_STATE_ATTRIBUTES`);
  }
  assert.ok(usedClasses.size >= 8 && usedAttributes.size >= 5, `poucas classes/atributos encontrados: ${[...usedClasses]} ${[...usedAttributes]}`);

  // (b) equivalência com mudanças aleatórias
  const result = await page.evaluate(async ({ classes, attributes }) => {
    const { syncRouteStateAttrs, ROUTE_STATE_RULES } = window.RSA;
    let seed = 162;
    const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const pick = (list) => list[Math.floor(random() * list.length)];
    const values = {
      "data-nvu-active-route": ["true", "false", ""], "data-nvu-retained-route": ["", "true"], "data-nvu-panel": ["ops", ""],
      "data-nvu-panel-active": ["true", "false"], "data-cg-active": ["true", "false"], "data-gx": ["portrait", "landscape"],
    };
    const otherClasses = ["x-a", "x-b", "nvu-other"];
    const make = (spec) => {
      const [tag, cls = "", attrs = {}] = spec;
      const element = document.createElement(tag);
      if (cls) element.className = cls;
      for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
      return element;
    };
    // Estruturas reais (para as regras ficarem verdadeiras de fato) e elementos soltos.
    const templates = [
      () => { const shell = make(["div", "nvu-workspace-shell"]); const route = make(["div", "", { "data-nvu-active-route": "true" }]);
        const central = make(["div", "nvu-central-page"]); central.append(make(["i", "", { "data-gx": "portrait" }]));
        route.append(central); shell.append(route); return shell; },
      () => { const route = make(["section", "", { "data-nvu-panel": "ops", "data-nvu-active-route": "true" }]); return route; },
      () => { const shell = make(["div", "nvu-workspace-shell"]); shell.append(make(["header", pick(["nvu-native-header", "nvu-admin-header"])]));
        if (random() < 0.5) shell.append(make(["section", "", { "data-nvu-panel": "ops", "data-nvu-active-route": "true" }])); return shell; },
      () => { const stack = make(["div", "nvu-profile-stack"]); const surface = make(["div", "nvu-driver-surface"]);
        const panel = make(["div", "nvu-ops-card-panel", { "data-nvu-panel-active": "true" }]); const inner = make(["div"]);
        inner.append(make(["div", pick(["nvu-idle-view", "nvu-current-op-page"])])); panel.append(inner); surface.append(panel); stack.append(surface); return stack; },
      () => { const retained = make(["div", "", { "data-nvu-retained-route": "" }]); const cg = make(["div", "nvu-cg", { "data-cg-active": "true" }]);
        retained.append(cg); return retained; },
      () => make(["div", pick(classes) + " " + pick(otherClasses), { [pick(attributes)]: "true" }]),
      () => make([pick(["div", "span", "i"]), pick(otherClasses)]),
    ];
    const elements = () => [...document.body.querySelectorAll("*")];
    const randomParent = () => (random() < 0.25 ? document.body : pick(elements()) || document.body);
    for (let i = 0; i < 18; i++) randomParent().append(pick(templates)());

    const mutate = () => {
      const all = elements();
      const target = pick(all) || document.body;
      const kind = random();
      if (kind < 0.25) {
        const name = pick(attributes);
        if (random() < 0.3) target.removeAttribute(name); else target.setAttribute(name, pick(values[name]));
      } else if (kind < 0.45) target.classList.toggle(pick(classes));
      else if (kind < 0.55) target.classList.toggle(pick(otherClasses));
      else if (kind < 0.62) target.setAttribute("data-other", String(random()));
      else if (kind < 0.72) randomParent().append(pick(templates)());
      else if (kind < 0.8) { if (target !== document.body && all.length > 12) target.remove(); }
      else if (kind < 0.86) { const parent = randomParent(); if (target !== document.body && !target.contains(parent)) parent.append(target); }
      else if (kind < 0.92) { const name = pick(attributes); document.querySelectorAll(`[${name}]`).forEach((element) => element.removeAttribute(name)); }
      else target.append(document.createTextNode("t"));
    };
    const mismatches = [];
    const seen = Object.fromEntries(ROUTE_STATE_RULES.map((rule) => [rule.attr, { on: 0, off: 0 }]));
    const check = (step, mode) => {
      for (const rule of ROUTE_STATE_RULES) for (const element of rule.targets()) {
        const expected = element.matches(rule.when);
        seen[rule.attr][expected ? "on" : "off"]++;
        if (expected !== element.hasAttribute(rule.attr)) mismatches.push(`${step}/${mode}: ${rule.attr} ${element.tagName}.${element.className}`);
      }
    };
    syncRouteStateAttrs();
    check(0, "início");
    for (let step = 1; step <= 600; step++) {
      const count = 1 + Math.floor(random() * 4);
      for (let i = 0; i < count; i++) mutate();
      const mode = random();
      if (mode < 0.35) { syncRouteStateAttrs(); check(step, "chamada"); }
      else if (mode < 0.55) { syncRouteStateAttrs(true); check(step, "force"); }
      else if (mode < 0.7) { syncRouteStateAttrs(); mutate(); syncRouteStateAttrs(); check(step, "duas chamadas na mesma tarefa"); }
      else { await new Promise((resolve) => setTimeout(resolve, 0)); check(step, "observador"); }
      if (mismatches.length > 5) break;
    }
    return { mismatches, seen, nodes: elements().length };
  }, lists);
  assert.deepEqual(result.mismatches, [], "atributo diferente da avaliação completa da regra");
  for (const [attr, { on, off }] of Object.entries(result.seen)) {
    assert.ok(on > 0 && off > 0, `o teste não exercitou ${attr} ligado e desligado (on=${on}, off=${off})`);
  }

  // (c) sem rodadas repetidas
  const runs = await page.evaluate(async () => {
    const { syncRouteStateAttrs } = window.RSA;
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
    const count = (run) => { const before = window.hasMatches; run(); return window.hasMatches - before; };
    await tick();
    const out = {};
    syncRouteStateAttrs();
    out.repeated = count(() => syncRouteStateAttrs());
    const shell = document.querySelector(".nvu-workspace-shell");
    const before = window.hasMatches;
    shell.classList.toggle("x-a");
    document.body.append(Object.assign(document.createElement("span"), { className: "x-b" }));
    shell.setAttribute("data-other", "1");
    shell.append(document.createTextNode("texto"));
    out.irrelevantCall = count(() => syncRouteStateAttrs());
    shell.classList.toggle("x-b");
    await tick();
    out.irrelevantObserver = window.hasMatches - before - out.irrelevantCall;
    const active = document.querySelector("[data-nvu-active-route]");
    active.setAttribute("data-nvu-active-route", active.getAttribute("data-nvu-active-route") === "true" ? "false" : "true");
    out.relevant = count(() => syncRouteStateAttrs());
    out.forceSameTask = count(() => syncRouteStateAttrs(true));
    out.afterRelevantObserver = window.hasMatches;
    await tick();
    out.afterRelevantObserver = window.hasMatches - out.afterRelevantObserver;
    out.forceNextTask = count(() => syncRouteStateAttrs(true));
    return out;
  });
  assert.equal(runs.repeated, 0, "segunda chamada sem mudança rodou as regras");
  assert.equal(runs.irrelevantCall, 0, "mudança irrelevante (classe/atributo/elemento fora das regras) rodou as regras");
  assert.equal(runs.irrelevantObserver, 0, "o observador rodou as regras por uma mudança irrelevante");
  assert.ok(runs.relevant > 0, "mudança de rota não rodou as regras");
  assert.equal(runs.forceSameTask, 0, "force na mesma tarefa repetiu as regras já rodadas");
  assert.equal(runs.afterRelevantObserver, 0, "o observador repetiu as regras depois da chamada direta");
  assert.ok(runs.forceNextTask > 0, "force numa tarefa nova não rodou as regras");

  console.log(`test-route-state-attrs: ok (${usedClasses.size} classes e ${usedAttributes.size} atributos cobertos; ` +
    `600 passos aleatórios, ${result.nodes} elementos; sem rodadas repetidas: ${JSON.stringify(runs)})`);
} finally {
  await browser.close();
}
