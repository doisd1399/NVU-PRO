import React, { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useArenaBack } from "../../lib/arenaNav";
import { toast } from "sonner";
import { Check, LayoutGrid, List } from "lucide-react";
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
export function GarageCard({ vehicle, viewerId, layout, onOpen }: { vehicle: Favorite; viewerId: string; layout: "grid" | "list"; onOpen?: () => void }) {
  const label = useSimulatorLabel(), available = vehicle.available;
  const photo = useVehiclePhoto(available ? vehicle.photoOwnerId : "", available ? vehicle.simulatorId : "", vehicle.vehicleId, available ? vehicle.name : "", viewerId);
  const name = available ? orNotInformed(vehicle.name) : "Veículo indisponível", meta = available ? `${label(vehicle.simulatorId) || "Simulador não informado"} · ${orNotInformed(vehicle.plate)}` : "Não faz mais parte da frota cadastrada";
  const interactive = Boolean(onOpen);
  const wrap = (className: string, style: React.CSSProperties | undefined, children: React.ReactNode) => interactive
    ? <button type="button" className={className} style={style} onClick={onOpen} disabled={!available}>{children}</button>
    : <div className={className} style={style}>{children}</div>;
  if (layout === "list") return wrap("arena-item", { gridTemplateColumns: "84px minmax(0, 1fr) auto" }, <>
    <span className="arena-thumb">{photo ? <img src={photo} alt={`Foto de ${name}`} loading="lazy" /> : null}</span><span className="arena-item-body"><strong>{name}</strong><small>{meta}</small></span></>);
  return wrap("arena-vcard", undefined, <><span className="arena-vcard-photo" style={{ display: "grid" }}>{photo ? <img src={photo} alt={`Foto de ${name}`} loading="lazy" /> : "Foto não informada"}</span><span className="arena-vcard-body"><strong>{name}</strong><small>{meta}</small></span></>);
}

