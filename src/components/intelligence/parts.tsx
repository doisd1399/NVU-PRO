import React from "react";
import { Check, ChevronRight, Minus, Plus } from "lucide-react";
import { labels, type Transport } from "../../../functions/src/intelligenceModel";
import { VehicleSilhouette } from "../fleet/VehicleType";
import { pad } from "./missionDraft";

/** Curvas de estrada no canto dos cartões principais; somem antes de chegar nos botões. */
export function RoadLines() {
  return <svg className="ni-road" viewBox="0 0 230 170" preserveAspectRatio="none" fill="none" stroke="var(--nk-teal)" aria-hidden="true">
    <path d="M-10 175C70 150 110 20 240 8" strokeWidth="13" opacity=".13" /><path d="M30 175C100 150 130 50 240 38" strokeWidth="1.5" opacity=".55" />
    <path d="M75 175C130 150 150 85 240 70" strokeWidth="1.2" opacity=".35" /><path d="M125 175C160 155 180 120 240 104" opacity=".22" /></svg>;
}
export function Section({ title, note }: { title: string; note?: React.ReactNode }) {
  return <h2 className="nk-sec">{title}{note ? <span>{note}</span> : null}</h2>;
}
export function Tick({ on }: { on: boolean }) {
  return <i className={`nk-check${on ? " is-on" : ""}`} aria-hidden="true">{on && <Check size={15} strokeWidth={3} />}</i>;
}
export function Pick({ title, hint, tag, on, onClick }: { title: string; hint?: string; tag?: string; on: boolean; onClick: () => void }) {
  return <button type="button" className="nk-row" aria-pressed={on} onClick={onClick}>
    <span><b>{title}</b>{hint && <small>{hint}</small>}</span>{tag && <em className="nk-tag is-warn">{tag}</em>}<Tick on={on} /></button>;
}
export function SwitchRow({ title, hint, on, onChange }: { title: string; hint?: string; on: boolean; onChange: (on: boolean) => void }) {
  return <div className="nk-row"><span><b>{title}</b>{hint && <small>{hint}</small>}</span>
    <button type="button" role="switch" className="nk-switch" aria-label={title} aria-checked={on} onClick={() => onChange(!on)} /></div>;
}
export function LinkRow({ icon, title, hint, onClick }: { icon?: React.ReactNode; title: string; hint?: string; onClick: () => void }) {
  return <button type="button" className="nk-row" onClick={onClick}>{icon}<span><b>{title}</b>{hint && <small>{hint}</small>}</span><ChevronRight size={18} /></button>;
}
export function Segments<T extends string>({ value, options, onChange, label }: {
  value: T | ""; options: { id: T; label: string; icon?: React.ReactNode }[]; onChange: (id: T) => void; label: string;
}) {
  return <div className="nk-cut nk-seg" role="group" aria-label={label}>
    {options.map((o) => <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)}>{o.icon}<span>{o.label}</span></button>)}
  </div>;
}
export function Stepper({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return <div className="ni-step">
    <button type="button" aria-label={"Diminuir " + label} disabled={value <= 1} onClick={() => onChange(value - 1)}><Minus size={17} strokeWidth={2.4} /></button>
    <input type="text" inputMode="numeric" aria-label={label} value={value || ""} onFocus={(e) => e.target.select()}
      onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, "").slice(0, 4)))} onBlur={() => { if (!value) onChange(1); }} />
    <button type="button" aria-label={"Aumentar " + label} disabled={value >= 9999} onClick={() => onChange(value + 1)}><Plus size={17} strokeWidth={2.4} /></button>
  </div>;
}
export function Avatar({ name, photo }: { name: string; photo?: string }) {
  const [failed, setFailed] = React.useState("");
  const initials = name.trim().split(/\s+/).filter(Boolean);
  let hue = 0;
  for (const c of name) hue = (hue * 31 + c.charCodeAt(0)) % 360;
  return <span className="ni-avatar" style={{ background: `hsl(${hue} 22% 30%)` }} aria-hidden="true">
    {photo && failed !== photo ? <img src={photo} alt="" loading="lazy" onError={() => setFailed(photo)} />
      : ((initials[0]?.[0] || "") + (initials.length > 1 ? initials.at(-1)![0] : "")).toUpperCase()}</span>;
}
/** Uma parada da rota: placa numerada, operação e metas. A linha verde-água liga as paradas. */
export function Stop({ index, kind, name, trips, days, state, note, handle, children }: {
  index: number; kind?: Transport; name: string; trips?: number; days?: number; state?: "done" | "current"; note?: React.ReactNode; handle?: React.ReactNode; children?: React.ReactNode;
}) {
  const goals = [trips ? `${trips} viagens` : "", days ? `${days} dias` : ""].filter(Boolean).join(" · ");
  return <li className={`ni-stop${state ? ` is-${state}` : ""}`}>
    <i><b>{state === "done" ? <Check size={14} strokeWidth={3} aria-label="Concluída" /> : pad(index + 1)}</b></i>
    <span className="nk-grow"><b>{name}</b><small>{note || goals}</small></span>
    {children || (kind ? <VehicleSilhouette type={kind} height={18} dim={state === "done"} /> : null)}{handle}
  </li>;
}
/** Ao lado de cada transporte: quantos reboques (carreta) ou carrocerias (truck) diferentes a missão usa. As operações já têm o número delas acima. */
export function KindCounts({ rows }: { rows: { kind?: Transport; name: string }[] }) {
  const kinds = (Object.keys(labels) as Transport[]).map((kind) => ({ kind, n: new Set(rows.filter((r) => r.kind === kind).map((r) => r.name)).size })).filter((r) => r.n);
  const text = (kind: Transport, n: number) => kind === "onibus" ? "" : `${n} ${kind === "carreta" ? (n === 1 ? "reboque" : "reboques") : n === 1 ? "carroceria" : "carrocerias"}`;
  return kinds.length ? <p className="ni-kinds">{kinds.map(({ kind, n }) => <span key={kind} role="img" aria-label={[labels[kind], text(kind, n)].filter(Boolean).join(": ")}><VehicleSilhouette type={kind} height={19} />{text(kind, n)}</span>)}</p> : null;
}
