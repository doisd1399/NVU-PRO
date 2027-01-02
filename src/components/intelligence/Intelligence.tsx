import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, ChevronDown, History, Pause, Pencil, Play, Plus, Trash2, TriangleAlert, Truck, Wallet, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAutomaticOperations } from "../../contexts/AutomaticOperationsProvider";
import { useOperationalStore } from "../../context/AppContext";
import { useDesktopLayout, useHorizontalLayout } from "../../hooks/useLandscapeWorkspace";
import { useQueueOrder } from "../../hooks/useQueueOrder";
import { categoryOf, vehicleTypeOf } from "../../lib/vehicleType";
import { folderName, kindOfContract, missionTeam, ordersFor, ordersOf, planOf, queuesOf } from "../../lib/intelligenceBoard";
import { cachedCatalog, readCatalogCache, writeCatalogCache } from "../../lib/operationalQueueCache";
import { SortHandle, Sortable } from "../common/Sortable";
import { PageBack } from "../common/BackStep";
import { DesktopSteps } from "../desktop/DesktopExtras";
import { Vehicle3D, VehicleTypeSheet, VehicleTypeTiles } from "../fleet/VehicleType";
import { OperationalQueuesManager } from "../admin/OperationalQueuesManager";
import { queueError } from "../operations/OperationalQueueUI";
import { driverOrderOf, orderQueueContracts, queueApplies, queuesForDriver, rewardsOf, type OperationalQueue, type QueueCatalog } from "../../../functions/src/operationalQueueModel";
import { bodyLabel, kinds, labels, type FleetRule, type Transport, type TripReward } from "../../../functions/src/intelligenceModel";
import { KindCounts, LinkRow, Pick, Segments, Stepper, Stop, SwitchRow } from "./parts";
import { initial, MAX_OPERATIONS, move, pad, plural, toggle, type Draft } from "./missionDraft";
import { MissionWizard } from "./MissionWizard";
import "./Intelligence.css";
import { useMissionDraft } from "./draftStorage";
import { useDriverProgress } from "./useDriverProgress";
import { ManagerHub, type HubArea } from "./hub/ManagerHub";
import { HubSection } from "./hub/ManagerHome";
import { TargetEditor, useTargets } from "./hub/TripGoals";
import { DriverPage, type RouteRow } from "./hub/DriverPage";
import { contractIdOf, MissionHead, MissionPage, MissionsArea, vehicleNames, type HubKit, type MissionRow, type MissionView } from "./hub/Missions";
import { DriverSequence } from "./hub/DriverSequence";
import { MissionList } from "./hub/MissionList";
import { AddOperations, DriversEditor, EDIT_TABS, offeredKinds, type EditTab, type NewOperations, type Participants } from "./hub/MissionEditor";
import { EditOperation, JobPayment, MissionPayments, Overview, fmt, total, game, type LiveChange, type LiveRow } from "./MissionRewards";

