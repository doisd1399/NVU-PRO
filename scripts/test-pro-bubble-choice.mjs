import fs from "node:fs";
import path from "node:path";

/**
 * Contract of the permanent/temporary Pro bubble. These checks read the sources; they prove the
 * wiring and the rules we chose, not how a real Android device behaves.
 */
const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const java = (name) => read(`android/app/src/main/java/com/nvu/operacional/${name}.java`);
const checks = [];
const check = (name, ok) => checks.push([name, Boolean(ok)]);

const controller = java("ProModeController");
const policy = java("ProOverlayAuthorizationPolicy");
const setupPolicy = java("ProOverlaySetupPolicy");
const probeService = java("ProOverlayProbeService");
const probeActivity = java("ProOverlayProbeActivity");
const probePlugin = java("ProOverlayProbePlugin");
const simplePlugin = java("SimpleAutomationPlugin");
const simpleService = java("SimpleAutomationService");
const setupActivity = java("ProOverlayPermissionSetupActivity");
const dialog = read("src/components/GtoWorkModeDialog.tsx");
const options = read("src/lib/proBubbleOptions.ts");
const probeLib = read("src/lib/proOverlayProbe.ts");
const nativeLib = read("src/lib/simpleAutomationNative.ts");

// --- the temporary bubble can be chosen with the permanent one on --------------------------------
check("diálogo sempre oferece a bolha temporária", !/\{!overlayReady &&\s*<button[^>]*startWithTemporaryBubble/.test(dialog)
  && dialog.includes('data-testid="pro-bubble-temporary"'));
check("a captura é pedida de propósito mesmo com a permanente pronta", dialog.includes("ProOverlayProbe.run({ allowPersistentOverlay: true })")
  && !/if \(pro\.persistentOverlayPermission\)\s*\{\s*await onSelect\("simple"\);/.test(dialog));
check("tipo do plugin aceita allowPersistentOverlay", probeLib.includes("allowPersistentOverlay?: boolean") && probeLib.includes("run(options?: ProOverlayProbeRunOptions)"));
check("plugin repassa a escolha à Activity", probePlugin.includes('call.getBoolean("allowPersistentOverlay", false)')
  && probePlugin.includes("ProOverlayProbeActivity.EXTRA_ALLOW_PERSISTENT_OVERLAY"));
check("Activity só recusa com a permanente quando a escolha não foi explícita", /persistentOverlay && !allowPersistent/.test(probeActivity)
  && probeActivity.includes("EXTRA_ALLOW_PERSISTENT_OVERLAY"));
check("Activity lê a permissão antes de existir sessão", probeActivity.includes("ProModeController.hasPersistentOverlay(this)"));
check("status do plugin informa a permissão real do motorista", probePlugin.includes('result.put("persistentOverlay"')
  && simplePlugin.includes('status.put("persistentOverlayPermission", ProModeController.hasPersistentOverlay(getContext()))')
  && simplePlugin.includes('status.put("temporaryCaptureActive"')
  && nativeLib.includes("temporaryCaptureActive?: boolean"));

// --- permanent and temporary grants never get mixed up --------------------------------------------
check("política separa permissão permanente da temporária", policy.includes("nextPersistentGrant") && policy.includes("isTemporaryGrant")
  && policy.includes("isPersistentGrant") && policy.includes("isAuthorized"));
check("controlador guarda a permissão permanente em separado", controller.includes("cachedPersistentGrant")
  && controller.includes("hasPersistentOverlay") && controller.includes("onProjectionEnded"));
check("controlador continua sendo o único dono de canDrawOverlays", controller.match(/NvuPermissionManager\.hasOverlay\(/g)?.length === 1);
check("leitura durante sessão viva não altera a permissão permanente", controller.includes("ProOverlayProbeService.isSessionLive()")
  && controller.includes("applyReading(granted, live)"));
check("serviço de captura expõe sessão viva (inclui a que ainda está iniciando)", probeService.includes("public static boolean isSessionLive()"));
check("ao fim da captura o Android é lido de novo e a bolha permanente fica", simpleService.includes("ProModeController.onProjectionEnded(current)")
  && !/onTemporaryOverlayEnded\(\)[\s\S]{0,900}Settings\.canDrawOverlays/.test(simpleService));
check("aviso ao motorista quando só a captura única termina", simpleService.includes("Captura única encerrada. O Android pedirá autorização ao finalizar a viagem."));
check("notificação não chama a captura de teste", !probeService.includes("Modo Pro com bolha temporária") && probeService.includes("Encerrar Modo Pro"));

// --- permanent bubble: guide ------------------------------------------------------------------------
check("política do guia define a ordem imposta pelo Android", setupPolicy.includes("OVERLAY_TRY") && setupPolicy.includes("UNLOCK_RESTRICTED")
  && setupPolicy.includes("OVERLAY_ENABLE") && setupPolicy.includes("RESTRICTED_SETTINGS_API = 33"));
check("guia usa a política e lembra o progresso", setupActivity.includes("ProOverlaySetupPolicy.startStep") && setupActivity.includes("ProOverlaySetupPolicy.stepAfterReturn")
  && setupActivity.includes("nvu_overlay_setup"));
check("guia abre as telas oficiais do Android", setupActivity.includes("Settings.ACTION_MANAGE_OVERLAY_PERMISSION")
  && setupActivity.includes("Settings.ACTION_APPLICATION_DETAILS_SETTINGS") && setupActivity.includes("Permitir configurações restritas"));
check("guia termina sozinho quando o Android libera", /isGranted\(\)\) \{ clearProgress\(\); finish\(\); return; \}/.test(setupActivity));
const bypass = /AppOpsManager|unsafeCheckOp|setMode\(|Runtime\.getRuntime|ProcessBuilder|appops|pm grant|Accessibility|performAction|performGlobalAction|EnhancedConfirmation|setClearRestriction|reflect\.|getDeclaredMethod/;
check("nenhuma tentativa de burlar a restrição do Android", ![setupActivity, setupPolicy, controller, probeActivity, probeService].some((src) => bypass.test(src)));
check("diálogo continua sozinho depois que a permissão é liberada", dialog.includes("PRO_AUTO_START_SECONDS") && dialog.includes("waitingPermanentRef")
  && dialog.includes('data-testid="pro-auto-start"') && options.includes("PRO_AUTO_START_SECONDS = 3"));
check("diálogo só atualiza a permissão ao voltar do Android", dialog.includes('window.addEventListener("focus"') && dialog.includes('document.addEventListener("visibilitychange"'));

// --- copy -----------------------------------------------------------------------------------------------
// 1.0.691 R4: textos curtos; o detalhe de cada tela do Android (inclusive “Permitir configurações restritas”) fica no guia.
check("textos curtos explicam as duas bolhas", options.includes("Uma autorização vale até encerrar o Modo Pro.")
  && options.includes("Sempre ativa; captura pedida a cada viagem.") && options.includes("Libere “Sobrepor a outros apps” uma vez.")
  && options.includes('action: "Abrir guia"'));
check("temporária primeiro (01) e permanente abaixo (02)", dialog.indexOf('data-testid="pro-bubble-temporary"') > 0
  && dialog.indexOf('data-testid="pro-bubble-temporary"') < dialog.indexOf('data-testid="pro-bubble-permanent"')
  && /order="01"[\s\S]{0,80}Bolha temporária/.test(dialog) && /order="02"[\s\S]{0,80}Bolha permanente/.test(dialog)
  && !dialog.includes("(opção 1)") && options.includes("(opção 2)"));
check("nenhum código interno de estado é mostrado ao motorista", !dialog.includes("Resultado: {probeStatus.stage}")
  && !dialog.includes("Testar captura autorizada") && dialog.includes("describeProbeStage"));
check("testes unitários Java existem", fs.existsSync(path.join(root, "android/app/src/test/java/com/nvu/operacional/ProOverlaySetupPolicyTest.java"))
  && read("android/app/src/test/java/com/nvu/operacional/ProOverlayAuthorizationPolicyTest.java").includes("permanentBubbleSurvivesTheEndOfATemporarySession"));
check("QA nativo inclui a política do guia", read("scripts/qa/native-policies.mjs").includes("ProOverlaySetupPolicyTest"));

let failed = 0;
for (const [name, ok] of checks) {
  if (ok) console.log(`PASS ${name}`);
  else { console.error(`FAIL ${name}`); failed += 1; }
}
if (failed) { console.error(`\n${failed}/${checks.length} verificações falharam.`); process.exit(1); }
console.log(`\nPRO_BUBBLE_CHOICE_PASS ${checks.length}/${checks.length}`);
