import React, { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useArenaBack } from "../../lib/arenaNav";
import { toast } from "sonner";
import { ChevronLeft, RefreshCw } from "lucide-react";
import { useOperationalStore, useSessionStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { competitionService } from "../../services/competitionService";
import {
  MODALITY_LABEL, OUTCOME_LABEL, PRO_MODE_RULE, SCORING_LABEL, STATUS_LABEL, VEHICLE_CATEGORY_LABEL, centsToMoneyInput, conditionLines, minValueFromInput, hasGoal, type ScoringMode, competitionErrorMessage, formatMoneyCents, inviteDeadlineMs, normalizeProgress, standingOf, viewerOf,
  type Competition, type Member, type Progress, type VehicleCategory,
} from "../../lib/competitions";
import { fmtDateTime } from "../../components/partnerships/shared";
import { formatGameCents, gameCurrencyOf, gameCurrencySymbol } from "../../lib/gameCurrency";
import { ValueMinField } from "../../components/competitions/ValueMinField";
import { parseMoneyToCents } from "../../lib/partnerships";
import { Conditions, OfflineBanner, useSimulatorLabel, isOnlineNow, useOnline } from "../../components/competitions/CompetitionParts";
import { Sheet } from "../../components/AssistantPanels";
import { ArenaButton, ArenaShell, Ava, Cover, Empty, Note, Percurso, PosterHero, Row, Rows, Section, State, Tile, Tiles, clockOf, sceneFor, sidesOf, stageSlots, useNow, whenText } from "../../components/competitions/ArenaParts";
import { LiveBoard, LiveClock } from "../../components/competitions/LiveRoom";
import { brtToMs, msToBrtInput } from "../../components/competitions/CompetitionSheets";
import { DateTimeField } from "../../components/competitions/DateTimeField";
import { PickerField, raceGoalOptions } from "../../components/competitions/PickerField";
import { VehiclePicker, vehicleRuleReason, type FleetVehicle } from "../../components/competitions/VehiclePicker";
import { useMyGarage } from "../../components/competitions/garage";
import { OpponentVehicles } from "../../components/competitions/ProfileScreen";
import { MoneyPayScreen } from "../../components/competitions/MoneyPay";
import { PassGateScreens, passOrderNote, usePassGate } from "../../components/competitions/PassGate";
import { ChallengeMoneySummary, MoneyResult, PotPanel } from "../../components/competitions/MoneyParts";
import { reais, type RematchState } from "../../lib/competitionMoney";
import { useMoneyConfig } from "./useMoneyConfig";
import { useOrganization } from "./useOrganization";
import { VehicleHero, challengeSlides } from "../../components/competitions/VehicleCover";
import { RotaChevrons, RotaMap, RotaClock, RotaDefs, RotaHead, RotaIcon, RotaTile, RotaRoad, RotaVersus, RotaWin, RotaX, categoryIcon, type RotaIconName } from "../../components/competitions/RotaParts";
import "../../components/VoiceAssistantSettings.css";

const RESPONSE_TEXT: Record<Member["response"], string> = { accepted: "Aceitou", pending: "Aguardando resposta", declined: "Recusou" };
const stateText = (c: Competition, joined: boolean): string => {
  if (c.open && c.status === "invited") return "Procurando adversário";
  if (c.kind !== "event") return STATUS_LABEL[c.status].text;
  const full = Boolean(c.event && c.participantIds.length >= c.event.capacity);
  if (c.status === "invited") return joined ? "Você está dentro" : full ? "Vagas completas" : "Inscrições abertas";
  if (c.money && c.status === "confirmed") return joined ? "Evento confirmado · você está dentro" : full ? "Vagas completas" : "Evento confirmado · inscrições abertas";
  return STATUS_LABEL[c.status].text;
};

/** "Como vencer": a regra do modo, em uma frase. */
const WIN_TEXT: Record<ScoringMode, string> = {
  trips: "Vence quem concluir o maior número de viagens válidas durante o período da competição.",
  race: SCORING_LABEL.race.rule,
  revenue: SCORING_LABEL.revenue.rule,
};
/** "09 de dez, 16:15" → { day: "09 de dez", hour: "16:15" } (o dia e a hora em linhas separadas na faixa de horário). */
const dayHour = (ms: number) => { const text = fmtDateTime(ms), cut = text.lastIndexOf(", "); return cut > 0 ? { day: text.slice(0, cut), hour: text.slice(cut + 2) } : { day: "", hour: text }; };

/** Confirmação da vaga em evento: quem está entrando, o que isso custa e a leitura do regulamento. */
function ConfirmJoinSheet({ comp, name, photoURL, uid, onClose, onConfirm, busy }: { comp: Competition; name: string; photoURL: string; uid: string; onClose: () => void; onConfirm: () => void; busy: boolean }) {
  const [agree, setAgree] = useState(false), label = useSimulatorLabel(), sponsored = comp.event?.mode === "sponsored", pot = comp.money?.kind === "event" ? comp.money : null;
  return <Sheet className="rt-sheet" title="Confirme sua vaga" subtitle="Revise antes de entrar no evento." onClose={onClose}>
    <div className="arena arena-embed"><div className="arena-main" style={{ gap: 14 }}>
      <div className="arena-pick"><Ava name={name} photoURL={photoURL} uid={uid} /><span className="arena-pick-id"><strong>{name}</strong><small>Individual · {label(comp.terms.simulatorId) || "Simulador não informado"}</small></span><span /></div>
      <Rows><Row label="Evento">{comp.title}</Row><Row label="Começa">{whenText(comp.terms.startsAtMs)}</Row><Row label="Participação">{pot ? `Inscrição de ${reais(pot.entryCents)}` : sponsored ? "Gratuita" : "1 passe reservado"}</Row></Rows>
      <Note>{pot ? `A inscrição de ${reais(pot.entryCents)} fica retida até o resultado e não usa passe. Se o evento não chegar a ${pot.minParticipants} inscritos, ou você sair antes do início, o valor volta inteiro para a sua carteira.` : sponsored ? "Evento gratuito patrocinado: participar não exige passe." : "Seu passe fica reservado e só é utilizado quando o evento começa. Se o evento não acontecer, o passe volta."}</Note>
      <label className="arena-check"><input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} /><span>Li o regulamento e confirmo minha disponibilidade no horário.</span></label>
      <ArenaButton variant="solid" icon="check" disabled={busy || !agree} onClick={onConfirm}>{busy ? "Inscrevendo…" : pot ? `Pagar ${reais(pot.entryCents)} e se inscrever` : "Confirmar inscrição"}</ArenaButton>
    </div></div>
  </Sheet>;
}

