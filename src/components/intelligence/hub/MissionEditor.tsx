import React, { useMemo, useState } from "react";
import { Plus, Search } from "lucide-react";
import { bodies, bodyLabel, kinds, labels, type FleetRule, type Transport } from "../../../../functions/src/intelligenceModel";
import type { OperationalQueue, QueueCatalog } from "../../../../functions/src/operationalQueueModel";
import { BottomSheet } from "../../ui/BottomSheet";
import { Vehicle3D } from "../../fleet/VehicleType";
import { MAX_OPERATIONS, plural, target, toggle } from "../missionDraft";
import { Avatar, Pick, Segments, Stepper, SwitchRow, Tick } from "../parts";
import { HubSection } from "./ManagerHome";
import type { PhotoOf } from "./people";

/** O que se edita em uma missão já criada. */
export type EditTab = "operations" | "drivers" | "plan";
export const EDIT_TABS: { id: EditTab; label: string }[] = [{ id: "operations", label: "Operações" }, { id: "drivers", label: "Motoristas" }, { id: "plan", label: "Planejamento" }];
export type NewOperations = { kind: Transport; item: string; count: number; trips: number; days: number; /** só quando a missão ainda não usa este transporte */ fleet?: FleetRule };
export type Participants = { audience: "all" | "selected"; driverIds: string[]; newcomers?: boolean };

/** Folha de "Adicionar operação": transporte, reboque ou carroceria, quantidade, viagens e prazo. */
export function AddOperations({ catalog: cat, offered, used, typeOf, room, busy, onSave, onClose }: {
  catalog: QueueCatalog; /** transportes que a missão pode receber */ offered: Transport[]; /** os que ela já usa; null = fila comum, sem veículos próprios */ used: Transport[] | null; typeOf: (id: string) => Transport | "";
  room: number; busy: boolean; onSave: (add: NewOperations) => void; onClose: () => void;
}) {
  const first = offered[0], itemsOf = (k: Transport) => k === "carreta" ? (cat.trailers || []) : (k === "truck" ? [...bodies] : ["Passageiros"]).map((id) => ({ id, name: bodyLabel(id) }));
  const start = (kind: Transport) => { const list = itemsOf(kind), base = target(kind, list.length === 1 ? list[0].id : ""); return { kind, item: base.item, count: 1, trips: base.trips, days: base.days, vehicles: [] as string[] }; };
  const [add, set] = useState(() => start(first)), items = itemsOf(add.kind), fresh = !!used && !used.includes(add.kind), garage = fresh ? cat.vehicles.filter((v) => typeOf(v.id) === add.kind) : [];
  const ready = !!add.item && add.trips > 0 && add.days > 0 && add.count > 0 && add.count <= room && (!fresh || add.vehicles.length > 0);
  return <BottomSheet kicker="Adicionar operação" ariaLabel="Adicionar operação" onClose={() => { if (!busy) onClose(); }}><div className="nk nvu-ni iw-add">
    {offered.length > 1 && <Segments label="Tipo de transporte" value={add.kind} onChange={(kind) => set(start(kind))} options={offered.map((k) => ({ id: k, label: labels[k], icon: <Vehicle3D type={k} scale={.55} dim={k !== add.kind} /> }))} />}
    {(items.length > 1 || !add.item) && <><h3 className="iw-add-h">{add.kind === "carreta" ? "Reboque" : "Carroceria"}</h3><div className="nk-card iw-add-list">{items.map((t) => <Pick key={t.id} title={t.name} on={add.item === t.id} onClick={() => set({ ...add, item: t.id })} />)}
      {!items.length && <p className="ni-empty">Cadastre um reboque na Frota para criar operações de carreta.</p>}</div></>}
    {fresh && <><h3 className="iw-add-h">Veículos que vão rodar</h3><div className="nk-card iw-add-list">{garage.map((v) => <Pick key={v.id} title={v.name} on={add.vehicles.includes(v.id)} onClick={() => set({ ...add, vehicles: toggle(add.vehicles, v.id) })} />)}</div></>}
    <div className="iw-add-goals"><div><small>Operações</small><Stepper label="quantidade de operações" value={add.count} onChange={(count) => set({ ...add, count })} /></div><div><small>Viagens</small><Stepper label="viagens por operação" value={add.trips} onChange={(trips) => set({ ...add, trips })} /></div><div><small>Prazo (dias)</small><Stepper label="dias de prazo" value={add.days} onChange={(days) => set({ ...add, days })} /></div></div>
    <p className="nk-mu iw-add-note">{add.count > room ? `Cabem mais ${room} nesta missão (máximo de ${MAX_OPERATIONS}).` : "Entra no fim da missão. Depois é só arrastar para mudar a ordem."}</p>
    <div className="iw-add-foot"><button type="button" className="nk-cut nk-btn2" disabled={busy} onClick={onClose}>Cancelar</button><button type="button" className="nk-btn" disabled={!ready || busy} onClick={() => onSave({ kind: add.kind, item: add.item, count: add.count, trips: add.trips, days: add.days, ...(fresh ? { fleet: { vehicles: add.vehicles, minimum: 0 } } : {}) })}><Plus size={18} />{busy ? "Salvando…" : `Adicionar ${plural(add.count || 1, "operação", "operações")}`}</button></div></div></BottomSheet>;
}
/** Transportes que a missão pode receber. Os que ela ainda não usa dependem do servidor aceitar a edição completa. */
export function offeredKinds(cat: QueueCatalog, q: OperationalQueue, bus: boolean, typeOf: (id: string) => Transport | "", complete: boolean): Transport[] {
  if (bus) return ["onibus"];
  const owned = kinds.filter((k) => cat.vehicles.some((v) => typeOf(v.id) === k)), used = kinds.filter((k) => !!q.mission?.fleet[k]);
  if (!q.mission) return owned.length ? owned : ["truck", "carreta"];
  return kinds.filter((k) => used.includes(k) || (complete && owned.includes(k)));
}

