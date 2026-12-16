import { createElement, lazy, useState, type ComponentType } from "react";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyComponent = ComponentType<any>;
export type PreloadableComponent<T extends AnyComponent> = T & { preload: () => Promise<void> };

/**
 * React.lazy com pré-carregamento que conta na renderização.
 *
 * Um `lazy()` comum sempre suspende na primeira vez que aparece, mesmo quando o
 * pedaço de código já foi baixado pelo pré-carregamento: o React só lê o módulo
 * depois de um `then` assíncrono. Num limite de Suspense novo (ou dentro de uma
 * área retida que volta a aparecer) isso mostra a tela de carregamento, e o React
 * a mantém por no mínimo ~300 ms. Aqui o pré-carregamento guarda o módulo; uma
 * página já baixada é renderizada direto, sem suspender.
 */
export function preloadableLazy<T extends AnyComponent>(factory: () => Promise<{ default: T }>): PreloadableComponent<T> {
  let loaded: T | null = null;
  let pending: Promise<{ default: T }> | null = null;
  const load = () => (pending ??= factory().then(
    module => { loaded = module.default; return module; },
    error => { pending = null; throw error; },
  ));
  const Lazy = lazy(load);
  function Preloadable(props: Record<string, unknown>) {
    // Decidido uma vez por montagem: alternar entre o lazy e o componente carregado remontaria a página.
    const [Ready] = useState<T | null>(() => loaded);
    return createElement(Ready ?? Lazy, props);
  }
  return Object.assign(Preloadable, { preload: () => load().then(() => undefined) }) as unknown as PreloadableComponent<T>;
}
