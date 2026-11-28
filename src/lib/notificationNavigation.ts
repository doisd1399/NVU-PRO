import { inferNotificationTargetProfile } from "./notificationScope";
/**
 * Where a manager lands from a notification. A one-tap join request (the old flow) is answered in the Motoristas tab; a
 * driver's application is answered in Recursos Humanos; work requests and completed operations are in the operations tab.
 */
export function corporateNotificationTab(record: Record<string, any>): "hr" | "drivers" | "operations" | undefined {
  const type = record.type || record.tipo;
  if (type === "RH_APPLICATION") return "hr";
  if (type === "WORK_REQUEST" && String(record.dedupeKey || "").startsWith("JOIN_COMPANY_")) return "drivers";
  if (type === "WORK_REQUEST" || type === "OPERATION_COMPLETED") return "operations";
  return undefined;
}

/** Aviso de mensagem do chat: abre a conversa (empresário ou motorista). */
export function chatNotificationPath(record: Record<string, any>, role: "admin" | "driver"): string | null {
  const type = record.type || record.tipo, threadId = record.metadata?.threadId;
  return type === "CHAT_MESSAGE" && typeof threadId === "string" && /^[A-Za-z0-9_-]{1,400}$/.test(threadId) ? `/${role}/chat/${threadId}` : null;
}

export function notificationDestination(record: Record<string, any>, userId: string) {
  if (!userId || !record || record.userId !== userId) return null;
  const role = inferNotificationTargetProfile(record) === "corporate" ? "admin" : "driver";
  const type = record.type || record.tipo;
  const path = chatNotificationPath(record, role) ?? (role === "admin" ? (String(type).startsWith("PARTNERSHIP_") ? "/admin/parcerias" : "/admin/fleet") : type === "NEW_OPERATION" || type === "JOB_NUDGE" ? "/driver" : type === "VEHICLE_PHOTO_REQUIRED" ? "/driver/profile?current=1" : "/driver/profile");
  const activeTab = chatNotificationPath(record, role) ? undefined : corporateNotificationTab(record);
  return { role, companyId: typeof record.companyId === "string" ? record.companyId : "", path, activeTab } as const;
}
