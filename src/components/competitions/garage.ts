import { useCallback, useEffect, useMemo, useState } from "react";
import { onAuthTeardown } from "../../lib/authLifecycle";
import { useOperationalStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { competitionService, type CompetitiveProfile } from "../../services/competitionService";
import { VEHICLE_CATEGORY_LABEL, type VehicleCategory } from "../../lib/competitions";
import { resolveVehiclePhotoSimulatorId } from "../../lib/vehiclePhotoIdentity";
import type { FleetVehicle } from "./VehiclePicker";

/** Veículo da Garagem (favorito competitivo): a categoria define em quais desafios ele entra. */
export type GarageVehicle = FleetVehicle & { /** "" = a pessoa ainda não escolheu a categoria na Garagem */ category: VehicleCategory | ""; simulatorId: string; companyId: string };

type Favorite = Extract<CompetitiveProfile["favorites"][number], { available: true }>;
type State = { status: "loading" | "ready" | "error"; favorites: Favorite[] };

/**
 * Garagem lida uma vez e REUTILIZADA entre as telas (criar desafio, salas, convite): ao voltar a uma tela a lista aparece na hora, com as fotos,
 * e é conferida de novo em segundo plano. Sai da memória ao trocar de pessoa. `reload` (depois de editar a Garagem) refaz a leitura sem apagar a lista.
 */
const cache = new Map<string, { at: number; favorites: Favorite[] }>();
const FRESH_MS = 20_000;
/**
 * Cópia da Garagem no aparelho (por pessoa): ao abrir o app de novo a lista aparece na hora, sem "Nenhum veículo" enquanto o servidor responde.
 * Vale só como ponto de partida: é sempre conferida de novo (entra com `at: 0`, nunca "fresca").
 */
const STORE_PREFIX = "nvu-garage:v1:";
function readStored(uid: string): Favorite[] | null {
  try { const raw = window.localStorage.getItem(STORE_PREFIX + uid); const list = raw ? JSON.parse(raw) : null; return Array.isArray(list) ? list.filter((f: Favorite) => f && typeof f.vehicleId === "string" && f.available) : null; }
  catch { return null; }
}
function store(uid: string, favorites: Favorite[]): void {
  cache.set(uid, { at: Date.now(), favorites });
  try { window.localStorage.setItem(STORE_PREFIX + uid, JSON.stringify(favorites)); } catch { /* armazenamento indisponível: fica só na memória */ }
}
function cached(uid: string): { at: number; favorites: Favorite[] } | undefined {
  const hit = cache.get(uid); if (hit) return hit;
  const stored = readStored(uid); if (!stored) return undefined;
  const entry = { at: 0, favorites: stored }; cache.set(uid, entry); return entry;
}
const fromProfile = (profile: CompetitiveProfile | null | undefined): Favorite[] => (Array.isArray(profile?.favorites) ? profile!.favorites : []).filter((f): f is Favorite => Boolean(f.available));
/** Esquece a Garagem (memória e aparelho): depois de editar a Garagem ou ao sair da conta. */
export const forgetGarage = (): void => {
  cache.clear();
  try { for (let i = window.localStorage.length - 1; i >= 0; i -= 1) { const key = window.localStorage.key(i); if (key?.startsWith(STORE_PREFIX)) window.localStorage.removeItem(key); } } catch { /* nada guardado */ }
};
/** Esquenta a Garagem (ex.: ao abrir a Arena) para o seletor de veículo e a criação do desafio abrirem sem esperar o servidor. */
export function prefetchGarage(uid: string): void {
  const hit = uid ? cached(uid) : undefined;
  if (!uid || (hit && Date.now() - hit.at < FRESH_MS)) return;
  competitionService.profile("driver", uid).then(profile => store(uid, fromProfile(profile)), () => undefined);
}
onAuthTeardown(forgetGarage);

/**
 * Garagem da pessoa logada, lida do perfil competitivo (a fonte única: o servidor valida o veículo pelo mesmo registro).
 * A foto usa o mesmo simulador canônico da tela Garagem (o do servidor pode vir com outro código e a foto não aparecia na lista).
 */
export function useMyGarage(uid: string): { status: "loading" | "ready" | "error"; vehicles: GarageVehicle[]; reload: () => void } {
  const { simulators } = useOperationalStore("simulators");
  const { companies, allCompanies } = useCompanyStore();
  const [state, setState] = useState<State>(() => { const hit = uid ? cached(uid) : undefined; return hit ? { status: "ready", favorites: hit.favorites } : { status: "loading", favorites: [] }; });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!uid) { setState({ status: "ready", favorites: [] }); return; }
    const hit = cached(uid);
    if (hit) setState({ status: "ready", favorites: hit.favorites });
    else setState(previous => ({ status: "loading", favorites: previous.favorites }));
    if (hit && tick === 0 && Date.now() - hit.at < FRESH_MS) return;
    let alive = true;
    competitionService.profile("driver", uid).then(profile => {
      const favorites = fromProfile(profile);
      store(uid, favorites);
      if (alive) setState({ status: "ready", favorites });
    }, () => { if (alive) setState(previous => previous.favorites.length ? { status: "ready", favorites: previous.favorites } : { status: "error", favorites: [] }); });
    return () => { alive = false; };
  }, [uid, tick]);
  const vehicles = useMemo<GarageVehicle[]>(() => state.favorites.map(f => {
    const company = (companies as { id: string }[]).find(item => item.id === f.companyId) || (allCompanies as { id: string }[]).find(item => item.id === f.companyId);
    const photoSimulatorId = company ? resolveVehiclePhotoSimulatorId(company, simulators as never[], allCompanies as never[]) : "";
    const category = (f.category && VEHICLE_CATEGORY_LABEL[f.category as VehicleCategory] ? f.category : "") as VehicleCategory | "";
    return { id: f.vehicleId, name: f.name, hint: category ? VEHICLE_CATEGORY_LABEL[category] : "Sem categoria", needsCategory: !category, status: f.status, category, simulatorId: f.simulatorId, companyId: f.companyId, photoOwnerId: f.photoOwnerId, photoSimulatorId: photoSimulatorId || f.simulatorId };
  }), [state.favorites, companies, allCompanies, simulators]);
  const reload = useCallback(() => setTick(n => n + 1), []);
  return { status: state.status, vehicles, reload };
}
