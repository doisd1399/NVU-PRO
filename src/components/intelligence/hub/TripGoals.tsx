import React, { useMemo, useState } from "react";
import { useCompanyStore } from "../../../context/CompanyContext";
import { useTripHistory } from "../../../hooks/useTripHistory";
import { getCanonicalTripDriverId } from "../../../lib/tripIdentity";
import { getTripMetricAssessment } from "../../../lib/tripMetricPolicy";
import { HubSection } from "./ManagerHome";
import { plural } from "../missionDraft";

type Targets = { weekly: number; monthly: number };
const valid = (n: number) => Number.isSafeInteger(n) && n > 0;
function checked(t?: Targets | null) {
  return t && valid(t.weekly) && valid(t.monthly) ? t : undefined;
}

export function useTargets(companyId: string, driverId?: string) {
  const { companies, updateCompany } = useCompanyStore();
  const company = companies.find(c => c.id === companyId);
  // Um campo por motorista para edições simultâneas não substituírem as metas dos colegas.
  const key = driverId ? `nvuTripGoals_${encodeURIComponent(driverId).replace(/\./g, "%2E")}` : "nvuTripGoals";
  const defaults = checked(company?.nvuTripGoals);
  const custom = driverId ? checked(company?.[key]) : undefined;
  return { defaults, custom, value: custom || defaults, save: (value: Targets | null) => updateCompany(companyId, { [key]: value }) };
}

export function TargetEditor({ companyId, driverId, expanded, required }: {
  companyId: string; driverId?: string; expanded?: boolean; required?: boolean;
}) {
  const { defaults, custom, value, save } = useTargets(companyId, driverId);
  const [edit, setEdit] = useState(!!expanded), [busy, setBusy] = useState(false);
  const [note, setNote] = useState(""), [week, setWeek] = useState<string>(), [month, setMonth] = useState<string>();
  const weekly = week ?? String(value?.weekly ?? ""), monthly = month ?? String(value?.monthly ?? "");
  const targets = checked({ weekly: Number(weekly), monthly: Number(monthly) });
  const submit = async (next: Targets | null) => {
    if (busy || (!next && (!driverId || !defaults))) return;
    setBusy(true); setNote("");
    try {
      await save(next);
      setWeek(undefined); setMonth(undefined); setNote("Metas salvas."); setEdit(false);
    } catch { setNote("Não foi possível salvar. Tente novamente."); }
    finally { setBusy(false); }
  };
  return <section className="nk-card iw-targets">
    <div className="iw-order-line"><b>{driverId ? "Metas individuais" : "Metas por motorista"}</b>
      {!edit && <button type="button" className="nk-link" onClick={() => { setNote(""); setEdit(true); }}>{value ? "Editar metas" : "Definir metas"}</button>}
    </div>
    {edit ? <>
      <p>{driverId ? "Estas metas valem só para este motorista." : "Defina quantas viagens cada motorista deve fazer. Você pode ajustar por pessoa."}</p>
      <div className="iw-target-fields">
        <label>Semanal<input type="number" inputMode="numeric" min="1" step="1" required disabled={busy} value={weekly} onChange={e => setWeek(e.target.value)} /></label>
        <label>Mensal<input type="number" inputMode="numeric" min="1" step="1" required disabled={busy} value={monthly} onChange={e => setMonth(e.target.value)} /></label>
      </div>
      <button type="button" className="nk-cut nk-btn2 w-full" disabled={busy || !targets} onClick={() => targets && void submit(targets)}>{busy ? "Salvando…" : required ? "Salvar e continuar" : "Salvar metas"}</button>
      {custom && defaults && <button type="button" className="nk-link" disabled={busy} onClick={() => void submit(null)}>Usar metas da empresa</button>}
      {!expanded && <button type="button" className="nk-link" disabled={busy} onClick={() => { setWeek(undefined); setMonth(undefined); setEdit(false); setNote(""); }}>Cancelar</button>}
    </> : value && <p>{value.weekly} por semana · {value.monthly} por mês{driverId && !custom ? " · Padrão da empresa" : ""}</p>}
    {note && <small role="status">{note}</small>}
  </section>;
}

