import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Card, CardContent } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { Package, Truck, ArrowRight, ShieldCheck, LogIn, UserRound } from "lucide-react";
import { useSessionStore } from "../context/AppContext";
import { preloadRoute } from "../lib/routePreload";

export default function Portal() {
  const navigate = useNavigate();
  const {
    currentUser,
    authInitialized,
    sessionReady,
    sessionUiReady,
    sessionRecovering,
    activeRole,
    profileIndex,
  } = useSessionStore();
  const [showSubscribeOptions, setShowSubscribeOptions] = useState(false);

  useEffect(() => {
    // Login for an already-authenticated user is a critical path. Warm the
    // login and selector immediately while the portal is visible.
    void preloadRoute("/login");
    void preloadRoute("/select-profile");
    if (currentUser || sessionRecovering || !authInitialized) {
      void preloadRoute("/select-profile");
    }
    // O botão "Escolher perfil" só precisa do seletor (acima). A Central/perfil são pesados: baixá-los e interpretá-los logo ao abrir (principalmente
    // na primeira abertura depois de atualizar o app) disputa a thread principal com o toque do usuário. Ficam para quando o aparelho estiver ocioso
    // (o seletor também os aquece enquanto o usuário escolhe).
    if (!(sessionReady && currentUser)) return;
    const target = activeRole === "admin" ? "/admin/fleet" : "/driver/profile";
    const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void });
    let timer = 0, handle = 0;
    timer = window.setTimeout(() => {
      if (idle.requestIdleCallback) handle = idle.requestIdleCallback(() => { void preloadRoute(target).catch(() => undefined); }, { timeout: 4000 });
      else void preloadRoute(target).catch(() => undefined);
    }, 2500);
    return () => { window.clearTimeout(timer); if (handle) idle.cancelIdleCallback?.(handle); };
  }, [activeRole, authInitialized, currentUser?.id, sessionRecovering, sessionReady]);

  useEffect(() => {
    if (!showSubscribeOptions) return;
    void preloadRoute("/apply");
    void preloadRoute("/register-company");
  }, [showSubscribeOptions]);

  // currentUser is set only from a Firebase-authoritative identity (or its
  // immediate Firebase fallback), never from membership cache alone. It is
  // therefore the earliest safe signal for the explicit selector action.
  // The portal is a public entry surface. A transient Firebase/WebView
  // hydration state must never replace the two actionable states: a cached
  // identity goes to the selector, otherwise the user can open Login now.
  // Protected routes still require the strict sessionReady guard elsewhere.
  const hasRestoredIdentity = Boolean(currentUser) || Boolean(sessionUiReady);
  const hasApprovedProfile =
    profileIndex.status === "ready" && profileIndex.profiles.length > 0;

  const openLogin = () => {
    // Identity alone never authorizes the selector. Until the canonical profile
    // index confirms at least one valid active membership, the only safe surface
    // is Pendências; it also covers the transient resolving/error states.
    if (hasRestoredIdentity) {
      navigate(hasApprovedProfile ? "/select-profile" : "/pending-applications", {
        replace: true,
        ...(hasApprovedProfile
          ? { state: { nvuExplicitProfileSelection: true } }
          : {}),
      });
      return;
    }
    navigate("/login");
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-nvu-page flex flex-col justify-center items-center p-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <h1 className="nvu-rota-title text-2xl font-bold text-slate-900 dark:text-nvu-text tracking-tight mb-2">
            NVU
          </h1>
          <p className="text-slate-500 dark:text-nvu-muted text-sm font-medium">
            Gestão Operacional de Logística
          </p>
        </div>

        <Card className="nvu-rota-plate rounded-3xl border border-slate-200/60 dark:border-nvu-line shadow-xl dark:shadow-none overflow-hidden bg-white dark:bg-nvu-surface">
          <CardContent className="p-8">
            <h2 className="text-lg font-bold text-slate-900 dark:text-nvu-text mb-6 text-center">
              Acesse sua conta
            </h2>

            <div className="space-y-4">
              {!showSubscribeOptions ? (
                <>
                  <Button
                    onClick={openLogin}
                    disabled={false}
                    aria-busy={false}
                    className="w-full h-12 bg-white dark:bg-nvu-strip hover:bg-slate-50 dark:hover:bg-nvu-surface text-slate-700 dark:text-nvu-text border border-slate-200 dark:border-nvu-line shadow-sm dark:shadow-none transition-all rounded-xl font-semibold text-[15px] dark:focus-visible:ring-nvu-accent dark:ring-offset-nvu-surface flex items-center justify-center gap-2 disabled:cursor-wait disabled:opacity-80"
                  >
                    {hasRestoredIdentity ? (
                      <UserRound size={18} className="text-blue-500 dark:text-nvu-accent" />
                    ) : (
                      <LogIn size={18} className="text-blue-500 dark:text-nvu-accent" />
                    )}
                    {hasRestoredIdentity
                      ? hasApprovedProfile
                        ? "Escolher perfil"
                        : "Pendências"
                      : "Fazer Login"}
                  </Button>

                  <div className="relative py-4 text-center">
                    <span className="w-full border-t border-slate-200 dark:border-nvu-line absolute top-1/2 left-0 -translate-y-1/2" />
                    <span className="bg-white dark:bg-nvu-surface px-3 relative text-[11px] font-bold text-slate-400 dark:text-nvu-muted uppercase tracking-widest">
                      Acesso Corporativo
                    </span>
                  </div>

                  <Button
                    onClick={() => setShowSubscribeOptions(true)}
                    className="w-full h-12 bg-slate-900 dark:bg-nvu-accent hover:bg-slate-800 dark:hover:bg-nvu-accent/90 text-white dark:text-nvu-on-accent shadow-md dark:shadow-none transition-all rounded-xl font-semibold text-[15px] dark:focus-visible:ring-nvu-accent dark:ring-offset-nvu-surface flex items-center justify-center gap-2"
                  >
                    <ShieldCheck
                      size={18}
                      className="text-emerald-400 dark:text-nvu-on-accent"
                    />
                    Quero me inscrever
                  </Button>
                </>
              ) : (
                <div className="flex flex-col gap-3 animate-in fade-in slide-in-from-bottom-2 duration-200">
                  <Button
                    onClick={() => navigate('/apply')}
                    className="w-full h-12 bg-slate-900 dark:bg-nvu-accent hover:bg-slate-800 dark:hover:bg-nvu-accent/90 text-white dark:text-nvu-on-accent shadow-md dark:shadow-none transition-all rounded-xl font-semibold text-[15px] dark:focus-visible:ring-nvu-accent dark:ring-offset-nvu-surface flex items-center justify-start px-5 gap-3"
                  >
                    <Truck
                      size={20}
                      className="text-emerald-400 dark:text-nvu-on-accent"
                    />
                    Inscrição para Motoristas
                    <ArrowRight size={18} className="ml-auto opacity-70" />
                  </Button>

                  <Button
                    onClick={() => navigate('/register-company')}
                    className="w-full h-12 bg-white dark:bg-nvu-strip border border-slate-200 dark:border-nvu-line hover:bg-slate-50 dark:hover:bg-nvu-surface text-slate-700 dark:text-nvu-text shadow-sm dark:shadow-none transition-all rounded-xl font-semibold text-[15px] dark:focus-visible:ring-nvu-accent dark:ring-offset-nvu-surface flex items-center justify-start px-5 gap-3"
                  >
                    <Package
                      size={20}
                      className="text-blue-500 dark:text-nvu-accent"
                    />
                    Cadastro de Empresa
                    <ArrowRight size={18} className="ml-auto opacity-70" />
                  </Button>

                  <div className="mt-4 text-center">
                    <button
                      onClick={() => setShowSubscribeOptions(false)}
                      className="text-sm font-semibold text-slate-500 hover:text-slate-700 dark:text-nvu-muted dark:hover:text-nvu-text transition-colors"
                    >
                      Voltar
                    </button>
                  </div>
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <p className="text-center text-xs font-semibold text-slate-400 dark:text-nvu-muted mt-8 flex justify-center gap-2">
          <span>NVU © {new Date().getFullYear()} — Plataforma Operacional</span>
          <button onClick={() => navigate('/diagnostics')} className="hover:text-slate-600 dark:hover:text-nvu-text transition-colors" title="Diagnóstico de Conectividade">
            •
          </button>
        </p>
      </div>
    </div>
  );
}