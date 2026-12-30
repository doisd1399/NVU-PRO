import { NvuStar } from "./common/NvuStar";
import React from "react";
import { useNavigate } from "react-router-dom";
import { MessageCircle } from "lucide-react";
import { auth } from "../lib/firebase";
import { useChatInbox } from "../hooks/useChatInbox";
import { useSyncExternalStore } from "react";
import { assistantRuntime } from "../lib/assistant/runtime";
import "./MenuShortcuts.css";

/** Atalhos do menu: NVU Intelligence e Chat (cada um leva à sua página; configurações e conversas ficam lá). */
export function MenuShortcuts({
  base,
  onNavigate,
}: {
  base: "/admin" | "/driver";
  onNavigate: () => void;
}) {
  const navigate = useNavigate();
  const runtime = useSyncExternalStore(
    assistantRuntime.subscribe,
    assistantRuntime.getSnapshot,
    assistantRuntime.getSnapshot,
  );
  const chat = useChatInbox(auth.currentUser?.uid, true, {
    role: base === "/admin" ? "admin" : "driver",
    companyId: "",
  });
  const attention = runtime.active
    ? (assistantRuntime.situation()?.cards.filter((card) => card.severity >= 2)
        .length ?? 0)
    : 0;
  const go = (path: string) => {
    onNavigate();
    navigate(path);
  };
  return (
    <div
      className="nvu-menu-shortcuts"
      role="group"
      aria-label="Assistente e chat"
    >
      <button
        type="button"
        className="nvu-menu-shortcut is-star"
        onClick={() => go(`${base}/assistente`)}
      >
        <span className="nvu-menu-shortcut-icon is-star">
          <NvuStar />
        </span>
        <span className="nvu-menu-shortcut-text">
          {base === "/admin" ? (
            <>
              <strong>NVU Intelligence</strong>
              <small>Plano logístico</small>
            </>
          ) : (
            <>
              <strong>NVU Intelligence</strong>
              <small>
                Sua operação
                {attention > 0 ? ` · ${attention} para ver` : ""}
              </small>
            </>
          )}
        </span>
        {attention > 0 && (
          <b
            className="nvu-menu-badge"
            aria-label={`${attention} ponto(s) de atenção`}
          >
            {attention > 9 ? "9+" : attention}
          </b>
        )}
      </button>
      <button
        type="button"
        className="nvu-menu-shortcut"
        onClick={() => go(`${base}/chat`)}
      >
        <span className="nvu-menu-shortcut-icon">
          <MessageCircle size={17} />
        </span>
        <span className="nvu-menu-shortcut-text">
          <strong>Chat</strong>
          <small>
            {chat.unread > 0
              ? `${chat.unread} mensagem(ns) nova(s)`
              : "Conversas e diretório"}
          </small>
        </span>
        {chat.unread > 0 && (
          <b
            className="nvu-menu-badge"
            aria-label={`${chat.unread} não lida(s)`}
          >
            {chat.unread > 9 ? "9+" : chat.unread}
          </b>
        )}
      </button>
    </div>
  );
}