export function countGoals(trips: readonly unknown[], today: number, driverId: string) {
  const date = new Date(today);
  const start = new Date(today).setDate(date.getDate() - ((date.getDay() + 6) % 7));
  const month = new Date(today).setDate(1), until = new Date(today).setDate(date.getDate() + 1);
  let weekly = 0, monthly = 0;
  for (const trip of trips) {
    if (getCanonicalTripDriverId(trip) !== driverId) continue;
    const metric = getTripMetricAssessment(trip);
    if (!metric.eligible || !metric.date) continue;
    const time = new Date(metric.date).getTime();
    if (time >= start && time < until) weekly++;
    if (time >= month && time < until) monthly++;
  }
  return { weekly, monthly };
}

export function GoalProgress({ companyId, driverId, today, trips }: {
  companyId: string; driverId: string; today: number; trips: readonly unknown[];
}) {
  const { value } = useTargets(companyId, driverId);
  const done = useMemo(() => countGoals(trips, today, driverId), [trips, today, driverId]);
  return value ? <><HubSection title="Metas de viagens" /><div className="nk-card iw-targets">
    {(["weekly","monthly"] as const).map(key => <div key={key}>
      <div className="iw-order-line"><b>{key === "weekly" ? "Semanal" : "Mensal"}</b><span>{done[key]} de {value[key]}</span></div>
      <span className="nk-bar"><i style={{ width: Math.min(100, done[key] / value[key] * 100) + "%" }} /></span>
    </div>)}
  </div></> : null;
}

const WEEK = 7;
const weekday = new Intl.DateTimeFormat("pt-BR", { weekday: "short" });
/** Viagens aprovadas em cada um dos últimos sete dias, hoje por último. O histórico traz as viagens da empresa inteira. */
export function lastDays(trips: readonly unknown[], today: number, driverId?: string) {
  const days = Array.from({ length: WEEK }, (_, i) => { const at = new Date(today); at.setDate(at.getDate() - (WEEK - 1 - i)); return { key: at.toDateString(), label: i === WEEK - 1 ? "Hoje" : weekday.format(at).replace(".", "").replace(/^./, (c) => c.toUpperCase()), n: 0 }; }), by = new Map(days.map((d) => [d.key, d]));
  for (const trip of trips) { if (driverId && getCanonicalTripDriverId(trip) !== driverId) continue; const { eligible, date } = getTripMetricAssessment(trip); const day = eligible && date ? by.get(new Date(date).toDateString()) : undefined; if (day) day.n++; }
  return days;
}

export function CompanyWeek({ companyId, now }: { companyId: string; now: number }) {
  const today = new Date(now).setHours(0, 0, 0, 0);
  const metricWindow = useMemo(() => ({
    startMs: new Date(today).setDate(new Date(today).getDate() - 6),
    endMs: new Date(today).setDate(new Date(today).getDate() + 2),
  }), [today]);
  const { historicoTrips, loading } = useTripHistory(companyId, { companyView: true, metricWindow, enabled: !!companyId });
  const week = useMemo(() => lastDays(historicoTrips || [], today), [historicoTrips, today]);
  const peak = Math.max(1, ...week.map(d => d.n));
  return <><HubSection title="Semana da empresa" note={loading ? "Atualizando…" : plural(week.reduce((s,d) => s + d.n, 0), "viagem", "viagens")} />
    <div className="nk-card iw-week"><div role="img" aria-label={week.map(d => d.label + " " + d.n).join(", ")}>
      {week.map((d,i) => <span key={d.key} className={i === 6 ? "is-now" : undefined}>{d.n}<i style={{ height: Math.round(d.n / peak * 70) + 2 }} />{d.label}</span>)}
    </div></div></>;
}

export function FirstSteps({ uid, companyId, driver }: { uid: string; companyId: string; driver?: boolean }) {
  const key = ["nvu:firstSteps", companyId, uid, driver ? "driver" : "admin"].join(":");
  const [closed, setClosed] = useState(() => { try { return !!localStorage.getItem(key); } catch { return false; } });
  return <details className="nk-card iw-steps" open={!closed} onToggle={e => {
    const hide = !e.currentTarget.open;
    setClosed(hide);
    try { if (hide) localStorage.setItem(key, "1"); } catch { /* só nesta sessão */ }
  }}>
    <summary>Primeiros passos</summary>
    <p>{driver ? "Boas-vindas! Em Trabalhos, receba e abra a operação. Depois de iniciar, acompanhe em Trabalho atual." : "Organize a Frota, defina as metas e crie uma missão. Acompanhe a equipe aqui."}</p>
    <button type="button" className="nk-link" onClick={() => setClosed(true)}>Entendi</button>
  </details>;
}
