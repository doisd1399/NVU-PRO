import React, { useCallback, useMemo, useState } from "react";
import { Banknote, Flag, History, Truck } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useSessionStore } from "../../../context/AppContext";
import type { Transport } from "../../../../functions/src/intelligenceModel";
import { driverOrderOf, type OperationalQueue, type QueueCatalog } from "../../../../functions/src/operationalQueueModel";
import { assistantRuntime } from "../../../lib/assistant/runtime";
import type { SituationCard } from "../../../lib/assistant/situation";
import { threadIdCompanyDriver } from "../../../lib/chat";
import { board, decisions as decide, firstName, missionPace, planOf, queuesOf, statusLine, type FollowGroup, type Person } from "../../../lib/intelligenceBoard";
import { useOverviewModel } from "../../AssistantOverview";
import { Sheet } from "../../AssistantPanels";
import { BatchMessageComposer } from "../../chat/BatchMessageComposer";
import { MessageComposer } from "../../chat/MessageComposer";
import { plural, type Draft } from "../missionDraft";
import { LinkRow } from "../parts";
import { ActivityView, useActivity } from "./Activity";
import { FollowView } from "./Follow";
import { HubSettings } from "./HubSettings";
import { HubShell, type HubTab } from "./HubShell";
import { CompanyWeek, TargetEditor } from "./TripGoals";
import { ManagerHome, type DecisionCard, type HomeHero } from "./ManagerHome";
import type { HubKit } from "./Missions";
import { nudgeCard } from "./people";
import { LoadingCard, askedRecently, listenNote, spokenText, useCompanyJobs, useNow, useStar } from "./shared";

export type HubArea = "home" | "missions" | "activity";
const TABS: HubTab<HubArea>[] = [{ id: "home", label: "Intelligence" }, { id: "missions", label: "Missões" }, { id: "activity", label: "Atividade" }];
const BATCH = 15, NONE: ReadonlySet<string> = new Set();

