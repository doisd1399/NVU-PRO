import React, { useCallback, useMemo, useState } from "react";
import { Banknote, Flag, History, Truck } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useSessionStore } from "../../../context/AppContext";
import { useDesktopLayout, useHorizontalLayout } from "../../../hooks/useLandscapeWorkspace";
import { bodyLabel, kinds, labels, type Transport } from "../../../../functions/src/intelligenceModel";
import type { OperationalQueue, QueueCatalog } from "../../../../functions/src/operationalQueueModel";
import { assistantRuntime } from "../../../lib/assistant/runtime";
import type { SituationCard } from "../../../lib/assistant/situation";
import { threadIdCompanyDriver } from "../../../lib/chat";
import { board, decisions as decide, firstName, missionPace, planOf, statusLine, type FollowGroup, type OperationState, type Person } from "../../../lib/intelligenceBoard";
import { useOverviewModel } from "../../AssistantOverview";
import { BatchMessageComposer } from "../../chat/BatchMessageComposer";
import { MessageComposer } from "../../chat/MessageComposer";
import { chosenTargets, initial, plural, sequenced, target, type Draft } from "../missionDraft";
import { ActivityCard, ActivityView, useActivity } from "./Activity";
import { FollowView } from "./Follow";
import { HubSettings } from "./HubSettings";
import { HubShell, type HubTab } from "./HubShell";
import { ManagerHome, OperationsSheet, type DecisionCard, type HomeHero, type MissionBrief, type PlanRow } from "./ManagerHome";
import { teamItems } from "./MissionTimeline";
import { contractIdOf, type HubKit } from "./Missions";
import { nudgeCard, shortWork } from "./people";
import { LoadingCard, askedRecently, listenNote, spokenText, useCompanyJobs, useNow, useStar } from "./shared";

export type HubArea = "home" | "missions" | "follow" | "activity";
const TABS: HubTab<HubArea>[] = [{ id: "home", label: "Intelligence" }, { id: "missions", label: "Missões" }, { id: "follow", label: "Acompanhar" }, { id: "activity", label: "Atividade" }];
const PER_ITEM = 3, BATCH = 15;

/** Plano sugerido com o que a empresa tem cadastrado: os tipos da frota e, nas carretas, os reboques. As metas são as do assistente de criação. */
export function suggestedPlan(cat: QueueCatalog, bus: boolean, typeOf: (id: string) => Transport | ""): Draft | null {
  if (!cat.vehicles.length || cat.vehicles.some((v) => !typeOf(v.id))) return null;
  const of = (k: Transport) => cat.vehicles.filter((v) => typeOf(v.id) === k).map((v) => v.id), trailers = (cat.trailers || []).slice(0, 3);
  const types = bus ? (["onibus"] as Transport[]) : kinds.filter((k) => of(k).length > 0 && (k !== "carreta" || trailers.length > 0)); if (!types.length) return null;
  const items: [Transport, string][] = types.flatMap((k): [Transport, string][] => k === "carreta" ? trailers.map((t) => [k, t.id]) : [[k, k === "truck" ? "Baú" : "Passageiros"]]);
  const base = initial(cat, bus), fleet = { ...base.fleet }; for (const k of types) fleet[k] = { vehicles: of(k), minimum: 0 };
  return sequenced({ ...base, step: 5, types, fleet, targets: items.map(([k, item]) => ({ ...target(k, item), count: PER_ITEM })), operations: [] });
}

