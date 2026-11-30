import React, { useEffect, useMemo, useRef, useState } from "react";
import { ImagePlus, Star } from "lucide-react";
import { CachedImage } from "../../components/common/CachedImage";
import { useNaturalPhotoRatio } from "../../hooks/useNaturalPhotoRatio";
import "../../components/driver/DriverOperationCard.css";
import { useOperationalStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { useVehiclePhoto as useOwnVehiclePhoto } from "../../hooks/useVehiclePhoto";
import { resolveVehiclePhotoSimulatorId } from "../../lib/vehiclePhotoIdentity";
import { competitionService, type CompetitiveProfile } from "../../services/competitionService";
import { ACTIVE_STATUSES, OUTCOME_LABEL, PRO_MODE_RULE, competitionErrorMessage, orNotInformed, passCounts, type Competition, type Pass } from "../../lib/competitions";
import { fmtDay } from "../../components/partnerships/shared";
import { useSimulatorLabel } from "../../components/competitions/CompetitionParts";
import { ArenaButton, CalendarItem, Cover, Empty, Note, Row, Rows, Section, State, Tile, Tiles, clockOf, hourText, sceneFor, whenText } from "../../components/competitions/ArenaParts";
import { VehicleStrip } from "../../components/competitions/LiveRoom";
import { FavoritesSheet } from "../../components/competitions/ProfileScreen";
import { CompetitionPrizesSection } from "../../components/competitions/CompetitionPrizesSection";

export type SectionView = "garagem" | "destaques" | "transporte" | "veiculo" | "passe" | "pagamento";
export const SECTION_TITLE: Record<SectionView, { title: string; subtitle: string }> = {
  garagem: { title: "Garagem", subtitle: "Seus veículos, com foto. Escolha até 3 para destacar no perfil." },
  destaques: { title: "Destaques", subtitle: "Quem está na pista e quem subiu ao pódio." },
  transporte: { title: "Transporte", subtitle: "Carga e reboque exigidos em cada prova sua." },
  veiculo: { title: "Veículo", subtitle: "O veículo permitido e o que você registrou em cada prova." },
  passe: { title: "Passe", subtitle: "O passe de organização reserva o desafio e é usado quando ele começa." },
  pagamento: { title: "Pagamento", subtitle: "Prêmios, saldo e saque da carteira." },
};
const TRAILER_TEXT = { any: "Qualquer", required: "Obrigatório", none: "Não permitido" } as const;

/** Provas que interessam agora: as suas em andamento/agendadas e os eventos com inscrição aberta. */
export function relevantCompetitions(mine: Competition[], events: Competition[], uid: string, now: number): Competition[] {
  const own = mine.filter(c => ACTIVE_STATUSES.includes(c.status) && (c.members[uid] ? c.members[uid].response !== "declined" : c.invitedIds.includes(uid)));
  const ids = new Set(own.map(c => c.id));
  const open = events.filter(c => !ids.has(c.id) && c.status === "invited" && c.terms.startsAtMs > now);
  return [...own, ...open].sort((a, b) => Number(b.status === "live") - Number(a.status === "live") || a.terms.startsAtMs - b.terms.startsAtMs);
}

/* ───────────────────────── Garagem: foto de cada veículo da frota ───────────────────────── */
type FleetVehicle = { id: string; companyId: string; name: string; plate?: string; status?: string; deleted?: boolean };

/** Foto do veículo no MESMO formato do trabalho atual do motorista: a própria foto é o botão (toque para trocar), proporção natural, aviso de sincronização. */
function GarageVehicle({ vehicle, uid, simulatorId, companyId, label, favorite, sync }: { vehicle: FleetVehicle; uid: string; simulatorId: string; companyId: string; label: string; favorite: boolean; sync: boolean }) {
  const input = useRef<HTMLInputElement>(null), natural = useNaturalPhotoRatio(2.0, 2.63);
  const photo = useOwnVehiclePhoto(simulatorId ? { userId: uid, simulatorId, vehicleId: vehicle.id, vehicleName: vehicle.name } : null, companyId, sync);
  return <article className="arena-gcard" data-testid="garage-vehicle" aria-label={vehicle.name}>
    <input ref={input} type="file" accept="image/*" className="hidden" aria-label={`Foto de ${vehicle.name}`} onChange={async event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) await photo.save(file); }} />
    <button type="button" className="nvu-central-vehicle-photo nvu-driver-op-photo nvu-driver-vehicle-photo" style={natural.style} disabled={photo.busy || !simulatorId}
      aria-label={photo.src ? "Substituir foto do veículo" : "Adicionar foto do veículo"} onClick={() => input.current?.click()}>
      {photo.src ? <CachedImage src={photo.src} alt={`Foto de ${vehicle.name}`} className="h-full w-full object-cover" onLoad={natural.onLoad} />
        : <span className="nvu-driver-op-photo-empty"><ImagePlus size={20} aria-hidden="true" /> Adicionar foto do veículo</span>}
      {photo.busy && <span className="nvu-driver-op-photo-busy">Salvando…</span>}
      {favorite ? <em className="arena-gcard-star"><Star size={13} aria-hidden="true" />Em destaque</em> : null}
    </button>
    {photo.error && <p role="alert" className="nvu-driver-op-photo-note" data-tone="error">{photo.error}</p>}
    {photo.pending && !photo.busy && <p role="status" className="nvu-driver-op-photo-note">Foto salva no aparelho. Sincronização pendente; será tentada quando a conexão voltar.</p>}
    <div className="arena-gcard-body"><strong>{orNotInformed(vehicle.name)}</strong><small>{label || "Simulador não informado"} · {orNotInformed(vehicle.plate)}</small></div>
  </article>;
}

