import React, { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useArenaBack } from "../../lib/arenaNav";
import { toast } from "sonner";
import { ChevronDown, Ticket } from "lucide-react";
import { useOperationalStore, useSessionStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { resolveSimulatorDisplayLabel } from "../../lib/simulatorOptions";
import { competitionService, type ChallengeInput } from "../../services/competitionService";
import { MODALITY_LABEL, PASS_TIERS, SCORING_LABEL, VEHICLE_CATEGORY_LABEL, centsToMoneyInput, minValueFromInput, competitionErrorMessage, competitionPath, passAvailableByTier, passCounts, passOfTier, type PassTierId, type ScoringMode } from "../../lib/competitions";
import { durationText, percentText, reais, tierPreview, type RematchState } from "../../lib/competitionMoney";
import { formatGameCents, gameCurrencyOf, gameCurrencySymbol } from "../../lib/gameCurrency";
import { parseMoneyToCents } from "../../lib/partnerships";
import { fmtDateTime } from "../../components/partnerships/shared";
import { OfflineBanner, isOnlineNow, useOnline } from "../../components/competitions/CompetitionParts";
import { ArenaButton, ArenaShell, Ava, Chips, Note, Row, Rows, Section, Stepper, Versus, type Slot, type Target } from "../../components/competitions/ArenaParts";
import { brtToMs, msToBrtInput } from "../../components/competitions/CompetitionSheets";
import { DateTimeField } from "../../components/competitions/DateTimeField";
import { VehiclePicker } from "../../components/competitions/VehiclePicker";
import { useMyGarage } from "../../components/competitions/garage";
import { PassCheckoutScreen } from "../../components/competitions/PassCheckout";
import { OpponentVehicles } from "../../components/competitions/ProfileScreen";
import { InvitePicker } from "../../components/competitions/InvitePicker";
import { PassObtainedScreen, type PassObtainedInfo } from "../../components/competitions/PassObtained";
import { ValueMinField } from "../../components/competitions/ValueMinField";
import { MoneyPayScreen } from "../../components/competitions/MoneyPay";
import { PassTierPicker, TierPicker } from "../../components/competitions/MoneyParts";
import { useMoneyConfig } from "./useMoneyConfig";
import { useCompetitionsData } from "./useCompetitionsData";
import { useOrganization } from "./useOrganization";
import "../../components/VoiceAssistantSettings.css";
import { PickerField } from "../../components/competitions/PickerField";

type Rep = { uid: string; name: string };
/** "room" = sala que procura um adversário real sozinha (vai ao servidor como duelo aberto); os demais são convites. */
type Mode = "room" | "duel" | "pairs" | "companies";
type Start = "30m" | "1h" | "3h" | "custom";
type Length = "custom" | `m${number}`;
const HOUR = 3_600_000, MINUTE = 60_000;
/** Duração sugerida em minutos ("m40", "m60", "m90"): todo desafio pode durar a partir de 40 minutos. */
const SUGGESTED_MINUTES = [40, 60, 90];
const CHALLENGE_MIN_MS = 40 * MINUTE;
const lengthMs = (length: Exclude<Length, "custom">): number => Number(length.slice(1)) * MINUTE;
const START_LEAD: Record<Exclude<Start, "custom">, number> = { "30m": 30 * MINUTE, "1h": HOUR, "3h": 3 * HOUR };

/** Motoristas de uma empresa (perfis públicos) para escolher o representante. */
function useDrivers(companyId: string): Rep[] {
  const [rows, setRows] = useState<Rep[]>([]);
  useEffect(() => {
    if (!companyId) { setRows([]); return; }
    let alive = true;
    competitionService.loadCompanyDrivers(companyId).then(list => { if (alive) setRows(list); }, () => { if (alive) setRows([]); });
    return () => { alive = false; };
  }, [companyId]);
  return rows;
}
function Pick({ target, caption, onRemove, onProfile, children }: { target: Target; caption?: string; onRemove?: () => void; onProfile?: () => void; children?: React.ReactNode }) {
  return <div className="arena-pick"><Ava name={target.name} photoURL={target.photoURL} uid={target.id} />
    <span className="arena-pick-id"><strong>{target.name}</strong>{onProfile ? <small><button type="button" className="arena-link" style={{ fontWeight: 600, color: "var(--ar-muted)" }} onClick={onProfile}>Ver perfil competitivo ›</button></small> : <small>{caption}</small>}</span>
    {onRemove ? <ArenaButton size="sm" variant="outline" icon="none" onClick={onRemove} ariaLabel={`Remover ${target.name}`}>Trocar</ArenaButton> : <span />}{children}</div>;
}
function RepRow({ target, rep, onRep, own, onRemove, viewerId }: { target: Target; rep: string; onRep: (uid: string) => void; own?: boolean; onRemove?: () => void; viewerId: string }) {
  const drivers = useDrivers(target.id);
  return <div className="arena-card" style={{ padding: 12 }}><Pick target={target} caption={own ? "Sua empresa" : "Empresa"} onRemove={onRemove} />
    <PickerField label={`Representante de ${target.name}`} title="Motorista representante" value={rep} placeholder="Escolha o motorista representante" options={drivers.map(d => ({ value: d.uid, label: d.name }))} onChange={onRep} />
    {!own ? <OpponentVehicles kind="company" id={target.id} name={target.name} viewerId={viewerId} /> : null}</div>;
}
/** Quantos motoristas este convite chama (a cota é de 5 a cada 30 minutos; o servidor decide). */
const invitedCount = (mode: Mode, opponents: number, rivals: number, duo = false): number => mode === "room" ? (duo ? 1 : 0) : mode === "duel" ? opponents : mode === "pairs" ? (opponents + 1) : rivals;

/**
 * Novo desafio: 1) escolha o adversário e monte a proposta; 2) revise e envie. O passe de organização é reservado ao enviar os convites
 * e só é utilizado quando o desafio começa (nada é cobrado do convidado).
 */
export default function ChallengeCreatePage() {
  const navigate = useNavigate(), location = useLocation();
  const { currentUser, activeRole } = useSessionStore();
  const { activeCompanyId, companies, allCompanies } = useCompanyStore();
  const { simulators } = useOperationalStore();
  const uid = String(currentUser?.id || ""), role: "admin" | "driver" = activeRole === "admin" ? "admin" : "driver", organization = useOrganization();
  const data = useCompetitionsData(uid, organization);
  const initial = (location.state as { opponent?: Target } | null)?.opponent, rematch = (location.state as { rematch?: RematchState } | null)?.rematch;
  const ownCompany = companies.find(item => item.id === activeCompanyId) || allCompanies.find(item => item.id === activeCompanyId);
  const [step, setStep] = useState<"proposta" | "revisao">("proposta"), [agree, setAgree] = useState(false);
  const [duo, setDuo] = useState(false);
  const [mode, setMode] = useState<Mode>(rematch?.modality || (initial?.kind === "company" && role === "admin" ? "companies" : initial ? "duel" : "room"));
  const [opponents, setOpponents] = useState<Target[]>(rematch ? rematch.opponents : initial?.kind === "driver" ? [initial] : []), [partner, setPartner] = useState<Target | null>(rematch?.partner || null);
  const [rivals, setRivals] = useState<{ target: Target; rep: string }[]>(initial?.kind === "company" ? [{ target: initial, rep: "" }] : []);
  const [ownRep, setOwnRep] = useState(uid);
  const [goal, setGoal] = useState(rematch?.goal || 5), [scoring, setScoring] = useState<ScoringMode>(rematch?.scoring || "trips"), [minValue, setMinValue] = useState(centsToMoneyInput(rematch?.minValueCents)), [start, setStart] = useState<Start>("1h"), [length, setLength] = useState<Length>("m60");
  const [starts, setStarts] = useState(msToBrtInput(Date.now() + 3 * HOUR)), [ends, setEnds] = useState(msToBrtInput(Date.now() + 27 * HOUR));
  // "Mais opções": valor mínimo por viagem e o transporte (texto livre, digitado pela pessoa)
  const [more, setMore] = useState(false), [transport, setTransport] = useState("");
  const garage = useMyGarage(uid), [vehicleId, setVehicleId] = useState("");
  const myVehicle = garage.vehicles.find(v => v.id === vehicleId);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [requestId] = useState(() => competitionService.newRequestId()), [buying, setBuying] = useState(false), [obtained, setObtained] = useState<PassObtainedInfo | null>(null);
  // Dinheiro (só aparece para quem o servidor liberou): nível escolhido ("" = desafio sem valor, que usa 1 passe) e a tela de pagamento.
  const { config: moneyConfig } = useMoneyConfig(uid), [tierId, setTierId] = useState(rematch?.tierId || ""), [paying, setPaying] = useState(false);
  const online = useOnline();
  const passes = passCounts(data.passes), byTier = useMemo(() => passAvailableByTier(data.passes), [data.passes]);
  // Faixa do passe que o desafio usa (Econômico, Mediano ou Lucrativo): começa na primeira em que a pessoa tem passe disponível.
  const [passTier, setPassTier] = useState<PassTierId | "">("");
  const passTierId: PassTierId = passTier || PASS_TIERS.find(item => byTier[item.id] > 0)?.id || PASS_TIERS[0].id;
  const passTierInfo = PASS_TIERS.find(item => item.id === passTierId)!, chosenPass = useMemo(() => passOfTier(data.passes, passTierId), [data.passes, passTierId]);
  const desafio = moneyConfig.available ? moneyConfig.desafio : undefined, moneyFits = mode !== "companies" && scoring !== "revenue";
  const withPartner = mode === "pairs" || (mode === "room" && duo);
  const tier = desafio && moneyFits ? desafio.tiers.find(item => item.id === tierId) : undefined, stakers = withPartner ? 4 : 2;
  const minDurationMs = tier && desafio ? Math.min(...desafio.durationsMin) * MINUTE : CHALLENGE_MIN_MS;
  const durations = tier && desafio ? desafio.durationsMin : SUGGESTED_MINUTES;
  useEffect(() => { if (garage.status === "ready" && !vehicleId && garage.vehicles.length === 1 && garage.vehicles[0].category) setVehicleId(garage.vehicles[0].id); }, [garage.status, garage.vehicles, vehicleId]);
  const goBack = useArenaBack(), arena = () => goBack(() => navigate(`/${role}/competicoes?v=desafios`, { replace: true }));
  const ownName = String(ownCompany?.companyName || ownCompany?.fleetName || "Sua empresa");
  const ownTarget: Target = { kind: "company", id: String(activeCompanyId || ""), name: ownName, photoURL: String(ownCompany?.logoUrl || ownCompany?.logoURL || "") };
  const myName = String(currentUser?.name || "Você"), myPhoto = String((currentUser as { profilePhotoURL?: string } | null)?.profilePhotoURL || "");
  const simulatorLabel = ownCompany ? resolveSimulatorDisplayLabel(ownCompany, simulators as never[], allCompanies) : "";
  const currency = gameCurrencyOf(ownCompany, simulatorLabel), minParsed = minValueFromInput(minValue, parseMoneyToCents), simulatorKey = simulatorLabel || "sem-simulador";
  // Só aparece quem compete no MESMO simulador da sua empresa (o servidor recusa os outros).
  const sameSimulator = (company: Record<string, unknown>): boolean => !simulatorLabel || resolveSimulatorDisplayLabel(company as never, simulators as never[], allCompanies) === simulatorLabel;
  const goalText = scoring === "revenue" ? "Maior faturamento no período" : scoring === "race" ? `Corrida: primeiro a chegar a ${goal} ${goal === 1 ? "viagem" : "viagens"}` : "Mais viagens no período";
  const needGarage = mode !== "companies", garageNote = needGarage && !vehicleId ? (garage.status === "ready" && !garage.vehicles.length ? "Você ainda não tem veículos na Garagem. Escolha até 3 em Arena › Garagem." : "Escolha o veículo da sua Garagem.") : "";
  const taken = useMemo(() => [uid, partner?.id || "", ...opponents.map(o => o.id)].filter(Boolean), [uid, partner, opponents]);

  // horário: valores relativos são calculados no momento do envio; a prévia mostra o que sairia agora
  const resolveWindow = (now: number): { startsAtMs: number; endsAtMs: number } => {
    const startsAtMs = start === "custom" ? brtToMs(starts) : now + START_LEAD[start];
    const endsAtMs = length === "custom" ? brtToMs(ends) : startsAtMs + lengthMs(length);
    return { startsAtMs, endsAtMs };
  };
  const preview = resolveWindow(Date.now()), when = (ms: number) => Number.isFinite(ms) ? fmtDateTime(ms) : "—";

  const picked = (() => {
    if (mode === "room") return duo && !partner ? "Escolha seu parceiro de dupla." : "";
    if (mode === "duel") return opponents.length === 1 ? "" : "Escolha o adversário.";
    if (mode === "pairs") return partner && opponents.length === 2 ? "" : "Escolha seu parceiro de dupla e os dois adversários.";
    return rivals.length >= 1 && rivals.every(r => r.rep) && ownRep ? "" : "Escolha de 1 a 3 empresas adversárias e um representante para cada empresa.";
  })();
  const blocked = picked || garageNote || minParsed.error || (!tier && !chosenPass ? (passes.available ? `Você não tem passe ${passTierInfo.name}. Escolha outra faixa ou obtenha um passe.` : "Você precisa de um passe de organização disponível.") : !agree ? "Confirme que leu as condições." : "");

  const send = async (paymentId?: string) => {
    if (!isOnlineNow()) { setError("Sem conexão. O convite NÃO foi enviado."); return; }
    setBusy(true); setError("");
    const { startsAtMs, endsAtMs } = resolveWindow(Date.now());
    const terms: ChallengeInput["terms"] = { tripGoal: scoring === "race" ? Math.min(goal, 50) : 0, mode: scoring, valueCapCents: null, minValueCents: minParsed.cents, startsAtMs, endsAtMs, transport: { cargoType: transport.trim(), notes: "" } };
    const own = needGarage ? { vehicleId } : {};
    const money = tier && paymentId ? { money: { tierId: tier.id, paymentId } } : {};
    const passPick = !tier && chosenPass ? { passId: chosenPass.id } : {};
    const input: ChallengeInput = mode === "room" ? (duo ? { requestId, modality: "pairs", open: true, partnerId: partner!.id, terms, ...own, ...money, ...passPick } : { requestId, modality: "duel", open: true, terms, ...own, ...money, ...passPick })
      : mode === "duel" ? { requestId, modality: "duel", opponentIds: opponents.map(o => o.id), terms, ...own, ...money, ...passPick }
      : mode === "pairs" ? { requestId, modality: "pairs", partnerId: partner!.id, opponentIds: opponents.map(o => o.id), terms, ...own, ...money, ...passPick }
        : { requestId, modality: "companies", companyId: String(activeCompanyId), representativeId: ownRep, companies: rivals.map(r => ({ companyId: r.target.id, representativeId: r.rep })), terms, ...passPick };
    try { const result = await competitionService.create(input); toast.success(result.replayed ? "Este desafio já havia sido criado." : mode === "room" ? (tier ? "Sala aberta. O valor ficou retido até o resultado." : duo ? "Sala aberta. Procurando a dupla adversária." : "Sala aberta. Procurando adversário.") : tier ? "Convites enviados. O valor ficou retido até o resultado." : "Convites enviados. O passe ficou reservado."); navigate(competitionPath(role, result.competitionId), { replace: true }); }
    catch (e) { setError(competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  const back = step === "revisao" ? () => setStep("proposta") : arena;
  const profile = (target: Target) => navigate(`/${role}/competicoes/perfil/${target.kind}/${encodeURIComponent(target.id)}`);
  const pick = (mode2: Mode) => { setMode(mode2); setOpponents([]); setPartner(null); setRivals([]); if (mode2 !== "room") setDuo(false); };
  const pickDuo = (value: "solo" | "duo") => { setDuo(value === "duo"); setPartner(null); };

  // ───────────── 2) revisão ─────────────
  if (step === "revisao") {
    const me: Slot = { key: "me", name: mode === "companies" ? ownName : "Você", photoURL: mode === "companies" ? ownTarget.photoURL : myPhoto, uid: mode === "companies" ? ownTarget.id : uid, caption: mode === "companies" ? "Sua empresa" : myName, me: true };
    const foes: Slot[] = mode === "room" ? (duo ? [{ key: "open1", name: "Adversário real", caption: "Procurando…" }, { key: "open2", name: "Adversário real", caption: "Procurando…" }] : [{ key: "open", name: "Adversário real", caption: "Procurando…" }]) : (mode === "companies" ? rivals.map(r => r.target) : opponents).map(t => ({ key: t.id, name: t.name, photoURL: t.photoURL, uid: t.id }));
    const mates: Slot[] = withPartner && partner ? [{ key: partner.id, name: partner.name, photoURL: partner.photoURL, uid: partner.id }] : [];
    return <ArenaShell title={mode === "room" ? "Abrir sala" : "Confirme o convite"} subtitle="Confira a proposta antes de enviar." onBack={back} backLabel="Novo desafio">
      {!online ? <OfflineBanner /> : null}
      <div className="arena-card"><Versus left={[me, ...mates]} right={foes} caption={mode === "room" ? (duo ? "Sala em dupla" : "Sala aberta") : MODALITY_LABEL[mode]} /></div>
      <Rows>
        <Row label="Modalidade">{mode === "room" ? (duo ? "Dupla × dupla · procura a dupla adversária" : "Duelo · procura adversário") : MODALITY_LABEL[mode]}</Row><Row label="Simulador">{simulatorLabel || "Não informado"}</Row><Row label="Como vence">{goalText}</Row>{minParsed.cents ? <Row label="Valor mínimo por viagem">{formatGameCents(minParsed.cents, currency)}</Row> : null}
        <Row label="Início">{when(preview.startsAtMs)}</Row><Row label="Fim">{when(preview.endsAtMs)}</Row>{myVehicle ? <Row label="Seu veículo">{myVehicle.name} · {VEHICLE_CATEGORY_LABEL[myVehicle.category]}</Row> : null}<Row label="Transporte">{transport.trim() || "Não informado"}</Row><Row label="Registro das viagens">Somente Modo PRO</Row>
        {mode === "room" ? <Row label={duo ? "Adversários" : "Adversário"}>{duo ? "Os dois primeiros motoristas que entrarem na sala, com veículo da mesma categoria" : "O primeiro motorista que entrar na sala, com veículo da mesma categoria"}</Row> : null}{mode !== "room" || duo ? <Row label="Convites">{invitedCount(mode, mode === "companies" ? 0 : opponents.length, rivals.length, duo)} {invitedCount(mode, mode === "companies" ? 0 : opponents.length, rivals.length, duo) === 1 ? "motorista" : "motoristas"} · limite de 5 a cada 30 min</Row> : null}{tier ? <><Row label="Valor do desafio">{tier.label} · {reais(tier.stakeCents)} cada</Row><Row label="Passe de organização">Não usa passe</Row></> : <Row label="Passe de organização">{chosenPass ? `1 passe ${passTierInfo.name} reservado ao enviar` : `Nenhum passe ${passTierInfo.name} disponível`}</Row>}
      </Rows>
      {!tier && !chosenPass ? <div className="arena-passbar"><Ticket size={20} aria-hidden="true" /><span className="arena-passbar-t"><b>{passes.available ? `Você não tem passe ${passTierInfo.name}` : "Você precisa de um passe"}</b><small>O passe é usado só quando o desafio começar. Convidados não pagam.</small></span><ArenaButton size="sm" variant="solid" icon="none" onClick={() => setBuying(true)}>Obter passe</ArenaButton></div> : null}
      <label className="arena-check"><input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} /><span>Li as condições e confirmo. Só contam viagens registradas pelo Modo PRO (o Modo Print não vale). {SCORING_LABEL[scoring].rule}{minParsed.cents ? ` Só contam viagens de ${formatGameCents(minParsed.cents, currency)} ou mais.` : ""} Empate fica registrado como empate.{tier ? ` Desafio com valor: você paga ${reais(tier.stakeCents)} agora; o valor fica retido até o resultado ser homologado, volta inteiro se houver empate, cancelamento ou se o desafio não acontecer, e a taxa da NVU (${percentText(desafio!.feeBps)}) só é cobrada de quem vence. Tenho 18 anos ou mais.` : ""}</span></label>
      {blocked ? <Note tone="warn">{blocked}</Note> : null}
      {error ? <Note tone="bad">{error}</Note> : null}
      <ArenaButton variant="solid" icon="check" disabled={busy || Boolean(blocked) || !online} onClick={() => tier ? setPaying(true) : void send()}>{busy ? "Enviando…" : tier ? `Pagar ${reais(tier.stakeCents)} e enviar convite` : mode === "room" ? "Abrir sala" : "Enviar convite"}</ArenaButton>
      {paying && tier ? <MoneyPayScreen uid={uid} config={moneyConfig} request={{ purpose: "stake", tierId: tier.id, amountCents: tier.stakeCents, label: `Desafio ${tier.label}`, detail: "Fica retido até o resultado. Empate, cancelamento ou desafio que não acontece: volta para a sua carteira." }} onClose={() => setPaying(false)} onPaid={paymentId => { setPaying(false); void send(paymentId); }} /> : null}
      {buying ? <PassCheckoutScreen settings={data.settings} passes={data.passes} onClose={() => setBuying(false)} onObtained={info => { setBuying(false); setObtained(info); }} /> : null}
      {obtained ? <PassObtainedScreen info={obtained} available={passes.available} onClose={() => setObtained(null)} primary={{ label: "Continuar o convite", onClick: () => setObtained(null) }} /> : null}
    </ArenaShell>;
  }

  // ───────────── 1) adversário e proposta ─────────────
  return <ArenaShell title="Novo desafio" subtitle={mode === "room" ? (duo ? "Abra uma sala em dupla: os dois primeiros motoristas reais que entrarem são a dupla adversária." : "Abra uma sala: o primeiro motorista real que entrar é seu adversário.") : "Convide e monte a proposta em um só lugar."} onBack={back} backLabel="Novo desafio">
    {!online ? <OfflineBanner /> : null}
    <Chips<Mode> label="Como achar o adversário" value={mode} onChange={pick} items={[{ id: "room", label: "Procurar adversário" }, { id: "duel", label: "Convidar motorista" }, { id: "pairs", label: "Dupla" }, ...(role === "admin" ? [{ id: "companies" as Mode, label: "Empresa" }] : [])]} />
    {mode === "room" ? <>
      <Chips<"solo" | "duo"> label="Como você vai" value={duo ? "duo" : "solo"} onChange={pickDuo} items={[{ id: "solo", label: "Sozinho · 1 × 1" }, { id: "duo", label: "Em dupla · 2 × 2" }]} />
      {duo ? <Section title="Seu parceiro">{partner
        ? <><Pick target={partner} caption="Mesma equipe" onRemove={() => setPartner(null)} onProfile={() => profile(partner)} /><OpponentVehicles kind="driver" id={partner.id} name={partner.name} viewerId={uid} /></>
        : <InvitePicker kind="driver" selfId={uid} exclude={taken} simulatorKey={simulatorKey} sameSimulator={sameSimulator} placeholder="Procure seu parceiro de dupla" label="Escolher parceiro" onPick={setPartner} onProfile={profile} />}</Section> : null}
      <Note>{duo ? "A dupla adversária é procurada automaticamente: os dois primeiros motoristas do seu simulador que entrarem, com veículo da mesma categoria, formam a outra equipe. Seu parceiro recebe o convite e confirma." : "A sala aparece para motoristas do seu simulador. Quando alguém entra com um veículo da mesma categoria, o desafio é confirmado."}</Note>
    </> : null}
    {mode === "duel" ? (opponents[0]
      ? <><Pick target={opponents[0]} onRemove={() => setOpponents([])} onProfile={() => profile(opponents[0])} /><OpponentVehicles kind="driver" id={opponents[0].id} name={opponents[0].name} viewerId={uid} /></>
      : <InvitePicker kind="driver" selfId={uid} exclude={taken} simulatorKey={simulatorKey} sameSimulator={sameSimulator} placeholder="Procure o adversário pelo nome" label="Escolher adversário" onPick={item => setOpponents([item])} onProfile={profile} />) : null}
    {mode === "pairs" ? <>
      <Section title="Seu parceiro">{partner ? <><Pick target={partner} caption="Mesma equipe" onRemove={() => setPartner(null)} onProfile={() => profile(partner)} /><OpponentVehicles kind="driver" id={partner.id} name={partner.name} viewerId={uid} /></> : <InvitePicker kind="driver" selfId={uid} exclude={taken} simulatorKey={simulatorKey} sameSimulator={sameSimulator} placeholder="Procure seu parceiro de dupla" label="Escolher parceiro" onPick={setPartner} />}</Section>
      <Section title="Dupla adversária">{opponents.map(o => <React.Fragment key={o.id}><Pick target={o} caption="Adversário" onRemove={() => setOpponents(list => list.filter(x => x.id !== o.id))} onProfile={() => profile(o)} /><OpponentVehicles kind="driver" id={o.id} name={o.name} viewerId={uid} /></React.Fragment>)}
        {opponents.length < 2 ? <InvitePicker kind="driver" selfId={uid} exclude={taken} simulatorKey={simulatorKey} sameSimulator={sameSimulator} placeholder="Procure um adversário da dupla rival" label="Escolher adversário" onPick={item => setOpponents(list => [...list, item])} /> : null}</Section>
    </> : null}
    {mode === "companies" ? <>
      <RepRow target={ownTarget} rep={ownRep} onRep={setOwnRep} own viewerId={uid} />
      {rivals.map((r, index) => <RepRow key={r.target.id} viewerId={uid} target={r.target} rep={r.rep} onRep={value => setRivals(list => list.map((x, i) => i === index ? { ...x, rep: value } : x))} onRemove={() => setRivals(list => list.filter((_, i) => i !== index))} />)}
      {rivals.length < 3 ? <InvitePicker kind="company" selfId={uid} exclude={[String(activeCompanyId), ...rivals.map(r => r.target.id)]} simulatorKey={simulatorKey} sameSimulator={sameSimulator} placeholder="Procure a empresa rival" label="Escolher empresa rival" onProfile={profile} onPick={target => setRivals(list => [...list, { target, rep: "" }])} /> : null}
      <Note>De 2 a 4 empresas, com um motorista representante por empresa. O gestor autoriza a representação e o motorista confirma pessoalmente.</Note>
    </> : null}

    <Section title="Sua proposta" aside={simulatorLabel ? <span className="arena-sim-pill" data-testid="simulator-pill" title="Simulador da sua empresa">{simulatorLabel}</span> : undefined}>
      {needGarage ? <div className="arena-field"><span>Seu veículo (da Garagem)</span>
        <VehiclePicker title="Seu veículo" subtitle="O desafio fica na categoria do veículo que você escolher. Seu adversário pode usar outro veículo da mesma categoria." vehicles={garage.vehicles} value={vehicleId ? [vehicleId] : []} onChange={ids => setVehicleId(ids[0] || "")} viewerId={uid} simulatorId={String(ownCompany?.simulatorId || "")} placeholder="Escolher da Garagem" loading={garage.status === "loading"} testId="garage-picker" />
        {myVehicle && myVehicle.category ? <Note>Categoria do desafio: {VEHICLE_CATEGORY_LABEL[myVehicle.category]}. Seu adversário usa um veículo dessa categoria da Garagem dele.</Note> : null}</div> : null}
      <div className="arena-field"><span>Como vence</span><Chips<ScoringMode> label="Como vence" value={scoring} onChange={setScoring} items={[{ id: "trips", label: "Mais viagens" }, { id: "race", label: "Corrida" }, { id: "revenue", label: "Faturamento" }]} />
        <Note>{SCORING_LABEL[scoring].rule}</Note></div>
      <div className="arena-field" data-testid={desafio ? "money-block" : "pass-block"}><span>Valor do desafio</span>
        {desafio && moneyFits ? <Chips<"none" | "money"> label="Valor do desafio" value={tier ? "money" : "none"} onChange={value => setTierId(value === "money" ? (tierId || desafio.tiers[0]?.id || "") : "")} items={[{ id: "none", label: "Usar passes" }, { id: "money", label: "Com valor em dinheiro" }]} /> : null}
        {tier && desafio ? <>
          <TierPicker tiers={desafio.tiers} feeBps={desafio.feeBps} participants={stakers} winners={stakers / 2} value={tier.id} onChange={setTierId} />
          {moneyConfig.environment === "test" ? <Note>Ambiente de testes: nenhum pagamento real é feito ou recebido.</Note> : null}
        </> : <>
          <PassTierPicker counts={byTier} value={passTierId} onChange={setPassTier} />
          {chosenPass
            ? <Note>Usa 1 passe {passTierInfo.name}. Ele fica reservado ao enviar e só é usado quando o desafio começa. Convidados não pagam.</Note>
            : <><Note tone="warn">Você não tem passe {passTierInfo.name} ({reais(passTierInfo.cents)}). Escolha outra faixa ou obtenha um passe.</Note><ArenaButton size="sm" variant="outline" icon="none" onClick={() => setBuying(true)}>Obter passe</ArenaButton></>}
          {desafio && !moneyFits ? <Note>O valor em dinheiro vale em duelo e dupla × dupla, nos modos Mais viagens e Corrida.</Note> : null}
        </>}</div>
      {scoring === "race" ? <Rows><div className="arena-row"><span>Corrida até (viagens)</span><Stepper value={Math.min(goal, 50)} onChange={setGoal} min={1} max={50} label="Corrida até (viagens)" /></div></Rows> : null}
      <div className="arena-field"><span>Início</span><Chips<Start> label="Início" value={start} onChange={setStart} items={[{ id: "30m", label: "Em 30 min" }, { id: "1h", label: "Em 1 h" }, { id: "3h", label: "Em 3 h" }, { id: "custom", label: "Escolher" }]} /></div>
      <div className="arena-field"><span>Duração</span><Chips<Length> label="Duração" value={length} onChange={setLength} items={[...durations.map(min => ({ id: `m${min}` as Length, label: durationText(min) })), { id: "custom", label: "Escolher" }]} /></div>
      {start === "custom" || length === "custom" ? <div className="arena-two cmp-dates" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
        {start === "custom" ? <DateTimeField label="Início (Brasília)" value={starts} onChange={setStarts} minMs={Date.now() + 10 * 60_000} hint="O início precisa ser pelo menos 10 minutos depois de agora." testId="dt-start" /> : null}
        {length === "custom" ? <DateTimeField label="Fim (Brasília)" value={ends} onChange={setEnds} minMs={(Number.isFinite(preview.startsAtMs) ? preview.startsAtMs : Date.now()) + minDurationMs} hint={`O desafio precisa durar pelo menos ${durationText(Math.round(minDurationMs / 60_000))}.`} testId="dt-end" /> : null}</div> : null}
      <Rows><Row label="Começa">{when(preview.startsAtMs)}</Row><Row label="Termina">{when(preview.endsAtMs)}</Row></Rows>
      <button type="button" className="arena-more" aria-expanded={more} onClick={() => setMore(v => !v)}>Mais opções<ChevronDown size={18} aria-hidden="true" style={{ transform: more ? "rotate(180deg)" : "none" }} /></button>
      {more ? <div className="arena-sec" style={{ gap: 14 }}>
        <label className="arena-field"><span>Transporte (opcional)</span><input className="arena-input" data-testid="transport-input" value={transport} maxLength={80} placeholder="Digite o transporte, ex.: Contêineres" onChange={e => setTransport(e.target.value)} /></label>
        <ValueMinField variant="arena" value={minValue} onChange={setMinValue} symbol={gameCurrencySymbol(currency)} error={minParsed.error} />
      </div> : null}
      <Note>{tier ? "O desafio só começa depois que o adversário entrar ou aceitar (cada um paga o valor do nível) e confirmarem presença. Se alguém não aceitar ou não confirmar, os valores já pagos voltam para a carteira." : "O desafio só começa depois que o adversário entrar ou aceitar e todos confirmarem presença. Sem prêmio em dinheiro, apostas ou depósitos entre adversários."}</Note>
    </Section>
    {picked || garageNote ? <Note tone="warn">{picked || garageNote}</Note> : null}
    <ArenaButton variant="solid" disabled={Boolean(picked || garageNote)} onClick={() => setStep("revisao")}>{mode === "room" ? "Revisar sala" : "Revisar convite"}</ArenaButton>
  </ArenaShell>;
}