export type ManagerHubProps = {
  catalog?: QueueCatalog; companyName: string; simulator: string; bus: boolean; /** "home" = as três áreas */ page: "home" | "edit" | "types" | "progress" | "sequence" | "mission"; /** o que está aberto dentro da área */ place: string; /** uma etapa para trás */ onBack: () => void; /** de volta à área */ onHome: () => void; busy: boolean; /** mostrando o último registro enquanto o servidor confere */ checking: boolean; error: string; retry: React.ReactNode; draft: Draft | null;
  area: HubArea; onArea: (area: HubArea) => void; missions: (kit: HubKit) => React.ReactNode; /** motorista ou opções da missão */ inner: (kit: HubKit) => React.ReactNode; /** etapas em tela cheia */ children?: React.ReactNode;
  typeOf: (id: string) => Transport | ""; photoOf: (id: string) => string | undefined; nameOf: (q: OperationalQueue) => string;
  onStart: () => void; onContinue: () => void; onDiscard: () => void; onProgress: (driverId: string) => void;
  onInclude: (queue: OperationalQueue, driverIds: string[]) => void; onVoice: () => void; onLegacy: () => void;
};
/** NVU Intelligence da empresa: a equipe ao vivo, as missões e a atividade, com os registros da própria empresa. O do motorista é o DriverHub. */
export function ManagerHub(props: ManagerHubProps) {
  const [goals, setGoals] = useState(false);
  const { catalog: cat, page, busy, error, area, onArea, photoOf, draft } = props, navigate = useNavigate();
  const { currentUser, activeCompanyId } = useSessionStore(), uid = String(currentUser?.id || ""), companyId = cat?.companyId || String(activeCompanyId || "");
  const jobs = useCompanyJobs(companyId), now = useNow(), voice = useOverviewModel(), detail = page === "edit" || page === "types", inside = page === "progress" || page === "sequence" || page === "mission";
  const [sheet, setSheet] = useState<"" | "settings" | "include">(""), [filter, setFilter] = useState<FollowGroup | "all">("all");
  const [compose, setCompose] = useState<SituationCard | null>(null), [batch, setBatch] = useState<SituationCard[] | null>(null), [hidden, setHidden] = useState<Set<string>>(() => new Set());

  const stalled = new Map((assistantRuntime.situation()?.cards || []).filter((c) => c.kind === "stalled" && c.sinceMs).map((c) => [c.entityId, c.sinceMs!] as const)), stalledKey = [...stalled].join();
  const people = useMemo(() => cat ? board({ drivers: cat.drivers, jobs, now, catalog: cat, stalled }) : [], [cat, jobs, now, stalledKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  const names = useMemo(() => new Map((cat?.drivers || []).map((d) => [d.id, d.name])), [cat]), nameOf = useCallback((id: string) => names.get(id) || "", [names]);
  const asked = useCallback((id: string) => assistantRuntime.nudgedAt(id), []);
  const activity = useActivity({ jobs, role: "admin", uid, companyId, nameOf, asked, enabled: area === "activity" });

  const missions = cat ? queuesOf(cat) : [], active = missions.filter((q) => q.state === "active"), opens = active.filter((q) => q.audience === "selected"), open = opens[0];
  // A ciência vale para a operação vencida, sem ocultar o motorista na equipe.
  const lateKey = (p: Person) => JSON.stringify(["nvu:late", companyId, uid, p.id, p.job?.id || p.job?.operationId || [p.job?.contractId, p.dueMs]]);
  const acknowledged = (p: Person) => {
    if (p.state !== "late") return false;
    const key = lateKey(p);
    if (hidden.has(key)) return true;
    try { return localStorage.getItem(key) === "1"; } catch { return false; }
  };
  const dismissLate = (group: Person[]) => {
    const keys = group.map(lateKey);
    setHidden(previous => new Set([...previous, ...keys]));
    for (const key of keys) {
      try { localStorage.setItem(key, "1"); } catch { /* continua oculto nesta sessão */ }
    }
  };
  const list = decide(people.filter(p => !acknowledged(p)), { planned: active.length > 0, asked: (p) => askedRecently(p, now), hidden: (k) => hidden.has(k), self: uid });
  const cardsOf = (group: Person[]) => group.map((p) => nudgeCard(p, now)).filter((c): c is SituationCard => !!c);
  const nudge = (group: Person[]) => { const cards = cardsOf(group.filter((p) => p.id !== uid && !askedRecently(p, now))); setSheet(""); if (cards.length > 1) setBatch(cards.slice(0, BATCH)); else if (cards[0]) setCompose(cards[0]); };
  const nudgeAction = (group: Person[]) => { const left = group.filter((p) => p.job && p.id !== uid && !askedRecently(p, now)); return !group.some((p) => p.job && p.id !== uid) ? null : { label: !left.length ? (group.length > 1 ? "Cobrados" : "Cobrado") : left.length > 1 ? "Cobrar todos" : "Cobrar", disabled: !left.length, onClick: () => nudge(group) }; };
  const talk = (p: Person) => navigate(`/admin/chat/${threadIdCompanyDriver(companyId, p.id)}`, { state: { target: { kind: "driver", id: p.id, name: p.name, photoURL: photoOf(p.id) } } });
  /** Mostra o grupo na lista da equipe, no início. */
  const see = (group: FollowGroup) => { if (inside) props.onHome(); setFilter(group); onArea("home"); window.setTimeout(() => document.querySelector(".iw-follow")?.scrollIntoView({ block: "start" }), 60); };
  const free = list.find((d) => d.key === "free")?.people || [];

  const cards = list.map((d): DecisionCard => {
    const [p] = d.people, n = d.people.length, one = n === 1, name = firstName(p.name);
    if (d.key === "late") return { key: "late", tag: "Prazo", warn: true, dismiss: () => dismissLate(d.people), people: d.people, title: one ? `${name} passou do prazo` : `${n} operações atrasadas`, text: one ? `${statusLine(p, now)}. ${p.total > p.done ? `Falta${p.total - p.done === 1 ? "" : "m"} ${plural(p.total - p.done, "viagem", "viagens")}.` : ""}` : `A mais antiga venceu há ${statusLine(p, now).replace("Venceu há ", "")}.`,
      primary: { label: one ? "Cobrar" : "Cobrar todos", onClick: () => nudge(d.people) }, secondary: one ? { label: "Conversar", onClick: () => talk(p) } : { label: "Ver quem", onClick: () => see("late") } };
    if (d.key === "finished") return { key: "finished", tag: "Próxima missão", people: d.people, title: one ? `${name} terminou a missão` : `${n} terminaram a missão`, text: "Sem próxima operação até você liberar outra missão.",
      primary: { label: "Nova missão", onClick: () => props.onStart() }, secondary: one ? { label: "Outras opções", onClick: () => props.onProgress(p.id) } : { label: "Ver quem", onClick: () => see("wait") } };
    const several = opens.length > 1;
    return { key: "free", tag: "Equipe", people: d.people, title: one ? `${name} está sem missão` : `${n} estão sem missão`, text: several ? `Escolha em qual das ${opens.length} missões ${one ? "entra" : "entram"}.` : open ? `Pode${one ? "" : "m"} entrar na ${props.nameOf(open)} agora.` : "Nenhuma missão ativa inclui estes motoristas.",
      primary: several ? { label: "Escolher missão", onClick: () => setSheet("include") } : open ? { label: one ? "Incluir na missão" : "Incluir todos", onClick: () => props.onInclude(open, d.people.map((x) => x.id)) } : { label: "Nova missão", onClick: () => props.onStart() },
      secondary: one ? { label: "Agora não", onClick: () => setHidden(new Set([...hidden, `free:${p.id}`])) } : { label: "Ver quem", onClick: () => see("wait") } };
  });

  const road = people.filter((p) => ["ok", "soon", "late", "ready", "idle"].includes(p.state)).length, late = people.filter((p) => p.state === "late").length, idle = people.filter((p) => p.state === "idle").length;
  const hero: HomeHero = (() => {
    if (!cat) return { title: "Preparando o ambiente", lines: ["Só um instante: conferindo missões, prazos e motoristas."], actions: [] };
    if (draft && !missions.length) return { title: "Continue sua missão", lines: [<><b>{draft.name || "Nova missão"}</b> está guardada na etapa {draft.step} de 5.</>], actions: [{ label: "Continuar", onClick: props.onContinue }, { label: "Descartar", onClick: props.onDiscard }] };
    if (!missions.length) return { title: "Monte sua primeira missão", lines: ["Escolha os transportes e as metas.", "Cada operação sai quando a anterior termina."], actions: [{ label: "Criar com o Intelligence", onClick: () => props.onStart() }] };
    if (cards.length) return { title: `${plural(cards.length, "decisão", "decisões")} para você`, lines: [road > 0 ? <><b>{plural(road, "operação", "operações")}</b> em andamento.</> : "Nenhuma operação em andamento agora."], actions: [] };
    if (!road) return { title: active.length ? "Aguardando a equipe" : "Missões pausadas", lines: [active.length ? "Ninguém iniciou uma operação ainda." : "Retome uma missão para liberar as próximas operações."], actions: active.length ? [] : [{ label: "Ver missões", onClick: () => onArea("missions") }] };
    if (!late && !idle) return { title: "Tudo em ordem", lines: [<><b>{plural(road, "operação", "operações")}</b> em andamento.</>, "Ninguém parado ou atrasado."], actions: [] };
    return { title: "Empresa em movimento", lines: [<><b>{plural(road, "operação", "operações")}</b> em andamento.</>, <span className="iw-flags">{late > 0 && <em className="is-late">{plural(late, "atrasada", "atrasadas")}</em>}{idle > 0 && <em className="is-idle">{plural(idle, "motorista parado", "motoristas parados")}</em>}</span>], actions: [] };
  })();
  const plans = useMemo(() => new Map(cat ? people.map((p) => [p.id, planOf(cat, p.id, jobs).finished] as const) : []), [cat, people, jobs]);
  const star = useStar({ loading: !cat && !error, saving: !!cat && busy, failed: !!error, warn: cards.some((c) => c.warn), speaking: voice.speaking });
  const note = listenNote(voice), speaking = voice.speaking ? { text: spokenText(voice), onStop: voice.listen } : null;

  const stopped = people.filter((p) => p.state === "idle"), lights = [...people.filter((p) => ["ok", "soon", "late"].includes(p.state)).map((p) => ({ id: p.id })), ...stopped.slice(0, 1).map((p) => ({ id: p.id, stopped: true }))];
  const pin = stopped.length ? { text: stopped.length > 1 ? `${stopped.length} parados` : `${firstName(stopped[0].name)}, ${statusLine(stopped[0], now).toLowerCase()}`, onClick: () => stopped.length > 1 ? see("idle") : props.onProgress(stopped[0].id) } : null;
  const kit: HubKit = { people, jobs, now, uid, companyId, photoOf, finishedOf: (id) => plans.get(id) || NONE, orderOf: (id) => cat ? driverOrderOf(cat.settings, id) : undefined, pace: (id) => cat ? missionPace(cat, id, people, jobs, now) : null, nudge: (p) => ["late", "idle", "soon"].includes(p.state) ? nudgeAction([p]) : null, talk };
  const team = missions.length || people.some((p) => p.job) ? <FollowView people={people} photoOf={photoOf} now={now} filter={filter} onFilter={setFilter} onPerson={props.onProgress} nudgeAll={nudgeAction} /> : null;
  const content = detail ? null : inside && cat ? props.inner(kit) : area === "home" ? (cat || !error ? <ManagerHome hero={hero} speaking={speaking} note={note} decisions={cat ? cards : []} photoOf={photoOf}>
    {cat && <>
      <div className="iw-duo iw-company-tools">
        <button type="button" className="nk-cut nk-btn2" onClick={() => navigate("/admin/fleet", { state: { activeTab: "fleet", activeFleetTab: "vehicles" } })}><Truck size={18} />Frota</button>
        <button type="button" className="nk-cut nk-btn2" onClick={() => setGoals(show => !show)} aria-expanded={goals}><Flag size={18} />Metas</button>
      </div>
      {goals && <TargetEditor key={companyId} companyId={companyId} expanded />}
      {team}
    </>}
  </ManagerHome> : null)
    : !cat ? (error ? null : <LoadingCard />) : area === "missions" ? props.missions(kit) : <>
      <section className="iw-single iw-company-week"><CompanyWeek uid={uid} companyId={companyId} now={now} /></section>
      <ActivityView items={activity} />
    </>;

  return <HubShell page={detail ? page : "home"} detail={detail} busy={busy} lights={lights} pin={pin}
    frame={{ role: "Empresa", tabs: TABS, area, onBack: inside ? props.onBack : undefined, onArea: (id) => { setFilter("all"); if (inside) props.onHome(); onArea(id as HubArea); }, star, companyName: props.companyName, simulator: props.simulator, speaking: voice.speaking, canListen: voice.showListen, onListen: () => { if (!voice.speaking) { if (inside) props.onHome(); onArea("home"); } voice.listen(); }, onSettings: () => setSheet("settings"), covered: !!sheet || !!compose || !!batch }}>
    {detail ? props.children : <div className="iw-page" data-page={inside ? page : area} key={inside ? props.place : area}>{content}{error && props.retry}</div>}
    {!detail && (busy || props.checking) && cat && <span className="ni-busy" role="progressbar" aria-label="Atualizando"><i /></span>}
    {sheet === "include" && <Sheet className="nvu-gx-sheet nk nk-sheet iw-sheet" title="Incluir em qual missão?" subtitle={plural(free.length, "motorista sem missão", "motoristas sem missão")} onClose={() => setSheet("")}>
      <div className="iw-list">{opens.map((q) => <LinkRow key={q.id} title={props.nameOf(q)} hint={plural(q.driverIds.length, "motorista", "motoristas")} onClick={() => { setSheet(""); props.onInclude(q, free.map((p) => p.id)); }} />)}</div></Sheet>}
    {sheet === "settings" && <HubSettings role="admin" onClose={() => setSheet("")} onVoice={() => { setSheet(""); props.onVoice(); }} links={[
      { icon: <Flag size={20} />, title: "Trabalhos ativos", hint: "Abrir a Central de gestão", onClick: () => navigate("/admin/trabalhos-ativos") }, { icon: <Truck size={20} />, title: "Frota", hint: "Veículos e reboques", onClick: () => navigate("/admin/fleet", { state: { activeTab: "fleet", activeFleetTab: "vehicles" } }) },
      { icon: <Banknote size={20} />, title: "Recompensas", hint: "Pagamentos aos motoristas", onClick: () => navigate("/admin/recompensas") }, { icon: <History size={20} />, title: "Filas e histórico", hint: "Trabalhos anteriores e ajustes", onClick: () => { setSheet(""); props.onLegacy(); } }]} />}
    {compose && <MessageComposer card={compose} onClose={() => setCompose(null)} />}{batch && <BatchMessageComposer cards={batch} onClose={() => setBatch(null)} />}
  </HubShell>;
}
