/**
 * Behavior of the Pro "Iniciar trabalho" dialog for the two ways to release the NVU bubble.
 *
 * The real dialog runs in jsdom over a fake Android bridge (Capacitor `nativePromise`), so every
 * button goes through the same plugin calls the app makes. Nothing here proves how a real device
 * behaves; it proves the app asks for the right things and reacts correctly to what Android answers.
 */
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: "http://127.0.0.1/pro-bubble" });
for (const name of ["window", "document", "localStorage", "CustomEvent", "Event", "navigator", "Image"]) {
  Object.defineProperty(globalThis, name, { value: (dom.window as any)[name], configurable: true });
}
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// ---- fake Android side -------------------------------------------------------------------------
type Native = {
  persistent: boolean;          // "Sobrepor a outros apps" switched on by the driver
  sessionActive: boolean;       // an authorized capture session is alive (temporary bubble)
  stage: string;                // last stage of the capture session
  consent: "grant" | "deny";    // what the driver answers to the Android capture dialog
  running: boolean;             // the Pro service is alive
  runCalls: Array<Record<string, unknown> | undefined>;
  stopCalls: number;
  openOverlayCalls: number;
};
const native: Native = {
  persistent: false, sessionActive: false, stage: "NOT_RUN", consent: "grant", running: false,
  runCalls: [], stopCalls: 0, openOverlayCalls: 0,
};
const resetNative = (patch: Partial<Native> = {}) => Object.assign(native, {
  persistent: false, sessionActive: false, stage: "NOT_RUN", consent: "grant", running: false,
  runCalls: [], stopCalls: 0, openOverlayCalls: 0,
}, patch);

const proStatus = () => ({
  running: native.running,
  persistentOverlayPermission: native.persistent,
  temporaryCaptureActive: native.sessionActive,
  overlayPermission: native.persistent || native.sessionActive,
});
const probeStatus = () => ({
  stage: native.sessionActive ? "OVERLAY_OK" : native.stage,
  active: native.sessionActive,
  persistentOverlay: native.persistent,
  detail: native.stage === "NOT_GRANTED" ? "O Android não concedeu sobreposição temporária nesta instalação" : "",
});

const methods = (names: string[]) => names.map((name) => ({ name, rtype: "promise" }));
(globalThis as any).androidBridge = {};
(globalThis as any).Capacitor = {
  PluginHeaders: [
    { name: "SimpleAutomation", methods: methods(["getStatus", "openOverlaySettings", "start", "stop"]) },
    { name: "ProOverlayProbe", methods: methods(["getStatus", "run", "stop"]) },
  ],
  nativePromise: async (plugin: string, method: string, options?: Record<string, unknown>) => {
    if (plugin === "SimpleAutomation") {
      if (method === "getStatus") return proStatus();
      if (method === "openOverlaySettings") { native.openOverlayCalls += 1; return proStatus(); }
    }
    if (plugin === "ProOverlayProbe") {
      if (method === "getStatus") return probeStatus();
      if (method === "stop") { native.stopCalls += 1; native.sessionActive = false; native.stage = "STOPPED"; return probeStatus(); }
      if (method === "run") {
        native.runCalls.push(options);
        native.stage = "WAITING_CONSENT";
        setTimeout(() => {
          if (native.consent === "grant") { native.sessionActive = true; native.stage = "OVERLAY_OK"; }
          else native.stage = "DENIED";
        }, 700);
        return probeStatus();
      }
    }
    throw new Error(`unexpected native call ${plugin}.${method}`);
  },
};

const { GtoWorkModeDialog } = await import("../src/components/GtoWorkModeDialog");
const { getProBubbleOptions, describeProbeStage } = await import("../src/lib/proBubbleOptions");

// ---- harness -------------------------------------------------------------------------------------
const selections: string[] = [];
function App() {
  const [open, setOpen] = React.useState(false);
  // Like the real dashboard, the page re-renders all the time and passes a new onSelect each time.
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => { const id = setInterval(() => setTick((value) => value + 1), 120); return () => clearInterval(id); }, []);
  return React.createElement(React.Fragment, null,
    React.createElement("button", { id: "open", "data-tick": tick, onClick: () => setOpen(true) }, "Iniciar trabalho"),
    React.createElement(GtoWorkModeDialog, {
      open, variant: "simple", simulatorLabel: "ETS2", onClose: () => setOpen(false),
      onSelect: (mode) => { void tick; selections.push(mode); if (mode === "simple") native.running = true; },
    }),
  );
}
let root = createRoot(document.getElementById("root")!);
let sequence = 0;
const wait = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const click = async (element: Element | null) => {
  assert.ok(element, "elemento para clicar não encontrado");
  await act(async () => { (element as HTMLElement).click(); });
  await wait(30);
};
const byTestId = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement | null;
const text = () => document.body.textContent || "";
const waitFor = async (predicate: () => boolean, timeoutMs: number, label: string) => {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) assert.fail(`tempo esgotado: ${label}`);
    await wait(50);
  }
};
async function openProStep(patch: Partial<Native>) {
  resetNative(patch);
  selections.length = 0;
  // A fresh container per scenario: React forbids reusing a container for a second root.
  const container = document.createElement("div");
  container.id = `scenario-${sequence += 1}`;
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => { root.render(React.createElement(App)); });
  await wait(30);
  await click(document.getElementById("open"));
  const proButton = [...document.querySelectorAll("button")].find((button) => button.textContent?.includes("Modo pro"));
  await click(proButton || null);
  await wait(100);
  assert.ok(byTestId("pro-bubble-permanent") && byTestId("pro-bubble-temporary"), "as duas bolhas devem aparecer no passo do Modo Pro");
}
async function closeAll() {
  await act(async () => { root.unmount(); });
  document.querySelectorAll('[id^="scenario-"]').forEach((node) => node.remove());
}

