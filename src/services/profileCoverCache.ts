import { convertFileToBase64 } from "../lib/utils";
import type { ProfileCoverMetadata, ProfileCoverTarget } from "../lib/profileCover";
import { assertDecodable } from "./photoDecode";
import { downloadPhotoBlob } from "./photoDownload";
import { cacheRemoteProfileCover, getProfileCover, profileCoverKey } from "./profileCoverStore";

/** Saves the published cover on the device (IndexedDB), once per revision; a newer request for the same cover wins. */
const requests = new Map<string, string>();
export async function cacheProfileCover(viewerId: string, target: ProfileCoverTarget, remote: ProfileCoverMetadata): Promise<void> {
  const key = profileCoverKey(viewerId, target);
  const token = JSON.stringify(remote); requests.set(key, token);
  const isCurrent = () => requests.get(key) === token;
  const local = await getProfileCover(viewerId, target);
  if (!isCurrent() || local?.status === "pending" || navigator.onLine === false) return;
  if (local?.revision === remote.revision && local.remoteUrl === remote.url && (local.imageDataUrl || local.removed)) return;
  let imageDataUrl = "";
  if (remote.url) {
    const blob = await downloadPhotoBlob(remote.url);
    if (blob.size >= 1_800_000) throw new Error("Capa muito grande.");
    await assertDecodable(blob);
    imageDataUrl = await convertFileToBase64(new File([blob], "capa.webp", { type: blob.type || "image/webp" }));
  }
  await cacheRemoteProfileCover({ ...target, key, viewerId, revision: remote.revision || remote.url || "empty", updatedAt: Date.now(), imageDataUrl, remoteUrl: remote.url, status: "synced", removed: !remote.url }, isCurrent);
  if (isCurrent()) requests.delete(key);
}
