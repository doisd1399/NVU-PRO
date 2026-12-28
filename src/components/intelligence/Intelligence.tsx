import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, ChevronDown, Flag, History, ListOrdered, Mic, Pause, Pencil, Play, Plus, Route, TriangleAlert, Users, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAutomaticOperations } from "../../contexts/AutomaticOperationsProvider";
import { useOperationalStore } from "../../context/AppContext";
import { useDesktopLayout, useHorizontalLayout } from "../../hooks/useLandscapeWorkspace";
import { useQueueOrder } from "../../hooks/useQueueOrder";
import { categoryOf, vehicleTypeOf } from "../../lib/vehicleType";
import { GestaoThemeMarker, gxRoot } from "../common/GestaoThemeMarker";
import { SortHandle, Sortable } from "../common/Sortable";
import { DesktopSteps } from "../desktop/DesktopExtras";
import { PageHeader } from "../partnerships/shared";
import { VehicleSilhouette, VehicleTypeSheet, VehicleTypeTiles } from "../fleet/VehicleType";
import { OperationalQueuesManager } from "../admin/OperationalQueuesManager";
import { queueError } from "../operations/OperationalQueueUI";
import type { DriverQueueView, OperationalQueue, QueueCatalog } from "../../../functions/src/operationalQueueModel";
import { bodyLabel, kinds, labels, type FleetRule, type Transport } from "../../../functions/src/intelligenceModel";
import { Avatar, KindCounts, LinkRow, Pick, RoadLines, Section, Segments, Stepper, Stop, SwitchRow } from "./parts";
import { initial, move, pad, plural, readDraft, STEPS, toggle, type Draft } from "./missionDraft";
import { MissionWizard } from "./MissionWizard";
import "./Intelligence.css";
import {ActivePay,Overview,SummaryLine,total,game} from "./MissionRewards";

type Page = "home" | "edit" | "progress" | "types" | { mission: string };
const ROUTE_PREVIEW = 4;

/** Missões e Assistente de voz são duas abas da mesma página da gestão. */
export function IntelligenceTabs({ value, onChange }: { value: "missions" | "voice"; onChange: (tab: "missions" | "voice") => void }) {
  return <nav className="ni-tabs" aria-label="NVU Intelligence"><Segments label="Seções do NVU Intelligence" value={value} onChange={onChange}
    options={[{ id: "missions", label: "Missões", icon: <Route size={18} /> }, { id: "voice", label: "Assistente de voz", icon: <Mic size={18} /> }]} /></nav>;
}

