import * as admin from "./firebaseAdmin";

type Data = FirebaseFirestore.DocumentData;
type DB = FirebaseFirestore.Firestore;
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";

/** A operação começou agora (passou a "active")? */
export const startedNow = (before: Data | undefined, after: Data | undefined) =>
  text(after?.status) === "active" && text(before?.status) !== "active";

/** O motorista já tem foto deste veículo? (projeção do ranking em qualquer simulador, ou foto antiga no próprio perfil) */
export async function hasVehiclePhoto(db: DB, uid: string, vehicleId: string): Promise<boolean> {
  const [projected, user] = await Promise.all([
    db.collection("rankingVehiclePhotos").where("userId", "==", uid).where("vehicleId", "==", vehicleId).limit(1).get(),
    db.doc(`users/${uid}`).get(),
  ]);
  if (!projected.empty && /^https:\/\//.test(text(projected.docs[0].get("url")))) return true;
  const data = user.data() || {};
  const legacy = data.vehiclePhotos?.[vehicleId];
  if (legacy && /^https:\/\//.test(text(legacy.url))) return true;
  return Object.values(data.vehiclePhotosV2 || {}).some((row: any) => text(row?.vehicleId) === vehicleId && /^https:\/\//.test(text(row?.url)));
}

/**
 * Ao iniciar uma operação sem foto do veículo, o motorista recebe UM aviso (no app e push) pedindo a foto. O aviso tem
 * id fixo por operação: repetir o evento não duplica. Falha aqui nunca atrapalha o início da operação.
 */
export async function remindVehiclePhotoOnStart(db: DB, jobId: string, job: Data, driverId: string): Promise<boolean> {
  try {
    const vehicleId = text(job.vehicleId) || text(job.veiculoId);
    if (!driverId || !vehicleId) return false;
    if (await hasVehiclePhoto(db, driverId, vehicleId)) return false;
    const vehicleName = text(job.vehicleName) || text(job.vehicle?.name);
    const message = `${vehicleName || "Seu veículo"} está em operação, mas ainda não tem foto. Toque para adicionar.`;
    const title = "Adicione a foto do veículo";
    try {
      await db.collection("notifications").doc(`VEHICLE_PHOTO_${jobId}`).create({
        userId: driverId, companyId: text(job.companyId) || text(job.empresaId) || null, actorUserId: null, targetProfile: "driver",
        type: "VEHICLE_PHOTO_REQUIRED", title, message, titulo: title, mensagem: message, tipo: "VEHICLE_PHOTO_REQUIRED",
        metadata: { jobId, vehicleId }, dedupeKey: `VEHICLE_PHOTO_${jobId}`, schemaVersion: 3, read: false, lida: false,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return true;
    } catch (error: any) {
      if (error?.code === 6 || /ALREADY_EXISTS/.test(String(error?.message))) return false;
      throw error;
    }
  } catch { return false; }
}
