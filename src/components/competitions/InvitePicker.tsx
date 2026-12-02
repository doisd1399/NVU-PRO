import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Building2, ChevronRight, Search, UserRound, Users } from "lucide-react";
import { loadInviteDirectory, type InviteDirectory, type InviteEntry } from "../../services/inviteDirectoryService";
import { searchDirectory } from "../../services/chatDirectoryService";
import { registerOptionModal } from "../../lib/optionModalStack";
import { Ava, Note, type Target } from "./ArenaParts";

const fold = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Na lista, a empresa do motorista aparece só com as duas primeiras palavras ("Cooper log Transporte e Logística" → "Cooper log"). */
export const shortCompanyName = (name: string): string => String(name || "").trim().split(/\s+/).filter(Boolean).slice(0, 2).join(" ");

/**
 * Escolha de quem convidar. Na tela do desafio aparece só um card ("Escolher adversário", com a quantidade); ao tocar, abre a página
 * dedicada de seleção: voltar, busca por nome e a lista (foto, nome e, abaixo, a empresa) do mesmo simulador, em ordem alfabética.
 * A busca também consulta o diretório público para achar quem não está na lista (limitada). Voltar do Android e Esc fecham a página.
 */
export function InvitePicker({ kind, selfId, exclude, simulatorKey, sameSimulator, onPick, onProfile, placeholder, label }: {
  kind: "driver" | "company"; selfId: string; exclude: string[]; simulatorKey: string; sameSimulator: (company: Record<string, unknown>) => boolean;
  onPick: (target: Target) => void; onProfile?: (target: Target) => void; placeholder?: string; label?: string;
}) {
  const [open, setOpen] = useState(false), [term, setTerm] = useState(""), [directory, setDirectory] = useState<InviteDirectory | null>(null), [failed, setFailed] = useState(false), [remote, setRemote] = useState<InviteEntry[]>([]);
  const matcher = useRef(sameSimulator); matcher.current = sameSimulator;
  useEffect(() => {
    let alive = true; setDirectory(null); setFailed(false);
    loadInviteDirectory(simulatorKey, company => matcher.current(company), selfId).then(value => { if (alive) setDirectory(value); }, () => { if (alive) { setFailed(true); setDirectory({ drivers: [], companies: [], partial: true }); } });
    return () => { alive = false; };
  }, [simulatorKey, selfId]);
  useEffect(() => {
    if (term.trim().length < 2) { setRemote([]); return; }
    let alive = true;
    const timer = window.setTimeout(() => {
      searchDirectory(term, selfId).then(result => {
        if (!alive) return;
        const rows = kind === "driver" ? result.people : result.companies;
        setRemote(rows.map(item => ({ kind, id: item.id, name: item.name, photoURL: item.photoURL, companyId: "", companyName: "" })));
      }, () => { if (alive) setRemote([]); });
    }, 350);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [term, kind, selfId]);

  const rows = useMemo(() => {
    const base = (kind === "driver" ? directory?.drivers : directory?.companies) ?? [];
    const words = fold(term).split(/\s+/).filter(Boolean);
    const local = base.filter(item => !exclude.includes(item.id) && words.every(word => fold(`${item.name} ${item.companyName}`).includes(word)));
    const known = new Set(local.map(item => item.id));
    return [...local, ...remote.filter(item => !known.has(item.id) && !exclude.includes(item.id))];
  }, [directory, remote, term, kind, exclude.join("|")]);
  const total = useMemo(() => ((kind === "driver" ? directory?.drivers : directory?.companies) ?? []).filter(item => !exclude.includes(item.id)).length, [directory, kind, exclude.join("|")]);
  const one = kind === "driver" ? "motorista" : "empresa", noun = kind === "driver" ? "motoristas" : "empresas";
  const title = label || (kind === "driver" ? "Escolher motorista" : "Escolher empresa");
  const close = () => { setOpen(false); setTerm(""); };
  const choose = (target: Target) => { onPick(target); close(); };
  const Icon = kind === "driver" ? Users : Building2;

  return <>
    <button type="button" className="arena-pk-card" data-testid="invite-card" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <span className="arena-pk-card-ico" aria-hidden="true"><Icon size={22} strokeWidth={1.7} /></span>
      <span className="arena-pk-card-t"><strong>{title}</strong><small>{directory ? (total ? `${total} ${total === 1 ? one : noun} do seu simulador` : "Busque pelo nome") : "Carregando…"}</small></span>
      <ChevronRight size={20} aria-hidden="true" />
    </button>
    {open ? <PickerPage title={title} kind={kind} term={term} onTerm={setTerm} placeholder={placeholder} rows={rows} loaded={Boolean(directory)} failed={failed} partial={Boolean(directory?.partial)}
      onClose={close} onPick={choose} onProfile={onProfile} /> : null}
  </>;
}

function PickerPage({ title, kind, term, onTerm, placeholder, rows, loaded, failed, partial, onClose, onPick, onProfile }: {
  title: string; kind: "driver" | "company"; term: string; onTerm: (value: string) => void; placeholder?: string; rows: InviteEntry[]; loaded: boolean; failed: boolean; partial: boolean;
  onClose: () => void; onPick: (target: Target) => void; onProfile?: (target: Target) => void;
}) {
  const closeRef = useRef(onClose); closeRef.current = onClose;
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const modal = registerOptionModal(() => closeRef.current());
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && modal.isTop()) { event.preventDefault(); event.stopImmediatePropagation(); closeRef.current(); } };
    document.addEventListener("keydown", onKey, true);
    return () => { document.removeEventListener("keydown", onKey, true); modal.dispose(); };
  }, []);
  const noun = kind === "driver" ? "motoristas" : "empresas";
  const toTarget = (item: InviteEntry): Target => ({ kind: item.kind, id: item.id, name: item.name, photoURL: item.photoURL });
  const sub = (item: InviteEntry): string => item.kind === "driver" ? (shortCompanyName(item.companyName) || "Motorista") : (item.subtitle || "Empresa");
  return createPortal(<div className="arena arena-pkpage" role="dialog" aria-modal="true" aria-label={title} data-testid="invite-page">
    <header className="arena-pkpage-bar">
      <button type="button" className="buy-back" aria-label="Voltar" onClick={onClose}><ArrowLeft size={20} /></button>
      <h1>{title}</h1>
    </header>
    <div className="arena-pkpage-search">
      <label className="arena-search"><Search size={18} aria-hidden="true" /><input ref={input} value={term} onChange={event => onTerm(event.target.value)} placeholder={placeholder || (kind === "driver" ? "Procure o motorista pelo nome" : "Procure a empresa pelo nome")} aria-label={kind === "driver" ? "Buscar motorista" : "Buscar empresa"} autoComplete="off" enterKeyHint="search" /></label>
      <small role="status">{loaded ? `${rows.length} ${rows.length === 1 ? (kind === "driver" ? "motorista" : "empresa") : noun}` : "Carregando…"}</small>
    </div>
    <div className="arena-pkpage-body">
      <ul className="arena-pk" data-page="1" aria-label={`Lista de ${noun}`}>
        {rows.map(item => <li className="arena-pk-row" data-page="1" key={`${item.kind}-${item.id}`} data-testid="invite-row">
          <button type="button" className="arena-pk-pick" aria-label={`Escolher ${item.name}`} onClick={() => onPick(toTarget(item))}>
            <Ava name={item.name} photoURL={item.photoURL} uid={item.id} />
            <span className="arena-pk-id"><strong>{item.name}</strong><small>{sub(item)}</small></span>
          </button>
          {onProfile ? <button type="button" className="arena-pk-prof" aria-label={`Ver perfil de ${item.name}`} onClick={() => onProfile(toTarget(item))}><UserRound size={18} aria-hidden="true" /></button> : null}
        </li>)}
      </ul>
      {loaded && !rows.length ? <Note>{term.trim() ? "Ninguém encontrado com esse nome." : `Nenhum${kind === "driver" ? " motorista" : "a empresa"} do seu simulador na lista. Use a busca pelo nome.`}</Note> : null}
      {failed ? <Note tone="warn">Não foi possível carregar a lista agora. A busca pelo nome continua funcionando.</Note> : partial ? <Note>Lista limitada: use a busca para achar outras pessoas.</Note> : null}
    </div>
  </div>, document.body);
}
