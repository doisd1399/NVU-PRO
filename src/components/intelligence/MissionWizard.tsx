import { usePageBack } from "../../hooks/usePageBack";
import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Copy, Pencil, Plus, Truck, X } from "lucide-react";
import type { QueueCatalog } from "../../../functions/src/operationalQueueModel";
import { emptyReward, bodies, bodyLabel, kinds, labels, ordered, type FleetRule, type Target, type Transport, type Work } from "../../../functions/src/intelligenceModel";
import { VehicleSilhouette, VehicleTypeSheet } from "../fleet/VehicleType";
import { FleetSheet } from "./FleetSheet";
import { SortHandle, Sortable } from "../common/Sortable";
import { DesktopSteps } from "../desktop/DesktopExtras";
import { Avatar, Pick, Section, Segments, Stepper, Stop, SwitchRow, Tick } from "./parts";
import { chosenTargets, MAX_OPERATIONS, move, plural, sequenced, STEPS, target, toggle, type Draft } from "./missionDraft";

import {PayCard,Forecast,DraftCost} from "./MissionRewards";
const TITLES = ["", "O que vai rodar?", "Com quais veículos?", "Viagens e prazos", "Quem recebe?", "Confira a rota"];
const HINTS = [
  "",
  "Pode combinar tipos na mesma missão.",
  "Só aparecem os veículos de cada tipo. Vários motoristas podem usar o mesmo.",
  "Use o ícone de carteira para adicionar uma recompensa.",
  "Cada motorista avança no próprio ritmo.",
  "Arraste para mudar a ordem que cada motorista vai seguir.",
];
const BODIES_HINT: Record<Transport, string> = { truck: "Baú, Aberta e Caçamba", carreta: "Usa os reboques cadastrados", onibus: "Passageiros" };
const SHOWN = 6, ROUTE_SHOWN = 4;

