import { onAuthStateChanged } from "firebase/auth";
import { auth, db } from "../lib/firebase";
import { convertFileToBase64 } from "../lib/utils";
import { isAuthTeardownActive } from "../lib/authLifecycle";
import { vehiclePhotoKey, type VehiclePhotoIdentity } from "../lib/vehiclePhotoIdentity";
import { uploadService } from "./uploadService";
import { invalidateRemoteVehiclePhoto, readRemoteVehiclePhotoDetails, writeRemoteVehiclePhoto, type RemoteVehiclePhotoDetails } from "./vehiclePhotoRepository";
import { vehiclePhotoFailure } from "./vehiclePhotoErrors";
import { getVehiclePhotoRecord, listPendingVehiclePhotos, putVehiclePhotoRecord, updateVehiclePhotoRecord, VEHICLE_PHOTO_CHANGED, type VehiclePhotoRecord } from "./vehiclePhotoStore";
import { createVehiclePhotoSync, reframeRecord, remotePhotoIsNewer } from "./vehiclePhotoSync";
import { downloadPhotoBlob } from "./photoDownload";
import { preparePhoto } from "../lib/vehiclePhotoPrepare";
import { photoRevisionBase, withPhotoFrames, type PhotoFrames } from "../lib/vehiclePhotoFrame";

const sync = createVehiclePhotoSync({
  currentUserId: () => isAuthTeardownActive() ? undefined : auth.currentUser?.uid,
  upload: async (record) => {
    const blob = await (await fetch(record.imageDataUrl)).blob();
    return uploadService.uploadImage({
      file: new File([blob], "veiculo.webp", { type: blob.type }),
      companyId: record.companyId, userId: record.userId,
      folder: `vehicle-photos-${record.simulatorId}-${record.vehicleId}`,
      maxOutputBytes: 1_800_000,
    });
  },
  writeMetadata: (record, url) => writeRemoteVehiclePhoto(db, record, url, record.revision),
  superseded: async (record) => {
    const remote = await readRemoteVehiclePhotoDetails(db, record, record.userId);
    if (remote?.source !== "projection" || !remotePhotoIsNewer(record, remote)) return false;
    await vehiclePhotoService.load(record, record.companyId, remote);
    return true;
  },
});

const PHOTO_SIDE = 2560;
/**
 * Foto final (até 2560 px, WebP: menor que isso ela é ampliada e perde nitidez no fundo do Trabalho atual em telas grandes) e miniatura, a partir da foto escolhida (até 20 MB) ou baixada do Storage. A leitura é segura para fotos
 * grandes e para o WebView do Android (veja `lib/vehiclePhotoPrepare.ts`); falhas voltam como `PhotoPrepareError` com mensagem clara.
 */
export type VehiclePhotoBytes = { imageDataUrl: string; posterDataUrl: string; contentType: string };
async function imageBytes(file: File, preserveOptimized = false): Promise<VehiclePhotoBytes> {
  const prepared = await preparePhoto(file, {
    maxSide: PHOTO_SIDE, targetBytes: 1_600_000, poster: { maxWidth: 480, maxHeight: 320, quality: 0.65 },
    keepOriginal: preserveOptimized ? probe => file.size <= 1_800_000 && Math.max(probe.width, probe.height) <= PHOTO_SIDE : undefined,
  });
  return { imageDataUrl: await convertFileToBase64(prepared.blob), posterDataUrl: prepared.posterDataUrl, contentType: prepared.blob.type || "image/webp" };
}


function makeRecord(identity: VehiclePhotoIdentity, companyId: string, bytes: VehiclePhotoBytes, frames: PhotoFrames = {}): VehiclePhotoRecord {
  return {
    ...identity, ...bytes, companyId, key: vehiclePhotoKey(identity),
    revision: withPhotoFrames(crypto.randomUUID(), frames), updatedAt: Date.now(), status: "pending",
  };
}

