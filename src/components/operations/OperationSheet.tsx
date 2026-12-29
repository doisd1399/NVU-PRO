import React, { useState } from "react";
import { ChevronRight, type LucideIcon } from "lucide-react";
import type { Transport } from "../../../functions/src/intelligenceModel";
import type { OperationInfoTone } from "../../lib/operationInfo";
import { buildOperationResults } from "../../lib/operationResults";
import { formatHistoryMoney } from "../../lib/tripMoneyPresentation";
import { Sheet } from "../AssistantPanels";
import { NightSheets } from "../common/nightSheets";
import { StableImage } from "../common/StableImage";
import { RideShot, type RideInfo } from "../intelligence/hub/Ride";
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
export type OperationSheetResults = { trips: Record<string, unknown>[]; required: number; loading?: boolean; /** resultado de uma equipe: uma linha por pessoa */ people?: { id: string; name: string; photo?: string; done: number; total: number; earned: React.ReactNode }[]; /** no lugar do total calculado (mais de uma moeda) */ total?: React.ReactNode };
export type OperationSheetAction = { id: string; label: string; icon: LucideIcon; enabled?: boolean; hint?: string; danger?: boolean; onClick: () => void };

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

/** Ganhos, ritmo e cada viagem. Só entram nos ganhos as viagens com valor e na mesma moeda. */
export function OperationResultsView({ trips, required, loading, people, total }: OperationSheetResults) {
  const [all, setAll] = useState(false), r = buildOperationResults(trips, required), percent = required ? r.percent : 0;
  const money = (cents: number) => formatHistoryMoney(cents / 100, r.currency, r.currencyStatus), some = r.entries.length > 0, list = [...r.entries].reverse(), shown = all ? list : list.slice(0, FIRST);
  if (loading && !trips.length) return <p className="nvu-opx-empty" role="status" data-testid="operation-results">Conferindo as viagens…</p>;
  return <div className="nvu-opx-results" data-testid="operation-results">
    <div className="nvu-opx-earned"><span><small>Ganhos no jogo</small><b className="nk-num">{total ?? (r.currency ? money(r.earningsCents) : "–")}</b></span>{required > 0 && <span><small>Execução</small><b className="nk-num">{percent}%</b></span>}</div>
    {required > 0 && <span className="nk-bar" role="img" aria-label={`Execução ${percent}%`}><i style={{ width: `${percent}%` }} /></span>}
    <OperationFacts rows={[{ label: "Viagens", value: required ? `${r.trips} de ${required}` : r.trips }, { label: "Média por viagem", value: some ? money(r.averageCents) : "–" }, { label: "Melhor viagem", value: r.bestCents ? money(r.bestCents) : "–", note: r.bestCents && r.bestN && !people ? `Viagem ${r.bestN}` : undefined }]} />
    {people && people.length > 0 && <><h4 className="nk-sec">Por motorista</h4><ul className="nvu-opx-trips">{people.map((p) => <li key={p.id}><Face person={p} /><span className="nk-grow">{p.name}<small>{p.total ? `${p.done} de ${p.total} viagens` : `${p.done} viagens`}</small></span><b>{p.earned}</b></li>)}</ul></>}
    {r.bars.length > 1 && <><h4 className="nk-sec">Ganho por viagem</h4><div className="nvu-opx-bars" data-many={r.bars.length > 16 || undefined}>{r.bars.map((b) => <span key={b.n} data-best={b.cents === r.bestCents || undefined} title={`Viagem ${b.n}: ${money(b.cents)}`}><i style={{ height: `${b.height}%` }} /><small>{b.n}</small></span>)}</div></>}
    {some ? <><h4 className="nk-sec">Viagens</h4><ol className="nvu-opx-trips">{shown.map((t) => <li key={t.n}><i>{t.n}</i><span className="nk-grow">{t.at ? dateTime.format(new Date(t.at)) : "Sem horário"}</span><b>{money(t.cents)}</b></li>)}</ol>
      {list.length > shown.length && <button type="button" className="nk-link nvu-opx-all" onClick={() => setAll(true)}>Ver as {list.length} viagens</button>}</> : <p className="nvu-opx-empty">Nenhuma viagem com valor registrada ainda.</p>}
    {r.outsideTotals > 0 && <p className="nvu-opx-note">{r.outsideTotals} {r.outsideTotals === 1 ? "viagem sem valor ou em outra moeda ficou" : "viagens sem valor ou em outra moeda ficaram"} fora dos ganhos.</p>}</div>;
}

export function OperationActionsGrid({ actions }: { actions: OperationSheetAction[] }) {
  if (!actions.length) return null;
  return <div className={`nvu-opx-acts${actions.length % 2 ? " is-odd" : ""}`}>{actions.map(({ id, label, icon: Icon, enabled = true, hint, danger, onClick }) => <button key={id} type="button" className={`nk-cut nk-btn2${danger ? " is-danger" : ""}`} data-action={id} disabled={!enabled} title={hint} onClick={onClick}><Icon size={18} strokeWidth={1.9} aria-hidden="true" /><span>{label}</span></button>)}</div>;
}

/**
 * Informações e resultados de uma operação: a MESMA folha no NVU Intelligence, em Trabalhos ativos, no Trabalho atual, nas Parcerias e
 * na Carteira. Só apresenta: quem abre calcula os números e decide as ações. Sem `results`, mostra só as informações.
 */
export function OperationSheet({ title, info, results, tab = "info", onTab, actions = [], testId = "operation-info-sheet", id, onClose, children }: {
  title?: string; info: OperationSheetInfo; results?: OperationSheetResults; tab?: OperationTab; onTab?: (tab: OperationTab) => void; actions?: OperationSheetAction[]; testId?: string; id?: string; onClose: () => void;
  /** entre os dados e as ações: pagamento, avisos e edição */ children?: React.ReactNode;
}) {
  const seen = results ? tab : "info";
  return <NightSheets.Provider value={true}><Sheet className="nvu-gx-sheet nk nk-sheet nvu-opx" title={title || (seen === "results" ? "Resultados da operação" : "Informações da operação")} subtitle={seen === "results" ? [info.name, info.person?.name].filter(Boolean).join(" · ") : undefined} onClose={onClose}>
    <div className="nvu-opx-body" id={id} data-testid={testId}>
      {results && onTab && <div className="nk-cut nk-seg nvu-opx-tabs" role="group" aria-label="Ver da operação">{([["info", "Informações"], ["results", "Resultados"]] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={seen === value} onClick={() => onTab(value)}>{label}</button>)}</div>}
      {seen === "results" ? <OperationResultsView {...results!} /> : <><Info info={info} />{children}<OperationActionsGrid actions={actions} /></>}
    </div></Sheet></NightSheets.Provider>;
}
