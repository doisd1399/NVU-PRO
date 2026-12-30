import { getSimpleAutomationSimulator, type SimpleAutomationSimulator } from "./simpleAutomation";
import { resolveTripSimulatorCode } from "./tripDistance";
import { getSimulatorLabel } from "./workModeAvailability";
import { isWindowsDesktop } from "./windowsAutomation";

/**
 * O simulador da operação para "Iniciar trabalho". A escolha do modo (PRO e Print) aparece sempre, em todas as plataformas;
 * quando o Modo PRO não existe para este simulador nesta plataforma, `proUnavailable` diz o motivo no próprio cartão.
 */
export type WorkSimulator = {
  isGto: boolean;
  /** Simulador com Modo PRO nesta plataforma. */
  pro?: SimpleAutomationSimulator;
  /** Identidade usada na manutenção dos modos, mesmo sem Modo PRO aqui. */
  key: string;
  label: string;
  proUnavailable?: string;
};

const PRO_ON_WINDOWS = ["ETS2", "ATS"];
const PRO_ON_ANDROID = ["GTO", "WTDS", "WBDS", "TOE3"];

export function resolveWorkSimulator(sources: readonly unknown[], catalog: readonly unknown[] = []): WorkSimulator {
  const codes = sources.map(source => resolveTripSimulatorCode(source as never, catalog as never)).filter(Boolean);
  const isGto = codes.includes("GTO");
  const code = isGto ? "GTO" : codes[0] || "";
  let pro: SimpleAutomationSimulator | undefined;
  if (isGto) pro = getSimpleAutomationSimulator("GTO");
  else {
    for (const source of sources) if ((pro = getSimpleAutomationSimulator(source, catalog))) break;
    // O cadastro pode trazer só o nome completo ou o ID do catálogo: vale o mesmo código que o resto do app reconhece.
    pro ||= code ? getSimpleAutomationSimulator(code) : undefined;
  }
  const key = isGto ? "GTO" : pro?.key || code || "GTO", label = pro?.shortLabel || (code ? getSimulatorLabel(code) : "");
  return { isGto, pro, key, label, proUnavailable: pro ? undefined : proUnavailableMessage(code, label) };
}

function proUnavailableMessage(code: string, label: string): string {
  if (isWindowsDesktop() && PRO_ON_ANDROID.includes(code)) return `No computador, o Modo PRO funciona com ETS2 e ATS. Para ${label}, use o NVU no celular.`;
  if (!isWindowsDesktop() && PRO_ON_WINDOWS.includes(code)) return `O Modo PRO do ${label} funciona no NVU para Windows.`;
  return `O Modo PRO ainda não está disponível para ${label || "este simulador"}.`;
}
