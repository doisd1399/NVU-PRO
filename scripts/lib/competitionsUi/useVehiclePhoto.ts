/** Foto de veículo simulada para a Garagem da Arena: sem IndexedDB, sem Firebase. `__ctx.garagePhotos[vehicleId]` define a foto já salva. */
const w = () => (globalThis as unknown as { __ctx: Record<string, any>; __calls: { name: string; args: unknown[] }[] });
export function useVehiclePhoto(identity: { vehicleId: string } | null, companyId: string) {
  return {
    src: identity ? (w().__ctx.garagePhotos?.[identity.vehicleId] ?? null) : null, pending: false, busy: false, error: null as string | null, remoteStatus: "ready", remoteErrorCode: null, cacheStatus: "ready", imageStatus: "ready",
    onImageLoad: () => undefined, onImageError: () => undefined,
    save: async (file: File) => { w().__calls.push({ name: "savePhoto", args: [identity?.vehicleId, companyId, file.name, file.size] }); },
  };
}
