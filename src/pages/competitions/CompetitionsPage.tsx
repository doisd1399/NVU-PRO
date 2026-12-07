import React, { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useArenaBack } from "../../lib/arenaNav";
import { Award, CalendarDays, ChevronDown, Swords, Ticket, Wallet, Warehouse } from "lucide-react";
import type { DocumentSnapshot } from "firebase/firestore";
import { useOperationalStore, useSessionStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { competitionService, type CompetitiveProfile, type HistoryFilters } from "../../services/competitionService";
import { MODALITY_LABEL, OUTCOME_LABEL, competitionErrorMessage, formatMoneyCents, competitionPath, passCounts, sponsorLink, type Competition, type Modality, type Outcome, type PassOrder } from "../../lib/competitions";
import { OfflineBanner, useOnline, useSimulatorLabel } from "../../components/competitions/CompetitionParts";
import {
  ARENA_NAME, ArenaButton, ArenaShell, CalendarItem, ChallengeCard, Chips, Cover, Empty, MonthGroups, Note, RadarSearch, Section, SectionTiles, State, Tile, Tiles, dayOf, hourText, monthShort, sceneFor, spanParts, timeSpan, useNow, versusText,
  type ArenaTab,
} from "../../components/competitions/ArenaParts";
import { PickerField } from "../../components/competitions/PickerField";
import { ProfileScreen } from "../../components/competitions/ProfileScreen";
import { ArenaCinematicHero } from "../../components/competitions/ArenaCinematicHero";
import { PassObtainedScreen, type PassObtainedInfo } from "../../components/competitions/PassObtained";
import { PassCheckoutScreen } from "../../components/competitions/PassCheckout";
import { CompetitionPrizesSection } from "../../components/competitions/CompetitionPrizesSection";
import { DestaquesView, GaragemView, PagamentoView, PasseView, SECTION_TITLE, TransporteView, VeiculoView, relevantCompetitions, type SectionView } from "./ArenaSections";
import { useCompetitionsData } from "./useCompetitionsData";
import { prefetchMoneyConfig } from "./useMoneyConfig";
import { prefetchGarage } from "../../components/competitions/garage";
import { looksLikeOrganization, useOrganization } from "./useOrganization";
import "../../components/VoiceAssistantSettings.css";

export { looksLikeOrganization };
type View = ArenaTab | "historico" | SectionView;
type CalendarFilter = "proximas" | "andamento" | "concluidas";
type ChallengeFilter = "convites" | "ativos" | "agendados";
type HistoryKind = "todas" | "eventos" | "desafios";
const PERIODS = [["", "Todo o período"], ["30", "Últimos 30 dias"], ["90", "Últimos 90 dias"]] as const;

/** Situação do evento em uma frase curta, como no calendário: "inscrições abertas", "vagas completas", "em andamento"… */
function eventState(c: Competition, joined: boolean): string {
  const full = Boolean(c.event && c.participantIds.length >= c.event.capacity), left = c.event ? c.event.capacity - c.participantIds.length : 0;
  const prize = c.event?.mode === "sponsored" && c.event.prize ? ` · prêmio ${formatMoneyCents(c.event.prize.totalCents)}` : c.event?.mode === "pot" ? ` · inscrição ${formatMoneyCents(c.event.entryCents)}` : "";
  if (c.status === "invited") return `${joined ? "você está dentro" : full ? "vagas completas" : `${left} ${left === 1 ? "vaga" : "vagas"}`}${prize}`;
  if (c.status === "confirmed") return c.money && !full ? `confirmado · ${left} ${left === 1 ? "vaga" : "vagas"}${prize}` : "confirmado";
  if (c.status === "live") return "em andamento";
  if (c.status === "preliminary" || c.status === "review") return "resultado em conferência";
  if (c.status === "draft") return "rascunho";
  return c.status === "completed" ? "concluído" : "encerrado";
}

/** Arena NVU: Início (com as seções), Eventos, Desafios e Perfil; Garagem, Destaques, Transporte, Veículo, Passe e Pagamento abrem a partir do Início. */
export default function CompetitionsPage() {
  const navigate = useNavigate();
  const { currentUser, activeRole } = useSessionStore();
  const { activeCompanyId } = useCompanyStore();
  const { simulators } = useOperationalStore();
  const label = useSimulatorLabel();
  const uid = String(currentUser?.id || ""), role: "admin" | "driver" = activeRole === "admin" ? "admin" : "driver", organization = useOrganization();
  const data = useCompetitionsData(uid, organization);
  // Esquenta o que a criação do desafio usa (Garagem e configuração): "Novo desafio" abre sem esperar o servidor.
  useEffect(() => { if (!uid) return; prefetchGarage(uid); prefetchMoneyConfig(uid); }, [uid]);
  // A tela aberta fica no endereço (?v=): voltar da sala, do perfil ou do Android devolve para a MESMA tela.
  // O Início é a base da Arena: o que se abre a partir dele EMPILHA (o voltar da interface e o do Android retornam ao Início, nunca ao
  // painel do motorista); trocar de aba já fora do Início SUBSTITUI (o histórico não cresce); seções e histórico abertos de uma aba empilham.
  const [params, setParams] = useSearchParams(), goBack = useArenaBack(), location = useLocation();
  const TAB_VIEWS: View[] = ["calendario", "desafios", "perfil"];
  const VIEWS: View[] = ["inicio", "calendario", "desafios", "perfil", "historico", "garagem", "destaques", "transporte", "veiculo", "passe", "pagamento"];
  const asked = params.get("v") as View | null, view: View = asked && VIEWS.includes(asked) ? asked : "inicio";
  const overHome = Boolean((location.state as { arenaHome?: boolean } | null)?.arenaHome);
  const setView = (next: View) => {
    if (next === view) return;
    if (next === "inicio") { if (overHome) navigate(-1); else setParams({}, { replace: true }); return; }
    const tab = TAB_VIEWS.includes(next);
    if (view === "inicio") { setParams({ v: next }, { state: { arenaHome: true } }); return; }   // sai do Início: empilha sobre ele
    if (tab && overHome) { setParams({ v: next }, { replace: true, state: { arenaHome: true } }); return; } // aba ↔ aba: troca no lugar
    setParams({ v: next }, { state: { arenaHome: false } });                                           // mais fundo (seção, histórico): empilha
  };
  const [sheet, setSheet] = useState<"" | "passes">(""), [obtained, setObtained] = useState<PassObtainedInfo | null>(null);
  const [openOrders, setOpenOrders] = useState<PassOrder[]>([]), [resume, setResume] = useState<PassOrder | null>(null);
  // Pix da pessoa ainda em aberto (aguardando pagamento ou conferência da NVU): aparece na seção Passe e reabre a tela do Pix.
  useEffect(() => { if (!uid) return; return competitionService.subscribeMyOpenOrders(uid, { onData: rows => setOpenOrders(rows), onError: () => setOpenOrders([]) }); }, [uid]);
  const online = useOnline(), now = useNow();
  const settings = data.settings, passes = passCounts(data.passes);
  const open = (c: Competition) => navigate(competitionPath(role, c.id));
  const SECTIONS: SectionView[] = ["garagem", "destaques", "transporte", "veiculo", "passe", "pagamento"];
  const sectionView = SECTIONS.includes(view as SectionView) ? view as SectionView : null;
  const nav = { value: (view === "historico" ? "perfil" : sectionView ? "inicio" : view) as ArenaTab, onChange: (tab: ArenaTab) => setView(tab) };

  // ───── números do piloto (homologados, pelo perfil competitivo) ─────
  const [stats, setStats] = useState<CompetitiveProfile["stats"]>(null), [statsReady, setStatsReady] = useState(false);
  useEffect(() => {
    if (!uid) return;
    let alive = true;
    competitionService.profile("driver", uid).then(row => { if (alive) { setStats(row?.stats ?? null); setStatsReady(true); } }, () => { if (alive) setStatsReady(true); });
    return () => { alive = false; };
  }, [uid]);

  // ───── agrupamentos ─────
  const challenges = useMemo(() => data.mine.filter(c => c.kind === "challenge"), [data.mine]);
  const needsMe = challenges.filter(c => (c.members[uid]?.response === "pending" && c.status === "invited") || Boolean(c.proposal && !c.proposal.acceptances[uid] && (c.members[uid] || c.invitedIds.includes(uid))));
  const live = data.mine.filter(c => c.status === "live");
  const waiting = challenges.filter(c => ["invited", "confirmed"].includes(c.status) && !needsMe.includes(c)), conference = challenges.filter(c => ["preliminary", "review"].includes(c.status));
  const eventRows = useMemo(() => [...data.events].sort((a, b) => a.terms.startsAtMs - b.terms.startsAtMs), [data.events]);
  const sponsorHref = sponsorLink(settings?.sponsorContact ?? null);

  // ───── próxima largada ─────
  const next = useMemo(() => data.mine.filter(c => c.status === "live" || ((c.status === "invited" || c.status === "confirmed") && c.members[uid] && c.members[uid].response !== "declined" && c.terms.endsAtMs > now))
    .sort((a, b) => Number(b.status === "live") - Number(a.status === "live") || a.terms.startsAtMs - b.terms.startsAtMs)[0], [data.mine, uid, now]);
  const openEvent = !next ? eventRows.find(e => e.status === "invited" && e.terms.startsAtMs > now && !e.members[uid]) : undefined;

  // ───── filtros ─────
  const [calendar, setCalendar] = useState<CalendarFilter>("proximas"), [challengeFilter, setChallengeFilter] = useState<ChallengeFilter | "">("");
  const activeChallengeFilter: ChallengeFilter = challengeFilter || (needsMe.length ? "convites" : "ativos");
  const calendarRows = useMemo(() => {
    const keep = (c: Competition) => calendar === "proximas" ? ["invited", "confirmed"].includes(c.status) : calendar === "andamento" ? ["live", "preliminary", "review"].includes(c.status) : c.status === "completed";
    const rows = eventRows.filter(keep);
    return calendar === "concluidas" ? [...rows].reverse() : rows;
  }, [eventRows, calendar]);
  const challengeRows = activeChallengeFilter === "convites" ? needsMe : activeChallengeFilter === "agendados" ? waiting : [...live.filter(c => c.kind === "challenge"), ...conference];

  // ───── histórico (paginado) ─────
  const [hkind, setHkind] = useState<HistoryKind>("todas"), [more, setMore] = useState(false);
  const [filters, setFilters] = useState<{ modality: Modality | ""; simulatorId: string; period: "" | "30" | "90"; outcome: Outcome | "" }>({ modality: "", simulatorId: "", period: "", outcome: "" });
  const [history, setHistory] = useState<{ rows: Competition[]; cursor: DocumentSnapshot | null; done: boolean; loading: boolean; error: string }>({ rows: [], cursor: null, done: false, loading: false, error: "" });
  const queryFilters = useMemo<HistoryFilters>(() => ({ modality: filters.modality, simulatorId: filters.simulatorId, ...(filters.period ? { fromMs: Date.now() - Number(filters.period) * 86_400_000 } : {}) }), [filters.modality, filters.simulatorId, filters.period]);
  const loadHistory = async (reset: boolean) => {
    if (!uid) return;
    setHistory(state => ({ ...(reset ? { rows: [], cursor: null, done: false } : state), loading: true, error: "" }));
    try {
      const page = await competitionService.loadHistory(uid, queryFilters, reset ? null : history.cursor);
      setHistory(state => ({ rows: reset ? page.rows : [...state.rows, ...page.rows], cursor: page.cursor, done: page.done, loading: false, error: "" }));
    } catch (error) { setHistory(state => ({ ...state, loading: false, error: competitionErrorMessage(error, "Não foi possível carregar o histórico.") })); }
  };
  useEffect(() => { if (view === "historico") void loadHistory(true); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [view, uid, queryFilters]);
  const historyRows = history.rows.filter(c => (hkind === "todas" || (hkind === "eventos" ? c.kind === "event" : c.kind === "challenge")) && (!filters.outcome || c.resultByUid[uid] === filters.outcome));
  const simulatorOptions = (simulators as { id?: string; name?: string }[]).filter(s => s.id);

  const sheets = <>
    {sheet === "passes" ? <PassCheckoutScreen settings={settings} passes={data.passes} resume={resume} onClose={() => { setSheet(""); setResume(null); }} onObtained={info => { setSheet(""); setResume(null); setObtained(info); }} /> : null}
    {obtained ? <PassObtainedScreen info={obtained} available={passes.available} onClose={() => setObtained(null)}
      primary={{ label: "Criar desafio", onClick: () => { setObtained(null); navigate(`/${role}/competicoes/novo`); } }} secondary={{ label: "Ver meus passes", onClick: () => { setObtained(null); setView("passe"); } }} /> : null}
  </>;
  const banners = <>{!online ? <OfflineBanner /> : null}{data.error ? <p className="arena-banner" role="alert">Não foi possível atualizar a Arena agora.</p> : null}</>;
  const passBar = <div className="arena-passbar" aria-label="Seus passes de organização"><Ticket size={20} aria-hidden="true" />
    <span className="arena-passbar-t"><b>{passes.available} {passes.available === 1 ? "passe disponível" : "passes disponíveis"}</b><small>{passes.reserved ? `${passes.reserved} reservado${passes.reserved === 1 ? "" : "s"} · ` : ""}O passe é usado só quando o desafio começa.</small></span>
    <ArenaButton size="sm" variant="outline" icon="none" onClick={() => setSheet("passes")}>{passes.available ? "Passes" : "Obter passe"}</ArenaButton></div>;

  // ───────────────────────── Seções (Garagem, Destaques, Transporte, Veículo, Passe, Pagamento) ─────────────────────────
  if (sectionView) {
    const rows = relevantCompetitions(data.mine, data.events, uid, now), copy = SECTION_TITLE[sectionView];
    return <ArenaShell title={copy.title} subtitle={copy.subtitle} onBack={() => goBack(() => setView("inicio"))} backLabel={ARENA_NAME} nav={nav}>
      {banners}
      {sectionView === "garagem" ? <GaragemView uid={uid} /> : null}
      {sectionView === "destaques" ? <DestaquesView events={data.events} now={now} onOpen={open} /> : null}
      {sectionView === "transporte" ? <TransporteView rows={rows} onOpen={open} /> : null}
      {sectionView === "veiculo" ? <VeiculoView rows={rows} uid={uid} onOpen={open} /> : null}
      {sectionView === "passe" ? <PasseView passes={data.passes} openOrders={openOrders} onBuy={() => { setResume(null); setSheet("passes"); }} onResume={order => { setResume(order); setSheet("passes"); }} /> : null}
      {sectionView === "pagamento" ? <PagamentoView passes={data.passes} onBuy={() => setSheet("passes")} /> : null}
      {sheets}
    </ArenaShell>;
  }

  // ───────────────────────── Perfil ─────────────────────────
  if (view === "perfil") return <><ProfileScreen kind="driver" id={uid} nav={nav} onHistory={() => setView("historico")} onGarage={() => setView("garagem")} />{sheets}</>;

  // ───────────────────────── Histórico ─────────────────────────
  if (view === "historico") return <ArenaShell title="Suas competições" subtitle="Resultados, prêmios e a ficha de cada disputa." onBack={() => goBack(() => setView("perfil"))} backLabel="Histórico" nav={nav}>
    {banners}
    <CompetitionPrizesSection />
    <Chips<HistoryKind> label="Tipo" value={hkind} onChange={setHkind} items={[{ id: "todas", label: "Todas" }, { id: "eventos", label: "Eventos" }, { id: "desafios", label: "Desafios" }]} />
    <button type="button" className="arena-more" aria-expanded={more} onClick={() => setMore(v => !v)}>Mais filtros<ChevronDown size={18} aria-hidden="true" style={{ transform: more ? "rotate(180deg)" : "none" }} /></button>
    {more ? <div className="arena-two">
      <PickerField label="Modalidade" value={filters.modality} onChange={v => setFilters(f => ({ ...f, modality: v as Modality | "" }))} options={[{ value: "", label: "Todas" }, ...(Object.keys(MODALITY_LABEL) as Modality[]).map(m => ({ value: m, label: MODALITY_LABEL[m] }))]} />
      <PickerField label="Simulador" value={filters.simulatorId} onChange={v => setFilters(f => ({ ...f, simulatorId: v }))} options={[{ value: "", label: "Todos" }, ...simulatorOptions.map(s => ({ value: String(s.id), label: String(s.name || s.id) }))]} />
      <PickerField label="Período" value={filters.period} onChange={v => setFilters(f => ({ ...f, period: v as typeof f.period }))} options={PERIODS.map(([v, text]) => ({ value: v, label: text }))} />
      <PickerField label="Resultado" value={filters.outcome} onChange={v => setFilters(f => ({ ...f, outcome: v as Outcome | "" }))} options={[{ value: "", label: "Todos" }, ...(Object.keys(OUTCOME_LABEL) as Outcome[]).map(o => ({ value: o, label: OUTCOME_LABEL[o] }))]} />
    </div> : null}
    {history.error ? <Note tone="bad">{history.error}</Note> : null}
    {historyRows.length ? <MonthGroups rows={historyRows} msOf={c => c.endedAtMs || c.terms.endsAtMs} render={c => {
      const outcome = c.resultByUid[uid], end = c.endedAtMs || c.terms.endsAtMs;
      return <CalendarItem key={c.id} ms={end} src={sceneFor(c)} title={c.title} meta={`${c.status === "completed" && outcome ? OUTCOME_LABEL[outcome] : "Resultado publicado"} · ${label(c.terms.simulatorId) || "Simulador não informado"}`} onOpen={() => open(c)} />;
    }} /> : <Empty title={history.loading ? "Carregando…" : "Nada por aqui"}>{history.loading ? "" : "Nenhuma competição encontrada com esses filtros."}</Empty>}
    {!history.done && history.rows.length ? <ArenaButton variant="outline" icon="none" disabled={history.loading} onClick={() => void loadHistory(false)}>{history.loading ? "Carregando…" : "Carregar mais"}</ArenaButton> : null}
    <Note>Só resultados homologados entram nas estatísticas do perfil.</Note>
    {sheets}
  </ArenaShell>;

  // ───────────────────────── Calendário ─────────────────────────
  if (view === "calendario") return <ArenaShell title="Eventos" subtitle="Eventos oficiais da NVU para 5 ou 10 participantes." nav={nav}>
    {banners}
    <Chips<CalendarFilter> label="Período" value={calendar} onChange={setCalendar} items={[{ id: "proximas", label: "Próximas" }, { id: "andamento", label: "Em andamento" }, { id: "concluidas", label: "Concluídas" }]} />
    {organization ? <Note>Eventos oficiais são criados, editados e publicados só pelo Painel Sênior › Opções › Arena NVU › Eventos. Depois de publicados, aparecem aqui para todos.</Note> : null}
    {calendarRows.length ? <MonthGroups rows={calendarRows} msOf={c => c.terms.startsAtMs} render={c => <CalendarItem key={c.id} ms={c.terms.startsAtMs} src={sceneFor(c)} title={c.title} meta={`${hourText(c.terms.startsAtMs)} · ${label(c.terms.simulatorId) || "Simulador não informado"} · ${eventState(c, Boolean(c.members[uid]))}`} onOpen={() => open(c)} />} />
      : <Empty title={data.ready ? "Nenhum evento por aqui" : "Carregando…"}>{data.ready ? (calendar === "proximas" ? "Nenhum evento publicado no momento. Quando a NVU abrir um, ele aparece aqui." : "Nada nesta lista ainda.") : ""}</Empty>}
    <Section title="Patrocínio">
      <Note>Quer patrocinar um evento? A negociação é feita diretamente com a organização da NVU; o patrocinador não publica eventos.</Note>
      {sponsorHref ? <ArenaButton variant="outline" href={sponsorHref}>Quero patrocinar</ArenaButton>
        : <><ArenaButton variant="outline" disabled>Quero patrocinar</ArenaButton><Note tone="warn">O contato oficial de patrocínio ainda não foi configurado pela organização.</Note>{organization ? <Note>O contato é definido no Painel Sênior › Opções › Arena NVU › Ajustes.</Note> : null}</>}
    </Section>
    {sheets}
  </ArenaShell>;

  // ───────────────────────── Desafios ─────────────────────────
  if (view === "desafios") return <ArenaShell title="Desafios" subtitle="Abra uma sala, entre numa ou chame um rival." nav={nav}>
    {banners}
    <Chips<ChallengeFilter> label="Situação" value={activeChallengeFilter} onChange={setChallengeFilter} items={[{ id: "convites", label: "Convites", count: needsMe.length }, { id: "ativos", label: "Ativos", count: live.filter(c => c.kind === "challenge").length + conference.length }, { id: "agendados", label: "Agendados", count: waiting.length }]} />
    {passBar}
    <ArenaButton variant="solid" icon="plus" onClick={() => navigate(`/${role}/competicoes/novo`)}>Criar desafio</ArenaButton>
    <ArenaButton variant="outline" icon="arrow" onClick={() => navigate(`/${role}/competicoes/salas`)}>Salas abertas</ArenaButton>
    {challengeRows.length ? challengeRows.map(c => <ChallengeCard key={c.id} c={c} uid={uid} now={now} onOpen={() => open(c)} />)
      : <Empty title={data.ready ? "Nada por aqui" : "Preparando a Arena…"}>{data.ready ? (activeChallengeFilter === "convites" ? "Nenhum convite esperando resposta." : activeChallengeFilter === "agendados" ? "Nenhum desafio marcado." : "Você não tem desafios em andamento. Crie um ou procure um rival abaixo.") : ""}</Empty>}
    <Section title="Convidar um adversário">
      <RadarSearch kind="any" selfId={uid} exclude={[uid]} placeholder="Procure um motorista ou empresa" onPick={target => navigate(`/${role}/competicoes/novo`, { state: { opponent: target } })} onProfile={target => navigate(`/${role}/competicoes/perfil/${target.kind}/${encodeURIComponent(target.id)}`)} />
      {role === "admin" && activeCompanyId ? <ArenaButton variant="outline" onClick={() => navigate(`/${role}/competicoes/perfil/company/${encodeURIComponent(activeCompanyId)}`)}>Perfil competitivo da empresa</ArenaButton> : null}
    </Section>
    {sheets}
  </ArenaShell>;

  // ───────────────────────── Início ─────────────────────────
  const target = next || openEvent, mine = target ? target.members[uid] : undefined;
  const targetButton = !target ? "" : target.status === "live" ? "Acompanhar" : mine?.response === "pending" ? "Responder convite" : target.kind === "event" ? (mine ? "Ver inscrição" : "Ver prova") : "Abrir sala";
  const sectionItems = [
    { id: "eventos", label: "Eventos", hint: "Calendário oficial", icon: <CalendarDays size={19} strokeWidth={1.6} aria-hidden="true" />, onClick: () => setView("calendario") },
    { id: "desafios", label: "Desafios", hint: "Chame um rival", icon: <Swords size={19} strokeWidth={1.6} aria-hidden="true" />, onClick: () => setView("desafios"), badge: needsMe.length },
    { id: "garagem", label: "Garagem", hint: "Favoritos e fotos", icon: <Warehouse size={19} strokeWidth={1.6} aria-hidden="true" />, onClick: () => setView("garagem") },
    { id: "destaques", label: "Destaques", hint: "Em rota e pódios", icon: <Award size={19} strokeWidth={1.6} aria-hidden="true" />, onClick: () => setView("destaques") },
    { id: "passe", label: "Passe", hint: `${passes.available} ${passes.available === 1 ? "disponível" : "disponíveis"}`, icon: <Ticket size={19} strokeWidth={1.6} aria-hidden="true" />, onClick: () => setView("passe") },
    { id: "pagamento", label: "Pagamento", hint: "Prêmios e saque", icon: <Wallet size={19} strokeWidth={1.6} aria-hidden="true" />, onClick: () => setView("pagamento") },
  ];
  // Área cinematográfica: só o fundo se move. Sobre a foto, só o essencial da próxima saída: a situação e o tempo,
  // uma linha (quem · quando · simulador) e um botão. O resto (modalidade, regras, aceites) fica na sala.
  const sim = target ? label(target.terms.simulatorId) : "";
  const heroPill = !target ? "" : target.status === "live" ? "Em andamento" : mine?.response === "pending" ? "Convite para você"
    : target.kind === "event" ? (mine ? "Você está inscrito" : "Evento oficial") : target.open && target.status === "invited" ? "Procurando adversário"
    : target.status === "confirmed" ? (mine && mine.presenceVersion === target.version && mine.vehicle ? "Presença confirmada" : "Confirme a presença") : "Aguardando aceites";
  const heroTone = !target ? "" : target.status === "live" || mine?.response === "pending" || (target.status === "confirmed" && !(mine && mine.presenceVersion === target.version && mine.vehicle)) ? "on" : "wait";
  const heroClock = !target ? null : target.status === "live" ? { label: "Termina em", ms: target.terms.endsAtMs - now } : target.terms.startsAtMs > now ? { label: "Começa em", ms: target.terms.startsAtMs - now } : null;
  const who = !target ? "" : target.kind === "event" ? target.title : target.status === "live" || !(target.open && target.status === "invited") ? versusText(target, uid) : "";
  // 1.0.673: quem · quando à esquerda e o simulador numa etiqueta à direita (antes tudo numa linha só, apertada entre a situação e o botão)
  const heroMeta = !target ? [] : [who, target.status === "live" ? "" : `${Number(dayOf(target.terms.startsAtMs))} ${monthShort(target.terms.startsAtMs)}`, target.status === "live" ? "" : hourText(target.terms.startsAtMs)].filter(Boolean);
  const hero = <ArenaCinematicHero>
    <div className="arena-cine-inner">
      <h1 className="arena-cine-title"><Swords aria-hidden="true" strokeWidth={1.6} />{ARENA_NAME}</h1>
      <div className="arena-cine-next" data-testid="arena-next">
        {target ? <>
          <div className="arena-cine-top"><span className="arena-cine-pill" data-tone={heroTone}><b aria-hidden="true" />{heroPill}</span>
            {heroClock ? <span className="arena-cine-clock"><small>{heroClock.label}</small><b>{spanParts(heroClock.ms).map(([n, u]) => <React.Fragment key={u}>{n}<i>{u}</i></React.Fragment>)}</b></span> : null}</div>
          <p className="arena-cine-meta"><span className="arena-cine-when">{heroMeta.map((part, i) => <React.Fragment key={i}>{i ? <span className="arena-cine-sep" aria-hidden="true"> · </span> : null}{part}</React.Fragment>)}</span>
            {sim ? <span className="arena-cine-sim">{heroMeta.length ? <span className="sr-only"> · </span> : null}{sim}</span> : null}</p>
          <ArenaButton variant="solid" onClick={() => open(target)}>{targetButton}</ArenaButton>
        </> : <>
          <strong className="arena-cine-headline">Nenhuma saída marcada</strong>
          <p className="arena-cine-text">Veja o calendário ou chame um rival.</p>
          <ArenaButton variant="solid" onClick={() => setView("calendario")}>Ver calendário</ArenaButton>
        </>}
      </div>
    </div>
  </ArenaCinematicHero>;
  return <ArenaShell className="arena-home" hero={hero} nav={nav}>
    {banners}
    <Section title="Seções"><SectionTiles items={sectionItems} /></Section>
    <Section title="Suas competições"><Tiles><Tile value={live.length} label="Em andamento" /><Tile value={stats ? stats.completed : statsReady ? 0 : "–"} label="Concluídas" /></Tiles></Section>
    {needsMe.length ? <Section title="Aguardando sua resposta" aside={<span>{needsMe.length}</span>}>{needsMe.map(c => <ChallengeCard key={c.id} c={c} uid={uid} now={now} onOpen={() => open(c)} />)}</Section> : null}
    <ArenaButton variant="outline" icon="plus" onClick={() => navigate(`/${role}/competicoes/novo`)}>Criar desafio</ArenaButton>
    {sheets}
  </ArenaShell>;
}

export { timeSpan, ARENA_NAME };
