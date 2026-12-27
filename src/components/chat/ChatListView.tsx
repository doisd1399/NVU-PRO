import React from "react";
import { useRestorableState } from "../../hooks/useRestorableState";
import { useNavigate } from "react-router-dom";
import { Search, User, Building2, MessageCircle } from "lucide-react";
import { PageHeader, Tabs } from "../partnerships/shared";
import { ChatAvatar } from "./ChatAvatar";
import { listTime, previewLine, profilePath, resolveTarget, type ChatTarget, type InboxThread } from "../../lib/chat";
import "../partnerships/Partnerships.css";
import "../../pages/Chat.css";

type Tab = "threads" | "directory";
export type ChatListViewProps = {
  role: "admin" | "driver"; base: "/admin" | "/driver"; uid: string; companyId: string; companyName: string; simulator: string;
  inbox: { ready: boolean; error: boolean; threads: InboxThread[]; unread: number }; people: ChatTarget[]; orgs: ChatTarget[];
  /** Busca no diretório de todos os motoristas e empresas (resultado do servidor para o termo digitado). */
  remote?: { people: ChatTarget[]; companies: ChatTarget[]; loading: boolean; error: boolean }; onSearchChange?: (term: string) => void;
  /** Computador: as conversas ficam sempre à vista e, ao lado, a conversa aberta (`thread`) ou o diretório. */
  desktop?: boolean; thread?: React.ReactNode; threadId?: string;
};

