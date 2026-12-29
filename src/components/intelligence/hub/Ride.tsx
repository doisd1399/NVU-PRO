import React, { useCallback, useMemo } from "react";
import { Truck } from "lucide-react";
import type { Transport } from "../../../../functions/src/intelligenceModel";
import { useOperationalStore } from "../../../context/AppContext";
import { useCompanyStore } from "../../../context/CompanyContext";
import { useVehiclePhoto } from "../../../hooks/useVehiclePhoto";
import { driverOf, kindOfContract, type Person } from "../../../lib/intelligenceBoard";
import type { Row } from "../../../lib/assistant/appFacts";
import { resolveVehiclePhotoOperationSimulatorId } from "../../../lib/vehiclePhotoIdentity";
import { vehicleTypeOf } from "../../../lib/vehicleType";
import { StableImage } from "../../common/StableImage";
import { Vehicle3D } from "../../fleet/VehicleType";
import "./Ride.css";

/** O veículo de uma pessoa: o do trabalho de agora ou, sem trabalho, o último que ela usou. */
export type RideInfo = { id: string; name: string; kind?: Transport; userId: string; simulatorId: string; companyId: string; /** do trabalho de agora */ now: boolean };
export type RideOf = (p: Person) => RideInfo | null;

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const named = (v: unknown) => { const row = v as { id?: unknown; name?: unknown } | null | undefined; return { id: text(row?.id), name: text(row?.name) }; };

/** O veículo de um trabalho qualquer, de agora ou já concluído. */
export function useRideOfJob() {
  const { vehicles, simulators } = useOperationalStore(), { companies } = useCompanyStore();
  const fleet = useMemo(() => new Map((vehicles || []).map((v) => [v.id, v])), [vehicles]);
  return useCallback((job: Row | null | undefined, { now = true, kind }: { now?: boolean; kind?: Transport } = {}): RideInfo | null => {
    if (!job) return null;
    const snap = named(job.vehicleSnapshot), id = text(job.vehicleId) || snap.id, vehicle = fleet.get(id), name = text(vehicle?.name) || text(job.vehicleName) || snap.name; if (!id && !name) return null;
    const companyId = text(job.companyId) || text(job.empresaId), company = companies.find((c) => c.id === companyId);
    return {
      id, name: name || "Veículo", now, userId: driverOf(job), companyId,
      kind: vehicleTypeOf(vehicle as { vehicleCategory?: unknown } | undefined) || kind || kindOfContract({ name: text(job.contractName), trailerId: text(job.trailerId) || undefined }),
      simulatorId: resolveVehiclePhotoOperationSimulatorId(job, company, "", simulators as unknown as Record<string, unknown>[], companies as unknown as Record<string, unknown>[], vehicle ? [vehicle] : []),
    };
  }, [fleet, simulators, companies]);
}
export function useRides(): RideOf {
  const rideOf = useRideOfJob();
  return useCallback((p) => { const job = (p.last || p.job) as Row | null, now = job === p.job; return rideOf(job, { now, kind: now ? p.where?.kind : undefined }); }, [rideOf]);
}

/** A foto que o motorista enviou do veículo; sem foto, o desenho 3D do tipo. */
export function RideShot({ ride, kind, scale = .78 }: { ride: RideInfo | null; kind?: Transport; /** tamanho do desenho 3D */ scale?: number }) {
  const photo = ride && ride.id && ride.userId && ride.simulatorId ? { userId: ride.userId, simulatorId: ride.simulatorId, vehicleId: ride.id, vehicleName: ride.name } : null;
  const { src } = useVehiclePhoto(photo, ride?.companyId || ""), type = ride?.kind || kind;
  return <span className={`iw-shot${src ? " has-photo" : ""}`}><StableImage src={src} alt={ride ? `Foto de ${ride.name}` : ""} wrapperClassName="iw-shot-in" className="object-cover" fallback={type ? <Vehicle3D type={type} scale={scale} /> : <Truck size={22} aria-hidden="true" />} /></span>;
}
