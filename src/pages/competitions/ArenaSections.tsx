import React, { useEffect, useMemo, useRef, useState } from "react";
import { VehicleCard } from "../../components/competitions/VehicleCard";
import { useOperationalStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { useVehiclePhoto as useOwnVehiclePhoto } from "../../hooks/useVehiclePhoto";
import { resolveVehiclePhotoSimulatorId } from "../../lib/vehiclePhotoIdentity";
import { competitionService, type CompetitiveProfile } from "../../services/competitionService";
import { ACTIVE_STATUSES, OUTCOME_LABEL, PRO_MODE_RULE, competitionErrorMessage, orNotInformed, passCounts, type Competition, type Pass, type PassOrder, formatMoneyCents } from "../../lib/competitions";
import { fmtDay } from "../../components/partnerships/shared";
import { useSimulatorLabel } from "../../components/competitions/CompetitionParts";
import { ArenaButton, CalendarItem, Cover, Empty, Note, Row, Rows, Section, State, Tile, Tiles, clockOf, hourText, sceneFor, useNow, whenText } from "../../components/competitions/ArenaParts";
import { VehicleStrip } from "../../components/competitions/LiveRoom";
import { FavoritesSheet } from "../../components/competitions/ProfileScreen";
import { CompetitionPrizesSection } from "../../components/competitions/CompetitionPrizesSection";
import { Ordinal } from "../../components/Ordinal";

export type SectionView = "garagem" | "destaques" | "transporte" | "veiculo" | "passe" | "pagamento";
export const SECTION_TITLE: Record<SectionView, { title: string; subtitle: string }> = {
  garagem: { title: "Garagem", subtitle: "Seus veículos favoritos, com foto." },
  destaques: { title: "Destaques", subtitle: "Quem está em rota e quem subiu ao pódio." },
  transporte: { title: "Transporte", subtitle: "Carga e reboque exigidos em cada prova sua." },
  veiculo: { title: "Veículo", subtitle: "O veículo permitido e o que você registrou em cada prova." },
  passe: { title: "Passe", subtitle: "1 passe vale 1 desafio, para quem cria e para quem aceita." },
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

/* ───────────────────────── Garagem: só os veículos favoritos, cada um com a sua foto ───────────────────────── */
type FavoriteVehicle = Extract<CompetitiveProfile["favorites"][number], { available: true }>;

/** Veículo favorito: cartão no formato do trabalho atual do motorista; a foto é o botão de adicionar/trocar. */
function GarageVehicle({ vehicle, uid, simulatorId, label, sync }: { vehicle: FavoriteVehicle; uid: string; simulatorId: string; label: string; sync: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const photo = useOwnVehiclePhoto(simulatorId ? { userId: uid, simulatorId, vehicleId: vehicle.vehicleId, vehicleName: vehicle.name } : null, vehicle.companyId, sync);
  return <VehicleCard testId="garage-vehicle" name={orNotInformed(vehicle.name)} meta="" tag={label || undefined} src={photo.src}
    edit={{ busy: photo.busy, canEdit: Boolean(simulatorId), pending: photo.pending, error: photo.error, inputRef: input,
      onFileSelected: async event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) await photo.save(file); }, onPick: () => input.current?.click() }} />;
}

export function GaragemView({ uid }: { uid: string }) {
  const { simulators, vehicles } = useOperationalStore();
  const { companies, allCompanies } = useCompanyStore();
  const label = useSimulatorLabel();
  const [profile, setProfile] = useState<CompetitiveProfile | null>(null), [error, setError] = useState(""), [loading, setLoading] = useState(true), [reload, setReload] = useState(0), [picking, setPicking] = useState(false);
  useEffect(() => {
    let alive = true; setLoading(true); setError("");
    competitionService.profile("driver", uid).then(row => { if (alive) setProfile(row); }, e => { if (alive) { setProfile(null); setError(competitionErrorMessage(e, "Não foi possível carregar a garagem.")); } }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [uid, reload]);
  const companyId = profile?.companyId || "";
  const company = (companies as { id: string }[]).find(item => item.id === companyId) || (allCompanies as { id: string }[]).find(item => item.id === companyId);
  const fallbackSimulator = company ? resolveVehiclePhotoSimulatorId(company, simulators as never[], allCompanies as never[]) : "";
  const mine = useMemo(() => (profile?.favorites || []).filter((f): f is FavoriteVehicle => f.available), [profile]);
  const gone = (profile?.favorites.length || 0) - mine.length;
  if (loading) return <Empty title="Carregando…" />;
  if (!profile) return <Empty title="Garagem indisponível"><span role="alert">{error || "Não foi possível carregar."}</span></Empty>;
  if (!companyId) return <Empty title="Sem empresa">Você precisa ter vínculo ativo com uma empresa para ter uma garagem.</Empty>;
  return <>
    {mine.length ? <>
      <div className="arena-sec-head"><span>{mine.length} de 3 favoritos</span><button type="button" className="arena-link" onClick={() => setPicking(true)}>Trocar favoritos</button></div>
      <Note>Sua garagem mostra só os veículos favoritos. Toque na foto para adicionar ou trocar. Cada veículo tem uma categoria (Truck, Carreta ou Ônibus): nos desafios você escolhe um veículo da Garagem e o adversário usa outro da mesma categoria.</Note>
      <div className="arena-garage" data-v="grid">{mine.map((vehicle, index) => <GarageVehicle key={vehicle.vehicleId} vehicle={vehicle} uid={uid} simulatorId={fallbackSimulator || vehicle.simulatorId} label={label(fallbackSimulator || vehicle.simulatorId)} sync={index === 0} />)}</div>
      {gone > 0 ? <Note tone="warn">{gone === 1 ? "1 favorito saiu da frota e não aparece mais." : `${gone} favoritos saíram da frota e não aparecem mais.`} Troque os favoritos para completar a garagem.</Note> : null}
      <ArenaButton variant="outline" icon="none" onClick={() => setPicking(true)}>Escolher veículos favoritos</ArenaButton>
    </> : <>
      <Empty title="Sua garagem está vazia">Escolha até 3 veículos da frota para serem seus favoritos. Eles aparecem aqui com foto, cada um com a sua categoria (Truck, Carreta ou Ônibus), e são os veículos que você usa nos desafios.</Empty>
      <ArenaButton variant="solid" icon="none" onClick={() => setPicking(true)}>Escolher veículos favoritos</ArenaButton>
    </>}
    {picking ? <FavoritesSheet profile={profile} vehicles={vehicles as never[]} onClose={() => setPicking(false)} onSaved={() => { setPicking(false); setReload(n => n + 1); }} /> : null}
  </>;
}

/* ───────────────────────── Destaques: quem está em rota e os pódios recentes ───────────────────────── */
export function DestaquesView({ events, now, onOpen }: { events: Competition[]; now: number; onOpen: (c: Competition) => void }) {
  const label = useSimulatorLabel();
  const live = events.filter(c => c.status === "live"), next = events.filter(c => c.status === "invited" && c.terms.startsAtMs > now).sort((a, b) => a.terms.startsAtMs - b.terms.startsAtMs).slice(0, 2);
  const podiums = events.filter(c => c.status === "completed" && c.result && c.result.standing.length).sort((a, b) => (b.endedAtMs || b.terms.endsAtMs) - (a.endedAtMs || a.terms.endsAtMs)).slice(0, 3);
  if (!live.length && !next.length && !podiums.length) return <Empty title="Ainda sem destaques">Os destaques aparecem quando houver evento em andamento ou o primeiro pódio homologado.</Empty>;
  return <>
    {live.length ? <Section title="Em rota agora">{live.map(c => <div className="arena-sec" key={c.id}><Cover src={sceneFor(c)} ratio="16-10" tag={clockOf(c, now).text} title={c.title} sub={`${c.participantIds.length} participantes · ${label(c.terms.simulatorId) || "Simulador não informado"}`} onClick={() => onOpen(c)} /></div>)}</Section> : null}
    {next.length ? <Section title="Próximas saídas"><div className="arena-list">{next.map(c => <CalendarItem key={c.id} ms={c.terms.startsAtMs} src={sceneFor(c)} title={c.title} meta={`${hourText(c.terms.startsAtMs)} · ${c.participantIds.length}/${c.event?.capacity ?? c.participantIds.length} inscritos`} onOpen={() => onOpen(c)} />)}</div></Section> : null}
    {podiums.length ? <Section title="Pódios recentes">{podiums.map(c => <div className="arena-card" key={c.id} data-testid="podium"><b>{c.title}</b><small className="arena-note">{fmtDay(c.endedAtMs || c.terms.endsAtMs)}</small>
      <ol className="arena-podium">{c.result!.standing.filter(entry => entry.position <= 3).slice(0, 3).map(entry => <li key={entry.id}><b><Ordinal n={entry.position} /></b><span>{entry.label}</span><em>{entry.valid} {entry.valid === 1 ? "viagem" : "viagens"}{entry.outcome === "win" ? ` · ${OUTCOME_LABEL.win}` : ""}</em></li>)}</ol>
      <ArenaButton size="sm" variant="outline" icon="none" onClick={() => onOpen(c)}>Ver resultado</ArenaButton></div>)}</Section> : null}
  </>;
}

/* ───────────────────────── Transporte e Veículo: o que cada prova pede ───────────────────────── */
export function TransporteView({ rows, onOpen }: { rows: Competition[]; onOpen: (c: Competition) => void }) {
  if (!rows.length) return <Empty title="Nenhuma prova por enquanto">Quando você tiver um desafio ou um evento aberto, o transporte combinado aparece aqui.</Empty>;
  return <>
    <Note>As viagens só contam se seguirem estas condições e forem registradas pelo Modo PRO.</Note>
    {rows.map(c => <div className="arena-card" key={c.id} data-testid="transport-card"><b>{c.title}</b>
      <Rows><Row label="Transporte">{orNotInformed(c.terms.transport.cargoType)}</Row>{c.terms.transport.trailerRule !== "any" ? <Row label="Reboque">{TRAILER_TEXT[c.terms.transport.trailerRule]}</Row> : null}{c.terms.transport.notes ? <Row label="Observações" wide>{c.terms.transport.notes}</Row> : null}<Row label="Início">{whenText(c.terms.startsAtMs)}</Row></Rows>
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
        {me ? <VehicleStrip member={me} viewerId={uid} simulatorId={c.terms.simulatorId} /> : <State tone="muted">Você ainda não participa</State>}
        <ArenaButton size="sm" variant={me && !me.vehicle && c.status === "confirmed" ? "solid" : "outline"} icon="none" onClick={() => onOpen(c)}>{me && !me.vehicle && c.status === "confirmed" ? "Confirmar veículo" : c.kind === "event" ? "Abrir evento" : "Abrir sala"}</ArenaButton></div>; })}
  </>;
}

/* ───────────────────────── Passe e Pagamento ───────────────────────── */
/** Pedido Pix SEM comprovante enviado que passou de 5 minutos some da lista: já não é o que a pessoa está fazendo (o pedido continua guardado e o passe só chega com o pagamento conferido). */
export const PIX_FRESH_MS = 5 * 60_000;
/** Pedidos que ainda importam: o Pix em conferência pela NVU (a pessoa espera o passe) e o que acabou de ser gerado. */
export const visibleOrders = (orders: PassOrder[], now: number): PassOrder[] => orders.filter(order => order.buyerDeclaredAtMs > 0 || now - order.createdAtMs < PIX_FRESH_MS);
/** Desafios e eventos em que um passe seu está reservado ou em uso: é o que o passe está fazendo agora. */
export const passesInUse = (competitions: Competition[], uid: string): Competition[] => competitions
  .filter(c => Boolean(c.passes?.[uid]) && ["invited", "confirmed", "live"].includes(c.status))
  .sort((a, b) => a.terms.startsAtMs - b.terms.startsAtMs);
export function PasseView({ passes, openOrders = [], competitions = [], uid = "", onBuy, onResume, onOpen }: { passes: Pass[]; openOrders?: PassOrder[]; competitions?: Competition[]; uid?: string; onBuy: () => void; onResume?: (order: PassOrder) => void; onOpen?: (competition: Competition) => void }) {
  const counts = passCounts(passes), now = useNow(), orders = visibleOrders(openOrders, now), inUse = passesInUse(competitions, uid).slice(0, 4);
  return <>
    <Tiles n={3} passCounts><Tile value={counts.available} label="Disponíveis" /><Tile value={counts.reserved} label="Reservados" /><Tile value={counts.used} label="Usados" /></Tiles>
    {orders.map(order => <div className="arena-passrow" key={order.id} data-testid="open-order">
      <span className="arena-passrow-t"><strong>{order.buyerDeclaredAtMs ? "Pix em conferência" : "Pix aguardando pagamento"}</strong><small>{formatMoneyCents(order.totalCents)} · {order.quantity === 1 ? "1 passe" : `${order.quantity} passes`}{order.pix ? ` · ${order.pix.reference}` : ""}</small></span>
      {onResume ? <ArenaButton variant="outline" size="sm" icon="none" onClick={() => onResume(order)}>{order.buyerDeclaredAtMs ? "Ver" : "Pagar"}</ArenaButton> : null}
    </div>)}
    {inUse.length ? <Section title="Passes em desafios">
      {inUse.map(c => <div className="arena-passrow" key={c.id} data-testid="pass-in-use">
        <span className="arena-passrow-t"><strong>{c.title}</strong><small>{c.status === "live" ? "Em uso · ao vivo" : `Reservado · começa ${whenText(c.terms.startsAtMs)}`}</small></span>
        {onOpen ? <ArenaButton variant="outline" size="sm" icon="none" onClick={() => onOpen(c)}>Abrir</ArenaButton> : null}
      </div>)}
    </Section> : null}
    <Note>O passe fica reservado ao enviar o convite ou ao aceitar e só é usado quando o desafio começa. Se o desafio não acontecer, ele volta para você.</Note>
    <ArenaButton variant="solid" icon="none" onClick={onBuy}>Obter passe</ArenaButton>
  </>;
}
export function PagamentoView({ passes, onBuy }: { passes: Pass[]; onBuy: () => void }) {
  const available = passCounts(passes).available;
  return <>
    <CompetitionPrizesSection title="Prêmios" />
    <div className="arena-passrow" data-testid="pass-row">
      <span className="arena-passrow-t"><strong>Passe de organização</strong><small>{available} {available === 1 ? "disponível" : "disponíveis"} · pague com Pix</small></span>
      <ArenaButton variant="outline" size="sm" icon="none" onClick={onBuy}>Obter passe</ArenaButton>
    </div>
  </>;
}
