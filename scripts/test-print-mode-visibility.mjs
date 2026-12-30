// 1.0.691 R3: Painel Sênior › Controle de envio de viagens pode ocultar o Modo print na escolha do motorista.
// Ocultar é só exibição (print.driverVisible); a pausa por manutenção continua em enabled/simulators.
// Uso: node --import tsx scripts/test-print-mode-visibility.mjs
import assert from "node:assert/strict";
import fs from "node:fs";

const read = file => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const policy = await import("../src/lib/workModeAvailability.ts");

// Regra compartilhada (app e servidor).
const legacy = policy.normalizeWorkModeAvailability({ version: 4, print: { enabled: true, simulators: { gto: false } } });
assert.equal(policy.isWorkModeVisibleToDrivers(legacy, "print"), true, "documento sem o campo: Print visível");
const hidden = policy.normalizeWorkModeAvailability({ print: { enabled: true, driverVisible: false } });
assert.equal(policy.isWorkModeVisibleToDrivers(hidden, "print"), false, "driverVisible=false oculta");
assert.equal(policy.isWorkModeAllowed(hidden, "print", "GTO"), true, "ocultar não pausa o envio");
assert.equal(policy.isWorkModeVisibleToDrivers(null, "print"), true, "sem dados: visível");

// Servidor: valida, preserva quando um app antigo omite o campo e registra na auditoria.
const callable = read("functions/src/workModeAvailability.ts");
assert.match(callable, /driverVisible !== undefined && !isBoolean\(source\.driverVisible\)/, "valor inválido é recusado");
assert.match(callable, /source\.driverVisible === undefined \? previous\.driverVisible : source\.driverVisible/, "app antigo preserva a escolha");
assert.match(callable, /changedVisibility: changes\.visibility/, "auditoria registra a mudança");

// App: serviço confere o que o servidor guardou; o modal tem a chave; o seletor e a tela GTO obedecem.
const service = read("src/services/workModeAvailabilityService.ts");
assert.match(service, /printVisibilityApplied/, "salvar confere a exibição gravada");
assert.match(read("src/services/workModeAvailabilityCache.ts"), /export function onWorkModeAvailabilityChange/, "seletor acompanha o valor novo");
assert.match(service, /storeWorkModeAvailability/, "o serviço guarda cada valor confirmado no cache");
const modal = read("src/components/admin/WorkModeAvailabilityModal.tsx");
assert.ok(modal.includes('data-testid="print-driver-visibility"') && modal.includes("Exibir no painel do motorista"), "chave no Controle de envio");
assert.ok(modal.includes("result.printVisibilityApplied === false"), "aviso quando o servidor não guarda a opção");
for (const updater of ["toggleSimulator", "confirmModeToggle"]) {
  const body = modal.slice(modal.indexOf(`const ${updater}`), modal.indexOf(`const ${updater}`) + 900);
  assert.match(body, /\.\.\.current,/, `${updater} preserva driverVisible`);
}
const chooser = read("src/components/GtoWorkModeDialog.tsx");
assert.match(chooser, /printVisible = usePrintModeVisible\(open\), showPrintMode = printVisible \|\| Boolean\(proUnavailable\)/, "seletor lê a opção; sem PRO, o Print é o único caminho");
assert.match(chooser, /\{showPrintMode && \(\s*<button[\s\S]{0,80}data-work-mode="print"/, "cartão do Print condicionado");
const gtoLanding = read("src/pages/driver/RecordTrip.tsx");
assert.match(gtoLanding, /\{printModeVisible && \(/, "tela Trabalho GTO também oculta o Print");

console.log("PASS print mode visibility (Painel Sênior › Controle de envio)");
