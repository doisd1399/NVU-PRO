import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { Swords } from "lucide-react";
import { useOperationalStore, useSessionStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { competitionService, type CompetitiveProfile } from "../../services/competitionService";
import { MODALITY_LABEL, OUTCOME_LABEL, competitionErrorMessage, orNotInformed } from "../../lib/competitions";
import { BackLink, PageHeader, Section, fmtDay } from "../../components/partnerships/shared";
import { OfflineBanner, Person, VehicleCard, useSimulatorLabel, isOnlineNow, useOnline } from "../../components/competitions/CompetitionParts";
import { Sheet } from "../../components/AssistantPanels";
import "../../components/VoiceAssistantSettings.css";
import "../../components/competitions/Competitions.css";

/** Perfil competitivo: consulte antes de convidar. Só resultados HOMOLOGADOS contam; perfil estreante não mostra estatística alguma. */
export default function CompetitiveProfilePage() {
  const { kind: rawKind = "driver", id = "" } = useParams();
  const kind: "driver" | "company" = rawKind === "company" ? "company" : "driver";
  const navigate = useNavigate();
  const { currentUser, activeRole } = useSessionStore();
  const { activeCompanyId, companies, allCompanies } = useCompanyStore();
  const { vehicles } = useOperationalStore();
  const label = useSimulatorLabel();
  const uid = String(currentUser?.id || ""), role: "admin" | "driver" = activeRole === "admin" ? "admin" : "driver";
  const [profile, setProfile] = useState<CompetitiveProfile | null>(null), [error, setError] = useState(""), [loading, setLoading] = useState(true), [editing, setEditing] = useState(false), [reload, setReload] = useState(0);
  useEffect(() => {
    let alive = true; setLoading(true); setError("");
    competitionService.profile(kind, id).then(row => { if (alive) setProfile(row); }, e => { if (alive) { setProfile(null); setError(competitionErrorMessage(e, "Não foi possível carregar o perfil competitivo.")); } }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [kind, id, reload]);
  const own = (kind === "driver" && id === uid) || (kind === "company" && role === "admin" && id === activeCompanyId);
  const company = companies.find(item => item.id === activeCompanyId) || allCompanies.find(item => item.id === activeCompanyId);
  const back = () => navigate(`/${role}/competicoes`);
  const online = useOnline();
  const shell = (children: React.ReactNode) => <div className="nvu-central-page nvu-b2p"><div className="nvu-central-stack cmp-stack"><BackLink label="Competições" onClick={back} />
    <PageHeader title="Perfil competitivo" description="Resultados homologados e veículos favoritos." companyName={String(company?.companyName || company?.fleetName || "")} simulator="" />{!online ? <OfflineBanner /> : null}{children}</div></div>;
  if (loading) return shell(<p className="cmp-empty">Carregando…</p>);
  if (!profile) return shell(<p className="cmp-empty" role="alert">{error || "Perfil não encontrado."}</p>);

  const challenge = () => navigate(`/${role}/competicoes/novo`, { state: { opponent: { kind: profile.kind, id: profile.id, name: profile.name, photoURL: profile.photoURL } } });
  return shell(<>
    <Section title="Identidade">
      <div className="cmp-profile-head"><Person name={profile.name} photoURL={profile.photoURL} uid={profile.id} size="lg" />
        <div><h2>{profile.name}</h2><p>{profile.kind === "driver" ? `Empresa representada: ${orNotInformed(profile.companyName)}` : "Empresa"}</p></div></div>
      <dl className="cmp-facts"><div data-wide="1"><dt>Descrição</dt><dd>{orNotInformed(profile.description)}</dd></div></dl>
      {!own ? <button type="button" className="b2p-btn" data-v="primary" data-block="1" onClick={challenge}><Swords size={16} aria-hidden="true" />Desafiar</button> : null}
    </Section>
    <Section title="Competições">
      {profile.stats ? <div className="cmp-stats"><div><b>{profile.stats.completed}</b><span>Concluídas</span></div><div><b>{profile.stats.wins}</b><span>Vitórias</span></div><div><b>{profile.stats.losses}</b><span>Derrotas</span></div><div><b>{profile.stats.draws}</b><span>Empates</span></div></div>
        : <p className="cmp-debut">Perfil estreante: ainda não há competições homologadas. As estatísticas aparecem depois do primeiro resultado homologado.</p>}
      {profile.recent.length ? <div className="cmp-list" style={{ marginTop: 10 }}>{profile.recent.map(item => <div className="cmp-row" key={item.competitionId} style={{ gridTemplateAreas: '"ico head chev" "ico sub chev"' }}>
        <span className="cmp-row-ico"><Swords size={18} aria-hidden="true" /></span><span className="cmp-row-head"><strong>{item.title}</strong><span className="cmp-pill" data-tone={item.outcome === "win" ? "good" : item.outcome === "draw" ? "info" : "muted"}>{OUTCOME_LABEL[item.outcome]}</span></span>
        <span className="cmp-row-sub">{MODALITY_LABEL[item.modality]} · {label(item.simulatorId) || "Simulador não informado"} · {fmtDay(item.endedAtMs)}</span></div>)}</div> : null}
    </Section>
    <Section title="Veículos favoritos" count={profile.favorites.length} action={own ? <button type="button" className="b2p-btn" data-v="ghost" data-size="sm" onClick={() => setEditing(true)}>Editar</button> : undefined}>
      {profile.favorites.length ? <div className="cmp-vehicles">{profile.favorites.map(vehicle => <VehicleCard key={vehicle.vehicleId} vehicle={vehicle} viewerId={uid} />)}</div> : <p className="cmp-debut">Nenhum veículo favorito destacado ({own ? "escolha até 3 da frota da empresa" : "não informado"}).</p>}
      <p className="cmp-note">Favoritos são referências a veículos da frota cadastrada: o cadastro não é duplicado.</p>
    </Section>
    {editing ? <FavoritesSheet profile={profile} vehicles={vehicles as never[]} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); setReload(n => n + 1); }} /> : null}
  </>);
}

