import { preloadRankingImages } from "../services/preloadRankingImages";

/** Prefixo das fotografias da classificação salvas por conta (RankingGlobal grava; aqui só se lê). */
export const RANKING_PERSISTED_CACHE_PREFIX = "nvu.ranking.snapshot.v4.";

type PersistedSnapshot = { cachedAt: number; items: unknown[]; viewerId?: string; assetType?: "driver" | "company" };

/**
 * 1.0.715: na primeira abertura depois de iniciar o app, as fotos do pódio e da lista
 * apareciam primeiro como iniciais, porque a cópia do aparelho só era lida ao abrir o Ranking.
 * Enquanto o usuário ainda está no Painel, lê a última classificação desta conta e carrega
 * na memória (e decodifica) as fotos já salvas no aparelho. Só usa dados da mesma conta.
 */
export function hydratePersistedRankingAvatars(viewerId: string, limit: number): Promise<void> {
  if (!viewerId || typeof window === "undefined") return Promise.resolve();
  let best: PersistedSnapshot | null = null;
  try {
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (!key?.startsWith(RANKING_PERSISTED_CACHE_PREFIX)) continue;
      const parsed = JSON.parse(window.localStorage.getItem(key) || "null") as PersistedSnapshot | null;
      if (!parsed || parsed.viewerId !== viewerId || !Array.isArray(parsed.items) || typeof parsed.cachedAt !== "number") continue;
      if (!best || parsed.cachedAt > best.cachedAt) best = parsed;
    }
  } catch {
    return Promise.resolve();
  }
  if (!best) return Promise.resolve();
  const items = best.items.slice(0, limit).flatMap((value) => {
    const item = value as { id?: unknown; logo?: unknown };
    return typeof item?.id === "string" ? [{ id: item.id, logo: typeof item.logo === "string" ? item.logo : undefined }] : [];
  });
  return preloadRankingImages(items, viewerId, best.assetType === "company" ? "company" : "driver", 2, "low");
}
