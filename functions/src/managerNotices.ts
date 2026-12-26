import * as functions from "firebase-functions/v1";
import * as admin from "./firebaseAdmin";

type Data = FirebaseFirestore.DocumentData;
type DB = FirebaseFirestore.Firestore;
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
/** Mesma regra de id do cliente (`safeDocumentId`): um aviso criado aqui e um criado por um app antigo caem no mesmo documento. */
export const noticeDocumentId = (userId: string, dedupeKey: string) => `${userId}_${dedupeKey}`.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 1400);
const MAX_RECIPIENTS = 100;

/**
 * Quem recebe os avisos da empresa: dono (ownerId/userId) e administradores ativos (membro sem status conta como ativo,
 * como no cliente). `exclude` tira quem originou o evento (o candidato nunca avisa a si mesmo).
 */
export async function managerRecipients(db: DB, companyId: string, exclude = ""): Promise<string[]> {
  const [company, members] = await Promise.all([db.collection("frotas").doc(companyId).get(),
    db.collection("companyMembers").where("companyId", "==", companyId).limit(300).get()]);
  const ids = new Set<string>();
  for (const key of ["ownerId", "userId"]) ids.add(text((company.data() || {})[key]));
  for (const row of members.docs) {
    const data = row.data();
    const roles = Array.isArray(data.roles) ? data.roles : [];
    if ((data.status == null || data.status === "active") && (roles.includes("admin") || roles.includes("owner"))) ids.add(text(data.userId));
  }
  ids.delete(""); ids.delete(exclude);
  return [...ids].slice(0, MAX_RECIPIENTS);
}

export type ManagerNotice = { companyId: string; actorUserId: string; type: "RH_APPLICATION" | "WORK_REQUEST" | "INTELLIGENCE_COMPLETE"; title: string; message: string; dedupeBase: string; metadata: Data };

/**
 * Grava o aviso de cada gestor com `create` (repetir o evento não duplica). O cliente do candidato/motorista não pode
 * gravar avisos para os gestores (a regra exige ser gestor), por isso este caminho é o único que entrega.
 */
export async function notifyManagers(db: DB, notice: ManagerNotice): Promise<number> {
  const recipients = await managerRecipients(db, notice.companyId, notice.actorUserId);
  const now = admin.firestore.FieldValue.serverTimestamp();
  let created = 0;
  await Promise.all(recipients.map(async recipient => {
    const dedupeKey = `${notice.dedupeBase}_${recipient}`;
    try {
      await db.collection("notifications").doc(noticeDocumentId(recipient, dedupeKey)).create({
        userId: recipient, companyId: notice.companyId, type: notice.type, title: notice.title, message: notice.message, targetProfile: "corporate",
        metadata: notice.metadata, titulo: notice.title, mensagem: notice.message, tipo: notice.type, lida: false, read: false,
        actorUserId: notice.actorUserId, dedupeKey, schemaVersion: 3, createdAt: now, createdAtIso: new Date().toISOString() });
      created += 1;
    } catch (error) {
      if ((error as { code?: unknown })?.code !== 6) throw error; // 6 = ALREADY_EXISTS: já entregue.
    }
  }));
  return created;
}

const personName = async (db: DB, userId: string, fallback: string) => {
  const snap = userId ? await db.collection("users").doc(userId).get() : null;
  const data = snap?.data() || {};
  return text(data.name) || text(data.fullName) || text(data.displayName) || fallback;
};

/** Nova inscrição de motorista no RH (recruitment_applications). Cadastro de empresa e inscrições já respondidas não geram aviso. */
export async function noticeRecruitmentApplication(db: DB, applicationId: string, data: Data): Promise<number> {
  const companyId = text(data.companyId);
  if (!companyId || data.type === "company_registration" || (data.status && data.status !== "pending")) return 0;
  const name = text(data.fullName) || text(data.name) || await personName(db, text(data.userId), "Um motorista");
  return notifyManagers(db, { companyId, actorUserId: text(data.userId), type: "RH_APPLICATION", title: "Nova inscrição no RH",
    message: `${name} enviou uma inscrição para a empresa.`, dedupeBase: `RH_APPLICATION_${applicationId}`,
    metadata: { applicationId, applicantUserId: text(data.userId) || null } });
}

/** Solicitação antiga de entrada (solicitacoes_motoristas). O id do pedido entra na chave: um novo pedido depois de recusado avisa de novo. */
export async function noticeJoinRequest(db: DB, requestId: string, data: Data): Promise<number> {
  const companyId = text(data.empresaId) || text(data.companyId), driverId = text(data.motoristaId) || text(data.driverId);
  if (!companyId || !driverId || (data.status && data.status !== "pending")) return 0;
  const [name, company] = await Promise.all([personName(db, driverId, "Um motorista"), db.collection("frotas").doc(companyId).get()]);
  const companyName = text((company.data() || {}).companyName) || text((company.data() || {}).name) || "da empresa";
  return notifyManagers(db, { companyId, actorUserId: driverId, type: "WORK_REQUEST", title: "Nova solicitação de entrada",
    message: `${name} solicitou entrada na empresa ${companyName}.`, dedupeBase: `JOIN_COMPANY_${companyId}_${driverId}_${requestId}`, metadata: { driverId, requestId } });
}

/** Pedido de nova operação feito pelo motorista (jobDemands). */
export async function noticeJobDemand(db: DB, demandId: string, data: Data): Promise<number> {
  const companyId = text(data.companyId), driverId = text(data.driverId);
  if (!companyId || !driverId || (data.status && data.status !== "pending")) return 0;
  const name = await personName(db, driverId, "Um motorista");
  return notifyManagers(db, { companyId, actorUserId: driverId, type: "WORK_REQUEST", title: "Nova solicitação de trabalho",
    message: `${name} solicitou uma nova operação.`, dedupeBase: `WORK_REQUEST_${demandId}`, metadata: { demandId, driverId } });
}

/** Erros passageiros são repetidos (o aviso é idempotente); os demais só vão para o log para não repetir por dias. */
const TRANSIENT = new Set([4, 8, 10, 13, 14]);
async function run(label: string, work: () => Promise<number>) {
  try { await work(); } catch (error) {
    const code = Number((error as { code?: unknown })?.code);
    functions.logger.warn(`${label}_failed`, { code: Number.isFinite(code) ? code : null, message: String((error as Error)?.message || error).slice(0, 200) });
    if (TRANSIENT.has(code)) throw error;
  }
}

const trigger = () => functions.runWith({ failurePolicy: true });
export const noticeManagersOnRecruitmentApplication = trigger().firestore.document("recruitment_applications/{applicationId}")
  .onCreate((snapshot, context) => run("notice_recruitment_application", () => noticeRecruitmentApplication(admin.firestore(), context.params.applicationId, snapshot.data())));
export const noticeManagersOnJoinRequest = trigger().firestore.document("solicitacoes_motoristas/{requestId}")
  .onCreate((snapshot, context) => run("notice_join_request", () => noticeJoinRequest(admin.firestore(), context.params.requestId, snapshot.data())));
export const noticeManagersOnJobDemand = trigger().firestore.document("jobDemands/{demandId}")
  .onCreate((snapshot, context) => run("notice_job_demand", () => noticeJobDemand(admin.firestore(), context.params.demandId, snapshot.data())));