// ---- 1. permanent ready: the temporary bubble is still offered and really requests the capture ---
await openProStep({ persistent: true });
assert.equal(byTestId("pro-bubble-permanent")!.disabled, false);
assert.match(byTestId("pro-bubble-permanent")!.textContent || "", /Pronta/);
assert.equal(byTestId("pro-bubble-temporary")!.disabled, false, "a bolha temporária deve aparecer e poder ser tocada com a permanente ativa");
assert.match(byTestId("pro-bubble-temporary")!.textContent || "", /Autorizar e iniciar/);
assert.match(byTestId("pro-bubble-temporary")!.textContent || "", /Uma autorização vale até encerrar o Modo Pro/);
assert.match(byTestId("pro-bubble-temporary")!.textContent || "", /Sem ajustes/);
// 1.0.691 R4: a temporária vem primeiro (01) e a permanente logo abaixo (02).
assert.ok(byTestId("pro-bubble-temporary")!.compareDocumentPosition(byTestId("pro-bubble-permanent")!) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING,
  "a bolha temporária aparece antes da permanente");
assert.match(byTestId("pro-bubble-temporary")!.textContent || "", /^01\s*Bolha temporária/);
assert.match(byTestId("pro-bubble-permanent")!.textContent || "", /^02\s*Bolha permanente/);
await click(byTestId("pro-bubble-temporary"));
assert.equal(native.runCalls.length, 1, "a captura deve ser pedida mesmo com a permanente ativa");
assert.deepEqual(native.runCalls[0], { allowPersistentOverlay: true });
assert.match(text(), /Aguardando a sua autorização de captura no Android/, "enquanto espera, mostra o estado em texto claro");
for (const raw of ["WAITING_CONSENT", "OVERLAY_OK", "NOT_GRANTED", "DENIED", "Resultado:"]) {
  assert.ok(!text().includes(raw), `o código interno ${raw} não deve aparecer para o motorista`);
}
await waitFor(() => selections.length > 0, 8000, "iniciar o Modo Pro depois da autorização");
assert.deepEqual(selections, ["simple"]);
assert.equal(native.openOverlayCalls, 0, "não deve abrir as configurações do Android quando a permanente já está pronta");
assert.equal(native.stopCalls, 0, "a captura autorizada não pode ser encerrada depois de iniciar");
await closeAll();

// ---- 2. permanent ready and the driver refuses the capture: clear message, permanent still works -
await openProStep({ persistent: true, consent: "deny" });
await click(byTestId("pro-bubble-temporary"));
await waitFor(() => !!document.querySelector('[role="alert"]'), 8000, "mensagem de captura recusada");
const denied = document.querySelector('[role="alert"]')!.textContent || "";
assert.match(denied, /não foi autorizada/);
assert.match(denied, /bolha permanente \(opção 2\)/, "oferece a bolha permanente que já está pronta");
assert.ok(!/DENIED/.test(text()));
assert.deepEqual(selections, []);
assert.equal(native.stopCalls, 1, "a tentativa recusada não deixa captura pendente");
assert.equal(byTestId("pro-bubble-permanent")!.disabled, false);
await click(byTestId("pro-bubble-permanent"));
assert.deepEqual(selections, ["simple"], "a bolha permanente continua iniciando o Modo Pro");
await closeAll();

// ---- 3. a temporary session is already alive: continue it without asking again -----------------
await openProStep({ persistent: false, sessionActive: true });
assert.match(byTestId("pro-bubble-temporary")!.textContent || "", /Captura ativa/);
assert.match(byTestId("pro-bubble-temporary")!.textContent || "", /Continuar Modo Pro/);
assert.equal(byTestId("pro-bubble-permanent")!.disabled, true, "enquanto a captura vive o Android não deixa confirmar a permissão permanente");
assert.match(byTestId("pro-bubble-permanent")!.textContent || "", /Indisponível agora/);
await click(byTestId("pro-bubble-temporary"));
await waitFor(() => selections.length > 0, 4000, "continuar a sessão ativa");
assert.deepEqual(selections, ["simple"]);
assert.equal(native.runCalls.length, 0, "não pede nova autorização de captura");
await closeAll();

