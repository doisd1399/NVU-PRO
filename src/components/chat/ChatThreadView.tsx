import React, { useEffect, useMemo, useRef, useState } from "react";
import { CURRENT_WORK_PATH } from "../../lib/driverWork";
import { useLocation, useNavigate } from "react-router-dom";
import { handleSafeRouteBack } from "../../lib/safeBackNavigation";
import { prefetchPublicProfile } from "../../hooks/usePublicProfile";
import { ExternalLink, Send, User } from "lucide-react";
import { BackLink } from "../partnerships/shared";
import { ChatAvatar } from "./ChatAvatar";
import { chatService as defaultService } from "../../services/chatService";
import { warmCallableOnIntent } from "../../lib/warmCallables";
import { CHAT_MAX_TEXT, clockOf, profilePath, resolveTarget, withDaySeparators, type ChatMessage, type ChatTarget, type InboxThread } from "../../lib/chat";

export type ChatServicePort = Pick<typeof defaultService, "subscribeMessages" | "markRead" | "send">;
type Outgoing = { id: string; threadId: string; text: string; status: "sending" | "sent" | "failed"; error: string; at: number };
let outgoingSerial = 0;
type Props = { service?: ChatServicePort; threadId: string; base: "/admin" | "/driver"; role: "admin" | "driver"; uid: string; companyId: string; inboxThreads: InboxThread[]; inboxReady: boolean; target: ChatTarget | null };

