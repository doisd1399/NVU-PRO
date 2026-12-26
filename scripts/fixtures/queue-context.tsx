// Presentation fixture only. No Firebase, authentication or remote writes.
import { createContext, useContext, useSyncExternalStore } from "react";
// Frota da apresentação: o Scania já tem tipo; o Volvo é um cadastro antigo, sem tipo.
let fleet: any[] = [
  { id: "v", name: "Scania 113", vehicleCategory: "carreta" },
  { id: "w", name: "Volvo VM 270" },
];
const listeners = new Set<() => void>();
export const AutomaticOperationsContext = createContext<any>(null);
export const useOptionalAutomaticOperations = () =>
  useContext(AutomaticOperationsContext);
export function useAutomaticOperations() {
  return useContext(AutomaticOperationsContext);
}
export const useOperationalStore = () => ({
  jobs: [] as any[],
  users: [] as any[],
  vehicles: useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, () => fleet),
  updateVehicle: async (id: string, patch: Record<string, unknown>) => {
    ((window as any).savedTypes ||= []).push({ id, ...patch });
    fleet = fleet.map((v) => (v.id === id ? { ...v, ...patch } : v));
    listeners.forEach((f) => f());
  },
  startAutomaticOperation: async () => {
    throw new Error("Use fixture onStart");
  },
});
export const useSessionStore = () => ({ currentUser: { id: "fixture-driver" }, activeCompanyId: "fixture-company" });
