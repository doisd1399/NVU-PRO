import { CachedImage } from "../../common/CachedImage";
import React, { useEffect, useState } from "react";
import { Building2, CheckCircle2, ChevronRight, Clock3, Trash2 } from "lucide-react";
import { registrationSubmissionLabel } from "../../../lib/registrationSubmission";

export function SeniorRegistrationList({ registrations, listKey, simulatorLabel, onOpen, onDelete }: {
  registrations: any[]; listKey: string; simulatorLabel: (registration: any) => string;
  onOpen: (id: string) => void; onDelete: (id: string) => void;
}) {
  const [visible, setVisible] = useState(20);
  useEffect(() => setVisible(20), [listKey]);
  return <section className="nvu-senior-requests" aria-labelledby="senior-requests-title">
    <div className="nvu-senior-list-heading">
      <h2 id="senior-requests-title">Solicitações</h2>
      <em aria-label={`${registrations.length} ${registrations.length === 1 ? "solicitação" : "solicitações"}, mais recentes primeiro`}>{registrations.length}</em>
    </div>
    {registrations.length === 0 ? <div className="nvu-senior-empty"><CheckCircle2 size={28} /><h3>Nenhuma solicitação</h3><p>Os novos cadastros de empresas aparecem aqui.</p></div> :
      <div className="nvu-senior-registration-list">{registrations.slice(0, visible).map(reg => <article key={reg.id} className="nvu-senior-registration-row">
        <button type="button" className="nvu-senior-registration-open" onClick={() => onOpen(reg.id)} aria-label={`Analisar cadastro de ${reg.companyName}`}>
          <span className="nvu-senior-company-logo">{reg.companyLogoURL ? <CachedImage src={reg.companyLogoURL} alt="" referrerPolicy="no-referrer" /> : <Building2 size={22} />}</span>
          <span className="nvu-senior-registration-info"><strong>{reg.companyName || "Empresa sem nome"}</strong><small>{[reg.ownerName || "Responsável não informado", simulatorLabel(reg)].filter(Boolean).join(" · ")}</small></span>
          <ChevronRight size={19} className="nvu-senior-registration-chevron" />
        </button>
        <div className="nvu-senior-registration-footer"><span className="nvu-senior-submission"><Clock3 size={14} />{registrationSubmissionLabel(reg)}</span><span className={`nvu-senior-registration-status ${reg.status === "pending" ? "is-pending" : "is-rejected"}`}><i />{reg.status === "pending" ? "Pendente" : "Recusado"}</span>{reg.status === "rejected" && <button type="button" className="nvu-senior-delete-registration" onClick={() => onDelete(reg.id)} aria-label={`Excluir cadastro recusado de ${reg.companyName}`}><Trash2 size={15} /></button>}</div>
      </article>)}</div>}
    {registrations.length > 0 && <div className="nvu-senior-list-footer"><span>Exibindo {Math.min(visible, registrations.length)} de {registrations.length} solicitações</span>{visible < registrations.length && <button type="button" onClick={() => setVisible(value => value + 20)}>Ver mais <ChevronRight size={15} /></button>}</div>}
  </section>;
}