/** Página da competição: a prova, quem participa, o percurso e o resultado. As ações só aparecem para quem pode; o servidor confere tudo de novo. */
export default function CompetitionDetailPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { currentUser, activeRole } = useSessionStore();
  const { activeCompanyId } = useCompanyStore();
  const { vehicles } = useOperationalStore();
  const label = useSimulatorLabel();
  const uid = String(currentUser?.id || ""), role: "admin" | "driver" = activeRole === "admin" ? "admin" : "driver", organization = useOrganization();
  const [comp, setComp] = useState<Competition | null | undefined>(undefined), [progress, setProgress] = useState<Progress>(normalizeProgress(undefined)), [error, setError] = useState(false);
  const [busy, setBusy] = useState(false), [sheet, setSheet] = useState<"" | "propose" | "contest" | "join">(""), [vehicleId, setVehicleId] = useState(""), [rules, setRules] = useState(false), [payFor, setPayFor] = useState<"" | "accept" | "join">("");
  const { config: moneyConfig } = useMoneyConfig(uid), garage = useMyGarage(uid);
  const now = useNow();
  // Quem ACEITA um desafio sem valor também usa um passe (1.0.678): a página sabe se o passe é necessário antes de qualquer retorno antecipado.
  const passNeeded = Boolean(comp && comp.kind === "challenge" && comp.modality !== "companies" && !comp.money && comp.members?.[uid]?.response === "pending");
  const gate = usePassGate(uid, organization, passNeeded), [buying, setBuying] = useState(false);
  useEffect(() => {
    if (!id) return;
    const stops = [
      competitionService.subscribeCompetition(id, { onData: row => { setComp(row); setError(false); }, onError: () => { setComp(current => current ?? null); setError(true); } }),
      competitionService.subscribeProgress(id, { onData: row => setProgress(row), onError: () => undefined }),
    ];
    return () => stops.forEach(stop => stop());
  }, [id]);
  // o veículo já escolhido ao criar/aceitar vem marcado na presença
  useEffect(() => { const chosen = comp?.members?.[uid]?.preferredVehicle?.vehicleId; if (chosen) setVehicleId(current => current || chosen); }, [comp, uid]);
  const online = useOnline();
  const goBack = useArenaBack(), back = () => goBack(() => navigate(`/${role}/competicoes`, { replace: true }));
  const act = async (work: () => Promise<unknown>, success: string) => {
    if (!isOnlineNow()) { toast.error("Sem conexão. A ação NÃO foi enviada: tente de novo quando estiver online."); return; }
    setBusy(true);
    try { await work(); toast.success(success); } catch (e) { toast.error(competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  const managed = role === "admin" && activeCompanyId ? [activeCompanyId] : [];
  // Desafio: a foto do veículo vai de ponta a ponta por trás do cabeçalho; o voltar é a linha "‹ Desafio · Simulador" logo acima do título
  // (sem barra separada nem botão sobre a imagem). Evento e telas sem foto: a barra de voltar de sempre.
  // Tema "Rota NVU" (1.0.671): grafite neutro, placas chanfradas, ícones próprios, mapa de rota, confronto com miras e a estrada do horário (veja RotaParts).
  const shell = (children: React.ReactNode, backLabel = "Competição", hero?: React.ReactNode) => <ArenaShell className="arena-sala" onBack={hero ? undefined : back} backLabel={backLabel} hero={hero}>{children}</ArenaShell>;
  if (comp === undefined) return shell(<Empty title="Carregando…" />);
  if (!comp) return shell(<Empty title="Não encontrada">{error ? "Esta competição não está disponível para você." : "Competição não encontrada."}</Empty>);

  const view = viewerOf(comp, uid, managed, now), me = view.member;
  const standing = comp.result ? comp.result.standing : standingOf(comp, progress.members);
  const scoring = ["live", "preliminary", "review", "completed"].includes(comp.status);
  // Evento oficial é público: qualquer pessoa acompanha. Desafio: só quem participa (e a organização).
  const showProgress = scoring && (Boolean(me) || organization || comp.kind === "event");
  // Desafio com categoria: só veículos da Garagem dessa categoria (modelos podem ser diferentes). Sem categoria (desafios antigos e empresas): frota da empresa.
  const category = comp.terms.vehicleCategory, byGarage = Boolean(category) && comp.modality !== "companies";
  const fleetVehicles: FleetVehicle[] = me ? (vehicles as { id: string; companyId: string; name: string; status?: string; deleted?: boolean }[]).filter(v => v.companyId === me.companyId && v.status !== "maintenance" && !v.deleted).sort((a, b) => a.name.localeCompare(b.name)) : [];
  const myVehicles: FleetVehicle[] = byGarage ? garage.vehicles.filter(v => v.category === category) : fleetVehicles;
  // quem chamou para o desafio: o convidado vê quem é, as condições e os veículos que essa pessoa mostra no perfil
  const creator = comp.members[comp.createdBy], creatorProfile = creator && creator.uid !== uid ? (comp.modality === "companies" ? { kind: "company" as const, id: creator.companyId, name: creator.companyName || creator.name } : { kind: "driver" as const, id: creator.uid, name: creator.name }) : null;
  const event = comp.event, isEvent = comp.kind === "event";
  const joined = Boolean(me), full = Boolean(event && comp.participantIds.length >= event.capacity), preStart = comp.status === "invited" || comp.status === "confirmed";
  const canJoin = isEvent && (comp.status === "invited" || (Boolean(comp.money) && comp.status === "confirmed")) && !joined && !full && now < comp.terms.startsAtMs;
  const money = comp.money, stakeMoney = money?.kind === "challenge" ? money : null, potMoney = money?.kind === "event" ? money : null, myPosition = standing.find(entry => entry.id === uid)?.position;
  const result = comp.result, contestOpen = Boolean(result && now < result.contestUntilMs), clock = clockOf(comp, now);
  const mode = comp.terms.mode, gameMoney = (cents: number) => formatGameCents(cents, gameCurrencyOf(comp.terms.simulatorId));
  const sides = sidesOf(comp, uid), validOf = (members: Member[]) => members.reduce((total, member) => total + (progress.members[member.uid]?.valid ?? 0), 0);
  const scoreOf = (members: Member[]) => mode === "revenue" ? gameMoney(members.reduce((total, member) => total + (progress.members[member.uid]?.valueCents ?? 0), 0)) : String(validOf(members));
  const goal = comp.terms.tripGoal, withGoal = hasGoal(comp.terms), mine = progress.members[uid], members = Object.values(comp.members);
  const winner = standing.find(entry => entry.outcome === "win");
  const needsAction = view.canRespond || view.managerAuthCompanyIds.length > 0 || view.canConfirmPresence || canJoin || Boolean(comp.proposal && view.needsProposalAnswer);
  const profile = (m: Member) => navigate(`/${role}/competicoes/perfil/driver/${encodeURIComponent(m.uid)}`);
  // Revanche: repete o desafio concluído com as mesmas pessoas, o mesmo nível e as mesmas condições (o pagamento é sempre novo).
  const rematch: RematchState | null = comp.kind === "challenge" && comp.status === "completed" && me && (comp.modality === "duel" || comp.modality === "pairs") ? (() => {
    const asTarget = (m: Member) => ({ kind: "driver" as const, id: m.uid, name: m.name, photoURL: m.photoURL });
    const mates = comp.modality === "pairs" ? members.filter(m => m.uid !== uid && m.team === me.team) : [], foes = members.filter(m => m.uid !== uid && !mates.includes(m));
    return { modality: comp.modality, opponents: foes.map(asTarget), partner: mates[0] ? asTarget(mates[0]) : null, tierId: stakeMoney?.tierId || "", scoring: comp.terms.mode === "race" ? "race" as const : "trips" as const, goal: comp.terms.tripGoal || 5, minValueCents: comp.terms.minValueCents };
  })() : null;

  // Sala aberta: o título guardado termina com "· procurando adversário", que já é o estado ao lado (não repete). A data fica só em "A prova".
  const roomTitle = comp.open && comp.status === "invited" ? comp.title.replace(/\s*\u00b7\s*procurando.*$/i, "") || comp.title : comp.title;
  const coverSub = label(comp.terms.simulatorId) ? `Simulador ${label(comp.terms.simulatorId)}` : "Simulador não informado";
  const pillText = stateText(comp, joined);
  // "Começa em x min" fica ao lado do estado; ao vivo o tempo está no relógio da prova, e estados sem tempo não se repetem
  const sideClock = clock.tone === "live" || clock.text === pillText ? "" : clock.text;
  const startWaiting = preStart && comp.terms.startsAtMs <= now;
  const transportText = comp.terms.transport.cargoType.trim();
  const startAt = dayHour(comp.terms.startsAtMs), endAt = dayHour(comp.terms.endsAtMs);
  const minValue = comp.terms.minValueCents, capValue = comp.terms.valueCapCents;
  // só a ação de cancelar (sala aberta / quem criou): o botão fica logo abaixo do confronto, sem o título "Sua vez"
  const onlyCancel = !isEvent && !needsAction && !(view.canPropose && !view.canRespond && !comp.open);
  const hideTerms = !isEvent && view.canRespond; // o convidado já lê as condições no cartão do convite
  const validationRules: { icon: RotaIconName; title: string; text: string }[] = [
    { icon: "shield", title: "Confirmação NVU", text: "Valem as viagens registradas pelo Modo PRO e confirmadas pela NVU dentro do período, com o veículo registrado." },
    ...(minValue || capValue ? [{ icon: "coin" as const, title: "Valor por viagem", text: [minValue ? `Viagem abaixo de ${gameMoney(minValue)} não conta.` : "", capValue ? `Viagem acima de ${gameMoney(capValue)} não conta.` : ""].filter(Boolean).join(" ") }] : []),
    { icon: "scale", title: "Critério de empate", text: "Empates são registrados como empate." },
  ];
  return shell(<>
    <RotaDefs />
    {!online ? <OfflineBanner /> : null}
    {isEvent && event?.posterUrl ? <PosterHero src={event.posterUrl} title={comp.title} sub={`${whenText(comp.terms.startsAtMs)} · ${label(comp.terms.simulatorId) || "Simulador não informado"}`} />
      : isEvent ? <Cover src={sceneFor(comp)} ratio="16-10" title={comp.title} sub={`${whenText(comp.terms.startsAtMs)} · ${label(comp.terms.simulatorId) || "Simulador não informado"}`} below />
      : <div className="arena-cover-cap arena-dhead" data-testid="room-cover-cap"><RotaMap />
        <button type="button" className="arena-dback" aria-label="Voltar" onClick={back}><ChevronLeft className="nvu-page-back" size={17} strokeWidth={2.4} aria-hidden="true" /><span>Desafio</span><i aria-hidden="true">·</i><span className="arena-dback-sub">{coverSub}</span></button>
        <strong>{roomTitle}</strong></div>}
    <div className="arena-sec" style={{ gap: 8 }}>
      <div className="arena-statusline"><State tone={comp.status === "completed" ? "good" : undefined}>{pillText}</State>{sideClock ? <RotaClock text={sideClock} /> : null}</div>
      {comp.closedReason ? <Note tone="warn">{comp.status === "expired" ? "Os aceites não foram concluídos a tempo." : comp.closedReason === "presence_missing" ? "Nem todos confirmaram presença a tempo." : comp.status === "declined" ? "Um participante recusou." : "Esta competição foi cancelada."} {comp.money ? "O valor pago voltou para a carteira de cada participante." : "Os passes reservados foram liberados."}</Note> : null}
    </div>
    {!isEvent ? <RotaVersus {...stageSlots(comp, uid)} score={showProgress && scoring ? `${scoreOf(sides.left)} × ${scoreOf(sides.right)}` : undefined} caption={showProgress && scoring ? (mode === "revenue" ? "faturamento" : "viagens válidas") : MODALITY_LABEL[comp.modality]} /> : null}


    {comp.proposal ? <div className="arena-card" data-tone="state" role="status"><b>Proposta de alteração</b>
      <span className="arena-note">{comp.proposal.aspects.join(", ")} (versão {comp.proposal.version}). {fmtDateTime(comp.proposal.terms.startsAtMs)} → {fmtDateTime(comp.proposal.terms.endsAtMs)}. Nada muda até todos aceitarem.</span>
      {view.needsProposalAnswer ? <div className="arena-btns"><ArenaButton variant="solid" icon="check" disabled={busy} onClick={() => void act(() => competitionService.respondProposal(comp.id, "accept"), "Resposta enviada.")}>Aceitar proposta</ArenaButton><ArenaButton variant="outline" icon="none" disabled={busy} onClick={() => void act(() => competitionService.respondProposal(comp.id, "decline"), "Proposta recusada.")}>Recusar proposta</ArenaButton></div> : null}</div> : null}

    {potMoney ? <Section title="Pote e premiação"><PotPanel money={potMoney} count={comp.participantIds.length} me={result ? myPosition : undefined} /></Section> : null}

    {needsAction || view.canPropose || view.canCancel || (isEvent && (joined && preStart || organization && (preStart || comp.status === "draft"))) ? <SuaVez plain={onlyCancel}>
      {view.canRespond ? <div className="arena-card" data-testid="invite-conditions"><b>Condições do convite</b>{creator && creator.uid !== uid ? <span className="arena-invite-from" data-testid="invite-from"><Ava name={creator.name} photoURL={creator.photoURL} uid={creator.uid} size="sm" /><span><b>{creator.name}</b> chamou você para este desafio{creator.companyName ? ` · ${creator.companyName}` : ""}.</span></span> : null}{stakeMoney ? <ChallengeMoneySummary money={stakeMoney} participants={Math.max(2, Object.keys(comp.members).length)} /> : null}<Conditions c={comp} />{creatorProfile ? <OpponentVehicles kind={creatorProfile.kind} id={creatorProfile.id} name={creatorProfile.name} viewerId={uid} forInvite={false} /> : null}<Note tone="warn">Responda até {fmtDateTime(inviteDeadlineMs(comp))}. Sem resposta, o convite expira e {stakeMoney ? "o valor pago por quem convidou volta" : "o passe de quem convidou volta"}.</Note>{stakeMoney && !moneyConfig.available ? <Note tone="warn">O dinheiro nas disputas ainda não está liberado para você. Você pode recusar, ou aguardar a liberação.</Note> : null}</div> : null}
      {view.canRespond && byGarage ? <div className="arena-field"><span>Seu veículo ({VEHICLE_CATEGORY_LABEL[category as VehicleCategory]})</span>
        <VehiclePicker title="Seu veículo" subtitle={`Este desafio é de ${VEHICLE_CATEGORY_LABEL[category as VehicleCategory]}. Escolha um veículo dessa categoria da sua Garagem: pode ser outro modelo.`} vehicles={myVehicles} value={vehicleId ? [vehicleId] : []} onChange={ids => setVehicleId(ids[0] || "")} viewerId={uid} simulatorId={comp.terms.simulatorId} placeholder="Escolher da Garagem" loading={garage.status === "loading"} testId="garage-picker" />
        {garage.status === "ready" && !myVehicles.length ? <Note tone="warn">Você não tem {VEHICLE_CATEGORY_LABEL[category as VehicleCategory]} na Garagem. Adicione em Arena › Garagem para aceitar.</Note> : null}</div> : null}
      {view.canRespond && passNeeded && gate.ready ? (gate.pass ? <Note>Aceitar usa 1 passe seu (você tem {gate.available}). Ele só é consumido quando o desafio começa e volta se o desafio não acontecer.</Note>
        : <Note tone="warn">{passOrderNote(gate.order) || "Para aceitar você precisa de 1 passe. Obtenha o passe e volte: este convite continua esperando por você."}</Note>) : null}
      {view.canRespond ? <div className="arena-btns"><ArenaButton variant="solid" icon="check" disabled={busy || (passNeeded && !gate.ready) || (!(passNeeded && !gate.pass) && byGarage && !vehicleId) || Boolean(stakeMoney && !moneyConfig.available)} onClick={() => stakeMoney ? setPayFor("accept") : passNeeded && !gate.pass ? setBuying(true) : void act(() => byGarage ? competitionService.respond(comp.id, "accept", undefined, vehicleId, gate.pass?.id) : competitionService.respond(comp.id, "accept", undefined, undefined, gate.pass?.id), "Convite aceito.")}>{stakeMoney ? `Pagar ${reais(stakeMoney.stakeCents)} e aceitar` : passNeeded && !gate.pass ? (gate.order ? "Ver o pagamento do passe" : "Obter passe e aceitar") : "Aceitar"}</ArenaButton><ArenaButton variant="outline" icon="none" disabled={busy} onClick={() => void act(() => competitionService.respond(comp.id, "decline"), "Convite recusado.")}>Recusar</ArenaButton></div> : null}
      {view.managerAuthCompanyIds.map(companyId => <div className="arena-card" key={companyId}><span className="arena-note">Autorize ou recuse a representação da sua empresa neste confronto.</span>
        <div className="arena-btns"><ArenaButton variant="solid" icon="check" disabled={busy} onClick={() => void act(() => competitionService.authorize(comp.id, companyId, "authorize"), "Representação autorizada.")}>Autorizar</ArenaButton>
          <ArenaButton variant="outline" icon="none" disabled={busy} onClick={() => void act(() => competitionService.authorize(comp.id, companyId, "deny"), "Representação recusada.")}>Recusar</ArenaButton></div></div>)}
      {view.canConfirmPresence ? <div className="arena-card">
        <Note><b>Confirme sua presença</b> e escolha o veículo da {byGarage ? "Garagem" : "frota"}. Ele fica registrado na competição: só viagens com ele contam.</Note>
        {view.presenceDone ? <Note>Presença confirmada com {me?.vehicle?.name}. Você pode trocar o veículo até o início.</Note> : null}
        <div className="arena-field"><span>Seu veículo</span>
          <VehiclePicker title="Escolha seu veículo" subtitle={byGarage ? `Veículos de ${VEHICLE_CATEGORY_LABEL[category as VehicleCategory]} da sua Garagem. Pode ser outro modelo que o do adversário.` : comp.terms.vehicles.mode === "models" ? `Neste desafio valem só: ${comp.terms.vehicles.models.join(", ")}.` : "Qualquer veículo da frota da sua empresa vale neste desafio."} vehicles={myVehicles} value={vehicleId ? [vehicleId] : []} onChange={ids => setVehicleId(ids[0] || "")}
            viewerId={uid} simulatorId={comp.terms.simulatorId} blocked={vehicle => byGarage ? null : vehicleRuleReason(comp.terms.vehicles, vehicle)} placeholder="Escolher veículo" loading={byGarage && garage.status === "loading"} testId="vehicle-picker" />
          {comp.terms.vehicles.mode === "models" ? <Note>Veículos permitidos: {comp.terms.vehicles.models.join(", ")}.</Note> : null}</div>
        {!myVehicles.length && !(byGarage && garage.status === "loading") ? <Note tone="warn">{byGarage ? `Você não tem ${VEHICLE_CATEGORY_LABEL[category as VehicleCategory]} na Garagem. Adicione em Arena › Garagem.` : "Nenhum veículo disponível na frota carregada. Troque para a empresa que você representa e tente de novo."}</Note> : null}
        <ArenaButton variant="solid" icon="check" disabled={busy || !vehicleId} onClick={() => void act(() => competitionService.confirmPresence(comp.id, vehicleId), "Presença confirmada.")}>Confirmar presença</ArenaButton></div> : null}
      {canJoin ? <ArenaButton variant="solid" disabled={busy} onClick={() => setSheet("join")}>{`Inscrever-se (${comp.participantIds.length}/${event?.capacity})`}</ArenaButton> : null}
      {isEvent && !joined && full && comp.status === "invited" ? <Note>Todas as vagas foram preenchidas.</Note> : null}
      <div className="arena-btns">
        {view.canPropose && !view.canRespond && !comp.open ? <ArenaButton variant="outline" icon="none" disabled={busy} onClick={() => setSheet("propose")}>Propor alteração (horário, condições)</ArenaButton> : null}
        {view.canRespond ? <ArenaButton variant="outline" icon="none" disabled={busy} onClick={() => setSheet("propose")}>Propor remarcação</ArenaButton> : null}
        {isEvent && joined && preStart ? <ArenaButton variant="outline" icon="none" disabled={busy} onClick={() => void act(() => competitionService.leave(comp.id), potMoney ? "Você saiu do evento. A inscrição voltou para a sua carteira." : "Você saiu do evento.")}>Sair do evento</ArenaButton> : null}
        {(view.canCancel || (isEvent && organization && (preStart || comp.status === "draft"))) ? <ArenaButton variant="outline" icon="none" disabled={busy} onClick={() => void act(() => isEvent ? competitionService.cancelEvent(comp.id) : competitionService.cancel(comp.id), money ? "Cancelado. Os valores pagos voltaram para as carteiras." : "Cancelado. Os passes foram liberados.")}><RotaX />Cancelar {isEvent ? "evento" : "desafio"}</ArenaButton> : null}
        {isEvent && organization && comp.status === "draft" ? <ArenaButton variant="solid" icon="none" disabled={busy} onClick={() => void act(() => competitionService.publishEvent(comp.id), "Evento publicado.")}>Publicar evento</ArenaButton> : null}
      </div>
    </SuaVez> : null}

    {startWaiting ? <Note>A prova começa assim que o servidor confirmar o início (até 5 minutos).</Note> : null}
    {showProgress ? <Section title={result ? "Resultado" : "Ao vivo"} aside={comp.status === "live" && me ? <button type="button" className="arena-link" style={{ fontSize: 13 }} disabled={busy} onClick={() => void act(() => competitionService.syncProgress(comp.id), "Contagem atualizada.")}><RefreshCw size={14} aria-hidden="true" />Atualizar</button> : undefined}>
      {!result ? <LiveClock comp={comp} /> : null}
      {me ? <div className="arena-progress"><small>Seu percurso</small><div><b>{mode === "revenue" ? gameMoney(mine?.valueCents ?? 0) : withGoal ? `${mine?.valid ?? 0} de ${goal}` : String(mine?.valid ?? 0)}</b><span>{mode === "revenue" ? `${mine?.valid ?? 0} ${(mine?.valid ?? 0) === 1 ? "viagem válida" : "viagens válidas"}` : mode === "race" ? "viagens da corrida" : "viagens válidas"}</span></div>{mode === "revenue" || !withGoal ? null : <Percurso valid={mine?.valid ?? 0} goal={goal} />}
        <small>{mine?.awaiting ? `${mine.awaiting} ${mine.awaiting === 1 ? "registro aguardando conferência" : "registros aguardando conferência"}` : "Nenhum registro aguardando conferência"}</small></div> : null}
      {result ? <><Tiles><Tile value={mode === "revenue" ? gameMoney(winner?.valueCents ?? 0) : winner?.valid ?? 0} label={result.tie ? (mode === "revenue" ? "Faturamento (empate)" : "Viagens (empate)") : mode === "revenue" ? "Faturamento do vencedor" : "Viagens do vencedor"} /><Tile value={comp.resultByUid[uid] ? OUTCOME_LABEL[comp.resultByUid[uid]] : "—"} label="Seu resultado" /></Tiles>
        <h3 className="arena-h3">{result.status === "final" ? "Resultado final (homologado)" : "Resultado preliminar"}</h3></> : null}
      {money && me ? <MoneyResult money={money} projection={comp.moneyProjection} uid={uid} result={comp.status === "completed" ? "final" : result ? "preliminary" : "none"} /> : null}
      <LiveBoard comp={comp} progress={progress} standing={standing} uid={uid} />
      {result ? <Note>{result.tie ? "Empate na liderança: registrado como empate." : result.winnerIds.length ? `Vencedor: ${winner?.label}.` : "Sem vencedor."}{comp.resultByUid[uid] ? ` Seu resultado: ${OUTCOME_LABEL[comp.resultByUid[uid]]}.` : ""}</Note>
        : <Note>Classificação após conferência. Progresso, classificação e resultado usam a mesma contagem de viagens válidas. Atualizado {progress.updatedAtMs ? fmtDateTime(progress.updatedAtMs) : "ainda sem registros"}.</Note>}
      {comp.status === "live" && Object.values(progress.members).some(r => r.awaiting > 0) ? <Note>Há registros aguardando conferência: o resultado só é publicado depois que forem conferidos (até 6 horas depois do fim).</Note> : null}
    </Section> : null}

    {hideTerms ? null : <section className="arena-sec" data-testid="prova">
      <RotaHead title="A prova" n={1} />
      <div className="rt-prova rt-cut">
        <div className="rt-facts">
          <Fact icon="podium" label="Critério de vitória" value={SCORING_LABEL[mode].name} />
          {category ? <Fact icon={categoryIcon(category)} label="Categoria" value={VEHICLE_CATEGORY_LABEL[category]} /> : null}
          {withGoal ? <Fact icon="pin" label={mode === "race" ? "Corrida até" : "Meta"} value={`${goal} ${goal === 1 ? "viagem válida" : "viagens válidas"}`} /> : null}
          {minValue ? <Fact icon="coin" label="Valor mínimo por viagem" value={gameMoney(minValue)} /> : null}
          {capValue ? <Fact icon="coin" label="Valor máximo por viagem" value={gameMoney(capValue)} /> : null}
          {!isEvent && transportText ? <Fact icon="box" label="Transporte" value={transportText} /> : null}
        </div>
        <div className="rt-road">
          <div className="rt-times" data-testid="prova-time">
            <div><span className="rt-lab"><RotaIcon name="depot" />Saída</span><b>{startAt.hour}</b><small>{startAt.day}</small></div>
            <div data-end="1"><span className="rt-lab">Chegada<RotaIcon name="pin" /></span><b>{endAt.hour}</b><small>{endAt.day}</small></div>
          </div>
          <RotaRoad startMs={comp.terms.startsAtMs} endMs={comp.terms.endsAtMs} now={now} category={category} />
        </div>
      </div>
      {isEvent ? <Rows>
        <Row label="Modalidade">Evento oficial</Row>
        {event ? <Row label="Vagas">{comp.participantIds.length} de {event.capacity}</Row> : null}
        <Row label="Veículo">{me?.vehicle ? me.vehicle.name : me?.preferredVehicle ? me.preferredVehicle.name : "Escolhido na presença"}</Row>
        {event ? <>
          <Row label="Formato">{event.mode === "sponsored" ? "Gratuito patrocinado" : event.mode === "pot" ? "Com pote (inscrição paga)" : "Com taxa pelo serviço"}</Row>
          {event.mode === "pot" && potMoney ? <><Row label="Inscrição">{reais(potMoney.entryCents)}</Row><Row label="Mínimo para acontecer">{potMoney.minParticipants} inscritos</Row></> : null}
          {event.mode === "fee" ? <Row label="Taxa (passe)">{event.feeCents != null ? formatMoneyCents(event.feeCents) : "Não informado"}</Row> : null}
          {event.mode === "sponsored" && event.prize ? <><Row label="Prêmio total">{formatMoneyCents(event.prize.totalCents)}</Row><Row label="Patrocinador">{event.prize.sponsorName || "Não informado"}</Row><Row label="Divisão">{event.prize.shares.map((share, index) => `${index + 1}º ${share}%`).join(" · ")}</Row></> : null}
          {event.description ? <Row label="Sobre" wide>{event.description}</Row> : null}</> : null}
      </Rows> : null}
      {isEvent && event?.mode === "fee" ? <Note>Evento com taxa pelo serviço de organização: não há premiação em dinheiro, e as taxas dos participantes não formam prêmio.</Note> : null}
      <RotaWin text={WIN_TEXT[mode]} />
    </section>}
    {hideTerms ? <RotaWin text={WIN_TEXT[mode]} /> : null}

    <section className="arena-sec" data-testid="validation-rules">
      <RotaHead title="Regras de validação" n={hideTerms ? 1 : 2} />
      <ul className="arena-vrules rt-rules">
        {validationRules.map((rule, index) => <li key={rule.title}><RotaTile name={rule.icon} size="lg" /><div><span className="rt-rule-k"><em>{String(index + 1).padStart(2, "0")}</em><b>{rule.title}</b></span><p>{rule.text}</p></div></li>)}
      </ul>
      <button type="button" className="arena-regrow rt-reg rt-cut" onClick={() => setRules(true)}><RotaTile name="doc" /><span className="arena-regrow-t"><b>Regulamento completo</b><small>Consulte todas as condições da competição.</small></span><RotaChevrons /></button>
    </section>

    {!(scoring && showProgress) && (isEvent || members.length > 1 || !me) ? <Section title="Participantes" aside={<span>{comp.participantIds.length}</span>}>
      <div className="arena-people">{members.map(m => {
        const a = comp.modality === "companies" ? comp.companyAuth[m.companyId] ?? { status: "pending" as const } : undefined, presence = m.presenceVersion === comp.version && m.vehicle ? "presença confirmada" : "";
        const status = scoring && showProgress ? (progress.members[m.uid]?.awaiting ? "em validação" : comp.status === "live" ? "em prova" : "concluiu") : [RESPONSE_TEXT[m.response], a ? (a.status === "authorized" ? "gestor autorizou" : a.status === "denied" ? "gestor recusou" : "gestor ainda não autorizou") : "", presence].filter(Boolean).join(" · ");
        return <div className="arena-person" key={m.uid}><Ava name={m.name} photoURL={m.photoURL} uid={m.uid} me={m.uid === uid} />
          <span className="arena-person-id"><strong>{m.name}{m.uid === uid ? " (você)" : ""}</strong><small>{m.companyName || "Não informado"}{m.representative ? " · representante" : ""} · {status}</small>{m.vehicle ? <small>Veículo: {m.vehicle.name}{m.vehicle.plate ? ` · ${m.vehicle.plate}` : ""}</small> : null}</span>
          {scoring && showProgress ? <span className="arena-person-val">{mode === "revenue" ? gameMoney(progress.members[m.uid]?.valueCents ?? 0) : withGoal ? `${progress.members[m.uid]?.valid ?? 0}/${goal}` : String(progress.members[m.uid]?.valid ?? 0)}</span> : <ArenaButton size="sm" variant="quiet" icon="none" onClick={() => profile(m)}>Perfil</ArenaButton>}</div>;
      })}</div>
    </Section> : null}

    {result && ["preliminary", "review", "completed"].includes(comp.status) ? <Section title="Contestação e homologação">
      {comp.status === "preliminary" ? <Note>Resultado preliminar publicado em {fmtDateTime(result.publishedAtMs)}. {contestOpen ? `Você pode contestar até ${fmtDateTime(result.contestUntilMs)} (24 horas).` : "O prazo de contestação terminou."}</Note> : null}
      {comp.status === "review" ? <Note>Prazo de contestação encerrado. Aguardando a homologação por um responsável sem conflito de interesse.</Note> : null}
      {comp.status === "completed" ? <Note>Resultado homologado em {fmtDateTime(result.homologatedAtMs || 0)}. Já conta no histórico e nas estatísticas dos perfis.</Note> : null}
      {result.contests.map(contest => <div className="arena-card" key={contest.id}><b>{contest.status === "open" ? "Contestação aberta" : "Contestação resolvida"} · {fmtDateTime(contest.atMs)}</b><span className="arena-note">{contest.reason}{contest.decision ? ` — ${contest.decision}` : ""}</span>
        {organization && contest.status === "open" ? <div className="arena-btns">
          <ArenaButton variant="outline" icon="none" disabled={busy} onClick={() => void act(() => competitionService.resolveContest(comp.id, contest.id, "dismiss"), "Contestação encerrada.")}>Manter resultado</ArenaButton>
          <ArenaButton variant="outline" icon="none" disabled={busy} onClick={() => void act(() => competitionService.resolveContest(comp.id, contest.id, "recompute"), "Apuração refeita.")}>Refazer apuração</ArenaButton></div> : null}</div>)}
      {view.canContest ? <ArenaButton variant="outline" icon="none" disabled={busy} onClick={() => setSheet("contest")}>Contestar resultado</ArenaButton> : null}
      {view.contestedByMe ? <Note>Sua contestação está aguardando análise.</Note> : null}
      {organization && ["preliminary", "review"].includes(comp.status) ? <ArenaButton variant="solid" icon="check" disabled={busy || contestOpen} onClick={() => void act(() => competitionService.homologate(comp.id), "Resultado homologado.")}>{contestOpen ? "Homologar (após as 24 h)" : "Homologar resultado"}</ArenaButton> : null}
    </Section> : null}

    {rematch ? <Section title="Revanche"><Note>{stakeMoney ? "Quer a desforra? Abra o mesmo desafio, com as mesmas pessoas e o mesmo nível. Cada um paga o valor de novo e aceita de novo." : "Quer a desforra? Abra o mesmo desafio, com as mesmas pessoas e condições, para uma nova disputa."}</Note>
      <ArenaButton variant="solid" icon="none" onClick={() => navigate(`/${role}/competicoes/novo`, { state: { rematch } })}>Pedir revanche</ArenaButton></Section> : null}

    {comp.acceptedVersions.length ? <Section title="Versões aceitas"><Rows>{comp.acceptedVersions.map(v => <Row key={v.version} label={`Versão ${v.version}`}>{v.acceptedBy.length} {v.acceptedBy.length === 1 ? "pessoa" : "pessoas"} · {fmtDateTime(v.atMs)}</Row>)}</Rows></Section> : null}

    {sheet === "join" ? <ConfirmJoinSheet comp={comp} name={String(currentUser?.name || "Você")} photoURL={String((currentUser as { profilePhotoURL?: string } | null)?.profilePhotoURL || "")} uid={uid} busy={busy} onClose={() => setSheet("")} onConfirm={() => potMoney ? (setSheet(""), setPayFor("join")) : void act(async () => { await competitionService.join(comp.id); setSheet(""); }, "Inscrição feita.")} /> : null}
    {passNeeded ? <PassGateScreens gate={gate} open={buying} resume={gate.order} onClose={() => setBuying(false)} backLabel="Voltar ao convite" /> : null}
    {payFor === "accept" && stakeMoney ? <MoneyPayScreen uid={uid} config={moneyConfig} request={{ purpose: "stake", tierId: stakeMoney.tierId, amountCents: stakeMoney.stakeCents, label: comp.title, detail: "Fica retido até o resultado. Empate, cancelamento ou desafio que não acontece: volta para a sua carteira." }} onClose={() => setPayFor("")} onPaid={paymentId => { setPayFor(""); void act(() => (byGarage ? competitionService.respond(comp.id, "accept", paymentId, vehicleId) : competitionService.respond(comp.id, "accept", paymentId)), "Convite aceito. O valor ficou retido até o resultado."); }} /> : null}
    {payFor === "join" && potMoney ? <MoneyPayScreen uid={uid} config={moneyConfig} request={{ purpose: "event_entry", entryCents: potMoney.entryCents, amountCents: potMoney.entryCents, label: `Inscrição · ${comp.title}`, detail: "Fica retida até o resultado. Se o evento não chegar ao mínimo de inscritos, volta para a sua carteira." }} onClose={() => setPayFor("")} onPaid={paymentId => { setPayFor(""); void act(() => competitionService.join(comp.id, paymentId), "Inscrição feita. O valor ficou retido até o resultado."); }} /> : null}
    {rules ? <Sheet className="rt-sheet" eyebrow={`${isEvent ? "Evento" : "Desafio"} · ${roomTitle}`} title="Regulamento completo" subtitle="Todas as condições da competição." onClose={() => setRules(false)}>
      <RulesBody comp={comp} />
    </Sheet> : null}
    {sheet === "propose" ? <ProposeSheet comp={comp} onClose={() => setSheet("")} /> : null}
    {sheet === "contest" ? <ContestSheet comp={comp} onClose={() => setSheet("")} /> : null}
  </>, isEvent ? "Evento" : "Desafio", isEvent ? undefined : <VehicleHero slides={challengeSlides(comp)} title={roomTitle} testId="room-cover" />);
}

/** "Sua vez": com o título quando há o que decidir; só o cancelar fica logo abaixo do confronto, sem título. */
function SuaVez({ plain, children }: { plain: boolean; children: React.ReactNode }) {
  return plain ? <div className="arena-sec" data-testid="actions">{children}</div> : <Section title="Sua vez">{children}</Section>;
}
/** Um dado de "A prova": rótulo, o ícone num ladrilho chanfrado e o valor em letra da placa (menor quando o texto é longo). */
function Fact({ icon, label, value }: { icon: RotaIconName; label: string; value: string }) {
  return <div className="rt-fact"><span className="rt-lab">{label}</span><div className="rt-fact-row"><RotaTile name={icon} /><b className="rt-val" data-long={value.length > 12 ? "1" : "0"}>{value}</b></div></div>;
}

/** Ícone de cada condição do regulamento (pelo nome da linha de `conditionLines`). */
const SPEC_ICON: [string, RotaIconName][] = [["Simulador", "wheel"], ["Como vence", "podium"], ["Meta", "pin"], ["Corrida até", "pin"], ["Valor", "coin"], ["Transporte", "box"], ["Reboque", "carreta"], ["Veículos", "truck"], ["Observações", "doc"]];
/**
 * Corpo da folha "Regulamento completo": as condições em placas (início, encerramento e cada linha de `conditionLines`, com a explicação
 * entre parênteses em letra menor) e os artigos numerados (vitória e empate, registro das viagens, alterações).
 */
function RulesBody({ comp }: { comp: Competition }) {
  const label = useSimulatorLabel(), mode = comp.terms.mode, category = comp.terms.vehicleCategory;
  const at = (ms: number) => { const { day, hour } = dayHour(ms); return day ? `${day} · ${hour}` : hour; };
  type Spec = { key: string; icon: RotaIconName; value: string; note?: string; plain?: boolean };
  const specs: Spec[] = [
    { key: "Início", icon: "depot", value: at(comp.terms.startsAtMs) },
    { key: "Encerramento", icon: "pin", value: at(comp.terms.endsAtMs) },
    ...conditionLines(comp.terms, label(comp.terms.simulatorId), cents => formatGameCents(cents, gameCurrencyOf(comp.terms.simulatorId))).map((line): Spec => {
      const [rawKey, ...rest] = line.split(": "), full = rest.join(": "), note = /^(.*?) \((.+)\)$/.exec(full);
      const key = rawKey === "Categoria do veículo" ? "Categoria" : rawKey, value = note ? note[1] : full;
      const icon = key === "Categoria" ? categoryIcon(category) : SPEC_ICON.find(([start]) => key.startsWith(start))?.[1] ?? "doc";
      return { key, icon, value: value.charAt(0).toUpperCase() + value.slice(1), note: note ? note[2].charAt(0).toUpperCase() + note[2].slice(1) + "." : undefined, plain: key === "Veículos" || key === "Observações" };
    }),
  ];
  const arts = [
    { title: "Vitória e empate", text: `${WIN_TEXT[mode]} Empates são registrados como empate.` },
    { title: "Registro das viagens", text: `${PRO_MODE_RULE.long} Só contam viagens confirmadas pela NVU entre o início e o fim, com o veículo registrado.` },
    { title: "Alterações", text: "Alterar horário, participantes ou condições exige novo aceite de todos." },
  ];
  return <div data-testid="rules-sheet">
    <div className="rt-specs">{specs.map((spec, index) => <div className="rt-spec rt-cut" key={spec.key} data-wide={spec.plain || (index === specs.length - 1 && index % 2 === 0) ? "1" : "0"} style={{ animationDelay: `${0.12 + index * 0.05}s` }}>
      <span className="rt-lab"><RotaIcon name={spec.icon} />{spec.key}</span>
      <span className="rt-spec-v" data-na={spec.value === "Não informado" ? "1" : "0"} data-plain={spec.plain ? "1" : "0"}>{spec.value}</span>
      {spec.note ? <small>{spec.note}</small> : null}</div>)}</div>
    <ol className="rt-arts">{arts.map((art, index) => <li key={art.title} style={{ animationDelay: `${0.45 + index * 0.08}s` }}><div className="rt-art-h"><span className="rt-chip">Art. {index + 1}</span><b>{art.title}</b></div><p>{art.text}</p></li>)}</ol>
  </div>;
}

function ProposeSheet({ comp, onClose }: { comp: Competition; onClose: () => void }) {
  const t = comp.terms;
  const [starts, setStarts] = useState(msToBrtInput(t.startsAtMs)), [ends, setEnds] = useState(msToBrtInput(t.endsAtMs)), [goal, setGoal] = useState(String(t.mode === "race" && t.tripGoal ? t.tripGoal : 5)), [scoring, setScoring] = useState<ScoringMode>(t.mode), [minValue, setMinValue] = useState(centsToMoneyInput(t.minValueCents));
  const [cargo, setCargo] = useState(t.transport.cargoType), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const send = async () => {
    const minParsed = minValueFromInput(minValue, parseMoneyToCents);
    if (minParsed.error) { setError(minParsed.error); return; }
    setBusy(true); setError("");
    try { await competitionService.propose(comp.id, { tripGoal: scoring === "race" ? Number(goal) : scoring === "trips" && t.mode === "trips" ? t.tripGoal : 0, mode: scoring, valueCapCents: t.valueCapCents, minValueCents: minParsed.cents, startsAtMs: brtToMs(starts), endsAtMs: brtToMs(ends), transport: { cargoType: cargo.trim(), notes: t.transport.notes, trailerRule: t.transport.trailerRule } }); toast.success("Proposta enviada. Todos precisam aceitar."); onClose(); }
    catch (e) { setError(competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  return <Sheet className="rt-sheet" title="Propor alteração" subtitle="Nada muda até todos aceitarem. O passe continua vinculado." onClose={onClose}>
    <div className="cmp-form">
      <div className="cmp-dates" style={{ display: "grid", gap: 12 }}><DateTimeField variant="cmp" label="Início (Brasília)" value={starts} onChange={setStarts} minMs={Date.now() + 10 * 60_000} hint="O início precisa ser pelo menos 10 minutos depois de agora." testId="dt-start" /><DateTimeField variant="cmp" label="Fim (Brasília)" value={ends} onChange={setEnds} minMs={(Number.isFinite(brtToMs(starts)) ? brtToMs(starts) : Date.now()) + (comp.kind === "challenge" ? 2_400_000 : 3_600_000)} hint={comp.kind === "challenge" ? "O desafio precisa durar pelo menos 40 minutos." : "O período precisa ter pelo menos 1 hora."} testId="dt-end" /></div>
      <PickerField variant="cmp" label="Como vence" value={scoring} onChange={v => setScoring(v as ScoringMode)} options={[{ value: "trips", label: "Mais viagens" }, { value: "race", label: "Corrida", hint: "Quem chegar primeiro" }, { value: "revenue", label: "Maior faturamento" }]} />
      <ValueMinField variant="cmp" value={minValue} onChange={setMinValue} symbol={gameCurrencySymbol(gameCurrencyOf(t.simulatorId))} error={minValueFromInput(minValue, parseMoneyToCents).error} />
      {scoring === "race" ? <PickerField variant="cmp" label="Corrida até" title="Corrida até quantas viagens?" value={goal} onChange={setGoal} options={raceGoalOptions(goal)} /> : null}
      <label className="cmp-field"><span>Transporte (opcional)</span><input className="cmp-input" value={cargo} maxLength={80} placeholder="Digite o transporte" onChange={e => setCargo(e.target.value)} /></label>
      {error ? <p className="cmp-note" data-tone="bad" role="alert">{error}</p> : null}
      <button type="button" className="b2p-btn" data-v="primary" data-block="1" disabled={busy} onClick={() => void send()}>{busy ? "Enviando…" : "Enviar proposta"}</button>
    </div>
  </Sheet>;
}

function ContestSheet({ comp, onClose }: { comp: Competition; onClose: () => void }) {
  const [reason, setReason] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const send = async () => { setBusy(true); setError(""); try { await competitionService.contest(comp.id, reason); toast.success("Contestação enviada."); onClose(); } catch (e) { setError(competitionErrorMessage(e)); } finally { setBusy(false); } };
  return <Sheet className="rt-sheet" title="Contestar resultado" subtitle="Você tem 24 horas após a publicação do resultado preliminar." onClose={onClose}>
    <div className="cmp-form"><label className="cmp-field"><span>Motivo (mínimo 10 caracteres)</span><textarea className="cmp-textarea" value={reason} maxLength={400} onChange={e => setReason(e.target.value)} /></label>
      {error ? <p className="cmp-note" data-tone="bad" role="alert">{error}</p> : null}
      <button type="button" className="b2p-btn" data-v="primary" data-block="1" disabled={busy || reason.trim().length < 10} onClick={() => void send()}>{busy ? "Enviando…" : "Enviar contestação"}</button></div>
  </Sheet>;
}