function FavoritesSheet({ profile, vehicles, onClose, onSaved }: { profile: CompetitiveProfile; vehicles: { id: string; companyId: string; name: string; plate?: string; status?: string }[]; onClose: () => void; onSaved: () => void }) {
  const [picked, setPicked] = useState<string[]>(profile.favorites.map(f => f.vehicleId)), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const companyId = profile.companyId, fleet = vehicles.filter(v => v.companyId === companyId && v.status !== "maintenance");
  const toggle = (id: string) => setPicked(list => list.includes(id) ? list.filter(x => x !== id) : list.length >= 3 ? list : [...list, id]);
  const save = async () => {
    setBusy(true); setError("");
    try { await competitionService.setFavorites(profile.kind, picked, profile.kind === "company" ? profile.id : undefined); toast.success("Favoritos salvos."); onSaved(); }
    catch (e) { setError(competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  return <Sheet title="Veículos favoritos" subtitle="Escolha até 3 da frota cadastrada da empresa." onClose={onClose}>
    <div className="cmp-form">
      {fleet.length ? <div className="b2p-picklist" role="group" aria-label="Veículos da frota">{fleet.map(v => <button type="button" className="b2p-pick" key={v.id} role="checkbox" aria-checked={picked.includes(v.id)} data-on={picked.includes(v.id) ? "1" : "0"} onClick={() => toggle(v.id)}>
        <span><b>{v.name}</b><small>{v.plate || "Identificação não informada"}</small></span><i className="b2p-radio" aria-hidden="true" /></button>)}</div>
        : <p className="cmp-note" data-tone="warn">Nenhum veículo da frota carregado para esta empresa. Troque para a empresa que você representa.</p>}
      <p className="cmp-note">{picked.length} de 3 selecionados.</p>
      {error ? <p className="cmp-note" data-tone="bad" role="alert">{error}</p> : null}
      <button type="button" className="b2p-btn" data-v="primary" data-block="1" disabled={busy} onClick={() => void save()}>{busy ? "Salvando…" : "Salvar favoritos"}</button>
    </div>
  </Sheet>;
}
