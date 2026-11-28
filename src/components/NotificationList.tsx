import React from "react";
import {
  BriefcaseBusiness,
  CheckCircle2,
  Clock3,
  Inbox,
  UserRoundPlus,
  ShieldAlert,
  X,
} from "lucide-react";
import type { AppNotification } from "../context/NotificationsContext";
import { notificationTimestampMs } from "../lib/notificationScope";
import "./NotificationList.css";

type NotificationGroup = {
  id: string;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  types: string[];
};

const GROUPS: NotificationGroup[] = [
  {
    id: "work",
    label: "Solicitações de trabalho",
    icon: BriefcaseBusiness,
    types: ["WORK_REQUEST"],
  },
  {
    id: "completed",
    label: "Operações finalizadas",
    icon: CheckCircle2,
    types: ["OPERATION_COMPLETED"],
  },
  {
    id: "recruitment",
    label: "Inscrições do RH",
    icon: UserRoundPlus,
    types: ["RH_APPLICATION"],
  },
  {
    id: "moderation",
    label: "Moderação operacional",
    icon: ShieldAlert,
    types: ["TRIP_DELETED", "DRIVER_SUSPENDED"],
  },
  {
    id: "other",
    label: "Outras notificações",
    icon: Inbox,
    types: [],
  },
];

export function notificationType(notification: AppNotification) {
  return notification.type ?? notification.tipo ?? "SYSTEM";
}

/** Passa de 72 px para o lado: a notificação sai (some da lista, como "lida"). */
const SWIPE_DISMISS_PX = 72;

