import { useEffect, useMemo, useState } from "react";
import { resolveProfileCover } from "../lib/profileCover";
import { cacheProfileCover } from "../services/profileCoverCache";
import { getProfileCover, readProfileCoverMemory } from "../services/profileCoverStore";
import { runInBackground } from "../lib/backgroundWork";
import type { PodiumPhoto } from "./useRankingVehiclePhotoPrefetch";

type CompanyLike = { id?: unknown; [key: string]: unknown };

/**
 * 1.0.716: o Ranking Empresarial usa a mesma apresentação do pódio dos motoristas; no lugar da foto do veículo entra a
 * capa que a empresa colocou no perfil. A capa aparece pela cópia guardada no aparelho quando ela já existe (sem rede e
 * sem piscar); sem cópia, usa o endereço da capa e grava os bytes no aparelho em segundo plano para as próximas visitas.
 * Uma foto exibida nunca é trocada por outra cópia dela no meio da apresentação.
 */
export function useRankingCompanyCoverPrefetch(
  participants: { id: string; trips?: number }[],
  viewerId: string | undefined,
  companies: CompanyLike[],
  enabled: boolean,
) {
  const top = participants.slice(0, 3);
  const covers = useMemo(() => {
    const byId = new Map(companies.map(company => [String(company?.id || ""), company]));
    return top.map(item => ({ id: String(item.id), trips: Number(item.trips) || 0, cover: resolveProfileCover(byId.get(String(item.id))) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companies, JSON.stringify(top.map(item => [item.id, item.trips]))]);
  const scopeKey = JSON.stringify([viewerId || "", covers.map(item => [item.id, item.cover.url, item.cover.revision])]);
  const [state, setState] = useState<{ scope: string; photos: Map<string, PodiumPhoto> }>();

  useEffect(() => {
    if (!enabled || !viewerId) { setState(undefined); return; }
    let cancelled = false;
    const label = (trips: number) => `${trips} ${trips === 1 ? "viagem" : "viagens"}`;
    const photos = new Map<string, PodiumPhoto>();
    const pending: typeof covers = [];
    // Cópia na memória: entra no primeiro quadro.
    for (const item of covers) {
      if (!item.cover.url) continue;
      const target = { scope: "company" as const, profileId: item.id };
      const memory = readProfileCoverMemory(viewerId, target);
      const revision = item.cover.revision || item.cover.url;
      if (memory?.status === "synced" && memory.remoteUrl === item.cover.url && memory.imageDataUrl) {
        photos.set(item.id, { src: memory.imageDataUrl, name: label(item.trips), revision });
      } else pending.push(item);
    }
    setState({ scope: scopeKey, photos: new Map(photos) });
    void (async () => {
      // Cópia no disco do aparelho; sem ela, o endereço da capa (o img carrega direto).
      for (const item of pending) {
        const target = { scope: "company" as const, profileId: item.id };
        const local = await getProfileCover(viewerId, target).catch(() => null);
        if (cancelled) return;
        const revision = item.cover.revision || item.cover.url;
        const src = local?.status === "synced" && local.remoteUrl === item.cover.url && local.imageDataUrl ? local.imageDataUrl : item.cover.url;
        photos.set(item.id, { src, name: label(item.trips), revision });
      }
      if (!cancelled && pending.length) setState({ scope: scopeKey, photos: new Map(photos) });
      // Guarda as capas no aparelho fora do caminho da tela (pausa enquanto a pessoa toca ou rola).
      for (const item of covers) {
        if (cancelled || !item.cover.url || navigator.onLine === false) return;
        await runInBackground("ranking-company-cover", () => (cancelled ? undefined
          : cacheProfileCover(viewerId, { scope: "company", profileId: item.id }, item.cover).catch(() => undefined)), { priority: "low" });
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey, enabled]);

  return enabled && state?.scope === scopeKey ? state.photos : undefined;
}
