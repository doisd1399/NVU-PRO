const w = () => (globalThis as unknown as { __ctx: Record<string, any> }).__ctx;
export const useCompanyStore = () => ({ activeCompanyId: w().companyId, companies: w().companies, allCompanies: w().companies });
