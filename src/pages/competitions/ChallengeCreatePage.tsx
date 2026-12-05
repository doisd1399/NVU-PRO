import React, { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useArenaBack } from "../../lib/arenaNav";
import { toast } from "sonner";
import { ChevronDown, Ticket } from "lucide-react";
import { useOperationalStore, useSessionStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { resolveSimulatorDisplayLabel } from "../../lib/simulatorOptions";
import { competitionService, type ChallengeInput } from "../../services/competitionService";
import { MODALITY_LABEL, SCORING_LABEL, centsToMoneyInput, minValueFromInput, competitionErrorMessage, competitionPath, passCounts, type ScoringMode } from "../../lib/competitions";
import { durationText, percentText, reais, tierPreview, type RematchState } from "../../lib/competitionMoney";
import { formatGameCents, gameCurrencyOf, gameCurrencySymbol } from "../../lib/gameCurrency";
import { parseMoneyToCents } from "../../lib/partnerships";
import { fmtDateTime } from "../../components/partnerships/shared";
import { OfflineBanner, isOnlineNow, useOnline } from "../../components/competitions/CompetitionParts";
import { ArenaButton, ArenaShell, Ava, Chips, Note, Row, Rows, Section, Stepper, Versus, type Slot, type Target } from "../../components/competitions/ArenaParts";
import { brtToMs, msToBrtInput } from "../../components/competitions/CompetitionSheets";
import { DateTimeField } from "../../components/competitions/DateTimeField";
import { VehiclePicker } from "../../components/competitions/VehiclePicker";
import { PassCheckoutScreen } from "../../components/competitions/PassCheckout";
import { OpponentVehicles } from "../../components/competitions/ProfileScreen";
import { InvitePicker } from "../../components/competitions/InvitePicker";
import { PassObtainedScreen, type PassObtainedInfo } from "../../components/competitions/PassObtained";
import { ValueMinField } from "../../components/competitions/ValueMinField";
import { MoneyPayScreen } from "../../components/competitions/MoneyPay";
import { TierPicker } from "../../components/competitions/MoneyParts";
import { useMoneyConfig } from "./useMoneyConfig";
import { useCompetitionsData } from "./useCompetitionsData";
import { useOrganization } from "./useOrganization";
import "../../components/VoiceAssistantSettings.css";

type Rep = { uid: string; name: string };
type Mode = "duel" | "pairs" | "companies";
type Start = "1h" | "3h" | "tomorrow" | "custom";
type Length = "1d" | "3d" | "7d" | "custom" | `m${number}`;
const HOUR = 3_600_000, DAY = 86_400_000;
const LENGTH_MS: Record<"1d" | "3d" | "7d", number> = { "1d": DAY, "3d": 3 * DAY, "7d": 7 * DAY };
/** Duração das opções fixas: "1d/3d/7d" ou os minutos sugeridos ("m40", "m60", "m90") dos desafios com valor. */
const lengthMs = (length: Exclude<Length, "custom">): number => length.startsWith("m") ? Number(length.slice(1)) * 60_000 : LENGTH_MS[length as "1d" | "3d" | "7d"];
const TRAILER_TEXT = { any: "Qualquer", required: "Obrigatório", none: "Não permitido" } as const;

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
    <select className="arena-select" value={rep} onChange={e => onRep(e.target.value)} aria-label={`Representante de ${target.name}`}><option value="">Escolha o motorista representante</option>{drivers.map(d => <option key={d.uid} value={d.uid}>{d.name}</option>)}</select>
    {!own ? <OpponentVehicles kind="company" id={target.id} name={target.name} viewerId={viewerId} /> : null}</div>;
}
/** Quantos motoristas este convite chama (a cota é de 5 a cada 30 minutos; o servidor decide). */
const invitedCount = (mode: Mode, opponents: number, rivals: number): number => mode === "duel" ? opponents : mode === "pairs" ? (opponents + 1) : rivals;

/**
 * Novo desafio: 1) escolha o adversário e monte a proposta; 2) revise e envie. O passe de organização é reservado ao enviar os convites
 * e só é utilizado quando o desafio começa (nada é cobrado do convidado).
 */
