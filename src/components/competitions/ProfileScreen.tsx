import { forgetGarage } from "./garage";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useArenaBack } from "../../lib/arenaNav";
import { toast } from "sonner";
import { CachedImage } from "../common/CachedImage";
import { ArrowLeft, Check, LayoutGrid, List } from "lucide-react";
import { useOperationalStore, useSessionStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { useProfileCover } from "../../hooks/useProfileCover";
import { resolveProfileCover } from "../../lib/profileCover";
import { competitionService, type CompetitiveProfile } from "../../services/competitionService";
import { MODALITY_LABEL, OUTCOME_LABEL, VEHICLE_CATEGORIES, VEHICLE_CATEGORY_LABEL, competitionErrorMessage, orNotInformed, type VehicleCategory } from "../../lib/competitions";
import { fmtDay } from "../partnerships/shared";
import { Sheet } from "../AssistantPanels";
import { OfflineBanner, useOnline, useSimulatorLabel, useVehiclePhoto } from "./CompetitionParts";
import { VehicleCard } from "./VehicleCard";
import { CINEMATIC_OVERLAY_QUERY, useHeaderOverlay } from "./ArenaCinematicHero";
import { ArenaButton, Ava, ArenaShell, Empty, Note, Row, Rows, Section, State, Tile, Tiles, heroScene, type ArenaTab } from "./ArenaParts";
import "../VoiceAssistantSettings.css";

type Favorite = CompetitiveProfile["favorites"][number];

/** Veículo da garagem: foto, modelo e contexto. */
export function GarageCard({ vehicle, viewerId, layout, onOpen }: { vehicle: Favorite; viewerId: string; layout: "grid" | "list"; onOpen?: () => void }) {
  const label = useSimulatorLabel(), available = vehicle.available;
  const photo = useVehiclePhoto(available ? vehicle.photoOwnerId : "", available ? vehicle.simulatorId : "", vehicle.vehicleId, available ? vehicle.name : "", viewerId);
  // placa e pintura continuam cadastradas (e na ficha do veículo); só não aparecem mais abaixo do nome
  const name = available ? orNotInformed(vehicle.name) : "Veículo indisponível", meta = available ? "" : "Não faz mais parte da frota cadastrada";
  const listMeta = available ? [VEHICLE_CATEGORY_LABEL[vehicle.category] || "", label(vehicle.simulatorId) || "Simulador não informado"].filter(Boolean).join(" · ") : meta;
  const interactive = Boolean(onOpen);
  const wrap = (className: string, style: React.CSSProperties | undefined, children: React.ReactNode) => interactive
    ? <button type="button" className={className} style={style} onClick={onOpen} disabled={!available}>{children}</button>
    : <div className={className} style={style}>{children}</div>;
  if (layout === "list") return wrap("arena-item", { gridTemplateColumns: "84px minmax(0, 1fr) auto" }, <>
    <span className="arena-thumb">{photo ? <CachedImage src={photo} alt={`Foto de ${name}`} loading="lazy" /> : null}</span><span className="arena-item-body"><strong>{name}</strong><small>{listMeta}</small></span></>);
  return <VehicleCard name={name} meta={meta} tag={available ? VEHICLE_CATEGORY_LABEL[vehicle.category] || label(vehicle.simulatorId) || undefined : undefined} src={photo || null} onOpen={onOpen} unavailable={!available} emptyText={available ? "Foto não informada" : "Veículo fora da frota"} testId="vehicle-card" />;
}

const MAX_FAVORITES = 3;
/** Garagem: até 3 veículos. Cada um tem uma categoria (Truck, Carreta ou Ônibus): é ela que decide em quais desafios o veículo pode entrar. */
export function FavoritesSheet({ profile, vehicles, onClose, onSaved }: { profile: CompetitiveProfile; vehicles: { id: string; companyId: string; name: string; status?: string }[]; onClose: () => void; onSaved: () => void }) {
  const [picked, setPicked] = useState<string[]>(profile.favorites.filter(f => f.available).map(f => f.vehicleId)), [busy, setBusy] = useState(false), [error, setError] = useState(""), [full, setFull] = useState(false);
  // Sem categoria pré-selecionada: cada veículo marcado precisa da escolha da pessoa (Truck, Carreta ou Ônibus) antes de salvar.
  const [cats, setCats] = useState<Record<string, VehicleCategory>>(() => Object.fromEntries(profile.favorites.filter(f => f.available && VEHICLE_CATEGORIES.includes((f as { category: VehicleCategory }).category)).map(f => [f.vehicleId, (f as { category: VehicleCategory }).category])));
  const categoryOf = (id: string): VehicleCategory | "" => cats[id] || "";
  const missing = picked.filter(id => !categoryOf(id));
  const fleet = vehicles.filter(v => v.companyId === profile.companyId && v.status !== "maintenance" && !(v as { deleted?: boolean }).deleted).sort((a, b) => Number(picked.includes(b.id)) - Number(picked.includes(a.id)) || a.name.localeCompare(b.name));
  const toggle = (id: string) => {
    setError("");
    if (picked.includes(id)) { setPicked(list => list.filter(x => x !== id)); setFull(false); return; }
    if (picked.length >= MAX_FAVORITES) { setFull(true); return; }
    setPicked(list => [...list, id]);
  };
  const save = async () => {
    if (missing.length) { setError("Escolha a categoria (Truck, Carreta ou Ônibus) de cada veículo marcado."); return; }
    setBusy(true); setError("");
    try { await competitionService.setFavorites(profile.kind, picked, profile.kind === "company" ? profile.id : undefined, Object.fromEntries(picked.map(id => [id, categoryOf(id) as VehicleCategory]))); forgetGarage(); toast.success(picked.length ? "Veículos favoritos salvos." : "Favoritos removidos."); onSaved(); }
    catch (e) { setError(competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  return <Sheet className="rt-sheet" eyebrow="Arena NVU" title="Sua Garagem" subtitle="Escolha até 3 veículos da frota e a categoria de cada um. Nos desafios, você usa um veículo da Garagem." onClose={onClose}>
    <div className="arena arena-embed"><div className="arena-main arena-pickmain" style={{ gap: 12 }}>
      <div className="arena-pickhead" role="status"><b>{picked.length} de {MAX_FAVORITES}</b><span>selecionados</span><i style={{ width: `${(picked.length / MAX_FAVORITES) * 100}%` }} aria-hidden="true" /></div>
      {fleet.length ? <div className="arena-picklist" role="group" aria-label="Veículos da frota">{fleet.map(v => { const on = picked.includes(v.id), blocked = !on && picked.length >= MAX_FAVORITES;
        return <div key={v.id} className="arena-pickgroup">
          <button type="button" className="arena-pickrow" role="checkbox" aria-checked={on} data-on={on ? "1" : "0"} data-blocked={blocked ? "1" : "0"} onClick={() => toggle(v.id)}>
            <span className="arena-pickrow-t"><strong>{v.name}</strong>{on ? categoryOf(v.id) ? <small>{VEHICLE_CATEGORY_LABEL[categoryOf(v.id) as VehicleCategory]}</small> : <small data-tone="warn" data-testid="pick-cat-missing">Escolha a categoria</small> : null}</span>
            <span className="arena-pickrow-box" aria-hidden="true">{on ? <Check size={18} /> : null}</span></button>
          {on ? <div className="arena-chips arena-pickcats" role="radiogroup" aria-label={`Categoria de ${v.name}`}>{VEHICLE_CATEGORIES.map(cat => <button type="button" key={cat} role="radio" aria-checked={categoryOf(v.id) === cat} data-on={categoryOf(v.id) === cat ? "1" : "0"} className="arena-chip" onClick={() => setCats(map => ({ ...map, [v.id]: cat }))}>{VEHICLE_CATEGORY_LABEL[cat]}</button>)}</div> : null}
        </div>; })}</div>
        : <Note tone="warn">Nenhum veículo da frota carregado para esta empresa. Troque para a empresa que você representa.</Note>}
      {missing.length ? <Note tone="warn">Toque em Truck, Carreta ou Ônibus em cada veículo marcado. A categoria decide em quais desafios ele entra.</Note> : null}
      {full ? <Note tone="warn" >Você já escolheu 3. Toque em um veículo marcado para tirar e trocar.</Note> : null}
      {error ? <Note tone="bad">{error}</Note> : null}
      <div className="arena-pickfoot"><ArenaButton variant="solid" icon="check" disabled={busy || missing.length > 0} onClick={() => void save()}>{busy ? "Salvando…" : picked.length ? `Salvar ${picked.length} ${picked.length === 1 ? "favorito" : "favoritos"}` : "Salvar sem favoritos"}</ArenaButton></div>
    </div></div>
  </Sheet>;
}

/**
 * Veículos de quem foi escolhido como adversário (ou parceiro): até 3 favoritos, com a foto que a pessoa publicou.
 * É o que ela mostra no perfil competitivo; a frota inteira da empresa dela não é aberta a outras empresas.
 */
export function OpponentVehicles({ kind, id, name, viewerId, forInvite = true }: { kind: "driver" | "company"; id: string; name: string; viewerId: string; /** quem escolhe um adversário ainda pode convidar; quem recebeu o convite só vê os veículos */ forInvite?: boolean }) {
  const [state, setState] = useState<{ status: "loading" | "ready" | "error"; vehicles: Favorite[] }>({ status: "loading", vehicles: [] });
  useEffect(() => {
    let alive = true; setState({ status: "loading", vehicles: [] });
    competitionService.profile(kind, id).then(row => { if (alive) setState({ status: "ready", vehicles: Array.isArray(row?.favorites) ? row.favorites : [] }); }, () => { if (alive) setState({ status: "error", vehicles: [] }); });
    return () => { alive = false; };
  }, [kind, id]);
  const first = kind === "company" ? name : (name.split(" ")[0] || name);
  return <section className="arena-opp" aria-label={`Veículos de ${name}`} data-testid="opponent-vehicles">
    <h3 className="arena-h3">Veículos de {first}</h3>
    {state.status === "loading" ? <small className="arena-note">Carregando os veículos…</small> : null}
    {state.status === "error" ? <small className="arena-note" data-tone="warn">Não foi possível carregar os veículos agora.{forInvite ? " Você ainda pode convidar." : ""}</small> : null}
    {state.status === "ready" && !state.vehicles.length ? <small className="arena-note">{first} ainda não escolheu veículos favoritos.</small> : null}
    {state.vehicles.length ? <div className="arena-garage" data-v="grid">{state.vehicles.map(vehicle => <GarageCard key={vehicle.vehicleId} vehicle={vehicle} viewerId={viewerId} layout="grid" />)}</div> : null}
  </section>;
}

/**
 * Capa do perfil competitivo: a MESMA imagem do perfil normal da pessoa/empresa (escolhida no editor de perfil) ou, sem capa, a cena
 * padrão da Arena. Vai de ponta a ponta e POR TRÁS do cabeçalho do app, igual ao início da Arena: no celular o cabeçalho fica transparente
 * com ícones brancos; ao rolar para baixo da capa ele volta a ser sólido. O botão de voltar fica sobre a imagem, logo abaixo do cabeçalho.
 */
function ProfileHero({ profile, own, viewerId, onBack, backLabel }: { profile: CompetitiveProfile; own: boolean; viewerId: string; onBack?: () => void; backLabel: string }) {
  const { currentUser } = useSessionStore();
  const { companies } = useCompanyStore();
  const record = own ? (profile.kind === "company" ? (companies as { id: string }[]).find(company => company.id === profile.id) : currentUser) : null;
  const cover = useProfileCover(viewerId, { scope: profile.kind, profileId: profile.id }, resolveProfileCover(record), { publicSource: !own });
  const [failed, setFailed] = useState("");
  const hasCover = Boolean(cover.src) && failed !== cover.src;
  const rootRef = useRef<HTMLElement>(null);
  useHeaderOverlay(rootRef, true);
  // distância do topo da tela até a base do cabeçalho: o botão de voltar e a faixa de proteção respeitam a barra de status e o cabeçalho
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || typeof window === "undefined") return;
    const mq = typeof window.matchMedia === "function" ? window.matchMedia(CINEMATIC_OVERLAY_QUERY) : null;
    const measure = () => {
      const header = document.querySelector<HTMLElement>(".nvu-native-header, .nvu-admin-header");
      const top = mq?.matches && header ? Math.round(header.getBoundingClientRect().bottom) : 0;
      root.style.setProperty("--pb-top", `${Math.max(0, top)}px`);
    };
    measure();
    window.addEventListener("resize", measure, { passive: true });
    mq?.addEventListener?.("change", measure);
    return () => { window.removeEventListener("resize", measure); mq?.removeEventListener?.("change", measure); };
  }, []);
  return <section className="arena-pbanner" ref={rootRef} data-cover={hasCover ? "own" : "scene"} data-testid="arena-profile-cover" aria-label={`Capa de ${profile.name}`}>
    <div className="arena-pbanner-media" aria-hidden="true"><CachedImage src={hasCover ? cover.src : heroScene} alt="" decoding="async" draggable={false} onError={hasCover ? () => setFailed(cover.src) : undefined} /></div>
    <div className="arena-pbanner-shade" aria-hidden="true" />
    {onBack ? <div className="arena-pbanner-top"><button type="button" className="arena-pbanner-back nvu-page-back" aria-label="Voltar" onClick={onBack}><ArrowLeft size={20} aria-hidden="true" /></button><span>{backLabel}</span></div> : null}
    <Ava name={profile.name} photoURL={profile.photoURL} uid={profile.id} size="lg" />
  </section>;
}

/**
 * Perfil competitivo (motorista ou empresa): foto, identidade, números e garagem. Só resultados HOMOLOGADOS contam; perfil estreante não mostra
 * estatística alguma. Dentro do hub (`nav`) o perfil é o da própria pessoa; na rota própria é o de quem o app abriu.
 */
export function ProfileScreen({ kind, id, nav, onHistory, onGarage, extra }: { kind: "driver" | "company"; id: string; nav?: { value: ArenaTab; onChange: (tab: ArenaTab) => void }; onHistory?: () => void; /** no perfil da própria pessoa, abre a Garagem (onde a foto de cada favorito é trocada) */ onGarage?: () => void; extra?: React.ReactNode }) {
  const navigate = useNavigate();
  const { currentUser, activeRole } = useSessionStore();
  const { activeCompanyId } = useCompanyStore();
  const { vehicles } = useOperationalStore();
  const label = useSimulatorLabel(), online = useOnline();
  const uid = String(currentUser?.id || ""), role: "admin" | "driver" = activeRole === "admin" ? "admin" : "driver";
  const [profile, setProfile] = useState<CompetitiveProfile | null>(null), [error, setError] = useState(""), [loading, setLoading] = useState(true), [reload, setReload] = useState(0), [editing, setEditing] = useState(false);
  // Garagem e ficha do veículo ficam no endereço (?pv=&pvid=): voltar (tela ou Android) devolve para a tela anterior, não para a Arena.
  const [params, setParams] = useSearchParams(), goBack = useArenaBack();
  const asked = params.get("pv"), view: "perfil" | "garagem" | "ficha" = asked === "garagem" || asked === "ficha" ? asked : "perfil", vehicleId = params.get("pvid") || "";
  const setView = (next: "perfil" | "garagem" | "ficha", pvid = "") => setParams(current => { const copy = new URLSearchParams(current); if (next === "perfil") { copy.delete("pv"); copy.delete("pvid"); } else { copy.set("pv", next); if (pvid) copy.set("pvid", pvid); else copy.delete("pvid"); } return copy; });
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  useEffect(() => {
    let alive = true; setLoading(true); setError("");
    competitionService.profile(kind, id).then(row => { if (alive) setProfile(row); }, e => { if (alive) { setProfile(null); setError(competitionErrorMessage(e, "Não foi possível carregar o perfil competitivo.")); } }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [kind, id, reload]);
  const own = (kind === "driver" && id === uid) || (kind === "company" && role === "admin" && id === activeCompanyId);
  const arena = () => goBack(() => navigate(`/${role}/competicoes`, { replace: true }));
  const back = view !== "perfil" ? () => goBack(() => setView(view === "ficha" ? "garagem" : "perfil")) : nav ? undefined : arena;
  const shell = (title: string | undefined, subtitle: string | undefined, children: React.ReactNode, backLabel = "Perfil competitivo", className?: string, hero?: React.ReactNode) => <ArenaShell title={title} subtitle={subtitle} onBack={hero ? undefined : back} backLabel={view === "perfil" ? backLabel : view === "garagem" ? "Perfil" : "Garagem"} nav={nav} className={className} hero={hero}>{!online ? <OfflineBanner /> : null}{children}</ArenaShell>;
  if (loading) return shell(undefined, undefined, <Empty title="Carregando…" />);
  if (!profile) return shell(undefined, undefined, <Empty title="Perfil indisponível"><span role="alert">{error || "Perfil não encontrado."}</span></Empty>);

  const first = profile.name.split(" ")[0] || profile.name;
  const challenge = () => navigate(`/${role}/competicoes/novo`, { state: { opponent: { kind: profile.kind, id: profile.id, name: profile.name, photoURL: profile.photoURL } } });

  if (view === "garagem") return shell(`Garagem de ${first}`, `${profile.favorites.length} ${profile.favorites.length === 1 ? "veículo favorito" : "veículos favoritos"}`, <>
    <div className="arena-sec-head"><span>Os veículos favoritos que {first} mostra aos adversários.</span><span className="arena-toggle" role="group" aria-label="Modo de exibição">
      <button type="button" data-on={layout === "grid" ? "1" : "0"} aria-label="Galeria" onClick={() => setLayout("grid")}><LayoutGrid size={17} aria-hidden="true" /></button>
      <button type="button" data-on={layout === "list" ? "1" : "0"} aria-label="Lista" onClick={() => setLayout("list")}><List size={17} aria-hidden="true" /></button></span></div>
    {profile.favorites.length ? <div className="arena-garage" data-v={layout}>{profile.favorites.map(vehicle => <GarageCard key={vehicle.vehicleId} vehicle={vehicle} viewerId={uid} layout={layout} onOpen={() => { setView("ficha", vehicle.vehicleId); }} />)}</div>
      : <Empty title="Nenhum veículo favorito">{own ? "Escolha até 3 da frota da empresa." : "Esta pessoa ainda não escolheu veículos favoritos."}</Empty>}
    {own ? <ArenaButton variant="outline" icon="none" onClick={() => setEditing(true)}>Escolher veículos favoritos</ArenaButton> : null}
    {editing ? <FavoritesSheet profile={profile} vehicles={vehicles as never[]} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); setReload(n => n + 1); }} /> : null}
  </>);

  if (view === "ficha") {
    const vehicle = profile.favorites.find(f => f.vehicleId === vehicleId);
    return shell(undefined, undefined, <FichaVehicle vehicle={vehicle} first={first} uid={uid} label={label} onProfile={() => setView("perfil")} />);
  }

  return shell(undefined, undefined, <>
    <div className="arena-id"><small>{profile.kind === "driver" ? `Motorista · ${orNotInformed(profile.companyName)}` : "Empresa"}</small><h2>{profile.name}</h2><p>{orNotInformed(profile.description)}</p></div>
    {profile.stats ? <Tiles n={4}><Tile value={profile.stats.completed} label="Disputas" /><Tile value={profile.stats.wins} label="Vitórias" /><Tile value={profile.stats.losses} label="Derrotas" /><Tile value={profile.stats.draws} label="Empates" /></Tiles>
      : <div className="arena-banner" role="status"><span>Perfil estreante: ainda não há competições homologadas. As estatísticas aparecem depois do primeiro resultado homologado.</span></div>}
    <div className="arena-sec" style={{ gap: 10 }}>
      <ArenaButton variant="outline" onClick={() => own && onGarage ? onGarage() : setView("garagem")}>{own && onGarage ? "Abrir minha garagem" : "Ver garagem"}</ArenaButton>
      {own && onHistory ? <ArenaButton variant="outline" onClick={onHistory}>Abrir histórico</ArenaButton> : null}
      {!own ? <ArenaButton variant="solid" onClick={challenge}>{profile.kind === "driver" ? "Desafiar motorista" : "Desafiar empresa"}</ArenaButton> : null}
    </div>
    {own ? extra : null}
    {profile.recent.length ? <Section title="Últimas disputas"><Rows>{profile.recent.map(item => <Row key={item.competitionId} label={`${item.title} · ${fmtDay(item.endedAtMs)}`}>{OUTCOME_LABEL[item.outcome]}</Row>)}</Rows>
      <Note>{profile.recent.map(item => `${item.title}: ${MODALITY_LABEL[item.modality]} · ${label(item.simulatorId) || "Simulador não informado"}`).slice(0, 1).join("")}</Note></Section> : null}
  </>, undefined, "arena-profile", <ProfileHero profile={profile} own={own} viewerId={uid} onBack={back} backLabel="Perfil competitivo" />);
}