const loading = new Map<string, Promise<VehiclePhotoRecord | null>>();
const lastPublicationAudit = new Map<string, number>();
async function reconcileOwnerPublications(userId: string): Promise<void> {
  if (auth.currentUser?.uid !== userId || navigator.onLine === false) return;
  if (Date.now() - (lastPublicationAudit.get(userId) || 0) < 120_000) return;
  lastPublicationAudit.set(userId, Date.now());
  for (const record of await listPendingVehiclePhotos(userId, true)) {
    if (auth.currentUser?.uid !== userId || isAuthTeardownActive()) return;
    if (record.status !== "synced" || record.needsPublication || !/^https:\/\//.test(record.remoteUrl || "")) continue;
    try {
      invalidateRemoteForAudit(record);
      const remote = await readRemoteVehiclePhotoDetails(db, record, userId);
      // A published projection, even for a newer revision, is authoritative.
      if (remote?.source === "projection") continue;
      await updateVehiclePhotoRecord(record, { needsPublication: true });
    } catch { /* Retry later; never claim a missing projection on read failure. */ }
  }
}
function invalidateRemoteForAudit(identity: VehiclePhotoIdentity) {
  invalidateRemoteVehiclePhoto(db, identity);
}

let queueStarted = false;
function startQueue(): void {
  if (queueStarted || typeof window === "undefined") return;
  queueStarted = true;
  let retry: ReturnType<typeof setTimeout> | undefined, retryDelay = 5_000, draining = false, rerun = false;
  const drain = () => {
    const uid = auth.currentUser?.uid;
    if (!uid || navigator.onLine === false || isAuthTeardownActive()) return;
    if (draining) { rerun = true; return; }
    draining = true;
    if (retry) clearTimeout(retry);
    void reconcileOwnerPublications(uid).catch(() => undefined)
      .then(() => sync.syncPending(uid)).catch(() => undefined).finally(async () => {
      draining = false;
      if (rerun) { rerun = false; drain(); return; }
      if (auth.currentUser?.uid !== uid || isAuthTeardownActive()) return;
      const pending = await listPendingVehiclePhotos(uid).catch(() => []);
      if (!pending.length) { retryDelay = 5_000; return; }
      retry = setTimeout(drain, retryDelay);
      retryDelay = Math.min(retryDelay * 2, 300_000);
    });
  };
  onAuthStateChanged(auth, () => { if (retry) clearTimeout(retry); retryDelay = 5_000; drain(); });
  window.addEventListener(VEHICLE_PHOTO_CHANGED, () => { if (!draining) drain(); });
  window.addEventListener("online", drain);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") drain(); });
  window.addEventListener("focus", drain);
  void import("@capacitor/app").then(({ App }) => App.addListener("appStateChange", (state) => { if (state.isActive) drain(); })).catch(() => undefined);
  drain();
}

export const vehiclePhotoService = {
  async load(identity: VehiclePhotoIdentity, companyId: string, knownRemote?: RemoteVehiclePhotoDetails, forceDownload = false): Promise<VehiclePhotoRecord | null> {
    const local = await getVehiclePhotoRecord(identity);
    if (typeof navigator !== "undefined" && navigator.onLine === false) return local;
    if (local?.status === "pending") {
      const published = knownRemote || await readRemoteVehiclePhotoDetails(db, identity, auth.currentUser?.uid).catch(() => null);
      if (published?.source !== "projection" || !remotePhotoIsNewer(local, published)) return local;
      knownRemote = published;
    }
    const key = vehiclePhotoKey(identity);
    if (loading.has(key)) {
      const existing = loading.get(key)!;
      if (!forceDownload) return existing;
      await existing.catch(() => undefined);
      return vehiclePhotoService.load(identity, companyId, knownRemote, true);
    }
    const task = (async () => {
      let remote: Awaited<ReturnType<typeof readRemoteVehiclePhotoDetails>> = null;
      try { remote = knownRemote || await readRemoteVehiclePhotoDetails(db, identity, auth.currentUser?.uid); } catch (error) {
        console.warn("[NVU] Consulta da foto:", {
          code: (error as { code?: string })?.code || "unknown",
          ownerIsViewer: auth.currentUser?.uid === identity.userId,
          hasLocalCopy: Boolean(local),
        });
        // Preserve a previously downloaded image while offline. Without a local
        // copy, propagate the failure so the UI never reports "not registered".
        if (local) return local;
        throw error;
      }
      // Historic localStorage URLs were keyed by owner+vehicle only, not by
      // simulator. Reusing one here could publish another simulator's photo.
      // They require an explicit scoped identity/review instead of an unsafe
      // automatic backfill. IndexedDB photo bytes remain untouched.
      if (!remote) {
        if (local?.status === "synced" && local.remoteUrl && auth.currentUser?.uid === identity.userId) {
          await updateVehiclePhotoRecord(local, { needsPublication: true });
          try { await sync.sync(identity); } catch { /* Durable publication retry on resume. */ }
          return await getVehiclePhotoRecord(identity);
        }
        return local;
      }
      const sameVersion = local?.remoteVersion ? local.remoteVersion === remote.version : local?.revision === remote.revision && !local.remoteUpdatedAt;
      if (!forceDownload && local?.remoteUrl === remote.url && sameVersion && local.status === "synced") {
        if (!local.remoteVersion) await putVehiclePhotoRecord({ ...local, remoteVersion: remote.version, remoteUpdatedAt: remote.updatedAt }, local.revision);
        return await getVehiclePhotoRecord(identity);
      }
      // Só o enquadramento mudou (em outro aparelho): a foto é a mesma, não precisa ser baixada de novo.
      if (!forceDownload && local?.status === "synced" && !local.needsPublication && local.remoteUrl === remote.url && local.revision !== remote.revision
        && photoRevisionBase(local.revision) === photoRevisionBase(remote.revision)) {
        await putVehiclePhotoRecord({ ...local, revision: remote.revision, remoteVersion: remote.version, remoteUpdatedAt: remote.updatedAt }, local.revision);
        return await getVehiclePhotoRecord(identity);
      }
      const blob = await downloadPhotoBlob(remote.url);
      let bytes: Awaited<ReturnType<typeof imageBytes>>;
      try { bytes = await imageBytes(new File([blob], "veiculo", { type: blob.type }), true); } catch (error) { throw vehiclePhotoFailure(error, "decode"); }
      const needsPublication = remote.source === "legacy" && auth.currentUser?.uid === identity.userId;
      const record: VehiclePhotoRecord = { ...makeRecord(identity, companyId, bytes), remoteUrl: remote.url, revision: remote.revision, remoteVersion: remote.version, remoteUpdatedAt: remote.updatedAt, updatedAt: remote.updatedAt || Date.now(), status: "synced", needsPublication, offlinePinned: true };
      try { await putVehiclePhotoRecord(record, local?.revision || null); } catch (error) { throw vehiclePhotoFailure(error, "cache"); }
      if (needsPublication) {
        try { await sync.sync(identity); } catch (error) { console.warn("[NVU] Foto recuperada; publicação pendente:", error); }
      }
      return await getVehiclePhotoRecord(identity);
    })();
    loading.set(key, task);
    try { return await task; } finally { loading.delete(key); }
  },
  /** Abre e otimiza a foto escolhida sem salvar nada: é a imagem que a pessoa ajusta antes de aplicar. */
  prepare: (file: File): Promise<VehiclePhotoBytes> => imageBytes(file),
  /** `source`: o arquivo escolhido ou a foto já preparada. `frames`: posição e zoom escolhidos para o plano de fundo. */
  async save(identity: VehiclePhotoIdentity, companyId: string, source: File | VehiclePhotoBytes, frames: PhotoFrames = {}): Promise<VehiclePhotoRecord> {
    if (auth.currentUser?.uid !== identity.userId || isAuthTeardownActive()) throw new Error("VEHICLE_PHOTO_SESSION_CHANGED");
    // Tipo, tamanho (até 20 MB) e leitura são conferidos pelo preparo, que olha os bytes e não o `file.type` informado pelo seletor.
    const record = makeRecord(identity, companyId, "imageDataUrl" in source ? source : await imageBytes(source), frames);
    if (auth.currentUser?.uid !== identity.userId || isAuthTeardownActive()) throw new Error("VEHICLE_PHOTO_SESSION_CHANGED");
    await putVehiclePhotoRecord(record); // Persist actual bytes BEFORE the network request.
    // Best-effort protection against browser storage eviction. Never block saving.
    void navigator.storage?.persist?.().catch(() => false);
    try { await sync.sync(record); }
    catch (error) { console.warn("[NVU] Foto salva no aparelho; envio pendente:", error); }
    return await getVehiclePhotoRecord(identity) || record;
  },
  /** Muda só a posição e o zoom da foto atual. Os bytes já enviados não são enviados de novo. */
  async reframe(identity: VehiclePhotoIdentity, companyId: string, frames: PhotoFrames): Promise<VehiclePhotoRecord> {
    const owner = () => { if (auth.currentUser?.uid !== identity.userId || isAuthTeardownActive()) throw new Error("VEHICLE_PHOTO_SESSION_CHANGED"); };
    owner();
    const local = await getVehiclePhotoRecord(identity) || await vehiclePhotoService.load(identity, companyId);
    owner();
    if (!local) throw new Error("A foto ainda não foi baixada neste aparelho. Tente novamente com internet.");
    const record = reframeRecord(local, frames);
    if (!await putVehiclePhotoRecord(record, local.revision)) throw new Error("A foto do veículo mudou enquanto você ajustava. Confira e tente de novo.");
    try { await sync.sync(record); }
    catch (error) { console.warn("[NVU] Ajuste da foto salvo no aparelho; envio pendente:", error); }
    return await getVehiclePhotoRecord(identity) || record;
  },
  sync: sync.sync,
  syncPending: sync.syncPending,
  startQueue,
};

if (typeof window !== "undefined") startQueue();
