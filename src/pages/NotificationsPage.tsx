import React from "react";
import { DesktopSteps } from "../components/desktop/DesktopExtras";
import { useNavigate } from "react-router-dom";
import { BellOff } from "lucide-react";
import { useNotificationStore, type AppNotification } from "../context/NotificationsContext";
import { useSessionStore, useOperationalStore } from "../context/AppContext";
import { useCompanyStore } from "../context/CompanyContext";
import { PageHeader } from "../components/partnerships/shared";
import { NotificationList } from "../components/NotificationList";
import { corporateNotificationTab, directNotificationPath } from "../lib/notificationNavigation";
import { resolveSimulatorDisplayLabel } from "../lib/simulatorOptions";
import "../components/partnerships/Partnerships.css";

/** Página de notificações (Empresário e Motorista), no mesmo padrão visual da Central de gestão: título, descrição e empresa. */
export default function NotificationsPage() {
  const navigate = useNavigate();
  const { activeRole } = useSessionStore();
  const { notifications, markNotificationAsRead } = useNotificationStore();
  const { activeCompanyId, companies, allCompanies } = useCompanyStore();
  const { simulators } = useOperationalStore("simulators");
  const company = companies.find(item => item.id === activeCompanyId) || allCompanies.find(item => item.id === activeCompanyId);
  const role: "admin" | "driver" = activeRole === "admin" ? "admin" : "driver";
  const pending = notifications.filter(item => !(item.read ?? item.lida));

  const open = (notification: AppNotification) => {
    const record = notification as unknown as Record<string, any>;
    const chat = directNotificationPath(record, role);
    if (chat) { navigate(chat); return; }
    if (role === "admin") {
      const tab = corporateNotificationTab(record);
      navigate("/admin/fleet", tab ? { state: { activeTab: tab } } : undefined);
      return;
    }
    const type = notification.type ?? notification.tipo;
    navigate(type === "NEW_OPERATION" || type === "JOB_NUDGE" ? "/driver" : type === "VEHICLE_PHOTO_REQUIRED" ? "/driver/profile?current=1" : "/driver/profile");
  };

  return <div className="nvu-central-page nvu-b2p nvu-notifications-page"><div className="nvu-central-stack">
    <PageHeader title="Notificações" description="Avisos e novidades que precisam da sua atenção."
      companyName={String(company?.companyName || company?.fleetName || "")}
      simulator={company ? resolveSimulatorDisplayLabel(company, simulators as any[], allCompanies) : ""} />
    <div className="flex items-center justify-between gap-3 px-1" data-testid="notifications-toolbar">
      <p className="text-[13px] font-semibold text-gray-600 dark:text-nvu-text-soft" role="status">
        {pending.length === 0 ? "Tudo em dia" : `${pending.length} ${pending.length === 1 ? "pendente" : "pendentes"}`}
      </p>
      {pending.length > 1 && (
        <button type="button" className="nvu-notif-clear text-gray-600 dark:text-nvu-text"
          onClick={() => { pending.forEach(item => { void markNotificationAsRead(item.id); }); }}>
          <BellOff size={14} aria-hidden="true" />Limpar todas
        </button>
      )}
    </div>
    <NotificationList notifications={notifications} onRead={markNotificationAsRead} onOpen={open} />
    <DesktopSteps title="O que chega aqui" steps={[
      ["Pessoas", "Inscrições no RH, convites e respostas da equipe."],
      ["Operações", "Trabalhos enviados, viagens e prazos que pedem atenção."],
      ["Frota", "Fotos e dados de veículos que ainda faltam."],
    ]} />
  </div></div>;
}