// ---- 4. both alive: the driver's permission is not hidden by the temporary grant ----------------
await openProStep({ persistent: true, sessionActive: true });
assert.match(byTestId("pro-bubble-permanent")!.textContent || "", /Pronta/);
assert.equal(byTestId("pro-bubble-permanent")!.disabled, false);
assert.match(byTestId("pro-bubble-temporary")!.textContent || "", /Captura ativa/);
await closeAll();

// ---- 5. permanent not ready: guide opens, then Pro starts by itself when the driver comes back --
await openProStep({ persistent: false });
assert.equal(byTestId("pro-bubble-permanent")!.disabled, false);
assert.match(byTestId("pro-bubble-permanent")!.textContent || "", /Requer permissão/);
assert.match(byTestId("pro-bubble-permanent")!.textContent || "", /Abrir guia/);
assert.match(byTestId("pro-bubble-permanent")!.textContent || "", /Sobrepor a outros apps/);
await click(byTestId("pro-bubble-permanent"));
assert.equal(native.openOverlayCalls, 1);
assert.match(byTestId("pro-bubble-permanent")!.textContent || "", /Aguardando o Android/);
assert.deepEqual(selections, [], "não inicia antes de a permissão existir");
native.persistent = true;                      // the driver finished the Android steps and came back
dom.window.dispatchEvent(new dom.window.Event("focus"));
await waitFor(() => !!byTestId("pro-auto-start"), 4000, "aviso de continuação automática");
assert.match(byTestId("pro-auto-start")!.textContent || "", /Permissão liberada\. Iniciando o Modo Pro em \d+s/);
assert.deepEqual(selections, []);
await waitFor(() => selections.length > 0, 6000, "início automático depois da contagem (mesmo com a página renderizando o tempo todo)");
assert.deepEqual(selections, ["simple"], "inicia uma única vez");
await wait(600);
assert.deepEqual(selections, ["simple"]);
await closeAll();

// ---- 6. the driver can cancel the automatic start ----------------------------------------------
await openProStep({ persistent: false });
await click(byTestId("pro-bubble-permanent"));
native.persistent = true;
dom.window.dispatchEvent(new dom.window.Event("focus"));
await waitFor(() => !!byTestId("pro-auto-start"), 4000, "aviso de continuação automática");
await click([...byTestId("pro-auto-start")!.querySelectorAll("button")].find((b) => b.textContent === "Cancelar") || null);
assert.equal(byTestId("pro-auto-start"), null);
await wait(3600);
assert.deepEqual(selections, [], "cancelar impede o início automático");
assert.match(byTestId("pro-bubble-permanent")!.textContent || "", /Pronta/);
await closeAll();

// ---- 7. a permission that was already on never starts anything by itself -----------------------
await openProStep({ persistent: true });
await wait(3600);
assert.deepEqual(selections, [], "abrir o diálogo com a permissão pronta não inicia nada sozinho");
await closeAll();

// ---- pure copy rules ---------------------------------------------------------------------------
const both = getProBubbleOptions({ permanentReady: true, temporaryActive: false, temporaryBusy: false, temporaryAvailable: true });
assert.equal(both.temporary.disabled, false);
assert.equal(both.permanent.disabled, false);
const noPlugin = getProBubbleOptions({ permanentReady: true, temporaryActive: false, temporaryBusy: false, temporaryAvailable: false });
assert.equal(noPlugin.temporary.disabled, true);
assert.equal(noPlugin.permanent.disabled, false, "sem o plugin de captura a permanente continua disponível");
for (const stage of ["DENIED", "NOT_GRANTED", "CAPTURE_FAILED", "SERVICE_ERROR", "CONSENT_ERROR", "STOPPED", "UNAVAILABLE"]) {
  const message = describeProbeStage(stage, { permanentReady: false });
  assert.equal(message.tone, "error", stage);
  assert.ok(!message.text.includes(stage), `${stage} não pode aparecer cru`);
  assert.ok(message.text.length > 20);
}
assert.match(describeProbeStage("NOT_GRANTED", { permanentReady: false }).text, /pelo guia \(opção 2\)/);
assert.match(describeProbeStage("NOT_GRANTED", { permanentReady: true }).text, /bolha permanente \(opção 2\)/);
// Textos curtos (1.0.691 R4): cada descrição cabe numa linha deitado / duas em pé; sem ação repetindo o selo.
for (const permanentReady of [true, false]) for (const temporaryActive of [true, false]) for (const temporaryAvailable of [true, false]) {
  const options = getProBubbleOptions({ permanentReady, temporaryActive, temporaryBusy: false, temporaryAvailable });
  for (const option of [options.permanent, options.temporary]) {
    assert.ok(option.description.length <= 52, `descrição curta: ${option.description}`);
    assert.ok(option.action !== option.badge, `ação não repete o selo: ${option.badge}`);
  }
}
assert.equal(noPlugin.temporary.action, "", "sem captura no aparelho não há ação para tocar");

dom.window.close();
console.log("PASS diálogo do Modo Pro: duas bolhas sempre oferecidas (temporária primeiro), temporária pede a captura mesmo com a permanente pronta, recusa tratada, continuação automática com cancelamento, estados sem códigos internos.");
