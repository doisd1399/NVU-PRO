import React, { useMemo, useState } from "react";
import { Check, ChevronRight } from "lucide-react";
import { useOperationalStore } from "../../../context/AppContext";
import { completedOnTimeOf, workTiming, type Row } from "../../../lib/assistant/appFacts";
import { dayLabel, driverOf, workNameOf } from "../../../lib/intelligenceBoard";
import { OperationDesk } from "../../operations/OperationDesk";
import { plural } from "../missionDraft";
import { Segments } from "../parts";
import { HubSection } from "./ManagerHome";
import { shortWork } from "./people";

export type Origin = "mission" | "queue" | "single";
/** De onde veio o trabalho: missão do Intelligence, fila montada na Central ou envio direto da empresa. */
export const originOf = (job: Row): Origin => job.queueId ? (job.intelligenceKind || job.missionName ? "mission" : "queue") : "single";
const FILTERS: { id: Origin; label: string }[] = [{ id: "mission", label: "Missões" }, { id: "queue", label: "Filas" }, { id: "single", label: "Avulsas" }], FIRST = 5, MORE = 15;
/** Trabalhos concluídos, do mais recente para o mais antigo. */
export const finishedJobs = (jobs: Row[]) => jobs.filter((job) => job.status === "completed").sort((a, b) => (workTiming(b).completedMs ?? 0) - (workTiming(a).completedMs ?? 0));

/** Operações já feitas, com o filtro por origem. Cada linha abre os resultados e as informações daquele trabalho. */
export function OperationHistory({ jobs, now, nameOf, own, returnTo, title = "Histórico de operações" }: { jobs: Row[]; now: number; /** na missão: quem fez */ nameOf?: (id: string) => string; own?: boolean; returnTo?: string; title?: string }) {
  const { contracts, sequences } = useOperationalStore(), [from, setFrom] = useState<Origin | "all">("all"), [shown, setShown] = useState(FIRST), [open, setOpen] = useState("");
  const done = useMemo(() => finishedJobs(jobs), [jobs]), used = FILTERS.filter((f) => done.some((job) => originOf(job) === f.id)), list = from === "all" ? done : done.filter((job) => originOf(job) === from);
  const folderOf = (job: Row) => { const id = String((contracts as { id: string; sequenceId?: string | null }[]).find((c) => c.id === String(job.contractId || job.contratoId || ""))?.sequenceId || ""); return id && (sequences as { id: string; name?: string }[] | undefined)?.find((s) => s.id === id)?.name || ""; };
  const place = (job: Row) => { const at = originOf(job), folder = at === "single" ? "" : String(job.missionName || "") || folderOf(job); return at === "mission" ? folder || "Missão" : at === "queue" ? `Fila${folder ? ` ${folder}` : ""}` : "Avulsa"; };
  return <section className="iw-history" aria-label={title}><HubSection title={title} note={done.length ? plural(done.length, "concluída", "concluídas") : undefined} />
    {used.length > 1 && <Segments label="Origem das operações" value={from} onChange={(id) => { setFrom(id); setShown(FIRST); }} options={[{ id: "all" as const, label: "Todas" }, ...used]} />}
    <div className="nk-card">{list.slice(0, shown).map((job) => { const n = Number(job.progress) || 0, at = workTiming(job).completedMs, onTime = completedOnTimeOf(job);
      return <button key={String(job.id)} type="button" className="nk-row iw-result" onClick={() => setOpen(String(job.id))}><Check size={21} strokeWidth={2.4} aria-hidden="true" />
        <span className="nk-grow"><b>{shortWork(workNameOf(job))}</b><small>{nameOf ? nameOf(driverOf(job)) || String(job.driverName || "Motorista") : place(job)}</small><small>{[n > 0 && plural(n, "viagem", "viagens"), at != null && dayLabel(at)].filter(Boolean).join(", ")}</small></span><span className="iw-end">{onTime != null && <em data-late={!onTime || undefined}>{onTime ? "No prazo" : "Fora do prazo"}</em>}<small>Ver conclusão<ChevronRight size={16} aria-hidden="true" /></small></span></button>; })}
      {!list.length && <p className="ni-empty">Nenhuma operação concluída ainda.</p>}</div>
    {list.length > shown && <button type="button" className="nk-link iw-all" onClick={() => setShown(shown + MORE)}>Ver mais {Math.min(MORE, list.length - shown)}</button>}
    {open && <OperationDesk jobId={open} own={own} now={now} returnTo={returnTo} context={place(done.find((job) => String(job.id) === open) || {} as Row)} onClose={() => setOpen("")} />}</section>;
}