export type ManagerHubProps = {
  catalog?: QueueCatalog; companyName: string; simulator: string; bus: boolean; /** "home" = as quatro áreas */ page: "home" | "edit" | "types" | "progress" | "mission"; onBack: () => void; busy: boolean; /** mostrando o último registro enquanto o servidor confere */ checking: boolean; error: string; retry: React.ReactNode; draft: Draft | null;
  area: HubArea; onArea: (area: HubArea) => void; missions: (kit: HubKit) => React.ReactNode; /** motorista ou opções da missão */ inner: (kit: HubKit) => React.ReactNode; /** etapas em tela cheia */ children?: React.ReactNode;
  typeOf: (id: string) => Transport | ""; photoOf: (id: string) => string | undefined; nameOf: (q: OperationalQueue) => string;
  onStart: (draft?: Draft) => void; onContinue: () => void; onDiscard: () => void; onApprove: (draft: Draft) => void; onMission: (id: string) => void; onProgress: (driverId: string) => void;
  onInclude: (queue: OperationalQueue, driverIds: string[]) => void; onVoice: () => void; onLegacy: () => void;
};
/** NVU Intelligence do empresário: início, missões, acompanhar e atividade, com os registros da própria empresa. */
export function ManagerHub(props: ManagerHubProps) {
  const { catalog: cat, page, busy, error, area, onArea, photoOf, draft } = props, navigate = useNavigate(), wide = [useHorizontalLayout(), useDesktopLayout()].some(Boolean);
  const { currentUser, activeCompanyId } = useSessionStore(), uid = String(currentUser?.id || ""), companyId = cat?.companyId || String(activeCompanyId || "");
  const jobs = useCompanyJobs(companyId), now = useNow(), voice = useOverviewModel(), detail = page === "edit" || page === "types", inside = page === "progress" || page === "mission";
  const [sheet, setSheet] = useState<"" | "settings" | OperationState>(""), [filter, setFilter] = useState<FollowGroup | "all">("all");
  const [compose, setCompose] = useState<SituationCard | null>(null), [batch, setBatch] = useState<SituationCard[] | null>(null), [hidden, setHidden] = useState<Set<string>>(() => new Set());

  const stalled = new Map((assistantRuntime.situation()?.cards || []).filter((c) => c.kind === "stalled" && c.sinceMs).map((c) => [c.entityId, c.sinceMs!] as const)), stalledKey = [...stalled].join();
  const people = useMemo(() => cat ? board({ drivers: cat.drivers, jobs, now, catalog: cat, stalled }) : [], [cat, jobs, now, stalledKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  const names = useMemo(() => new Map((cat?.drivers || []).map((d) => [d.id, d.name])), [cat]), nameOf = useCallback((id: string) => names.get(id) || "", [names]);
  const asked = useCallback((id: string) => assistantRuntime.nudgedAt(id), []);
  const activity = useActivity({ jobs, role: "admin", uid, companyId, nameOf, asked });

  const missions = (cat?.settings.queues || []).filter((q) => q.mission && q.state !== "archived"), active = missions.filter((q) => q.state === "active"), open = active.find((q) => q.audience === "selected");
  const list = decide(people, { planned: active.length > 0, asked: (p) => askedRecently(p, now), hidden: (k) => hidden.has(k), self: uid });
  const cardsOf = (group: Person[]) => group.map((p) => nudgeCard(p, now)).filter((c): c is SituationCard => !!c);
  const nudge = (group: Person[]) => { const cards = cardsOf(group.filter((p) => p.id !== uid && !askedRecently(p, now))); setSheet(""); if (cards.length > 1) setBatch(cards.slice(0, BATCH)); else if (cards[0]) setCompose(cards[0]); };
  const nudgeAction = (group: Person[]) => { const left = group.filter((p) => p.job && p.id !== uid && !askedRecently(p, now)); return !group.some((p) => p.job && p.id !== uid) ? null : { label: !left.length ? (group.length > 1 ? "Cobrados" : "Cobrado") : left.length > 1 ? "Cobrar todos" : "Cobrar", disabled: !left.length, onClick: () => nudge(group) }; };
  const talk = (p: Person) => navigate(`/admin/chat/${threadIdCompanyDriver(companyId, p.id)}`, { state: { target: { kind: "driver", id: p.id, name: p.name, photoURL: photoOf(p.id) } } });
  const see = (group: FollowGroup) => { if (inside) props.onBack(); setFilter(group); onArea("follow"); };

  const cards = list.map((d): DecisionCard => {
    const [p] = d.people, n = d.people.length, one = n === 1, name = firstName(p.name);
    if (d.key === "late") return { key: "late", tag: "Prazo", warn: true, people: d.people, title: one ? `${name} passou do prazo` : `${n} operações atrasadas`, text: one ? `${statusLine(p, now)}. ${p.total > p.done ? `Falta${p.total - p.done === 1 ? "" : "m"} ${plural(p.total - p.done, "viagem", "viagens")}.` : ""}` : `A mais antiga venceu há ${statusLine(p, now).replace("Venceu há ", "")}.`,
      primary: { label: one ? "Cobrar" : "Cobrar todos", onClick: () => nudge(d.people) }, secondary: one ? { label: "Conversar", onClick: () => talk(p) } : { label: "Ver quem", onClick: () => see("late") } };
    if (d.key === "finished") return { key: "finished", tag: "Próxima missão", people: d.people, title: one ? `${name} terminou a missão` : `${n} terminaram a missão`, text: "Sem próxima operação até você liberar outra missão.",
      primary: { label: "Nova missão", onClick: () => props.onStart() }, secondary: one ? { label: "Outras opções", onClick: () => props.onProgress(p.id) } : { label: "Ver quem", onClick: () => see("wait") } };
    const mission = open ? props.nameOf(open) : "";
    return { key: "free", tag: "Equipe", people: d.people, title: one ? `${name} está sem missão` : `${n} estão sem missão`, text: mission ? `Pode${one ? "" : "m"} entrar na ${mission} agora.` : "Nenhuma missão ativa inclui estes motoristas.",
      primary: open ? { label: one ? "Incluir na missão" : "Incluir todos", onClick: () => props.onInclude(open, d.people.map((x) => x.id)) } : { label: "Nova missão", onClick: () => props.onStart() },
      secondary: one ? { label: "Agora não", onClick: () => setHidden(new Set([...hidden, `free:${p.id}`])) } : { label: "Ver quem", onClick: () => see("wait") } };
  });

  const plan = useMemo(() => cat && !missions.length && !draft ? suggestedPlan(cat, props.bus, props.typeOf) : null, [cat, missions.length, draft, props.bus, props.typeOf]);
  const itemName = (kind: Transport, item: string) => kind === "carreta" ? cat?.trailers?.find((t) => t.id === item)?.name || "Reboque" : kind === "truck" ? `Truck ${bodyLabel(item)}` : labels[kind];
  const rows = plan ? chosenTargets(plan).map((t): PlanRow => ({ key: t.kind + t.item, kind: t.kind, name: itemName(t.kind, t.item), trips: t.trips, days: t.days, count: t.count })) : null;
  const road = people.filter((p) => ["ok", "soon", "late", "ready", "idle"].includes(p.state)).length, late = people.filter((p) => p.state === "late").length, idle = people.filter((p) => p.state === "idle").length;
  const hero: HomeHero = (() => {
    const follow = { label: "Ver motoristas", onClick: () => { setFilter("all"); onArea("follow"); } };
    if (!cat) return { title: "Preparando o ambiente", lines: ["Só um instante: conferindo missões, prazos e motoristas."], actions: [] };
    if (draft && !missions.length) return { title: "Continue sua missão", lines: [<><b>{draft.name || "Nova missão"}</b> está guardada na etapa {draft.step} de 5.</>], actions: [{ label: "Continuar", onClick: props.onContinue }, { label: "Descartar", onClick: props.onDiscard }] };
    if (plan) { const trips = plan.operations.reduce((n, o) => n + o.trips, 0), used = kinds.reduce((n, k) => n + (plan.types.includes(k) ? plan.fleet[k].vehicles.length : 0), 0), trailers = plan.targets.filter((t) => t.kind === "carreta").length;
      return { title: "Seu plano está pronto", lines: [<>Feito com <b>{plural(used, "veículo", "veículos")}</b>{trailers > 0 && <> e <b>{plural(trailers, "reboque", "reboques")}</b></>} da sua frota.</>], stats: [["Operações", plan.operations.length], ["Viagens", trips], ["Motoristas", cat.drivers.length]],
        actions: [{ label: "Aprovar plano", onClick: () => props.onApprove(plan), disabled: busy }, { label: "Personalizar", onClick: () => props.onStart({ ...plan, step: 1 }) }] }; }
    if (!missions.length) return { title: "Monte sua primeira missão", lines: ["Escolha os transportes e as metas.", "A próxima operação sai quando a anterior termina."], actions: [{ label: "Criar com o Intelligence", onClick: () => props.onStart() }] };
    if (cards.length) return { title: `${plural(cards.length, "decisão", "decisões")} para você`, lines: [road > 0 ? <><b>{plural(road, "operação", "operações")}</b> em andamento.</> : "Nenhuma operação em andamento agora."], actions: [] };
    if (!road) return { title: active.length ? "Aguardando a equipe" : "Missões pausadas", lines: [active.length ? "Ninguém iniciou uma operação ainda." : "Retome uma missão para liberar as próximas operações."], actions: [active.length ? follow : { label: "Ver missões", onClick: () => onArea("missions") }] };
    if (!late && !idle) return { title: "Tudo em ordem", lines: [<><b>{plural(road, "operação", "operações")}</b> em andamento.</>, "Ninguém parado ou atrasado."], actions: [follow] };
    return { title: "Empresa em movimento", lines: [<><b>{plural(road, "operação", "operações")}</b> em andamento.</>, <>{[late && plural(late, "atrasada", "atrasadas"), idle && plural(idle, "motorista parado", "motoristas parados")].filter(Boolean).join(" e ")}.</>], actions: [follow] };
  })();
  const finishedBy = useMemo(() => { const done = new Map<string, number>(); if (cat) for (const p of people) for (const id of planOf(cat, p.id, jobs).finished) done.set(id, (done.get(id) || 0) + 1); return done; }, [cat, people, jobs]);
  const mission = ((): MissionBrief | null => {
    const q = active[0] || missions[0]; if (!q || !cat) return null; const pace = missionPace(cat, q.id, people, jobs, now), contracts = q.orderIds.map((id) => cat.contracts.find((c) => c.id === id));
    const rows = contracts.flatMap((c) => c ? [{ id: c.id, kind: c.intelligenceKind, name: shortWork(c.name || "") }] : []), team = q.audience === "all" ? cat.drivers.length : q.driverIds.length;
    const next = teamItems(rows, team, { here: (id) => people.filter((p) => p.job && contractIdOf(p) === id), soon: (id) => people.filter((p) => !p.job && p.nextId === id), done: (id) => finishedBy.get(id) || 0 }).find((x) => x.state === "next")?.row;
    return { name: props.nameOf(q), paused: q.state !== "active", percent: pace?.percent ?? null, endsMs: q.state === "active" ? pace?.endsMs ?? null : null, next: next?.name, summary: `${plural(rows.length, "operação", "operações")}, ${plural(contracts.reduce((n, c) => n + (c?.totalDeliveries || 0), 0), "viagem", "viagens")}`, kind: next?.kind || rows.find((r) => r.kind)?.kind, more: missions.length - 1, onOpen: () => onArea("missions") };
  })();
  const star = useStar({ loading: !cat && !error, saving: !!cat && busy, failed: !!error, warn: cards.some((c) => c.warn), speaking: voice.speaking });
  const note = listenNote(voice), speaking = voice.speaking ? { text: spokenText(voice), onStop: voice.listen } : null;

  const stopped = people.filter((p) => p.state === "idle"), lights = [...people.filter((p) => ["ok", "soon", "late"].includes(p.state)).map((p) => ({ id: p.id })), ...stopped.slice(0, 1).map((p) => ({ id: p.id, stopped: true }))];
  const pin = stopped.length ? { text: stopped.length > 1 ? `${stopped.length} parados` : `${firstName(stopped[0].name)}, ${statusLine(stopped[0], now).toLowerCase()}`, onClick: () => stopped.length > 1 ? see("idle") : props.onProgress(stopped[0].id) } : null;
  const kit: HubKit = { people, jobs, now, uid, companyId, photoOf, doneOf: (id) => finishedBy.get(id) || 0, pace: (id) => cat ? missionPace(cat, id, people, jobs, now) : null, nudge: (p) => ["late", "idle", "soon"].includes(p.state) ? nudgeAction([p]) : null, talk, onFollow: () => { if (inside) props.onBack(); setFilter("all"); onArea("follow"); },
    plan: plan && rows ? { rows, approve: { label: "Aprovar plano", onClick: () => props.onApprove(plan), disabled: busy }, customize: { label: "Personalizar", onClick: () => props.onStart({ ...plan, step: 1 }) } } : null };
  const content = detail ? null : inside && cat ? props.inner(kit) : area === "home" ? (!cat && !error ? <ManagerHome hero={hero} speaking={speaking} note={note} decisions={[]} people={[]} photoOf={photoOf} onOperations={() => {}} mission={null} plan={null} activity={null} onActivity={() => {}} />
      : !cat ? null : <ManagerHome hero={hero} speaking={speaking} note={note} decisions={cards} people={people} photoOf={photoOf} onOperations={setSheet} mission={mission} plan={rows} activity={activity.length ? <ActivityCard items={activity.slice(0, 3)} dated /> : null} onActivity={() => onArea("activity")} />)
    : !cat ? (error ? null : <LoadingCard />)
    : area === "missions" ? props.missions(kit)
    : area === "follow" ? <FollowView people={people} photoOf={photoOf} now={now} filter={filter} onFilter={setFilter} onPerson={props.onProgress} nudgeAll={(_, group) => nudgeAction(group)} wide={wide} />
    : <ActivityView items={activity} />;

  const shown = page === "mission" ? "missions" : page === "progress" && area !== "missions" ? "follow" : area, back = inside ? props.onBack : undefined;
  return <HubShell page={detail ? page : "home"} detail={detail} busy={busy} lights={lights} pin={pin}
    frame={{ tabs: TABS, area: shown, onBack: back, onArea: (id) => { setFilter("all"); if (inside) props.onBack(); onArea(id as HubArea); }, star, companyName: props.companyName, simulator: props.simulator, speaking: voice.speaking, canListen: voice.showListen, onListen: () => { if (!voice.speaking) { if (inside) props.onBack(); onArea("home"); } voice.listen(); }, onSettings: () => setSheet("settings"), covered: !!sheet || !!compose || !!batch }}>
    {detail ? props.children : <div className="iw-page" data-page={inside ? page : area} key={inside ? page : area}>{content}{error && props.retry}</div>}
    {!detail && (busy || props.checking) && cat && <span className="ni-busy" role="progressbar" aria-label="Atualizando"><i /></span>}
    {(sheet === "running" || sheet === "soon" || sheet === "late") && <OperationsSheet state={sheet} people={people} photoOf={photoOf} now={now} onClose={() => setSheet("")} onPerson={(id) => { setSheet(""); props.onProgress(id); }} nudge={sheet === "late" ? nudgeAction(people.filter((p) => p.state === "late")) || undefined : undefined} />}
    {sheet === "settings" && <HubSettings role="admin" onClose={() => setSheet("")} onVoice={() => { setSheet(""); props.onVoice(); }} links={[
      { icon: <Flag size={20} />, title: "Trabalhos ativos", hint: "Abrir a Central de gestão", onClick: () => navigate("/admin/trabalhos-ativos") }, { icon: <Truck size={20} />, title: "Frota", hint: "Veículos e reboques", onClick: () => navigate("/admin/fleet", { state: { activeTab: "fleet", activeFleetTab: "vehicles" } }) },
      { icon: <Banknote size={20} />, title: "Recompensas", hint: "Pagamentos aos motoristas", onClick: () => navigate("/admin/recompensas") }, { icon: <History size={20} />, title: "Filas e histórico", hint: "Trabalhos anteriores e ajustes", onClick: () => { setSheet(""); props.onLegacy(); } }]} />}
    {compose && <MessageComposer card={compose} onClose={() => setCompose(null)} />}{batch && <BatchMessageComposer cards={batch} onClose={() => setBatch(null)} />}
  </HubShell>;
}
