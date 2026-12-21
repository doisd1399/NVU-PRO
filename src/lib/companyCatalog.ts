/** Pure rules of the public company catalog shown to drivers (screen "Empresas"). */
type CompanyLike = Record<string, any>;

const NOT_LISTED_STATUS = new Set(["deleted", "archived", "disabled", "blocked", "pending", "rejected", "suspended", "inactive"]);
const ACTIVE_STATUS = new Set(["active", "approved", "ativo"]);
const DELETED_STATUS = new Set(["deleted", "excluida", "excluido", "removed", "removida", "removido"]);

/**
 * "Empresas ativas" of the Painel Sênior: an explicit active/approved status (absent means active) and no deletion mark.
 * The Senior count, the driver enrollment list and the other company lists share this one rule.
 */
export function isActiveCompanyRecord(company: CompanyLike | null | undefined): boolean {
  if (!company) return false;
  const status = String(company.status || company.situacao || company.state || "active").trim().toLowerCase();
  const deleted = company.deleted === true || company.softDeleted === true || company.isDeleted === true ||
    company.excluida === true || company.excluido === true || DELETED_STATUS.has(status);
  return ACTIVE_STATUS.has(status) && !deleted;
}

/** A company that is deleted, archived, suspended, not yet approved or inactive is never offered to candidates. */
export function isCompanyListable(company: CompanyLike | null | undefined): boolean {
  if (!isActiveCompanyRecord(company)) return false;
  if (company!.active === false || company!.isActive === false) return false;
  return !NOT_LISTED_STATUS.has(String(company!.status || "active").trim().toLowerCase());
}

/** The public company profile may carry the logo in any of these fields (see PUBLIC_COMPANY_FIELDS on the server). */
export function resolveCompanyLogo(company: CompanyLike | null | undefined): string {
  for (const key of ["logoUrl", "logoURL", "companyLogoURL", "companyLogoUrl", "logo"]) {
    const value = typeof company?.[key] === "string" ? company[key].trim() : "";
    if (/^(https:\/\/|data:image\/)/i.test(value)) return value;
  }
  return "";
}

/** Same default as the public application page: recruiting is open unless the company switched it off. */
export function isRecruitmentOpen(company: CompanyLike | null | undefined): boolean {
  return company?.recruitmentSettings?.isActive !== false;
}

/** Cards show the company by its first two words ("Cooper log Transporte Ltda" -> "Cooper log"); the full name stays in the title. */
export function shortCompanyName(name: unknown): string {
  const words = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  return words.slice(0, 2).join(" ");
}

export type CompanyApplyState = "member" | "applied" | "closed" | "open";

/** Short texts of the card button: they must fit one line of a 100 px button, so no sentence is used here. */
export const APPLY_STATE_LABEL: Record<CompanyApplyState, string> = {
  member: "Já participa",
  applied: "Enviado",
  closed: "Fechado",
  open: "Enviar",
};

/** What the card of a company offers to this driver. A link and a pending application win over the open/closed flag. */
export function companyApplyState(company: CompanyLike, memberCompanyIds: ReadonlySet<string>, appliedCompanyIds: ReadonlySet<string>): CompanyApplyState {
  if (memberCompanyIds.has(company.id)) return "member";
  if (appliedCompanyIds.has(company.id)) return "applied";
  return isRecruitmentOpen(company) ? "open" : "closed";
}

/** Dates of applications arrive as Firestore Timestamps, ISO strings, epoch numbers or {seconds}. Returns null when unreadable. */
export function toApplicationDate(value: unknown): Date | null {
  if (value == null || value === "") return null;
  let date: Date | null = null;
  if (value instanceof Date) date = value;
  else if (typeof value === "string" || typeof value === "number") date = new Date(value);
  else if (typeof value === "object") {
    const row = value as { toDate?: () => Date; seconds?: number; _seconds?: number };
    if (typeof row.toDate === "function") { try { date = row.toDate(); } catch { date = null; } }
    else if (typeof row.seconds === "number") date = new Date(row.seconds * 1000);
    else if (typeof row._seconds === "number") date = new Date(row._seconds * 1000);
  }
  return date && Number.isFinite(date.getTime()) ? date : null;
}

/** A pending driver application of this company blocks a new one; applications to other companies never do. */
export function hasPendingApplicationForCompany(rows: Array<Record<string, any>>, companyId: string): boolean {
  return rows.some(row => String(row.type || row.registrationType || "driver_application") !== "company_registration" &&
    row.companyId === companyId && row.status === "pending" && row.isCurrent !== false);
}
