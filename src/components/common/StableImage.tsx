import { CachedImage } from "./CachedImage";
import React, { useEffect, useState } from "react";
import {
  isImageReady,
  preloadImage,
  rememberImageReady,
  subscribeImageReady,
} from "../../lib/imageCache";
import { cn } from "../../lib/utils";
import { usePersistentRankingImage } from "../../hooks/usePersistentRankingImage";
import { displayImageViewer, readDisplayImage } from "../../services/displayImageStore";

interface StableImageProps
  extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, "src"> {
  src?: string | null;
  persistentViewerId?: string;
  persistentAssetId?: string;
  wrapperClassName: string;
  fallback: React.ReactNode;
  preload?: boolean;
  hideFallbackWhenCached?: boolean;
  /**
   * When true, a valid URL never shows the textual fallback while the first
   * network/decode request is in flight. This is used by the ranking, where
   * the page publishes only after the critical avatars are warmed and an
   * initials -> photo flash is therefore undesirable.
   */
  hideFallbackWhileLoading?: boolean;
  /** Conteúdo desenhado por cima da imagem, dentro do mesmo recipiente (ex.: botão de trocar a foto). Não altera o tamanho. */
  overlay?: React.ReactNode;
}

/**
 * Fixed-size image layer with a deterministic fallback underneath it.
 *
 * The native image is visible from its first paint instead of being revealed by
 * React after onLoad. When the bitmap is already in the HTTP/WebView cache this
 * removes the one-frame initials -> photo flash. The fallback remains behind
 * the image until load completes and never changes layout dimensions.
 */
export function StableImage({
  src,
  persistentViewerId,
  persistentAssetId,
  wrapperClassName,
  fallback,
  preload = true,
  hideFallbackWhenCached = false,
  hideFallbackWhileLoading = false,
  overlay,
  className,
  alt = "",
  onLoad,
  onError,
  ...imageProps
}: StableImageProps) {
  const persistent = usePersistentRankingImage(src?.trim() || "", persistentViewerId, persistentAssetId, imageProps.loading !== "lazy");
  const normalizedSrc = persistent.src;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(() =>
    isImageReady(normalizedSrc) ? normalizedSrc : null,
  );
  const failed = failedSrc === normalizedSrc;
  const loaded = loadedSrc === normalizedSrc || isImageReady(normalizedSrc);
  const requestedLoading = imageProps.loading;
  const shouldPreload = preload && requestedLoading !== "lazy";

  useEffect(() => {
    setFailedSrc((current) => (current === normalizedSrc ? current : null));
    setLoadedSrc(isImageReady(normalizedSrc) ? normalizedSrc : null);

    if (!normalizedSrc) return;

    const unsubscribe = subscribeImageReady(normalizedSrc, () => {
      setLoadedSrc(normalizedSrc);
      setFailedSrc(null);
    });

    if (shouldPreload && !isImageReady(normalizedSrc)) {
      void preloadImage(normalizedSrc, imageProps.fetchPriority ?? "auto");
    }

    return unsubscribe;
  }, [normalizedSrc, shouldPreload, imageProps.fetchPriority]);

  useEffect(() => {
    const retry = () => { setFailedSrc(null); };
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, []);

  const fallbackHidden =
    !failed && (loaded || (hideFallbackWhenCached && isImageReady(normalizedSrc)));
  // 1.0.710: com a cópia local já na memória a foto aparece em poucos milissegundos; mostrar as iniciais
  // nesse intervalo só produzia a piscada iniciais -> foto no primeiro acesso depois de abrir o app.
  // 1.0.716: a cópia guardada no aparelho (data:/blob:) já está na memória e aparece no primeiro quadro; as iniciais
  // por baixo dela só piscavam ao abrir perfis e o Ranking.
  const hasLocalCopy = Boolean(normalizedSrc) && !failed && (/^(data|blob):/i.test(normalizedSrc)
    || (/^https?:\/\//i.test(normalizedSrc) && Boolean(readDisplayImage(displayImageViewer(), normalizedSrc))));
  const fallbackVisibilityHidden =
    fallbackHidden || hasLocalCopy ||
    (hideFallbackWhileLoading && Boolean(normalizedSrc) && !failed);

  return (
    <span
      className={cn(
        "relative inline-flex overflow-hidden align-middle [contain:layout_paint] [isolation:isolate]",
        wrapperClassName,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "absolute inset-0 z-0 flex items-center justify-center",
          fallbackVisibilityHidden ? "invisible" : "visible",
        )}
      >
        {fallback}
      </span>

      {normalizedSrc && !failed && (
        <CachedImage
          {...imageProps}
          src={normalizedSrc}
          loading={requestedLoading ?? (shouldPreload ? "eager" : "lazy")}
          alt={alt}
          draggable={imageProps.draggable ?? false}
          className={cn(
            "absolute inset-0 z-10 h-full w-full opacity-100 [backface-visibility:hidden] [transform:translateZ(0)]",
            className,
          )}
          onLoad={(event) => {
            persistent.onLoad();
            setFailedSrc(null);
            setLoadedSrc(normalizedSrc);
            rememberImageReady(normalizedSrc);
            onLoad?.(event);
          }}
          onError={(event) => {
            persistent.onError();
            setFailedSrc(normalizedSrc);
            setLoadedSrc(null);
            onError?.(event);
          }}
        />
      )}
      {overlay}
    </span>
  );
}