/** Veículos de uma missão ativa: um cartão por tipo usado; tocar abre a lista daquele tipo. Só salva quando todos os escolhidos têm o tipo certo. */
function MissionFleet({ queue, catalog, typeOf, setType, save }: {
  queue: OperationalQueue; catalog: QueueCatalog; typeOf: (id: string) => Transport | "";
  setType: (id: string, type: Transport) => Promise<void>; save: (action: string, input: object) => void;
}) {
  const before = queue.mission!.fleet;
  const [fleet, change] = useState(before), [asking, setAsking] = useState(""), [open, setOpen] = useState<Transport | "">("");
  const used = kinds.filter((k) => !!fleet[k]);
  const idsOf = (k: Transport, from = fleet) => from[k]!.vehicles.filter((id) => catalog.vehicles.some((v) => v.id === id));
  const wrongOf = (k: Transport) => idsOf(k).filter((id) => typeOf(id) !== k).length;
  const wrong = used.reduce((n, k) => n + wrongOf(k), 0);
  const dirty = used.some((k) => fleet[k]!.minimum !== before[k]?.minimum || [...idsOf(k)].sort().join() !== [...idsOf(k, before)].sort().join());
  const vehicle = catalog.vehicles.find((v) => v.id === asking);
  return <>
    <Section title="Veículos" note="Vale para as próximas operações" />
    <div className="ni-garage">{used.map((k) => {
      const rule = fleet[k]!, ids = idsOf(k), on = open === k, names = catalog.vehicles.filter((v) => ids.includes(v.id)).map((v) => v.name);
      const set = (patch: Partial<FleetRule>) => change({ ...fleet, [k]: { ...rule, vehicles: ids, ...patch } });
      const list = catalog.vehicles.filter((v) => typeOf(v.id) === k || ids.includes(v.id) || !typeOf(v.id));
      return <div key={k} className={`nk-card ni-garage-card${on ? " is-on" : ""}`}>
        <button type="button" className="ni-garage-top" aria-expanded={on} aria-controls={`ni-garage-${queue.id}-${k}`} onClick={() => setOpen(on ? "" : k)}>
          <span className="ni-garage-art"><VehicleSilhouette type={k} height={30} /></span>
          <span className="nk-grow"><b className="nk-h">{labels[k]}</b><small>{names.length ? names.slice(0, 2).join(", ") + (names.length > 2 ? ` e mais ${names.length - 2}` : "") : "Nenhum veículo escolhido"}</small>
            {wrongOf(k) > 0 && <small className="nk-wa">{plural(wrongOf(k), "veículo sem o tipo certo", "veículos sem o tipo certo")}</small>}</span>
          <span className="ni-garage-n"><strong className="nk-num">{ids.length}</strong><small>{ids.length === 1 ? "veículo" : "veículos"}</small></span>
          <ChevronDown size={20} aria-hidden="true" /></button>
        {on && <div id={`ni-garage-${queue.id}-${k}`} className="ni-garage-list" role="group" aria-label={`Veículos: ${labels[k]}`}>
          {list.map((v) => { const type = typeOf(v.id); return <Pick key={v.id} title={v.name} on={ids.includes(v.id)}
            tag={!type ? "Sem tipo" : type !== k ? `É ${labels[type]}` : undefined}
            onClick={() => (!type ? setAsking(v.id) : set({ vehicles: toggle(ids, v.id) }))} />; })}
          {!list.length && <p className="ni-empty">Nenhum veículo deste tipo na frota.</p>}
          {ids.length > 1 && <SwitchRow title="Manter o mesmo veículo" hint="Por motorista" on={!!rule.minimum} onChange={(yes) => set({ minimum: yes ? 3 : 0 })} />}
          {ids.length > 1 && !!rule.minimum && <div className="nk-row"><span><b>Operações até poder trocar</b></span>
            <Stepper label={labels[k] + " meta"} value={rule.minimum} onChange={(minimum) => set({ minimum })} /></div>}
        </div>}</div>;
    })}</div>
    {wrong > 0 && <p className="nk-wa ni-note" role="status">{plural(wrong, "veículo escolhido está", "veículos escolhidos estão")} sem tipo ou com outro tipo. Informe o tipo ou desmarque para salvar.</p>}
    {(dirty || wrong > 0) && <button type="button" className="nk-btn ni-gap" disabled={wrong > 0} onClick={() => save("missionFleet", { queueId: queue.id, fleet })}>Salvar veículos</button>}
    {vehicle && <VehicleTypeSheet name={vehicle.name} confirmLabel="Salvar tipo" onClose={() => setAsking("")} onSave={async (type) => {
      await setType(vehicle.id, type);
      // Sai de onde não combina e entra na lista do próprio tipo, se a missão usa esse tipo.
      change((now) => Object.fromEntries(Object.entries(now).map(([k, rule]) => [k, { ...rule!, vehicles: k === type ? [...new Set([...rule!.vehicles, vehicle.id])] : rule!.vehicles.filter((id) => id !== vehicle.id) }])));
      setAsking("");
    }} />}
  </>;
}

/** Nome da missão com o lápis ao lado: edita no próprio lugar e salva na pasta da missão. */
function MissionTitle({ name, as: Tag, onRename }: { name: string; as: "h1" | "h3"; onRename: (name: string) => Promise<boolean> }) {
  const [text, setText] = useState<string | null>(null), field = useRef<HTMLInputElement>(null);
  const editing = text !== null, clean = (text || "").trim();
  useEffect(() => { if (editing) field.current?.select(); }, [editing]);
  if (!editing) return <div className="ni-title"><Tag className="nk-h">{name}</Tag>
    <button type="button" className="nk-icon" aria-label={`Editar nome de ${name}`} onClick={() => setText(name)}><Pencil size={18} /></button></div>;
  return <form className="ni-rename" onSubmit={(e) => { e.preventDefault(); if (!clean) return; if (clean === name) setText(null); else void onRename(clean).then((ok) => ok && setText(null)); }}>
    <input ref={field} className="ni-input" aria-label="Nome da missão" maxLength={80} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setText(null); } }} />
    <button className="nk-icon ni-ok" aria-label="Salvar nome" disabled={!clean}><Check size={20} /></button>
    <button type="button" className="nk-icon" aria-label="Cancelar edição do nome" onClick={() => setText(null)}><X size={20} /></button></form>;
}

/** "Que tipo é cada veículo?": resolve de uma vez os veículos cadastrados antes dos tipos existirem. */
function ClassifyVehicles({ vehicles, onSave, onBack }: { vehicles: { id: string; name: string }[]; onSave: (types: [string, Transport][]) => void; onBack: () => void }) {
  const [picked, setPicked] = useState<Record<string, Transport>>({});
  const ready = vehicles.filter((v) => picked[v.id]);
  return <div className="ni-wizard">
    <header className="ni-top"><button type="button" className="nk-icon" aria-label="Voltar" onClick={onBack}><ArrowLeft size={22} /></button></header>
    <h1 className="nk-h ni-q">Que tipo é cada veículo?</h1><p className="nk-mu ni-hint">Você só precisa informar uma vez. Vale para a frota e para as missões.</p>
    <div className="ni-body"><div className="nk-card ni-classify">
      {vehicles.map((v) => <div key={v.id}><p><b>{v.name}</b>{picked[v.id] ? <Check size={18} aria-hidden="true" /> : <small className="nk-wa">Falta o tipo</small>}</p>
        <VehicleTypeTiles compact label={`Tipo de ${v.name}`} value={picked[v.id] || ""} onChange={(type) => setPicked({ ...picked, [v.id]: type })} /></div>)}
    </div></div>
    <footer className="ni-foot"><p><b>{ready.length} de {vehicles.length} {vehicles.length === 1 ? "definido" : "definidos"}</b><span>Você pode terminar depois</span></p>
      <button type="button" className="nk-btn" disabled={!ready.length} onClick={() => onSave(ready.map((v) => [v.id, picked[v.id]]))}>{ready.length ? `Salvar ${plural(ready.length, "veículo", "veículos")}` : "Escolha os tipos"}</button></footer>
  </div>;
}