const MAX_FAVORITES = 3;
const plateText = (plate?: string): string => { const t = String(plate || "").trim(); return !t || /^[-–—\s]+$/.test(t) ? "Sem placa informada" : t; };
/** Escolha dos até 3 veículos em destaque: cada veículo é uma linha tocável com marca de seleção, contador e botão de salvar sempre visíveis. */
export function FavoritesSheet({ profile, vehicles, onClose, onSaved }: { profile: CompetitiveProfile; vehicles: { id: string; companyId: string; name: string; plate?: string; status?: string }[]; onClose: () => void; onSaved: () => void }) {
  const [picked, setPicked] = useState<string[]>(profile.favorites.filter(f => f.available).map(f => f.vehicleId)), [busy, setBusy] = useState(false), [error, setError] = useState(""), [full, setFull] = useState(false);
  const fleet = vehicles.filter(v => v.companyId === profile.companyId && v.status !== "maintenance" && !(v as { deleted?: boolean }).deleted).sort((a, b) => Number(picked.includes(b.id)) - Number(picked.includes(a.id)) || a.name.localeCompare(b.name));
  const toggle = (id: string) => {
    setError("");
    if (picked.includes(id)) { setPicked(list => list.filter(x => x !== id)); setFull(false); return; }
    if (picked.length >= MAX_FAVORITES) { setFull(true); return; }
    setPicked(list => [...list, id]);
  };
  const save = async () => {
    setBusy(true); setError("");
    try { await competitionService.setFavorites(profile.kind, picked, profile.kind === "company" ? profile.id : undefined); toast.success(picked.length ? "Veículos em destaque salvos." : "Destaques removidos."); onSaved(); }
    catch (e) { setError(competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  return <Sheet title="Veículos em destaque" subtitle="Toque para escolher até 3 da frota cadastrada da empresa." onClose={onClose}>
    <div className="arena arena-embed"><div className="arena-main arena-pickmain" style={{ gap: 12 }}>
      <div className="arena-pickhead" role="status"><b>{picked.length} de {MAX_FAVORITES}</b><span>selecionados</span><i style={{ width: `${(picked.length / MAX_FAVORITES) * 100}%` }} aria-hidden="true" /></div>
      {fleet.length ? <div className="arena-picklist" role="group" aria-label="Veículos da frota">{fleet.map(v => { const on = picked.includes(v.id), blocked = !on && picked.length >= MAX_FAVORITES;
        return <button type="button" className="arena-pickrow" key={v.id} role="checkbox" aria-checked={on} data-on={on ? "1" : "0"} data-blocked={blocked ? "1" : "0"} onClick={() => toggle(v.id)}>
          <span className="arena-pickrow-t"><strong>{v.name}</strong><small>{plateText(v.plate)}</small></span>
          <span className="arena-pickrow-box" aria-hidden="true">{on ? <Check size={18} /> : null}</span></button>; })}</div>
        : <Note tone="warn">Nenhum veículo da frota carregado para esta empresa. Troque para a empresa que você representa.</Note>}
      {full ? <Note tone="warn" >Você já escolheu 3. Toque em um veículo marcado para tirar e trocar.</Note> : null}
      {error ? <Note tone="bad">{error}</Note> : null}
      <div className="arena-pickfoot"><ArenaButton variant="solid" icon="check" disabled={busy} onClick={() => void save()}>{busy ? "Salvando…" : picked.length ? `Salvar ${picked.length} ${picked.length === 1 ? "destaque" : "destaques"}` : "Salvar sem destaques"}</ArenaButton></div>
    </div></div>
  </Sheet>;
}

/**
 * Veículos de quem foi escolhido como adversário (ou parceiro): até 3 em destaque, com a foto que a pessoa publicou.
 * É o que ela mostra no perfil competitivo; a frota inteira da empresa dela não é aberta a outras empresas.
 */
export function OpponentVehicles({ kind, id, name, viewerId }: { kind: "driver" | "company"; id: string; name: string; viewerId: string }) {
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
    {state.status === "error" ? <small className="arena-note" data-tone="warn">Não foi possível carregar os veículos agora. Você ainda pode convidar.</small> : null}
    {state.status === "ready" && !state.vehicles.length ? <small className="arena-note">{first} ainda não publicou veículos em destaque.</small> : null}
    {state.vehicles.length ? <div className="arena-garage" data-v="grid">{state.vehicles.map(vehicle => <GarageCard key={vehicle.vehicleId} vehicle={vehicle} viewerId={viewerId} layout="grid" />)}</div> : null}
  </section>;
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
  const shell = (title: string | undefined, subtitle: string | undefined, children: React.ReactNode, backLabel = "Perfil competitivo") => <ArenaShell title={title} subtitle={subtitle} onBack={back} backLabel={view === "perfil" ? backLabel : view === "garagem" ? "Garagem" : "Ficha do veículo"} nav={nav}>{!online ? <OfflineBanner /> : null}{children}</ArenaShell>;
  if (loading) return shell(undefined, undefined, <Empty title="Carregando…" />);
  if (!profile) return shell(undefined, undefined, <Empty title="Perfil indisponível"><span role="alert">{error || "Perfil não encontrado."}</span></Empty>);

  const first = profile.name.split(" ")[0] || profile.name;
  const challenge = () => navigate(`/${role}/competicoes/novo`, { state: { opponent: { kind: profile.kind, id: profile.id, name: profile.name, photoURL: profile.photoURL } } });

  if (view === "garagem") return shell("Em destaque", `${profile.favorites.length} ${profile.favorites.length === 1 ? "veículo publicado" : "veículos publicados"}`, <>
    <div className="arena-sec-head"><span>Favoritos são referências à frota cadastrada: o cadastro não é duplicado.</span><span className="arena-toggle" role="group" aria-label="Modo de exibição">
      <button type="button" data-on={layout === "grid" ? "1" : "0"} aria-label="Galeria" onClick={() => setLayout("grid")}><LayoutGrid size={17} aria-hidden="true" /></button>
      <button type="button" data-on={layout === "list" ? "1" : "0"} aria-label="Lista" onClick={() => setLayout("list")}><List size={17} aria-hidden="true" /></button></span></div>
    {profile.favorites.length ? <div className="arena-garage" data-v={layout}>{profile.favorites.map(vehicle => <GarageCard key={vehicle.vehicleId} vehicle={vehicle} viewerId={uid} layout={layout} onOpen={() => { setView("ficha", vehicle.vehicleId); }} />)}</div>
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
