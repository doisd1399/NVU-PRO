import React from "react";
import { ChevronRight } from "lucide-react";
import type { QueueHeader } from "../../../../functions/src/operationalQueueModel";
import { HubSection } from "./ManagerHome";

/** Missões e filas de um motorista, com o que já foi concluído em cada uma. A mesma lista na página da empresa e na dele. */
export function MissionList({ queues, title, onOpen }: { queues: readonly QueueHeader[]; title: string; /** leva à rota, onde estão as operações */ onOpen?: () => void }) {
  if (!queues.length) return null;
  const row = (q: QueueHeader) => <><span className="nk-grow"><b>{q.name}</b>{q.state !== "active" && <span className="nk-tag">Pausada</span>}</span><small>{q.done} de {q.count}{onOpen && <ChevronRight size={16} aria-hidden="true" />}</small>
    <span className="nk-bar" aria-hidden="true"><i style={{ width: `${q.count ? Math.min(100, Math.round((q.done / q.count) * 100)) : 0}%` }} /></span></>;
  return <section className="iw-missions" aria-label={title}><HubSection title={title} /><div className="nk-card">{queues.map((q) => onOpen
    ? <button type="button" className="nk-row iw-mission" key={q.id} onClick={onOpen} aria-label={`${q.name}: ${q.done} de ${q.count} operações concluídas. Ver a rota`}>{row(q)}</button>
    : <div className="nk-row iw-mission" key={q.id}>{row(q)}</div>)}</div></section>;
}
