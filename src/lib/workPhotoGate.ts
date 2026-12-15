import type { VehiclePhotoController } from "../hooks/useVehiclePhoto";

/** A local, saved photo is sufficient during offline operation. A preview is not. */
export function workPhotoGate(expected: string, photo: Pick<VehiclePhotoController,
  "identityKey" | "src" | "busy" | "remoteStatus" | "imageStatus">) {
  if (!expected || photo.identityKey !== expected) return "identity";
  if (photo.busy || photo.src?.startsWith("blob:")) return "saving";
  if (photo.src && photo.imageStatus !== "error") return "ready";
  if (photo.src || photo.remoteStatus === "error") return "unavailable";
  return photo.remoteStatus === "loading" ? "loading" : "missing";
}
