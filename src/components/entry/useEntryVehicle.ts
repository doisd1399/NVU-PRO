import { useEffect } from "react";
import { readEntryVehiclePhoto } from "../../lib/entryVehicle";
import { VEHICLE_PHOTO_CHANGED } from "../../services/vehiclePhotoStore";
import { entryVehicle, hasEntryVehicle, previewEntryVehicle, readEntryVehicle } from "./world";

/** Leva para a cena a foto do veículo atual da pessoa nesta empresa, da cópia guardada no aparelho. */
export function useEntryVehicle(userId: string | undefined, companyId: string) {
  useEffect(() => {
    if (!userId || !companyId) return;
    let mine = true, turn = 0;
    const read = async () => {
      const now = ++turn, photo = await readEntryVehiclePhoto(userId, companyId).catch(() => null), key = photo?.key || "serra";
      if (!mine || now !== turn) return;
      if (hasEntryVehicle(key)) return entryVehicle({ key, src: "", image: document.createElement("canvas"), aspect: 1, center: [.5, .5] });
      entryVehicle(null); void previewEntryVehicle(photo);
      const ready = await readEntryVehicle(photo).catch(() => null);
      if (mine && now === turn && ready) entryVehicle(ready);
    };
    const changed = () => { void read(); };
    void read();
    window.addEventListener(VEHICLE_PHOTO_CHANGED, changed);
    return () => { mine = false; window.removeEventListener(VEHICLE_PHOTO_CHANGED, changed); };
  }, [userId, companyId]);
}
