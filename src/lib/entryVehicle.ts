import { readPhotoFrames } from "./vehiclePhotoFrame";
import { vehiclePhotoKey, type VehiclePhotoIdentity } from "./vehiclePhotoIdentity";
import { getVehiclePhotoRecord, listPendingVehiclePhotos, readVehiclePhotoPoster } from "../services/vehiclePhotoStore";

/**
 * O veículo da operação atual, lembrado neste aparelho por pessoa e empresa: Selecionar perfil mostra a foto dele antes de qualquer
 * leitura do servidor. Só guarda qual é o veículo; a foto é a cópia que o app já tem.
 */
const PREFIX = "nvu-entry-vehicle:";
const slot = (userId: string, companyId: string) => `${PREFIX}${encodeURIComponent(userId)}:${encodeURIComponent(companyId)}`;

export function rememberEntryVehicle(companyId: string, identity: VehiclePhotoIdentity) {
  try {
    const value = JSON.stringify({ userId: identity.userId, simulatorId: identity.simulatorId, vehicleId: identity.vehicleId }), key = slot(identity.userId, companyId);
    if (localStorage.getItem(key) !== value) localStorage.setItem(key, value);
  } catch { /* sem armazenamento a entrada mostra a estrada */ }
}

/** A foto do veículo atual da pessoa nesta empresa; sem ela, a última foto que a própria pessoa anexou neste aparelho. */
export async function readEntryVehiclePhoto(userId: string, companyId: string): Promise<{ key: string; src: string; center: [number, number] } | null> {
  const found = (key: string, revision: string, src: string) => {
    const frames = readPhotoFrames(revision), frame = frames.v || frames.d || frames.h, hold = (v: number) => Math.min(.75, Math.max(.25, v));
    return { key: `${key}:${revision}`, src, center: [hold(frame?.x ?? .5), hold(frame?.y ?? .55)] as [number, number] };
  };
  try {
    const saved = JSON.parse(localStorage.getItem(slot(userId, companyId)) || "null") as VehiclePhotoIdentity | null;
    if (saved?.userId === userId) {
      const record = await getVehiclePhotoRecord(saved);
      if (record) return found(record.key, record.revision, record.imageDataUrl);
      const poster = readVehiclePhotoPoster(saved);
      return poster ? { key: `${vehiclePhotoKey(saved)}:miniatura`, src: poster.src, center: [.5, .55] } : null;
    }
  } catch { /* registro ilegível: segue sem ele */ }
  const own = (await listPendingVehiclePhotos(userId, true).catch(() => [])).filter(record => record.userId === userId).sort((a, b) => b.updatedAt - a.updatedAt)[0];
  return own ? found(own.key, own.revision, own.imageDataUrl) : null;
}
