import { Building2, ChevronDown, UserRound } from "lucide-react";
import { CachedImage } from "./CachedImage";
import { StableImage } from "./StableImage";
import "./OperationIdentity.css";

/** Shared geometry and chrome for the personal and company profiles. */
export function ProfileHero({ scope, name, description, image, viewerId, assetId, simulator, simulatorOpen, onSimulator, compactIdentity = false, variant = "photo" }: {
  scope: "driver" | "company"; name: string; description: string; image: string;
  viewerId: string; assetId: string; simulator: string; simulatorOpen: boolean; onSimulator: () => void; compactIdentity?: boolean;
  /** "strip" (1.0.682): só a placa compacta com o nome e o simulador, sem a foto; para as páginas que não são o perfil. */
  variant?: "photo" | "strip";
}) {
  const Icon = scope === "company" ? Building2 : UserRound;
  const identity = <div className="nvu-operation-identity" data-nvu-operation-identity>
    <div className="nvu-operation-driver"><span className="nvu-operation-accent" aria-hidden="true"/><Icon aria-hidden="true"/><h2 title={name}>{name}</h2></div>
    <button type="button" className="nvu-driver-simulator nvu-operation-simulator" aria-label="Selecionar simulador" aria-expanded={simulatorOpen} aria-haspopup="dialog"
      onClick={event => { event.stopPropagation(); onSimulator(); }}><span>{simulator || "Simulador"}</span><ChevronDown size={15} className={simulatorOpen ? "rotate-180" : ""}/></button>
  </div>;
  if (variant === "strip") return <section className="nvu-operation-hero nvu-identity-strip" data-profile-scope={scope} aria-label={name}>{identity}</section>;
  return <section data-nvu-profile-banner data-profile-scope={scope}
    className={`nvu-profile-hero nvu-driver-hero ${compactIdentity ? "nvu-operation-hero" : ""} relative isolate -mx-2 -mt-2 h-[300px] min-h-0 overflow-hidden rounded-b-[18px] bg-[#191b1d] sm:-mx-4 sm:-mt-4 sm:h-[320px]`}
    onClick={() => window.dispatchEvent(new CustomEvent("nvu-profile-banner-tapped", { detail: { scope } }))}>
    <div className="nvu-profile-hero-media absolute inset-0 overflow-hidden">
      {/* A capa usa os bytes originais de displayImageStore (conta + URL versionada).
          O cache de miniaturas do ranking é reservado a imagens pequenas. */}
      {scope === "driver" && image ? (
        <span className="absolute inset-0 inline-flex overflow-hidden isolate">
          <span aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(circle_at_72%_22%,#1a5362_0%,#102839_46%,#07131e_100%)]"/>
          <CachedImage key={JSON.stringify([viewerId, assetId, image])} data-driver-cover="original"
            src={image} alt="" referrerPolicy="no-referrer" loading="eager" decoding="async" fetchPriority="high"
            draggable={false} className="absolute inset-0 z-10 w-full h-full object-cover object-center"
            onError={e => { e.currentTarget.style.visibility = "hidden"; }}
            onLoad={e => { e.currentTarget.style.removeProperty("visibility"); }} />
        </span>
      ) : <StableImage src={image} persistentViewerId={viewerId} persistentAssetId={assetId} alt="" loading="eager" decoding="async" fetchPriority="high"
        wrapperClassName="absolute inset-0 h-full w-full" className="object-cover object-center" referrerPolicy="no-referrer"
        fallback={<span className="h-full w-full bg-[radial-gradient(circle_at_72%_22%,#1a5362_0%,#102839_46%,#07131e_100%)]" />} />}
      <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(17, 18, 19,0.18)_0%,rgba(17, 18, 19,0.04)_38%,rgba(17, 18, 19,0.10)_78%,rgba(17, 18, 19,0.40)_100%)]" />
      <div className="absolute inset-y-0 left-0 w-2/3 bg-[linear-gradient(90deg,rgba(17, 18, 19,0.12)_0%,transparent_100%)]" />
    </div>
    <div className="nvu-driver-hero-content relative z-10 flex h-full min-h-0 flex-col justify-end p-4 pb-8 pt-[calc(env(safe-area-inset-top)+3.75rem)] sm:p-6 sm:pb-9">
      {compactIdentity ? identity : <div className="flex items-end justify-between gap-4 sm:gap-6">
        <div className="flex min-w-0 flex-1 items-end gap-3 sm:gap-4">
          <div className="h-11 w-1 shrink-0 rounded-full bg-[#5ed3c7] sm:h-16" />
          <div className="min-w-0 text-white">
            <div className="flex items-center gap-2"><Icon size={19} className="shrink-0 text-white/95 sm:h-6 sm:w-6" /><h2 className="truncate text-[18px] font-extrabold leading-tight tracking-[-0.02em] text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.65)] sm:text-[22px]">{name}</h2></div>
            <p className="mt-1 text-[12px] font-medium text-white/90 sm:text-[14px]">{description}</p>
          </div>
        </div>
        <button type="button" className="nvu-driver-simulator shrink-0 self-end" aria-label={scope === "company" ? "Selecionar simulador da empresa" : "Selecionar simulador"} aria-expanded={simulatorOpen} aria-haspopup="dialog"
          onClick={event => { event.stopPropagation(); onSimulator(); }}><span>{simulator || "Simulador"}</span><ChevronDown size={15} className={simulatorOpen ? "rotate-180" : ""} /></button>
      </div>}
    </div>
  </section>;
}
