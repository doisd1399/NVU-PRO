import { Capacitor, registerPlugin } from "@capacitor/core";

/**
 * Login Google nativo sem Google Play Services (achado P4 da Etapa 4).
 *
 * O login LEGADO do plugin nunca responde nesses aparelhos (a atividade do provedor abre
 * com `NO_IMPL`, termina e nenhum resultado volta), e o botão ficava girando para sempre.
 * A checagem é nativa (`GooglePlayServicesStatusPlugin`): se o Play Services não existe ou
 * está desabilitado, o app avisa na hora em vez de esperar.
 */
export const NATIVE_GOOGLE_PLAY_SERVICES_UNAVAILABLE = "NATIVE_GOOGLE_PLAY_SERVICES_UNAVAILABLE";
const PLUGIN_NAME = "GooglePlayServicesStatus";

type PlayServicesStatusPlugin = {
  check: () => Promise<{ available?: boolean; installed?: boolean; enabled?: boolean; unknown?: boolean }>;
};
const plugin = registerPlugin<PlayServicesStatusPlugin>(PLUGIN_NAME);

export type PlayServicesDeps = {
  isPluginAvailable?: (name: string) => boolean;
  check?: () => Promise<{ available?: boolean }>;
};

/**
 * `false` somente quando o aparelho confirma que NÃO há Play Services utilizável.
 * APK sem o plugin nativo, erro ao consultar ou resposta sem `available` => `true`
 * (nunca bloqueia o login por falta de informação).
 */
export async function isGooglePlayServicesAvailable(deps: PlayServicesDeps = {}): Promise<boolean> {
  const isPluginAvailable = deps.isPluginAvailable ?? ((name: string) => Capacitor.isPluginAvailable(name));
  if (!isPluginAvailable(PLUGIN_NAME)) return true;
  try {
    const result = await (deps.check ?? (() => plugin.check()))();
    return result?.available !== false;
  } catch {
    return true;
  }
}

export function playServicesUnavailableError(): Error {
  // O texto contém "Play Services" de propósito: Login.tsx já mapeia essa expressão para a
  // mensagem orientada ao usuário. Sem "cancel"/"not implemented" (não é cancelamento).
  const error = new Error(
    `${NATIVE_GOOGLE_PLAY_SERVICES_UNAVAILABLE}: Google Play Services indisponivel neste dispositivo`,
  );
  (error as Error & { code?: string }).code = NATIVE_GOOGLE_PLAY_SERVICES_UNAVAILABLE;
  return error;
}
