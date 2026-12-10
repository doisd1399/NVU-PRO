import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarClock, ChevronLeft, ChevronRight, X } from "lucide-react";
import { registerOptionModal } from "../../lib/optionModalStack";

/**
 * Seletor de data e horário da Arena (substitui o <input type="datetime-local"> nativo, que no celular abre a roda do sistema,
 * sem cara de app e sem como limitar o mínimo). Valor e mínimo seguem o resto da Arena: texto "AAAA-MM-DDTHH:mm" no horário de
 * Brasília (`value`) e milissegundos reais (`minMs`). Por dentro tudo é calculado em "relógio de Brasília" (campos em UTC), sem
 * depender do fuso do aparelho.
 */

const STEP = 5, ROW = 44, HOUR_MS = 3_600_000, MIN_MS = 60_000, DAY_MS = 86_400_000, BRT_OFFSET = 3 * HOUR_MS;
const HOURS = Array.from({ length: 24 }, (_, i) => i), MINUTES = Array.from({ length: 60 / STEP }, (_, i) => i * STEP);
const pad = (n: number) => String(n).padStart(2, "0");
/** "AAAA-MM-DDTHH:mm" → relógio de Brasília em ms (campos em UTC). NaN se não for uma data válida. */
const parse = (value: string): number => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) ? Date.parse(`${value}:00Z`) : NaN;
const format = (wall: number): string => new Date(wall).toISOString().slice(0, 16);
const wallOf = (realMs: number): number => realMs - BRT_OFFSET;
const dayStart = (wall: number): number => Math.floor(wall / DAY_MS) * DAY_MS;
const ceilStep = (wall: number): number => Math.ceil(wall / (STEP * MIN_MS)) * STEP * MIN_MS;

const WEEK = ["D", "S", "T", "Q", "Q", "S", "S"];
const dayLong = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const monthLong = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
const dayTitle = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const fieldText = (wall: number) => `${cap(dayLong.format(new Date(wall)).replace(".", ""))} · ${pad(new Date(wall).getUTCHours())}:${pad(new Date(wall).getUTCMinutes())}`;

