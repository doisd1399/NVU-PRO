/**
 * Competições — peças compartilhadas pelas operações do servidor: ambiente (relógio/carimbo/portas), notificações, identidade pública
 * de participantes e movimentos de passe dentro de transações. Nada aqui lê o relógio global: o chamador entrega `env.now`.
 */
import * as functions from "firebase-functions/v1";
import { accountUsable, readCompanyAccess, requireCompanyManager } from "./companyAccess";
import { driverDisplayIdentity } from "./driverDisplayIdentity";
import { shortName } from "./chatPolicy";
import { hasSeniorClaim } from "./authorization";
import { fail, text } from "./operationalCommandPolicy";
import { COMPETITION_PASSES, consumePass, releasePass, reservePass, type Member, type PassLike } from "./competitionPolicy";

export type Data = FirebaseFirestore.DocumentData;
export type DB = FirebaseFirestore.Firestore;
export type Tx = FirebaseFirestore.Transaction;
export type Context = functions.https.CallableContext;

/** Pontos de contato com o restante do sistema (resolução de simulador e validade de viagem). Em produção vêm do ranking; os testes injetam simulados. */
export type Ports = {
  /** Viagem confirmada pelo servidor, concluída e não cancelada (a mesma regra do ranking). */
  tripIsValid(trip: Data): boolean;
  /** Horário do EVENTO (conclusão/fechamento/data). Nunca o horário de envio ao aplicativo. null = não há horário confiável. */
  tripEventMs(trip: Data): number | null;
  /** Viagem ainda em conferência (recebida pelo servidor, mas não validada). */
  tripAwaiting(trip: Data): boolean;
  /** Identificador canônico do simulador da empresa e da viagem (o mesmo do ranking). */
  simulatorOfCompany(company: Data): Promise<string>;
  simulatorOfTrip(trip: Data, company: Data | undefined): Promise<string>;
};
export type Env = { now: number; stamp: unknown; ports: Ports };

export const liveEnvWith = (now: number, stamp: unknown, ports: Ports): Env => ({ now, stamp, ports });

export const uidOf = (context: Context): string => {
  const uid = context.auth?.uid;
  if (!uid) fail("unauthenticated", "Faça login para continuar.");
  return uid as string;
};

/** Organização global da NVU = conta com a marca de Sênior (administrar uma empresa NÃO concede isto). */
export function requireOrganization(context: Context): string {
  const uid = uidOf(context);
  if (!hasSeniorClaim(context)) fail("permission-denied", "Só a organização da NVU pode fazer isto.");
  return uid;
}

export type Loaded = { uid: string; name: string; photoURL: string; companyId: string; companyName: string; simulatorId: string; company: Data };

const companyLabel = (company: Data): string => text(company.companyName) || text(company.name) || text(company.fleetName) || "Empresa";
export const publicCompanyName = companyLabel;

/** Motorista com vínculo ativo em uma empresa (a que ele representa). Lê dentro da transação do chamador. */
export async function loadDriver(db: DB, tx: Tx, env: Env, uid: string, companyId?: string): Promise<Loaded> {
  const userSnap = await tx.get(db.collection("users").doc(uid));
  if (!userSnap.exists) fail("not-found", "Um dos participantes não foi encontrado.");
  const user = userSnap.data() || {};
  if (!accountUsable(user)) fail("failed-precondition", "Um dos participantes está com a conta indisponível.");
  const company = companyId || text(user.companyId);
  if (!company) fail("failed-precondition", "Um dos participantes não representa nenhuma empresa.");
  const state = await readCompanyAccess(db, tx, uid, company);
  if (!state.active || !state.roles.includes("driver")) fail("failed-precondition", "Um dos participantes não tem vínculo ativo com a empresa que representa.");
  const identity = driverDisplayIdentity({ ...user, id: uid });
  return { uid, name: shortName(identity.name) || identity.name || "Motorista", photoURL: identity.profilePhotoURL || "", companyId: company, companyName: companyLabel(state.company), simulatorId: await env.ports.simulatorOfCompany(state.company), company: state.company };
}

