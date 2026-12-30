import React, { useCallback, useMemo, useState } from "react";
import { ChevronRight, Check, History, MessageSquare, Trophy } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAutomaticOperations } from "../../../contexts/AutomaticOperationsProvider";
import { useOperationalStore, useSessionStore } from "../../../context/AppContext";
import { useTripHistory } from "../../../hooks/useTripHistory";
import { assistantRuntime } from "../../../lib/assistant/runtime";
import { completedOnTimeOf, workTiming } from "../../../lib/assistant/appFacts";
import { driverQueuePresentation, reconcileQueueViewWithJobs } from "../../../lib/driverQueuePresentation";
import { DAY, board, dayLabel, driverOf, kindOfContract, span, statusLine, workNameOf } from "../../../lib/intelligenceBoard";
import { CURRENT_WORK_PATH } from "../../../lib/driverWork";
import { getCanonicalTripDriverId } from "../../../lib/tripIdentity";
import { getTripMetricAssessment } from "../../../lib/tripMetricPolicy";
import type { Transport } from "../../../../functions/src/intelligenceModel";
import { AutomaticDriverQueue } from "../../operations/AutomaticDriverQueue";
import { useOverviewModel } from "../../AssistantOverview";
import { plural } from "../missionDraft";
import { ActivityView, useActivity } from "./Activity";
import { HubSettings } from "./HubSettings";
import { HubShell, Vehicle, type HubTab } from "./HubShell";
import { Hero, HubSection, type HomeHero } from "./ManagerHome";
import { DriverPage, personItems, type RouteRow } from "./DriverPage";
import type { HubKit } from "./Missions";
import { MissionList } from "./MissionList";
import { MissionTimeline, type TimelineItem } from "./MissionTimeline";
import { OperationDesk } from "../../operations/OperationDesk";
import type { OperationTab } from "../../operations/OperationSheet";
import { OperationHistory } from "./OperationHistory";
import { Earned, OperationOpen, earnings, jobIdsOf } from "./OperationSheets";
import { DeadlineLane, TrackBody, shortWork } from "./people";
import { useRides } from "./Ride";
import { listenNote, spokenText, useCompanyJobs, useNow, useStar } from "./shared";

type Area = "home" | "route" | "activity" | "results";
const TABS: HubTab<Area>[] = [{ id: "home", label: "Intelligence" }, { id: "route", label: "Minha rota" }, { id: "activity", label: "Atividade" }, { id: "results", label: "Resultados" }];
const LAST = 8, WEEK = 7;
const weekday = new Intl.DateTimeFormat("pt-BR", { weekday: "short" });
/** Viagens aprovadas de um motorista em cada um dos últimos sete dias, hoje por último. O histórico traz as viagens da empresa inteira. */
export function lastDays(trips: readonly unknown[], today: number, driverId: string) {
  const days = Array.from({ length: WEEK }, (_, i) => { const at = new Date(today); at.setDate(at.getDate() - (WEEK - 1 - i)); return { key: at.toDateString(), label: i === WEEK - 1 ? "Hoje" : weekday.format(at).replace(".", "").replace(/^./, (c) => c.toUpperCase()), n: 0 }; }), by = new Map(days.map((d) => [d.key, d]));
  for (const trip of trips) { if (getCanonicalTripDriverId(trip) !== driverId) continue; const { eligible, date } = getTripMetricAssessment(trip); const day = eligible && date ? by.get(new Date(date).toDateString()) : undefined; if (day) day.n++; }
  return days;
}

