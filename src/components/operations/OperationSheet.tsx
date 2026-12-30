import React, { useState } from "react";
import { ChevronRight, MapPinned, type LucideIcon } from "lucide-react";
import type { Transport } from "../../../functions/src/intelligenceModel";
import type { OperationInfoTone } from "../../lib/operationInfo";
import { buildOperationResults } from "../../lib/operationResults";
import { formatHistoryMoney } from "../../lib/tripMoneyPresentation";
import { Sheet } from "../AssistantPanels";
import { NightSheets } from "../common/nightSheets";
import { StableImage } from "../common/StableImage";
import { RideShot, type RideInfo } from "../intelligence/hub/Ride";
import { TimingLine } from "./OperationFaces";
import type { OperationTiming } from "../../lib/operationTiming";
import "../../styles/NvuKit.css";
import "../AssistantOverview.css";
import "./OperationSheet.css";

export type OperationTab = "info" | "results";
export type OperationFact = { label: string; value: React.ReactNode; note?: React.ReactNode; tone?: "warn" | "gain"; /** ocupa a linha inteira (nomes longos) */ wide?: boolean };
export type OperationPerson = { name: string; photo?: string; note?: string; onOpen?: () => void; viewerId?: string; assetId?: string };
export type OperationSheetInfo = {
  name: string; /** missão, fila ou empresa: linha pequena acima do nome */ context?: string; status?: { label: string; tone: OperationInfoTone };
  person?: OperationPerson; /** null: sem veículo para mostrar */ ride?: RideInfo | null; kind?: Transport; vehicle?: string;
  progress?: { done: number; required: number; percent: number; /** "viagem" ou "entrega" */ unit?: "trip" | "delivery" } | null; warn?: boolean; facts: OperationFact[]; note?: { text: string; testId?: string };
};
export type OperationSheetResults = { trips: Record<string, unknown>[]; required: number; loading?: boolean; /** resultado de uma equipe: uma linha por pessoa */ people?: { id: string; name: string; photo?: string; done: number; total: number; earned: React.ReactNode }[]; /** no lugar do total calculado (mais de uma moeda) */ total?: React.ReactNode; /** início, prazo e conclusão: diz se foi no prazo */ timing?: OperationTiming; now?: number; /** abre o histórico completo das viagens */ onTrips?: () => void };
/** Outra face no lugar das informações: as opções ou a conclusão do trabalho. */
export type OperationFace = { title: string; tab: string; body: React.ReactNode };
export type OperationSheetAction = { id: string; label: string; /** o que a opção tem hoje */ detail?: string; icon: LucideIcon; enabled?: boolean; hint?: string; danger?: boolean; onClick: () => void };

const TONE: Record<OperationInfoTone, string> = { active: " is-ok", ready: " is-ok", done: " is-ok", pending: "", overdue: " is-warn", cancelled: " is-bad" };
const dateTime = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const UNIT = { trip: ["viagem", "viagens"], delivery: ["entrega", "entregas"] } as const;
const FIRST = 5;

const Face = ({ person: p }: { person: OperationPerson }) => <StableImage src={p.photo} alt={`Foto de ${p.name}`} persistentViewerId={p.viewerId} persistentAssetId={p.assetId} wrapperClassName="nvu-opx-face" className="object-cover" referrerPolicy="no-referrer" fallback={<span>{p.name.slice(0, 2).toUpperCase()}</span>} />;
function Person({ person: p }: { person: OperationPerson }) {
  const body = <><Face person={p} /><span className="nk-grow"><b>{p.name}</b>{p.note && <small>{p.note}</small>}</span></>;
  return p.onOpen ? <button type="button" className="nvu-opx-person" onClick={p.onOpen}>{body}<ChevronRight size={18} aria-hidden="true" /></button> : <div className="nvu-opx-person">{body}</div>;
}
export const OperationFacts = ({ rows, testId }: { rows: OperationFact[]; testId?: string }) => <dl className="nvu-opx-facts" data-testid={testId}>{rows.map((f) => <div key={f.label} data-wide={f.wide || undefined}><dt>{f.label}</dt><dd data-tone={f.tone} data-warning={f.tone === "warn" || undefined}>{f.value}{f.note != null && f.note !== "" && <small>{f.note}</small>}</dd></div>)}</dl>;