/** Quanto falta até o horário escolhido, em palavras curtas ("em 3 h 20 min", "em 2 dias"). */
export function relativeLabel(deltaMs: number): string {
  if (!Number.isFinite(deltaMs)) return "";
  if (deltaMs < MIN_MS) return "agora";
  const minutes = Math.round(deltaMs / MIN_MS), hours = Math.floor(minutes / 60), days = Math.floor(hours / 24);
  if (days >= 2) return `em ${days} dias${hours % 24 ? ` e ${hours % 24} h` : ""}`;
  if (hours >= 1) return `em ${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
  return `em ${minutes} min`;
}

/** Uma roda de rolagem com encaixe: o item do meio é o escolhido. */
function Wheel({ label, values, value, onPick, disabled }: { label: string; values: number[]; value: number; onPick: (value: number) => void; disabled?: (value: number) => boolean }) {
  const ref = useRef<HTMLDivElement>(null), timer = useRef(0);
  const index = Math.max(0, values.indexOf(value));
  const current = useRef({ index, value, values, onPick });
  // A seleção controlada é a autoridade: eventos de scroll de uma seleção anterior
  // não podem desfazer uma escolha de teclado, toque ou ajuste pelo horário mínimo.
  const cancelScroll = () => { window.clearTimeout(timer.current); timer.current = 0; };
  const align = (node: HTMLDivElement, target: number) => {
    if (Math.abs(node.scrollTop - target) <= 1) return;
    // Evita que scroll-snap-stop: always interrompa um salto programático.
    const previous = node.style.scrollSnapType;
    node.style.scrollSnapType = "none";
    node.scrollTo({ top: target, behavior: "instant" });
    node.style.scrollSnapType = previous;
  };
  useLayoutEffect(() => {
    current.current = { index, value, values, onPick };
  });
  useLayoutEffect(() => {
    cancelScroll();
    if (ref.current) align(ref.current, index * ROW);
    return cancelScroll;
  }, [index]);
  const onScroll = () => {
    const node = ref.current; if (!node) return;
    cancelScroll();
    if (Math.abs(node.scrollTop - current.current.index * ROW) <= 1) return;
    const origin = current.current.index;
    timer.current = window.setTimeout(() => {
      timer.current = 0;
      const latest = current.current;
      if (latest.index !== origin) return;
      const nextIndex = Math.min(latest.values.length - 1, Math.max(0, Math.round(node.scrollTop / ROW)));
      const next = latest.values[nextIndex];
      if (next !== undefined && next !== latest.value) {
        latest.onPick(next);
        // Se o mínimo mantiver o valor anterior, a roda também deve voltar a ele.
        requestAnimationFrame(() => { if (ref.current === node) align(node, current.current.index * ROW); });
      } else align(node, latest.index * ROW);
    }, 110);
  };
  const choose = (item: number) => {
    cancelScroll();
    const node = ref.current;
    if (node) align(node, current.current.index * ROW);
    current.current.onPick(item);
  };
  const key = (event: React.KeyboardEvent) => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = values[Math.min(values.length - 1, Math.max(0, current.current.index + step))];
    if (next !== undefined) choose(next);
  };
  return <div className="arena-dt-wheel" data-testid={`dt-wheel-${label.toLowerCase()}`}>
    <div className="arena-dt-wheel-list" ref={ref} role="listbox" aria-label={label} tabIndex={0} onScroll={onScroll} onKeyDown={key}>
      <span className="arena-dt-pad" aria-hidden="true" />
      {values.map(item => { const off = Boolean(disabled?.(item)); return <button type="button" role="option" key={item} aria-selected={item === value} data-on={item === value ? "1" : "0"} data-off={off ? "1" : "0"} tabIndex={-1}
        onClick={() => choose(item)}>{pad(item)}</button>; })}
      <span className="arena-dt-pad" aria-hidden="true" />
    </div>
  </div>;
}

function Sheet({ title, value, minWall, hint, onCancel, onConfirm }: { title: string; value: number; minWall: number; hint?: string; onCancel: () => void; onConfirm: (wall: number) => void }) {
  const id = useId(), panel = useRef<HTMLDivElement>(null), cancelRef = useRef(onCancel); cancelRef.current = onCancel;
  const floor = Number.isFinite(minWall) ? ceilStep(minWall) : -Infinity;
  const clamp = useCallback((wall: number) => (wall < floor ? floor : wall), [floor]);
  const [draft, setDraft] = useState(() => clamp(Number.isFinite(value) ? ceilStep(value) : ceilStep(Date.now() - BRT_OFFSET + HOUR_MS)));
  const first = new Date(draft), [view, setView] = useState(() => ({ y: first.getUTCFullYear(), m: first.getUTCMonth() })), [clamped, setClamped] = useState(false);
  useEffect(() => {
    const modal = registerOptionModal(() => cancelRef.current());
    const previous = document.activeElement as HTMLElement | null;
    const frame = requestAnimationFrame(() => panel.current?.focus({ preventScroll: true }));
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && modal.isTop()) { event.preventDefault(); event.stopImmediatePropagation(); cancelRef.current(); } };
    document.addEventListener("keydown", onKey, true);
    return () => { cancelAnimationFrame(frame); document.removeEventListener("keydown", onKey, true); modal.dispose(); if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, []);
  const apply = (wall: number) => { const next = clamp(wall); setClamped(next !== wall); setDraft(next); const d = new Date(next); setView({ y: d.getUTCFullYear(), m: d.getUTCMonth() }); };
  const d = new Date(draft), hour = d.getUTCHours(), minute = d.getUTCMinutes(), today = dayStart(wallOf(Date.now()));
  const floorDay = Number.isFinite(floor) ? dayStart(floor) : -Infinity;
  const cells = useMemo(() => {
    const lead = new Date(Date.UTC(view.y, view.m, 1)).getUTCDay(), count = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();
    return [...Array.from({ length: lead }, () => 0), ...Array.from({ length: count }, (_, i) => i + 1)];
  }, [view.y, view.m]);
  const pickDay = (day: number) => { const base = Date.UTC(view.y, view.m, day); apply(base + hour * HOUR_MS + minute * MIN_MS); };
  const shift = (step: number) => setView(current => { const next = new Date(Date.UTC(current.y, current.m + step, 1)); return { y: next.getUTCFullYear(), m: next.getUTCMonth() }; });
  const setTime = (h: number, m: number) => apply(dayStart(draft) + h * HOUR_MS + m * MIN_MS);
  const quick = (offset: number) => { const base = today + offset * DAY_MS; apply(base + hour * HOUR_MS + minute * MIN_MS); };
  const draftDay = dayStart(draft), selectedDay = new Date(draftDay).getUTCDate();
  const monthIsDraft = view.y === d.getUTCFullYear() && view.m === d.getUTCMonth();
  const minDay = Number.isFinite(floor) && floorDay === draftDay ? floor : -Infinity;
  const hourOff = (h: number) => Number.isFinite(minDay) && dayStart(draft) + h * HOUR_MS + 55 * MIN_MS < minDay;
  const minuteOff = (m: number) => Number.isFinite(minDay) && dayStart(draft) + hour * HOUR_MS + m * MIN_MS < minDay;
  const prevOff = Number.isFinite(floor) && Date.UTC(view.y, view.m, 0) < floorDay;
  const delta = draft - wallOf(Date.now());

  return createPortal(<div className="arena arena-dt-overlay" onMouseDown={event => { if (event.target === event.currentTarget) onCancel(); }}>
    <div className="arena-dt" role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} ref={panel} data-testid="dt-sheet">
      <span className="arena-dt-grip" aria-hidden="true" />
      <header className="arena-dt-head">
        <div><small id={id}>{title}</small><strong data-testid="dt-readout">{cap(dayTitle.format(new Date(draft)))}</strong></div>
        <button type="button" className="arena-dt-x" aria-label="Fechar" onClick={onCancel}><X size={18} aria-hidden="true" /></button>
      </header>
      <div className="arena-dt-quick" role="group" aria-label="Atalhos de dia">
        <button type="button" data-on={draftDay === today ? "1" : "0"} disabled={today < floorDay} onClick={() => quick(0)}>Hoje</button>
        <button type="button" data-on={draftDay === today + DAY_MS ? "1" : "0"} disabled={today + DAY_MS < floorDay} onClick={() => quick(1)}>Amanhã</button>
        <button type="button" data-on={draftDay === today + 7 * DAY_MS ? "1" : "0"} disabled={today + 7 * DAY_MS < floorDay} onClick={() => quick(7)}>Em 7 dias</button>
      </div>
      <section className="arena-dt-cal" aria-label="Calendário">
        <div className="arena-dt-month">
          <button type="button" aria-label="Mês anterior" disabled={prevOff} onClick={() => shift(-1)}><ChevronLeft size={19} aria-hidden="true" /></button>
          <strong>{cap(monthLong.format(new Date(Date.UTC(view.y, view.m, 1))))}</strong>
          <button type="button" aria-label="Próximo mês" onClick={() => shift(1)}><ChevronRight size={19} aria-hidden="true" /></button>
        </div>
        <div className="arena-dt-week" aria-hidden="true">{WEEK.map((w, i) => <span key={i}>{w}</span>)}</div>
        <div className="arena-dt-days" role="grid">{cells.map((day, i) => {
          if (!day) return <span key={`e${i}`} />;
          const stamp = Date.UTC(view.y, view.m, day), off = stamp < floorDay, on = monthIsDraft && day === selectedDay;
          return <button type="button" key={day} role="gridcell" className="arena-dt-day" data-on={on ? "1" : "0"} data-today={stamp === today ? "1" : "0"} disabled={off} aria-selected={on}
            aria-label={cap(dayTitle.format(new Date(stamp)))} onClick={() => pickDay(day)}>{day}</button>;
        })}</div>
      </section>
      <section className="arena-dt-time" aria-label="Horário">
        <span className="arena-dt-band" aria-hidden="true" />
        <Wheel label="Hora" values={HOURS} value={hour} onPick={h => setTime(h, minute)} disabled={hourOff} />
        <b aria-hidden="true">:</b>
        <Wheel label="Minuto" values={MINUTES} value={MINUTES.includes(minute) ? minute : MINUTES.reduce((a, b) => Math.abs(b - minute) < Math.abs(a - minute) ? b : a)} onPick={m => setTime(hour, m)} disabled={minuteOff} />
      </section>
      <p className="arena-dt-sum" role="status" data-testid="dt-summary"><span>{`${pad(hour)}:${pad(minute)}`}</span> · horário de Brasília{Number.isFinite(delta) ? ` · ${relativeLabel(delta)}` : ""}</p>
      {clamped ? <p className="arena-dt-hint" role="status" data-testid="dt-clamped">{hint || "Esse horário já passou. Ajustamos para o primeiro disponível."}</p> : hint ? <p className="arena-dt-hint" data-tone="soft">{hint}</p> : null}
      <footer className="arena-dt-foot">
        <button type="button" className="arena-dt-btn" data-v="ghost" onClick={onCancel}>Cancelar</button>
        <button type="button" className="arena-dt-btn" data-v="solid" data-testid="dt-confirm" onClick={() => onConfirm(draft)}>Confirmar</button>
      </footer>
    </div>
  </div>, document.body);
}

/**
 * Campo de data e horário: mostra o valor num botão e abre o seletor numa folha (celular) ou janela (tela larga).
 * `value` e `onChange` usam "AAAA-MM-DDTHH:mm" no horário de Brasília; `minMs` (opcional) é o primeiro instante permitido, em ms reais.
 */
export function DateTimeField({ label, value, onChange, minMs, hint, variant = "arena", testId }: {
  label: string; value: string; onChange: (value: string) => void; minMs?: number; hint?: string; variant?: "arena" | "cmp" | "senior"; testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const wall = parse(value), valid = Number.isFinite(wall);
  const minWall = typeof minMs === "number" && Number.isFinite(minMs) ? wallOf(minMs) : NaN;
  return <div className={variant === "cmp" ? "cmp-field" : variant === "senior" ? "nvu-senior-field" : "arena-field"}>
    <span>{label}</span>
    <button type="button" className={`${variant === "cmp" ? "cmp-input" : variant === "senior" ? "nvu-senior-input" : "arena-input"} arena-dt-trigger`} data-empty={valid ? "0" : "1"} aria-haspopup="dialog" aria-label={`${label}: ${valid ? fieldText(wall) : "escolher data e horário"}`} data-testid={testId} onClick={() => setOpen(true)}>
      <CalendarClock size={19} aria-hidden="true" />
      <span className="arena-dt-trigger-t">{valid ? fieldText(wall) : "Escolher data e horário"}</span>
      <ChevronRight size={18} aria-hidden="true" />
    </button>
    {open ? <Sheet title={label} value={wall} minWall={minWall} hint={hint} onCancel={() => setOpen(false)} onConfirm={next => { onChange(format(next)); setOpen(false); }} /> : null}
  </div>;
}
