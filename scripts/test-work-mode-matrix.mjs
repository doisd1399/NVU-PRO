import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const assert = (condition, message) => {
  if (!condition) throw new Error(`[work-mode-matrix] ${message}`);
};

const dialog = read("src/components/GtoWorkModeDialog.tsx");
const dashboard = read("src/pages/driver/Dashboard.tsx");
const profile = read("src/pages/driver/Profile.tsx");

assert(dialog.includes('export type GtoWorkMode = "print" | "simple" | "max";'), "união de modos não contém print/simple/max");
assert(dialog.includes('type WorkModeDialogVariant = "gto" | "simple";'), "variante GTO/simple ausente");
assert(dialog.includes('const isGto = variant === "gto";'), "diálogo não distingue GTO dos simuladores simples");
assert(dialog.includes("Modo automático Max"), "implementação do Max ausente");
assert(dialog.includes("showMaxMode = false"), "card do Max deve permanecer oculto no seletor padrão");
assert(dialog.includes("Modo automático"), "rótulo do modo automático ausente");
assert(!dialog.includes("Modo automático simples"), "rótulo antigo automático simples ainda existe");
assert(dialog.includes("{isGto && (") || dialog.includes("{isGto && showMaxMode && ("), "Max não está restrito ao GTO");
assert(!dialog.includes('onSelect(isGto ? "max" : "simple")'), "Pro GTO não pode ser roteado como Max");
assert(dialog.includes('await onSelect("simple")'), "bolha temporária não inicia o Pro");
assert(/if \(overlayReady\)\s*\{\s*void onSelect\("simple"\);\s*return;\s*\}/.test(dialog), "bolha permanente não inicia o Pro");
assert(dialog.includes('(await SimpleAutomation.getStatus()).running'), "bolha temporária não confirma o serviço Pro");
assert(dialog.includes('onClick={() => void onSelect("max")}'), "opção Max ausente");
assert(!dialog.includes('GtoWorkMode = "print" | "automatic"'), "tipo antigo automático ainda existe");

for (const [name, source, simulatorExpr] of [
  ["Dashboard", dashboard, "variant={isGtoWork ? \"gto\" : \"simple\"}"],
  ["Profile", profile, "variant={isGtoWork ? \"gto\" : \"simple\"}"],
]) {
  assert(source.includes("Iniciar trabalho"), `${name} não usa o rótulo Iniciar trabalho`);
  assert(source.includes(simulatorExpr), `${name} não passa a variante ao diálogo`);
  assert(source.includes('mode === "simple"'), `${name} não trata o modo simples`);
  assert(source.includes('mode === "simple" ? "pro" : "max"'), `${name} não associa Pro ao controle Pro`);
  assert(source.includes('if (mode === "simple") {\n      await startSimpleAutomation(entryCheck);'), `${name} não inicia o serviço Pro`);
  assert(source.includes("resolveWorkSimulator(") && source.includes("proUnavailable={workSimulator.proUnavailable}"), `${name} pode abrir Pro sem resolver o serviço Pro do simulador`);
for (const launch of ["launchSimpleAutomation(", "launchGtoWork("]) {
    const at = source.indexOf(`await ${launch}`), before = source.lastIndexOf("await playProIntro();", at);
    assert(at > 0 && before > 0 && at - before < 260, `${name}: o jogo abre antes de a introdução do Modo PRO terminar (${launch})`);
  }
  const open = source.slice(source.indexOf("const handleTripAction = async"), source.indexOf("const handleTripAction = async") + 2600);
  assert(open.length > 1000 && !open.includes('navigate("/driver/trip")'), `${name} não pode pular a escolha do modo`);
  assert(source.includes('mode === "print"'), `${name} não trata o modo print`);
  assert(source.includes("startGtoAutomatic"), `${name} não preserva o handler Max/GTO`);
}

// Comportamento: PRO onde ele existe, motivo escrito onde não existe, nas duas plataformas.
const bundle = await build({ stdin: { resolveDir: root, loader: "ts", contents: 'export { resolveWorkSimulator } from "./src/lib/workSimulator";' }, bundle: true, write: false, format: "esm", platform: "node", define: { "import.meta.env": "{}" }, logLevel: "error" });
globalThis.window ||= globalThis;
const { resolveWorkSimulator } = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const catalog = [{ id: "sim-1", name: "American Truck Simulator" }, { id: "sim-2", name: "Euro Truck Simulator 2" }, { id: "sim-3", name: "Global Truck Online" }];
const pro = (source, windows) => { if (windows) window.nvuWindows = { platform: "windows", version: 1 }; else delete window.nvuWindows; return resolveWorkSimulator([source], catalog); };
for (const [source, label, onWindows] of [
  [{ simulatorId: "ats" }, "ATS", true], [{ simulatorId: "sim-1" }, "ATS", true], [{ simulatorName: "American Truck Simulator" }, "ATS", true],
  [{ simulatorId: "sim-2" }, "ETS2", true], [{ simulatorName: "ETS2" }, "ETS2", true],
  [{ simulatorId: "gto" }, "GTO", false], [{ simulatorName: "WTDS" }, "WTDS", false], [{ simulatorName: "WBDS" }, "WBDS", false],
]) for (const windows of [true, false]) {
  const result = pro(source, windows), tag = `${JSON.stringify(source)} ${windows ? "Windows" : "Android"}`;
  assert(result.label === label, `${tag}: rótulo ${result.label}`);
  assert(Boolean(result.pro) === (onWindows === windows), `${tag}: PRO ${result.pro ? "oferecido" : "ausente"}`);
  assert(Boolean(result.proUnavailable) !== Boolean(result.pro), `${tag}: sem PRO precisa explicar o motivo`);
}
delete window.nvuWindows;

console.log("[work-mode-matrix] GTO Pro usa serviço e controle Pro; Max permanece separado: passed");
