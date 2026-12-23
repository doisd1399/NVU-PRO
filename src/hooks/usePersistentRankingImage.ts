import { useEffect, useRef, useState } from "react";
import { getRankingImage, loadRankingImage, rankingImageKey, readRankingImageMemory, RANKING_IMAGE_CHANGED } from "../services/rankingImageStore";
import { vehiclePhotoErrorCode } from "../services/vehiclePhotoErrors";

export function usePersistentRankingImage(remoteUrl: string, viewerId = "", assetId = "", enabled = true) {
  const identity = { viewerId, assetId }, key = viewerId && assetId ? rankingImageKey(identity) : "";
  const found = key ? readRankingImageMemory(identity) : null;
  const immediate = found?.remoteUrl === remoteUrl ? found : null;
  const [state, setState] = useState({ key, remoteUrl, src: immediate?.dataUrl || "" });
  const [activated, setActivated] = useState("");
  const [retry, setRetry] = useState(0);
  const repaired = useRef("");
  useEffect(() => {
    if (!key) return;
    let active = true;
    const apply = async (force = false) => {
      const local = await getRankingImage(identity).catch(() => null);
      if (active && local?.remoteUrl === remoteUrl) setState({ key, remoteUrl, src: local.dataUrl });
      if ((!enabled && activated !== key) || !active) return;
      try {
        const record = await loadRankingImage(identity, remoteUrl, force);
        if (active && record?.remoteUrl === remoteUrl) setState({ key, remoteUrl, src: record.dataUrl });
      } catch (failure) {
        const message = (failure as Error)?.message || "";
        console.warn("[NVU] Cópia offline de imagem do ranking:", {
          code: /^RANKING_IMAGE_[A-Z_]+$/.test(message) ? message : vehiclePhotoErrorCode(failure, "cache"),
        });
        // A failed refresh preserves the last durable image.
      }
    };
    void apply(retry > 0);
    const onChange = (event: Event) => { if ((event as CustomEvent).detail?.key === key) void getRankingImage(identity).then((local) => { if (active && local?.remoteUrl === remoteUrl) setState({ key, remoteUrl, src: local.dataUrl }); }).catch(() => {}); };
    const onOnline = () => void apply();
    window.addEventListener(RANKING_IMAGE_CHANGED, onChange); window.addEventListener("online", onOnline);
    return () => { active = false; window.removeEventListener(RANKING_IMAGE_CHANGED, onChange); window.removeEventListener("online", onOnline); };
  }, [key, remoteUrl, enabled, activated, retry]);
  const local = key ? (state.key === key && state.remoteUrl === remoteUrl ? state.src : immediate?.dataUrl || "") : "";
  // 1.0.716: a foto que já apareceu na tela não é trocada pela cópia dela guardada no aparelho. Antes, ao abrir um perfil
  // ou o Ranking, a foto aparecia pelo endereço remoto e, quando a leitura do disco terminava, o src virava a cópia local:
  // as iniciais voltavam por um quadro e a mesma foto era decodificada de novo (a "piscada"). A cópia continua sendo
  // gravada e é usada no primeiro quadro das próximas visitas, quando chega antes da rede e quando a rede falha.
  const [settled, setSettled] = useState({ key: "", remoteUrl: "", src: "" });
  const [remoteFailed, setRemoteFailed] = useState("");
  const identity_ = key + "\u0000" + remoteUrl;
  const preferred = !remoteUrl ? "" : local || remoteUrl;
  // Mesmo endereço remoto = mesma foto: a imagem exibida fica (a cópia local ou o endereço), exceto se o endereço falhar.
  const keep = Boolean(remoteUrl) && settled.key === key && settled.remoteUrl === remoteUrl && Boolean(settled.src)
    && !(settled.src === remoteUrl && remoteFailed === identity_);
  const src = keep ? settled.src : preferred;
  return { src, onLoad: () => {
    if (key) setActivated(key);
    if (src && !keep) setSettled({ key, remoteUrl, src });
  }, onError: () => {
    if (key && src === remoteUrl && local && !local.startsWith("http")) {
      // Sem rede (ou endereço expirado): segue com a cópia guardada no aparelho.
      setRemoteFailed(identity_);
      return;
    }
    if (!key || !src.startsWith("data:")) return;
    if (keep) setSettled({ key: "", remoteUrl: "", src: "" });
    if (navigator.onLine === false || repaired.current === key + src) return;
    repaired.current = key + src; setRetry((value) => value + 1);
  } };
}
