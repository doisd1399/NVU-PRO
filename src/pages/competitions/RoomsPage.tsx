import { onAuthTeardown } from "../../lib/authLifecycle";
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useArenaBack } from "../../lib/arenaNav";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";
import { useSessionStore } from "../../context/AppContext";
import { competitionService, type OpenRoom } from "../../services/competitionService";
import { SCORING_LABEL, VEHICLE_CATEGORIES, VEHICLE_CATEGORY_LABEL, competitionErrorMessage, competitionPath, type VehicleCategory } from "../../lib/competitions";
import { durationText, reais } from "../../lib/competitionMoney";
import { formatGameCents, gameCurrencyOf } from "../../lib/gameCurrency";
import { fmtDateTime } from "../../components/partnerships/shared";
import { OfflineBanner, isOnlineNow, useOnline } from "../../components/competitions/CompetitionParts";
import { ArenaButton, ArenaShell, Ava, Chips, Empty, Note, Row, Rows } from "../../components/competitions/ArenaParts";
import { VehicleCover, type VehicleSlide } from "../../components/competitions/VehicleCover";
import { VehiclePicker } from "../../components/competitions/VehiclePicker";
import { useMyGarage } from "../../components/competitions/garage";
import { MoneyPayScreen } from "../../components/competitions/MoneyPay";
import { PassGateScreens, passOrderNote, usePassGate } from "../../components/competitions/PassGate";
import { useOrganization } from "./useOrganization";
import { useMoneyConfig } from "./useMoneyConfig";
import "../../components/VoiceAssistantSettings.css";

type Filter = "all" | VehicleCategory;
/** Últimas salas lidas por categoria: ao voltar à tela (ou trocar a categoria) a lista aparece na hora e é atualizada em seguida. */
const roomCache = new Map<string, OpenRoom[]>();
onAuthTeardown(() => roomCache.clear());
const REFRESH_MS = 20_000;

