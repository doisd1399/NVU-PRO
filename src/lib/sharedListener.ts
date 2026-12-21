import { useMemo, useSyncExternalStore } from "react";

/**
 * 1.0.712: escuta do Firestore COMPARTILHADA por chave (empresa). Antes cada página abria a sua escuta ao montar e
 * começava vazia ("Carregando…") mesmo quando a Central já escutava os mesmos dados (Parcerias) ou acabara de abrir a
 * página (Carteira). Agora há uma escuta por empresa, usada por todas as telas, mantida por um tempo depois do último
 * uso: voltar à página mostra a última lista na hora, e o toque na Central pode começar a escuta antes da página abrir
 * (warm), sem que a consulta segure a navegação. Mesmo padrão das escutas do motorista em useRewards.ts.
 */
export type SharedSnapshot<T> = { value: T; ready: boolean; error: boolean };
type Emit<T> = (patch: Partial<SharedSnapshot<T>>) => void;
type Store<T> = { snapshot: SharedSnapshot<T>; listeners: Set<() => void>; stop: (() => void) | null; release: ReturnType<typeof setTimeout> | null };

export function createSharedListener<T>(empty: T, start: (key: string, emit: Emit<T>) => () => void, lingerMs = 60_000) {
  const initial: SharedSnapshot<T> = { value: empty, ready: false, error: false };
  const noKey: SharedSnapshot<T> = { value: empty, ready: true, error: false };
  const stores = new Map<string, Store<T>>();
  const storeOf = (key: string) => {
    let store = stores.get(key);
    if (!store) { store = { snapshot: initial, listeners: new Set(), stop: null, release: null }; stores.set(key, store); }
    return store;
  };
  const subscribe = (key: string, listener: () => void) => {
    const store = storeOf(key);
    if (store.release) { clearTimeout(store.release); store.release = null; }
    store.listeners.add(listener);
    if (!store.stop) store.stop = start(key, patch => {
      if (stores.get(key) !== store) return; // escuta já encerrada
      store.snapshot = { ...store.snapshot, ...patch };
      store.listeners.forEach(notify => notify());
    });
    return () => {
      store.listeners.delete(listener);
      if (store.listeners.size) return;
      store.release = setTimeout(() => {
        if (store.listeners.size) return;
        store.stop?.(); store.stop = null; stores.delete(key);
      }, lingerMs);
    };
  };
  const get = (key: string) => key ? stores.get(key)?.snapshot ?? initial : noKey;
  return {
    /** Começa (ou mantém) a escuta sem montar tela: o toque na Central adianta os dados da página que vai abrir. */
    warm(key: string | null | undefined) { if (key) subscribe(key, () => undefined)(); },
    use(key: string | null | undefined): SharedSnapshot<T> {
      const id = key || "";
      const listen = useMemo(() => (listener: () => void) => id ? subscribe(id, listener) : () => undefined, [id]);
      return useSyncExternalStore(listen, () => get(id), () => (id ? initial : noKey));
    },
  };
}