export function GaragemView({ uid }: { uid: string }) {
  const { vehicles, simulators } = useOperationalStore();
  const { companies, allCompanies } = useCompanyStore();
  const label = useSimulatorLabel();
  const [profile, setProfile] = useState<CompetitiveProfile | null>(null), [error, setError] = useState(""), [loading, setLoading] = useState(true), [reload, setReload] = useState(0), [picking, setPicking] = useState(false), [shown, setShown] = useState(6);
  useEffect(() => {
    let alive = true; setLoading(true); setError("");
    competitionService.profile("driver", uid).then(row => { if (alive) setProfile(row); }, e => { if (alive) { setProfile(null); setError(competitionErrorMessage(e, "Não foi possível carregar a garagem.")); } }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [uid, reload]);
  const companyId = profile?.companyId || "";
  const company = (companies as { id: string }[]).find(item => item.id === companyId) || (allCompanies as { id: string }[]).find(item => item.id === companyId);
  const simulatorId = company ? resolveVehiclePhotoSimulatorId(company, simulators as never[], allCompanies as never[]) : "";
  const fleet = useMemo(() => (vehicles as FleetVehicle[]).filter(v => v.companyId === companyId && v.status !== "maintenance" && !v.deleted), [vehicles, companyId]);
  const favorites = new Set((profile?.favorites || []).map(f => f.vehicleId));
  const ordered = useMemo(() => [...fleet].sort((a, b) => Number(favorites.has(b.id)) - Number(favorites.has(a.id)) || a.name.localeCompare(b.name)), [fleet, profile]); // eslint-disable-line react-hooks/exhaustive-deps
  if (loading) return <Empty title="Carregando…" />;
  if (!profile) return <Empty title="Garagem indisponível"><span role="alert">{error || "Não foi possível carregar."}</span></Empty>;
  if (!companyId) return <Empty title="Sem empresa">Você precisa ter vínculo ativo com uma empresa para ter uma garagem.</Empty>;
  return <>
    <Tiles><Tile value={fleet.length} label={fleet.length === 1 ? "Veículo na frota" : "Veículos na frota"} /><Tile value={`${favorites.size}/3`} label="Em destaque" /></Tiles>
    {!simulatorId ? <Note tone="warn">O simulador da sua empresa ainda não foi identificado; por isso não dá para guardar fotos agora.</Note> : <Note>A foto fica salva no seu perfil e aparece para os adversários quando o veículo está em destaque ou registrado numa prova.</Note>}
    {ordered.length ? <div className="arena-garage" data-v="grid">{ordered.slice(0, shown).map((vehicle, index) => <GarageVehicle key={vehicle.id} sync={index === 0} vehicle={vehicle} uid={uid} simulatorId={(profile.favorites.find(f => f.vehicleId === vehicle.id && f.available) as { simulatorId?: string } | undefined)?.simulatorId || simulatorId} companyId={companyId} label={label(simulatorId)} favorite={favorites.has(vehicle.id)} />)}</div>
      : <Empty title="Nenhum veículo na frota">Quando a frota da empresa tiver veículos disponíveis, eles aparecem aqui.</Empty>}
    {ordered.length > shown ? <ArenaButton variant="outline" icon="none" onClick={() => setShown(n => n + 6)}>Ver mais veículos ({ordered.length - shown})</ArenaButton> : null}
    <ArenaButton variant="solid" icon="none" onClick={() => setPicking(true)}>Escolher veículos em destaque</ArenaButton>
    {picking ? <FavoritesSheet profile={profile} vehicles={vehicles as never[]} onClose={() => setPicking(false)} onSaved={() => { setPicking(false); setReload(n => n + 1); }} /> : null}
  </>;
}

/* ───────────────────────── Destaques: quem está na pista e os pódios recentes ───────────────────────── */
export function DestaquesView({ events, now, onOpen }: { events: Competition[]; now: number; onOpen: (c: Competition) => void }) {
  const label = useSimulatorLabel();
  const live = events.filter(c => c.status === "live"), next = events.filter(c => c.status === "invited" && c.terms.startsAtMs > now).sort((a, b) => a.terms.startsAtMs - b.terms.startsAtMs).slice(0, 2);
  const podiums = events.filter(c => c.status === "completed" && c.result && c.result.standing.length).sort((a, b) => (b.endedAtMs || b.terms.endsAtMs) - (a.endedAtMs || a.terms.endsAtMs)).slice(0, 3);
  if (!live.length && !next.length && !podiums.length) return <Empty title="Ainda sem destaques">Os destaques aparecem quando houver evento em andamento ou o primeiro pódio homologado.</Empty>;
  return <>
    {live.length ? <Section title="Na pista agora">{live.map(c => <div className="arena-sec" key={c.id}><Cover src={sceneFor(c)} ratio="16-10" tag={clockOf(c, now).text} title={c.title} sub={`${c.participantIds.length} participantes · ${label(c.terms.simulatorId) || "Simulador não informado"}`} onClick={() => onOpen(c)} /></div>)}</Section> : null}
    {next.length ? <Section title="Próximas largadas"><div className="arena-list">{next.map(c => <CalendarItem key={c.id} ms={c.terms.startsAtMs} src={sceneFor(c)} title={c.title} meta={`${hourText(c.terms.startsAtMs)} · ${c.participantIds.length}/${c.event?.capacity ?? c.participantIds.length} inscritos`} onOpen={() => onOpen(c)} />)}</div></Section> : null}
    {podiums.length ? <Section title="Pódios recentes">{podiums.map(c => <div className="arena-card" key={c.id} data-testid="podium"><b>{c.title}</b><small className="arena-note">{fmtDay(c.endedAtMs || c.terms.endsAtMs)}</small>
      <ol className="arena-podium">{c.result!.standing.filter(entry => entry.position <= 3).slice(0, 3).map(entry => <li key={entry.id}><b>{entry.position}º</b><span>{entry.label}</span><em>{entry.valid} {entry.valid === 1 ? "viagem" : "viagens"}{entry.outcome === "win" ? ` · ${OUTCOME_LABEL.win}` : ""}</em></li>)}</ol>
      <ArenaButton size="sm" variant="outline" icon="none" onClick={() => onOpen(c)}>Ver resultado</ArenaButton></div>)}</Section> : null}
  </>;
}

/* ───────────────────────── Transporte e Veículo: o que cada prova pede ───────────────────────── */
export function TransporteView({ rows, onOpen }: { rows: Competition[]; onOpen: (c: Competition) => void }) {
  if (!rows.length) return <Empty title="Nenhuma prova por enquanto">Quando você tiver um desafio ou um evento aberto, a carga e o reboque exigidos aparecem aqui.</Empty>;
  return <>
    <Note>As viagens só contam se seguirem estas condições e forem registradas pelo Modo PRO.</Note>
    {rows.map(c => <div className="arena-card" key={c.id} data-testid="transport-card"><b>{c.title}</b>
      <Rows><Row label="Carga">{orNotInformed(c.terms.transport.cargoType)}</Row><Row label="Reboque">{TRAILER_TEXT[c.terms.transport.trailerRule]}</Row><Row label="Observações" wide>{orNotInformed(c.terms.transport.notes)}</Row><Row label="Início">{whenText(c.terms.startsAtMs)}</Row></Rows>
      <ArenaButton size="sm" variant="outline" icon="none" onClick={() => onOpen(c)}>Abrir {c.kind === "event" ? "evento" : "sala"}</ArenaButton></div>)}
  </>;
}
export function VeiculoView({ rows, uid, onOpen }: { rows: Competition[]; uid: string; onOpen: (c: Competition) => void }) {
  if (!rows.length) return <Empty title="Nenhuma prova por enquanto">Quando você tiver um desafio ou um evento aberto, o veículo permitido e o que você registrou aparecem aqui.</Empty>;
  return <>
    <Note>O veículo registrado na presença é o único cujas viagens contam. Escolha dentro da regra da prova.</Note>
    {rows.map(c => { const me = c.members[uid];
      return <div className="arena-card" key={c.id} data-testid="vehicle-card"><b>{c.title}</b>
        <Rows><Row label="Permitido">{c.terms.vehicles.mode === "models" ? c.terms.vehicles.models.join(", ") : "Qualquer da frota"}</Row><Row label="Início">{whenText(c.terms.startsAtMs)}</Row></Rows>
        {me ? <VehicleStrip member={me} viewerId={uid} /> : <State tone="muted">Você ainda não participa</State>}
        <ArenaButton size="sm" variant={me && !me.vehicle && c.status === "confirmed" ? "solid" : "outline"} icon="none" onClick={() => onOpen(c)}>{me && !me.vehicle && c.status === "confirmed" ? "Confirmar veículo" : c.kind === "event" ? "Abrir evento" : "Abrir sala"}</ArenaButton></div>; })}
  </>;
}

/* ───────────────────────── Passe e Pagamento ───────────────────────── */
export function PasseView({ passes, onBuy }: { passes: Pass[]; onBuy: () => void }) {
  const counts = passCounts(passes);
  return <>
    <Tiles n={3}><Tile value={counts.available} label="Disponíveis" /><Tile value={counts.reserved} label="Reservados" /><Tile value={counts.used} label="Usados" /></Tiles>
    <Note>O passe de organização é reservado ao enviar os convites e só é usado quando o desafio começa. Recusa, expiração ou cancelamento antes do início devolvem o passe. Convidados não pagam.</Note>
    <ArenaButton variant="solid" icon="none" onClick={onBuy}>{counts.available ? "Obter mais passes" : "Obter passe"}</ArenaButton>
  </>;
}
export function PagamentoView({ onBuy }: { onBuy: () => void }) {
  return <>
    <CompetitionPrizesSection />
    <Section title="Passes"><Note>A compra de passes remunera o serviço de organizar desafios e é identificada como teste enquanto o provedor de pagamento não estiver aprovado.</Note><ArenaButton variant="outline" icon="none" onClick={onBuy}>Comprar passes</ArenaButton></Section>
    <Note>{PRO_MODE_RULE.short}</Note>
  </>;
}
