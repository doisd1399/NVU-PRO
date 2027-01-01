import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { EntryStage } from "../components/entry/EntryStage";
import { EntryIcon, NvuLogo } from "../components/entry/EntryIcons";
import { HOME_VIEW, LOGIN_VIEW, profilesView } from "../components/entry/layout";
import { useEntryVehicle } from "../components/entry/useEntryVehicle";
import { leadEntry } from "../components/entry/world";
import { useCompanyStore } from "../context/CompanyContext";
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

  const { activeCompanyId } = useCompanyStore();

  const openLogin = async () => {
    // Identity alone never authorizes the selector. Until the canonical profile
    // index confirms at least one valid active membership, the only safe surface
    // is Pendências; it also covers the transient resolving/error states.
    if (hasRestoredIdentity) {
      // A paisagem já parte no toque para virar o lado do administrador; a página vem em seguida, sobre ela.
      if (hasApprovedProfile) await leadEntry(profilesView(profileIndex.profiles, [activeCompanyId, currentUser?.companyId], activeRole));
      navigate(hasApprovedProfile ? "/select-profile" : "/pending-applications", {
        replace: true,
        ...(hasApprovedProfile
          ? { state: { nvuExplicitProfileSelection: true } }
          : {}),
      });
      return;
    }
    await leadEntry(LOGIN_VIEW);
    navigate("/login");
  };

  // O lado do motorista em Selecionar perfil já nasce com a foto do veículo da pessoa.
  useEntryVehicle(currentUser?.id, String(activeCompanyId || currentUser?.companyId || ""));

  return (
    <EntryStage view={{ ...HOME_VIEW, options: showSubscribeOptions }} ready={authInitialized && !(currentUser && profileIndex.status === "resolving")}>
      <main className="en-tela">
        <div className={`en-in${showSubscribeOptions ? " ins" : ""}`}>
          <h1 className="en-marca"><NvuLogo /></h1>
          <p className="en-sub">Gestão Operacional de Logística</p>
          <div className="en-op">
            <div aria-hidden={showSubscribeOptions}>
              <button type="button" className="en-go" onClick={() => { void openLogin(); }} disabled={false} aria-busy={false}>
                <i className="en-placa" aria-hidden="true" />
                <EntryIcon name={hasRestoredIdentity ? hasApprovedProfile ? "user" : "pend" : "entrar"} size={22} />
                {hasRestoredIdentity
                  ? hasApprovedProfile
                    ? "Escolher perfil"
                    : "Pendências"
                  : "Fazer Login"}
                <i className="en-ir" aria-hidden="true"><EntryIcon name="seta" size={20} /></i>
              </button>
              <button type="button" className="en-li" onClick={() => setShowSubscribeOptions(true)}>
                <EntryIcon name="escudo" />
                Quero me inscrever
              </button>
            </div>
            <div aria-hidden={!showSubscribeOptions}>
              <button type="button" className="en-cam" onClick={() => navigate("/apply")}>
                <EntryIcon name="cam" size={23} /><b>Inscrição para Motoristas</b><EntryIcon name="seta" />
              </button>
              <button type="button" className="en-cam" onClick={() => navigate("/register-company")}>
                <EntryIcon name="predio" size={23} /><b>Cadastro de Empresa</b><EntryIcon name="seta" />
              </button>
              <button type="button" className="en-li" style={{ alignSelf: "flex-start" }} onClick={() => setShowSubscribeOptions(false)}>
                <EntryIcon name="voltar" size={19} />Voltar
              </button>
            </div>
          </div>
          <div className="en-pe">
            <span>NVU © {new Date().getFullYear()} — Plataforma Operacional</span>
            <button type="button" onClick={() => navigate("/diagnostics")} title="Diagnóstico de Conectividade" aria-label="Diagnóstico de Conectividade"><EntryIcon name="sinal" size={19} /></button>
          </div>
        </div>
      </main>
    </EntryStage>
  );
}