export default function ChallengeCreatePage() {
  const navigate = useNavigate(), location = useLocation();
  const { currentUser, activeRole } = useSessionStore();
  const { activeCompanyId, companies, allCompanies } = useCompanyStore();
  const { simulators, vehicles } = useOperationalStore();
  const uid = String(currentUser?.id || ""), role: "admin" | "driver" = activeRole === "admin" ? "admin" : "driver", organization = useOrganization();
  const data = useCompetitionsData(uid, organization);
  const initial = (location.state as { opponent?: Target } | null)?.opponent, rematch = (location.state as { rematch?: RematchState } | null)?.rematch;
  const ownCompany = companies.find(item => item.id === activeCompanyId) || allCompanies.find(item => item.id === activeCompanyId);
  const [step, setStep] = useState<"proposta" | "revisao">("proposta"), [agree, setAgree] = useState(false);
  const [mode, setMode] = useState<Mode>(rematch?.modality || (initial?.kind === "company" && role === "admin" ? "companies" : "duel"));
  const [opponents, setOpponents] = useState<Target[]>(rematch ? rematch.opponents : initial?.kind === "driver" ? [initial] : []), [partner, setPartner] = useState<Target | null>(rematch?.partner || null);
  const [rivals, setRivals] = useState<{ target: Target; rep: string }[]>(initial?.kind === "company" ? [{ target: initial, rep: "" }] : []);
  const [ownRep, setOwnRep] = useState(uid);
  const [goal, setGoal] = useState(rematch?.goal || 5), [scoring, setScoring] = useState<ScoringMode>(rematch?.scoring || "trips"), [minValue, setMinValue] = useState(centsToMoneyInput(rematch?.minValueCents)), [start, setStart] = useState<Start>("3h"), [length, setLength] = useState<Length>("1d");
  const [starts, setStarts] = useState(msToBrtInput(Date.now() + 3 * HOUR)), [ends, setEnds] = useState(msToBrtInput(Date.now() + 27 * HOUR));
  const [rules, setRules] = useState(false), [trailer, setTrailer] = useState<"any" | "required" | "none">("any"), [cargo, setCargo] = useState(""), [notes, setNotes] = useState(""), [vehicleMode, setVehicleMode] = useState<"any" | "models">("any"), [vehicleIds, setVehicleIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [requestId] = useState(() => competitionService.newRequestId()), [buying, setBuying] = useState(false), [obtained, setObtained] = useState<PassObtainedInfo | null>(null);
  // Dinheiro (só aparece para quem o servidor liberou): nível escolhido ("" = desafio sem valor, que usa 1 passe) e a tela de pagamento.
  const { config: moneyConfig } = useMoneyConfig(uid), [tierId, setTierId] = useState(rematch?.tierId || ""), [paying, setPaying] = useState(false);
  const online = useOnline();
  const passes = passCounts(data.passes);
  const desafio = moneyConfig.available ? moneyConfig.desafio : undefined, moneyFits = mode !== "companies" && scoring !== "revenue";
  const tier = desafio && moneyFits ? desafio.tiers.find(item => item.id === tierId) : undefined, stakers = mode === "pairs" ? 4 : 2;
  const minDurationMs = tier && desafio ? Math.min(...desafio.durationsMin) * 60_000 : HOUR;
  useEffect(() => { if (!tier && String(length).startsWith("m")) setLength("1d"); }, [tier, length]);
  const goBack = useArenaBack(), arena = () => goBack(() => navigate(`/${role}/competicoes?v=desafios`, { replace: true }));
  const ownName = String(ownCompany?.companyName || ownCompany?.fleetName || "Sua empresa");
  const ownTarget: Target = { kind: "company", id: String(activeCompanyId || ""), name: ownName, photoURL: String(ownCompany?.logoUrl || ownCompany?.logoURL || "") };
  const myName = String(currentUser?.name || "Você"), myPhoto = String((currentUser as { profilePhotoURL?: string } | null)?.profilePhotoURL || "");
  const simulatorLabel = ownCompany ? resolveSimulatorDisplayLabel(ownCompany, simulators as never[], allCompanies) : "";
  const currency = gameCurrencyOf(ownCompany, simulatorLabel), minParsed = minValueFromInput(minValue, parseMoneyToCents), simulatorKey = simulatorLabel || "sem-simulador";
  // Só aparece quem compete no MESMO simulador da sua empresa (o servidor recusa os outros).
  const sameSimulator = (company: Record<string, unknown>): boolean => !simulatorLabel || resolveSimulatorDisplayLabel(company as never, simulators as never[], allCompanies) === simulatorLabel;
  const goalText = scoring === "revenue" ? "Maior faturamento no período" : scoring === "race" ? `Corrida: primeiro a chegar a ${goal} ${goal === 1 ? "viagem" : "viagens"}` : "Mais viagens no período";
  // frota da empresa que você representa: dela saem os veículos escolhidos para o desafio (o servidor guarda os MODELOS permitidos)
  const fleet = useMemo(() => (vehicles as { id: string; companyId: string; name: string; plate?: string; status?: string; deleted?: boolean }[]).filter(v => v.companyId === activeCompanyId && v.status !== "maintenance" && !v.deleted).sort((a, b) => a.name.localeCompare(b.name)), [vehicles, activeCompanyId]);
  const modelNames = useMemo(() => [...new Set(vehicleIds.map(id => fleet.find(v => v.id === id)?.name || "").filter(Boolean))], [vehicleIds, fleet]);
  const vehiclesNote = vehicleMode === "models" && !modelNames.length ? "Escolha pelo menos um veículo ou deixe \"Qualquer da frota\"." : "";
  const taken = useMemo(() => [uid, partner?.id || "", ...opponents.map(o => o.id)].filter(Boolean), [uid, partner, opponents]);

  // horário: valores relativos são calculados no momento do envio; a prévia mostra o que sairia agora
  const resolveWindow = (now: number): { startsAtMs: number; endsAtMs: number } => {
    const startsAtMs = start === "1h" ? now + HOUR : start === "3h" ? now + 3 * HOUR : start === "tomorrow" ? brtToMs(`${msToBrtInput(now + DAY).slice(0, 10)}T08:00`) : brtToMs(starts);
    const endsAtMs = length === "custom" ? brtToMs(ends) : startsAtMs + lengthMs(length);
    return { startsAtMs, endsAtMs };
  };
  const preview = resolveWindow(Date.now()), when = (ms: number) => Number.isFinite(ms) ? fmtDateTime(ms) : "—";

  const picked = (() => {
    if (mode === "duel") return opponents.length === 1 ? "" : "Escolha o adversário.";
    if (mode === "pairs") return partner && opponents.length === 2 ? "" : "Escolha seu parceiro de dupla e os dois adversários.";
    return rivals.length >= 1 && rivals.every(r => r.rep) && ownRep ? "" : "Escolha de 1 a 3 empresas adversárias e um representante para cada empresa.";
  })();
  const blocked = picked || vehiclesNote || minParsed.error || (!tier && !passes.available ? "Você precisa de um passe de organização disponível." : !agree ? "Confirme que leu as condições." : "");

  const send = async (paymentId?: string) => {
    if (!isOnlineNow()) { setError("Sem conexão. O convite NÃO foi enviado."); return; }
    setBusy(true); setError("");
    const { startsAtMs, endsAtMs } = resolveWindow(Date.now());
    const terms: ChallengeInput["terms"] = { tripGoal: scoring === "race" ? Math.min(goal, 50) : 0, mode: scoring, valueCapCents: null, minValueCents: minParsed.cents, startsAtMs, endsAtMs, transport: { cargoType: cargo, notes, trailerRule: trailer }, vehicles: { mode: vehicleMode, models: vehicleMode === "models" ? modelNames.slice(0, 10) : [] } };
    const money = tier && paymentId ? { money: { tierId: tier.id, paymentId } } : {};
    const input: ChallengeInput = mode === "duel" ? { requestId, modality: "duel", opponentIds: opponents.map(o => o.id), terms, ...money }
      : mode === "pairs" ? { requestId, modality: "pairs", partnerId: partner!.id, opponentIds: opponents.map(o => o.id), terms, ...money }
        : { requestId, modality: "companies", companyId: String(activeCompanyId), representativeId: ownRep, companies: rivals.map(r => ({ companyId: r.target.id, representativeId: r.rep })), terms };
    try { const result = await competitionService.create(input); toast.success(result.replayed ? "Este desafio já havia sido criado." : tier ? "Convites enviados. O valor ficou retido até o resultado." : "Convites enviados. O passe ficou reservado."); navigate(competitionPath(role, result.competitionId), { replace: true }); }
    catch (e) { setError(competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  const back = step === "revisao" ? () => setStep("proposta") : arena;
  const profile = (target: Target) => navigate(`/${role}/competicoes/perfil/${target.kind}/${encodeURIComponent(target.id)}`);
  const pick = (mode2: Mode) => { setMode(mode2); setOpponents([]); setPartner(null); setRivals([]); };

  // ───────────── 2) revisão ─────────────
  if (step === "revisao") {
    const me: Slot = { key: "me", name: mode === "companies" ? ownName : "Você", photoURL: mode === "companies" ? ownTarget.photoURL : myPhoto, uid: mode === "companies" ? ownTarget.id : uid, caption: mode === "companies" ? "Sua empresa" : myName, me: true };
    const foes: Slot[] = (mode === "companies" ? rivals.map(r => r.target) : opponents).map(t => ({ key: t.id, name: t.name, photoURL: t.photoURL, uid: t.id }));
    const mates: Slot[] = mode === "pairs" && partner ? [{ key: partner.id, name: partner.name, photoURL: partner.photoURL, uid: partner.id }] : [];
    return <ArenaShell title="Confirme o convite" subtitle="Confira a proposta antes de enviar." onBack={back} backLabel="Novo desafio">
      {!online ? <OfflineBanner /> : null}
      <div className="arena-card"><Versus left={[me, ...mates]} right={foes} caption={MODALITY_LABEL[mode]} /></div>
      <Rows>
        <Row label="Modalidade">{MODALITY_LABEL[mode]}</Row><Row label="Simulador">{simulatorLabel || "Não informado"}</Row><Row label="Como vence">{goalText}</Row>{minParsed.cents ? <Row label="Valor mínimo por viagem">{formatGameCents(minParsed.cents, currency)}</Row> : null}
        <Row label="Início">{when(preview.startsAtMs)}</Row><Row label="Fim">{when(preview.endsAtMs)}</Row><Row label="Reboque">{TRAILER_TEXT[trailer]}</Row>
        <Row label="Veículos">{vehicleMode === "models" ? modelNames.join(", ") || "Só alguns modelos" : "Qualquer da frota"}</Row><Row label="Registro das viagens">Somente Modo PRO</Row>
        <Row label="Convites">{invitedCount(mode, mode === "companies" ? 0 : opponents.length, rivals.length)} {invitedCount(mode, mode === "companies" ? 0 : opponents.length, rivals.length) === 1 ? "motorista" : "motoristas"} · limite de 5 a cada 30 min</Row>{tier ? <><Row label="Valor do desafio">{tier.label} · {reais(tier.stakeCents)} cada</Row><Row label="Passe de organização">Não usa passe</Row></> : <Row label="Passe de organização">{passes.available ? "1 reservado ao enviar" : "Nenhum disponível"}</Row>}
      </Rows>
      {!tier && !passes.available ? <div className="arena-passbar"><Ticket size={20} aria-hidden="true" /><span className="arena-passbar-t"><b>Você precisa de um passe</b><small>O passe é usado só quando o desafio começar. Convidados não pagam.</small></span><ArenaButton size="sm" variant="solid" icon="none" onClick={() => setBuying(true)}>Obter passe</ArenaButton></div> : null}
      <label className="arena-check"><input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} /><span>Li as condições e confirmo o convite. Só contam viagens registradas pelo Modo PRO (o Modo Print não vale). {SCORING_LABEL[scoring].rule}{minParsed.cents ? ` Só contam viagens de ${formatGameCents(minParsed.cents, currency)} ou mais.` : ""} Empate fica registrado como empate.{tier ? ` Desafio com valor: você paga ${reais(tier.stakeCents)} agora; o valor fica retido até o resultado ser homologado, volta inteiro se houver empate, cancelamento ou se o desafio não acontecer, e a taxa da NVU (${percentText(desafio!.feeBps)}) só é cobrada de quem vence. Tenho 18 anos ou mais.` : ""}</span></label>
      {blocked ? <Note tone="warn">{blocked}</Note> : null}
      {error ? <Note tone="bad">{error}</Note> : null}
      <ArenaButton variant="solid" icon="check" disabled={busy || Boolean(blocked) || !online} onClick={() => tier ? setPaying(true) : void send()}>{busy ? "Enviando…" : tier ? `Pagar ${reais(tier.stakeCents)} e enviar convite` : "Enviar convite"}</ArenaButton>
      {paying && tier ? <MoneyPayScreen uid={uid} config={moneyConfig} request={{ purpose: "stake", tierId: tier.id, amountCents: tier.stakeCents, label: `Desafio ${tier.label}`, detail: "Fica retido até o resultado. Empate, cancelamento ou desafio que não acontece: volta para a sua carteira." }} onClose={() => setPaying(false)} onPaid={paymentId => { setPaying(false); void send(paymentId); }} /> : null}
      {buying ? <PassCheckoutScreen settings={data.settings} passes={data.passes} onClose={() => setBuying(false)} onObtained={info => { setBuying(false); setObtained(info); }} /> : null}
      {obtained ? <PassObtainedScreen info={obtained} available={passes.available} onClose={() => setObtained(null)} primary={{ label: "Continuar o convite", onClick: () => setObtained(null) }} /> : null}
    </ArenaShell>;
  }

  // ───────────── 1) adversário e proposta ─────────────
  return <ArenaShell title="Escolha o adversário" subtitle="Convide e monte a proposta em um só lugar." onBack={back} backLabel="Novo desafio">
    {!online ? <OfflineBanner /> : null}
    <Chips<Mode> label="Modalidade" value={mode} onChange={pick} items={[{ id: "duel", label: "Motorista" }, { id: "pairs", label: "Dupla" }, ...(role === "admin" ? [{ id: "companies" as Mode, label: "Empresa" }] : [])]} />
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
      <div className="arena-field"><span>Como vence</span><Chips<ScoringMode> label="Como vence" value={scoring} onChange={setScoring} items={[{ id: "trips", label: "Mais viagens" }, { id: "race", label: "Corrida" }, { id: "revenue", label: "Faturamento" }]} />
        <Note>{SCORING_LABEL[scoring].rule}</Note></div>
      {desafio ? <div className="arena-field" data-testid="money-block"><span>Valor do desafio</span>
        {moneyFits ? <>
          <Chips<"none" | "money"> label="Valor do desafio" value={tier ? "money" : "none"} onChange={value => setTierId(value === "money" ? (tierId || desafio.tiers[0]?.id || "") : "")} items={[{ id: "none", label: "Sem valor · usa 1 passe" }, { id: "money", label: "Com valor em dinheiro" }]} />
          {tier ? <TierPicker tiers={desafio.tiers} feeBps={desafio.feeBps} participants={stakers} winners={stakers / 2} value={tier.id} onChange={setTierId} /> : <Note>Com valor, cada participante coloca o valor do nível e o vencedor leva o prêmio (menos a taxa da NVU). Não usa passe.</Note>}
          {tier && moneyConfig.environment === "test" ? <Note>Ambiente de testes: nenhum pagamento real é feito ou recebido.</Note> : null}
        </> : <Note>O valor em dinheiro vale em duelo e dupla × dupla, nos modos Mais viagens e Corrida.</Note>}</div> : null}
      {scoring === "race" ? <Rows><div className="arena-row"><span>Corrida até (viagens)</span><Stepper value={Math.min(goal, 50)} onChange={setGoal} min={1} max={50} label="Corrida até (viagens)" /></div></Rows> : null}
      <ValueMinField variant="arena" value={minValue} onChange={setMinValue} symbol={gameCurrencySymbol(currency)} error={minParsed.error} />
      <div className="arena-field"><span>Veículos do desafio</span><Chips<"any" | "models"> label="Veículos do desafio" value={vehicleMode} onChange={setVehicleMode} items={[{ id: "any", label: "Qualquer da frota" }, { id: "models", label: "Escolher veículos" }]} />
        {vehicleMode === "models" ? <VehiclePicker title="Veículos do desafio" subtitle="Quem receber o convite vê estes veículos e escolhe um igual da própria frota ao confirmar a presença." multiple max={10} vehicles={fleet} value={vehicleIds} onChange={setVehicleIds} viewerId={uid} simulatorId={String(ownCompany?.simulatorId || "")} placeholder="Escolher veículos" testId="vehicle-picker" /> : null}
        <Note>{vehicleMode === "models" ? "Só viagens com estes modelos contam. Cada participante registra, antes do início, o veículo que vai usar." : "Cada participante escolhe, antes do início, um veículo da própria frota. Ele fica registrado e só viagens com ele contam."}</Note></div>
      <div className="arena-field"><span>Início</span><Chips<Start> label="Início" value={start} onChange={setStart} items={[{ id: "1h", label: "Em 1 h" }, { id: "3h", label: "Em 3 h" }, { id: "tomorrow", label: "Amanhã" }, { id: "custom", label: "Escolher" }]} /></div>
      <div className="arena-field"><span>Duração</span><Chips<Length> label="Duração" value={length} onChange={setLength} items={[...(tier && desafio ? desafio.durationsMin.map(min => ({ id: `m${min}` as Length, label: durationText(min) })) : []), { id: "1d", label: "24 h" }, { id: "3d", label: "3 dias" }, { id: "7d", label: "7 dias" }, { id: "custom", label: "Escolher" }]} /></div>
      {start === "custom" || length === "custom" ? <div className="arena-two cmp-dates" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
        {start === "custom" ? <DateTimeField label="Início (Brasília)" value={starts} onChange={setStarts} minMs={Date.now() + 10 * 60_000} hint="O início precisa ser pelo menos 10 minutos depois de agora." testId="dt-start" /> : null}
        {length === "custom" ? <DateTimeField label="Fim (Brasília)" value={ends} onChange={setEnds} minMs={(Number.isFinite(preview.startsAtMs) ? preview.startsAtMs : Date.now()) + minDurationMs} hint={`O desafio precisa durar pelo menos ${durationText(Math.round(minDurationMs / 60_000))}.`} testId="dt-end" /> : null}</div> : null}
      <Rows><Row label="Começa">{when(preview.startsAtMs)}</Row><Row label="Termina">{when(preview.endsAtMs)}</Row></Rows>
      <button type="button" className="arena-more" aria-expanded={rules} onClick={() => setRules(v => !v)}>Regulamento · ver condições<ChevronDown size={18} aria-hidden="true" style={{ transform: rules ? "rotate(180deg)" : "none" }} /></button>
      {rules ? <div className="arena-sec" style={{ gap: 14 }}>
        <div className="arena-field"><span>Reboque</span><Chips<"any" | "required" | "none"> label="Reboque" value={trailer} onChange={setTrailer} items={[{ id: "any", label: "Qualquer" }, { id: "required", label: "Obrigatório" }, { id: "none", label: "Não permitido" }]} /></div>
        <label className="arena-field"><span>Tipo de carga (opcional)</span><input className="arena-input" value={cargo} maxLength={80} onChange={e => setCargo(e.target.value)} /></label>
        <label className="arena-field"><span>Observações (opcional)</span><textarea className="arena-textarea" value={notes} maxLength={200} onChange={e => setNotes(e.target.value)} /></label>
      </div> : null}
      <Note>{tier ? "O desafio só começa depois que todos aceitarem (cada um paga o valor do nível) e confirmarem presença. Se alguém não aceitar ou não confirmar, os valores já pagos voltam para a carteira." : "O desafio só começa depois que todos aceitarem e confirmarem presença. Sem prêmio em dinheiro, apostas ou depósitos entre adversários."}</Note>
    </Section>
    {picked || vehiclesNote ? <Note tone="warn">{picked || vehiclesNote}</Note> : null}
    <ArenaButton variant="solid" disabled={Boolean(picked || vehiclesNote)} onClick={() => setStep("revisao")}>Revisar convite</ArenaButton>
  </ArenaShell>;
}
