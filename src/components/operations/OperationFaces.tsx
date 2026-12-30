import React from "react";
import { ArrowUpRight, Check, Clock3, Flag, Play } from "lucide-react";
import { clock } from "../../lib/intelligenceBoard";
import { timingVerdict, type OperationTiming } from "../../lib/operationTiming";
import type { RideInfo } from "../intelligence/hub/Ride";
import { RideShot } from "../intelligence/hub/Ride";
import type { OperationFact, OperationPerson, OperationSheetAction } from "./OperationSheet";
import { NvuStar } from "../common/NvuStar";
import { StableImage } from "../common/StableImage";

const when = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const at = (ms: number) => when.format(new Date(ms)).replace(",", "");

/** Situação do prazo em uma linha: no prazo, fora dele ou quanto resta. */
export function TimingLine({ timing, now }: { timing: OperationTiming; now: number }) {
  const v = timingVerdict(timing, now);
  return <p className="nvu-opx-verdict" data-tone={v.tone} data-testid="operation-verdict">{timing.done && v.tone !== "warn" ? <Check size={17} strokeWidth={2.6} aria-hidden="true" /> : <Clock3 size={16} strokeWidth={2.2} aria-hidden="true" />}<b>{v.label}</b><small>{v.detail}</small></p>;
}

/** Só as opções da operação: as informações já estão na página que abriu a folha. Cada opção diz o que vai mudar. */
export function OperationOptions({ actions, person, ride, facts, children }: { actions: OperationSheetAction[]; person?: OperationPerson; ride?: RideInfo | null; /** pagamento: fica junto do botão de editar */ facts: OperationFact[]; /** editar operação e pagamento */ children?: React.ReactNode }) {
  const main = actions.filter((a) => !a.danger), danger = actions.filter((a) => a.danger);
  return <div className="nvu-opt" data-testid="operation-options">
    {(facts.length > 0 || children) && <section className="nvu-opt-pay" aria-label="Pagamento">{facts.map((f) => <p key={f.label}><small>{f.label}</small><b data-tone={f.tone}>{f.value}</b>{f.note && <small>{f.note}</small>}</p>)}{children}</section>}
    <div className="nvu-opt-grid">{main.map(({ id, label, detail, icon: Icon, enabled = true, hint, onClick }) => <button key={id} type="button" data-action={id} disabled={!enabled} title={hint} onClick={onClick}>
      <span className="nvu-opt-mark">{id === "profile" && person?.photo ? <StableImage src={person.photo} alt="" persistentViewerId={person.viewerId} persistentAssetId={person.assetId} wrapperClassName="nvu-opx-face" className="object-cover" referrerPolicy="no-referrer" fallback={<Icon size={19} strokeWidth={1.9} />} />
        : id === "vehicle" && ride ? <RideShot ride={ride} kind={ride.kind} scale={.7} /> : <Icon size={20} strokeWidth={1.9} aria-hidden="true" />}</span>
      <span className="nvu-opt-text"><b>{label}</b>{(hint || detail) && <small>{hint || detail}</small>}</span><ArrowUpRight className="nvu-opt-go" size={17} aria-hidden="true" /></button>)}</div>
    {danger.map(({ id, label, detail, icon: Icon, enabled = true, hint, onClick }) => <button key={id} type="button" className="nvu-opt-danger" data-action={id} disabled={!enabled} title={hint} onClick={onClick}><Icon size={18} strokeWidth={1.9} aria-hidden="true" /><span><b>{label}</b><small>{hint || detail}</small></span></button>)}</div>;
}

/** Como o trabalho terminou: o prazo cumprido ou não, a linha do tempo de verdade e o que foi feito. */
export function OperationConclusion({ timing, now, facts }: { timing: OperationTiming; now: number; facts: React.ReactNode }) {
  const v = timingVerdict(timing, now), { startedMs, dueMs, completedMs } = timing, late = v.tone === "warn";
  const points = [startedMs != null && { id: "start", label: "Início", at: startedMs, icon: <Play size={12} /> }, completedMs != null && { id: "end", label: "Conclusão", at: completedMs, icon: <Check size={14} strokeWidth={3} /> }, dueMs != null && { id: "due", label: "Prazo", at: dueMs, icon: <Flag size={12} /> }].filter((p): p is { id: string; label: string; at: number; icon: React.JSX.Element } => !!p).sort((a, b) => a.at - b.at);
  const from = points[0]?.at ?? 0, size = Math.max(1, (points.at(-1)?.at ?? 0) - from);
  // As marcas ficam na proporção do tempo, mas nunca tão juntas que os textos se encostem.
  const place = points.map((p) => (p.at - from) / size * 100); if (place.length === 3) place[1] = Math.min(66, Math.max(34, place[1]));
  const end = points.findIndex((p) => p.id === "end"), due = points.findIndex((p) => p.id === "due"), done = end < 0 ? 0 : place[end], limit = due < 0 ? 100 : place[due];
  return <div className="nvu-end" data-tone={v.tone} data-testid="operation-conclusion">
    <header><span className="nvu-end-seal" aria-hidden="true"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="29" /><circle className="is-run" cx="32" cy="32" r="29" pathLength="100" /></svg><NvuStar tone={late ? "warn" : undefined} /><em>{late ? <Clock3 size={14} strokeWidth={2.8} /> : <Check size={15} strokeWidth={3.4} />}</em></span>
      <span><h4>{v.label}</h4><small>{v.detail}</small></span>{startedMs != null && completedMs != null && completedMs > startedMs && <span className="nvu-end-took"><small>Levou</small><b>{clock(completedMs - startedMs)}</b></span>}</header>
    {points.length > 1 && <div className="nvu-end-line"><div aria-hidden="true"><i className="is-done" style={{ width: `${Math.min(done, limit)}%` }} />{late && end >= 0 && due >= 0 && <i className="is-over" style={{ left: `${limit}%`, width: `${done - limit}%` }} />}{points.map((p, i) => <em key={p.id} data-point={p.id} style={{ left: `${place[i]}%` }}>{p.icon}</em>)}</div>
      <ol>{points.map((p, i) => <li key={p.id} data-side={i === 0 ? "start" : i === points.length - 1 ? "end" : undefined} style={{ left: `${place[i]}%` }}><small>{p.label}</small><b>{at(p.at)}</b></li>)}</ol></div>}
    {facts}</div>;
}
