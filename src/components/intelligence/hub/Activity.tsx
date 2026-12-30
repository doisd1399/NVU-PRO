import React, { useEffect, useMemo, useState } from "react";
import { Bell, CalendarClock, Check, Play, Send, X } from "lucide-react";
import { describeEvent, eventsFromRows, mergeEvents, visibleTo, type JournalEvent, type Row } from "../../../lib/assistant/journal";
import { DAY } from "../../../lib/intelligenceBoard";
import { loadJournal } from "../../../services/assistantSyncService";
import { HubSection } from "./ManagerHome";

type Category = "off" | "due" | "done" | "started" | "sent";
export type ActivityItem = { id: string; at: number; group: Category; icon: React.ReactNode; text: string; why: string };
const DAYS = 7, FIRST = 4, STEP = 20;
/** O que pede atenção vem antes; categoria sem mensagens não aparece. */
const CATEGORIES: { id: Category; label: string }[] = [{ id: "off", label: "Canceladas e recusadas" }, { id: "due", label: "Prazos e cobranças" }, { id: "done", label: "Concluídas" }, { id: "started", label: "Iniciadas" }, { id: "sent", label: "Designadas" }];
const GROUP = { work_assigned: "sent", work_started: "started", work_completed: "done", work_cancelled: "off", work_declined: "off", work_due_changed: "due" } as const;
const ICONS = { work_assigned: Send, work_started: Play, work_completed: Check, work_cancelled: X, work_declined: X, work_due_changed: CalendarClock } as const;
const tidy = (text: string) => text.replace(/(Truck|Carreta|Ônibus) · /g, "").replace(/Carga aberta/g, "Aberta");

/** Os acontecimentos dos últimos dias: os registros já carregados e o diário do servidor, sem repetir. */
export function useActivity({ jobs, role, uid, companyId, nameOf, asked, enabled = true }: { jobs: Row[]; role: "admin" | "driver"; uid: string; companyId: string; nameOf: (id: string) => string; asked?: (workId: string) => number | null; enabled?: boolean }): ActivityItem[] {
  const [remote, setRemote] = useState<JournalEvent[]>([]), since = useMemo(() => Date.now() - DAYS * DAY, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!enabled || !uid || !companyId) return; let gone = false; setRemote([]);
    void loadJournal({ role, uid, companyId, sinceMs: since }).then((page) => { if (!gone) setRemote(page.events); }, () => {});   // sem rede: ficam os registros do aparelho
    return () => { gone = true; };
  }, [enabled, role, uid, companyId, since]);
  return useMemo(() => {
    const events = mergeEvents(remote, eventsFromRows(jobs)).filter((e) => e.at >= since && e.at <= Date.now() + 60_000 && visibleTo(e, role, role === "admin" ? "" : uid));
    const started = new Map(events.filter((e) => e.type === "work_started").map((e) => [e.workId, e.at]));
    // Operação que já chega iniciada: um acontecimento só.
    const items = events.filter((e) => !(e.type === "work_assigned" && Math.abs((started.get(e.workId) ?? 0) - e.at) < 5 * 60_000)).map((e): ActivityItem => { const { fact, why } = describeEvent(e, role, nameOf), Icon = ICONS[e.type]; return { id: e.id, at: e.at, group: GROUP[e.type], icon: <Icon size={18} />, text: tidy(fact).replace(/\.$/, ""), why }; });
    if (asked) for (const job of jobs) { const at = asked(String(job.id)); if (at && at >= since) items.push({ id: `ask|${job.id}`, at, group: "due", icon: <Bell size={18} />, text: `Você cobrou ${nameOf(String(job.driverId || job.motoristaId || "")) || "o motorista"}`, why: "Mensagem enviada pelo chat sobre o prazo ou a parada." }); }
    return items.sort((a, b) => b.at - a.at);
  }, [remote, jobs, role, uid, since, nameOf, asked]);
}

const hour = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }), date = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" });
const dayName = (at: number, now: number) => { const start = new Date(now); start.setHours(0, 0, 0, 0); const ago = Math.ceil((start.getTime() - at) / DAY); return ago <= 0 ? "Hoje" : ago === 1 ? "Ontem" : date.format(new Date(at)); };
/** Uma categoria: as mais recentes à vista e o resto a um toque. */
function ActivityGroup({ id, label, items, now }: { id: Category; label: string; items: ActivityItem[]; now: number }) {
  const [shown, setShown] = useState(FIRST), left = items.length - shown;
  return <section data-category={id} aria-label={label}><HubSection title={label} note={items.length} warn={id === "off"} />
    <div className="nk-card">{items.slice(0, shown).map((e) => <div key={e.id} className="iw-event"><time dateTime={new Date(e.at).toISOString()}>{dayName(e.at, now)}<small>{hour.format(new Date(e.at))}</small></time>{e.icon}<div><b>{e.text}</b><details><summary>Por quê?</summary><p>{e.why}</p></details></div></div>)}</div>
    {left > 0 && <button type="button" className="nk-link iw-all" onClick={() => setShown(shown + STEP)}>{left <= STEP ? `Ver todas as ${items.length}` : "Ver mais"}</button>}</section>;
}
/** Os acontecimentos dos últimos dias, organizados por categoria. */
export function ActivityView({ items }: { items: ActivityItem[] }) {
  const now = Date.now(), groups = CATEGORIES.map((c) => ({ ...c, items: items.filter((e) => e.group === c.id) })).filter((g) => g.items.length);
  if (!groups.length) return <div className="iw-single"><div className="nk-card"><p className="ni-empty">Nada aconteceu nos últimos {DAYS} dias.</p></div></div>;
  return <div className={groups.length > 1 ? "iw-wide iw-activity" : "iw-single"}>{groups.map((g) => <ActivityGroup key={g.id} {...g} now={now} />)}</div>;
}