type Page = "home" | "edit" | "progress" | "sequence" | "types" | { mission: string; edit?: boolean };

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
    <HubSection title="Veículos" note="Vale para as próximas" />
    <div className="ni-garage">{used.map((k) => {
      const rule = fleet[k]!, ids = idsOf(k), on = open === k;
      const set = (patch: Partial<FleetRule>) => change({ ...fleet, [k]: { ...rule, vehicles: ids, ...patch } });
      const list = catalog.vehicles.filter((v) => typeOf(v.id) === k || ids.includes(v.id) || !typeOf(v.id));
      return <div key={k} className={`nk-card ni-garage-card${on ? " is-on" : ""}`}>
        <button type="button" className="ni-garage-top" aria-expanded={on} aria-controls={`ni-garage-${queue.id}-${k}`} onClick={() => setOpen(on ? "" : k)}>
          <span className="ni-garage-art"><Vehicle3D type={k} /></span>
          <span className="nk-grow"><b className="nk-h">{labels[k]}</b>{!ids.length && <small>Nenhum veículo escolhido</small>}
            {wrongOf(k) > 0 && <small className="nk-wa">{plural(wrongOf(k), "veículo sem o tipo certo", "veículos sem o tipo certo")}</small>}</span>
          <span className="ni-garage-n"><strong className="nk-num">{ids.length}</strong><small>{ids.length === 1 ? "veículo" : "veículos"}</small></span>
          <ChevronDown size={20} aria-hidden="true" /></button>
        {on && <div id={`ni-garage-${queue.id}-${k}`} className="ni-garage-list" role="group" aria-label={`Veículos: ${labels[k]}`}>
          {ids.length > 1 && <SwitchRow title="Manter o mesmo veículo" hint="Por motorista" on={!!rule.minimum} onChange={(yes) => set({ minimum: yes ? 3 : 0 })} />}
          {ids.length > 1 && !!rule.minimum && <div className="nk-row"><span><b>Operações até poder trocar</b></span>
            <Stepper label={labels[k] + " meta"} value={rule.minimum} onChange={(minimum) => set({ minimum })} /></div>}
          {list.map((v) => { const type = typeOf(v.id); return <Pick key={v.id} title={v.name} on={ids.includes(v.id)}
            tag={!type ? "Sem tipo" : type !== k ? `É ${labels[type]}` : undefined}
            onClick={() => (!type ? setAsking(v.id) : set({ vehicles: toggle(ids, v.id) }))} />; })}
          {!list.length && <p className="ni-empty">Nenhum veículo deste tipo na frota.</p>}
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
function MissionTitle({ name, as: Tag, onRename }: { name: string; as: "h2" | "h3"; onRename: (name: string) => Promise<boolean> }) {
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
    <PageBack onBack={onBack} /><header className="ni-top nvu-page-back"><button type="button" className="nk-icon" aria-label="Voltar" onClick={onBack}><ArrowLeft size={22} /></button></header>
    <h1 className="nk-h ni-q">Que tipo é cada veículo?</h1><p className="nk-mu ni-hint">Você só precisa informar uma vez. Vale para a frota e para as missões.</p>
    <div className="ni-body"><div className="nk-card ni-classify">
      {vehicles.map((v) => <div key={v.id}><p><b>{v.name}</b>{picked[v.id] ? <Check size={18} aria-hidden="true" /> : <small className="nk-wa">Falta o tipo</small>}</p>
        <VehicleTypeTiles compact label={`Tipo de ${v.name}`} value={picked[v.id] || ""} onChange={(type) => setPicked({ ...picked, [v.id]: type })} /></div>)}
    </div></div>
    <footer className="ni-foot"><p><b>{ready.length} de {vehicles.length} {vehicles.length === 1 ? "definido" : "definidos"}</b><span>Você pode terminar depois</span></p>
      <button type="button" className="nk-btn" disabled={!ready.length} onClick={() => onSave(ready.map((v) => [v.id, picked[v.id]]))}>{ready.length ? `Salvar ${plural(ready.length, "veículo", "veículos")}` : "Escolha os tipos"}</button></footer>
  </div>;
}

/** NVU Intelligence do empresário: as missões e tudo o que grava na empresa. A moldura, a estrela e as quatro áreas são do ManagerHub. */
export function Intelligence({ companyName, simulator = "", bus, onVoice }: { companyName: string; simulator?: string; bus: boolean; onVoice: () => void }) {
  const [area, setArea] = useState<HubArea>("home"), /** missão aberta: motoristas ou operações */ [view, setView] = useState<"team" | "route">("team"), [tab, setTab] = useState<EditTab>("operations"), [adding, setAdding] = useState(false), navigate = useNavigate();
  const api = useAutomaticOperations(), lying = useHorizontalLayout(), desktop = useDesktopLayout(), wide = lying || desktop;
  const { vehicles: fleetVehicles, updateVehicle, updateSequence, createContract, updateContract, deleteContract, deleteSequence, users } = useOperationalStore();
  const [catalog, setCatalog] = useState<QueueCatalog | undefined>(() => cachedCatalog(api.scopeKey)), /** o servidor já confirmou o que está na tela */ [fresh, setFresh] = useState(false), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [page, setPage] = useState<Page>("home"), /** de onde o motorista foi aberto */ [from, setFrom] = useState<Page>("home"), [legacy, setLegacy] = useState(false);
  const [enable, setEnable] = useState(false), [approved, setApproved] = useState(false);
  /** Tipos informados aqui que a frota ainda não devolveu (o cadastro recém-criado chega um instante depois). */
  const [justTyped, setJustTyped] = useState<Record<string, Transport>>({});
  const { draft, setDraft, reread } = useMissionDraft(api.scopeKey);
  /** Gravação de várias operações: "Salvando 3 de 12…" no botão da folha aberta. */
  const [saving, setSaving] = useState("");
  const lock = useRef(false), first = useRef(true), opening = useRef<Promise<void> | null>(null), scope = useRef(api.scopeKey);

  /** Catálogo em vigor; a leitura do servidor o atualiza na hora, sem esperar a tela redesenhar. */
  const live = useRef(catalog); live.current = catalog;
  const load = useCallback(async () => { const c = await api.loadCatalog(); live.current = c; setCatalog(c); setFresh(true); return c; }, [api.loadCatalog]);
  useEffect(() => { if (fresh && catalog) void writeCatalogCache(api.scopeKey, catalog); }, [fresh, catalog, api.scopeKey]);
  /** Arrastar muda a tela na hora; a gravação da ordem segue em segundo plano, sem travar a página. */
  const order = useQueueOrder({ catalog, setCatalog, save: api.save, reload: load, scopeKey: api.scopeKey, onError: (e) => toast.error(queueError(e)) });
  const run = useCallback(async (fn: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try {
      // Toque durante a conferência inicial: espera por ela. Se algo mudou na empresa, a pessoa revê a tela antes de gravar.
      const seen = live.current?.configRevision;
      if (opening.current) { await opening.current; if (seen !== undefined && live.current?.configRevision !== seen) { toast.info("A empresa acabou de ser atualizada. Confira e toque de novo."); return; } }
      await order.flush(); await fn(); } catch (e) { setError(queueError(e)); toast.error(queueError(e)); } finally { lock.current = false; setBusy(false); }
  }, [order.flush]);
  /** Abre com o último catálogo confirmado e confere com o servidor em segundo plano. */
  useEffect(() => {
    let gone = false; setError(""); setFresh(false);
    // Outra empresa: a tela não segue mostrando o catálogo da anterior.
    if (scope.current !== api.scopeKey) { scope.current = api.scopeKey; setCatalog(cachedCatalog(api.scopeKey)); }
    void readCatalogCache(api.scopeKey).then((c) => { if (!gone && c) setCatalog((now) => now || c); });
    const task = load().then(() => {}, (e) => { if (!gone) setError(queueError(e)); }).finally(() => { if (opening.current === task) opening.current = null; }); opening.current = task;
    return () => { gone = true; };
  }, [load, api.scopeKey]);
  // Ao abrir ou voltar a esta página vale o que está guardado: um rascunho já descartado ou ativado não reaparece.
  useEffect(() => { reread(); }, [reread, api.scopeKey]);
  const progress = useDriverProgress({ scopeKey: api.scopeKey, load: api.loadProgress, onError: (e) => { setError(queueError(e)); toast.error(queueError(e)); } });
  const firstDriver = catalog?.drivers[0]?.id, watching = !!catalog?.settings.queues.some((q) => q.state !== "archived");
  // O progresso do primeiro motorista já vem pronto quando a página é aberta.
  useEffect(() => { if (watching) progress.prepare(firstDriver); }, [watching, firstDriver, progress.prepare]);
  const place = typeof page === "string" ? page : `${page.mission}${page.edit ? ":edit" : ""}`;
  const spots = useRef<Record<string, number>>({}), back = useRef(false);
  const leave = () => { spots.current[`${area}|${place}`] = Math.max(window.scrollY, scroller()?.scrollTop || 0); };
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    // Voltar devolve a lista onde a pessoa estava; entrar em uma página começa do topo.
    const y = back.current ? spots.current[`${area}|${place}`] || 0 : 0; back.current = false;
    window.scrollTo(0, y); if (y) scroller()?.scrollTo(0, y); setError("");
  }, [place, draft?.step, area]);

  const saved = useMemo(() => new Map((fleetVehicles || []).map((v) => [v.id, vehicleTypeOf(v, bus)] as const)), [fleetVehicles, bus]);
  const typeOf = (id: string): Transport | "" => (bus ? "onibus" : saved.get(id) || justTyped[id] || "");
  const setType = async (id: string, type: Transport) => { await updateVehicle(id, { vehicleCategory: categoryOf(type) }); setJustTyped((now) => ({ ...now, [id]: type })); };
  const photoOf = (id: string) => users?.find((u) => u.id === id)?.profilePhotoURL;
  const goHome = () => setPage("home"), openMission = (id: string) => { leave(); setView("team"); setPage({ mission: id }); }, editMission = (id: string) => { setTab("operations"); setAdding(false); setPage({ mission: id, edit: true }); };
  /** Uma etapa para trás: editar volta para a missão; o motorista, para onde ele foi aberto. */
  const goBack = () => { back.current = true; setPage(typeof page === "object" && page.edit ? { mission: page.mission } : page === "sequence" ? "progress" : page === "progress" ? from : "home"); };
  const shell = (children: React.ReactNode, missionsHome?: (kit: HubKit) => React.ReactNode, inner?: (kit: HubKit) => React.ReactNode) => <ManagerHub catalog={catalog} companyName={companyName} simulator={simulator} bus={bus} page={typeof page === "string" ? page : "mission"} place={place} onBack={goBack} onHome={goHome} busy={busy} checking={!fresh && !error} error={error} retry={retry} draft={draft}
      area={area} onArea={setArea} missions={(kit) => <fieldset disabled={busy || !fresh}>{missionsHome?.(kit)}</fieldset>} inner={(kit) => <fieldset disabled={busy || !fresh}>{inner?.(kit)}</fieldset>} typeOf={typeOf} photoOf={photoOf} nameOf={(q) => catalog?.folders.find((f) => f.id === q.folderId)?.name || "Missão"}
      onStart={() => { if (!catalog) return; setDraft(initial(catalog, bus)); setPage("edit"); }} onContinue={() => setPage("edit")} onDiscard={discard} onProgress={(id) => progressRef.current(id)}
      onInclude={(q, ids) => includeRef.current(q, ids)} onVoice={onVoice} onLegacy={() => setLegacy(true)}>{children}{legacyPanel}</ManagerHub>;
  /** Ações que dependem do catálogo já carregado; a moldura existe antes dele. */
  const progressRef = useRef<(id?: string) => void>(() => {}), includeRef = useRef<(q: OperationalQueue, ids: string[]) => void>(() => {});
  const discard = () => { if (window.confirm("Descartar este rascunho?")) setDraft(null); };
  const legacyPanel = legacy && <OperationalQueuesManager onClose={() => { setLegacy(false); void run(async () => { await load(); }); }} />;
  const retry = <div className="nk-card is-warn ni-gap" role="alert"><div className="nk-row"><TriangleAlert size={21} /><span><b>{error}</b></span>
    <button type="button" className="nk-link" disabled={busy} onClick={() => run(async () => { await load(); progress.clear(); if ((page === "progress" || page === "sequence") && progress.driverId) void progress.refresh(progress.driverId); })}>Atualizar dados</button></div></div>;
  const goals = useTargets(catalog?.companyId || "");
  if (!catalog) return shell(null);

  const cat = catalog;
  /** `complete`, `paysAll`: o servidor já aceita mudar repetição, novos aprovados e transportes de uma missão criada. */
  const complete = cat.missionEditVersion === 1, paysAll = cat.tripRewardsVersion === 1, /** sequência por motorista e missão sem ninguém marcado */ orders = cat.driverOrderVersion === 1, missions = queuesOf(cat);
  const folder = (q: OperationalQueue) => cat.folders.find((f) => f.id === q.folderId);
  const nameOf = (q: OperationalQueue) => folder(q)?.name || "Missão";
  const rowsOf = (q: OperationalQueue): MissionRow[] => ordersOf(cat, q).map((c) => ({ id: c.id, pay: rewardsOf(q)[c.id], kind: kindOfContract(c), name: shortName(c.name), trips: c.totalDeliveries, days: c.deadlineDays }));
  const peopleOf = (q: OperationalQueue) => cat.drivers.filter((d) => queueApplies(q, d.id)).length;
  const untyped = cat.vehicles.filter((v) => !typeOf(v.id));
  const save = (action: string, input: object) => api.save({ action, ...input, expectedRevision: (live.current || cat).configRevision });
  const update = (action: string, input: object, done?: () => void) => run(async () => { await save(action, input); progress.clear(); await load(); toast.success("Alterações salvas."); done?.(); });
  const rename = async (q: OperationalQueue, name: string) => {
    let ok = false;
    await run(async () => { await updateSequence(q.folderId, { name }); await load(); ok = true; toast.success("Nome atualizado."); });
    return ok;
  };
  const start = () => { setDraft(initial(cat, bus)); setPage("edit"); };
  const openProgress = (driverId?: string) => { leave(); setFrom(typeof page === "object" ? page : "home"); setPage("progress"); setError(""); const id = driverId || cat.drivers[0]?.id; if (id) progress.select(id); };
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
    if (!goals.defaults) throw new Error("Defina as metas semanal e mensal antes de ativar a missão.");
    if(d.operations.some(o=>o.pay?.on || o.pay?.floor) && cat.missionRewardsVersion!==1)
      throw new Error("O servidor ainda não aceita recompensas. O rascunho foi mantido.");
    const prep = await api.loadPreparation();
    if (!prep.enabled) {
      if (!prep.ready) { setLegacy(true); throw new Error("Confira as pendências da empresa antes de ativar."); }
      if (!approved) { setEnable(true); setPage("edit"); return; }
      await api.enableOperationalCommands();
      if (!(await api.loadPreparation()).enabled) throw new Error("A habilitação não foi confirmada.");
    }
    await save("saveMission", {
      name: d.name.trim(), fleet: d.fleet, operations: d.operations,
      audience: d.audience === "all" && d.newcomers ? "all" : "selected",
      driverIds: d.audience === "new" ? [] : d.audience === "all" ? cat.drivers.map((m) => m.id) : d.driverIds,
      newcomers: d.audience === "new" || d.newcomers, repeat: d.repeat,
    });
    setDraft(null); setEnable(false); setApproved(false); progress.clear(); setArea("missions"); goHome(); toast.success("Missão ativada."); await load();
  });
  progressRef.current = openProgress;
  /** A fila como o servidor a grava: todas as operações da pasta, na ordem certa, e só motoristas que ainda estão na empresa. */
  const queueInput = (c: QueueCatalog, q: OperationalQueue, patch: Partial<Participants> = {}) => {
    const now = c.settings.queues.find((x) => x.id === q.id) || q, audience = patch.audience || now.audience, ids = patch.driverIds || now.driverIds;
    return { queue: { folderId: q.folderId, state: now.state, audience, driverIds: audience === "all" ? [] : ids.filter((id) => c.drivers.some((d) => d.id === id)), orderIds: orderQueueContracts(c.contracts.filter((x) => x.sequenceId === q.folderId), now.orderIds).map((x) => x.id) }, folderToken: c.folders.find((f) => f.id === q.folderId)?.token };
  };
  /** Motorista sem missão entra na missão escolhida; a ordem das operações e quem já estava nela continuam iguais. */
  includeRef.current = (q, ids) => void update("saveQueue", queueInput(cat, q, { audience: "selected", driverIds: [...new Set([...q.driverIds, ...ids])] }));
  const saveDrivers = (q: OperationalQueue, p: Participants) => p.newcomers === undefined ? update("saveQueue", queueInput(live.current || cat, q, p)) : update("missionEdit", { queueId: q.id, ...p });
  /** Operações novas entram no fim da missão. Quem já terminou as outras passa a receber as novas. */
  const addOperations = (q: OperationalQueue, add: NewOperations) => void run(async () => {
    if (add.fleet) { await save("missionEdit", { queueId: q.id, fleet: { [add.kind]: add.fleet } }); await load(); }
    const label = add.kind === "carreta" ? cat.trailers?.find((t) => t.id === add.item)?.name || "" : add.item === "Carga aberta" ? add.item : bodyLabel(add.item), last = Math.max(rowsOf(q).length, ...cat.contracts.filter((c) => c.sequenceId === q.folderId).map((c) => c.sequenceOrder || 0));
    try {
      for (let i = 0; i < add.count; i++) await createContract({ companyId: cat.companyId, name: `${labels[add.kind]} · ${label}`, simulator: "", mode: "simple", deliveries: [], totalDeliveries: add.trips, deadlineDays: add.days, trailerId: add.kind === "carreta" ? add.item : null, sequenceId: q.folderId, sequenceOrder: last + 1 + i, ...(q.mission ? { intelligenceKind: add.kind } : {}) } as unknown as Parameters<typeof createContract>[0]);
    } finally { const now = await load(); await save("saveQueue", queueInput(now, q)); progress.clear(); await load(); }
    setAdding(false); toast.success(add.count > 1 ? `${add.count} operações adicionadas.` : "Operação adicionada.");
  });
  /** Operação criada pela missão é excluída; a de uma pasta da Central só sai da fila. Trabalho em andamento e histórico ficam. */
  const removeOperation = (q: OperationalQueue, row: MissionRow, running: number) => {
    const doing = running ? ` ${plural(running, "motorista está", "motoristas estão")} nela agora e ${running === 1 ? "termina" : "terminam"} normalmente.` : "";
    if (!window.confirm(`Remover ${row.name} de ${nameOf(q)}?${doing} O histórico é mantido.${q.mission ? "" : " A operação continua na Central de gestão."}`)) return;
    void run(async () => {
      if (q.mission) await deleteContract(row.id); else await updateContract(row.id, { sequenceId: null, sequenceOrder: null } as never);
      const now = await load(); await save("saveQueue", queueInput(now, q)); progress.clear(); await load(); toast.success("Operação removida.");
    });
  };
  /** Excluir a missão encerra a fila e tira do app a pasta e as operações que ela criou. A fila montada na Central só é encerrada: a pasta é da empresa. */
  const removeMission = (q: OperationalQueue) => {
    if (!window.confirm(q.mission ? `Excluir ${nameOf(q)}? As ${plural(rowsOf(q).length, "operação criada", "operações criadas")} por ela também serão excluídas. Trabalhos em andamento e o histórico são mantidos.` : `Encerrar ${nameOf(q)}? Ninguém mais recebe operações dela. A pasta e as operações continuam na Central de gestão.`)) return;
    void run(async () => {
      await save("setState", { queueId: q.id, state: "archived" });
      progress.clear();
      try { if (q.mission) await deleteSequence(q.folderId, { withMission: true }); } finally { await load(); goHome(); }
      toast.success(q.mission ? "Missão excluída." : "Missão encerrada.");
    });
  };
  /** Metas e pagamentos das operações da missão. O servidor confirma uma operação por vez; o que não mudou não é enviado. */
  const saveOperations = (q: OperationalQueue, changes: LiveChange[], done: () => void) => void run(async () => {
    const goals = changes.filter((c) => c.trips || c.days), pays = changes.filter((c) => c.pay);
    let sent = 0;
    try {
      if (goals.length) setSaving("Salvando…");
      await Promise.all(goals.map((c) => updateContract(c.id, { ...(c.trips ? { totalDeliveries: c.trips } : {}), ...(c.days ? { deadlineDays: c.days } : {}) })));
      let revision = (live.current || cat).configRevision;
      for (const c of pays) {
        if (pays.length > 1) setSaving(`Salvando ${sent + 1} de ${pays.length}…`);
        const result = await api.save({ action: "missionReward", queueId: q.id, contractId: c.id, pay: c.pay, expectedRevision: revision });
        revision = result?.settings?.revision ?? revision + 1; sent++;
      }
    } catch (e) {
      progress.clear(); await load().catch(() => {});
      throw sent ? new Error(`${sent} de ${pays.length} operações foram salvas. ${queueError(e)}`) : e;
    } finally { setSaving(""); }
    progress.clear(); await load(); toast.success("Alterações salvas."); done();
  });
  /** Trabalho avulso, aguardando início ou em andamento: o valor vale das próximas viagens em diante. */
  const loosePay = (job?: Record<string, any> | null) => {
    if (!job || !paysAll || job.partnership === true || job.partnershipId) return undefined;
    const pay = (job.tripReward || null) as TripReward | null, contract = cat.contracts.find((c) => c.id === (job.contractId || job.contratoId));
    const row: LiveRow = { id: String(job.id), index: 1, kind: (contract && kindOfContract(contract)) || undefined, name: shortName(String(job.contractName || contract?.name || "")), trips: Number(job.totalDeliveries || contract?.totalDeliveries) || 1, days: Number(contract?.deadlineDays) || 1, pay: pay || undefined };
    return { pay, edit: <JobPayment row={row} busy={saving} save={([change], done) => void run(async () => {
      setSaving("Salvando…");
      try { await save("jobReward", { jobId: row.id, pay: change.pay }); } finally { setSaving(""); }
      await load(); toast.success("Pagamento salvo."); done();
    })} /> };
  };
  const setState = (q: OperationalQueue) => update("setState", { queueId: q.id, state: q.state === "active" ? "paused" : "active" });
  const sortMissions = (from: number, to: number) => {
    order.moveQueues(move(missions.map((x) => x.id), from, to));
  };
  const views: MissionView[] = missions.map((q) => ({ queue: q, name: nameOf(q), rows: rowsOf(q), team: peopleOf(q) }));
  const vehicleName = (id: string) => cat.vehicles.find((v) => v.id === id)?.name;
  const liveOf = (m: MissionView): LiveRow[] => m.rows.flatMap((r, i) => r.trips && r.days && (r.kind || !m.queue.mission) ? [{ id: r.id, index: i + 1, kind: r.kind, name: r.name, trips: r.trips, days: r.days, pay: r.pay, plain: !m.queue.mission && !paysAll }] : []);
  /** Operação com rotas definidas (origem e destino de cada viagem) é editada no formulário dela, onde as rotas aparecem. */
  const editor = (m: MissionView, id: string, label?: string) => cat.contracts.find((c) => c.id === id)?.mode === "detailed"
    ? <button type="button" className={label ? "nk-cut nk-btn2 ni-gap" : "nk-icon editop"} aria-label={`Editar operação ${pad(m.rows.findIndex((r) => r.id === id) + 1)}, ${m.rows.find((r) => r.id === id)?.name || ""}`} onClick={() => navigate(`/admin/contract/${id}/edit`)}><Pencil size={label ? 17 : 18} />{label}</button>
    : <EditOperation rows={liveOf(m)} id={id} busy={saving} label={label} save={(changes, done) => saveOperations(m.queue, changes, done)} />;

  const missionsArea = (kit: HubKit) => <MissionsArea kit={kit} missions={views} draft={draft} untyped={untyped.length} note={order.noteFor("")} onNew={start} onContinue={() => setPage("edit")} onDiscard={discard} onTypes={() => setPage("types")} onOpen={openMission} onSort={sortMissions} />;
  /** Missão aberta: quem está nela, a rota das operações e o caminho para editar. */
  const openedMission = (kit: HubKit, m: MissionView) => <MissionPage kit={kit} mission={m} view={view} onView={setView} vehicleName={vehicleName} note={order.noteFor(m.queue.id)} editor={editor} onEdit={() => editMission(m.queue.id)} onPerson={openProgress}
    onSaveOrder={(q, ids, done) => { order.moveOperations(q.id, ids); void order.flush(); done(); }} />;

  /** Editar missão: nome, pausa e exclusão no topo; operações, motoristas e planejamento em abas. */
  function missionPage(kit: HubKit, m: MissionView) {
    const { queue: q, rows } = m, change = (changes: LiveChange[], done: () => void) => saveOperations(q, changes, done);
    const on = (id: string) => kit.people.filter((p) => p.job && contractIdOf(p) === id).length, offered = offeredKinds(cat, q, bus, typeOf, complete);
    const doing = (id: string) => { const p = kit.people.find((x) => x.id === id), row = p?.job ? rows.find((x) => x.id === contractIdOf(p)) : undefined; return p && row ? `${row.name}, ${p.done} de ${plural(p.total || row.trips || 0, "viagem", "viagens")}` : ""; };
    const live = liveOf(m), paid = live.filter((r) => r.pay?.on && r.pay.cents).length, canPay = live.length > 0 && !live[0].plain;
    const operations = <>{canPay && <div className="nk-card ni-gap"><LinkRow icon={<Wallet size={20} />} title="Pagamento por viagem" hint={paid ? `${paid} de ${plural(live.length, "operação", "operações")} com Pix` : "Defina quanto o motorista recebe"} onClick={() => setTab("plan")} /></div>}
      <HubSection title="Operações" note={order.noteFor(q.id) || plural(rows.length, "operação", "operações")} />
      <button type="button" className="nk-cut nk-btn2 iw-add-open" onClick={() => setAdding(true)}><Plus size={18} />Adicionar operação</button>
      {rows.length > 1 && <p className="nk-mu ni-tip"><span>Arraste para mudar a ordem de envio.</span><span>A nova ordem é salva sozinha.</span></p>}
      <div className="nk-card"><Sortable className="ni-route" label="Operações da missão" disabled={rows.length < 2} onMove={(from, to) => order.moveOperations(q.id, move(rows.map((r) => r.id), from, to))}>{rows.map((r, i) =>
        <Stop key={r.id} index={i} name={r.name}
          note={<>{plural(r.trips || 0, "viagem", "viagens")} · {plural(r.days || 0, "dia", "dias")}{on(r.id) > 0 && <span className="paidline">{plural(on(r.id), "motorista", "motoristas")} agora</span>}{total([r]) > 0 && <span className="paidline">{fmt(r.pay!.cents)} por viagem</span>}{r.pay?.floor ? <>{!total([r]) && <br />}Frete no jogo · {game(r.pay.floor)} ou mais</> : null}</>}
          handle={rows.length > 1 && <SortHandle name={`${r.name}, ${i + 1}ª operação`} />}>{editor(m, r.id)}
          {rows.length > 1 && <button type="button" className="nk-icon iw-drop" aria-label={`Remover operação ${pad(i + 1)}, ${r.name}`} onClick={() => removeOperation(q, r, on(r.id))}><Trash2 size={18} /></button>}</Stop>)}</Sortable></div></>;
    const drivers = <DriversEditor key={JSON.stringify([q.id, q.audience, q.driverIds, q.mission?.newcomers])} queue={q} drivers={cat.drivers} photoOf={photoOf} doing={doing} complete={complete} empties={orders} onSave={(p) => saveDrivers(q, p)} />;
    const planning = <>
      {canPay && <MissionPayments rows={live} busy={saving} save={change} />}
      {complete && q.mission && <><HubSection title="Ao terminar" /><div className="nk-card"><SwitchRow title="Repetir ao terminar" hint="Todas as missões criadas aqui recomeçam em um novo ciclo" on={!!cat.settings.plan?.repeat} onChange={(repeat) => update("missionEdit", { queueId: q.id, repeat })} /></div></>}
      {q.mission ? <><MissionFleet key={q.id + JSON.stringify(q.mission.fleet)} queue={q} catalog={cat} typeOf={typeOf} setType={setType} save={update} /></>
        : <><HubSection title="Veículos" /><div className="nk-card"><LinkRow icon={<Truck size={20} />} title="Veículos liberados" hint="Valem para todas as filas montadas na Central" onClick={() => setLegacy(true)} /></div></>}</>;
    // Na tela larga as operações ficam sempre à vista, com motoristas e planejamento ao lado.
    const side: EditTab = wide && tab === "operations" ? "drivers" : tab, body = side === "operations" ? operations : side === "drivers" ? drivers : planning;
    const tabs = <Segments label="Editar" value={side} onChange={(v) => setTab(v)} options={wide ? EDIT_TABS.slice(1) : EDIT_TABS} />;
    return <div className="iw-wide iw-options-page"><MissionHead mission={m} pace={kit.pace(q.id)} title={<MissionTitle key={m.name} as="h2" name={m.name} onRename={(name) => rename(q, name)} />}><KindCounts rows={rows} />
        <div className="iw-duo"><button type="button" className="nk-cut nk-btn2" onClick={() => setState(q)}>{q.state === "active" ? <><Pause size={17} />Pausar</> : <><Play size={17} />Retomar</>}</button><button type="button" className="nk-cut nk-btn2 is-danger" onClick={() => removeMission(q)}><Trash2 size={17} />{q.mission ? "Excluir" : "Encerrar"}</button></div></MissionHead>
      <Overview cost={total(rows)} n={m.team} />
      {wide ? <div className="iw-pair iw-edit"><div>{operations}</div><div>{tabs}{body}</div></div> : <div className="iw-edit">{tabs}{body}</div>}
      {adding && <AddOperations catalog={cat} offered={offered} used={q.mission ? kinds.filter((k) => !!q.mission!.fleet[k]) : null} typeOf={typeOf} room={MAX_OPERATIONS - rows.length} busy={busy} onSave={(add) => addOperations(q, add)} onClose={() => setAdding(false)} />}</div>;
  }

  function driverPage(kit: HubKit) {
    const data = progress.view, info = data?.intelligence, driverId = progress.driverId, person = kit.people.find((p) => p.id === driverId);
    if (!person) return <div className="nk-card"><p className="ni-empty">Aguardando o primeiro motorista.</p></div>;
    /** Antes da primeira resposta a rota vem do plano e dos trabalhos que o app já tem; depois vale a do servidor. */
    const known = data ? null : planOf(cat, driverId, kit.jobs).finished, payOf = (id: string) => rewardsOf(missions.find((q) => rewardsOf(q)[id]))[id];
    const ownOrder = driverOrderOf(cat.settings, driverId), own = queuesForDriver(missions.filter((q) => queueApplies(q, driverId)), ownOrder), active = own.filter((q) => q.state === "active"), mine = active.length ? active : own;
    /** Missão que não inclui a pessoa, mas em que ela trabalha por envio direto: aparece o que já fez e o que faz agora. */
    const extra = missions.filter((q) => !own.includes(q) && missionTeam(q, new Set(ordersOf(cat, q).map((c) => c.id)), [person]).length > 0), all = extra.length && !active.length ? extra : [...mine, ...extra], several = all.length > 1, tag = (id: string) => several ? { mission: folderName(cat, id) } : {};
    const inOrder = (q: OperationalQueue, list: MissionRow[]) => { const at = ordersFor(cat, q, driverId).map((c) => c.id); return [...list].sort((a, b) => at.indexOf(a.id) - at.indexOf(b.id)); };
    const rows: RouteRow[] = known ? mine.flatMap((q) => inOrder(q, rowsOf(q)).map((r): RouteRow => ({ ...r, ...tag(q.folderId), key: q.id + r.id, state: known.has(r.id) ? "done" : "pending" })))
      : data!.items.map((r): RouteRow => ({ id: r.id, key: r.queueId + r.id, ...tag(r.queueId), kind: kindOfContract(r), name: shortName(r.name), trips: r.totalDeliveries, days: r.deadlineDays, pay: r.missionReward || payOf(r.id), state: r.state, issue: r.issue }));
    if (extra.length) { const made = kit.finishedOf(driverId), now = contractIdOf(person); rows.push(...extra.flatMap((q) => rowsOf(q).map((r): RouteRow => ({ ...r, ...tag(q.folderId), key: q.id + r.id, state: r.id === now ? "current" : made.has(r.id) ? "done" : "outside" })))); }
    /** Reiniciar e encerrar valem para as missões com ciclo; a fila comum não se repete. */
    const cyclic = data?.items.filter((r) => missions.some((q) => q.mission && q.id === r.queueId)) || [], finished = cyclic.length > 0 && cyclic.every((r) => r.state === "done");
    const sequenceSaved = () => { setPage("progress"); void progress.refresh(driverId); };
    const decide = (decision: string) => void run(async () => {
      // A decisão vale para o que o servidor tem agora: se ainda há uma consulta em andamento, espera por ela.
      const fresh = await progress.fetch(driverId);
      await save("driverDecision", { driverId, decision, viewToken: fresh.viewToken }); progress.clear(); await Promise.all([load(), progress.refresh(driverId)]); toast.success("Alterações salvas.");
    });
    const locked = info?.choice?.locked ? info.choice : null;
    const vehicles = (row: MissionRow) => { const mine = person.job && contractIdOf(person) === row.id ? vehicleName(String(person.job.vehicleId || "")) : undefined; return mine ? [mine] : vehicleNames(missions.find((q) => ordersOf(cat, q).some((c) => c.id === row.id))?.mission?.fleet, row.kind, vehicleName); };
    const edit = (row: MissionRow) => { const m = views.find((v) => v.rows.some((r) => r.id === row.id)); return m ? editor(m, row.id, "Editar operação e pagamento") : null; };
    const todo = own.reduce((n, q) => n + ordersOf(cat, q).filter((c) => c.id !== (person.job ? contractIdOf(person) : "") && !kit.finishedOf(driverId).has(c.id)).length, 0), sortable = orders && todo > 1;
    const organizer = page === "sequence" && sortable ? <DriverSequence key={`${driverId}:${cat.settings.revision}`} name={person.name} own={ownOrder} busy={busy} current={person.job ? contractIdOf(person) : ""} onBack={goBack}
      // A conferência do servidor é pela pasta inteira: só entram as operações que estão mesmo nela.
      missions={views.filter((m) => own.includes(m.queue)).map((m) => ({ ...m, rows: m.rows.filter((r) => cat.contracts.some((c) => c.id === r.id && c.sequenceId === m.queue.folderId)) }))}
      finished={data ? new Set(data.items.filter((i) => i.state === "done").map((i) => i.id)) : kit.finishedOf(driverId)}
      onSave={(next) => void update("driverOrder", { driverId, ...next }, sequenceSaved)} onReset={() => void update("driverOrder", { driverId, useDefault: true }, sequenceSaved)} /> : null;
    return <>
      <DriverPage kit={kit} person={person} rows={rows} loading={!data || progress.pending} vehicles={vehicles} editor={edit} loose={loosePay(person.job)} sequence={sortable ? { editor: organizer, own: !!ownOrder, onOpen: () => { leave(); setPage("sequence"); } } : undefined} meta={!data ? "" : info?.closed ? "Plano encerrado" : info && mine.length && all !== extra ? `${several ? "Missões" : nameOf(mine[0])}, ciclo ${info.cycle}` : all.length ? (several ? plural(all.length, "missão", "missões") : nameOf(all[0])) : "Sem missão atribuída"}>
        {locked && <div className="nk-card ni-gap"><div className="nk-row"><span><b>{info?.kind ? labels[info.kind] : "Veículo"} fixo: {vehicleName(locked.current || "") || "veículo da missão"}</b><small>Troca livre em {plural(Math.max(1, locked.minimum - locked.count), "operação", "operações")}</small></span>
          <button type="button" className="nk-link" onClick={() => decide("unlock")}>Liberar troca</button></div></div>}
        {data?.reason === "review" && <div className="nk-card ni-gap"><LinkRow icon={<History size={20} />} title="Conferir histórico" hint="Há operações para revisar antes de continuar" onClick={() => setLegacy(true)} /></div>}
        {info?.closed ? <button type="button" className="nk-btn ni-gap" onClick={() => decide("resume")}>Reabrir plano</button>
          : finished && <><HubSection title="Plano concluído" note="O que fazer agora?" /><div className="nk-card">
            <LinkRow title="Nova missão" hint="Adicionar ao plano" onClick={() => { goHome(); setArea("missions"); }} /><LinkRow title="Reiniciar" hint="Manter o histórico e abrir outro ciclo" onClick={() => decide("restart")} />
            <LinkRow title="Encerrar" hint="Finalizar para este motorista" onClick={() => decide("close")} /></div></>}
        {!!data && data.queues.length > 1 && <MissionList title="Missões deste motorista" queues={data.queues} />}
      </DriverPage>
      {progress.pending && <span className="ni-busy" role="progressbar" aria-label="Atualizando"><i /></span>}</>;
  }
  const mission = typeof page === "object" ? views.find((m) => m.queue.id === page.mission) : undefined;
  return shell(<fieldset disabled={busy}>
    {page === "edit" && draft && !goals.defaults ? <div className="iw-single">
      <button type="button" className="nk-link" onClick={goHome}>Voltar</button>
      <TargetEditor key={cat.companyId} companyId={cat.companyId} expanded required />
    </div> : page === "edit" && draft ? <MissionWizard draft={draft} setDraft={setDraft} catalog={cat} bus={bus} typeOf={typeOf} setType={setType} createAsset={createAsset} onExit={goHome} onSubmit={submit}
        enable={enable} approved={approved} setApproved={setApproved} photoOf={photoOf} />
      : page === "types" ? <ClassifyVehicles vehicles={untyped} onBack={goHome} onSave={(types) => void run(async () => {
          await Promise.all(types.map(([id, type]) => setType(id, type)));
          toast.success(plural(types.length, "veículo atualizado", "veículos atualizados") + "."); goHome();
        })} /> : null}
    {error && retry}
    {busy && <span className="ni-busy" role="progressbar" aria-label="Atualizando"><i /></span>}
  </fieldset>, missionsArea, (kit) => page === "progress" || page === "sequence" ? driverPage(kit) : mission ? (typeof page === "object" && page.edit ? missionPage(kit, mission) : openedMission(kit, mission)) : missionsArea(kit));
}
/** O que rola na tela larga: a equipe no início ou a página inteira. No celular em pé rola a janela. */
const scroller = () => document.querySelector<HTMLElement>("html[data-nvu-desktop] :is(.iw-side, .iw-page:not([data-page=home]))");
/** "Carreta · Sider" vira "Sider": o desenho ao lado já diz o tipo. */
function shortName(name?: string) {
  const label = Object.values(labels).find((l) => name?.startsWith(l + " · "));
  return label ? bodyLabel(name!.slice(label.length + 3)) : name || "Operação";
}
