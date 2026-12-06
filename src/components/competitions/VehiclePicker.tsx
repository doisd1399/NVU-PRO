import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronRight, Truck, X } from "lucide-react";
import { registerOptionModal } from "../../lib/optionModalStack";
import { useVehiclePhoto } from "../../hooks/useVehiclePhoto";

/** Veículo escolhível (da Garagem ou da frota). Não há placa: `hint` é a linha de apoio (ex.: a categoria). */
export type FleetVehicle = { id: string; name: string; hint?: string; status?: string; /** Garagem sem categoria escolhida: não entra em desafio até a pessoa escolher */ needsCategory?: boolean; /** dono da foto e simulador do veículo (Garagem): a foto sai daí, não de quem está olhando */ photoOwnerId?: string; simulatorId?: string; /** simulador canônico da foto (o mesmo da tela Garagem) e a empresa dona do veículo */ photoSimulatorId?: string; companyId?: string };

/** Nome sem acento, caixa ou pontuação: é assim que o servidor compara o modelo permitido com o nome do veículo. */
const fold = (value: unknown): string => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** Espelho de `vehicleAllowed` (servidor): `null` = o veículo vale; senão, o motivo curto para mostrar na lista. */
export function vehicleRuleReason(rule: { mode: "any" | "models"; models: string[] } | undefined, vehicle: Pick<FleetVehicle, "name">): string | null {
  if (!rule || rule.mode !== "models") return null;
  const name = fold(vehicle.name);
  return name && rule.models.some(model => { const wanted = fold(model); return wanted && (name === wanted || name.includes(wanted)); }) ? null : "Fora do regulamento";
}

/**
 * Foto do veículo na lista: a MESMA leitura da tela Garagem (cópia do aparelho + foto publicada, com o simulador canônico). Antes só a foto
 * publicada era lida, com o código de simulador do servidor, e alguns veículos ficavam sem foto na lista.
 */
function Thumb({ vehicle, viewerId, simulatorId, large = false }: { vehicle: FleetVehicle; viewerId: string; simulatorId: string; /** foto do tamanho da Garagem (largura toda, proporção 2,3), em vez da miniatura */ large?: boolean }) {
  const userId = vehicle.photoOwnerId || viewerId, simulator = vehicle.photoSimulatorId || vehicle.simulatorId || simulatorId;
  const photo = useVehiclePhoto(userId && simulator && vehicle.id ? { userId, simulatorId: simulator, vehicleId: vehicle.id, vehicleName: vehicle.name } : null, vehicle.companyId || "");
  return <span className="arena-vp-thumb" data-size={large ? "large" : "small"} data-photo={photo.src ? "1" : "0"} data-testid={large ? "vehicle-photo" : undefined}>{photo.src ? <img src={photo.src} alt="" decoding="async" onLoad={photo.onImageLoad} onError={photo.onImageError} />
    : large ? <span className="arena-vp-nophoto"><Truck size={20} strokeWidth={1.7} aria-hidden="true" />Sem foto</span> : <Truck size={20} strokeWidth={1.7} aria-hidden="true" />}</span>;
}

const NEEDS_CATEGORY = "Escolha a categoria em Arena › Garagem";
const reasonOf = (blocked: ((vehicle: FleetVehicle) => string | null) | undefined, vehicle: FleetVehicle): string | null => vehicle.needsCategory ? NEEDS_CATEGORY : blocked?.(vehicle) ?? null;

