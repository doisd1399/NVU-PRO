import React, { forwardRef, startTransition, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { cacheDisplayImage, cachedDisplayImage, displayImagesHydrated, displayImageViewer, readDisplayImage, repairDisplayImage, subscribeDisplayImage, subscribeDisplayViewer } from "../../services/displayImageStore";

/**
 * Cópia local desta foto. Lida na hora de desenhar (uma foto que já está na memória aparece no primeiro quadro, sem
 * piscar); quando ela fica pronta depois, a troca entra como trabalho de baixa prioridade (`startTransition`), que não
 * interrompe nem força a página que está entrando a ser redesenhada de uma vez — como fazia `useSyncExternalStore`.
 */
function useDisplayImage(viewer: string, src: string) {
  const [, setVersion] = useState(0);
  const value = readDisplayImage(viewer, src);
  const rendered = useRef(value);
  rendered.current = value;
  useEffect(() => {
    const check = () => {
      if (readDisplayImage(viewer, src) !== rendered.current) startTransition(() => setVersion(version => version + 1));
    };
    const unsubscribe = subscribeDisplayImage(viewer, src, check);
    // Pode ter ficado pronta entre o desenho e a inscrição.
    check();
    return unsubscribe;
  }, [viewer, src]);
  return value;
}

/**
 * Same img semantics, with persistent bytes reused across routes and app restarts.
 *
 * 1.0.710: a imagem que já apareceu na tela não é trocada pela cópia local. Antes, no primeiro acesso, a foto
 * carregava pela rede e, quando a cópia local terminava de ser gravada, o src mudava para o blob e o navegador
 * decodificava a mesma foto de novo (a "piscada"). A cópia local continua sendo usada quando chega antes da rede
 * e sempre que a rede falha (sem conexão), inclusive na partida a frio, antes de o disco terminar de ser lido.
 */
export const CachedImage = forwardRef<HTMLImageElement, React.ImgHTMLAttributes<HTMLImageElement>>(function CachedImage({ src = "", onError, onLoad, ...props }, ref) {
  const viewer = useSyncExternalStore(subscribeDisplayViewer, displayImageViewer, () => "public");
  const cached = useDisplayImage(viewer, src);
  const repaired = useRef("");
  const [shownFor, setShownFor] = useState({ key: "", url: "" });
  const key = viewer + "\u0000" + src;
  const settled = shownFor.key === key ? shownFor.url : "";
  // A cópia local só substitui a foto já exibida depois de decodificada em segundo plano: a troca vira instantânea
  // (bitmap pronto na memória), sem quadro vazio, e a tela passa a usar os bytes guardados (funciona sem rede).
  const [decoded, setDecoded] = useState("");
  const swapReady = Boolean(cached) && decoded === cached;
  // Só mantém o endereço já exibido se ele ainda for válido (um blob antigo pode ter sido substituído).
  const shown = settled && (settled === src || settled === cached) && !swapReady ? settled : cached || src;
  useEffect(() => {
    if (!cached || !settled || settled === cached || decoded === cached || typeof Image === "undefined") return;
    let alive = true;
    const probe = new Image();
    probe.decoding = "async";
    probe.src = cached;
    probe.decode().then(() => { if (alive) setDecoded(cached); }, () => { /* cópia inválida: segue a foto atual */ });
    return () => { alive = false; };
  }, [cached, settled, decoded]);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (!src || props.loading === "lazy") return;
    void cacheDisplayImage(viewer, src);
  }, [viewer, src, props.loading]);
  return <img {...props} ref={ref} src={shown || undefined} onLoad={event => {
    if (shown && (shownFor.key !== key || shownFor.url !== shown)) setShownFor({ key, url: shown });
    void cacheDisplayImage(viewer, src);
    onLoad?.(event);
  }} onError={event => {
    if (shown && shown === cached) {
      if (navigator.onLine !== false && repaired.current !== key) {
        repaired.current = key;
        void repairDisplayImage(viewer, src);
      } else onError?.(event);
      return;
    }
    // A rede falhou antes de a cópia local estar na memória (partida a frio sem conexão): espera o disco e usa a
    // cópia guardada. Só informa o erro quando realmente não existe cópia.
    if (!/^https?:\/\//i.test(src)) { onError?.(event); return; }
    if (shownFor.key === key) setShownFor({ key: "", url: "" });
    void displayImagesHydrated(viewer)
      .then(() => readDisplayImage(viewer, src) || cachedDisplayImage(viewer, src))
      .catch(() => "")
      .then(local => { if (!local && mounted.current) onError?.(event); });
  }}/>;
});