/** Lista de conversas e diretório (sem acesso a stores: recebe os dados). */
export function ChatListView({ role, base, uid, companyId, companyName, simulator, inbox, people, orgs, remote, onSearchChange, desktop, thread: openThread, threadId }: ChatListViewProps) {
  const navigate = useNavigate();
  const [tab, setTab] = useRestorableState<Tab>("tab", "threads"), [search, setSearch] = useRestorableState("search", "");
  React.useEffect(() => { onSearchChange?.(search); }, [search]);
  const activeCompanyId = companyId;
  const term = search.trim().toLowerCase(), matches = (item: ChatTarget) => !term || `${item.name} ${item.subtitle ?? ""}`.toLowerCase().includes(term);
  const openTarget = (target: ChatTarget) => {
    const resolved = resolveTarget({ role, companyId: activeCompanyId || "", userId: uid }, target);
    if (resolved.ok) navigate(`${base}/chat/${resolved.threadId}`, { state: { target } });
  };
  const openProfile = (target: ChatTarget) => { const path = profilePath(role, target); if (path) navigate(path, { state: { returnUrl: `${base}/chat`, returnState: { directory: tab === "directory" } } }); };
  const canMessage = (target: ChatTarget) => resolveTarget({ role, companyId: activeCompanyId || "", userId: uid }, target).ok;
  const row = (target: ChatTarget) => <li key={`${target.kind}-${target.id}`} className="nvu-chat-row">
    <ChatAvatar name={target.name} photoURL={target.photoURL} kind={target.kind} viewerId={uid} assetId={`${target.kind}:${target.id}`} />
    <div className="nvu-chat-row-text"><strong>{target.name}</strong><small>{target.id === activeCompanyId ? "Sua empresa" : target.subtitle}</small></div>
    <div className="nvu-chat-actions-card" role="group" aria-label={`Ações para ${target.name}`}>
      <button type="button" className="nvu-chat-icon-btn" aria-label={`Ver perfil de ${target.name}`} title="Ver perfil" onClick={() => openProfile(target)}><User size={17} /></button>
      {canMessage(target) && <button type="button" className="nvu-chat-icon-btn is-primary" aria-label={`Enviar mensagem para ${target.name}`} title="Enviar mensagem" onClick={() => openTarget(target)}><MessageCircle size={17} /></button>}
    </div></li>;
  const mergeById = (local: ChatTarget[], extra: ChatTarget[] | undefined) => { const seen = new Set(local.map(item => item.id)); return [...local, ...(extra || []).filter(item => !seen.has(item.id))]; };
  const searching = term.length >= 2;
  const shownOrgs = mergeById(orgs.filter(matches), searching ? remote?.companies : undefined), shownPeople = mergeById(people.filter(matches), searching ? remote?.people : undefined);
  const header = <PageHeader title="Chat" description={role === "admin" ? "Converse com seus motoristas e outras empresas." : "Converse com a sua empresa."} companyName={companyName} simulator={simulator} />;
  const threadList = <>
      {!inbox.ready && <p className="nvu-chat-hint" role="status">Carregando conversas…</p>}
      {inbox.ready && inbox.error && inbox.threads.length === 0 && <p className="nvu-chat-hint" role="alert">Não foi possível carregar as conversas agora.</p>}
      {inbox.ready && !inbox.error && inbox.threads.length === 0 && <div className="nvu-chat-empty"><MessageCircle size={28} /><strong>Nenhuma conversa ainda</strong><p>{desktop ? "Escolha um motorista ou uma empresa ao lado para começar." : "Abra o Diretório para iniciar uma conversa."}</p>
        {!desktop && <button type="button" className="nvu-chat-btn" onClick={() => setTab("directory")}>Abrir diretório</button>}</div>}
      <ul className="nvu-chat-list" aria-label="Conversas">{inbox.threads.map(thread => <li key={thread.threadId}>
        <button type="button" className={`nvu-chat-thread-row${thread.unread ? " has-unread" : ""}`} aria-current={thread.threadId === threadId ? "true" : undefined} onClick={() => navigate(`${base}/chat/${thread.threadId}`)}>
          <ChatAvatar name={thread.title} photoURL={thread.photoURL} kind={thread.peer.kind} viewerId={uid} assetId={`${thread.peer.kind}:${thread.peer.id}`} />
          <span className="nvu-chat-row-text"><strong>{thread.title}</strong><small>{thread.subtitle}</small><em>{previewLine(thread, uid)}</em></span>
          <span className="nvu-chat-row-meta"><time>{listTime(thread.lastMessageAtMs)}</time>{thread.unread > 0 && <b aria-label={`${thread.unread} não lida(s)`}>{thread.unread > 9 ? "9+" : thread.unread}</b>}</span>
        </button></li>)}</ul>
    </>;
  const directory = <>
      <label className="nvu-chat-search"><Search size={16} /><input type="search" value={search} placeholder="Buscar por nome" aria-label="Buscar no diretório" onChange={event => setSearch(event.target.value)} /></label>
      {(role === "admin" || searching) && <section className="nvu-chat-section" aria-label="Motoristas"><h2><User size={15} />{searching ? "Motoristas" : "Motoristas da empresa"}<span>{shownPeople.length}</span></h2>
        {shownPeople.length ? <ul className="nvu-chat-list">{shownPeople.map(row)}</ul> : <p className="nvu-chat-hint">{remote?.loading ? "Buscando…" : people.length || searching ? "Nenhum motorista encontrado." : "Nenhum motorista ativo na empresa."}</p>}</section>}
      {!searching && role !== "admin" && <p className="nvu-chat-hint" role="note">Digite pelo menos 2 letras para encontrar qualquer motorista ou empresa.</p>}
      {remote?.error && searching && <p className="nvu-chat-hint" role="alert">Não foi possível buscar agora. Tente de novo.</p>}
      <section className="nvu-chat-section" aria-label="Empresas"><h2><Building2 size={15} />Empresas<span>{shownOrgs.length}</span></h2>
        {shownOrgs.length ? <ul className="nvu-chat-list">{shownOrgs.map(row)}</ul> : <p className="nvu-chat-hint">Nenhuma empresa encontrada.</p>}</section>
    </>;
  if (desktop) return <div className="nvu-central-page nvu-b2p nvu-chat-page"><div className="nvu-central-stack">
    {header}
    <div className="dk-chat">
      <section className="dk-chat-side" aria-label="Conversas"><h2 className="dk-chat-title">Conversas{inbox.unread > 0 && <b>{inbox.unread > 9 ? "9+" : inbox.unread}</b>}</h2><div className="dk-chat-scroll">{threadList}</div></section>
      <section className="dk-chat-main">{openThread || <><h2 className="dk-chat-title">Diretório</h2><div className="dk-chat-directory">{directory}</div></>}</section>
    </div>
  </div></div>;
  return <div className="nvu-central-page nvu-b2p nvu-chat-page"><div className="nvu-central-stack">
    {header}
    <Tabs<Tab> label="Chat" value={tab} onChange={setTab} items={[{ id: "threads", label: "Conversas", count: inbox.unread, warn: true }, { id: "directory", label: "Diretório" }]} />
    {tab === "threads" ? threadList : directory}
  </div></div>;
}