export function MissionWizard({ draft, setDraft, catalog: cat, bus, typeOf, setType, createAsset, onExit, onSubmit, enable, approved, setApproved, photoOf }: {
  draft: Draft; setDraft: (draft: Draft) => void; catalog: QueueCatalog; bus: boolean;
  typeOf: (vehicleId: string) => Transport | "";
  setType: (vehicleId: string, type: Transport) => Promise<void>;
  /** Cadastra e devolve o id (veículo já sai com o tipo); undefined quando não deu para confirmar. */
  createAsset: (asset: "vehicle" | "trailer", name: string, type: Transport) => Promise<string | undefined>;
  onExit: () => void; onSubmit: (draft: Draft) => void;
  enable: boolean; approved: boolean; setApproved: (on: boolean) => void;
  photoOf: (driverId: string) => string | undefined;
}) {
  const [tab, setTab] = useState<Transport | "">(""), [asking, setAsking] = useState(""), [adding, setAdding] = useState<"" | "vehicle" | "trailer">("");
  const [model, setModel] = useState(""), [all, setAll] = useState(false), [fleetOpen, setFleetOpen] = useState(false);
  const [fresh, setFresh] = useState("");
  const vehiclesOf = (k: Transport) => cat.vehicles.filter((v) => typeOf(v.id) === k);
  /** Tipo de transporte só existe na missão com veículo cadastrado nele: um rascunho antigo perde o tipo que saiu da frota. */
  const alive = bus ? draft.types : draft.types.filter((k) => vehiclesOf(k).length > 0);
  const d = alive.length === draft.types.length ? draft : sequenced({ ...draft, types: alive, operations: [], step: alive.length ? draft.step : 1 });
  const latest = useRef(d); latest.current = d;
  const patch = (part: Partial<Draft>) => setDraft({ ...latest.current, ...part });

  const step = Math.min(STEPS, Math.max(1, d.step));
  const types = kinds.filter((k) => d.types.includes(k));
  const untyped = cat.vehicles.filter((v) => !typeOf(v.id));
  /** Só os tipos com veículo cadastrado: Truck (e as carrocerias dele) não aparece para quem não tem Truck na frota. */
  const offered = kinds.filter((k) => (bus ? k === "onibus" : vehiclesOf(k).length > 0));
  /** Só conta como escolhido o veículo que existe e já tem o tipo certo: sem tipo, a missão não usa. */
  const chosen = (k: Transport) => d.fleet[k].vehicles.filter((id) => typeOf(id) === k && cat.vehicles.some((v) => v.id === id));
  const itemName = (t: { kind: Transport; item: string }) => t.kind === "carreta" ? cat.trailers?.find((r) => r.id === t.item)?.name || "Confira o reboque" : bodyLabel(t.item);
  const selected = chosenTargets(d);
  const total = selected.reduce((n, t) => n + t.count, 0);
  const work: { trips: number; count?: number }[] = step === STEPS ? d.operations : selected;
  const trips = work.reduce((n, t) => n + t.trips * (t.count ?? 1), 0);
  const itemsOK = (k: Transport) => selected.some((t) => t.kind === k) && selected.filter((t) => t.kind === k).every((t) => itemName(t) !== "Confira o reboque");
  const typeOK = (k: Transport) => chosen(k).length > 0 && itemsOK(k);
  const fleetOK = types.length > 0 && types.every(typeOK);
  const targetsOK = selected.every((t) => t.count && t.trips && t.days) && total > 0 && total <= MAX_OPERATIONS;
  const audienceOK = d.audience === "all" ? !!cat.drivers.length || d.newcomers : d.audience === "new" || !!d.driverIds.length;
  const pending = types.find((k) => !typeOK(k)) || types[0];
  // A etapa abre no primeiro tipo incompleto e fica nele: completar o Truck não pode levar a pessoa para a Carreta sozinho.
  useEffect(() => { setAll(false); setAdding(""); setTab(d.step === 2 ? pending || "" : ""); }, [d.step]);
  const current: Transport = tab && types.includes(tab) ? tab : pending;
  const nextType = types.find((k) => k !== current && !typeOK(k));
  const valid = [false, !!types.length, !!current && typeOK(current), fleetOK && targetsOK, audienceOK, fleetOK && targetsOK && audienceOK && !!d.name.trim() && !!d.operations.length && (!enable || approved)][step];

  const setRule = (k: Transport, part: Partial<FleetRule>) => { const now = latest.current; patch({ fleet: { ...now.fleet, [k]: { ...now.fleet[k], ...part } } }); };
  const toggleType = (k: Transport) => patch({
    types: toggle(d.types, k), operations: [],
    targets: k === "onibus" && !d.types.includes(k) && !d.targets.some((t) => t.kind === k) ? [...d.targets, target(k, "Passageiros")] : d.targets,
  });
  const toggleItem = (kind: Transport, item: string) => {
    const now = latest.current, found = now.targets.find((t) => t.kind === kind && t.item === item);
    patch({ targets: found ? now.targets.filter((t) => t !== found) : [...now.targets, target(kind, item)], operations: [] });
  };
  const changeTarget = (t: Target, part: Partial<Target>) => patch({
    targets: d.targets.map((a) => (a === t ? { ...a, ...part, ...(part.count!==undefined && a.rules ? {rules:a.rules.slice(0,part.count)} : {}) } : a)),
    operations: part.count !== undefined ? [] : d.operations.map((a) => (a.item === t.item && a.kind === t.kind ? { ...a, ...part } : a)),
  });
  const reorder = (operations: Work[]) => patch({ operations, order: "manual", targets:d.targets.map(t=>{
    if(!d.types.includes(t.kind))return t;
    const rows=operations.filter(o=>o.kind===t.kind&&o.item===t.item);
    return {...t,count:rows.length,rules:rows.map(o=>o.pay||emptyReward),pay:rows[0]?.pay||emptyReward};
  }) });
  const next = () => {
    if (step === 2 && nextType) { setTab(nextType); setAll(false); setAdding(""); return; }
    if (step === STEPS) { onSubmit({ ...d, fleet: Object.fromEntries(kinds.map((k) => [k, { ...d.fleet[k], vehicles: chosen(k) }])) as Draft["fleet"] }); return; }
    setDraft(sequenced({ ...d, step: step + 1 }));
  };
  const back = () => (step > 1 ? patch({ step: step - 1 }) : onExit());
  usePageBack(back);

  const addRow = (asset: "vehicle" | "trailer", k: Transport) => adding === asset
    ? <form className="ni-add nk-line" onSubmit={(e) => {
        e.preventDefault();
        if (!model.trim()) return;
        void createAsset(asset, model.trim(), k).then((id) => {
          if (!id) return;
          if (asset === "trailer") toggleItem(k, id); else setRule(k, { vehicles: [...latest.current.fleet[k].vehicles, id] });
          setAdding("");
        });
      }}>
        <input className="ni-input" autoFocus maxLength={80} value={model} onChange={(e) => setModel(e.target.value)}
          aria-label={asset === "trailer" ? "Nome do reboque" : "Nome do veículo"} placeholder={asset === "trailer" ? "Nome do reboque" : "Ex.: Scania R 500"} />
        <button className="nk-cut nk-btn2" disabled={!model.trim()}>Salvar</button>
        {asset === "vehicle" && !bus && <small className="nk-mu">Entra na frota como {labels[k]}.</small>}
      </form>
    : <button type="button" className="nk-link" onClick={() => { setModel(""); setAdding(asset); }}><Plus size={17} />Cadastrar {asset === "trailer" ? "reboque" : "veículo"}</button>;

  /** Frota ainda sem nenhum tipo: informa o tipo dos veículos (ou cadastra o primeiro) e o tipo passa a aparecer aqui. */
  const firstVehicles = <div className="ni-first">
    <Section title={untyped.length ? "Qual é o tipo dos veículos?" : "Cadastre o primeiro veículo"} note="" />
    <div className="nk-card">
      {(all ? untyped : untyped.slice(0, SHOWN)).map((v) => <Pick key={v.id} title={v.name} tag="Sem tipo" on={false} onClick={() => setAsking(v.id)} />)}
      <div className="ni-listfoot nk-line">
        {!all && untyped.length > SHOWN && <button type="button" className="nk-link" onClick={() => setAll(true)}>Ver mais {untyped.length - SHOWN}</button>}
        {!untyped.length && <form className="ni-add" onSubmit={(e) => { e.preventDefault(); if (model.trim()) setFresh(model.trim()); }}>
          <input className="ni-input" maxLength={80} value={model} onChange={(e) => setModel(e.target.value)} aria-label="Nome do veículo" placeholder="Ex.: Scania R 500" />
          <button className="nk-cut nk-btn2" disabled={!model.trim()}>Salvar</button></form>}
      </div>
    </div>
    <p className="nk-mu ni-note">A missão usa só os tipos que a sua frota tem.</p>
  </div>;
  /** O veículo já entra escolhido no tipo informado; se a missão ainda não tinha esse tipo, ele passa a fazer parte dela. */
  const adopt = (id: string, type: Transport) => {
    const now = latest.current, rule = now.fleet[type], joined = now.types.includes(type);
    patch({ types: joined ? now.types : [...now.types, type],
      targets: type === "onibus" && !now.targets.some((t) => t.kind === type) ? [...now.targets, target(type, "Passageiros")] : now.targets,
      fleet: { ...now.fleet, [type]: { ...rule, vehicles: [...rule.vehicles.filter((v) => v !== id), id] } } });
    setTab(type);
  };

  const pickTypes = <div className="ni-types">
    {offered.map((k) => {
      const on = d.types.includes(k), n = vehiclesOf(k).length;
      return <button key={k} type="button" className="nk-cut ni-type" aria-pressed={on} aria-label={labels[k]} onClick={() => toggleType(k)}>
        <span className="ni-type-top"><VehicleSilhouette type={k} height={38} dim={!on} /><Tick on={on} /></span>
        <span className="ni-type-foot"><span><b className="nk-h">{labels[k]}</b><small>{BODIES_HINT[k]}</small></span>
          <small>{n ? plural(n, "veículo", "veículos") : "Nenhum ônibus na frota"}{k === "carreta" && cat.trailers?.length ? ` · ${plural(cat.trailers.length, "reboque", "reboques")}` : ""}</small></span>
      </button>;
    })}
    {!bus && offered.length > 0 && offered.length < kinds.length && <p className="nk-mu ni-note">Aparecem os tipos da sua frota. Para usar outro, cadastre um veículo dele na Frota.</p>}
    {!bus && !offered.length && firstVehicles}
    {!!untyped.length && !bus && offered.length > 0 && <p className="nk-mu ni-note">{untyped.length === 1 ? "1 veículo ainda está sem tipo" : `${untyped.length} veículos ainda estão sem tipo`}. Na próxima etapa você informa o tipo ao escolher.</p>}
  </div>;

  const pickFleet = () => {
    const rule = chosen(current), list = [...vehiclesOf(current), ...untyped], shown = all || list.length <= SHOWN + 1 ? list : list.slice(0, SHOWN);
    const items = current === "carreta" ? (cat.trailers || []) : (current === "truck" ? bodies : []).map((id) => ({ id, name: bodyLabel(id) }));
    return <>
      {types.length > 1 && <Segments label="Tipo" value={current} onChange={(k) => { setTab(k); setAll(false); setAdding(""); }}
        options={types.map((k) => ({ id: k, label: labels[k], icon: <VehicleSilhouette type={k} height={16} dim={k !== current} /> }))} />}
      <div className="ni-pair"><div>
        <Section title="Veículos" note={`${rule.length} de ${vehiclesOf(current).length}`} />
        <div className="nk-card">
          {!list.length && <p className="ni-empty">Cadastre o primeiro veículo para continuar.</p>}
          {shown.map((v) => <Pick key={v.id} title={v.name} tag={typeOf(v.id) ? undefined : "Sem tipo"} on={rule.includes(v.id)}
            onClick={() => (typeOf(v.id) ? setRule(current, { vehicles: toggle(rule, v.id) }) : setAsking(v.id))} />)}
          <div className="ni-listfoot nk-line">
            {shown.length < list.length && <button type="button" className="nk-link" onClick={() => setAll(true)}>Ver mais {list.length - shown.length}</button>}
            {addRow("vehicle", current)}
          </div>
        </div>
      </div>
      {current !== "onibus" && <div>
        <Section title={current === "carreta" ? "Reboques" : "Carrocerias"} note={`${selected.filter((t) => t.kind === current).length} de ${items.length}`} />
        <div className="nk-card">
          {items.map((t) => <Pick key={t.id} title={t.name} on={selected.some((x) => x.kind === current && x.item === t.id)} onClick={() => toggleItem(current, t.id)} />)}
          {current === "carreta" && <div className={`ni-listfoot${items.length ? " nk-line" : ""}`}>{addRow("trailer", current)}</div>}
        </div>
      </div>}</div>
    </>;
  };

  const quantities = <div className="split-pay"><div className="ni-quant">
    {types.flatMap((k) => selected.filter((t) => t.kind === k)).map((t) => {
      const label = labels[t.kind] + " " + itemName(t);
      return <div key={t.kind + t.item} className="nk-card ni-target">
        <PayCard title={itemName(t)} t={t} change={part=>{
          let j=0;
          patch({targets:d.targets.map(x=>x===t?{...x,...part}:x),operations:d.operations.map(o=>o.kind===t.kind&&o.item===t.item?{...o,pay:part.rules[j++]||part.pay}:o)})
        }}/>
        <div>
          <div><small>Operações</small><Stepper label={label + " operações"} value={t.count} onChange={(count) => changeTarget(t, { count })} /></div>
          <div><small>Viagens</small><Stepper label={label + " viagens"} value={t.trips} onChange={(n) => changeTarget(t, { trips: n })} /></div>
          <div><small>Prazo (dias)</small><Stepper label={label + " dias"} value={t.days} onChange={(days) => changeTarget(t, { days })} /></div>
        </div>
      </div>;
    })}
    {total > MAX_OPERATIONS && <p role="alert" className="nk-card is-warn ni-alert">Máximo de {MAX_OPERATIONS} operações por missão. Reduza a quantidade.</p>}
  </div><Forecast drivers={cat.drivers.length} title={itemName} d={d}/></div>;

  const several = types.filter((k) => chosen(k).length > 1), fixed = several.some((k) => d.fleet[k].minimum > 0);
  const people = <>
    <Segments label="Quem recebe" value={d.audience} onChange={(audience) => patch({ audience })}
      options={[{ id: "all", label: "Todos" }, { id: "selected", label: "Escolher" }, { id: "new", label: "Só novos" }]} />
    {d.audience === "new" ? <p className="nk-mu ni-note">Só recebe quem for aprovado na empresa daqui para frente.</p> : <>
      <Section title="Motoristas" note={d.audience === "selected" ? `${d.driverIds.length} de ${cat.drivers.length}` : String(cat.drivers.length)} />
      <div className="nk-card ni-people">
        {!cat.drivers.length && <p className="ni-empty">Aguardando o primeiro motorista.</p>}
        {(all || cat.drivers.length <= SHOWN + 1 ? cat.drivers : cat.drivers.slice(0, SHOWN)).map((m) => d.audience === "selected"
          ? <button key={m.id} type="button" className="nk-row" aria-pressed={d.driverIds.includes(m.id)} onClick={() => patch({ driverIds: toggle(d.driverIds, m.id) })}>
              <Avatar name={m.name} photo={photoOf(m.id)} /><span className="nk-grow"><b>{m.name}</b></span><Tick on={d.driverIds.includes(m.id)} /></button>
          : <div key={m.id} className="nk-row"><Avatar name={m.name} photo={photoOf(m.id)} /><span className="nk-grow"><b>{m.name}</b></span><Tick on /></div>)}
        {!all && cat.drivers.length > SHOWN + 1 && <div className="ni-listfoot nk-line"><button type="button" className="nk-link" onClick={() => setAll(true)}>Ver mais {cat.drivers.length - SHOWN}</button></div>}
      </div></>}
    <div className="nk-card ni-gap">
      {d.audience !== "new" && <SwitchRow title="Incluir novos aprovados" hint="Quem entrar depois também recebe" on={d.newcomers} onChange={(newcomers) => patch({ newcomers })} />}
      {several.length > 0 && <SwitchRow title="Manter o mesmo veículo" hint={fixed ? "Só troca depois das operações abaixo" : "Desligado: o motorista escolhe a cada operação"} on={fixed}
        onChange={(on) => patch({ fleet: { ...d.fleet, ...Object.fromEntries(several.map((k) => [k, { ...d.fleet[k], minimum: on ? d.fleet[k].minimum || 3 : 0 }])) } })} />}
      {fixed && several.map((k) => <div key={k} className="nk-row"><VehicleSilhouette type={k} height={18} /><span><b>{labels[k]}</b><small>Operações até poder trocar</small></span>
        <Stepper label={labels[k] + " meta"} value={d.fleet[k].minimum || 1} onChange={(minimum) => setRule(k, { minimum })} /></div>)}
    </div>
  </>;

  const manual = d.order === "manual", route = all ? d.operations : d.operations.slice(0, ROUTE_SHOWN);
  const review = <div className="ni-pair"><div>
    <label className="ni-name nk-cut"><input maxLength={80} aria-label="Nome da missão" value={d.name} onChange={(e) => patch({ name: e.target.value })} /><Pencil size={17} aria-hidden="true" /></label>
    <Segments label="Ordem da rota" value={d.order} onChange={(order) => { if (order === "manual") setAll(true); patch({ order, operations: order === "manual" ? d.operations : ordered(selected, order === "alternate") }); }}
      options={[{ id: "alternate", label: "Alternar" }, { id: "group", label: "Agrupar" }, { id: "manual", label: "Ordenar" }]} />
    <div className="nk-card ni-gap">
      <Sortable className="ni-route" label="Ordem das operações" onMove={(from, to) => reorder(move(d.operations, from, to))}>{route.map((t, i) => <Stop key={i} index={i} note={t.trips+" viagens · "+t.days+" dias"+(t.pay?.on?" · "+(t.pay.cents/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"})+"/viagem":"")} kind={t.kind} name={itemName(t)} trips={t.trips} days={t.days} handle={<SortHandle name={`operação ${i + 1}`} />}>
        {manual && <button type="button" className="nk-icon" aria-label={"Duplicar " + (i + 1)} disabled={total >= MAX_OPERATIONS} onClick={() => {
          const operations = d.operations.slice(); operations.splice(i, 0, { ...t });
          reorder(operations);
        }}><Copy size={16} /></button>}
      </Stop>)}</Sortable>
      {d.operations.length > ROUTE_SHOWN && <div className="ni-listfoot nk-line"><button type="button" className="nk-link" onClick={() => setAll(!all)}>{all ? "Recolher" : `Ver as ${d.operations.length} operações`}</button></div>}
    </div></div><div>
    <div className="nk-card ni-gap">
      <SwitchRow title="Repetir ao terminar" hint={d.repeat ? "Começa outro ciclo e guarda o histórico" : "Desligado: a gestão decide o próximo passo"} on={d.repeat} onChange={(repeat) => patch({ repeat })} />
      {enable && <SwitchRow title="Habilitar comandos operacionais" hint="A empresa passa a confirmar os trabalhos pelo servidor. Necessário na primeira ativação." on={approved} onChange={setApproved} />}
    </div>
    <Forecast drivers={cat.drivers.length} title={itemName} d={d} edit={()=>patch({step:3})}/><details className="nk-card ni-gap ni-summary"><summary>Veículos e distribuição</summary>
      {types.map((k) => <p key={k}><b>{labels[k]}</b>{swapRule(k)}</p>)}
      <button type="button" className="nk-link ni-fleet-open" aria-haspopup="dialog" onClick={() => setFleetOpen(true)}><Truck size={17} />Ver {plural(types.reduce((n, k) => n + chosen(k).length, 0), "veículo selecionado", "veículos selecionados")}</button>
      <p><b>Motoristas</b>{who(d)}</p></details>
  </div></div>;
  function swapRule(k: Transport) {
    if (chosen(k).length < 2) return "Um veículo do começo ao fim";
    return d.fleet[k].minimum ? `Troca de veículos a cada ${plural(d.fleet[k].minimum, "operação", "operações")}` : "O motorista escolhe o veículo a cada operação";
  }
  function who(x: Draft) {
    const base = x.audience === "new" ? "" : x.audience === "selected" ? plural(x.driverIds.length, "motorista", "motoristas") : plural(cat.drivers.length, "motorista", "motoristas");
    return !base ? "Só novos aprovados" : base + (x.newcomers ? " e novos aprovados" : "");
  }
  const askingVehicle = cat.vehicles.find((v) => v.id === asking);
  const summary = step === 1 ? (types.length ? types.map((k) => labels[k]).join(" e ") : "Escolha pelo menos um")
    : step === 2 ? `${plural(chosen(current).length, "veículo", "veículos")}${current === "onibus" ? "" : ` · ${plural(selected.filter((t) => t.kind === current).length, current === "carreta" ? "reboque" : "carroceria", current === "carreta" ? "reboques" : "carrocerias")}`}`
    : step === 4 ? who(d) : `${plural(step === STEPS ? d.operations.length : total, "operação", "operações")} · ${plural(trips, "viagem", "viagens")}`;

  return <div className="ni-wizard">
    <header className="ni-top">
      <button type="button" className="nk-icon nvu-page-back" aria-label="Voltar" onClick={back}><ArrowLeft size={22} /></button>
      <b className="nk-grow">{d.name.trim() || "Nova missão"}</b><span className="kicker"><span className="create-label">Criar missão · </span>0{step} / 05</span>
      <button type="button" className="nk-icon" aria-label="Salvar rascunho e sair" onClick={onExit}><X size={21} /></button>
    </header>
    <div className="ni-lanes" role="progressbar" aria-label="Etapas" aria-valuemin={1} aria-valuemax={STEPS} aria-valuenow={step} aria-valuetext={`Etapa ${step} de ${STEPS}`}>
      {Array.from({ length: STEPS }, (_, i) => <i key={i} className={i + 1 < step ? "is-done" : i + 1 === step ? "is-on" : ""} />)}</div>
    <h1 className="nk-h ni-q">{TITLES[step]}</h1><p className="nk-mu ni-hint">{HINTS[step]}</p>
    <div className="ni-body">{step === 1 ? <>{pickTypes}<DesktopSteps title="Depois de escolher" steps={[
      ["Veículos e reboques", "Marque quais entram na missão. O que faltar pode ser cadastrado ali mesmo."],
      ["Viagens e prazos", "Defina quantas viagens e quantos dias cada operação pede."],
      ["Motoristas e revisão", "Escolha quem participa, confira a ordem e ative a missão."],
    ]} /></> : step === 2 ? pickFleet() : step === 3 ? quantities : step === 4 ? people : review}</div>
    <footer className="ni-foot"><p><b>{step===3 ? trips+(trips===1?" viagem":" viagens")+" por motorista" :summary}</b>{step>=3?<DraftCost drivers={cat.drivers.length} d={d}/>:<span>Etapa {step} de {STEPS}</span>}</p>
      <button type="button" className="nk-btn" disabled={!valid} onClick={next}>{step === STEPS ? <>Ativar missão<Check size={19} /></> : <>{step === 2 && nextType ? `Continuar para ${labels[nextType]}` : "Continuar"}<ArrowRight size={19} /></>}</button></footer>
    {fleetOpen && <FleetSheet onClose={() => setFleetOpen(false)} groups={types.map((k) => ({ kind: k, rule: swapRule(k), names: chosen(k).map((id) => cat.vehicles.find((v) => v.id === id)!.name) }))} />}
    {askingVehicle && <VehicleTypeSheet name={askingVehicle.name} confirmLabel="Salvar e usar na missão" onClose={() => setAsking("")} onSave={async (type) => {
      await setType(askingVehicle.id, type);
      if (kinds.includes(type)) adopt(askingVehicle.id, type);
      setAsking("");
    }} />}
    {fresh && <VehicleTypeSheet name={fresh} confirmLabel="Cadastrar veículo" hint="O veículo entra na frota com este tipo e a missão mostra as opções dele." onClose={() => setFresh("")} onSave={async (type) => {
      const id = await createAsset("vehicle", fresh, type);
      setFresh("");
      if (id) { setModel(""); adopt(id, type); }
    }} />}
  </div>;
}