/** Quem está na operação: cada linha abre o trabalho da pessoa. */
export const OperationPeople = ({ title, people }: { title: string; people: (OperationPerson & { id: string })[] }) => <div className="nvu-opx-people"><h4 className="nk-sec">{title}</h4>{people.map((p) => <Person key={p.id} person={p} />)}</div>;

function Info({ info: x }: { info: OperationSheetInfo }) {
  const go = x.progress, unit = UNIT[go?.unit || "trip"], left = go ? Math.max(0, go.required - go.done) : 0;
  return <>
    <div className="nvu-opx-hero"><RideShot ride={x.ride ?? null} kind={x.kind} scale={1.05} /><div className="nk-grow">{x.context && <small>{x.context}</small>}<h3 className="nk-h">{x.name}</h3>
      {x.vehicle && <small>{x.vehicle}</small>}{x.status && <span className={`nk-tag${TONE[x.status.tone]}`} data-tone={x.status.tone}>{x.status.label}</span>}</div></div>
    {x.person && <Person person={x.person} />}
    {go && <div className="nvu-opx-go"><p><b className="nk-num">{go.done}</b> {go.required ? `de ${go.required} ${go.required === 1 ? unit[0] : unit[1]}` : go.done === 1 ? unit[0] : unit[1]}{go.required > 0 && <em>{left ? `Falta${left === 1 ? "" : "m"} ${left} · ${go.percent}%` : "Todas feitas"}</em>}</p>
      {go.required > 0 && <span className={`nk-bar${x.warn ? " is-warn" : ""}`} role="progressbar" aria-label="Progresso da operação" aria-valuemin={0} aria-valuemax={100} aria-valuenow={go.percent}><i style={{ width: `${go.percent}%` }} /></span>}</div>}
    <OperationFacts rows={x.facts} />
    {x.note && <p className="nvu-opx-note" role="note" data-testid={x.note.testId}>{x.note.text}</p>}</>;
}

/** O medidor da execução: quanto da operação foi feito. */
function Gauge({ percent, done, required }: { percent: number; done: number; required: number }) {
  return <div className="nvu-res-gauge" role="img" aria-label={required ? `Execução ${percent}%, ${done} de ${required} viagens` : `${done} viagens`}><svg viewBox="0 0 120 120" aria-hidden="true"><circle className="is-ticks" cx="60" cy="60" r="56" pathLength="120" /><circle className="is-rail" cx="60" cy="60" r="46" />{percent > 0 && <circle className="is-run" cx="60" cy="60" r="46" pathLength="100" style={{ "--p": percent } as React.CSSProperties} />}</svg>
    <span aria-hidden="true"><b className="nk-num">{required ? <>{percent}<i>%</i></> : done}</b><small>{required ? `${done} de ${required}` : done === 1 ? "viagem" : "viagens"}</small></span></div>;
}
/** Execução, ganhos, prazo e cada viagem com a sua barra. Só entram nos ganhos as viagens com valor e na mesma moeda. */
export function OperationResultsView({ trips, required, loading, people, total, timing, now, onTrips }: OperationSheetResults) {
  const [all, setAll] = useState(false), r = buildOperationResults(trips, required), percent = required ? r.percent : 0;
  const money = (cents: number) => formatHistoryMoney(cents / 100, r.currency, r.currencyStatus), some = r.entries.length > 0, list = [...r.entries].reverse(), shown = all ? list : list.slice(0, FIRST), left = Math.max(0, required - r.trips);
  if (loading && !trips.length) return <p className="nvu-opx-empty" role="status" data-testid="operation-results">Conferindo as viagens…</p>;
  return <div className="nvu-opx-results" data-testid="operation-results">
    <section className="nvu-res-top"><Gauge percent={percent} done={r.trips} required={required} /><div><small>Ganhos no jogo</small><b className="nk-num nvu-res-money">{total ?? (r.currency ? money(r.earningsCents) : "–")}</b>
      <dl><div><dt>Média por viagem</dt><dd>{some ? money(r.averageCents) : "–"}</dd></div><div><dt>Melhor viagem</dt><dd>{r.bestCents ? money(r.bestCents) : "–"}</dd></div></dl></div></section>
    {timing && <TimingLine timing={timing} now={now ?? Date.now()} />}
    {people && people.length > 0 && <><h4 className="nk-sec">Por motorista</h4><ul className="nvu-opx-trips">{people.map((p) => <li key={p.id}><Face person={p} /><span className="nk-grow">{p.name}<small>{p.total ? `${p.done} de ${p.total} viagens` : `${p.done} viagens`}</small></span><b>{p.earned}</b></li>)}</ul></>}
    {some ? <><h4 className="nk-sec">Viagens{list.length > 1 && <small className="nvu-res-key">média</small>}</h4><ol className="nvu-res-trips" style={{ "--avg": r.bestCents ? r.averageCents / r.bestCents : 0 } as React.CSSProperties} data-avg={list.length > 1 || undefined}>
        {left > 0 && !people && <li className="is-left"><i>+{left}</i><span><small>{left === 1 ? "Falta 1 viagem" : `Faltam ${left} viagens`}</small></span></li>}
        {shown.map((t, i) => <li key={t.n} data-best={(list.length > 1 && t.n === r.bestN) || undefined} style={{ "--w": r.bestCents ? t.cents / r.bestCents : 0, "--i": Math.min(i, 8) } as React.CSSProperties}><i>{t.n}</i><span><small>{t.at ? dateTime.format(new Date(t.at)).replace(",", "") : "Sem horário"}{list.length > 1 && t.n === r.bestN && <em>Melhor</em>}</small><u aria-hidden="true" /></span><b>{money(t.cents)}</b></li>)}</ol>
      {list.length > shown.length && <button type="button" className="nk-link nvu-opx-all" onClick={() => setAll(true)}>Ver as {list.length} viagens</button>}</> : <p className="nvu-opx-empty">Nenhuma viagem com valor registrada ainda.</p>}
    {r.outsideTotals > 0 && <p className="nvu-opx-note">{r.outsideTotals} {r.outsideTotals === 1 ? "viagem sem valor ou em outra moeda ficou" : "viagens sem valor ou em outra moeda ficaram"} fora dos ganhos.</p>}
    {onTrips && r.trips > 0 && <button type="button" className="nk-cut nk-btn2 nvu-res-open" onClick={onTrips}><MapPinned size={18} aria-hidden="true" />Abrir viagens e fotos</button>}</div>;
}

