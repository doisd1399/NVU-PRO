import React, { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useSessionStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { searchDirectory } from "../../services/chatDirectoryService";
import { competitionService, type ChallengeInput } from "../../services/competitionService";
import { MODALITY_LABEL, competitionErrorMessage, competitionPath, passCounts } from "../../lib/competitions";
import { BackLink, PageHeader, Section } from "../../components/partnerships/shared";
import { OfflineBanner, Person, isOnlineNow, useOnline } from "../../components/competitions/CompetitionParts";
import { brtToMs, msToBrtInput } from "../../components/competitions/CompetitionSheets";
import { useCompetitionsData } from "./useCompetitionsData";
import "../../components/competitions/Competitions.css";

type Target = { kind: "driver" | "company"; id: string; name: string; photoURL: string };
type Rep = { uid: string; name: string };
type Mode = "duel" | "pairs" | "companies";

/** Busca de motorista ou empresa (diretório público). Mostra o resultado com o botão de escolher. */
function Picker({ kind, selfId, onPick, exclude }: { kind: "driver" | "company"; selfId: string; onPick: (target: Target) => void; exclude: string[] }) {
  const [term, setTerm] = useState(""), [rows, setRows] = useState<Target[]>([]), [busy, setBusy] = useState(false);
  useEffect(() => {
    if (term.trim().length < 2) { setRows([]); return; }
    let alive = true; setBusy(true);
    const timer = window.setTimeout(() => { searchDirectory(term, selfId).then(result => { if (alive) setRows((kind === "driver" ? result.people : result.companies).filter(item => !exclude.includes(item.id)).slice(0, 8) as Target[]); }, () => { if (alive) setRows([]); }).finally(() => { if (alive) setBusy(false); }); }, 350);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [term, kind, selfId, exclude.join("|")]);
  return <div className="cmp-field"><input className="cmp-input" value={term} onChange={e => setTerm(e.target.value)} placeholder={kind === "driver" ? "Buscar motorista pelo nome" : "Buscar empresa pelo nome"} aria-label={kind === "driver" ? "Buscar motorista" : "Buscar empresa"} />
    {busy ? <p className="cmp-note">Buscando…</p> : null}
    {rows.map(item => <button type="button" className="cmp-search-hit" key={item.id} onClick={() => { onPick(item); setTerm(""); setRows([]); }}><Person name={item.name} photoURL={item.photoURL} uid={item.id} /><div className="cmp-person-id"><strong>{item.name}</strong><small>{item.kind === "driver" ? "Motorista" : "Empresa"}</small></div><span className="b2p-btn" data-v="ghost" data-size="sm">Escolher</span></button>)}
  </div>;
}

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

function CompanySlot({ target, rep, onRep, onRemove, own }: { target: Target; rep: string; onRep: (uid: string) => void; onRemove?: () => void; own?: boolean }) {
  const drivers = useDrivers(target.id);
  return <div className="cmp-person"><Person name={target.name} photoURL={target.photoURL} uid={target.id} />
    <div className="cmp-person-id"><strong>{target.name}{own ? " (sua empresa)" : ""}</strong>
      <select className="cmp-select" value={rep} onChange={e => onRep(e.target.value)} aria-label={`Representante de ${target.name}`}><option value="">Escolha o motorista representante</option>{drivers.map(d => <option key={d.uid} value={d.uid}>{d.name}</option>)}</select></div>
    {onRemove ? <button type="button" className="b2p-btn" data-v="danger" data-size="sm" onClick={onRemove}>Remover</button> : <span />}</div>;
}

/** Criação do desafio: participantes, simulador (o da sua empresa), meta, período, condições e veículos. O passe é reservado ao enviar os convites. */
export default function ChallengeCreatePage() {
  const navigate = useNavigate(), location = useLocation();
  const { currentUser, activeRole } = useSessionStore();
  const { activeCompanyId, companies, allCompanies } = useCompanyStore();
  const uid = String(currentUser?.id || ""), role: "admin" | "driver" = activeRole === "admin" ? "admin" : "driver";
  const data = useCompetitionsData(uid, false);
  const initial = (location.state as { opponent?: Target } | null)?.opponent;
  const ownCompany = companies.find(item => item.id === activeCompanyId) || allCompanies.find(item => item.id === activeCompanyId);
  const [mode, setMode] = useState<Mode>(initial?.kind === "company" && role === "admin" ? "companies" : "duel");
  const [opponents, setOpponents] = useState<Target[]>(initial?.kind === "driver" ? [initial] : []), [partner, setPartner] = useState<Target | null>(null);
  const [rivals, setRivals] = useState<{ target: Target; rep: string }[]>(initial?.kind === "company" ? [{ target: initial, rep: "" }] : []);
  const [ownRep, setOwnRep] = useState(uid);
  const [goal, setGoal] = useState("10"), [starts, setStarts] = useState(msToBrtInput(Date.now() + 3 * 3_600_000)), [ends, setEnds] = useState(msToBrtInput(Date.now() + 27 * 3_600_000));
  const [trailer, setTrailer] = useState<"any" | "required" | "none">("any"), [cargo, setCargo] = useState(""), [notes, setNotes] = useState(""), [vehicleMode, setVehicleMode] = useState<"any" | "models">("any"), [models, setModels] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [requestId] = useState(() => competitionService.newRequestId());
  const online = useOnline();
  const passes = passCounts(data.passes);
  const need = mode === "duel" ? 1 : mode === "pairs" ? 2 : 1;
  const back = () => navigate(`/${role}/competicoes`);
  const taken = useMemo(() => [uid, partner?.id || "", ...opponents.map(o => o.id)].filter(Boolean), [uid, partner, opponents]);
  const ownTarget: Target = { kind: "company", id: String(activeCompanyId || ""), name: String(ownCompany?.companyName || ownCompany?.fleetName || "Sua empresa"), photoURL: String(ownCompany?.logoUrl || ownCompany?.logoURL || "") };

  const ready = (() => {
    if (!passes.available) return "Você precisa de um passe de organização disponível.";
    if (mode === "duel") return opponents.length === 1 ? "" : "Escolha o adversário.";
    if (mode === "pairs") return partner && opponents.length === 2 ? "" : "Escolha seu parceiro de dupla e os dois adversários.";
    return rivals.length >= 1 && rivals.every(r => r.rep) && ownRep ? "" : "Escolha de 1 a 3 empresas adversárias e um representante para cada empresa.";
  })();
  const send = async () => {
    if (!isOnlineNow()) { setError("Sem conexão. O convite NÃO foi enviado."); return; }
    setBusy(true); setError("");
    const terms: ChallengeInput["terms"] = { tripGoal: Number(goal), startsAtMs: brtToMs(starts), endsAtMs: brtToMs(ends), transport: { cargoType: cargo, notes, trailerRule: trailer }, vehicles: { mode: vehicleMode, models: vehicleMode === "models" ? models.split(",").map(x => x.trim()).filter(Boolean) : [] } };
    const input: ChallengeInput = mode === "duel" ? { requestId, modality: "duel", opponentIds: opponents.map(o => o.id), terms }
      : mode === "pairs" ? { requestId, modality: "pairs", partnerId: partner!.id, opponentIds: opponents.map(o => o.id), terms }
        : { requestId, modality: "companies", companyId: String(activeCompanyId), representativeId: ownRep, companies: rivals.map(r => ({ companyId: r.target.id, representativeId: r.rep })), terms };
    try { const result = await competitionService.create(input); toast.success(result.replayed ? "Este desafio já havia sido criado." : "Convites enviados. O passe ficou reservado."); navigate(competitionPath(role, result.competitionId), { replace: true }); }
    catch (e) { setError(competitionErrorMessage(e)); } finally { setBusy(false); }
  };

  return <div className="nvu-central-page nvu-b2p"><div className="nvu-central-stack cmp-stack"><BackLink label="Competições" onClick={back} />
    <PageHeader title="Novo desafio" description="Escolha quem convidar e as condições." companyName={String(ownCompany?.companyName || ownCompany?.fleetName || "")} simulator="" />
    {!online ? <OfflineBanner /> : null}
    <Section title="Modalidade">
      <div className="cmp-seg" role="radiogroup" aria-label="Modalidade">{(["duel", "pairs", ...(role === "admin" ? ["companies"] : [])] as Mode[]).map(m => <button type="button" role="radio" aria-checked={mode === m} key={m} data-on={mode === m ? "1" : "0"} onClick={() => { setMode(m); setOpponents([]); setPartner(null); }}>{MODALITY_LABEL[m]}</button>)}</div>
      <p className="cmp-note">{mode === "duel" ? "Duas pessoas." : mode === "pairs" ? "Quatro pessoas: você e um parceiro contra uma dupla." : "De 2 a 4 empresas, com um motorista representante por empresa. O gestor autoriza a representação e o motorista confirma pessoalmente."} O simulador é o da sua empresa.</p>
    </Section>

    <Section title="Participantes">
      {mode !== "companies" ? <>
        {mode === "pairs" ? <><h3 className="b2p-group-h">Seu parceiro</h3>{partner ? <div className="cmp-person"><Person name={partner.name} photoURL={partner.photoURL} uid={partner.id} /><div className="cmp-person-id"><strong>{partner.name}</strong><small>Mesma equipe</small></div><button type="button" className="b2p-btn" data-v="danger" data-size="sm" onClick={() => setPartner(null)}>Remover</button></div> : <Picker kind="driver" selfId={uid} exclude={taken} onPick={setPartner} />}</> : null}
        <h3 className="b2p-group-h">{mode === "pairs" ? "Dupla adversária" : "Adversário"}</h3>
        {opponents.map(o => <div className="cmp-person" key={o.id}><Person name={o.name} photoURL={o.photoURL} uid={o.id} /><div className="cmp-person-id"><strong>{o.name}</strong><small><button type="button" className="b2p-link" onClick={() => navigate(`/${role}/competicoes/perfil/driver/${encodeURIComponent(o.id)}`)}>Ver perfil competitivo</button></small></div><button type="button" className="b2p-btn" data-v="danger" data-size="sm" onClick={() => setOpponents(list => list.filter(x => x.id !== o.id))}>Remover</button></div>)}
        {opponents.length < (mode === "pairs" ? 2 : need) ? <Picker kind="driver" selfId={uid} exclude={taken} onPick={item => setOpponents(list => [...list, item])} /> : null}
      </> : <>
        <CompanySlot target={ownTarget} rep={ownRep} onRep={setOwnRep} own />
        {rivals.map((r, index) => <CompanySlot key={r.target.id} target={r.target} rep={r.rep} onRep={value => setRivals(list => list.map((x, i) => i === index ? { ...x, rep: value } : x))} onRemove={() => setRivals(list => list.filter((_, i) => i !== index))} />)}
        {rivals.length < 3 ? <Picker kind="company" selfId={uid} exclude={[String(activeCompanyId), ...rivals.map(r => r.target.id)]} onPick={target => setRivals(list => [...list, { target, rep: "" }])} /> : null}
      </>}
    </Section>

    <Section title="Condições">
      <div className="cmp-form">
        <div className="cmp-two"><label className="cmp-field"><span>Meta de viagens</span><input className="cmp-input" type="number" min={1} max={500} inputMode="numeric" value={goal} onChange={e => setGoal(e.target.value)} /></label>
          <label className="cmp-field"><span>Reboque</span><select className="cmp-select" value={trailer} onChange={e => setTrailer(e.target.value as typeof trailer)}><option value="any">Qualquer</option><option value="required">Obrigatório</option><option value="none">Não permitido</option></select></label></div>
        <div className="cmp-two cmp-dates"><label className="cmp-field"><span>Início (Brasília)</span><input className="cmp-input" type="datetime-local" value={starts} onChange={e => setStarts(e.target.value)} /></label><label className="cmp-field"><span>Fim (Brasília)</span><input className="cmp-input" type="datetime-local" value={ends} onChange={e => setEnds(e.target.value)} /></label></div>
        <label className="cmp-field"><span>Tipo de carga (opcional)</span><input className="cmp-input" value={cargo} maxLength={80} onChange={e => setCargo(e.target.value)} /></label>
        <div className="cmp-field"><span>Veículos permitidos</span><div className="cmp-seg" role="radiogroup" aria-label="Veículos permitidos">{([["any", "Qualquer da frota"], ["models", "Só alguns modelos"]] as const).map(([id, text]) => <button type="button" role="radio" aria-checked={vehicleMode === id} key={id} data-on={vehicleMode === id ? "1" : "0"} onClick={() => setVehicleMode(id)}>{text}</button>)}</div>
          {vehicleMode === "models" ? <input className="cmp-input" value={models} onChange={e => setModels(e.target.value)} placeholder="Modelos separados por vírgula (até 10)" aria-label="Modelos permitidos" /> : null}
          <p className="cmp-note">Cada participante escolhe, antes do início, um veículo da própria frota dentro desta regra. Ele fica registrado e só viagens com ele contam.</p></div>
        <label className="cmp-field"><span>Observações (opcional)</span><textarea className="cmp-textarea" value={notes} maxLength={200} onChange={e => setNotes(e.target.value)} /></label>
        <p className="cmp-note">Vence quem tiver mais viagens válidas no período; empate fica registrado como empate. Sem prêmio em dinheiro, apostas ou depósitos.</p>
      </div>
    </Section>

    <Section title="Passe de organização">
      <p className="cmp-note">Você tem <b>{passes.available}</b> {passes.available === 1 ? "passe disponível" : "passes disponíveis"}. Ao enviar os convites, um passe fica <b>reservado</b> e só é <b>utilizado</b> quando o desafio começar. Convidados não precisam de passe.</p>
      {!passes.available ? <button type="button" className="b2p-btn" data-v="ghost" data-block="1" onClick={back}>Ir para Competições e obter um passe</button> : null}
      {ready ? <p className="cmp-note" data-tone="warn">{ready}</p> : null}
      {error ? <p className="cmp-note" data-tone="bad" role="alert">{error}</p> : null}
      <button type="button" className="b2p-btn" data-v="primary" data-block="1" disabled={busy || Boolean(ready) || !online} onClick={() => void send()}>{busy ? "Enviando…" : "Enviar convites"}</button>
    </Section>
  </div></div>;
}