export function Intelligence({ companyName, simulator = "", bus, onVoice }: { companyName: string; simulator?: string; bus: boolean; onVoice: () => void }) {
  const api = useAutomaticOperations(), navigate = useNavigate(), lying = useHorizontalLayout(), desktop = useDesktopLayout(), wide = lying || desktop;
  const { vehicles: fleetVehicles, updateVehicle, updateSequence, users } = useOperationalStore();
  const [catalog, setCatalog] = useState<QueueCatalog>(), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [page, setPage] = useState<Page>("home"), [legacy, setLegacy] = useState(false), [progress, setProgress] = useState<DriverQueueView>();
  const [preview, setPreview] = useState("");
  const [enable, setEnable] = useState(false), [approved, setApproved] = useState(false);
  /** Tipos informados aqui que a frota ainda não devolveu (o cadastro recém-criado chega um instante depois). */
  const [justTyped, setJustTyped] = useState<Record<string, Transport>>({});
  const key = "nvu.intelligence.v1." + api.scopeKey;
  const [draft, setDraft] = useState<Draft | null>(() => { try { return readDraft(localStorage.getItem(key)); } catch { return null; } });
  const lock = useRef(false), root = useRef<HTMLDivElement>(null), first = useRef(true);

  const load = useCallback(async () => { const c = await api.loadCatalog(); setCatalog(c); return c; }, [api.loadCatalog]);
  /** Arrastar muda a tela na hora; a gravação da ordem segue em segundo plano, sem travar a página. */
  const order = useQueueOrder({ catalog, setCatalog, save: api.save, reload: load, scopeKey: api.scopeKey, onError: (e) => toast.error(queueError(e)) });
  const live = useRef(catalog); live.current = catalog;
  const run = useCallback(async (fn: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try { await order.flush(); await fn(); } catch (e) { setError(queueError(e)); toast.error(queueError(e)); } finally { lock.current = false; setBusy(false); }
  }, [order.flush]);
  useEffect(() => { void run(async () => { await load(); }); }, [run, load]);
  useEffect(() => {
    try { if (draft) localStorage.setItem(key, JSON.stringify(draft)); else localStorage.removeItem(key); } catch { /* o rascunho continua na memória */ }
  }, [draft, key]);
  const place = typeof page === "string" ? page : page.mission;
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    root.current?.scrollIntoView({ block: "start" }); setError("");
  }, [place, draft?.step]);

  const saved = useMemo(() => new Map((fleetVehicles || []).map((v) => [v.id, vehicleTypeOf(v, bus)] as const)), [fleetVehicles, bus]);
  const typeOf = (id: string): Transport | "" => (bus ? "onibus" : saved.get(id) || justTyped[id] || "");
  const setType = async (id: string, type: Transport) => { await updateVehicle(id, { vehicleCategory: categoryOf(type) }); setJustTyped((now) => ({ ...now, [id]: type })); };
  const photoOf = (id: string) => users?.find((u) => u.id === id)?.profilePhotoURL;
  const header = <><PageHeader title="NVU Intelligence" description="Planeje missões e deixe a fila andar sozinha." companyName={companyName} simulator={simulator} />
    <IntelligenceTabs value="missions" onChange={(tab) => tab === "voice" && onVoice()} /></>;
  const shell = (children: React.ReactNode) => <div ref={root} className="nvu-central-page nvu-b2p nvu-ni nk" data-gx-root={gxRoot(!lying)} data-ni-page={typeof page === "string" ? page : "mission"} aria-busy={busy}>
    <GestaoThemeMarker /><div className="nvu-central-stack">{children}</div></div>;
  const retry = <div className="nk-card is-warn ni-gap" role="alert"><div className="nk-row"><TriangleAlert size={21} /><span><b>{error}</b></span>
    <button type="button" className="nk-link" disabled={busy} onClick={() => run(async () => { await load(); setProgress(undefined); })}>Atualizar dados</button></div></div>;
  if (!catalog) return shell(<>{header}{error ? retry : <div className="nk-card is-hero ni-loading" role="status"><RoadLines /><h2 className="nk-h">Conferindo sua empresa…</h2><i /><i /></div>}</>);

  const cat = catalog;
  const missions = cat.settings.queues.filter((q) => q.mission && q.state !== "archived"), active = missions.filter((q) => q.state === "active");
  const folder = (q: OperationalQueue) => cat.folders.find((f) => f.id === q.folderId);
  const nameOf = (q: OperationalQueue) => folder(q)?.name || "Missão";
  const rowsOf = (q: OperationalQueue) => q.orderIds.map((id) => { const c = cat.contracts.find((x) => x.id === id); return { id, pay:q.mission?.rewards?.[id], kind: c?.intelligenceKind, name: shortName(c?.name), trips: c?.totalDeliveries, days: c?.deadlineDays }; });
  const peopleOf = (q: OperationalQueue) => (q.audience === "all" ? cat.drivers.length : q.driverIds.length);
  const untyped = cat.vehicles.filter((v) => !typeOf(v.id));
  const countOf = (k: Transport) => cat.vehicles.filter((v) => typeOf(v.id) === k).length;
  /** Só os tipos que a empresa tem: quem não trabalha com ônibus não vê Ônibus. */
  const fleetKinds = kinds.filter((k) => countOf(k) > 0);
  const save = (action: string, input: object) => api.save({ action, ...input, expectedRevision: (live.current || cat).configRevision });
  const update = (action: string, input: object, done?: () => void) => run(async () => { await save(action, input); setProgress(undefined); await load(); toast.success("Alterações salvas."); done?.(); });
  const rename = async (q: OperationalQueue, name: string) => {
    let ok = false;
    await run(async () => { await updateSequence(q.folderId, { name }); await load(); ok = true; toast.success("Nome atualizado."); });
    return ok;
  };
  const goHome = () => { setPage("home"); setProgress(undefined); };
  const start = () => { setDraft(initial(cat, bus)); setPage("edit"); };
  const openProgress = (driverId?: string) => { setPage("progress"); const id = driverId || cat.drivers[0]?.id; if (id) void run(async () => setProgress(await api.loadProgress(id))); };
  const createAsset = async (asset: "vehicle" | "trailer", name: string, type: Transport) => {
    let id: string | undefined;
    await run(async () => {
      await save("newModel", { asset, name });
      const current = await load();
      id = (asset === "trailer" ? current.trailers : current.vehicles)?.find((row) => row.name === name)?.id;
      // Se só o tipo falhar, o veículo fica "Sem tipo" e o app pergunta antes de usar (o erro já foi mostrado por quem salva).
      if (id && asset === "vehicle") await setType(id, type).catch(() => {});
    });
    return id;
  };
  const submit = (d: Draft) => void run(async () => {
    if(d.operations.some(o=>o.pay?.on || o.pay?.floor) && cat.missionRewardsVersion!==1)
      throw new Error("O servidor ainda não aceita recompensas. O rascunho foi mantido.");
    const prep = await api.loadPreparation();
    if (!prep.enabled) {
      if (!prep.ready) { setLegacy(true); throw new Error("Confira as pendências da empresa antes de ativar."); }
      if (!approved) { setEnable(true); return; }
      await api.enableOperationalCommands();
      if (!(await api.loadPreparation()).enabled) throw new Error("A habilitação não foi confirmada.");
    }
    await save("saveMission", {
      name: d.name.trim(), fleet: d.fleet, operations: d.operations,
      audience: d.audience === "all" && d.newcomers ? "all" : "selected",
      driverIds: d.audience === "new" ? [] : d.audience === "all" ? cat.drivers.map((m) => m.id) : d.driverIds,
      newcomers: d.audience === "new" || d.newcomers, repeat: d.repeat,
    });
    setDraft(null); setEnable(false); setApproved(false); goHome(); toast.success("Missão ativada."); await load();
  });
  const setState = (q: OperationalQueue) => update("setState", { queueId: q.id, state: q.state === "active" ? "paused" : "active" });
  const top = (title: string, onBack: () => void) => <header className="ni-top"><button type="button" className="nk-icon" aria-label="Voltar" onClick={onBack}><ArrowLeft size={22} /></button><b className="nk-grow">{title}</b></header>;
  const pauseButton = (q: OperationalQueue) => <button type="button" className="nk-cut nk-btn2" onClick={() => setState(q)}>{q.state === "active" ? <><Pause size={17} />Pausar</> : <><Play size={17} />Retomar</>}</button>;
  const stats = (q: OperationalQueue) => { const rows = rowsOf(q); return <>
    <dl className="ni-stats"><div><dt>Operações</dt><dd className="nk-num">{rows.length}</dd></div><div><dt>Viagens</dt><dd className="nk-num">{rows.reduce((n, r) => n + (r.trips || 0), 0)}</dd></div>
      <div><dt>Motoristas</dt><dd className="nk-num">{peopleOf(q)}{q.audience === "selected" && q.mission?.newcomers ? <small> + novos</small> : null}</dd></div></dl><KindCounts rows={rows} /></>; };
  const stateTag = (q: OperationalQueue) => <span className={`nk-tag${q.state === "active" ? " is-ok" : ""}`}>{q.state === "active" ? "Ativa" : "Pausada"}</span>;

  const typeNotice = !!untyped.length && <div className="nk-card is-warn ni-gap"><button type="button" className="nk-row" onClick={() => setPage("types")}><TriangleAlert size={22} />
    <span><b>{plural(untyped.length, "veículo sem tipo", "veículos sem tipo")}</b><small>Informe se é Truck, Carreta ou Ônibus</small></span><strong className="nk-wa">Definir</strong></button></div>;
  const fleetCard = <><Section title="Sua frota" note={`${plural(cat.vehicles.length, "veículo", "veículos")}${cat.trailers?.length ? ` · ${plural(cat.trailers.length, "reboque", "reboques")}` : ""}`} />
    <div className="nk-card">{fleetKinds.map((k) => <div key={k} className="nk-row ni-fleet"><span><VehicleSilhouette type={k} height={22} /></span><b className="nk-grow">{labels[k]}</b><span className="nk-num">{countOf(k)}</span></div>)}
      {!fleetKinds.length && <p className="ni-empty">{cat.vehicles.length ? "Informe o tipo dos veículos para ver a frota aqui." : "Nenhum veículo cadastrado."}</p>}</div></>;
  const historyRow = <LinkRow icon={<History size={20} />} title="Filas e histórico" hint="Trabalhos anteriores e ajustes" onClick={() => setLegacy(true)} />;
  const draftCard = draft && <div className="nk-card is-hero"><RoadLines /><div className="ni-over"><p className="nk-mu">Rascunho · Etapa {draft.step} de {STEPS}</p><h2 className="nk-h">{draft.name || "Nova missão"}</h2>
    <div className="ni-actions"><button type="button" className="nk-btn" onClick={() => setPage("edit")}>Continuar<ArrowRight size={19} /></button>
      <button type="button" className="nk-cut nk-btn2" onClick={() => { if (window.confirm("Descartar este rascunho?")) setDraft(null); }}>Descartar rascunho</button></div></div></div>;

  const sortMissions = (from: number, to: number) => {
    const ids = move(missions.map((x) => x.id), from, to);
    order.moveQueues(cat.settings.queues.filter((x) => x.state !== "archived").map((x) => (x.mission ? ids.shift()! : x.id)));
  };
  /** Fila entre as missões: a de cima é enviada primeiro. */
  const missionOrder = (current?: string) => missions.length > 1 && <>
    <Section title="Fila de missões" note={order.noteFor("") || "A de cima vai primeiro"} />
    <div className="nk-card"><Sortable label="Ordem das missões" onMove={sortMissions}>{missions.map((q, i) => <li key={q.id} className="nk-row ni-queue"><i><b>{pad(i + 1)}</b></i>
      <span className="nk-grow"><b>{nameOf(q)}</b><small>{plural(q.orderIds.length, "operação", "operações")}{q.id === current ? " · esta missão" : ""}</small></span>{stateTag(q)}<SortHandle name={nameOf(q)} /></li>)}</Sortable></div></>;

  const missionCard = (q: OperationalQueue) => <article key={q.id} className="nk-card is-hero ni-mission"><RoadLines /><div className="ni-over"><header><MissionTitle key={nameOf(q)} as="h3" name={nameOf(q)} onRename={(name) => rename(q, name)} />{stateTag(q)}</header>{stats(q)}
    <SummaryLine cost={total(rowsOf(q))}/><div className="ni-duo"><button type="button" className="nk-cut nk-btn2" onClick={() => setPage({ mission: q.id })}><ListOrdered size={18} />Ver operações</button>{pauseButton(q)}</div></div></article>;
  const missionsNote = active.length === missions.length ? plural(active.length, "ativa", "ativas") : `${active.length} de ${missions.length} ativas`;
  const shown = missions.find((q) => q.id === preview) || missions[0];

  /** Computador: a página inteira cabe na janela. As missões já aparecem na ordem de envio e se arrastam ali mesmo; à direita, pessoas e frota. Cada lista rola no próprio painel. */
  const homeDesktop = () => <>{header}<div className="ni-cols dk-cols"><div className="dk-col">
    <div className="dk-head"><Section title="Missões" note={(missions.length > 1 && order.noteFor("")) || missionsNote} />{!draft && <button type="button" className="nk-btn" onClick={start}><Plus size={18} />Nova missão</button>}</div>
    <div className="ni-board dk-scroll">{draftCard}<Sortable label="Ordem das missões" className="ni-board-list" disabled={missions.length < 2} onMove={sortMissions}>{missions.map((q, i) =>
      <li key={q.id} className="nk-card ni-line" data-on={q.id === shown.id ? "" : undefined} onClick={(e) => { if (!(e.target as HTMLElement).closest("button,input")) setPreview(q.id); }}>
        {missions.length > 1 && <SortHandle name={nameOf(q)} />}<i>{pad(i + 1)}</i><div className="nk-grow"><MissionTitle key={nameOf(q)} as="h3" name={nameOf(q)} onRename={(name) => rename(q, name)} />{stats(q)}<SummaryLine cost={total(rowsOf(q))}/></div>
        {stateTag(q)}<div className="ni-duo"><button type="button" className="nk-cut nk-btn2" onClick={() => setPage({ mission: q.id })}><ListOrdered size={17} />Ver operações</button>{pauseButton(q)}</div></li>)}</Sortable></div>
    <div className="dk-head"><Section title={`Operações de ${nameOf(shown)}`} note={plural(shown.orderIds.length, "operação", "operações")} />
      <button type="button" className="nk-link" onClick={() => setPage({ mission: shown.id })}>Organizar</button></div>
    <div className="nk-card dk-fill dk-scroll"><ol className="ni-route ni-lines">{rowsOf(shown).map((r, i) => <Stop key={r.id} index={i} kind={r.kind} name={r.name} trips={r.trips} days={r.days} />)}</ol></div>
  </div><div className="dk-col">
    {typeNotice}
    <div className="dk-head"><Section title="Motoristas" note={String(cat.drivers.length)} />{cat.drivers.length > 0 && <button type="button" className="nk-link" onClick={() => openProgress()}>Ver progresso</button>}</div>
    <div className="nk-card dk-fill dk-scroll">{cat.drivers.map((d) => <button key={d.id} type="button" className="nk-row" onClick={() => openProgress(d.id)}><Avatar name={d.name} photo={photoOf(d.id)} /><span className="nk-grow"><b>{d.name}</b></span><ArrowRight size={16} /></button>)}
      {!cat.drivers.length && <p className="ni-empty">Aguardando o primeiro motorista.</p>}</div>
    {fleetCard}
    <div className="ni-links"><button type="button" className="nk-link" onClick={() => navigate("/admin/trabalhos-ativos")}><Flag size={16} />Trabalhos ativos</button>
      <button type="button" className="nk-link" onClick={() => setLegacy(true)}><History size={16} />Filas e histórico</button></div>
  </div></div></>;

  const home = desktop && missions.length > 0 ? homeDesktop() : <>{header}<div className="ni-cols"><div>
    {draftCard}
    {!missions.length && !draft && <div className="nk-card is-hero"><RoadLines /><div className="ni-over"><h2 className="nk-h ni-big">Monte sua<br />primeira missão</h2>
      <p className="nk-mu">Escolha os transportes e as metas. Cada motorista recebe a próxima operação ao terminar a anterior.</p>
      <div className="ni-convoy" aria-hidden="true">{(fleetKinds.length ? fleetKinds : kinds).map((k) => <VehicleSilhouette key={k} type={k} height={25} />)}</div>
      <div className="ni-actions is-stack"><button type="button" className="nk-btn" onClick={start}>Criar com o Intelligence<ArrowRight size={19} /></button></div></div></div>}
    {missions.length > 0 && <>
      <Section title="Missões" note={missionsNote} />
      {missions.map(missionCard)}
      {missionOrder()}
      {!draft && <div className="ni-new"><button type="button" className="nk-btn" onClick={start}><Plus size={19} />Nova missão</button></div>}
      {wide && <><Section title={`Operações de ${nameOf(missions[0])}`} note={plural(missions[0].orderIds.length, "operação", "operações")} />
        <div className="nk-card"><ol className="ni-route">{rowsOf(missions[0]).slice(0, ROUTE_PREVIEW).map((r, i) => <Stop key={r.id} index={i} kind={r.kind} name={r.name} trips={r.trips} days={r.days} />)}</ol>
          {missions[0].orderIds.length > ROUTE_PREVIEW && <div className="ni-listfoot nk-line"><button type="button" className="nk-link" onClick={() => setPage({ mission: missions[0].id })}>Ver as {missions[0].orderIds.length} operações</button></div>}</div></>}
    </>}
  </div><div>
    {typeNotice}
    {missions.length > 0 && (wide && cat.drivers.length ? <><Section title="Motoristas" note={String(cat.drivers.length)} />
      <div className="nk-card">{cat.drivers.slice(0, 6).map((d) => <button key={d.id} type="button" className="nk-row" onClick={() => openProgress(d.id)}><Avatar name={d.name} photo={photoOf(d.id)} /><span className="nk-grow"><b>{d.name}</b><small>Ver progresso</small></span><ArrowRight size={17} /></button>)}
        {cat.drivers.length > 6 && <div className="ni-listfoot nk-line"><button type="button" className="nk-link" onClick={() => openProgress()}>Ver todos</button></div>}</div></>
      : <><Section title="Acompanhar" /><div className="nk-card"><LinkRow icon={<Users size={20} />} title="Progresso por motorista" hint="Operação atual e decisões" onClick={() => openProgress()} />
        <LinkRow icon={<Flag size={20} />} title="Trabalhos ativos" hint="Abrir a Central de gestão" onClick={() => navigate("/admin/trabalhos-ativos")} />{historyRow}</div></>)}
    {fleetCard}
    {(!missions.length || (wide && !!cat.drivers.length)) && <div className="nk-card ni-gap">{missions.length > 0 && <LinkRow icon={<Flag size={20} />} title="Trabalhos ativos" hint="Abrir a Central de gestão" onClick={() => navigate("/admin/trabalhos-ativos")} />}{historyRow}</div>}
  </div></div></>;

  function missionPage(q: OperationalQueue) {
    const rows = rowsOf(q), garage = <MissionFleet key={q.id + JSON.stringify(q.mission!.fleet)} queue={q} catalog={cat} typeOf={typeOf} setType={setType} save={update} />;
    const [frame, column] = desktop ? [" dk-cols", "dk-col"] : ["", undefined];
    return <>{top("Missão", goHome)}<div className={"ni-cols" + frame}><div className={column}>
      <div className="nk-card is-hero"><RoadLines /><div className="ni-over ni-mission"><header><MissionTitle key={nameOf(q)} as="h1" name={nameOf(q)} onRename={(name) => rename(q, name)} />{stateTag(q)}</header>{stats(q)}
        <div className="ni-duo">{pauseButton(q)}<button type="button" className="nk-cut nk-btn2" onClick={() => {
          if (window.confirm("Encerrar a missão para novas atribuições? Os trabalhos em andamento serão mantidos.")) void update("setState", { queueId: q.id, state: "archived" }, goHome);
        }}>Encerrar</button></div></div></div>
      <Overview cost={total(rows)} n={peopleOf(q)}/>
      {!wide && garage}{!desktop && missionOrder(q.id)}
      <Section title="Operações" note={order.noteFor(q.id) || plural(rows.length, "operação", "operações")} />
      {rows.length > 1 && <p className="nk-mu ni-tip">Arraste para mudar a ordem de envio. A nova ordem é salva sozinha.</p>}
      <div className={desktop ? "nk-card dk-fill dk-scroll" : "nk-card"}><Sortable className="ni-route" label="Operações da missão" disabled={rows.length < 2} onMove={(from, to) => order.moveOperations(q.id, move(q.orderIds, from, to))}>{rows.map((r, i) =>
        <Stop key={r.id} index={i} kind={r.kind} name={r.name} trips={r.trips} days={r.days}
          note={r.pay?.floor ? <>{r.trips} viagens · {r.days} dias<br/>Frete no jogo · {game(r.pay.floor)} ou mais</>:undefined}
          handle={rows.length > 1 && <SortHandle name={`${r.name}, ${i + 1}ª operação`} />}>
          <ActivePay row={r} index={i+1} save={(pay,done)=>void update("missionReward",{queueId:q.id,contractId:r.id,pay},done)}/>
        </Stop>)}</Sortable></div>
    </div>{wide && <div className={column}>{garage}{desktop && missionOrder(q.id)}
      <DesktopSteps title="Como a missão anda" steps={[["Viagens aprovadas", "Cada viagem aprovada conta na operação atual do motorista."], ["Próxima operação", "Ao completar uma operação, a seguinte da lista é enviada sozinha."], ["Pausar ou encerrar", "Quem já recebeu termina o que está fazendo; o histórico fica guardado."]]} /></div>}</div></>;
  }

  function progressPage() {
    const data = progress, info = data?.intelligence;
    const driver = cat.drivers.find((d) => d.id === data?.driverId);
    const rows = data?.items.filter((r) => missions.some((q) => q.id === r.queueId)) || [], done = rows.filter((r) => r.state === "done").length;
    const percent = rows.length ? Math.round((done / rows.length) * 100) : 0;
    const decide = (decision: string) => void run(async () => {
      if (!data) return;
      await save("driverDecision", { driverId: data.driverId, decision, viewToken: data.viewToken }); await load(); setProgress(await api.loadProgress(data.driverId)); toast.success("Alterações salvas.");
    });
    const locked = info?.choice?.locked ? info.choice : null, vehicle = cat.vehicles.find((v) => v.id === locked?.current)?.name;
    return <>{top("Progresso por motorista", goHome)}
      {!cat.drivers.length ? <div className="nk-card"><p className="ni-empty">Aguardando o primeiro motorista.</p></div> : <div className="ni-drivers" role="group" aria-label="Motoristas">{cat.drivers.map((d) =>
        <button key={d.id} type="button" className="nk-cut" aria-pressed={d.id === data?.driverId} aria-label={d.name} onClick={() => run(async () => setProgress(await api.loadProgress(d.id)))}><Avatar name={d.name} photo={photoOf(d.id)} /><span>{d.name.split(" ")[0]}</span></button>)}</div>}
      {data && <div className={desktop ? "ni-cols dk-cols" : "ni-cols"}><div className={desktop ? "dk-col dk-scroll" : undefined}>
        <div className="nk-card is-hero"><RoadLines /><div className="ni-over">
          <p className="nk-mu">{info?.closed ? "Plano encerrado" : !info ? "Sem missão atribuída" : `${info.missionName || (missions.length === 1 ? nameOf(missions[0]) : "Plano")} · Ciclo ${info.cycle}`}</p><h1 className="nk-h ni-big">{driver?.name}</h1>
          {!!rows.length && <><p className="ni-count"><span><b className="nk-num">{done}</b> de {plural(rows.length, "operação", "operações")}</span><strong>{percent}%</strong></p><span className="nk-bar"><i style={{ width: `${percent}%` }} /></span></>}
        </div></div>
        {locked && <div className="nk-card ni-gap"><div className="nk-row"><span><b>{info?.kind ? labels[info.kind] : "Veículo"} fixo: {vehicle || "veículo da missão"}</b><small>Troca livre em {plural(Math.max(1, locked.minimum - locked.count), "operação", "operações")}</small></span>
          <button type="button" className="nk-link" onClick={() => decide("unlock")}>Liberar troca</button></div></div>}
        {(data.currentJob || data.reason === "review") && <div className="nk-card ni-gap">
          {data.currentJob && <LinkRow icon={<Flag size={20} />} title="Trabalho atual" hint="Conferir na Central de gestão" onClick={() => navigate("/admin/trabalhos-ativos")} />}
          {data.reason === "review" && <LinkRow icon={<History size={20} />} title="Conferir histórico" hint="Há operações para revisar antes de continuar" onClick={() => setLegacy(true)} />}</div>}
        {info?.closed ? <button type="button" className="nk-btn ni-gap" onClick={() => decide("resume")}>Reabrir plano</button>
          : !!rows.length && done === rows.length && <><Section title="Plano concluído" note="O que fazer agora?" /><div className="nk-card">
            <LinkRow title="Nova missão" hint="Adicionar ao plano" onClick={goHome} /><LinkRow title="Reiniciar" hint="Manter o histórico e abrir outro ciclo" onClick={() => decide("restart")} />
            <LinkRow title="Encerrar" hint="Finalizar para este motorista" onClick={() => decide("close")} /></div></>}
        {data.queues.length > 1 && <><Section title="Filas" /><div className="nk-card">{data.queues.map((q) => <div className="nk-row" key={q.id}><b className="nk-grow">{q.name}</b><small>{q.done} de {q.count}</small></div>)}</div></>}
      </div><div className={desktop ? "dk-col" : undefined}>
        {!!rows.length && <><Section title="Rota" note={plural(rows.length, "operação", "operações")} /><div className={desktop ? "nk-card dk-fill dk-scroll" : "nk-card"}><ol className="ni-route">{rows.map((r, i) =>
          <Stop key={r.queueId + r.id} index={i} kind={r.intelligenceKind} name={shortName(r.name)} trips={r.totalDeliveries} days={r.deadlineDays} note={r.issue}
            state={r.state === "done" ? "done" : r.state === "current" ? "current" : undefined}>
            {r.state === "current" ? <span className="nk-tag is-ok">Agora</span> : r.state === "review" ? <span className="nk-tag is-warn">Revisar</span> : r.state === "unavailable" ? <span className="nk-tag is-warn">Indisponível</span> : null}</Stop>)}</ol></div></>}
      </div></div>}</>;
  }
  const mission = typeof page === "object" ? missions.find((q) => q.id === page.mission) : undefined;
  return shell(<fieldset disabled={busy}>
    {page === "edit" && draft ? <MissionWizard draft={draft} setDraft={setDraft} catalog={cat} bus={bus} typeOf={typeOf} setType={setType} createAsset={createAsset} onExit={goHome} onSubmit={submit}
        enable={enable} approved={approved} setApproved={setApproved} photoOf={photoOf} />
      : page === "types" ? <ClassifyVehicles vehicles={untyped} onBack={goHome} onSave={(types) => void run(async () => {
          await Promise.all(types.map(([id, type]) => setType(id, type)));
          toast.success(plural(types.length, "veículo atualizado", "veículos atualizados") + "."); goHome();
        })} />
      : page === "progress" ? progressPage() : mission ? missionPage(mission) : home}
    {error && retry}
    {busy && <span className="ni-busy" role="progressbar" aria-label="Atualizando"><i /></span>}
    {legacy && <OperationalQueuesManager onClose={() => { setLegacy(false); void run(async () => { await load(); }); }} />}
  </fieldset>);
}
/** "Carreta · Sider" vira "Sider": o desenho ao lado já diz o tipo. */
function shortName(name?: string) {
  const label = Object.values(labels).find((l) => name?.startsWith(l + " · "));
  return label ? bodyLabel(name!.slice(label.length + 3)) : name || "Operação";
}
