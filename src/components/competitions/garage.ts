import { useCallback, useEffect, useMemo, useState } from "react";
import { onAuthTeardown } from "../../lib/authLifecycle";
import { useOperationalStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { competitionService, type CompetitiveProfile } from "../../services/competitionService";
import { VEHICLE_CATEGORY_LABEL, type VehicleCategory } from "../../lib/competitions";
import { resolveVehiclePhotoSimulatorId } from "../../lib/vehiclePhotoIdentity";
import type { FleetVehicle } from "./VehiclePicker";

/** Veículo da Garagem (favorito competitivo): a categoria define em quais desafios ele entra. */
export type GarageVehicle = FleetVehicle & { category: VehicleCategory; simulatorId: string; companyId: string };

type Favorite = Extract<CompetitiveProfile["favorites"][number], { available: true }>;
type State = { status: "loading" | "ready" | "error"; favorites: Favorite[] };

/**
 * Garagem lida uma vez e REUTILIZADA entre as telas (criar desafio, salas, convite): ao voltar a uma tela a lista aparece na hora, com as fotos,
 * e é conferida de novo em segundo plano. Sai da memória ao trocar de pessoa. `reload` (depois de editar a Garagem) refaz a leitura sem apagar a lista.
 */
const cache = new Map<string, { at: number; favorites: Favorite[] }>();
const FRESH_MS = 20_000;
export const forgetGarage = (): void => cache.clear();
/** Esquenta a Garagem (ex.: ao abrir a Arena) para o seletor de veículo e a criação do desafio abrirem sem esperar o servidor. */
export function prefetchGarage(uid: string): void {
  const hit = cache.get(uid);
  if (!uid || (hit && Date.now() - hit.at < FRESH_MS)) return;
  competitionService.profile("driver", uid).then(profile => {
    cache.set(uid, { at: Date.now(), favorites: (Array.isArray(profile?.favorites) ? profile.favorites : []).filter((f): f is Favorite => Boolean(f.available)) });
  }, () => undefined);
}
onAuthTeardown(forgetGarage);

/**
 * Garagem da pessoa logada, lida do perfil competitivo (a fonte única: o servidor valida o veículo pelo mesmo registro).
 * A foto usa o mesmo simulador canônico da tela Garagem (o do servidor pode vir com outro código e a foto não aparecia na lista).
 */
export function useMyGarage(uid: string): { status: "loading" | "ready" | "error"; vehicles: GarageVehicle[]; reload: () => void } {
  const { simulators } = useOperationalStore();
  const { companies, allCompanies } = useCompanyStore();
  const [state, setState] = useState<State>(() => { const hit = uid ? cache.get(uid) : undefined; return hit ? { status: "ready", favorites: hit.favorites } : { status: "loading", favorites: [] }; });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!uid) { setState({ status: "ready", favorites: [] }); return; }
    const hit = cache.get(uid);
    if (hit) setState({ status: "ready", favorites: hit.favorites });
    else setState(previous => ({ status: "loading", favorites: previous.favorites }));
    if (hit && tick === 0 && Date.now() - hit.at < FRESH_MS) return;
    let alive = true;
    competitionService.profile("driver", uid).then(profile => {
      const favorites = (Array.isArray(profile?.favorites) ? profile.favorites : []).filter((f): f is Favorite => Boolean(f.available));
      cache.set(uid, { at: Date.now(), favorites });
      if (alive) setState({ status: "ready", favorites });
    }, () => { if (alive) setState(previous => previous.favorites.length ? { status: "ready", favorites: previous.favorites } : { status: "error", favorites: [] }); });
    return () => { alive = false; };
  }, [uid, tick]);
  const vehicles = useMemo<GarageVehicle[]>(() => state.favorites.map(f => {
    const company = (companies as { id: string }[]).find(item => item.id === f.companyId) || (allCompanies as { id: string }[]).find(item => item.id === f.companyId);
    const photoSimulatorId = company ? resolveVehiclePhotoSimulatorId(company, simulators as never[], allCompanies as never[]) : "";
    return { id: f.vehicleId, name: f.name, hint: VEHICLE_CATEGORY_LABEL[f.category] || "", status: f.status, category: f.category, simulatorId: f.simulatorId, companyId: f.companyId, photoOwnerId: f.photoOwnerId, photoSimulatorId: photoSimulatorId || f.simulatorId };
  }), [state.favorites, companies, allCompanies, simulators]);
  const reload = useCallback(() => setTick(n => n + 1), []);
  return { status: state.status, vehicles, reload };
}
