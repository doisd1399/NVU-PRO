import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { LayoutGrid, List } from "lucide-react";
import { useOperationalStore, useSessionStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { competitionService, type CompetitiveProfile } from "../../services/competitionService";
import { MODALITY_LABEL, OUTCOME_LABEL, competitionErrorMessage, orNotInformed } from "../../lib/competitions";
import { fmtDay } from "../partnerships/shared";
import { Sheet } from "../AssistantPanels";
import { OfflineBanner, useOnline, useSimulatorLabel, useVehiclePhoto } from "./CompetitionParts";
import { ArenaButton, Ava, ArenaShell, Cover, Empty, Note, Row, Rows, Section, State, Tile, Tiles, heroScene, type ArenaTab } from "./ArenaParts";
import "../VoiceAssistantSettings.css";

type Favorite = CompetitiveProfile["favorites"][number];

/** Veículo da garagem: foto, modelo e contexto. */
function GarageCard({ vehicle, viewerId, layout, onOpen }: { vehicle: Favorite; viewerId: string; layout: "grid" | "list"; onOpen: () => void }) {
  const label = useSimulatorLabel(), available = vehicle.available;
  const photo = useVehiclePhoto(available ? vehicle.photoOwnerId : "", available ? vehicle.simulatorId : "", vehicle.vehicleId, available ? vehicle.name : "", viewerId);
  const name = available ? orNotInformed(vehicle.name) : "Veículo indisponível", meta = available ? `${label(vehicle.simulatorId) || "Simulador não informado"} · ${orNotInformed(vehicle.plate)}` : "Não faz mais parte da frota cadastrada";
  if (layout === "list") return <button type="button" className="arena-item" style={{ gridTemplateColumns: "84px minmax(0, 1fr) auto" }} onClick={onOpen} disabled={!available}>
    <span className="arena-thumb">{photo ? <img src={photo} alt={`Foto de ${name}`} loading="lazy" /> : null}</span><span className="arena-item-body"><strong>{name}</strong><small>{meta}</small></span></button>;
  return <button type="button" className="arena-vcard" onClick={onOpen} disabled={!available}><span className="arena-vcard-photo" style={{ display: "grid" }}>{photo ? <img src={photo} alt={`Foto de ${name}`} loading="lazy" /> : "Foto não informada"}</span><span className="arena-vcard-body"><strong>{name}</strong><small>{meta}</small></span></button>;
}

function FavoritesSheet({ profile, vehicles, onClose, onSaved }: { profile: CompetitiveProfile; vehicles: { id: string; companyId: string; name: string; plate?: string; status?: string }[]; onClose: () => void; onSaved: () => void }) {
  const [picked, setPicked] = useState<string[]>(profile.favorites.map(f => f.vehicleId)), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const fleet = vehicles.filter(v => v.companyId === profile.companyId && v.status !== "maintenance");
  const toggle = (id: string) => setPicked(list => list.includes(id) ? list.filter(x => x !== id) : list.length >= 3 ? list : [...list, id]);
  const save = async () => {
    setBusy(true); setError("");
    try { await competitionService.setFavorites(profile.kind, picked, profile.kind === "company" ? profile.id : undefined); toast.success("Favoritos salvos."); onSaved(); }
    catch (e) { setError(competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  return <Sheet title="Veículos em destaque" subtitle="Escolha até 3 da frota cadastrada da empresa." onClose={onClose}>
    <div className="cmp-form">
      {fleet.length ? <div className="b2p-picklist" role="group" aria-label="Veículos da frota">{fleet.map(v => <button type="button" className="b2p-pick" key={v.id} role="checkbox" aria-checked={picked.includes(v.id)} data-on={picked.includes(v.id) ? "1" : "0"} onClick={() => toggle(v.id)}>
        <span><b>{v.name}</b><small>{v.plate || "Identificação não informada"}</small></span><i className="b2p-radio" aria-hidden="true" /></button>)}</div>
        : <p className="cmp-note" data-tone="warn">Nenhum veículo da frota carregado para esta empresa. Troque para a empresa que você representa.</p>}
      <p className="cmp-note">{picked.length} de 3 selecionados.</p>
      {error ? <p className="cmp-note" data-tone="bad" role="alert">{error}</p> : null}
      <button type="button" className="b2p-btn" data-v="primary" data-block="1" disabled={busy} onClick={() => void save()}>{busy ? "Salvando…" : "Salvar destaques"}</button>
    </div>
  </Sheet>;
}

/**
 * Perfil competitivo (motorista ou empresa): foto, identidade, números e garagem. Só resultados HOMOLOGADOS contam; perfil estreante não mostra
 * estatística alguma. Dentro do hub (`nav`) o perfil é o da própria pessoa; na rota própria é o de quem o app abriu.
 */
export function ProfileScreen({ kind, id, nav, onHistory, extra }: { kind: "driver" | "company"; id: string; nav?: { value: ArenaTab; onChange: (tab: ArenaTab) => void }; onHistory?: () => void; extra?: React.ReactNode }) {
  const navigate = useNavigate();
  const { currentUser, activeRole } = useSessionStore();
  const { activeCompanyId } = useCompanyStore();
  const { vehicles } = useOperationalStore();
  const label = useSimulatorLabel(), online = useOnline();
  const uid = String(currentUser?.id || ""), role: "admin" | "driver" = activeRole === "admin" ? "admin" : "driver";
  const [profile, setProfile] = useState<CompetitiveProfile | null>(null), [error, setError] = useState(""), [loading, setLoading] = useState(true), [reload, setReload] = useState(0), [editing, setEditing] = useState(false);
  const [view, setView] = useState<"perfil" | "garagem" | "ficha">("perfil"), [layout, setLayout] = useState<"grid" | "list">("grid"), [vehicleId, setVehicleId] = useState("");
  useEffect(() => {
    let alive = true; setLoading(true); setError("");
    competitionService.profile(kind, id).then(row => { if (alive) setProfile(row); }, e => { if (alive) { setProfile(null); setError(competitionErrorMessage(e, "Não foi possível carregar o perfil competitivo.")); } }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [kind, id, reload]);
  const own = (kind === "driver" && id === uid) || (kind === "company" && role === "admin" && id === activeCompanyId);
  const arena = () => navigate(`/${role}/competicoes`);
  const back = view !== "perfil" ? () => setView(view === "ficha" ? "garagem" : "perfil") : nav ? undefined : arena;
  const shell = (title: string | undefined, subtitle: string | undefined, children: React.ReactNode, backLabel = "Perfil competitivo") => <ArenaShell title={title} subtitle={subtitle} onBack={back} backLabel={view === "perfil" ? backLabel : view === "garagem" ? "Garagem" : "Ficha do veículo"} nav={nav}>{!online ? <OfflineBanner /> : null}{children}</ArenaShell>;
  if (loading) return shell(undefined, undefined, <Empty title="Carregando…" />);
  if (!profile) return shell(undefined, undefined, <Empty title="Perfil indisponível"><span role="alert">{error || "Perfil não encontrado."}</span></Empty>);

  const first = profile.name.split(" ")[0] || profile.name;
  const challenge = () => navigate(`/${role}/competicoes/novo`, { state: { opponent: { kind: profile.kind, id: profile.id, name: profile.name, photoURL: profile.photoURL } } });

  if (view === "garagem") return shell("Em destaque", `${profile.favorites.length} ${profile.favorites.length === 1 ? "veículo publicado" : "veículos publicados"}`, <>
    <div className="arena-sec-head"><span>Favoritos são referências à frota cadastrada: o cadastro não é duplicado.</span><span className="arena-toggle" role="group" aria-label="Modo de exibição">
      <button type="button" data-on={layout === "grid" ? "1" : "0"} aria-label="Galeria" onClick={() => setLayout("grid")}><LayoutGrid size={17} aria-hidden="true" /></button>
      <button type="button" data-on={layout === "list" ? "1" : "0"} aria-label="Lista" onClick={() => setLayout("list")}><List size={17} aria-hidden="true" /></button></span></div>
    {profile.favorites.length ? <div className="arena-garage" data-v={layout}>{profile.favorites.map(vehicle => <GarageCard key={vehicle.vehicleId} vehicle={vehicle} viewerId={uid} layout={layout} onOpen={() => { setVehicleId(vehicle.vehicleId); setView("ficha"); }} />)}</div>
      : <Empty title="Nenhum veículo em destaque">{own ? "Escolha até 3 da frota da empresa." : "Esta pessoa ainda não publicou veículos."}</Empty>}
    {own ? <ArenaButton variant="outline" icon="none" onClick={() => setEditing(true)}>Escolher veículos em destaque</ArenaButton> : null}
    {editing ? <FavoritesSheet profile={profile} vehicles={vehicles as never[]} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); setReload(n => n + 1); }} /> : null}
  </>);

  if (view === "ficha") {
    const vehicle = profile.favorites.find(f => f.vehicleId === vehicleId);
    return shell(undefined, undefined, <FichaVehicle vehicle={vehicle} first={first} uid={uid} label={label} onProfile={() => setView("perfil")} />);
  }

  return shell(undefined, undefined, <>
    <div className="arena-hero"><Cover src={heroScene} ratio="2-1" /><Ava name={profile.name} photoURL={profile.photoURL} uid={profile.id} size="lg" /></div>
    <div className="arena-id"><small>{profile.kind === "driver" ? `Motorista · ${orNotInformed(profile.companyName)}` : "Empresa"}</small><h2>{profile.name}</h2><p>{orNotInformed(profile.description)}</p></div>
    {profile.stats ? <Tiles n={4}><Tile value={profile.stats.completed} label="Disputas" /><Tile value={profile.stats.wins} label="Vitórias" /><Tile value={profile.stats.losses} label="Derrotas" /><Tile value={profile.stats.draws} label="Empates" /></Tiles>
      : <div className="arena-banner" role="status"><span>Perfil estreante: ainda não há competições homologadas. As estatísticas aparecem depois do primeiro resultado homologado.</span></div>}
    <div className="arena-sec" style={{ gap: 10 }}>
      <ArenaButton variant="outline" onClick={() => setView("garagem")}>Ver garagem</ArenaButton>
      {own && onHistory ? <ArenaButton variant="outline" onClick={onHistory}>Abrir histórico</ArenaButton> : null}
      {!own ? <ArenaButton variant="solid" onClick={challenge}>{profile.kind === "driver" ? "Desafiar motorista" : "Desafiar empresa"}</ArenaButton> : null}
    </div>
    {own ? extra : null}
    {profile.recent.length ? <Section title="Últimas disputas"><Rows>{profile.recent.map(item => <Row key={item.competitionId} label={`${item.title} · ${fmtDay(item.endedAtMs)}`}>{OUTCOME_LABEL[item.outcome]}</Row>)}</Rows>
      <Note>{profile.recent.map(item => `${item.title}: ${MODALITY_LABEL[item.modality]} · ${label(item.simulatorId) || "Simulador não informado"}`).slice(0, 1).join("")}</Note></Section> : null}
  </>);
}

function FichaVehicle({ vehicle, first, uid, label, onProfile }: { vehicle: Favorite | undefined; first: string; uid: string; label: (id: string) => string; onProfile: () => void }) {
  const available = Boolean(vehicle && vehicle.available), v = vehicle && vehicle.available ? vehicle : null;
  const photo = useVehiclePhoto(v ? v.photoOwnerId : "", v ? v.simulatorId : "", vehicle?.vehicleId || "", v ? v.name : "", uid);
  if (!v) return <Empty title="Veículo indisponível">{available ? "" : "Não faz mais parte da frota cadastrada."}</Empty>;
  return <>
    <div className="arena-vcard"><div className="arena-vcard-photo" style={{ aspectRatio: "16 / 10" }}>{photo ? <img src={photo} alt={`Foto de ${v.name}`} /> : "Foto não informada"}</div></div>
    <div className="arena-id"><h2>{orNotInformed(v.name)}</h2><small>{orNotInformed(v.companyName)} · Garagem de {first}</small></div>
    <Rows><Row label="Simulador">{label(v.simulatorId) || "Não informado"}</Row><Row label="Identificação">{orNotInformed(v.plate)}</Row><Row label="Pintura">{orNotInformed(v.paintCode)}</Row><Row label="Situação">{v.status === "maintenance" ? "Em manutenção" : "Disponível"}</Row></Rows>
    <ArenaButton variant="outline" onClick={onProfile}>Ver perfil de {first}</ArenaButton>
  </>;
}
export { State };
