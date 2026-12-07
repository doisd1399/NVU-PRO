import React, { useState } from "react";
import { Building2, Search, User } from "lucide-react";
import { useDirectorySearch } from "../../hooks/useDirectorySearch";
import { CachedImage } from "../common/CachedImage";
import { Button } from "../ui/Button";

type Props = { selfId: string; onOpen: (kind: "company" | "driver", id: string) => void };

/** Painel Sênior: achar o perfil de qualquer motorista ou empresa pelo nome e abrir a mesma página de perfil que todos veem. */
export function SeniorProfileFinder({ selfId, onOpen }: Props) {
  const [term, setTerm] = useState("");
  const result = useDirectorySearch(term, selfId);
  const searching = term.trim().length >= 2;
  const rows = [...result.result.people, ...result.result.companies];
  return <section className="nvu-senior-finder rounded-[20px] border border-slate-100 bg-white p-3 shadow-sm dark:border-nvu-line dark:bg-nvu-surface sm:p-4" aria-label="Buscar perfil">
    <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-nvu-line dark:bg-nvu-page">
      <Search size={15} className="shrink-0 text-slate-400" aria-hidden="true" />
      <input type="search" value={term} onChange={event => setTerm(event.target.value)} placeholder="Buscar perfil de motorista ou empresa" aria-label="Buscar perfil de motorista ou empresa"
        className="w-full bg-transparent text-[13px] text-slate-900 outline-none placeholder:text-slate-400 dark:text-white" />
    </label>
    {!searching && <p className="mt-2 px-1 text-[11px] text-slate-500 dark:text-nvu-muted">Digite pelo menos 2 letras. Os perfis também abrem pelo botão "Ver perfil" nas empresas e funcionários abaixo.</p>}
    {searching && result.loading && <p className="mt-2 px-1 text-[11px] text-slate-500" role="status">Buscando…</p>}
    {searching && result.error && <p className="mt-2 px-1 text-[11px] text-red-600" role="alert">Não foi possível buscar agora. Tente de novo.</p>}
    {searching && !result.loading && !result.error && rows.length === 0 && <p className="mt-2 px-1 text-[11px] text-slate-500">Nenhum perfil encontrado.</p>}
    {rows.length > 0 && <ul className="mt-2 space-y-1.5" aria-label="Resultados">
      {rows.map(item => <li key={`${item.kind}:${item.id}`} className="flex items-center gap-2.5 rounded-xl bg-slate-50/80 p-2 dark:bg-nvu-page">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-200 dark:bg-nvu-surface">
          {item.photoURL ? <CachedImage src={item.photoURL} alt="" className="h-full w-full object-cover" /> : item.kind === "company" ? <Building2 size={16} className="text-slate-400" /> : <User size={16} className="text-slate-400" />}
        </span>
        <span className="min-w-0 flex-1"><strong className="block truncate text-[13px] text-slate-900 dark:text-white">{item.name}</strong><small className="block truncate text-[10.5px] text-slate-500 dark:text-nvu-muted">{item.kind === "company" ? "Empresa" : "Motorista"}</small></span>
        <Button type="button" variant="outline" className="h-8 shrink-0 rounded-lg px-3 text-[11px]" onClick={() => onOpen(item.kind, item.id)}>Ver perfil</Button>
      </li>)}
    </ul>}
  </section>;
}