function Sheet({ title, subtitle, vehicles, initial, multiple, max, viewerId, simulatorId, blocked, loading, onCancel, onDone }: {
  title: string; subtitle?: string; vehicles: FleetVehicle[]; initial: string[]; multiple: boolean; max: number; viewerId: string; simulatorId: string; loading?: boolean;
  blocked?: (vehicle: FleetVehicle) => string | null; onCancel: () => void; onDone: (ids: string[]) => void;
}) {
  const [draft, setDraft] = useState(initial), [full, setFull] = useState(false);
  const panel = useRef<HTMLDivElement>(null), cancelRef = useRef(onCancel); cancelRef.current = onCancel;
  useEffect(() => {
    const modal = registerOptionModal(() => cancelRef.current());
    const previous = document.activeElement as HTMLElement | null;
    const frame = requestAnimationFrame(() => panel.current?.focus({ preventScroll: true }));
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && modal.isTop()) { event.preventDefault(); event.stopImmediatePropagation(); cancelRef.current(); } };
    document.addEventListener("keydown", onKey, true);
    return () => { cancelAnimationFrame(frame); document.removeEventListener("keydown", onKey, true); modal.dispose(); if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, []);
  const toggle = (vehicle: FleetVehicle) => {
    if (reasonOf(blocked, vehicle)) return;
    if (!multiple) { onDone([vehicle.id]); return; }
    setFull(false);
    if (draft.includes(vehicle.id)) { setDraft(list => list.filter(id => id !== vehicle.id)); return; }
    if (draft.length >= max) { setFull(true); return; }
    setDraft(list => [...list, vehicle.id]);
  };
  return createPortal(<div className="arena arena-dt-overlay" onMouseDown={event => { if (event.target === event.currentTarget) onCancel(); }}>
    <div className="arena-dt arena-vp" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={panel} data-testid="vehicle-sheet">
      <span className="arena-dt-grip" aria-hidden="true" />
      <header className="arena-dt-head">
        <div><small>{multiple ? `${draft.length} de ${max} escolhidos` : "Sua Garagem"}</small><strong>{title}</strong></div>
        <button type="button" className="arena-dt-x" aria-label="Fechar" onClick={onCancel}><X size={18} aria-hidden="true" /></button>
      </header>
      {subtitle ? <p className="arena-vp-sub">{subtitle}</p> : null}
      {vehicles.length ? <div className="arena-vp-list" role="group" aria-label="Veículos da Garagem">{vehicles.map(vehicle => {
        const reason = reasonOf(blocked, vehicle), on = draft.includes(vehicle.id);
        return <button type="button" key={vehicle.id} className="arena-vp-row" data-size={multiple ? "small" : "large"} role={multiple ? "checkbox" : "radio"} aria-checked={on} aria-label={vehicle.name} data-on={on ? "1" : "0"} data-off={reason ? "1" : "0"} disabled={Boolean(reason)} data-testid="vehicle-row" onClick={() => toggle(vehicle)}>
          <Thumb vehicle={vehicle} viewerId={viewerId} simulatorId={simulatorId} large={!multiple} />
          <span className="arena-vp-t"><strong>{vehicle.name}</strong><small>{reason ? <em>{reason}</em> : vehicle.hint || ""}</small></span>
          <span className="arena-vp-box" aria-hidden="true">{on ? <Check size={17} strokeWidth={2.6} /> : null}</span>
        </button>;
      })}</div> : loading ? <div className="arena-vp-list" role="status" aria-label="Carregando sua Garagem" data-testid="vehicle-loading">
        {[0, 1].map(i => <span key={i} className="arena-vp-row arena-vp-skel" data-size={multiple ? "small" : "large"} aria-hidden="true"><span className="arena-vp-thumb" data-size={multiple ? "small" : "large"} /><span className="arena-vp-t"><i /><i /></span></span>)}
        <p className="arena-dt-hint">Carregando sua Garagem…</p></div>
        : <p className="arena-dt-hint">Nenhum veículo na sua Garagem. Escolha até 3 em Arena › Garagem.</p>}
      {full ? <p className="arena-dt-hint" role="status">Limite de {max} veículos. Toque em um marcado para trocar.</p> : null}
      {multiple ? <footer className="arena-dt-foot">
        <button type="button" className="arena-dt-btn" data-v="ghost" onClick={() => setDraft([])} disabled={!draft.length}>Limpar</button>
        <button type="button" className="arena-dt-btn" data-v="solid" data-testid="vehicle-done" onClick={() => onDone(draft)}>{draft.length ? `Concluir (${draft.length})` : "Concluir"}</button>
      </footer> : <div className="arena-vp-end" aria-hidden="true" />}
    </div>
  </div>, document.body);
}

/**
 * Escolha visual de veículos da frota: um cartão com a foto e o nome do escolhido que abre uma folha com a foto de cada veículo, a identificação
 * e a marca de seleção (no lugar do menu nativo, que só mostrava texto). `multiple` escolhe até `max`; sem ele, tocar já escolhe e fecha.
 * `blocked` devolve o motivo quando um veículo não pode ser escolhido (ele aparece esmaecido, com o motivo).
 */
export function VehiclePicker({ title, subtitle, vehicles, value, onChange, multiple = false, max = 1, viewerId, simulatorId, blocked, loading = false, placeholder = "Escolher veículo", testId }: {
  title: string; subtitle?: string; vehicles: FleetVehicle[]; value: string[]; onChange: (ids: string[]) => void; multiple?: boolean; max?: number; viewerId: string; simulatorId: string;
  blocked?: (vehicle: FleetVehicle) => string | null; /** a Garagem ainda está sendo lida (pela primeira vez neste aparelho): mostra "Carregando", nunca "Nenhum veículo" */ loading?: boolean; placeholder?: string; testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const chosen = value.map(id => vehicles.find(vehicle => vehicle.id === id)).filter((vehicle): vehicle is FleetVehicle => Boolean(vehicle));
  const lead = chosen[0], more = chosen.length - 1;
  const headline = !chosen.length ? placeholder : multiple && chosen.length > 1 ? `${lead!.name} e mais ${more}` : lead!.name;
  const sub = !chosen.length ? (vehicles.length ? `${vehicles.length} ${vehicles.length === 1 ? "veículo" : "veículos"} na sua Garagem` : loading ? "Carregando sua Garagem…" : "Nenhum veículo disponível") : multiple ? chosen.map(vehicle => vehicle.name).join(" · ") : lead!.hint || "";
  return <>
    <button type="button" className="arena-vp-trigger" data-size={!multiple && lead ? "large" : "small"} data-empty={chosen.length ? "0" : "1"} data-testid={testId} aria-haspopup="dialog" aria-label={`${title}: ${chosen.length ? chosen.map(vehicle => vehicle.name).join(", ") : "nenhum escolhido"}`} onClick={() => setOpen(true)}>
      {lead ? <Thumb vehicle={lead} viewerId={viewerId} simulatorId={simulatorId} large={!multiple} /> : <span className="arena-vp-thumb" data-photo="0"><Truck size={20} strokeWidth={1.7} aria-hidden="true" /></span>}
      <span className="arena-vp-t"><strong>{headline}</strong><small>{sub}</small></span>
      <ChevronRight size={19} aria-hidden="true" />
    </button>
    {open ? <Sheet title={title} subtitle={subtitle} vehicles={vehicles} initial={value} multiple={multiple} max={max} viewerId={viewerId} simulatorId={simulatorId} blocked={blocked} loading={loading && !vehicles.length}
      onCancel={() => setOpen(false)} onDone={ids => { onChange(ids); setOpen(false); }} /> : null}
  </>;
}
