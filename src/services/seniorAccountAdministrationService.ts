import { httpsCallable } from "../lib/regionalCallable";
import { functions } from "../lib/firebase";

async function callSenior<T extends Record<string, unknown>>(name: string, payload: T) {
  const callable = httpsCallable(functions, name);
  const response = await callable(payload);
  if ((response.data as any)?.pending) throw Object.assign(new Error("Ação salva e em processamento. O servidor retomará automaticamente as etapas pendentes."), { code: "ADMIN_ACTION_PENDING", actionId: (response.data as any).actionId });
  if (!(response.data as any)?.success) throw new Error("O servidor não confirmou a operação.");
  return response.data as any;
}

export const removeDriverFromFleetSenior = (targetUserId: string, companyId: string, reason: string) =>
  callSenior("removeDriverFromFleetSenior", { targetUserId, companyId, reason });

export const suspendSeniorAccount = (targetUserId: string, reason: string, expiresAt: string | undefined, companyId: string) =>
  callSenior("suspendSeniorAccount", { targetUserId, reason, companyId, ...(expiresAt ? { expiresAt } : {}) });

export const reactivateSeniorAccount = (targetUserId: string, companyId: string) =>
  callSenior("reactivateSeniorAccount", { targetUserId, companyId });

export const recoverSeniorBlockedAccount = (targetUserId: string, reason: string, confirmation: boolean, restoreDeleted = false) =>
  callSenior("recoverSeniorBlockedAccount", { targetUserId, reason, confirmation, ...(restoreDeleted ? { restoreDeleted: true } : {}) });

export const deleteSeniorProfile = (targetUserId: string, reason: string, confirmation: boolean, companyId: string) =>
  callSenior("deleteSeniorProfile", { targetUserId, reason, confirmation, companyId });

export const reverseSeniorSuspension = (targetUserId: string, companyId: string, originalActionId?: string) =>
  callSenior("reverseSeniorSuspension", { targetUserId, companyId, ...(originalActionId ? { originalActionId } : {}) });

export const endSeniorOperationalSuspension = (targetUserId: string, companyId: string) =>
  callSenior("endSeniorOperationalSuspension", { targetUserId, companyId });

export async function listSeniorSuspendedMembers() {
  const callable = httpsCallable(functions, "listSeniorSuspendedMembers");
  try {
    const response = await callable({});
    const data = response.data as any;
    if (!data?.success) throw new Error("O servidor não confirmou a consulta de suspensos.");
    return Array.isArray(data.members) ? data.members : [];
  } catch (error: any) {
    const code = String(error?.code || "").trim();
    const message = String(error?.message || "Não foi possível consultar os membros suspensos no servidor.").trim();
    throw new Error(code ? `${message} [${code}]` : message);
  }
}

export const deleteCompanyCanonical = (companyId: string) => callSenior("deleteCompanyCanonical", { companyId });

export const SENIOR_TRIP_REMOVAL_CONFIRMATION = "REMOVER TODAS AS VIAGENS";

export interface SeniorTripRemovalPreview {
  activeTrips: number;
  exceedsCallLimit: boolean;
  byCompany: { companyId: string; count: number }[];
}

/** Somente leitura: quantas viagens ativas do membro seriam removidas. */
export async function previewSeniorMemberTripRemoval(targetUserId: string, companyId?: string): Promise<SeniorTripRemovalPreview> {
  const data = await callSenior("previewSeniorMemberTripRemoval", { targetUserId, ...(companyId ? { companyId } : {}) });
  return {
    activeTrips: Number(data.activeTrips) || 0,
    exceedsCallLimit: data.exceedsCallLimit === true,
    byCompany: Array.isArray(data.byCompany) ? data.byCompany : [],
  };
}

/** Exclusão lógica (recuperável) de todas as viagens ativas do membro; só confirma com a quantidade da prévia. */
export const removeAllMemberTripsSenior = (targetUserId: string, reason: string, expectedCount: number, confirmation: string, companyId?: string) =>
  callSenior("removeAllMemberTripsSenior", { targetUserId, reason, expectedCount, confirmation, ...(companyId ? { companyId } : {}) });

export const restoreSeniorMemberAccess = (auditId: string, reason: string, confirmation: boolean) =>
  callSenior("restoreSeniorMemberAccess", { auditId, reason, confirmation });

export const SENIOR_TRIP_RESTORE_CONFIRMATION = "RECUPERAR VIAGENS";
export const listSeniorTripRemovalAudits = (includeCompleted = false) => callSenior("listSeniorTripRemovalAudits", { includeCompleted });
export const previewSeniorTripRestore = (auditId: string) => callSenior("previewSeniorTripRestore", { auditId });
export const restoreSeniorMemberTrips = (auditId: string, tripIds: string[], reason: string, confirmation: string) =>
  callSenior("restoreSeniorMemberTrips", { auditId, tripIds, reason, confirmation });
