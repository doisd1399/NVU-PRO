import { DEADLINE_TONE, deadlineSummary, type DeadlineStatus } from "../../lib/deadlineStatus";

/** 1.0.712: contadores compactos da situação de prazo ("2 vencidas · 1 no prazo"), nas pílulas já usadas em Carteira e Parcerias. */
export function DeadlineChips({ counts, label, className }: { counts: Partial<Record<DeadlineStatus, number>>; label?: string; className?: string }) {
  const items = deadlineSummary(counts);
  if (!items.length) return null;
  return <span className={"b2p-deadlines" + (className ? ` ${className}` : "")} role="list" aria-label={label || "Situação dos prazos"}>
    {items.map(item => <span role="listitem" key={item.status} className="b2p-pill" data-tone={DEADLINE_TONE[item.status]} data-deadline={item.status}><i aria-hidden="true" />{item.text}</span>)}
  </span>;
}
