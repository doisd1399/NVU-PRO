import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Bell, CalendarClock, Check, Play, Send, X } from "lucide-react";
import { describeEvent, eventsFromRows, mergeEvents, visibleTo, type JournalEvent, type Row } from "../../../lib/assistant/journal";
import { DAY } from "../../../lib/intelligenceBoard";
import { loadJournal } from "../../../services/assistantSyncService";
import { HubSection } from "./ManagerHome";

export type ActivityItem = { id: string; at: number; icon: React.ReactNode; text: string; why: string };
const DAYS = 7, STEP = 20;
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
    const items = events.filter((e) => !(e.type === "work_assigned" && Math.abs((started.get(e.workId) ?? 0) - e.at) < 5 * 60_000)).map((e): ActivityItem => { const { fact, why } = describeEvent(e, role, nameOf), Icon = ICONS[e.type]; return { id: e.id, at: e.at, icon: <Icon size={18} />, text: tidy(fact).replace(/\.$/, ""), why }; });
    if (asked) for (const job of jobs) { const at = asked(String(job.id)); if (at && at >= since) items.push({ id: `ask|${job.id}`, at, icon: <Bell size={18} />, text: `Você cobrou ${nameOf(String(job.driverId || job.motoristaId || "")) || "o motorista"}`, why: "Mensagem enviada pelo chat sobre o prazo ou a parada." }); }
    return items.sort((a, b) => b.at - a.at);
  }, [remote, jobs, role, uid, since, nameOf, asked]);
}

const hour = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }), date = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" }), week = new Intl.DateTimeFormat("pt-BR", { weekday: "long" });
const dayName = (at: number, now: number) => { const start = new Date(now); start.setHours(0, 0, 0, 0); const ago = Math.ceil((start.getTime() - at) / DAY); return ago <= 0 ? "Hoje" : ago === 1 ? "Ontem" : week.format(new Date(at)); };
export function ActivityCard({ items, dated }: { items: ActivityItem[]; dated?: boolean }) {
  return <div className="nk-card">{items.map((e) => <div key={e.id} className="iw-event"><time dateTime={new Date(e.at).toISOString()}>{dated && dayName(e.at, Date.now()) !== "Hoje" ? date.format(new Date(e.at)) : hour.format(new Date(e.at))}</time>{e.icon}<div><b>{e.text}</b><details><summary>Por quê?</summary><p>{e.why}</p></details></div></div>)}</div>;
}
const RECENT = 3;
/** Os últimos acontecimentos no início. Na tela larga entram só os que cabem inteiros na janela; no celular em pé a página rola. */
export function RecentActivity({ items }: { items: ActivityItem[] }) {
  const box = useRef<HTMLDivElement>(null), [fit, setFit] = useState(RECENT);
  useLayoutEffect(() => {
    const side = box.current?.closest<HTMLElement>(".iw-side"); if (!side) return;
    const measure = () => {
      if (!/auto|scroll/.test(getComputedStyle(side).overflowY)) return setFit(RECENT);
      const rows = [...box.current!.querySelectorAll<HTMLElement>(".iw-event")], end = side.clientHeight - parseFloat(getComputedStyle(side).paddingBottom), top = box.current!.getBoundingClientRect().top - side.getBoundingClientRect().top + side.scrollTop;
      const row = Math.max(...rows.map((r) => r.offsetHeight), 1); setFit(Math.max(1, Math.min(RECENT, Math.floor((end - top) / row))));
    };
    const watch = new ResizeObserver(measure); watch.observe(side); for (const child of side.children) if (child !== box.current) watch.observe(child); return () => watch.disconnect();
  }, [items]);
  return <div ref={box}><ActivityCard items={items.slice(0, fit)} dated /></div>;
}
export function ActivityView({ items }: { items: ActivityItem[] }) {
  const [shown, setShown] = useState(STEP), now = Date.now(), days: [string, ActivityItem[]][] = [];
  for (const item of items.slice(0, shown)) { const key = date.format(new Date(item.at)), last = days.at(-1); if (last?.[0] === key) last[1].push(item); else days.push([key, [item]]); }
  if (!items.length) return <div className="iw-single"><div className="nk-card"><p className="ni-empty">Nada aconteceu nos últimos {DAYS} dias.</p></div></div>;
  return <div className="iw-single">{days.map(([key, list]) => <section key={key}><HubSection title={dayName(list[0].at, now)} note={key} /><ActivityCard items={list} /></section>)}
    {items.length > shown && <button type="button" className="nk-link iw-all" onClick={() => setShown(shown + STEP)}>Ver mais</button>}</div>;
}