function FichaVehicle({ vehicle, first, uid, label, onProfile }: { vehicle: Favorite | undefined; first: string; uid: string; label: (id: string) => string; onProfile: () => void }) {
  const available = Boolean(vehicle && vehicle.available), v = vehicle && vehicle.available ? vehicle : null;
  const photo = useVehiclePhoto(v ? v.photoOwnerId : "", v ? v.simulatorId : "", vehicle?.vehicleId || "", v ? v.name : "", uid);
  if (!v) return <Empty title="Veículo indisponível">{available ? "" : "Não faz mais parte da frota cadastrada."}</Empty>;
  return <>
    <VehicleCard name={orNotInformed(v.name)} meta={`${orNotInformed(v.companyName)} · Garagem de ${first}`} tag={label(v.simulatorId) || undefined} src={photo || null} testId="vehicle-ficha" />
    <Rows><Row label="Simulador">{label(v.simulatorId) || "Não informado"}</Row><Row label="Categoria">{VEHICLE_CATEGORY_LABEL[v.category] || "Não informada"}</Row><Row label="Pintura">{orNotInformed(v.paintCode)}</Row><Row label="Situação">{v.status === "maintenance" ? "Em manutenção" : "Disponível"}</Row></Rows>
    <ArenaButton variant="outline" onClick={onProfile}>Ver perfil de {first}</ArenaButton>
  </>;
}
export { State };
