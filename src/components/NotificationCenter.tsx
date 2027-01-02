import React from "react";
import "../layouts/DriverStar.css";
import { Bell } from "lucide-react";
import { useNavigate } from "react-router-dom";
import type { AppNotification } from "../context/NotificationsContext";

interface NotificationCenterProps {
  notifications: AppNotification[];
  /** Página dedicada das notificações (a campainha abre a página, não uma janela sobre a tela). */
  pagePath: string;
  intelligencePath?: string;
  buttonClassName?: string;
}

/** Campainha com o contador de pendentes; toca para abrir a página de notificações. */
export function NotificationCenter({ notifications, pagePath, intelligencePath, buttonClassName }: NotificationCenterProps) {
  const navigate = useNavigate();
  const unread = React.useMemo(() => notifications.filter((n) => !(n.read ?? n.lida)).length, [notifications]);
  return (
    <>
    {intelligencePath && <button type="button" className="nvu-driver-star" aria-label="Abrir NVU Intelligence"
      onClick={() => navigate(intelligencePath)}>
      <span aria-hidden="true" />
    </button>}
    <div className="relative nvu-notification-control">
      <button
        type="button"
        onClick={() => {
          if (typeof window !== "undefined") window.dispatchEvent(new Event("nvu-notifications-demand"));
          navigate(pagePath);
        }}
        aria-label="Abrir notificações"
        className={`nvu-notification-trigger ${buttonClassName ?? "relative p-2 rounded-lg transition-colors"}`}
      >
        <Bell size={20} />
        {unread > 0 && (
          <span className="nvu-notification-count absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center border-2 border-white dark:border-nvu-page">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>
    </div>
    </>
  );
}
