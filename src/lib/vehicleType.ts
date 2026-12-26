import type { Transport } from "../../functions/src/intelligenceModel";
import { isVehicleCategory, type VehicleCategory } from "./competitions";

/**
 * Tipo do veículo da frota. Fica gravado em `veiculos/{id}.vehicleCategory` com os nomes da Garagem da Arena
 * (truck, carreta, bus) e é lido pelo NVU Intelligence, que chama ônibus de "onibus". Veículo antigo não tem o campo:
 * nada é adivinhado, quem usa pergunta antes de confirmar.
 */
const TO_TRANSPORT: Record<VehicleCategory, Transport> = { truck: "truck", carreta: "carreta", bus: "onibus" };
const TO_CATEGORY: Record<Transport, VehicleCategory> = { truck: "truck", carreta: "carreta", onibus: "bus" };

export const categoryOf = (transport: Transport): VehicleCategory => TO_CATEGORY[transport];
export const transportOf = (category: VehicleCategory): Transport => TO_TRANSPORT[category];

/** Tipo salvo do veículo, ou "" quando ainda falta informar. Em simulador só de ônibus não há o que perguntar. */
export function vehicleTypeOf(vehicle: { vehicleCategory?: unknown } | null | undefined, busOnly = false): Transport | "" {
  if (busOnly) return "onibus";
  return isVehicleCategory(vehicle?.vehicleCategory) ? TO_TRANSPORT[vehicle.vehicleCategory] : "";
}
