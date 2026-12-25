// 1.0.713: Central de gestão — Trabalhos ativos, Recompensas e os painéis de Frota já prontos antes do toque, e o toque
// que revela a página sem refazer estilo/layout de todos os cartões de uma vez.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { WORKSPACE_RETAINED_SUBPAGES, workspaceEntryKey, workspacePrerenderOrder, workspacePrerenderQueue } from "../src/lib/workspacePager";

let passed = 0;
const test = (name: string, run: () => void) => { run(); passed++; console.log("PASS", name); };
const read = (path: string) => readFileSync(path, "utf8");

test("subpáginas retidas: Trabalhos ativos e Recompensas (Atribuir e Parcerias não)", () => {
  assert.deepEqual([...WORKSPACE_RETAINED_SUBPAGES.admin], ["/admin/trabalhos-ativos", "/admin/recompensas"]);
  assert.deepEqual([...WORKSPACE_RETAINED_SUBPAGES.driver], []);
  for (const pathname of WORKSPACE_RETAINED_SUBPAGES.admin) assert.match(workspaceEntryKey(pathname, null, "admin"), /\|dashboard$/, "a subpágina fica sob a Central na dock");
});

test("fila de pré-renderização: na Central, as subpáginas logo depois das duas primeiras páginas da dock", () => {
  const dock = workspacePrerenderOrder("admin", "dashboard");
  const queue = workspacePrerenderQueue("admin", "dashboard");
  assert.equal(queue.length, dock.length + 2);
  assert.deepEqual(queue.slice(0, 2), dock.slice(0, 2));
  assert.deepEqual(queue.slice(2, 4).map(target => target.pathname), ["/admin/trabalhos-ativos", "/admin/recompensas"]);
  assert.deepEqual(queue.slice(4), dock.slice(2));
  const keys = queue.map(target => target.key);
  assert.equal(new Set(keys).size, keys.length, "nenhuma página pré-renderizada duas vezes");
  const elsewhere = workspacePrerenderQueue("admin", "fleet");
  assert.deepEqual(elsewhere.slice(0, dock.length).map(t => t.key), workspacePrerenderOrder("admin", "fleet").map(t => t.key), "fora da Central a dock vem primeiro");
  assert.deepEqual(workspacePrerenderQueue("driver", "dashboard").map(t => t.key), workspacePrerenderOrder("driver", "dashboard").map(t => t.key));
});

test("RetainedWorkspaceOutlet retém as subpáginas e usa a fila nova", () => {
  const outlet = read("src/components/common/RetainedWorkspaceOutlet.tsx");
  assert.match(outlet, /\.\.\.WORKSPACE_RETAINED_SUBPAGES\.admin/);
  assert.match(outlet, /workspacePrerenderQueue\(/);
  assert.match(outlet, /nvu-prerender-\$\{next\.key\}/, "cada página pré-renderizada com a própria chave");
});

test("Trabalhos ativos retido: cada abertura reaplica o filtro vindo da Central e fecha resultados antigos", () => {
  const page = read("src/pages/admin/ActiveJobs.tsx");
  assert.match(page, /openedKey/);
  assert.match(page, /location\.key/);
  assert.match(page, /setResultsId\(null\)/);
});

test("Frota: Contratos, Motoristas e Veículos pré-renderizados um por vez no ocioso, sem Economia de dados", () => {
  const fleet = read("src/pages/admin/Fleet.tsx");
  assert.match(fleet, /\["contracts", "drivers", "vehicles"\]/);
  assert.match(fleet, /afterBootSettled/);
  assert.match(fleet, /startTransition\(\(\) => setPrerenderedFleet/);
  assert.match(fleet, /saveData/);
});

test("Trabalhos ativos: cartões fora da tela sem estilo/layout no toque, visíveis no arraste da dock", () => {
  const css = read("src/index.css"), swipe = read("src/components/WorkspaceSwipeNavigation.css");
  assert.match(css, /\.nvu-central-job-list > \.nvu-central-operation \{\s*content-visibility: auto;\s*contain-intrinsic-size: auto 205px;/);
  assert.match(swipe, /html \[data-nvu-swipe-page\]\[data-nvu-pager\] \.nvu-central-job-list > \.nvu-central-operation \{\s*content-visibility: visible;/);
});

test("OperationsTab: um formatador de data só (não um novo a cada render)", () => {
  const ops = read("src/pages/admin/fleet/OperationsTab.tsx");
  assert.match(ops, /const dateKeyFormat = new Intl\.DateTimeFormat\("en-CA"/);
  assert.doesNotMatch(ops, /const dateKey = \(date: Date\) => new Intl/);
});

console.log(`central-touch-713: ${passed} PASS`);