/** NVU Intelligence do motorista: o trabalho atual, a rota, a atividade e os resultados só dele. O da empresa é o ManagerHub. */
export function DriverHub({ companyName, simulator, onVoice }: { companyName: string; simulator: string; onVoice: () => void }) {
  const navigate = useNavigate(), { currentUser, activeCompanyId } = useSessionStore(), uid = String(currentUser?.id || ""), companyId = String(activeCompanyId || "");
  const api = useAutomaticOperations(), company = useCompanyJobs(companyId), { contracts, vehicles } = useOperationalStore(), now = useNow(), voice = useOverviewModel();
  const [area, setArea] = useState<Area>("home"), [past, setPast] = useState(""), [settings, setSettings] = useState(false), [mine, setMine] = useState(false), [sheet, setSheet] = useState<{ start: OperationTab; item: TimelineItem } | null>(null);
  const jobs = useMemo(() => company.filter((job) => driverOf(job) === uid), [company, uid]);
  const stalled = new Map((assistantRuntime.situation()?.cards || []).filter((c) => c.kind === "stalled" && c.sinceMs).map((c) => [c.entityId, c.sinceMs!] as const)), stalledKey = [...stalled].join();
  const me = useMemo(() => board({ drivers: [{ id: uid, name: String(currentUser?.name || "Motorista") }], jobs, now, stalled })[0], [jobs, uid, currentUser?.name, now, stalledKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  const view = reconcileQueueViewWithJobs(api.view, jobs as never, uid, companyId), queue = view?.queues.length ? driverQueuePresentation(view) : null;
  const photoOf = useCallback(() => currentUser?.profilePhotoURL, [currentUser?.profilePhotoURL]), nameOf = useCallback(() => "", []), activity = useActivity({ jobs, role: "driver", uid, companyId, nameOf, enabled: area === "activity" });

  const finished = useMemo(() => jobs.filter((job) => job.status === "completed").sort((a, b) => (workTiming(b).completedMs ?? 0) - (workTiming(a).completedMs ?? 0)), [jobs]), last = finished.slice(0, LAST);
  const ids = useMemo(() => jobIdsOf(last), [last]);
  const { historicoTrips, loading } = useTripHistory(companyId, { userId: uid, jobIds: ids, enabled: area === "results" });
  // "Sua semana": só as viagens dos últimos sete dias; a janela muda uma vez por dia.
  const today = new Date(now).setHours(0, 0, 0, 0), window7 = useMemo(() => ({ startMs: new Date(today).setDate(new Date(today).getDate() - (WEEK - 1)), endMs: today + 2 * DAY }), [today]);
  const { historicoTrips: weekTrips } = useTripHistory(companyId, { userId: uid, metricWindow: window7, enabled: area === "home" }), week = useMemo(() => lastDays(weekTrips || [], today, uid), [weekTrips, today, uid]), weekTotal = week.reduce((n, d) => n + d.n, 0), peak = Math.max(1, ...week.map((d) => d.n));

  const left = Math.max(0, me.total - me.done), current = view?.items.find((i) => i.state === "current"), ahead = (queue?.items || []).filter((i) => i.state !== "current"), next = queue?.next || ahead[0] || null, ready = view?.reason === "ready" && !!queue?.next;
  const contractOf = (id: unknown) => contracts.find((c) => c.id === id) as { name: string; intelligenceKind?: Transport; trailerId?: string } | undefined;
  const kindOf = (item: { id: string; intelligenceKind?: Transport }) => item.intelligenceKind || kindOfContract(contractOf(item.id));
  const jobKind = (me.job?.intelligenceKind || kindOfContract(contractOf(me.job?.contractId)) || current?.intelligenceKind) as Transport | undefined;
  const go = { label: "Continuar operação", onClick: () => navigate(CURRENT_WORK_PATH) }, route = { label: ready ? "Iniciar próxima" : "Ver minha rota", onClick: () => setArea("route") };
  const trips = <b>{plural(left, "viagem", "viagens")}</b>;
  const opening = api.loading && !api.view && !me.job;
  const hero: HomeHero = opening ? { title: "Preparando o ambiente", lines: ["Só um instante: conferindo a sua rota."], actions: [] } : !me.job ? (ready ? { title: "Próxima operação liberada", lines: [<><b>{shortWork(queue!.next!.name)}</b> está pronta para iniciar.</>], actions: [route] }
      : queue?.items.length ? { title: "Sua rota está montada", lines: [<><b>{plural(queue.items.length, "operação", "operações")}</b> pela frente.</>], actions: [route] }
      : { title: finished.length ? "Tudo entregue" : "Aguardando operação", lines: ["A empresa envia a próxima operação por aqui."], actions: finished.length ? [{ label: "Ver resultados", onClick: () => setArea("results") }] : [] })
    : me.state === "wait" ? { title: "Operação recebida", lines: [<><b>{shortWork(me.work)}</b> aguarda o seu início.</>], actions: [{ label: "Iniciar operação", onClick: go.onClick }] }
    : me.state === "ready" ? { title: "Falta concluir", lines: ["Todas as viagens foram feitas.", "Confirme a conclusão da operação."], actions: [{ label: "Concluir operação", onClick: go.onClick }] }
    : me.state === "late" ? { title: "O prazo venceu", lines: [<>{statusLine(me, now)}.</>, <>Falta{left === 1 ? "" : "m"} {trips}.</>], actions: [go] }
    : me.state === "idle" ? { title: "Hora de voltar à estrada", lines: [<><b>{span(me.idleMs ?? 0)}</b> sem viagem.</>, <>Falta{left === 1 ? "" : "m"} só {trips}.</>], actions: [go] }
    : me.state === "soon" ? { title: "Seu prazo está acabando", lines: [<>{statusLine(me, now)}.</>, <>Falta{left === 1 ? "" : "m"} {trips}.</>], actions: [go] }
    : { title: `Falta${left === 1 ? "" : "m"} ${plural(left, "viagem", "viagens")}`, lines: [me.dueMs != null ? <>Prazo: <b>{statusLine(me, now).replace("Até ", "")}</b>.</> : "Sem prazo definido.", ...(me.forecastMs != null && me.dueMs != null ? [me.forecastMs <= me.dueMs ? "No seu ritmo, dá tempo." : "No seu ritmo, passa do prazo."] : [])], actions: [go] };

  const star = useStar({ loading: opening, saving: !!api.localCommandPending, failed: false, warn: me.state === "late" || me.state === "idle", speaking: voice.speaking });
  const speaking = voice.speaking ? { text: spokenText(voice), onStop: voice.listen } : null, warn = me.state === "late" || me.state === "idle";
  const ride = useRides()(me), vehicle = me.job ? vehicles.find((v) => v.id === me.job!.vehicleId)?.name || String(me.job.vehicleName || (me.job.vehicleSnapshot as { name?: string } | undefined)?.name || "") : "";
  /** Em que missão e operação ele está, pela própria rota: a empresa inteira não é carregada para o motorista. */
  const here = me.job && view?.items.find((i) => i.id === String(me.job!.contractId || me.job!.contratoId || "")), mission = here ? view!.items.filter((i) => i.queueId === here.queueId) : [];
  const seated = { ...me, where: !me.job || !view ? null : { mission: here ? view.queues.find((q) => q.id === here.queueId)?.name || "Missão" : "", queueId: here?.queueId || "", operation: me.work, kind: jobKind, n: here ? mission.indexOf(here) + 1 : 0, total: mission.length, left: mission.filter((i) => i !== here && i.state !== "done").length } };
  const work = me.job && <><HubSection title="Trabalho atual" warn={warn} /><button type="button" className={`nk-card iw-track iw-mine${warn ? " is-warned" : ""}`} onClick={() => { setMine(true); window.scrollTo(0, 0); }}>
    <TrackBody person={seated} now={now} ride={ride} full />{me.dueMs != null && me.state !== "wait" && me.state !== "ready" && <DeadlineLane person={me} />}
    <span className="iw-track-open">Ver detalhes e histórico<ChevronRight size={18} aria-hidden="true" /></span></button></>;
  /** As missões e filas dele: quantas operações já foram concluídas em cada uma. */
  const missions = (onOpen?: () => void) => <MissionList title="Suas missões e filas" queues={view?.queues || []} onOpen={onOpen} />;
  const home = <div className="iw-home"><div className="iw-lead"><Hero hero={hero} speaking={speaking} note={listenNote(voice)} /></div><div className="iw-side">{work}
    {next && <><HubSection title={me.job ? "Depois desta" : "Próxima operação"} /><div className="nk-card iw-after"><span className="nk-grow"><b>{shortWork(next.name)}</b><small>{plural(next.totalDeliveries || 0, "viagem", "viagens")}, {plural(next.deadlineDays || 0, "dia", "dias")}</small></span><Vehicle kind={kindOf(next)} /></div></>}
    {missions(() => { setArea("route"); window.scrollTo(0, 0); })}
    <HubSection title="Sua semana" note={plural(weekTotal, "viagem", "viagens")} /><div className="nk-card iw-week"><div role="img" aria-label={`Viagens por dia: ${week.map((d) => `${d.label} ${d.n}`).join(", ")}`}>{week.map((d, i) => <span key={d.key} className={i === WEEK - 1 ? "is-now" : undefined}>{d.n}<i style={{ height: `${Math.round((d.n / peak) * 70) + 2}px`, "--i": i } as React.CSSProperties} />{d.label}</span>)}</div></div>
    </div></div>;

  // Minha rota: a mesma linha do tempo da empresa, só com a pessoa aberta.
  const rows = useMemo<RouteRow[]>(() => (view?.items || []).filter((r) => view!.queues.some((q) => q.id === r.queueId)).map((r) => ({ id: r.id, key: r.queueId + r.id, kind: kindOf(r), name: shortWork(r.name), trips: r.totalDeliveries, days: r.deadlineDays, state: r.state, issue: r.issue, ...(view!.queues.length > 1 ? { mission: view!.queues.find((q) => q.id === r.queueId)?.name } : {}) })), [view, contracts]);   // eslint-disable-line react-hooks/exhaustive-deps
  const items = personItems(rows, me).filter((x) => x.state !== "done" || !finished.some((job) => String(job.contractId || job.contratoId || "") === x.row.id)).map((x) => (x.state === "next" && ready ? { ...x, note: "Pronta para iniciar" } : x)), loose = !!me.job && !items.some((x) => x.here.length || (x.state === "next" && me.state === "wait"));
  const history = finished.length > 0 && <OperationHistory own jobs={jobs} now={now} />;
  const routePage = <div className="iw-wide">{missions()}{(!rows.length || loose) && (work || <div className="nk-card"><p className="ni-empty">Nenhuma operação na sua rota ainda.</p></div>)}
    {queue && view?.reason !== "running" && queue.items.length > 0 && <div className="iw-queue"><AutomaticDriverQueue /></div>}
    {rows.length > 0 ? <MissionTimeline items={items} now={now} photoOf={photoOf} onInfo={(item) => setSheet({ start: "info", item })} onResults={(item) => setSheet({ start: "results", item })} below={history} /> : history}</div>;

  const made = finished.reduce((n, job) => n + (Number(job.progress) || 0), 0) + (me.job ? me.done : 0), earned = area === "results" ? earnings(last, historicoTrips || []) : [];
  const early = (job: (typeof last)[number]) => { const { dueMs, completedMs } = workTiming(job); return dueMs == null || completedMs == null ? completedMs != null && dayLabel(completedMs) : completedMs <= dueMs ? `${span(dueMs - completedMs)} antes do prazo` : `${span(completedMs - dueMs)} depois do prazo`; };
  const results = <div className="iw-single"><HubSection title="Minha evolução" /><div className="nk-card iw-head"><dl className="iw-nums"><div><dt>Viagens</dt><dd className="nk-num">{made}</dd></div><div><dt>Operações</dt><dd className="nk-num">{finished.length}</dd></div>
      <div><dt>Ganhos no jogo</dt><dd className="nk-num is-gain">{loading && !earned.length ? <small>Conferindo…</small> : <Earned groups={earned} />}</dd></div></dl>{finished.length > LAST && <p className="iw-meta">Ganhos das últimas {LAST} operações</p>}</div>
    <HubSection title="Operações concluídas" action={{ label: "Ver tudo", onClick: () => navigate("/driver/history") }} /><div className="nk-card">{last.map((job) => { const n = Number(job.progress) || 0, late = completedOnTimeOf(job) === false; return <button type="button" onClick={() => setPast(String(job.id))} key={String(job.id)} className="nk-row iw-result"><Check size={21} strokeWidth={2.4} aria-hidden="true" /><span className="nk-grow"><b>{shortWork(workNameOf(job))}</b><small>{n > 0 && `${plural(n, "viagem", "viagens")}. `}<span className={late ? "nk-wa" : undefined}>{early(job)}</span></small></span><b><Earned groups={earnings([job], historicoTrips || [])} /></b><ChevronRight size={18} aria-hidden="true" /></button>; })}
      {!last.length && <p className="ni-empty">Nenhuma operação concluída ainda.</p>}</div></div>;

  // O card do trabalho atual abre a mesma página que a empresa vê: detalhes, rota e histórico, com as próprias opções.
  const kit: HubKit = { people: [seated], jobs, now, uid, companyId, photoOf, finishedOf: () => new Set(finished.map((job) => String(job.contractId || job.contratoId || ""))), pace: () => null, nudge: () => null, talk: () => {} };
  const inside = mine && !!me.job, minePage = inside && <DriverPage kit={kit} person={seated} rows={rows} meta="" loading={false} vehicles={() => (vehicle ? [vehicle] : [])} own={hero.actions[0] || go}>{missions()}</DriverPage>;

  const lights = me.job && me.state !== "wait" && me.state !== "ready" ? [{ id: uid, stopped: me.state === "idle" }] : [];
  return <HubShell page="home" detail={false} busy={false} lights={lights} pin={me.state === "idle" ? { text: statusLine(me, now), onClick: go.onClick } : null}
    frame={{ role: "Motorista", tabs: TABS, area, onBack: inside ? () => setMine(false) : undefined, onArea: (id) => { setMine(false); setArea(id as Area); window.scrollTo(0, 0); }, star, companyName, simulator, speaking: voice.speaking, canListen: voice.showListen, onListen: () => { if (!voice.speaking) { setMine(false); setArea("home"); } voice.listen(); }, onSettings: () => setSettings(true), covered: settings || !!sheet || !!past }}>
    <div className="iw-page" data-page={inside ? "progress" : area} key={inside ? "mine" : area}>{inside ? minePage : area === "home" ? home : area === "route" ? routePage : area === "activity" ? <ActivityView items={activity} /> : results}</div>
    {sheet && <OperationOpen own item={sheet.item} start={sheet.start} jobs={jobs} now={now} companyId={companyId} uid={uid} context={sheet.item.row.mission} vehicles={sheet.item.here.length && vehicle ? [vehicle] : []} onClose={() => setSheet(null)} />}
    {past && <OperationDesk own jobId={past} start="results" now={now} onClose={() => setPast("")} />}
    {settings && <HubSettings role="driver" onClose={() => setSettings(false)} onVoice={() => { setSettings(false); onVoice(); }} links={[{ icon: <MessageSquare size={20} />, title: "Conversar com a empresa", onClick: () => navigate("/driver/chat") }, { icon: <Trophy size={20} />, title: "Recompensas", onClick: () => navigate("/driver/recompensas") }, { icon: <History size={20} />, title: "Histórico de viagens", onClick: () => navigate("/driver/history") }]} />}
  </HubShell>;
}