/** Gestor da empresa (dono ou administrador); a marca de Sênior também vale, como nas demais regras da NVU. */
export async function loadManagedCompany(db: DB, tx: Tx, context: Context, companyId: string) {
  const state = await requireCompanyManager(db, tx, context, companyId);
  return state;
}

export const memberFrom = (loaded: Loaded, extra: Partial<Member> = {}): Member => ({
  uid: loaded.uid, name: loaded.name, photoURL: loaded.photoURL, companyId: loaded.companyId, companyName: loaded.companyName, team: "", representative: false,
  response: "pending", acceptedVersion: 0, presenceVersion: 0, presenceAtMs: 0, vehicle: null, ...extra,
});

/** Gestores ativos da empresa (para avisos de autorização). Leitura fora de transação, no máximo 20. */
export async function managersOf(db: DB, companyId: string): Promise<string[]> {
  const company = (await db.collection("frotas").doc(companyId).get()).data() || {};
  const rows = await db.collection("companyMembers").where("companyId", "==", companyId).where("status", "==", "active").limit(200).get();
  const ids = new Set<string>([text(company.ownerId), text(company.userId)]);
  rows.docs.forEach(row => { const roles = [...(Array.isArray(row.get("roles")) ? row.get("roles") : []), row.get("role")]; if (roles.some(r => r === "admin" || r === "owner")) ids.add(text(row.get("userId"))); });
  ids.delete("");
  return [...ids].slice(0, 20);
}

/** Aviso ao usuário (best effort: uma falha de aviso nunca desfaz a ação). O id é fixo por tipo+competição+versão, então repetir não duplica. */
export async function notify(db: DB, env: Env, userIds: string[], payload: { type: string; competitionId: string; refKey?: string; title: string; message: string; companyId?: string; target?: "driver" | "corporate" }): Promise<void> {
  const key = payload.refKey || payload.competitionId;
  await Promise.all([...new Set(userIds.filter(Boolean))].map(userId => db.collection("notifications").doc(`${payload.type}_${key}_${userId}`).set({
    userId, companyId: payload.companyId || "", targetProfile: payload.target || "driver", type: payload.type, title: payload.title, message: payload.message,
    titulo: payload.title, mensagem: payload.message, tipo: payload.type, metadata: { competitionId: payload.competitionId },
    dedupeKey: `${payload.type}_${key}`, schemaVersion: 3, read: false, lida: false, createdAt: env.stamp, createdAtIso: new Date(env.now).toISOString(),
  }, { merge: false }).catch(() => undefined)));
}

// ───────────────────────── Passes dentro de transações ─────────────────────────
export type PassSnap = { ref: FirebaseFirestore.DocumentReference; data: Data; exists: boolean };
export const passRef = (db: DB, passId: string) => db.collection(COMPETITION_PASSES).doc(passId);
export const passLike = (data: Data): PassLike => ({ state: data.state === "reserved" || data.state === "used" ? data.state : "available", competitionId: text(data.competitionId) || null });

export function writePassMove(tx: Tx, ref: FirebaseFirestore.DocumentReference, current: Data, move: "reserve" | "consume" | "release", competitionId: string, env: Env): boolean {
  const like = passLike(current);
  const result = move === "reserve" ? reservePass(like, competitionId) : move === "consume" ? consumePass(like, competitionId) : releasePass(like, competitionId);
  if (!result.changed) return false;
  const patch: Data = { state: result.next.state, competitionId: result.next.competitionId, updatedAtMs: env.now };
  if (move === "reserve") patch.reservedAtMs = env.now;
  if (move === "consume") patch.usedAtMs = env.now;
  if (move === "release") { patch.reservedAtMs = 0; patch.releasedAtMs = env.now; }
  tx.update(ref, patch);
  return true;
}
