import { isRendered } from "../../lib/rendered";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { SystemBars, SystemBarsStyle, SystemBarType } from "@capacitor/core";
import { useLocation } from "react-router-dom";
import { useTheme } from "../../hooks/useTheme";
import { isNativeAndroid } from "../../lib/gtoObserver";
import { isProfileCoverPage } from "../../lib/profileCover";
import { useDesktopLayout, useHorizontalLayout } from "../../hooks/useLandscapeWorkspace";
import { syncSimpleAutomationOverlayTheme } from "../../lib/simpleAutomationNative";

/** Height of the status bar plus a margin, in CSS px: a banner that starts above this line is under the status bar. */
function statusBarZone(): number {
  let inset = 0;
  try {
    const probe = document.createElement("div");
    probe.style.cssText = "position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top,0px)";
    document.body.appendChild(probe);
    inset = probe.offsetHeight;
    probe.remove();
  } catch { /* Fall back to a typical status bar height. */ }
  return Math.max(inset, 24) + 12;
}

/**
 * The NVU theme is the only authority for Android status-bar appearance. This
 * controller intentionally covers every route: overlays, synthetic popstate
 * back navigation and persistent Driver/Admin shells must not leave a previous
 * route's icon mode behind.
 */
export default function NvuStatusBarController() {
  const location = useLocation();
  const { theme } = useTheme();
  const nativeAndroid = isNativeAndroid();
  const horizontal = useHorizontalLayout(), landscapeWorkspace = useDesktopLayout() || horizontal;
  const normalizedPathname = location.pathname.replace(/\/+$/, "") || "/";
  const isProfileBannerRoute = (normalizedPathname === "/driver/profile"
    && !isProfileCoverPage(normalizedPathname, location.state))
    || (normalizedPathname === "/admin/fleet" && (location.state as { activeTab?: string } | null)?.activeTab === "company");
  const [profileChromeSettled, setProfileChromeSettled] = useState(false);
  // True while the banner photo reaches the status bar. Until the banner is measured it is assumed to (white icons), so
  // a photo that mounts late is never shown with dark icons; only a banner measured BELOW the app bar flips it.
  const [heroUnderStatusBar, setHeroUnderStatusBar] = useState(true);
  // Arena NVU: a área cinematográfica marca o <html> com data-nvu-arena-hero="photo" enquanto a foto está atrás da barra de status.
  // NVU Intelligence: a página é noturna nos dois temas (data-nvu-intel), então os ícones são sempre brancos.
  const [arenaPhoto, setArenaPhoto] = useState(false);
  // Trabalho atual (Luz-guia): em pé o alto da cena é escuro nos dois temas (ícones brancos); deitado ele segue o tema.
  const [guideScene, setGuideScene] = useState<string | undefined>();
  // Acesso e Selecionar perfil: serra à noite nos dois temas (ícones brancos); deitado a tela inteira é escura.
  const [entryScene, setEntryScene] = useState<string | undefined>();
  const appliedStatus = useRef<SystemBarsStyle | null>(null);
  const appliedNavigation = useRef<SystemBarsStyle | null>(null);
  useLayoutEffect(() => {
    // Android may reset icon appearance during a configuration change even
    // when the selected theme stays the same.
    appliedStatus.current = null;
    appliedNavigation.current = null;
  }, [landscapeWorkspace]);

  // A bolha NVU e os cards nativos do Modo PRO seguem o mesmo tema (visual Rota claro/escuro).
  useEffect(() => {
    if (!nativeAndroid) return;
    syncSimpleAutomationOverlayTheme(theme === "light" ? "light" : "dark");
  }, [nativeAndroid, theme]);

  // DriverLayout/AdminLayout already own the banner-to-header transition and
  // expose it as data-nvu-hero-chrome. Observe only that profile-scoped marker;
  // no other route can influence this state or the global NVU theme authority.
  useLayoutEffect(() => {
    // The horizontal Painel do motorista uses a solid app bar (no banner image behind it).
    if (!nativeAndroid || !isProfileBannerRoute || landscapeWorkspace) {
      setProfileChromeSettled(false);
      setHeroUnderStatusBar(true);
      return;
    }

    let frame = 0;
    let heroRetries = 0;
    let retryTimer = 0;
    let disposed = false;
    const readChromeState = () => {
      frame = 0;
      if (disposed) return;
      const header = Array.from(document.querySelectorAll<HTMLElement>("[data-nvu-hero-chrome]")).find(node => isRendered(node));
      const settled = header?.dataset.nvuHeroChrome === "settled";
      setProfileChromeSettled((current) => current === settled ? current : settled);
      const hero = Array.from(document.querySelectorAll<HTMLElement>(".nvu-profile-hero, .nvu-cover-hero")).find(node => isRendered(node));
      const under = hero ? hero.getBoundingClientRect().top < statusBarZone() : true;
      setHeroUnderStatusBar((current) => current === under ? current : under);
      // The banner may mount after this first read (lazy page): look again shortly, a bounded number of times.
      if (!hero && heroRetries < 30 && !disposed) { heroRetries += 1; retryTimer = window.setTimeout(scheduleRead, 100); }
    };
    const scheduleRead = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(readChromeState);
    };

    readChromeState();
    window.addEventListener("scroll", scheduleRead, { passive: true });
    window.addEventListener("resize", scheduleRead, { passive: true });
    const observer = typeof MutationObserver !== "undefined"
      ? new MutationObserver(scheduleRead)
      : null;
    observer?.observe(document.body, {
      attributes: true,
      attributeFilter: ["data-nvu-hero-chrome"],
      subtree: true,
    });

    return () => {
      disposed = true;
      window.removeEventListener("scroll", scheduleRead);
      window.removeEventListener("resize", scheduleRead);
      if (frame) window.cancelAnimationFrame(frame);
      if (retryTimer) window.clearTimeout(retryTimer);
      observer?.disconnect();
    };
  }, [nativeAndroid, isProfileBannerRoute, landscapeWorkspace, normalizedPathname]);

  useLayoutEffect(() => {
    if (!nativeAndroid || typeof MutationObserver === "undefined") return;
    const root = document.documentElement;
    const read = () => {
      setArenaPhoto(root.dataset.nvuArenaHero === "photo" || Boolean(root.dataset.nvuIntel));
      setGuideScene(root.dataset.nvuChegada || root.dataset.nvuLg);
      setEntryScene(root.dataset.nvuAcesso);
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, { attributes: true, attributeFilter: ["data-nvu-arena-hero", "data-nvu-intel", "data-nvu-lg", "data-nvu-chegada", "data-nvu-acesso"] });
    return () => observer.disconnect();
  }, [nativeAndroid]);

  useLayoutEffect(() => {
    if (!nativeAndroid) return;

    // While the banner PHOTO is under the status bar the background is image-based, so white icons are required.
    // When the banner starts below the app bar (the page surface is behind the status bar) or once it has scrolled
    // away, the header owns a light/dark surface and the icons follow the persisted NVU theme: dark icons on light. This branch
    // is route-scoped; Print, Select Profile and every other route are unchanged.
    const statusBarStyle = (isProfileBannerRoute && !profileChromeSettled && heroUnderStatusBar && !landscapeWorkspace && guideScene === undefined) || (arenaPhoto && !landscapeWorkspace) || guideScene === "v" || Boolean(entryScene)
      ? SystemBarsStyle.Dark
      : theme === "dark"
        ? SystemBarsStyle.Dark
        : SystemBarsStyle.Light;

    if (appliedStatus.current !== statusBarStyle) {
      appliedStatus.current = statusBarStyle;
      void SystemBars.setStyle({ style: statusBarStyle, bar: SystemBarType.StatusBar })
        .catch(() => { if (appliedStatus.current === statusBarStyle) appliedStatus.current = null; });
    }
    // Navigation icons follow the app surface, independently of profile banners.
    const navigationStyle = theme === "dark" || entryScene === "h" ? SystemBarsStyle.Dark : SystemBarsStyle.Light;
    if (appliedNavigation.current !== navigationStyle) {
      appliedNavigation.current = navigationStyle;
      void SystemBars.setStyle({ style: navigationStyle, bar: SystemBarType.NavigationBar })
        .catch(() => { if (appliedNavigation.current === navigationStyle) appliedNavigation.current = null; });
    }
  }, [arenaPhoto, entryScene, guideScene, heroUnderStatusBar, isProfileBannerRoute, landscapeWorkspace, location.key, nativeAndroid, normalizedPathname, profileChromeSettled, theme]);

  return null;
}