/** Salas abertas: desafios de duelo que procuram um adversário real. Entre com um veículo da sua Garagem da mesma categoria da sala. */
export default function RoomsPage() {
  const navigate = useNavigate(), goBack = useArenaBack(), online = useOnline();
  const { currentUser, activeRole } = useSessionStore();
  const uid = String(currentUser?.id || ""), role: "admin" | "driver" = activeRole === "admin" ? "admin" : "driver";
  const garage = useMyGarage(uid), { config: moneyConfig } = useMoneyConfig(uid), gate = usePassGate(uid, useOrganization(), true), [buying, setBuying] = useState(false);
  const [filter, setFilter] = useState<Filter>("all"), [state, setState] = useState<{ status: "loading" | "ready" | "error"; rooms: OpenRoom[]; error: string }>(() => { const hit = roomCache.get("all"); return hit ? { status: "ready", rooms: hit, error: "" } : { status: "loading", rooms: [], error: "" }; });
  const [openId, setOpenId] = useState(""), [vehicleId, setVehicleId] = useState(""), [busy, setBusy] = useState(false), [paying, setPaying] = useState<OpenRoom | null>(null);
  const back = () => goBack(() => navigate(`/${role}/competicoes?v=desafios`, { replace: true }));
  const load = useCallback(async (silent = false) => {
    if (!silent) { const hit = roomCache.get(filter); setState(previous => hit ? { status: "ready", rooms: hit, error: "" } : { ...previous, rooms: [], status: "loading", error: "" }); }
    try { const row = await competitionService.listRooms(filter === "all" ? "" : filter), rooms = Array.isArray(row.rooms) ? row.rooms : []; roomCache.set(filter, rooms); setState({ status: "ready", rooms, error: "" }); }
    catch (e) { setState(previous => ({ status: previous.rooms.length && silent ? "ready" : "error", rooms: silent ? previous.rooms : [], error: competitionErrorMessage(e) })); }
  }, [filter]);
  useEffect(() => { void load(); const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(true); }, REFRESH_MS); return () => window.clearInterval(timer); }, [load]);

  const join = async (room: OpenRoom, paymentId?: string) => {
    if (!isOnlineNow()) { toast.error("Sem conexão. Você NÃO entrou na sala."); return; }
    setBusy(true);
    try { const result = await competitionService.joinRoom(room.competitionId, vehicleId, paymentId, room.money ? undefined : gate.pass?.id); toast.success(room.money ? "Você entrou na sala. O valor ficou retido até o resultado." : "Você entrou na sala."); navigate(competitionPath(role, result.competitionId || room.competitionId), { replace: true }); }
    catch (e) { toast.error(competitionErrorMessage(e)); void load(true); } finally { setBusy(false); }
  };
  /** Capa da sala: a foto do veículo de quem abriu (servidor antigo, sem `vehicleId`: a sala segue sem capa, como antes). */
  const coverOf = (room: OpenRoom): VehicleSlide[] => room.vehicle?.vehicleId ? [{
    key: room.creator.uid, role: room.modality === "pairs" ? "Dupla desafiante" : "Desafiante", name: room.vehicle.name, side: "challenger",
    source: { userId: room.vehicle.photoOwnerId || room.creator.uid, vehicleId: room.vehicle.vehicleId, simulatorIds: [room.vehicle.simulatorId || "", room.terms.simulatorId].filter(Boolean) },
  }] : [];
  const usable = (room: OpenRoom) => garage.vehicles.filter(v => !room.terms.vehicleCategory || v.category === room.terms.vehicleCategory);

  return <ArenaShell title="Salas abertas" subtitle="Entre numa sala que procura adversário ou dupla adversária." onBack={back} backLabel="Desafios">
    {!online ? <OfflineBanner /> : null}
    <Chips<Filter> label="Categoria" value={filter} onChange={value => { setFilter(value); setOpenId(""); }} items={[{ id: "all", label: "Todas" }, ...VEHICLE_CATEGORIES.map(cat => ({ id: cat as Filter, label: VEHICLE_CATEGORY_LABEL[cat] }))]} />
    <div className="arena-btns"><ArenaButton variant="outline" icon="none" size="sm" disabled={state.status === "loading"} onClick={() => void load()}><RefreshCw size={14} aria-hidden="true" /> Atualizar</ArenaButton>
      <ArenaButton variant="solid" icon="plus" size="sm" onClick={() => navigate(`/${role}/competicoes/novo`)}>Abrir minha sala</ArenaButton></div>
    {state.status === "error" ? <Note tone="bad">{state.error || "Não foi possível carregar as salas agora."}</Note> : null}
    {state.status === "loading" && !state.rooms.length ? <Empty title="Procurando salas…" /> : null}
    {state.status === "ready" && !state.rooms.length ? <Empty title="Nenhuma sala aberta agora">Ninguém está procurando adversário {filter === "all" ? "no seu simulador" : `de ${VEHICLE_CATEGORY_LABEL[filter]}`} neste momento. Abra a sua: o primeiro motorista que entrar será seu adversário.</Empty> : null}
    {state.rooms.map(room => {
      const t = room.terms, mine = usable(room), selected = openId === room.competitionId, minutes = Math.round((t.endsAtMs - t.startsAtMs) / 60_000), cat = t.vehicleCategory;
      const duo = room.modality === "pairs", mate = duo ? room.mates?.[0] : undefined, spots = Number(room.spots) || 0;
      const cover = coverOf(room);
      return <div className="arena-card" key={room.competitionId} data-testid="room-card" data-modality={duo ? "pairs" : "duel"}>
        {cover.length ? <div className="arena-room-cover"><VehicleCover slides={cover} ratio="2-1" testId="room-card-cover" /></div> : null}
        <div className="arena-pick"><Ava name={room.creator.name} photoURL={room.creator.photoURL} uid={room.creator.uid} />{mate ? <Ava name={mate.name} photoURL={mate.photoURL} uid={mate.uid} /> : null}
          <span className="arena-pick-id"><strong>{mate ? `${room.creator.name} + ${mate.name}` : room.creator.name}</strong><small>{duo ? `Sala em dupla · ${spots} ${spots === 1 ? "vaga" : "vagas"} de adversário` : room.creator.companyName || "Empresa não informada"}</small></span><span /></div>
        <Rows>
          {cat ? <Row label="Categoria">{VEHICLE_CATEGORY_LABEL[cat]}{room.vehicle ? ` · ${room.vehicle.name}` : ""}</Row> : null}
          <Row label="Como vence">{SCORING_LABEL[t.mode].name}{t.mode === "race" && t.tripGoal ? ` · ${t.tripGoal} ${t.tripGoal === 1 ? "viagem" : "viagens"}` : ""}</Row>
          {t.minValueCents ? <Row label="Valor mínimo por viagem">{formatGameCents(t.minValueCents, gameCurrencyOf(t.simulatorId))}</Row> : null}
          {t.cargoType ? <Row label="Transporte">{t.cargoType}</Row> : null}
          <Row label="Começa">{fmtDateTime(t.startsAtMs)}</Row><Row label="Duração">{durationText(minutes)}</Row>
          {room.money ? <Row label="Valor">{reais(room.money.stakeCents)} cada</Row> : null}
        </Rows>
        {selected ? <div className="arena-field"><span>Seu veículo {cat ? `(${VEHICLE_CATEGORY_LABEL[cat]})` : ""}</span>
          <VehiclePicker title="Seu veículo" subtitle="Escolha da sua Garagem. Pode ser outro modelo que o do adversário." vehicles={mine} value={vehicleId ? [vehicleId] : []} onChange={ids => setVehicleId(ids[0] || "")} viewerId={uid} simulatorId={t.simulatorId} placeholder="Escolher da Garagem" loading={garage.status === "loading"} testId="room-vehicle" />
          {garage.status === "ready" && !mine.length ? <Note tone="warn">Você não tem {cat ? VEHICLE_CATEGORY_LABEL[cat] : "veículo"} na Garagem. Adicione em Arena › Garagem.</Note> : null}
          {!room.money && gate.ready && !gate.pass ? <Note tone="warn">{passOrderNote(gate.order) || "Para entrar você precisa de 1 passe. Obtenha o passe e volte: a sala continua aberta enquanto ninguém ocupar a vaga."}</Note> : null}
          {!room.money && gate.pass ? <Note>Entrar usa 1 passe seu (você tem {gate.available}). Ele só é consumido quando o desafio começa e volta se ele não acontecer.</Note> : null}
          <ArenaButton variant="solid" icon="check" disabled={busy || !online || (!room.money && !gate.ready) || (!(!room.money && !gate.pass) && !vehicleId) || Boolean(room.money && !moneyConfig.available)} onClick={() => room.money ? setPaying(room) : gate.pass ? void join(room) : setBuying(true)}>{busy ? "Entrando…" : room.money ? `Pagar ${reais(room.money.stakeCents)} e entrar` : gate.pass ? "Entrar na sala" : gate.order ? "Ver o pagamento do passe" : "Obter passe e entrar"}</ArenaButton></div>
          : <ArenaButton variant="solid" icon="none" onClick={() => { setOpenId(room.competitionId); setVehicleId(""); }}>Entrar</ArenaButton>}
      </div>;
    })}
    <Note>Só aparecem salas do seu simulador. Depois que a sala enche, todos confirmam presença e a disputa começa no horário combinado. Só contam viagens do Modo PRO.</Note>
    <PassGateScreens gate={gate} open={buying} resume={gate.order} onClose={() => setBuying(false)} backLabel="Voltar à sala" />
    {paying?.money ? <MoneyPayScreen uid={uid} config={moneyConfig} request={{ purpose: "stake", tierId: paying.money.tierId, amountCents: paying.money.stakeCents, label: `Sala de ${paying.creator.name}`, detail: "Fica retido até o resultado. Empate, cancelamento ou desafio que não acontece: volta para a sua carteira." }} onClose={() => setPaying(null)} onPaid={paymentId => { const room = paying; setPaying(null); void join(room, paymentId); }} /> : null}
  </ArenaShell>;
}
