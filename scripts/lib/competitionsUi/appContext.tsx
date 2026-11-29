/** Contexto simulado do app (só para a captura das telas reais de Competições). */
const w = () => (globalThis as unknown as { __ctx: Record<string, any> }).__ctx;
export const useSessionStore = () => ({ currentUser: w().user, activeRole: w().role });
export const useOperationalStore = () => ({ simulators: w().simulators, vehicles: w().vehicles, jobs: [], users: [] });
