/**
 * Copy and state of the two ways to release the NVU bubble in Pro mode (Android).
 *
 * - Permanent bubble: the driver enables "Sobrepor a outros apps" for NVU in Android Settings.
 *   Since Android 13, an APK installed outside a store may need "Permitir configurações restritas"
 *   first. At the finish of every trip Android asks for the screen capture authorization again.
 * - Temporary bubble: one authorized screen capture lends the overlay to NVU for the whole Pro
 *   session and the receipt of every trip is read from that same capture. It needs no restricted
 *   setting and can be used whether or not the permanent permission is on.
 *
 * Kept free of React so the dialog and the tests read the same rules. The dialog shows the temporary bubble first
 * (01) and the permanent one below (02); the copy is short on purpose (1.0.691 R4) and the step-by-step guide on
 * Android explains each settings screen in detail.
 */

export type ProBubbleBadgeTone = "ok" | "action" | "info";

export interface ProBubbleOption {
  badge: string;
  badgeTone: ProBubbleBadgeTone;
  description: string;
  /** Next step for the driver; empty when there is nothing to tap. */
  action: string;
  disabled: boolean;
}

export interface ProBubbleOptionsInput {
  /** The driver's own "Sobrepor a outros apps" permission (never the temporary grant). */
  permanentReady: boolean;
  /** An authorized capture session is alive right now. */
  temporaryActive: boolean;
  /** The capture authorization is being requested. */
  temporaryBusy: boolean;
  /** The native capture plugin exists on this device. */
  temporaryAvailable: boolean;
}

export interface ProBubbleOptions {
  permanent: ProBubbleOption;
  temporary: ProBubbleOption;
}

export function getProBubbleOptions(input: ProBubbleOptionsInput): ProBubbleOptions {
  const { permanentReady, temporaryActive, temporaryBusy, temporaryAvailable } = input;

  const permanent: ProBubbleOption = permanentReady
    ? {
        badge: "Pronta",
        badgeTone: "ok",
        description: "Sempre ativa; captura pedida a cada viagem.",
        action: "Iniciar Modo Pro",
        disabled: false,
      }
    : temporaryActive
      ? {
          badge: "Indisponível agora",
          badgeTone: "info",
          // Enquanto a captura dura o Android não deixa confirmar a sobreposição; encerra-se o Modo Pro pela notificação.
          description: "Encerre a captura ativa para configurar.",
          action: "",
          disabled: true,
        }
      : {
          badge: "Requer permissão",
          badgeTone: "action",
          // O guia leva a cada tela (inclusive “Permitir configurações restritas”) e o Modo Pro inicia sozinho no fim.
          description: "Libere “Sobrepor a outros apps” uma vez.",
          action: "Abrir guia",
          disabled: false,
        };

  const temporary: ProBubbleOption = !temporaryAvailable
    ? {
        badge: "Indisponível",
        badgeTone: "info",
        description: "Captura não disponível neste aparelho.",
        action: "",
        disabled: true,
      }
    : temporaryActive
      ? {
          badge: "Captura ativa",
          badgeTone: "ok",
          description: "Captura já autorizada; continue sem novo pedido.",
          action: temporaryBusy ? "Abrindo…" : "Continuar Modo Pro",
          disabled: false,
        }
      : {
          // Uma autorização de captura vale para o Modo Pro inteiro, sem ajuste nas configurações do Android, e
          // também pode ser usada com a bolha permanente ativada.
          badge: "Sem ajustes",
          badgeTone: "info",
          description: "Uma autorização vale até encerrar o Modo Pro.",
          action: temporaryBusy ? "Autorizando…" : "Autorizar e iniciar",
          disabled: false,
        };

  return { permanent, temporary };
}

export type ProProbeTone = "progress" | "ok" | "error";

export interface ProProbeMessage {
  tone: ProProbeTone;
  text: string;
}

const FAILURE_STAGES = new Set([
  "DENIED", "NOT_GRANTED", "CAPTURE_FAILED", "SERVICE_ERROR", "CONSENT_ERROR", "STOPPED", "UNAVAILABLE",
]);

export const isProProbeFailureStage = (stage: string): boolean => FAILURE_STAGES.has(stage);

/** Friendly text for a stage reported by the native capture session (never the raw stage code). */
export function describeProbeStage(stage: string, ctx: { permanentReady: boolean }): ProProbeMessage {
  const fallback = ctx.permanentReady
    ? " Você pode iniciar com a bolha permanente (opção 2)."
    : " Você pode liberar a bolha permanente pelo guia (opção 2).";
  switch (stage) {
    case "WAITING_CONSENT":
      return { tone: "progress", text: "Aguardando a sua autorização de captura no Android…" };
    case "STARTING":
      return { tone: "progress", text: "Iniciando a captura autorizada…" };
    case "OVERLAY_OK":
      return { tone: "ok", text: "Captura ativa. A bolha temporária está liberada." };
    case "ALREADY_GRANTED":
      return { tone: "ok", text: "A bolha permanente já está autorizada." };
    case "DENIED":
      return {
        tone: "error",
        text: "A captura não foi autorizada. Toque de novo e escolha compartilhar a tela inteira quando o Android perguntar."
          + (ctx.permanentReady ? fallback : ""),
      };
    case "NOT_GRANTED":
      return { tone: "error", text: "O Android não liberou a bolha temporária neste aparelho." + fallback };
    case "STOPPED":
      return { tone: "error", text: "A captura foi encerrada. Autorize de novo para continuar." };
    case "CAPTURE_FAILED":
    case "SERVICE_ERROR":
    case "CONSENT_ERROR":
    case "UNAVAILABLE":
      return { tone: "error", text: "Não foi possível iniciar a captura autorizada neste aparelho." + fallback };
    default:
      return { tone: "progress", text: "Preparando a bolha temporária…" };
  }
}

/** Seconds shown before Pro starts by itself after the driver finished the permanent permission. */
export const PRO_AUTO_START_SECONDS = 3;
