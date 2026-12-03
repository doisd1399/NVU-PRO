import { CachedImage } from "./CachedImage";
import React, { lazy, Suspense, useEffect, useId, useRef, useState } from "react";
import { Building2, Camera, ChevronDown, UserRound } from "lucide-react";
import { resolveProfileCover, type ProfileCoverScope } from "../../lib/profileCover";
import { useProfileCover } from "../../hooks/useProfileCover";
import { StableImage } from "./StableImage";
import "./ProfileCoverHero.css";

const Editor = lazy(() => import("../ProfileCoverEditorModal"));

export function ProfileCoverHero({ scope, profileId, profile, name, description, avatar, viewerId, simulator, simulatorOpen, onSimulator, canEdit = false, readOnlySimulator = false, publicSource = false, onEditAvatar }: {
  scope: ProfileCoverScope; profileId: string; profile: unknown; name: string; description: string;
  avatar: string; viewerId: string; simulator: string; simulatorOpen: boolean; onSimulator: () => void; canEdit?: boolean;
  /** Viewing another person's profile: the simulator chip only shows the value. */
  readOnlySimulator?: boolean;
  /** Perfil de outra pessoa/empresa: a capa é acompanhada na cópia pública (o documento privado não é legível). */
  publicSource?: boolean;
  /** Quem pode editar toca na foto/logo e abre a tela de edição do perfil (a mesma da engrenagem). Sem permissão, a foto é só imagem. */
  onEditAvatar?: () => void;
}) {
  const target = { scope, profileId };
  const cover = useProfileCover(viewerId, target, resolveProfileCover(profile), { publicSource });
  const [editing, setEditing] = useState(false);
  const [showCoverActions, setShowCoverActions] = useState(false);
  const imageArea = useRef<HTMLDivElement>(null);
  const coverTrigger = useRef<HTMLButtonElement>(null);
  const actionsId = useId();
  useEffect(() => { setShowCoverActions(false); setEditing(false); }, [scope, profileId, canEdit]);
  useEffect(() => {
    if (!showCoverActions) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !imageArea.current?.contains(event.target)) setShowCoverActions(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !editing) { setShowCoverActions(false); coverTrigger.current?.focus({ preventScroll: true }); }
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", escape); };
  }, [showCoverActions, editing]);
  const [failedImage, setFailedImage] = useState("");
  // A failed load (offline, a transient error) must not leave the placeholder for good: try the same image again when the
  // connection is back or the window regains focus.
  useEffect(() => {
    if (!failedImage) return;
    const retry = () => setFailedImage("");
    window.addEventListener("online", retry); window.addEventListener("focus", retry);
    return () => { window.removeEventListener("online", retry); window.removeEventListener("focus", retry); };
  }, [failedImage]);
  const Icon = scope === "company" ? Building2 : UserRound;
  return <section className="nvu-cover-hero" data-nvu-profile-cover data-profile-scope={scope} aria-label={scope === "company" ? "Perfil da empresa" : "Perfil do motorista"}>
    <div className="nvu-cover-image" ref={imageArea}>
      {cover.src && failedImage !== cover.src ? <CachedImage src={cover.src} onError={() => setFailedImage(cover.src)} alt={`Capa do perfil de ${name}`} decoding="async" fetchPriority="high"/> : <div className="nvu-cover-placeholder" aria-hidden="true"><Icon size={46}/></div>}
      {canEdit && <button ref={coverTrigger} type="button" className="nvu-cover-activate" aria-label="Mostrar opções da capa do perfil" aria-expanded={showCoverActions} aria-controls={showCoverActions ? actionsId : undefined} onClick={() => setShowCoverActions(value => !value)}/>}
      {canEdit && showCoverActions && <button id={actionsId} type="button" className="nvu-cover-edit" aria-label="Editar capa do perfil" onClick={() => setEditing(true)}><Camera size={17}/><span>Editar capa</span></button>}
    </div>
    <div className="nvu-cover-identity">
      <StableImage src={avatar} persistentViewerId={viewerId} persistentAssetId={`${scope}-profile:${profileId}`} alt={scope === "company" ? `Logo de ${name}` : `Foto de ${name}`} wrapperClassName="nvu-cover-avatar" className="object-cover" fallback={<Icon size={29}/>} loading="eager" referrerPolicy="no-referrer"
        overlay={canEdit && onEditAvatar ? <button type="button" className="nvu-cover-avatar-edit" aria-label={scope === "company" ? `Alterar o logo de ${name}` : "Alterar a foto do perfil"} onClick={onEditAvatar}><span className="nvu-cover-avatar-badge" aria-hidden="true"><Camera size={11}/></span></button> : undefined}/>
      <div className="nvu-cover-copy"><h2>{name}</h2><p>{description}</p></div>
      <button type="button" className="nvu-cover-simulator" aria-label={readOnlySimulator ? `Simulador: ${simulator}` : scope === "company" ? "Selecionar simulador da empresa" : "Selecionar simulador"} aria-expanded={readOnlySimulator ? undefined : simulatorOpen} aria-haspopup={readOnlySimulator ? undefined : "dialog"} disabled={readOnlySimulator} onClick={onSimulator}><span>{simulator}</span>{!readOnlySimulator && <ChevronDown size={17}/>}</button>
    </div>
    {canEdit && cover.pending && <div className="nvu-cover-sync" role="status"><span>{cover.failed ? `Capa salva no aparelho. Sincronização pendente.${cover.failureMessage ? ` Motivo: ${cover.failureMessage}` : ""}` : "Capa salva no aparelho. Aguardando sincronização."}</span>{cover.failed && <button type="button" onClick={cover.retry}>Tentar novamente</button>}</div>}
    {editing && canEdit && <Suspense fallback={<span className="sr-only" role="status">Abrindo edição da capa…</span>}><Editor key={`${scope}:${profileId}`} viewerId={viewerId} target={target} image={cover.src} onClose={() => { setEditing(false); setShowCoverActions(false); coverTrigger.current?.focus({ preventScroll: true }); }}/></Suspense>}
  </section>;
}
