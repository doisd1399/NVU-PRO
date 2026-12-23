import { onAuthTeardown } from "./authLifecycle";

/**
 * Escuta compartilhada que continua aberta por um tempo depois que o último leitor sai.
 *
 * As páginas da dock ficam retidas em <Activity> (RetainedWorkspaceOutlet): ao sair de uma página o React desmonta os
 * efeitos dela e, ao voltar, monta de novo. Sem isto, cada visita ao Ranking, à Empresa ou ao News fechava e reabria as
 * mesmas escutas do Firestore (o cache em memória descarta os documentos de uma escuta fechada, então cada volta pedia
 * tudo ao servidor e redesenhava a página com a resposta). Aqui a escuta é uma só por chave, fica aberta enquanto houver
 * leitor e por `lingerMs` depois do último; quem chega recebe a última resposta já pronta.
 */
type Sink<T> = { next: (value: T) => void; error?: (error: unknown) => void };
type Entry<T> = {
  sinks: Set<Sink<T>>;
  last: { value: T } | null;
  stop: (() => void) | null;
  timer: ReturnType<typeof setTimeout> | null;
  failed: boolean;
};

export const LISTENER_LINGER_MS = 5 * 60_000;
const registry = new Map<string, Entry<unknown>>();
let teardownBound = false;

function close(key: string, entry: Entry<unknown>) {
  if (entry.timer) clearTimeout(entry.timer);
  entry.timer = null;
  if (registry.get(key) === entry) registry.delete(key);
  const stop = entry.stop;
  entry.stop = null;
  try { stop?.(); } catch { /* best-effort */ }
}

function bindTeardown() {
  if (teardownBound) return;
  teardownBound = true;
  // Troca de conta/saída: nada de uma sessão continua aberto para a próxima.
  onAuthTeardown(() => { for (const [key, entry] of [...registry]) { entry.sinks.clear(); close(key, entry); } });
}

export function shareLingeringListener<T>(
  key: string,
  open: (next: (value: T) => void, error: (error: unknown) => void) => () => void,
  sink: Sink<T>,
  lingerMs = LISTENER_LINGER_MS,
): () => void {
  bindTeardown();
  let entry = registry.get(key) as Entry<T> | undefined;
  if (!entry || entry.failed) {
    entry = { sinks: new Set(), last: null, stop: null, timer: null, failed: false };
    registry.set(key, entry as Entry<unknown>);
  }
  const current = entry;
  if (current.timer) { clearTimeout(current.timer); current.timer = null; }
  current.sinks.add(sink);
  if (!current.stop) {
    current.stop = open(
      (value) => { current.last = { value }; for (const item of [...current.sinks]) item.next(value); },
      // O Firestore encerra a escuta depois de um erro: o próximo leitor abre outra.
      (error) => {
        current.failed = true;
        if (registry.get(key) === current) registry.delete(key);
        for (const item of [...current.sinks]) item.error?.(error);
      },
    );
  } else if (current.last) {
    // Mesmo ritmo do SDK (resposta assíncrona): quem assina nunca recebe dentro da própria chamada.
    const replay = current.last;
    queueMicrotask(() => { if (current.sinks.has(sink)) sink.next(replay.value as T); });
  }
  let attached = true;
  return () => {
    if (!attached) return;
    attached = false;
    current.sinks.delete(sink);
    if (current.sinks.size > 0 || current.timer) return;
    if (current.failed) { close(key, current as Entry<unknown>); return; }
    current.timer = setTimeout(() => {
      current.timer = null;
      if (current.sinks.size === 0) close(key, current as Entry<unknown>);
    }, lingerMs);
  };
}

/** Testes: estado do registro. */
export function lingeringListenerCountForTests() {
  return registry.size;
}
