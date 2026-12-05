import { useCallback, useEffect, useState } from "react";
import { competitionService } from "../../services/competitionService";
import { VEHICLE_CATEGORY_LABEL, type VehicleCategory } from "../../lib/competitions";
import type { FleetVehicle } from "./VehiclePicker";

/** Veículo da Garagem (favorito competitivo): a categoria define em quais desafios ele entra. */
export type GarageVehicle = FleetVehicle & { category: VehicleCategory; simulatorId: string; companyId: string };

/**
 * Garagem da pessoa logada, lida do perfil competitivo (a fonte única: o servidor valida o veículo pelo mesmo registro).
 * `reload` refaz a leitura depois de editar a Garagem.
 */
export function useMyGarage(uid: string): { status: "loading" | "ready" | "error"; vehicles: GarageVehicle[]; reload: () => void } {
  const [state, setState] = useState<{ status: "loading" | "ready" | "error"; vehicles: GarageVehicle[] }>({ status: "loading", vehicles: [] });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!uid) { setState({ status: "ready", vehicles: [] }); return; }
    let alive = true; setState(previous => ({ status: "loading", vehicles: previous.vehicles }));
    competitionService.profile("driver", uid).then(profile => {
      if (!alive) return;
      const vehicles = (Array.isArray(profile?.favorites) ? profile.favorites : []).flatMap((f): GarageVehicle[] => f.available
        ? [{ id: f.vehicleId, name: f.name, hint: VEHICLE_CATEGORY_LABEL[f.category] || "", status: f.status, category: f.category, simulatorId: f.simulatorId, companyId: f.companyId, photoOwnerId: f.photoOwnerId }] : []);
      setState({ status: "ready", vehicles });
    }, () => { if (alive) setState({ status: "error", vehicles: [] }); });
    return () => { alive = false; };
  }, [uid, tick]);
  const reload = useCallback(() => setTick(n => n + 1), []);
  return { ...state, reload };
}