/** Uma conversa: mensagens em ordem, mensagens sobre trabalho com atalho, caixa de envio e contador de não lidas zerado ao abrir. */
export function ChatThreadView({ service = defaultService, threadId, base, role, uid, companyId, inboxThreads, inboxReady, target }: Props) {
  const chatService = service;
  const navigate = useNavigate();
  const routeState = (useLocation().state ?? {}) as { returnUrl?: string; returnState?: Record<string, unknown> };
  const returnUrl = typeof routeState.returnUrl === "string" && routeState.returnUrl.startsWith("/") ? routeState.returnUrl : "";
  const thread = inboxThreads.find(item => item.threadId === threadId) ?? null;
  const [messages, setMessages] = useState<ChatMessage[]>([]), [loaded, setLoaded] = useState(false), [loadError, setLoadError] = useState(false);
  const [text, setText] = useState(""), [error, setError] = useState("");
  // Mensagens que você acabou de enviar: aparecem na hora ("Enviando…"), somem quando a conversa as mostra e voltam com "Tentar de novo" se falharem.
  const [allOutbox, setOutbox] = useState<Outgoing[]>([]);
  // Só as mensagens desta conversa (trocar de conversa não mistura as pendentes de outra).
  const outbox = useMemo(() => allOutbox.filter(row => row.threadId === threadId), [allOutbox, threadId]);
  const endRef = useRef<HTMLDivElement>(null);
  const hasThread = Boolean(thread);

  // Conversa nova (veio do diretório): quem e como enviar vêm do alvo escolhido, com a mesma regra do servidor.
  const resolved = useMemo(() => target ? resolveTarget({ role, companyId, userId: uid }, target) : null, [target, role, companyId, uid]);
  const send = useMemo(() => {
    if (thread) {
      if (thread.kind === "company_company") return { kind: "company_company" as const, companyId: thread.companyId, otherCompanyId: thread.peer.id };
      if (thread.kind === "driver_driver") return { kind: "driver_driver" as const, targetUserId: thread.peer.id };
      return thread.peer.kind === "driver" ? { kind: "company_driver" as const, companyId: thread.companyId, driverId: thread.peer.id } : { kind: "company_driver" as const, companyId: thread.companyId };
    }
    return resolved && resolved.ok ? resolved.send : null;
  }, [thread, resolved, role]);
  const title = thread?.title ?? target?.name ?? "Conversa", subtitle = thread?.subtitle ?? target?.subtitle ?? "", photo = thread?.photoURL ?? target?.photoURL ?? "";
  const peer = thread?.peer ?? (target ? { kind: target.kind, id: target.id } : null);

  // O perfil de quem está do outro lado abre já preenchido ao tocar em "Ver perfil".
  useEffect(() => { if (peer?.id) void prefetchPublicProfile(peer.kind === "company" ? "company" : "user", peer.id); }, [peer?.kind, peer?.id]);
  useEffect(() => {
    if (!hasThread) { setMessages([]); setLoaded(false); return; }
    setLoadError(false);
    return chatService.subscribeMessages(threadId, rows => { setMessages(rows); setLoaded(true); }, () => { setLoadError(true); setLoaded(true); });
  }, [threadId, hasThread]);
  useEffect(() => { if (thread && thread.unread > 0) void chatService.markRead(threadId); }, [threadId, thread?.unread]);
  const items = useMemo(() => withDaySeparators(messages), [messages]);
  useEffect(() => { endRef.current?.scrollIntoView?.({ block: "end" }); }, [items.length, outbox.length]);

  // A função de envio acorda quando a conversa abre, antes do primeiro toque em "Enviar".
  useEffect(() => { warmCallableOnIntent("sendChatMessage"); }, []);
  // Mensagem enviada que a conversa já mostra deixa de aparecer duas vezes (a confirmação do servidor pode chegar antes ou depois da própria mensagem).
  const matched = useMemo(() => {
    const taken = new Set<string>(), ids = new Set<string>();
    for (const row of outbox) {
      if (row.status === "failed") continue;
      const match = messages.find(m => m.senderId === uid && m.text === row.text && m.createdAtMs >= row.at - 120_000 && !taken.has(m.id));
      if (match) { taken.add(match.id); ids.add(row.id); }
    }
    return ids;
  }, [outbox, messages, uid]);
  useEffect(() => { if (matched.size) setOutbox(rows => rows.filter(row => !matched.has(row.id))); }, [matched]);
  useEffect(() => {
    const sent = outbox.filter(row => row.status === "sent");
    if (!sent.length) return;
    const timer = setTimeout(() => setOutbox(rows => rows.filter(row => row.status !== "sent")), 30000);
    return () => clearTimeout(timer);
  }, [outbox]);
  const dispatch = async (item: Outgoing) => {
    if (!send) return;
    const result = await chatService.send({ ...send, text: item.text });
    setOutbox(rows => rows.map(row => row.id === item.id ? (result.ok ? { ...row, status: "sent" as const } : { ...row, status: "failed" as const, error: result.message }) : row));
  };
  const submit = () => {
    const body = text.trim();
    if (!body || !send) return;
    const item: Outgoing = { id: `out-${++outgoingSerial}`, threadId, text: body, status: "sending", error: "", at: Date.now() };
    setText(""); setError("");
    setOutbox(rows => [...rows, item]);
    void dispatch(item);
  };
  const retry = (item: Outgoing) => {
    const fresh: Outgoing = { ...item, status: "sending", error: "", at: Date.now() };
    setOutbox(rows => rows.map(row => row.id === item.id ? fresh : row));
    void dispatch(fresh);
  };
  const discard = (item: Outgoing) => setOutbox(rows => rows.filter(row => row.id !== item.id));
  const openProfile = () => { const path = peer ? profilePath(role, peer) : null; if (path) navigate(path, { state: { returnUrl: `${base}/chat/${threadId}` } }); };
  const openWork = (message: ChatMessage) => role === "driver" ? navigate(CURRENT_WORK_PATH) : navigate("/admin/trabalhos-ativos", { state: { filterIds: [message.jobId] } });
  const unavailable = inboxReady && !thread && !send;
  return <div className="nvu-central-page nvu-b2p nvu-chat-page nvu-chat-thread-page"><div className="nvu-central-stack">
    {/* "Conversas" abre sempre a lista e ocupa o lugar da conversa: o voltar do aparelho, depois, não reabre a conversa. */}
    <BackLink route label={returnUrl ? "Voltar" : "Conversas"} onClick={() => returnUrl ? handleSafeRouteBack(navigate as any, returnUrl, routeState.returnState) : navigate(`${base}/chat`, { replace: true })} />
    <header className="nvu-chat-thread-head">
      <ChatAvatar name={title} photoURL={photo} kind={peer?.kind ?? "company"} size={46} viewerId={uid} assetId={peer ? `${peer.kind}:${peer.id}` : undefined} />
      <div className="nvu-chat-row-text"><strong>{title}</strong><small>{subtitle}</small></div>
      {peer && <button type="button" className="nvu-chat-icon-btn" aria-label={`Ver perfil de ${title}`} title="Ver perfil" onClick={openProfile}><User size={17} /></button>}
    </header>
    <div className="nvu-chat-messages" role="log" aria-label="Mensagens" aria-live="polite">
      {hasThread && !loaded && <p className="nvu-chat-hint" role="status">Carregando mensagens…</p>}
      {loadError && <p className="nvu-chat-hint" role="alert">Não foi possível carregar as mensagens agora.</p>}
      {unavailable && <p className="nvu-chat-hint" role="alert">Esta conversa não está disponível para você.</p>}
      {!hasThread && send && <p className="nvu-chat-hint">Nenhuma mensagem ainda. Escreva abaixo para começar a conversa com {title}.</p>}
      {items.map(item => item.type === "day" ? <div key={item.key} className="nvu-chat-day"><span>{item.label}</span></div> : (() => {
        const m = item.message, mine = m.senderId === uid;
        return <div key={item.key} className={`nvu-chat-bubble${mine ? " is-mine" : ""}`}>
          {!mine && <small className="nvu-chat-sender">{m.senderName}</small>}
          {m.kind === "work" && m.jobId && <button type="button" className="nvu-chat-work" onClick={() => openWork(m)}><ExternalLink size={12} />Trabalho: {m.workName}</button>}
          <p>{m.text}</p><time>{clockOf(m.createdAtMs)}</time></div>; })())}
      {outbox.filter(item => !matched.has(item.id)).map(item => <div key={item.id} className={`nvu-chat-bubble is-mine is-outgoing is-${item.status}`} data-status={item.status}>
        <p>{item.text}</p>
        {item.status === "failed"
          ? <span className="nvu-chat-outgoing-fail" role="alert">{item.error || "Não enviada."} <button type="button" className="nvu-chat-link" onClick={() => retry(item)}>Tentar de novo</button> · <button type="button" className="nvu-chat-link" onClick={() => discard(item)}>Descartar</button></span>
          : <time>{item.status === "sending" ? "Enviando…" : "Enviada"}</time>}</div>)}
      <div ref={endRef} />
    </div>
    {send && <form className="nvu-chat-composer" onSubmit={event => { event.preventDefault(); void submit(); }}>
      <textarea value={text} rows={2} maxLength={CHAT_MAX_TEXT} placeholder="Escreva uma mensagem" aria-label="Mensagem" onChange={event => setText(event.target.value)}
        onKeyDown={event => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void submit(); } }} />
      <button type="submit" className="nvu-chat-btn" disabled={!text.trim()} aria-label="Enviar mensagem"><Send size={16} />Enviar</button>
    </form>}
    {error && <p className="nvu-chat-error" role="alert">{error}</p>}
  </div></div>;
}
