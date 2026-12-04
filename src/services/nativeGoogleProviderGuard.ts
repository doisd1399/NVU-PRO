/**
 * Guarda do login Google nativo legado.
 *
 * Em aparelhos SEM Google Play Services o plugin abre a `SignInHubActivity` com a
 * ação `com.google.android.gms.auth.NO_IMPL`; a atividade termina na hora, o app
 * volta ao primeiro plano e o plugin NUNCA devolve resultado nem erro. Sem esta
 * guarda a promessa fica pendente e o botão "Entrar com Google" gira para sempre
 * (achado P4 da homologação da Etapa 4, evidência no logcat do emulador sem Play
 * Services).
 *
 * Regra: se o app volta ao primeiro plano MUITO RÁPIDO depois de iniciar a chamada
 * (nenhum usuário escolhe uma conta em poucos segundos) e o plugin continua sem
 * responder por mais um período de tolerância, a chamada é tratada como provedor
 * indisponível. Se o app volta depois da janela (o usuário usou o seletor), nada é
 * cortado: o plugin pode demorar (login nativo + rede) sem ser interrompido.
 */
export const NATIVE_GOOGLE_PROVIDER_UNRESPONSIVE = "NATIVE_GOOGLE_PROVIDER_UNRESPONSIVE";
/** Retorno ao primeiro plano dentro desta janela = atividade do provedor "quicou". */
export const PROVIDER_BOUNCE_WINDOW_MS = 3_000;
/** Tolerância, após o retorno rápido, para o plugin ainda responder normalmente. */
export const PROVIDER_BOUNCE_GRACE_MS = 8_000;

export type ProviderGuardDeps = {
  /** Registra um ouvinte de "app voltou ao primeiro plano"; devolve como removê-lo. */
  subscribeResume: (listener: () => void) => Promise<() => void> | (() => void);
  now?: () => number;
  setTimer?: (callback: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
};

export function providerUnresponsiveError(): Error {
  // O texto contém "Play Services" de propósito: Login.tsx já mapeia essa
  // expressão para a mensagem orientada ao usuário. Sem "cancel"/"not implemented".
  const error = new Error(
    `${NATIVE_GOOGLE_PROVIDER_UNRESPONSIVE}: Google Play Services indisponivel ou sem resposta neste dispositivo`,
  );
  (error as Error & { code?: string }).code = NATIVE_GOOGLE_PROVIDER_UNRESPONSIVE;
  return error;
}

export async function guardProviderBounce<T>(
  start: () => Promise<T>,
  deps: ProviderGuardDeps,
): Promise<T> {
  const now = deps.now ?? (() => Date.now());
  const setTimer = deps.setTimer ?? ((cb: () => void, ms: number) => setTimeout(cb, ms));
  const clearTimer = deps.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));

  let startedAt = 0;
  let timer: unknown = null;
  let settled = false;
  let rejectGuard: (error: Error) => void = () => undefined;
  const guard = new Promise<never>((_resolve, reject) => {
    rejectGuard = reject;
  });

  // Assina ANTES de iniciar a chamada: o retorno rápido não pode ser perdido.
  const unsubscribe = await deps.subscribeResume(() => {
    if (settled || timer !== null) return;
    if (now() - startedAt > PROVIDER_BOUNCE_WINDOW_MS) return;
    timer = setTimer(() => {
      timer = null;
      if (!settled) rejectGuard(providerUnresponsiveError());
    }, PROVIDER_BOUNCE_GRACE_MS);
  });
  startedAt = now();

  try {
    const call = start();
    // Se a guarda vencer a corrida, uma resposta tardia do plugin é ignorada sem
    // gerar "unhandled rejection".
    call.catch(() => undefined);
    return await Promise.race([call, guard]);
  } finally {
    settled = true;
    if (timer !== null) clearTimer(timer);
    timer = null;
    try {
      unsubscribe();
    } catch {
      /* ouvinte já removido */
    }
  }
}
