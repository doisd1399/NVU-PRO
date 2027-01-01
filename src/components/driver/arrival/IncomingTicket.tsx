import React from "react";
import { Navigation } from "lucide-react";
import { labels } from "../../../../functions/src/intelligenceModel";
import type { Incoming } from "../../../lib/incomingOperation";
import { Vehicle3D } from "../../fleet/VehicleType";
import { queueError } from "../../operations/OperationalQueueUI";

const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
const real = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/**
 * A nova operação chegando pelo NVU Intelligence. Aparece na hora em que o servidor confirma a próxima da fila: a luz risca o topo, o
 * cartão se abre a partir dela e as informações entram em seguida. A entrada não bloqueia nada: o botão já responde desde o primeiro quadro.
 */
export function IncomingTicket({ star, data, onNote }: { star: string; data: Incoming; onNote: (text: string) => void }) {
  const ready = data.state === "ready" ? data : null, [vehicle, setVehicle] = React.useState(ready?.vehicleId || ""), [busy, setBusy] = React.useState(false), alive = React.useRef(true);
  React.useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  React.useEffect(() => { if (ready) setVehicle((now) => ready.vehicles.some((v) => v.id === now) ? now : ready.vehicleId); }, [ready?.key]);
  if (!ready) return <div className="ch-nova is-vendo" role="status" data-testid="incoming-operation"><img src={star} alt="" aria-hidden="true" /><span><b>NVU Intelligence</b>Conferindo a sua fila</span><i aria-hidden="true" /></div>;
  const start = async () => {
    if (busy || !vehicle) return;
    setBusy(true);
    try { await ready.start(vehicle); } catch (error) { if (alive.current) { setBusy(false); onNote(queueError(error)); } }
  };
  const one = ready.vehicles.find((v) => v.id === vehicle);
  return <section key={ready.key} className="ch-nova" aria-label="Nova operação recebida" data-testid="incoming-operation">
    <header role="status"><img src={star} alt="" aria-hidden="true" /><span>NVU Intelligence</span><b>Nova operação recebida</b></header>
    <div className="ch-nova-op">{ready.kind && <span className="ch-nova-v"><Vehicle3D type={ready.kind} /></span>}
      <div><small>{ready.mission}, <span>operação {ready.position} de {ready.count}</span></small><h3 data-longo={ready.name.length > 24 || undefined}>{ready.name}</h3>
        <p>{[ready.kind ? labels[ready.kind] : "", ready.trips ? many(ready.trips, "viagem", "viagens") : "", ready.days ? many(ready.days, "dia", "dias") : "", ready.detailed ? "Rota definida" : ""].filter(Boolean).join(" · ")}{ready.pay > 0 && <em>{real.format(ready.pay / 100)} por viagem</em>}</p></div></div>
    {ready.vehicles.length > 1 ? <div className="ch-nova-r" role="radiogroup" aria-label="Veículo da nova operação">{ready.vehicles.map((v) => <button key={v.id} type="button" role="radio" aria-checked={v.id === vehicle} disabled={busy} onClick={() => setVehicle(v.id)}>{v.name}</button>)}</div>
      : one && <p className="ch-nova-c">Com <b>{one.name}</b>{ready.locked ? ", veículo desta etapa" : ""}</p>}
    <button type="button" className="ch-go" disabled={busy || !vehicle} aria-busy={busy} onClick={() => void start()}><Navigation aria-hidden="true" />{busy ? "Iniciando…" : vehicle ? "Assumir operação" : "Escolha o veículo"}</button>
  </section>;
}