export function OperationActionsGrid({ actions }: { actions: OperationSheetAction[] }) {
  if (!actions.length) return null;
  return <div className={`nvu-opx-acts${actions.length % 2 ? " is-odd" : ""}`}>{actions.map(({ id, label, icon: Icon, enabled = true, hint, danger, onClick }) => <button key={id} type="button" className={`nk-cut nk-btn2${danger ? " is-danger" : ""}`} data-action={id} disabled={!enabled} title={hint} onClick={onClick}><Icon size={18} strokeWidth={1.9} aria-hidden="true" /><span>{label}</span></button>)}</div>;
}

/**
 * Informações e resultados de uma operação: a MESMA folha no NVU Intelligence, em Trabalhos ativos, no Trabalho atual, nas Parcerias e
 * na Carteira. Só apresenta: quem abre calcula os números e decide as ações. Sem `results`, mostra só as informações.
 */
export function OperationSheet({ title, info, results, tab = "info", onTab, actions = [], testId = "operation-info-sheet", id, face, onClose, children }: {
  title?: string; info: OperationSheetInfo; results?: OperationSheetResults; tab?: OperationTab; onTab?: (tab: OperationTab) => void; actions?: OperationSheetAction[]; testId?: string; id?: string; /** null: só os resultados */ face?: OperationFace | null; onClose: () => void;
  /** entre os dados e as ações: pagamento, avisos e edição */ children?: React.ReactNode;
}) {
  const seen = results ? (face === null ? "results" : tab) : "info", named = [info.name, info.person?.name].filter(Boolean).join(" · ");
  return <NightSheets.Provider value={true}><Sheet className="nvu-gx-sheet nk nk-sheet nvu-opx" title={title || (seen === "results" ? "Resultados da operação" : face?.title || "Informações da operação")} subtitle={seen === "results" || face ? named : undefined} onClose={onClose}>
    <div className="nvu-opx-body" id={id} data-testid={testId}>
      {results && onTab && face !== null && <div className="nk-cut nk-seg nvu-opx-tabs" role="group" aria-label="Ver da operação">{([["info", face?.tab || "Informações"], ["results", "Resultados"]] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={seen === value} onClick={() => onTab(value)}>{label}</button>)}</div>}
      {seen === "results" ? <OperationResultsView {...results!} /> : face ? face.body : <><Info info={info} />{children}<OperationActionsGrid actions={actions} /></>}
    </div></Sheet></NightSheets.Provider>;
}
