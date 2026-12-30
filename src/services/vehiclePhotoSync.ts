import { vehiclePhotoKey, type VehiclePhotoIdentity } from "../lib/vehiclePhotoIdentity";
import { getVehiclePhotoRecord, listPendingVehiclePhotos, updateVehiclePhotoRecord, type VehiclePhotoRecord } from "./vehiclePhotoStore";
import { withPhotoFrames, type PhotoFrames } from "../lib/vehiclePhotoFrame";
import { vehiclePhotoErrorCode } from "./vehiclePhotoErrors";

/**
 * Foto que ficou neste aparelho sem ser enviada, quando o motorista já anexou outra mais nova (por outro aparelho): vale a mais nova.
 * A folga cobre a diferença entre o relógio do aparelho e o do servidor. Ajuste de posição feito aqui só vale para a foto que foi
 * ajustada: se o motorista já trocou a foto em outro aparelho, a troca prevalece.
 */
export function remotePhotoIsNewer(local: Pick<VehiclePhotoRecord, "status" | "remoteUrl" | "updatedAt" | "reframed">, remote: { url: string; updatedAt: number } | null): boolean {
  return Boolean(remote && local.status === "pending" && local.remoteUrl !== remote.url && (local.reframed || remote.updatedAt > local.updatedAt + 60_000));
}

/** A mesma foto com outra posição e zoom. Pendente até o servidor confirmar: sem internet o ajuste fica guardado e é enviado depois, sem reenviar a foto. */
export function reframeRecord(local: VehiclePhotoRecord, frames: PhotoFrames, now = Date.now()): VehiclePhotoRecord {
  const { remoteVersion: _version, remoteUpdatedAt: _updated, failure: _failure, ...photo } = local;
  return { ...photo, revision: withPhotoFrames(local.revision, frames), updatedAt: now, status: "pending", reframed: local.status === "synced" || Boolean(local.reframed) };
}

export function createVehiclePhotoSync(dependencies: {
  currentUserId: () => string | undefined;
  upload: (record: VehiclePhotoRecord) => Promise<string>;
  writeMetadata: (record: VehiclePhotoRecord, url: string) => Promise<void>;
  /** Verdadeiro quando já existe uma foto mais nova publicada: a daqui não é enviada por cima dela. */
  superseded?: (record: VehiclePhotoRecord) => Promise<boolean>;
}) {
  const running = new Map<string, Promise<void>>();
  const queues = new Map<string, Promise<void>>();
  const assertOwner = (identity: VehiclePhotoIdentity) => {
    if (dependencies.currentUserId() !== identity.userId) throw new Error("VEHICLE_PHOTO_SESSION_CHANGED");
  };
  async function sync(identity: VehiclePhotoIdentity): Promise<void> {
    const key = vehiclePhotoKey(identity);
    const existing = running.get(key);
    if (existing) {
      await existing.catch(() => undefined);
      return sync(identity); // A second selection during an upload must also be sent.
    }
    const task = (async () => {
      for (;;) {
        let record = await getVehiclePhotoRecord(identity);
        if (!record || (record.status !== "pending" && !record.needsPublication)) return;
        assertOwner(record);
        if (record.status === "pending" && await dependencies.superseded?.(record).catch(() => false)) return;
        assertOwner(record);
        let url = record.remoteUrl;
        if (!url) {
          try { url = await dependencies.upload(record); }
          catch (error) {
            if (dependencies.currentUserId() === record.userId)
              await updateVehiclePhotoRecord(record, { failure: { stage: "upload", code: vehiclePhotoErrorCode(error, "publish"), attempts: Math.min(100, (record.failure?.attempts || 0) + 1), at: Date.now() } });
            throw error;
          }
        }
        assertOwner(record);
        const updated = await updateVehiclePhotoRecord(record, { remoteUrl: url, needsPublication: true });
        if (!updated) continue; // A newer locally selected image won the race.
        record = updated;
        assertOwner(record);
        try { await dependencies.writeMetadata(record, url); }
        catch (error) {
          if (dependencies.currentUserId() === record.userId)
            await updateVehiclePhotoRecord(record, { failure: { stage: "publish", code: vehiclePhotoErrorCode(error, "publish"), attempts: Math.min(100, (record.failure?.attempts || 0) + 1), at: Date.now() } });
          throw error;
        }
        assertOwner(record);
        const confirmed = await updateVehiclePhotoRecord(record, { status: "synced", needsPublication: false, failure: undefined });
        if (confirmed && (await getVehiclePhotoRecord(identity))?.status !== "pending") return;
      }
    })();
    running.set(key, task);
    try { await task; } finally { running.delete(key); }
  }
  async function drainPending(userId: string): Promise<void> {
    assertOwner({ userId, simulatorId: "check", vehicleId: "check" });
    for (const record of await listPendingVehiclePhotos(userId)) {
      assertOwner(record);
      try { await sync(record); }
      catch (error) {
        if (dependencies.currentUserId() !== userId) throw error;
        // Keep all unsent images; failure on one vehicle does not erase another.
        console.warn("[NVU] Foto preservada localmente para sincronização:", error);
      }
    }
  }
  async function syncPending(userId: string): Promise<void> {
    assertOwner({ userId, simulatorId: "check", vehicleId: "check" });
    if (queues.has(userId)) return queues.get(userId)!;
    const task = drainPending(userId);
    queues.set(userId, task);
    try { await task; } finally { if (queues.get(userId) === task) queues.delete(userId); }
  }
  return { sync, syncPending };
}