const SHOWN = 10;
const plain = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Quem faz a missão: todos ou os marcados. Nada muda até salvar. */
export function DriversEditor({ queue: q, drivers, photoOf, doing, complete, empties, onSave }: {
  queue: OperationalQueue; drivers: { id: string; name: string }[]; photoOf: PhotoOf; /** o que a pessoa está fazendo nesta missão */ doing: (id: string) => string; /** o servidor aceita ligar e desligar novos aprovados */ complete: boolean; /** o servidor aceita a missão sem ninguém */ empties: boolean; onSave: (p: Participants) => void;
}) {
  const saved = useMemo(() => q.driverIds.filter((id) => drivers.some((d) => d.id === id)), [q.driverIds, drivers]);
  const [audience, setAudience] = useState(q.audience), [ids, setIds] = useState<string[]>(() => (q.audience === "all" ? drivers.map((d) => d.id) : saved)), [newcomers, setNewcomers] = useState(!!q.mission?.newcomers), [query, setQuery] = useState(""), [shown, setShown] = useState(SHOWN);
  const before = q.audience === "all" ? drivers.map((d) => d.id) : saved, all = audience === "all", same = [...ids].sort().join() === [...before].sort().join();
  const dirty = audience !== q.audience || (!all && !same) || (!all && complete && newcomers !== !!q.mission?.newcomers), valid = all ? drivers.length > 0 : empties || ids.length > 0 || newcomers, nobody = !all && !ids.length && !newcomers;
  const list = drivers.filter((d) => !query || plain(d.name).includes(plain(query.trim())));
  const reset = () => { setAudience(q.audience); setIds(before); setNewcomers(!!q.mission?.newcomers); };
  return <><HubSection title="Quem faz a missão" note={all ? `Todos os ${drivers.length}` : `${ids.length} de ${drivers.length}`} />
    <Segments label="Quem faz a missão" value={audience} onChange={(v) => setAudience(v)} options={[{ id: "all", label: "Todos" }, { id: "selected", label: "Escolher" }]} />
    <p className="nk-mu ni-note">{all ? "Todos os motoristas da empresa, inclusive quem for aprovado depois." : nobody && empties ? "Ninguém recebe esta missão agora. As operações, os valores e o histórico ficam guardados." : "Só os marcados recebem as operações desta missão."}</p>
    {!all && <>{drivers.length > 8 && <label className="iw-find"><Search size={18} aria-hidden="true" /><input type="search" aria-label="Buscar motorista" placeholder="Buscar motorista" value={query} autoComplete="off" onChange={(e) => { setQuery(e.target.value); setShown(SHOWN); }} /></label>}
      <div className="iw-marks"><button type="button" className="nk-link" disabled={ids.length === drivers.length} onClick={() => setIds(drivers.map((d) => d.id))}>Ativar todos</button><button type="button" className="nk-link" disabled={!ids.length} onClick={() => setIds([])}>Desativar todos</button></div>
      <div className="nk-card ni-people" role="group" aria-label="Motoristas da missão">{list.slice(0, shown).map((d) => { const on = ids.includes(d.id), now = doing(d.id);
        return <button key={d.id} type="button" className="nk-row" aria-pressed={on} onClick={() => setIds(toggle(ids, d.id))}><Avatar name={d.name} photo={photoOf(d.id)} /><span className="nk-grow"><b>{d.name}</b>{now && <small className={on ? undefined : "nk-wa"}>{on ? now : "Termina a operação atual e sai"}</small>}</span><Tick on={on} /></button>; })}
        {!list.length && <p className="ni-empty">Nenhum motorista encontrado.</p>}
        {list.length > shown && <button type="button" className="nk-link iw-all" onClick={() => setShown(shown + SHOWN)}>Ver mais {list.length - shown}</button>}</div>
      {q.mission && (complete ? <div className="nk-card ni-gap"><SwitchRow title="Incluir novos aprovados" hint="Quem entrar na empresa depois também recebe" on={newcomers} onChange={setNewcomers} /></div> : newcomers && <p className="nk-mu ni-note">Quem for aprovado na empresa depois também recebe.</p>)}
      {!valid && <p className="nk-wa ni-note" role="status">Marque pelo menos um motorista.</p>}</>}
    {dirty && <div className="iw-save"><button type="button" className="nk-cut nk-btn2" onClick={reset}>Desfazer</button><button type="button" className="nk-btn" disabled={!valid} onClick={() => onSave({ audience, driverIds: all ? [] : ids, ...(complete && q.mission ? { newcomers: !all && newcomers } : {}) })}>Salvar motoristas</button></div>}</>;
}
