import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Building2, Check, ChevronRight, RefreshCw, Search, UserRound } from "lucide-react";
import { registerOptionModal } from "../../../lib/optionModalStack";
import { arenaBetaAccessService, type ArenaBetaTarget, type ArenaBetaTargetType, type ArenaBetaPassRecord } from "../../../services/arenaBetaAccessService";
import "../../competitions/Arena.css";
import "../../competitions/Rota.css";
import "./ArenaBetaTargetPicker.css";

export function BetaTargetAvatar({ target }: { target: ArenaBetaTarget }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [target.photoURL]);
  const photo = target.photoURL && /^https:\/\//i.test(target.photoURL) && !failed;
  const Icon = target.type === "company" ? Building2 : UserRound;
  return <span className="arena-ava nvu-beta-avatar" aria-hidden="true">
    {photo ? <img src={target.photoURL} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : <Icon size={23} strokeWidth={1.7} />}
  </span>;
}

export function BetaTargetPicker({ kind, passes, selected, onPick, onClose }: {
  kind: ArenaBetaTargetType; passes: ArenaBetaPassRecord[]; selected: string;
  onPick: (target: ArenaBetaTarget) => void; onClose: () => void;
}) {
  const [term, setTerm] = useState("");
  const [rows, setRows] = useState<ArenaBetaTarget[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const request = useRef(0);
  const busy = useRef(true);
  const dialog = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const close = useRef(onClose); close.current = onClose;
  const company = kind === "company";
  const title = company ? "Escolher empresa" : "Escolher motorista";
  const noun = company ? "empresas" : "motoristas";
  const single = company ? "empresa" : "motorista";
  const sort = (a: ArenaBetaTarget, b: ArenaBetaTarget) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" });
  // Only business accounts and drivers linked to a company can receive a pass (servers older than 1.0.712 still send the rest).
  const linked = (target: ArenaBetaTarget) => company || Boolean(String(target.companyId || "").trim());
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const modal = registerOptionModal(() => close.current());
    const frame = requestAnimationFrame(() => back.current?.focus());
    const key = (event: KeyboardEvent) => {
      if (!modal.isTop()) return;
      if (event.key === "Escape") {
        event.preventDefault(); event.stopImmediatePropagation(); close.current();
      }
      if (event.key === "Tab") {
        const items = [...(dialog.current?.querySelectorAll<HTMLElement>("button:not([disabled]),input:not([disabled])") || [])].filter(el => el.getClientRects().length);
        const first = items[0], last = items.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener("keydown", key, true);
    return () => {
      cancelAnimationFrame(frame); document.removeEventListener("keydown", key, true);
      modal.dispose(); if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const id = ++request.current;
    busy.current = true; setLoading(true); setRows([]); setNext(null); setError("");
    const timer = window.setTimeout(async () => {
      try {
        const response = await arenaBetaAccessService.browseTargets(kind, term.trim());
        if (id !== request.current) return;
        setRows(response.targets.filter(linked).sort(sort)); setNext(response.nextCursor || null);
      } catch {
        if (id === request.current) setError("Não foi possível carregar os cadastros. Tente novamente.");
      } finally {
        if (id === request.current) { busy.current = false; setLoading(false); }
      }
    }, term.trim() ? 300 : 0);
    return () => { window.clearTimeout(timer); request.current++; };
  }, [kind, term, retry]);

  const more = async () => {
    if (!next || busy.current) return;
    const id = request.current;
    busy.current = true; setLoading(true); setError("");
    try {
      const response = await arenaBetaAccessService.browseTargets(kind, term.trim(), next);
      if (id !== request.current) return;
      setRows(previous => [...new Map([...previous, ...response.targets.filter(linked)].map(row => [row.id, row])).values()].sort(sort));
      setNext(response.nextCursor || null);
    } catch {
      if (id === request.current) setError("Não foi possível carregar mais cadastros. Tente novamente.");
    } finally {
      if (id === request.current) { busy.current = false; setLoading(false); }
    }
  };
  return createPortal(<div ref={dialog} className="arena arena-pkpage nvu-beta-picker" role="dialog" aria-modal="true" aria-label={title} data-testid="arena-beta-picker">
    <header className="arena-pkpage-bar">
      <button ref={back} type="button" className="buy-back" aria-label="Voltar" onClick={onClose}><ArrowLeft size={20} /></button>
      <h1>{title}</h1>
    </header>
    <div className="arena-pkpage-search">
      <label className="arena-search"><Search size={18} aria-hidden="true" />
        <input value={term} onChange={e => setTerm(e.target.value)} placeholder={company ? "Procure a empresa pelo nome ou ID" : "Procure pelo nome, e-mail ou ID"} aria-label={company ? "Buscar empresa" : "Buscar motorista"} autoComplete="off" maxLength={254} enterKeyHint="search" />
      </label>
      <small role="status">{loading && !rows.length ? "Carregando cadastros…" : `${rows.length} ${rows.length === 1 ? single : noun}${next ? " carregados" : ""}`}</small>
    </div>
    <div className="arena-pkpage-body">
      <ul className="arena-pk" data-page="1" aria-label={`Lista de ${noun}`}>
        {rows.map(target => {
          const status = passes.find(p => p.targetType === kind && p.targetId === target.id)?.status;
          return <li className="arena-pk-row" data-page="1" key={target.id} data-testid="arena-beta-target-row">
            <button type="button" className="arena-pk-pick" aria-label={`Escolher ${target.name}`} onClick={() => onPick(target)}>
              <BetaTargetAvatar target={target} />
              <span className="arena-pk-id"><strong>{target.name}</strong><small>{company ? target.email || "Empresa" : target.companyName || target.email || "Motorista"}</small>{status && <small className="nvu-beta-status" data-status={status}>{status === "active" ? "Passe ativo" : "Passe revogado"}</small>}</span>
              <span className="arena-pk-prof nvu-beta-pick-indicator" aria-hidden="true">{selected === target.id ? <Check size={18} /> : <ChevronRight size={18} />}</span>
            </button>
          </li>;
        })}
      </ul>
      {error && <div role="alert" className="nvu-beta-picker-note">{error} <button type="button" onClick={() => next ? void more() : setRetry(n => n + 1)}>Tentar novamente</button></div>}
      {!loading && !error && !rows.length && <p className="nvu-beta-picker-note">{next ? "Nenhum cadastro nesta parte da lista. Continue para buscar nos demais." : term.trim() ? "Nenhum cadastro encontrado para esta pesquisa." : "Nenhum cadastro ativo encontrado."}</p>}
      {next && <button type="button" className="nvu-beta-more" onClick={() => void more()} disabled={loading}>{loading ? <RefreshCw className="animate-spin" size={17} /> : <ChevronRight size={17} />}{loading ? "Carregando…" : "Carregar mais"}</button>}
    </div>
  </div>, document.body);
}
