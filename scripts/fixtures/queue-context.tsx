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
  jobs: ((window as any).fixtureJobs || []) as any[],
  users: [] as any[],
  contracts: ((window as any).fixtureContracts || []) as any[],
  trailers: ((window as any).fixtureTrailers || []) as any[],
  simulators: [] as any[],
  sequences: ((window as any).fixtureSequences || []) as any[],
  createSequence: async () => {}, updateSequence: async () => {}, deleteContract: async () => {}, duplicateContract: async () => {}, assignJob: async () => {},
  updateContract: async (id: string, patch: Record<string, unknown>) => { ((window as any).contractUpdates ||= []).push({ id, ...patch }); },
  deleteSequence: async (id: string, options?: object) => { ((window as any).order ||= []).push("delete"); ((window as any).deletedSequences ||= []).push({ id, ...options }); },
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
export const useSessionStore = () => ({ currentUser: { id: "fixture-driver" }, activeCompanyId: (window as any).fixtureCompany || "fixture-company" });
const profile = { id: "demo", nvuTripGoals: { weekly: 12, monthly: 50 } };
let companies: any[] = [];
const members: any[] = [];
export const useCompanyStore = () => ({
  companies: useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, () => companies),
  allCompanyMembers: members, allCompanyMembersReady: true,
  updateCompany: async (id: string, patch: Record<string, unknown>) => {
    if (id !== profile.id) throw new Error("Empresa fora do cenário");
    companies = companies.map(c => c.id === id ? { ...c, ...patch } : c);
    (window as any).savedGoals = patch;
    listeners.forEach(f => f());
  },
});
export function seedDemoCompany(withGoals: boolean) { companies = [withGoals ? profile : { id: "demo" }]; }
// Foto do veículo guardada no servidor: a apresentação usa o desenho 3D.
export const useVehiclePhoto = () => ({ src: "" });