/** Cartão que sai deslizando para qualquer lado e tem o botão X para remover; o toque abre a notificação. */
function SwipeableNotification({ onDismiss, children, dismissLabel }: { onDismiss: () => void; children: React.ReactNode; dismissLabel: string }) {
  const [dx, setDx] = React.useState(0);
  const [leaving, setLeaving] = React.useState(false);
  const start = React.useRef<{ x: number; y: number; id: number; horizontal: boolean | null } | null>(null);
  const moved = React.useRef(false);
  const finish = (direction: number) => {
    setLeaving(true);
    setDx(direction * 480);
    window.setTimeout(onDismiss, 180);
  };
  return (
    <div
      className="relative"
      data-testid="notification-swipe"
      style={{ transform: `translateX(${dx}px)`, opacity: leaving ? 0 : 1 - Math.min(Math.abs(dx) / 260, 0.6), transition: start.current ? "none" : "transform .18s ease, opacity .18s ease", touchAction: "pan-y" }}
      onPointerDown={(event) => {
        if ((event.target as HTMLElement).closest("[data-notification-dismiss]")) return;
        start.current = { x: event.clientX, y: event.clientY, id: event.pointerId, horizontal: null };
        moved.current = false;
      }}
      onPointerMove={(event) => {
        const s = start.current;
        if (!s || s.id !== event.pointerId) return;
        const deltaX = event.clientX - s.x, deltaY = event.clientY - s.y;
        if (s.horizontal === null && Math.hypot(deltaX, deltaY) > 8) s.horizontal = Math.abs(deltaX) > Math.abs(deltaY);
        if (s.horizontal) { moved.current = true; setDx(deltaX); try { (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId); } catch { /* sem captura: segue pelo cartão */ } }
      }}
      onPointerUp={(event) => {
        const s = start.current; start.current = null;
        if (!s || s.id !== event.pointerId || !s.horizontal) { setDx(0); return; }
        if (Math.abs(dx) >= SWIPE_DISMISS_PX) finish(dx > 0 ? 1 : -1); else setDx(0);
      }}
      onPointerCancel={() => { start.current = null; setDx(0); }}
      onClickCapture={(event) => { if (moved.current) { event.preventDefault(); event.stopPropagation(); moved.current = false; } }}
    >
      {children}
      <button
        type="button"
        data-notification-dismiss
        aria-label={dismissLabel}
        title="Remover"
        className="nvu-notif-dismiss text-gray-400 transition hover:bg-black/5 hover:text-gray-700 dark:text-nvu-muted dark:hover:bg-white/10 dark:hover:text-white"
        onClick={(event) => { event.stopPropagation(); finish(1); }}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

function formatNotificationDate(notification: AppNotification) {
  const timestamp = notificationTimestampMs(notification);
  if (!timestamp) return "Agora";

  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(timestamp));
}


/** Lista de notificações pendentes, agrupadas por assunto; cada cartão sai deslizando ou pelo X (some da lista, como "lida"). */
export function NotificationList({ notifications, onRead, onOpen }: { notifications: AppNotification[]; onRead: (id: string) => Promise<void> | void; onOpen: (notification: AppNotification) => void }) {
  const unread = React.useMemo(
    () => notifications.filter((n) => !(n.read ?? n.lida)).sort((a, b) => notificationTimestampMs(b) - notificationTimestampMs(a)),
    [notifications],
  );
  const grouped = React.useMemo(() => {
    const knownTypes = new Set(GROUPS.flatMap((group) => group.types));
    return GROUPS.map((group) => ({
      ...group,
      items: unread.filter((n) => {
        const type = notificationType(n);
        return group.id === "other" ? !knownTypes.has(type) : group.types.includes(type);
      }),
    })).filter((group) => group.items.length > 0);
  }, [unread]);
  if (!grouped.length) {
    return (
      <div className="rounded-2xl border border-gray-200/80 bg-white/60 py-14 text-center dark:border-white/10 dark:bg-white/[0.03]" data-testid="notifications-empty">
        <Inbox size={28} className="mx-auto text-gray-300 dark:text-zinc-600" />
        <p className="mt-3 text-sm font-semibold text-gray-600 dark:text-nvu-text">Nenhuma notificação pendente.</p>
        <p className="mt-1 text-xs text-gray-400 dark:text-nvu-muted">Quando algo precisar da sua atenção, aparece aqui.</p>
      </div>
    );
  }
  return (
    <div className="space-y-5" data-testid="notification-list">
      {grouped.map((group) => {
        const GroupIcon = group.icon;
        return (
          <section key={group.id} className="overflow-hidden rounded-2xl border border-gray-200/80 bg-white/70 dark:border-white/10 dark:bg-white/[0.03]" aria-label={group.label}>
            <div className="nvu-notif-group-head">
              <GroupIcon data-nvu-notification-card-icon size={15} className="nvu-notification-card-icon text-slate-700 dark:text-nvu-text" />
              <h2 className="text-[11px] font-bold uppercase tracking-wide text-gray-500 dark:text-nvu-muted">{group.label}</h2>
              <span className="ml-auto rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-bold text-gray-500 dark:bg-white/10 dark:text-nvu-muted">{group.items.length}</span>
            </div>
            <div>
              {group.items.map((notification) => (
                <div key={`${notification.sourceCollection ?? "notifications"}:${notification.id}`} className="nvu-notif-item">
                <SwipeableNotification
                  dismissLabel={`Remover notificação: ${notification.title ?? notification.titulo ?? ""}`}
                  onDismiss={() => { void onRead(notification.id); }}
                >
                  <button
                    type="button"
                    className="nvu-notif-row"
                    onClick={() => { void onRead(notification.id); onOpen(notification); }}
                  >
                    <div className="nvu-notif-row-body">
                      <div className="nvu-notif-row-text">
                        <p className="text-[14px] font-bold leading-5 text-gray-950 dark:text-white">{notification.title ?? notification.titulo}</p>
                        <p className="mt-1 text-[13px] leading-5 text-gray-600 dark:text-nvu-text-soft">{notification.message ?? notification.mensagem}</p>
                        <div className="mt-2.5 flex items-center gap-1.5 text-[11px] font-medium text-gray-400 dark:text-nvu-muted">
                          <Clock3 size={12} />
                          <span>{formatNotificationDate(notification)}</span>
                        </div>
                      </div>
                    </div>
                  </button>
                </SwipeableNotification>
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
