export { canManageCompanyProfile } from "../../lib/companyProfileDescription";

/** Estado de navegação que as telas enviam ao abrir um perfil: para onde voltar e (opcional) a empresa de contexto. */
export type ProfileViewState = { returnUrl?: string; returnState?: unknown; companyId?: string };
