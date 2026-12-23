import { useEffect, useState } from "react";
import { resolveProfileCoverSource, type ProfileCoverMetadata, type ProfileCoverTarget } from "../lib/profileCover";
import { cacheProfileCover, observeProfileCover, retryProfileCoverSync } from "../services/profileCoverService";
import { getProfileCover, profileCoverKey, PROFILE_COVER_CHANGED, readProfileCoverMemory, type ProfileCoverRecord } from "../services/profileCoverStore";

export function useProfileCover(viewerId: string, target: ProfileCoverTarget, known: ProfileCoverMetadata, options: { publicSource?: boolean } = {}) {
  const key = profileCoverKey(viewerId, target);
  const [local, setLocal] = useState<ProfileCoverRecord | null>(() => readProfileCoverMemory(viewerId, target));
  const [remote, setRemote] = useState({ key, ...known });
  useEffect(() => {
    if (!viewerId || !target.profileId) return;
    let active = true;
    setLocal(readProfileCoverMemory(viewerId, target));
    setRemote({ key, ...known });
    const hydrate = () => void getProfileCover(viewerId, target).then(record => { if (active) setLocal(record); }).catch(() => undefined);
    const refresh = (cover: ProfileCoverMetadata) => {
      if (!active) return;
      setRemote({ key, ...cover });
      void cacheProfileCover(viewerId, target, cover).catch(() => undefined);
    };
    hydrate();
    // A cached URL can warm bytes before the first server snapshot, but an
    // absent URL in old user/company caches cannot erase a confirmed cover.
    if (known.url) refresh(known);
    const changed = (event: Event) => { if ((event as CustomEvent).detail?.key === key) hydrate(); };
    const online = () => { const cover = latestRemote; if (cover.url || cover.revision) refresh(cover); retryProfileCoverSync(); };
    let latestRemote = known;
    const stop = observeProfileCover(target, cover => { latestRemote = cover; refresh(cover); }, () => { /* Keep last local/remote identity on read failure. */ }, { publicSource: options.publicSource });
    window.addEventListener(PROFILE_COVER_CHANGED, changed); window.addEventListener("online", online);
    return () => { active = false; stop(); window.removeEventListener(PROFILE_COVER_CHANGED, changed); window.removeEventListener("online", online); };
  }, [key, known.url, known.revision, options.publicSource]);
  const record = local?.key === key ? local : readProfileCoverMemory(viewerId, target);
  const canonical = remote.key === key ? remote : known;
  const resolved = resolveProfileCoverSource(record, canonical.url);
  // 1.0.716: a capa que já apareceu não é trocada pela cópia dela lida do disco logo depois (mesmo endereço = mesma foto);
  // a troca redesenhava a capa (piscada ao abrir perfis). A escolha do próprio usuário (pendente) e um endereço novo
  // continuam valendo na hora; se o endereço falhar (sem rede), a cópia guardada assume.
  const [shown, setShown] = useState({ key: "", url: "", src: "" });
  const [remoteFailed, setRemoteFailed] = useState("");
  const keep = record?.status !== "pending" && shown.key === key && shown.url === canonical.url && Boolean(shown.src)
    && Boolean(resolved) && !(shown.src === canonical.url && remoteFailed === key + canonical.url);
  const localCopy = record && !record.removed ? record.imageDataUrl || "" : "";
  const src = keep ? shown.src : remoteFailed === key + canonical.url && resolved === canonical.url && localCopy ? localCopy : resolved;
  const onLoad = () => { if (src && !keep) setShown({ key, url: canonical.url, src }); };
  /** true quando há outra cópia para tentar (a imagem não deve virar o espaço vazio). */
  const onError = () => {
    if (src === canonical.url && localCopy && localCopy !== src) { setRemoteFailed(key + canonical.url); return true; }
    return false;
  };
  return { src, onLoad, onError, pending: record?.status === "pending", failed: Boolean(record?.failure), failureMessage: record?.failure ? record.failureMessage || "" : "", retry: retryProfileCoverSync };
}
