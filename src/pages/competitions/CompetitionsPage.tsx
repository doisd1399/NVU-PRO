import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { HandCoins, Plus, Search, Settings2, Ticket } from "lucide-react";
import type { DocumentSnapshot } from "firebase/firestore";
import { useOperationalStore, useSessionStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { resolveSimulatorDisplayLabel } from "../../lib/simulatorOptions";
import { searchDirectory, type DirectoryResult } from "../../services/chatDirectoryService";
import { competitionService, type HistoryFilters } from "../../services/competitionService";
import {
  MODALITY_LABEL, OUTCOME_LABEL, competitionErrorMessage, competitionPath, sponsorLink,
  type Competition, type Modality, type Outcome,
} from "../../lib/competitions";
import { LogoContext, PageHeader, Section, Tabs } from "../../components/partnerships/shared";
import { CompetitionRow, OfflineBanner, PassSummary, Person, isOnlineNow, useOnline } from "../../components/competitions/CompetitionParts";
import { BuyPassesSheet, EventEditorSheet, SettingsSheet } from "../../components/competitions/CompetitionSheets";
import { CompetitionPrizesSection } from "../../components/competitions/CompetitionPrizesSection";
import { useCompetitionsData } from "./useCompetitionsData";
import "../../components/VoiceAssistantSettings.css";
import "../../components/competitions/Competitions.css";

type Tab = "desafios" | "eventos" | "historico";
const PERIODS = [["", "Todo o período"], ["30", "Últimos 30 dias"], ["90", "Últimos 90 dias"]] as const;

/** A pessoa tem marca de Sênior no perfil? Só mostra o painel da organização; quem decide é sempre o servidor. */
export const looksLikeOrganization = (user: { role?: string; roles?: string[] } | null | undefined): boolean => Boolean(user && (user.role === "senior" || (Array.isArray(user.roles) && user.roles.includes("senior"))));

/** Competições: Desafios, Eventos e Histórico, no padrão visual da Central de gestão. */
export default function CompetitionsPage() {
  const navigate = useNavigate();
  const { currentUser, activeRole } = useSessionStore();
  const { activeCompanyId, companies, allCompanies } = useCompanyStore();
  const { simulators } = useOperationalStore();
  const uid = String(currentUser?.id || ""), role: "admin" | "driver" = activeRole === "admin" ? "admin" : "driver", organization = looksLikeOrganization(currentUser as never);
  const company = companies.find(item => item.id === activeCompanyId) || allCompanies.find(item => item.id === activeCompanyId);
  const data = useCompetitionsData(uid, organization);
  const [tab, setTab] = useState<Tab>("desafios");
  const [sheet, setSheet] = useState<"" | "passes" | "settings" | "event">("");
  const [editing, setEditing] = useState<Competition | undefined>();
  const online = useOnline();
  const settings = data.settings;
  const open = (c: Competition) => navigate(competitionPath(role, c.id));

  // ───── Desafios ─────
  const challenges = useMemo(() => data.mine.filter(c => c.kind === "challenge"), [data.mine]);
  const needsMe = challenges.filter(c => (c.members[uid]?.response === "pending" && c.status === "invited") || Boolean(c.proposal && !c.proposal.acceptances[uid] && (c.members[uid] || c.invitedIds.includes(uid))));
  const live = challenges.filter(c => c.status === "live"), waiting = challenges.filter(c => ["invited", "confirmed"].includes(c.status) && !needsMe.includes(c)), results = challenges.filter(c => ["preliminary", "review"].includes(c.status));
  const [term, setTerm] = useState(""), [hits, setHits] = useState<DirectoryResult | null>(null), [searching, setSearching] = useState(false);
  useEffect(() => {
    if (term.trim().length < 2) { setHits(null); return; }
    let alive = true; setSearching(true);
    const timer = window.setTimeout(() => { searchDirectory(term, uid).then(result => { if (alive) setHits(result); }, () => { if (alive) setHits({ people: [], companies: [] }); }).finally(() => { if (alive) setSearching(false); }); }, 350);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [term, uid]);
  const profile = (kind: "driver" | "company", id: string) => navigate(`/${role}/competicoes/perfil/${kind}/${encodeURIComponent(id)}`);
  const challenge = (target: { kind: "driver" | "company"; id: string; name: string; photoURL: string }) => navigate(`/${role}/competicoes/novo`, { state: { opponent: target } });

  // ───── Eventos ─────
  const sponsorHref = sponsorLink(settings?.sponsorContact ?? null);
  const eventRows = useMemo(() => [...data.events].sort((a, b) => b.terms.startsAtMs - a.terms.startsAtMs), [data.events]);

  // ───── Histórico (paginado) ─────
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
  useEffect(() => { if (tab === "historico") void loadHistory(true); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [tab, uid, queryFilters]);
  const historyRows = history.rows.filter(c => !filters.outcome || c.resultByUid[uid] === filters.outcome);
  const simulatorOptions = (simulators as { id?: string; name?: string }[]).filter(s => s.id);

  const logoById = useMemo(() => new Map(allCompanies.map(item => [item.id, String(item.logoUrl || item.logoURL || item.companyLogoURL || "")])), [allCompanies]);
  const logoValue = useMemo(() => ({ logo: (id: string) => logoById.get(id) || "", viewerId: uid, driverPhoto: () => "" }), [logoById, uid]);
  const companyName = String(company?.companyName || company?.fleetName || "");
  const simulatorLabel = company ? resolveSimulatorDisplayLabel(company, simulators as never[], allCompanies) : "";

  return <LogoContext.Provider value={logoValue}><div className="nvu-central-page nvu-b2p"><div className="nvu-central-stack cmp-stack">
    <PageHeader title="Competições" description="Desafios, eventos e seu histórico." companyName={companyName} simulator={simulatorLabel} />
    {!online || data.fromCache ? <OfflineBanner /> : null}
    {data.error ? <p className="b2p-alert" role="alert">Não foi possível atualizar as competições agora.</p> : null}
    <Tabs<Tab> label="Competições" value={tab} onChange={setTab} items={[{ id: "desafios", label: "Desafios", count: needsMe.length, warn: true }, { id: "eventos", label: "Eventos" }, { id: "historico", label: "Histórico" }]} />

    {tab === "desafios" ? <>
      <Section title="Seus passes" action={<button type="button" className="b2p-btn" data-v="ghost" data-size="sm" onClick={() => setSheet("passes")}><Ticket size={15} aria-hidden="true" />Passes</button>}>
        <PassSummary passes={data.passes} />
        <div className="cmp-actions" style={{ marginTop: 10 }}><button type="button" className="b2p-btn" data-v="primary" onClick={() => navigate(`/${role}/competicoes/novo`)}><Plus size={16} aria-hidden="true" />Novo desafio</button></div>
      </Section>
      {needsMe.length ? <Section title="Aguardando sua resposta" count={needsMe.length}><div className="cmp-list">{needsMe.map(c => <CompetitionRow key={c.id} c={c} uid={uid} onOpen={() => open(c)} />)}</div></Section> : null}
      {live.length ? <Section title="Em andamento" count={live.length}><div className="cmp-list">{live.map(c => <CompetitionRow key={c.id} c={c} uid={uid} onOpen={() => open(c)} />)}</div></Section> : null}
      {waiting.length ? <Section title="Agendados e aguardando aceites" count={waiting.length}><div className="cmp-list">{waiting.map(c => <CompetitionRow key={c.id} c={c} uid={uid} onOpen={() => open(c)} />)}</div></Section> : null}
      {results.length ? <Section title="Resultado em conferência" count={results.length}><div className="cmp-list">{results.map(c => <CompetitionRow key={c.id} c={c} uid={uid} onOpen={() => open(c)} />)}</div></Section> : null}
      {!challenges.length ? <p className="cmp-empty">{data.ready ? "Você ainda não tem desafios. Consulte o perfil de um motorista ou empresa e toque em Desafiar." : "Carregando…"}</p> : null}
      <Section title="Consultar perfil competitivo">
        <label className="cmp-field"><span>Nome do motorista ou da empresa</span>
          <div style={{ position: "relative" }}><Search size={16} aria-hidden="true" style={{ position: "absolute", left: 12, top: 13, opacity: .6 }} /><input className="cmp-input" style={{ paddingLeft: 34 }} value={term} onChange={event => setTerm(event.target.value)} placeholder="Digite ao menos 2 letras" /></div></label>
        {searching ? <p className="cmp-note">Buscando…</p> : null}
        {hits && !hits.people.length && !hits.companies.length && !searching ? <p className="cmp-note">Ninguém encontrado com esse nome.</p> : null}
        {hits ? <div>{[...hits.people, ...hits.companies].slice(0, 12).map(t => <div className="cmp-search-hit" key={`${t.kind}-${t.id}`}>
          <Person name={t.name} photoURL={t.photoURL} uid={t.id} /><div className="cmp-person-id"><strong>{t.name}</strong><small>{t.subtitle || (t.kind === "driver" ? "Motorista" : "Empresa")}</small></div>
          <div className="cmp-actions"><button type="button" className="b2p-btn" data-v="ghost" data-size="sm" onClick={() => profile(t.kind, t.id)}>Perfil</button><button type="button" className="b2p-btn" data-v="primary" data-size="sm" onClick={() => challenge({ kind: t.kind, id: t.id, name: t.name, photoURL: t.photoURL })}>Desafiar</button></div></div>)}</div> : null}
        <div className="cmp-actions"><button type="button" className="b2p-btn" data-v="text" onClick={() => profile("driver", uid)}>Ver meu perfil competitivo</button>{role === "admin" && activeCompanyId ? <button type="button" className="b2p-btn" data-v="text" onClick={() => profile("company", activeCompanyId)}>Ver o da empresa</button> : null}</div>
      </Section>
    </> : null}

    {tab === "eventos" ? <>
      <Section title="Eventos oficiais">
        <p className="cmp-note">Eventos da NVU para 5 ou 10 participantes. Vence quem tiver mais viagens válidas no período. {eventRows.some(e => e.event?.mode === "sponsored") ? "Eventos patrocinados são gratuitos e têm prêmio fixo já financiado." : ""}</p>
        {eventRows.length ? <div className="cmp-list">{eventRows.map(c => <CompetitionRow key={c.id} c={c} uid={uid} onOpen={() => open(c)} />)}</div> : <p className="cmp-empty">{data.ready ? "Nenhum evento publicado no momento." : "Carregando…"}</p>}
      </Section>
      {organization ? <Section title="Organização" action={<button type="button" className="b2p-btn" data-v="ghost" data-size="sm" onClick={() => setSheet("settings")}><Settings2 size={15} aria-hidden="true" />Configurar</button>}>
        <div className="cmp-actions"><button type="button" className="b2p-btn" data-v="primary" onClick={() => { setEditing(undefined); setSheet("event"); }}><Plus size={16} aria-hidden="true" />Novo evento</button></div>
        {data.drafts.length ? <div className="cmp-list" style={{ marginTop: 10 }}>{data.drafts.map(c => <CompetitionRow key={c.id} c={c} uid={uid} onOpen={() => { setEditing(c); setSheet("event"); }} />)}</div> : null}
        <p className="cmp-note">Só a organização global da NVU cria, edita e publica eventos. Ser administrador de uma empresa não concede essa permissão.</p>
      </Section> : null}
      <Section title="Patrocínio">
        <p className="cmp-note">Quer patrocinar um evento? A negociação é feita diretamente com a organização da NVU; o patrocinador não publica eventos.</p>
        {sponsorHref ? <a className="b2p-btn" data-v="primary" data-block="1" href={sponsorHref} target="_blank" rel="noopener noreferrer"><HandCoins size={16} aria-hidden="true" />Quero patrocinar</a>
          : <><button type="button" className="b2p-btn" data-v="primary" data-block="1" disabled><HandCoins size={16} aria-hidden="true" />Quero patrocinar</button><p className="cmp-note" data-tone="warn">O contato oficial de patrocínio ainda não foi configurado pela organização.</p></>}
      </Section>
    </> : null}

    {tab === "historico" ? <>
      <CompetitionPrizesSection />
      <Section title="Competições concluídas">
        <div className="cmp-filters">
          <label className="cmp-field"><span>Modalidade</span><select className="cmp-select" value={filters.modality} onChange={e => setFilters(f => ({ ...f, modality: e.target.value as Modality | "" }))}><option value="">Todas</option>{(Object.keys(MODALITY_LABEL) as Modality[]).map(m => <option key={m} value={m}>{MODALITY_LABEL[m]}</option>)}</select></label>
          <label className="cmp-field"><span>Simulador</span><select className="cmp-select" value={filters.simulatorId} onChange={e => setFilters(f => ({ ...f, simulatorId: e.target.value }))}><option value="">Todos</option>{simulatorOptions.map(s => <option key={String(s.id)} value={String(s.id)}>{String(s.name || s.id)}</option>)}</select></label>
          <label className="cmp-field"><span>Período</span><select className="cmp-select" value={filters.period} onChange={e => setFilters(f => ({ ...f, period: e.target.value as typeof f.period }))}>{PERIODS.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</select></label>
          <label className="cmp-field"><span>Resultado</span><select className="cmp-select" value={filters.outcome} onChange={e => setFilters(f => ({ ...f, outcome: e.target.value as Outcome | "" }))}><option value="">Todos</option>{(Object.keys(OUTCOME_LABEL) as Outcome[]).map(o => <option key={o} value={o}>{OUTCOME_LABEL[o]}</option>)}</select></label>
        </div>
        {history.error ? <p className="cmp-note" data-tone="bad" role="alert">{history.error}</p> : null}
        {historyRows.length ? <div className="cmp-list">{historyRows.map(c => <CompetitionRow key={c.id} c={c} uid={uid} onOpen={() => open(c)} />)}</div> : <p className="cmp-empty">{history.loading ? "Carregando…" : "Nenhuma competição encontrada com esses filtros."}</p>}
        {!history.done && history.rows.length ? <button type="button" className="b2p-btn" data-v="ghost" data-block="1" disabled={history.loading} onClick={() => void loadHistory(false)}>{history.loading ? "Carregando…" : "Carregar mais"}</button> : null}
        <p className="cmp-note">Só resultados homologados entram nas estatísticas do perfil.</p>
      </Section>
    </> : null}

    {sheet === "passes" ? <BuyPassesSheet settings={settings} isOrganization={organization} passes={data.passes} onClose={() => setSheet("")} /> : null}
    {sheet === "settings" ? <SettingsSheet settings={settings} onClose={() => setSheet("")} /> : null}
    {sheet === "event" ? <EventEditorSheet event={editing} onClose={() => setSheet("")} /> : null}
  </div></div></LogoContext.Provider>;
}
