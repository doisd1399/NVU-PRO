import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";
import { useOperationalStore, useSessionStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { competitionService } from "../../services/competitionService";
import {
  MODALITY_LABEL, OUTCOME_LABEL, STATUS_LABEL, competitionErrorMessage, formatMoneyCents, normalizeProgress, standingOf, viewerOf,
  type Competition, type Member, type Progress,
} from "../../lib/competitions";
import { BackLink, PageHeader, Section, fmtDateTime } from "../../components/partnerships/shared";
import { Conditions, OfflineBanner, ParticipantsList, ProgressList, StandingList, StatusPill, useSimulatorLabel, isOnlineNow, useOnline } from "../../components/competitions/CompetitionParts";
import { Sheet } from "../../components/AssistantPanels";
import { brtToMs, msToBrtInput } from "../../components/competitions/CompetitionSheets";
import { looksLikeOrganization } from "./CompetitionsPage";
import "../../components/VoiceAssistantSettings.css";
import "../../components/competitions/Competitions.css";

/** Página própria da competição: participantes, condições, horário, progresso e resultado. As ações só aparecem para quem pode; o servidor confere tudo de novo. */
export default function CompetitionDetailPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { currentUser, activeRole } = useSessionStore();
  const { activeCompanyId, companies, allCompanies } = useCompanyStore();
  const { vehicles } = useOperationalStore();
  const label = useSimulatorLabel();
  const uid = String(currentUser?.id || ""), role: "admin" | "driver" = activeRole === "admin" ? "admin" : "driver", organization = looksLikeOrganization(currentUser as never);
  const [comp, setComp] = useState<Competition | null | undefined>(undefined), [progress, setProgress] = useState<Progress>(normalizeProgress(undefined)), [cache, setCache] = useState(false), [error, setError] = useState(false);
  const [busy, setBusy] = useState(false), [sheet, setSheet] = useState<"" | "propose" | "contest">(""), [vehicleId, setVehicleId] = useState("");
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(timer); }, []);
  useEffect(() => {
    if (!id) return;
    const stops = [
      competitionService.subscribeCompetition(id, { onData: (row, fromCache) => { setComp(row); setCache(fromCache); setError(false); }, onError: () => { setComp(current => current ?? null); setError(true); } }),
      competitionService.subscribeProgress(id, { onData: row => setProgress(row), onError: () => undefined }),
    ];
    return () => stops.forEach(stop => stop());
  }, [id]);
  const online = useOnline();
  const company = companies.find(item => item.id === activeCompanyId) || allCompanies.find(item => item.id === activeCompanyId);
  const back = () => navigate(`/${role}/competicoes`);
  const act = async (work: () => Promise<unknown>, success: string) => {
    if (!isOnlineNow()) { toast.error("Sem conexão. A ação NÃO foi enviada: tente de novo quando estiver online."); return; }
    setBusy(true);
    try { await work(); toast.success(success); } catch (e) { toast.error(competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  const managed = role === "admin" && activeCompanyId ? [activeCompanyId] : [];
  const header = (title: string, description: string) => <PageHeader title={title} description={description} companyName={String(company?.companyName || company?.fleetName || "")} simulator="" />;
  const shell = (children: React.ReactNode, title = "Competição", description = "Participantes, condições e resultado.") => <div className="nvu-central-page nvu-b2p"><div className="nvu-central-stack cmp-stack"><BackLink label="Competições" onClick={back} />{header(title, description)}{children}</div></div>;
  if (comp === undefined) return shell(<p className="cmp-empty">Carregando…</p>);
  if (!comp) return shell(<p className="cmp-empty">{error ? "Esta competição não está disponível para você." : "Competição não encontrada."}</p>);

  const view = viewerOf(comp, uid, managed, now), me = view.member;
  const standing = comp.result ? comp.result.standing : standingOf(comp, progress.members);
  const showProgress = ["live", "preliminary", "review", "completed"].includes(comp.status) && (Boolean(me) || organization);
  const profile = (m: Member) => navigate(`/${role}/competicoes/perfil/driver/${encodeURIComponent(m.uid)}`);
  const myVehicles = me ? (vehicles as { id: string; companyId: string; name: string; plate?: string; status?: string }[]).filter(v => v.companyId === me.companyId && v.status !== "maintenance") : [];
  const event = comp.event, isEvent = comp.kind === "event";
  const joined = Boolean(me), full = Boolean(event && comp.participantIds.length >= event.capacity), preStart = comp.status === "invited" || comp.status === "confirmed";
  const canJoin = isEvent && comp.status === "invited" && !joined && !full && now < comp.terms.startsAtMs;
  const result = comp.result, contestOpen = Boolean(result && now < result.contestUntilMs);

  return shell(<>
    {cache || !online ? <OfflineBanner /> : null}
    <Section title="Situação" action={<StatusPill status={comp.status} />}>
      <p className="cmp-note">{MODALITY_LABEL[comp.modality]} · {label(comp.terms.simulatorId) || "Simulador não informado"} · versão {comp.version}</p>
      {comp.closedReason ? <p className="cmp-note" data-tone="warn">{comp.status === "expired" ? "Os aceites não foram concluídos a tempo." : comp.closedReason === "presence_missing" ? "Nem todos confirmaram presença a tempo." : comp.status === "declined" ? "Um participante recusou." : "Esta competição foi cancelada."} O passe do criador foi liberado.</p> : null}
      {comp.status === "live" ? <p className="cmp-note">Em andamento até {fmtDateTime(comp.terms.endsAtMs)}. Só contam viagens válidas confirmadas pela NVU, feitas no período, com o veículo registrado e dentro das condições.</p> : null}

      {comp.proposal ? <div className="b2p-note-box" role="status"><b>Proposta de alteração:</b> {comp.proposal.aspects.join(", ")} (versão {comp.proposal.version}). {fmtDateTime(comp.proposal.terms.startsAtMs)} → {fmtDateTime(comp.proposal.terms.endsAtMs)}. Nada muda até todos aceitarem.
        {view.needsProposalAnswer ? <div className="cmp-actions" style={{ marginTop: 8 }}>
          <button type="button" className="b2p-btn" data-v="primary" disabled={busy} onClick={() => void act(() => competitionService.respondProposal(comp.id, "accept"), "Resposta enviada.")}>Aceitar proposta</button>
          <button type="button" className="b2p-btn" data-v="ghost" disabled={busy} onClick={() => void act(() => competitionService.respondProposal(comp.id, "decline"), "Proposta recusada.")}>Recusar proposta</button></div> : null}</div> : null}

      {view.canRespond ? <div className="cmp-actions">
        <button type="button" className="b2p-btn" data-v="primary" disabled={busy} onClick={() => void act(() => competitionService.respond(comp.id, "accept"), "Convite aceito.")}>Aceitar</button>
        <button type="button" className="b2p-btn" data-v="ghost" disabled={busy} onClick={() => void act(() => competitionService.respond(comp.id, "decline"), "Convite recusado.")}>Recusar</button>
        <button type="button" className="b2p-btn" data-v="ghost" disabled={busy} onClick={() => setSheet("propose")}>Propor remarcação</button></div> : null}
      {view.managerAuthCompanyIds.map(companyId => <div className="b2p-note-box" key={companyId}>Autorize ou recuse a representação da sua empresa neste confronto.
        <div className="cmp-actions" style={{ marginTop: 8 }}><button type="button" className="b2p-btn" data-v="primary" disabled={busy} onClick={() => void act(() => competitionService.authorize(comp.id, companyId, "authorize"), "Representação autorizada.")}>Autorizar</button>
          <button type="button" className="b2p-btn" data-v="ghost" disabled={busy} onClick={() => void act(() => competitionService.authorize(comp.id, companyId, "deny"), "Representação recusada.")}>Recusar</button></div></div>)}
      {view.canPropose && !view.canRespond ? <div className="cmp-actions"><button type="button" className="b2p-btn" data-v="ghost" disabled={busy} onClick={() => setSheet("propose")}>Propor alteração (horário, condições)</button></div> : null}

      {view.canConfirmPresence ? <div className="cmp-form">
        <p className="cmp-note"><b>Confirme sua presença</b> e escolha o veículo da frota. Ele fica registrado na competição: só viagens com ele contam.</p>
        {view.presenceDone ? <p className="cmp-note">Presença confirmada com {me?.vehicle?.name}{me?.vehicle?.plate ? ` (${me.vehicle.plate})` : ""}. Você pode trocar o veículo até o início.</p> : null}
        <label className="cmp-field"><span>Veículo</span><select className="cmp-select" value={vehicleId} onChange={event => setVehicleId(event.target.value)}><option value="">Escolha um veículo</option>{myVehicles.map(v => <option key={v.id} value={v.id}>{v.name}{v.plate ? ` · ${v.plate}` : ""}</option>)}</select></label>
        {!myVehicles.length ? <p className="cmp-note" data-tone="warn">Nenhum veículo disponível na frota carregada. Troque para a empresa que você representa e tente de novo.</p> : null}
        <button type="button" className="b2p-btn" data-v="primary" data-block="1" disabled={busy || !vehicleId} onClick={() => void act(() => competitionService.confirmPresence(comp.id, vehicleId), "Presença confirmada.")}>Confirmar presença</button></div> : null}

      {canJoin ? <div className="cmp-form">
        <p className="cmp-note">{event?.mode === "sponsored" ? "Evento gratuito patrocinado: participar não exige passe." : "Evento com taxa pelo serviço de organização: um passe seu fica reservado e só é utilizado quando o evento começa. Se o evento não acontecer, o passe volta."}</p>
        <button type="button" className="b2p-btn" data-v="primary" data-block="1" disabled={busy} onClick={() => void act(() => competitionService.join(comp.id), "Inscrição feita.")}>Inscrever-me ({comp.participantIds.length}/{event?.capacity})</button></div> : null}
      {isEvent && joined && preStart ? <div className="cmp-actions"><button type="button" className="b2p-btn" data-v="ghost" disabled={busy} onClick={() => void act(() => competitionService.leave(comp.id), "Você saiu do evento.")}>Sair do evento</button></div> : null}
      {isEvent && !joined && full && comp.status === "invited" ? <p className="cmp-note">Todas as vagas foram preenchidas.</p> : null}
      {(view.canCancel || (isEvent && organization && (preStart || comp.status === "draft"))) ? <div className="cmp-actions"><button type="button" className="b2p-btn" data-v="danger" disabled={busy} onClick={() => void act(() => isEvent ? competitionService.cancelEvent(comp.id) : competitionService.cancel(comp.id), "Cancelado. O passe foi liberado.")}>Cancelar {isEvent ? "evento" : "desafio"}</button></div> : null}
      {isEvent && organization && comp.status === "draft" ? <div className="cmp-actions"><button type="button" className="b2p-btn" data-v="primary" disabled={busy} onClick={() => void act(() => competitionService.publishEvent(comp.id), "Evento publicado.")}>Publicar evento</button></div> : null}
    </Section>

    {isEvent && event ? <Section title="Evento oficial">
      <dl className="cmp-facts"><div><dt>Vagas</dt><dd>{comp.participantIds.length} de {event.capacity}</dd></div><div><dt>Formato</dt><dd>{event.mode === "sponsored" ? "Gratuito patrocinado" : "Com taxa pelo serviço"}</dd></div>
        {event.mode === "fee" ? <div><dt>Taxa (passe)</dt><dd>{event.feeCents != null ? formatMoneyCents(event.feeCents) : "Não informado"}</dd></div> : null}
        {event.mode === "sponsored" && event.prize ? <><div><dt>Prêmio total</dt><dd>{formatMoneyCents(event.prize.totalCents)}</dd></div><div><dt>Patrocinador</dt><dd>{event.prize.sponsorName || "Não informado"}</dd></div><div data-wide="1"><dt>Divisão</dt><dd>{event.prize.shares.map((s, i) => `${i + 1}º ${s}%`).join(" · ")}</dd></div></> : null}
        {event.description ? <div data-wide="1"><dt>Sobre</dt><dd>{event.description}</dd></div> : null}</dl>
      {event.mode === "fee" ? <p className="cmp-note">Evento com taxa pelo serviço de organização: não há premiação em dinheiro, e as taxas dos participantes não formam prêmio.</p> : null}
    </Section> : null}

    <Section title="Participantes" count={comp.participantIds.length}><ParticipantsList c={comp} uid={uid} progress={showProgress ? progress : undefined} onProfile={profile} /></Section>
    <Section title="Condições e horário"><Conditions c={comp} /></Section>

    {showProgress ? <Section title={result ? "Resultado" : "Progresso"} action={comp.status === "live" && me ? <button type="button" className="b2p-btn" data-v="text" data-size="sm" disabled={busy} onClick={() => void act(() => competitionService.syncProgress(comp.id), "Contagem atualizada.")}><RefreshCw size={14} aria-hidden="true" />Atualizar</button> : undefined}>
      <ProgressList c={comp} progress={progress} />
      <h3 className="b2p-group-h" style={{ marginTop: 6 }}>{result ? (result.status === "final" ? "Classificação final (homologada)" : "Classificação do resultado preliminar") : "Classificação provisória"}</h3>
      <StandingList standing={standing} goal={comp.terms.tripGoal} provisional={!result} />
      {result ? <p className="cmp-note">{result.tie ? "Empate na liderança: registrado como empate." : result.winnerIds.length ? `Vencedor: ${standing.find(s => s.outcome === "win")?.label}.` : "Sem vencedor."}{comp.resultByUid[uid] ? ` Seu resultado: ${OUTCOME_LABEL[comp.resultByUid[uid]]}.` : ""}</p> : <p className="cmp-note">Progresso, classificação e resultado usam a mesma contagem de viagens válidas. Atualizado {progress.updatedAtMs ? fmtDateTime(progress.updatedAtMs) : "ainda sem registros"}.</p>}
      {comp.status === "live" && Object.values(progress.members).some(r => r.awaiting > 0) ? <p className="cmp-note">Há registros aguardando conferência: o resultado só é publicado depois que forem conferidos (até 6 horas depois do fim).</p> : null}
    </Section> : null}

    {result && ["preliminary", "review", "completed"].includes(comp.status) ? <Section title="Contestação e homologação">
      {comp.status === "preliminary" ? <p className="cmp-note">Resultado preliminar publicado em {fmtDateTime(result.publishedAtMs)}. {contestOpen ? `Você pode contestar até ${fmtDateTime(result.contestUntilMs)} (24 horas).` : "O prazo de contestação terminou."}</p> : null}
      {comp.status === "review" ? <p className="cmp-note">Prazo de contestação encerrado. Aguardando a homologação por um responsável sem conflito de interesse.</p> : null}
      {comp.status === "completed" ? <p className="cmp-note">Resultado homologado em {fmtDateTime(result.homologatedAtMs || 0)}. Já conta no histórico e nas estatísticas dos perfis.</p> : null}
      {result.contests.map(contest => <div className="b2p-note-box" key={contest.id}><b>{contest.status === "open" ? "Contestação aberta" : "Contestação resolvida"}</b> · {fmtDateTime(contest.atMs)}<br />{contest.reason}{contest.decision ? <><br /><i>{contest.decision}</i></> : null}
        {organization && contest.status === "open" ? <div className="cmp-actions" style={{ marginTop: 8 }}>
          <button type="button" className="b2p-btn" data-v="ghost" disabled={busy} onClick={() => void act(() => competitionService.resolveContest(comp.id, contest.id, "dismiss"), "Contestação encerrada.")}>Manter resultado</button>
          <button type="button" className="b2p-btn" data-v="ghost" disabled={busy} onClick={() => void act(() => competitionService.resolveContest(comp.id, contest.id, "recompute"), "Apuração refeita.")}>Refazer apuração</button></div> : null}</div>)}
      {view.canContest ? <button type="button" className="b2p-btn" data-v="ghost" data-block="1" disabled={busy} onClick={() => setSheet("contest")}>Contestar resultado</button> : null}
      {view.contestedByMe ? <p className="cmp-note">Sua contestação está aguardando análise.</p> : null}
      {organization && ["preliminary", "review"].includes(comp.status) ? <button type="button" className="b2p-btn" data-v="primary" data-block="1" disabled={busy || contestOpen} onClick={() => void act(() => competitionService.homologate(comp.id), "Resultado homologado.")}>{contestOpen ? "Homologar (após as 24 h)" : "Homologar resultado"}</button> : null}
    </Section> : null}

    {comp.acceptedVersions.length ? <Section title="Versões aceitas"><div className="cmp-versions">{comp.acceptedVersions.map(v => <span key={v.version}>Versão {v.version} aceita por {v.acceptedBy.length} {v.acceptedBy.length === 1 ? "pessoa" : "pessoas"} em {fmtDateTime(v.atMs)}</span>)}</div></Section> : null}
    <p className="cmp-note">{STATUS_LABEL[comp.status].text}. Alterar horário, participantes ou condições exige novo aceite de todos.</p>

    {sheet === "propose" ? <ProposeSheet comp={comp} onClose={() => setSheet("")} /> : null}
    {sheet === "contest" ? <ContestSheet comp={comp} onClose={() => setSheet("")} /> : null}
  </>, comp.title, `${STATUS_LABEL[comp.status].text} · ${MODALITY_LABEL[comp.modality]}`);
}

function ProposeSheet({ comp, onClose }: { comp: Competition; onClose: () => void }) {
  const t = comp.terms;
  const [starts, setStarts] = useState(msToBrtInput(t.startsAtMs)), [ends, setEnds] = useState(msToBrtInput(t.endsAtMs)), [goal, setGoal] = useState(String(t.tripGoal));
  const [trailer, setTrailer] = useState(t.transport.trailerRule), [cargo, setCargo] = useState(t.transport.cargoType), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const send = async () => {
    setBusy(true); setError("");
    try { await competitionService.propose(comp.id, { tripGoal: Number(goal), startsAtMs: brtToMs(starts), endsAtMs: brtToMs(ends), transport: { cargoType: cargo, notes: t.transport.notes, trailerRule: trailer } }); toast.success("Proposta enviada. Todos precisam aceitar."); onClose(); }
    catch (e) { setError(competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  return <Sheet title="Propor alteração" subtitle="Nada muda até todos aceitarem. O passe continua vinculado." onClose={onClose}>
    <div className="cmp-form">
      <div className="cmp-two cmp-dates"><label className="cmp-field"><span>Início (Brasília)</span><input className="cmp-input" type="datetime-local" value={starts} onChange={e => setStarts(e.target.value)} /></label><label className="cmp-field"><span>Fim (Brasília)</span><input className="cmp-input" type="datetime-local" value={ends} onChange={e => setEnds(e.target.value)} /></label></div>
      <div className="cmp-two"><label className="cmp-field"><span>Meta de viagens</span><input className="cmp-input" type="number" min={1} max={500} value={goal} onChange={e => setGoal(e.target.value)} /></label>
        <label className="cmp-field"><span>Reboque</span><select className="cmp-select" value={trailer} onChange={e => setTrailer(e.target.value as typeof trailer)}><option value="any">Qualquer</option><option value="required">Obrigatório</option><option value="none">Não permitido</option></select></label></div>
      <label className="cmp-field"><span>Tipo de carga (opcional)</span><input className="cmp-input" value={cargo} maxLength={80} onChange={e => setCargo(e.target.value)} /></label>
      {error ? <p className="cmp-note" data-tone="bad" role="alert">{error}</p> : null}
      <button type="button" className="b2p-btn" data-v="primary" data-block="1" disabled={busy} onClick={() => void send()}>{busy ? "Enviando…" : "Enviar proposta"}</button>
    </div>
  </Sheet>;
}

function ContestSheet({ comp, onClose }: { comp: Competition; onClose: () => void }) {
  const [reason, setReason] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const send = async () => { setBusy(true); setError(""); try { await competitionService.contest(comp.id, reason); toast.success("Contestação enviada."); onClose(); } catch (e) { setError(competitionErrorMessage(e)); } finally { setBusy(false); } };
  return <Sheet title="Contestar resultado" subtitle="Você tem 24 horas após a publicação do resultado preliminar." onClose={onClose}>
    <div className="cmp-form"><label className="cmp-field"><span>Motivo (mínimo 10 caracteres)</span><textarea className="cmp-textarea" value={reason} maxLength={400} onChange={e => setReason(e.target.value)} /></label>
      {error ? <p className="cmp-note" data-tone="bad" role="alert">{error}</p> : null}
      <button type="button" className="b2p-btn" data-v="primary" data-block="1" disabled={busy || reason.trim().length < 10} onClick={() => void send()}>{busy ? "Enviando…" : "Enviar contestação"}</button></div>
  </Sheet>;
}
