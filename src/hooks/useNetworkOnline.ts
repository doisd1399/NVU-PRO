import { useSyncExternalStore } from "react";
const subscribe = (notify: () => void) => {
  window.addEventListener("online", notify); window.addEventListener("offline", notify);
  return () => { window.removeEventListener("online", notify); window.removeEventListener("offline", notify); };
};
export const useNetworkOnline = () => useSyncExternalStore(subscribe, () => navigator.onLine, () => true);

/**
 * B167: só para avisos na tela. O Android costuma cortar a rede do app em segundo plano e devolvê-la logo depois da
 * volta; com o aviso ligado direto em `navigator.onLine`, ele era montado escondido e aparecia no primeiro quadro da
 * volta, empurrando a página, e sumia ~100 ms depois (salto ao retornar ao app). Aqui o aviso só aparece quando a
 * falta de rede dura `OFFLINE_NOTICE_MS` com o app visível, e some no mesmo instante em que a rede volta. As regras
 * (bloquear ações sem rede, usar os dados salvos) continuam em `useNetworkOnline`, sem atraso.
 */
const OFFLINE_NOTICE_MS = 2_000;
let noticeShown = false;
let noticeTimer: ReturnType<typeof setTimeout> | undefined;
const noticeListeners = new Set<() => void>();
const setNotice = (next: boolean) => { if (noticeShown === next) return; noticeShown = next; noticeListeners.forEach(notify => notify()); };
const syncNotice = () => {
  clearTimeout(noticeTimer); noticeTimer = undefined;
  if (navigator.onLine) { setNotice(false); return; }
  if (document.visibilityState === "hidden" || noticeShown) return;
  noticeTimer = setTimeout(() => { noticeTimer = undefined; if (!navigator.onLine && document.visibilityState !== "hidden") setNotice(true); }, OFFLINE_NOTICE_MS);
};
const subscribeNotice = (notify: () => void) => {
  if (!noticeListeners.size) {
    window.addEventListener("online", syncNotice); window.addEventListener("offline", syncNotice);
    document.addEventListener("visibilitychange", syncNotice);
    noticeShown = !navigator.onLine; // sem rede já na montagem: não é uma queda passageira
  }
  noticeListeners.add(notify);
  return () => {
    noticeListeners.delete(notify);
    if (noticeListeners.size) return;
    window.removeEventListener("online", syncNotice); window.removeEventListener("offline", syncNotice);
    document.removeEventListener("visibilitychange", syncNotice);
    clearTimeout(noticeTimer); noticeTimer = undefined;
  };
};
export const useOfflineNotice = () => useSyncExternalStore(subscribeNotice, () => noticeShown, () => false);
