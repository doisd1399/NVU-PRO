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
 * Kept free of React so the dialog and the tests read the same rules.
 */

export type ProBubbleBadgeTone = "ok" | "action" | "info";

export interface ProBubbleOption {
  badge: string;
  badgeTone: ProBubbleBadgeTone;
  description: string;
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
        description:
          "A sobreposição já está autorizada. A bolha fica disponível o tempo todo; ao finalizar cada viagem, "
          + "o Android pede a autorização de captura do recebimento.",
        action: "Iniciar Modo Pro",
        disabled: false,
      }
    : temporaryActive
      ? {
          badge: "Indisponível agora",
          badgeTone: "info",
          description:
            "Há uma captura autorizada ativa e, enquanto ela durar, o Android não permite confirmar esta permissão. "
            + "Para configurar a bolha permanente, encerre antes o Modo Pro pela notificação.",
          action: "Encerre a captura para configurar",
          disabled: true,
        }
      : {
          badge: "Requer liberar no Android",
          badgeTone: "action",
          description:
            "Autorize “Sobrepor a outros apps” para a NVU. Em APK instalado fora da loja, o Android pode exigir antes "
            + "“Permitir configurações restritas”: o passo a passo leva a cada tela e o Modo Pro inicia sozinho quando você terminar.",
          action: "Abrir passo a passo",
          disabled: false,
        };

  const temporary: ProBubbleOption = !temporaryAvailable
    ? {
        badge: "Indisponível",
        badgeTone: "info",
        description: "A captura autorizada não está disponível neste aparelho.",
        action: "Indisponível",
        disabled: true,
      }
    : temporaryActive
      ? {
          badge: "Captura ativa",
          badgeTone: "ok",
          description:
            "Já existe uma captura autorizada. Toque para continuar o Modo Pro sem pedir a autorização de novo.",
          action: temporaryBusy ? "Abrindo…" : "Continuar Modo Pro",
          disabled: false,
        }
      : {
          badge: "Sem configurações restritas",
          badgeTone: "info",
          description:
            "Uma única autorização de captura de tela vale para todo o Modo Pro: a bolha aparece sem liberar nada nas "
            + "configurações do Android e o recebimento de cada viagem é lido na mesma captura, sem novo pedido. "
            + "Também pode ser usada com a bolha permanente ativada. Termina ao encerrar o Modo Pro.",
          action: temporaryBusy ? "Aguardando autorização…" : "Autorizar captura e iniciar",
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
    ? " Você pode iniciar com a bolha permanente (opção 1)."
    : " Você pode liberar a bolha permanente pelo passo a passo (opção 1).";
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
