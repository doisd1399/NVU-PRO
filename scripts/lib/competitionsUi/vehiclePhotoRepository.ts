const PHOTO = "data:image/svg+xml;utf8," + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='160' height='120'><rect width='160' height='120' fill='#284b57'/><rect x='20' y='50' width='90' height='36' rx='6' fill='#00b9cc'/><rect x='110' y='62' width='30' height='24' rx='4' fill='#e8eef1'/><circle cx='44' cy='92' r='10' fill='#101a1f'/><circle cx='120' cy='92' r='10' fill='#101a1f'/></svg>");
type Identity = { userId: string; simulatorId: string; vehicleId: string };
type Ref = { userId: string; vehicleId: string; simulatorIds: readonly string[] };
const w = () => globalThis as unknown as { __ctx?: { remotePhotos?: Record<string, string>; photoOffline?: boolean }; __photoReads?: string[][] };
const remoteUrl = (vehicleId: string) => { const map = w().__ctx?.remotePhotos; return map ? map[vehicleId] ?? null : vehicleId === "vA1" ? PHOTO : null; };
/** Foto publicada simulada: `__ctx.remotePhotos[vehicleId]` (sem ela, só vA1 tem foto). Cada leitura fica em `__photoReads` (dono, simulador, veículo). */
export async function readRemoteVehiclePhoto(_db: unknown, identity: Identity) {
  (w().__photoReads ||= []).push([identity.userId, identity.simulatorId, identity.vehicleId]);
  return remoteUrl(identity.vehicleId);
}
/**
 * Procura por dono + veículo (o simulador é só uma pista, como no app de verdade). Cada consulta fica em `__photoReads` com os palpites de
 * simulador separados por "|". `__ctx.photoOffline` faz a consulta falhar (sem rede): para o app, "não deu para saber".
 */
export async function lookupRemoteVehiclePhoto(_db: unknown, ref: Ref) {
  (w().__photoReads ||= []).push([ref.userId, ref.simulatorIds.join("|"), ref.vehicleId]);
  if (w().__ctx?.photoOffline) throw new Error("offline");
  const url = remoteUrl(ref.vehicleId);
  return url ? { url, revision: "1", updatedAt: 1, version: "v", source: "projection" as const } : null;
}
