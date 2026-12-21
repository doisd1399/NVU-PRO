import * as admin from "./firebaseAdmin";
import * as functions from "firebase-functions/v1";
import { seniorUids } from "./competitionMoneyOps";

/**
 * 1.0.712: aviso de nova empresa cadastrada, somente para quem tem acesso ao Painel Sênior.
 *
 * - Dispara uma única vez por empresa (criação do documento em `frotas`), seja o cadastro feito pelo
 *   próprio gestor no app ou pelo Painel Sênior.
 * - Sem duplicidade: um documento por destinatário com id determinístico, gravado com `create()`.
 *   Reexecuções do gatilho (retry) não regravam nem "desleem" o aviso.
 * - Sem `companyId` no aviso: ele pertence à organização, não à empresa nova (o app só mostra avisos de
 *   empresa quando a empresa ativa coincide). O id da empresa vai em `metadata`.
 */
type Data = FirebaseFirestore.DocumentData;
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const OPAQUE_ID = /^[A-Za-z0-9_-]{16,}$/;

export const COMPANY_REGISTERED_TYPE = "COMPANY_REGISTERED";

export function companyDisplayName(company: Data): string {
  return text(company.companyName) || text(company.name) || text(company.fleetName) || text(company.nome) || "Nova empresa";
}

/** Nome do simulador gravado na empresa; um id opaco do catálogo é resolvido pelo chamador. */
export function companySimulatorLabel(company: Data, catalogName = ""): string {
  const named = text(company.simulatorName) || text(company.simuladorNome) || text(catalogName);
  if (named) return named;
  for (const raw of [company.simulator, company.simulador, company.simulatorCode, company.simulatorKey, company.simuladorKey, company.gameCode]) {
    const value = text(raw);
    if (value && !OPAQUE_ID.test(value)) return value.length <= 5 ? value.toUpperCase() : value;
  }
  return "Simulador não informado";
}

export function companyRegistrationNotice(companyId: string, company: Data, simulator: string, userId: string, nowMs: number) {
  const name = companyDisplayName(company);
  const title = "Nova empresa cadastrada";
  const message = `${name} foi cadastrada na plataforma · ${simulator}.`;
  return {
    id: `${COMPANY_REGISTERED_TYPE}_${companyId}_${userId}`,
    data: {
      userId, companyId: "", targetProfile: "corporate", type: COMPANY_REGISTERED_TYPE, tipo: COMPANY_REGISTERED_TYPE,
      title, titulo: title, message, mensagem: message,
      metadata: { companyId, companyName: name, simulator },
      dedupeKey: `${COMPANY_REGISTERED_TYPE}_${companyId}`, schemaVersion: 3, read: false, lida: false,
      createdAtIso: new Date(nowMs).toISOString(),
    },
  };
}

async function catalogSimulatorName(db: FirebaseFirestore.Firestore, company: Data): Promise<string> {
  const id = text(company.simulatorId) || text(company.simuladorId);
  if (!id || !OPAQUE_ID.test(id) || text(company.simulatorName) || text(company.simuladorNome)) return "";
  const snap = await db.collection("simulators").doc(id).get().catch(() => null);
  return snap?.exists ? text(snap.get("name")) || text(snap.get("nome")) : "";
}

export async function notifySeniorsOfCompany(db: FirebaseFirestore.Firestore, companyId: string, company: Data, nowMs: number): Promise<number> {
  if (company.deleted === true || company.isDeleted === true || company.softDeleted === true) return 0;
  const simulator = companySimulatorLabel(company, await catalogSimulatorName(db, company));
  const recipients = await seniorUids(db);
  let created = 0;
  await Promise.all(recipients.map(async (userId) => {
    const notice = companyRegistrationNotice(companyId, company, simulator, userId, nowMs);
    try {
      await db.collection("notifications").doc(notice.id).create({ ...notice.data, createdAt: admin.firestore.FieldValue.serverTimestamp() });
      created += 1;
    } catch (error: any) {
      // ALREADY_EXISTS (6): o aviso deste destinatário já foi entregue — nada a fazer.
      if (error?.code !== 6 && !/already exists/i.test(String(error?.message || ""))) throw error;
    }
  }));
  return created;
}

export const notifySeniorsOnCompanyCreated = functions.firestore.document("frotas/{companyId}").onCreate(async (snap, context) => {
  await notifySeniorsOfCompany(admin.firestore(), context.params.companyId, snap.data() || {}, Date.now());
  return null;
});
