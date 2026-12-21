import * as functions from "firebase-functions/v1";
import * as admin from "./firebaseAdmin";
import { CALLABLE_REGIONS, isWarmPing } from "./callableRegions";
import { hasSeniorClaim } from "./authorization";
import { accountUsable, companyUsable, requireCompanyManager } from "./companyAccess";
import { requireActiveSenior } from "./seniorAccountCommands";
import type { Context, DB } from "./competitionShared";
import { driverDisplayIdentity } from "./driverDisplayIdentity";

if (!admin.apps.length) admin.initializeApp();
const db = admin.firestore();

type TargetType = "driver" | "company";
type RecordData = Record<string, any>;
type Target = { id: string; type: TargetType; name: string; email: string; photoURL?: string; companyName?: string; companyId?: string };

const PASS_ROOT = "arena_beta_access";
const AUDIT_COLLECTION = "arena_beta_access_audits";
const SCHEMA = "arena_beta_access_v1";
const clean = (value: unknown) => String(value ?? "").trim();
const asRecord = (value: unknown): RecordData =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as RecordData) : {};

function readTargetType(value: unknown): TargetType {
  if (value !== "driver" && value !== "company") {
    throw new functions.https.HttpsError("invalid-argument", "Escolha Motorista ou Empresa.");
  }
  return value;
}

function readTargetId(value: unknown): string {
  const id = clean(value);
  if (!id || id.length > 180 || id === "." || id === ".." || /[\/\0]/.test(id)) {
    throw new functions.https.HttpsError("invalid-argument", "Identificação do cadastro inválida.");
  }
  return id;
}

function isActiveAccountRecord(data: RecordData): boolean {
  const status = clean(data.status || data.accountStatus || "active").toLowerCase();
  return (
    accountUsable(data) &&
    !["pending", "rejected", "inactive", "suspended", "blocked", "disabled", "deleted", "archived"].includes(status) &&
    data.deleted !== true &&
    data.softDeleted !== true &&
    data.isDeleted !== true
  );
}

function isActiveCompanyRecord(data: RecordData): boolean {
  const status = clean(data.status || "active").toLowerCase();
  return (
    companyUsable(data) &&
    !["pending", "rejected", "inactive", "suspended", "blocked", "disabled", "deleted", "archived"].includes(status) &&
    data.deleted !== true &&
    data.softDeleted !== true &&
    data.isDeleted !== true
  );
}

function isDriverProfile(data: RecordData): boolean {
  const role = clean(data.role).toLowerCase();
  const roles = Array.isArray(data.roles) ? data.roles.map((item: unknown) => clean(item).toLowerCase()) : [];
  return data.driverProfileEnabled === true || role === "driver" || roles.includes("driver") || Boolean(clean(data.companyId));
}

/** Listing rule of the Senior picker: "Empresas ativas" of the Painel Sênior (explicit active/approved status). */
function isListedCompanyRecord(data: RecordData): boolean {
  return isActiveCompanyRecord(data) && ["active", "approved", "ativo"].includes(clean(data.status || data.situacao || data.state || "active").toLowerCase());
}

/** Only drivers linked to a company are listed; granting and access checks keep their own rules. */
function isListedDriverRecord(data: RecordData): boolean {
  return isActiveAccountRecord(data) && isDriverProfile(data) && Boolean(clean(data.companyId));
}

/** Same photo the public profile shows (approved identity photo first), https only. */
function displayPhoto(type: TargetType, id: string, data: RecordData): string {
  const photo = type === "driver"
    ? driverDisplayIdentity({ ...data, id }).profilePhotoURL
    : clean(data.logoUrl || data.logoURL || data.companyLogoURL || data.companyLogoUrl || data.logo);
  return /^https:\/\//i.test(photo) ? photo.slice(0, 2048) : "";
}

function targetFromData(type: TargetType, id: string, data: RecordData): Target {
  const firstName = clean(data.firstName || data.nome);
  const lastName = clean(data.lastName || data.sobrenome);
  const name =
    clean(type === "company" ? data.companyName || data.name || data.nome : data.name || data.displayName || data.nome) ||
    [firstName, lastName].filter(Boolean).join(" ") ||
    clean(data.email) ||
    id;
  return {
    id,
    type,
    name: name.slice(0, 160),
    email: clean(type === "company" ? data.ownerEmail || data.email : data.email).toLowerCase().slice(0, 254),
  };
}

function passRef(database: DB, type: TargetType, targetId: string) {
  return database.collection(PASS_ROOT).doc(type).collection("targets").doc(targetId);
}

function passIsActive(data: RecordData | undefined, type: TargetType, targetId: string): boolean {
  return Boolean(data && data.schema === SCHEMA && data.targetType === type && data.targetId === targetId && data.status === "active");
}

function toMillis(value: unknown): number {
  if (!value) return 0;
  const candidate = value as { toMillis?: () => number; seconds?: number };
  if (typeof candidate.toMillis === "function") return candidate.toMillis();
  if (typeof candidate.seconds === "number") return candidate.seconds * 1000;
  const parsed = value instanceof Date ? value.getTime() : Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function passView(type: TargetType, id: string, data: RecordData) {
  return {
    id: type + "_" + encodeURIComponent(id),
    targetType: type,
    targetId: id,
    targetName: clean(data.targetName),
    targetEmail: clean(data.targetEmail),
    status: data.status === "revoked" ? "revoked" : "active",
    createdAtMs: toMillis(data.createdAt),
    grantedAtMs: toMillis(data.grantedAt),
    grantedBy: clean(data.grantedBy),
    revokedAtMs: toMillis(data.revokedAt),
    revokedBy: clean(data.revokedBy),
    revocationNote: clean(data.revocationNote),
    note: clean(data.note),
    updatedAtMs: toMillis(data.updatedAt),
    version: 1,
  };
}

function auditView(id: string, data: RecordData) {
  return {
    id,
    passId: clean(data.passId),
    targetType: data.targetType === "company" ? "company" : "driver",
    targetId: clean(data.targetId),
    targetName: clean(data.targetName),
    action: data.action === "revoked" || data.action === "regranted" ? data.action : "granted",
    actorId: clean(data.actorId),
    note: clean(data.note),
    createdAtMs: toMillis(data.createdAt),
  };
}

async function loadTarget(type: TargetType, id: string): Promise<Target> {
  const collectionName = type === "company" ? "frotas" : "users";
  const snapshot = await db.collection(collectionName).doc(id).get();
  if (!snapshot.exists) {
    throw new functions.https.HttpsError("not-found", type === "company" ? "Empresa não encontrada." : "Motorista não encontrado.");
  }
  const data = snapshot.data() || {};
  const usable = type === "company" ? isActiveCompanyRecord(data) : isActiveAccountRecord(data) && isDriverProfile(data);
  if (!usable) {
    throw new functions.https.HttpsError(
      "failed-precondition",
      type === "company" ? "A empresa não está ativa para receber um passe Beta." : "O cadastro não possui um perfil de motorista ativo.",
    );
  }
  return targetFromData(type, id, data);
}

/**
 * O perfil ativo vem do seletor da aplicação, mas não é autoridade:
 * a empresa é revalidada pelo vínculo de gestão e o motorista pelo UID autenticado.
 * Um passe de empresa nunca substitui o passe individual do motorista.
 */
export async function requireArenaBetaAccess(database: DB, context: Context, raw: unknown): Promise<void> {
  const uid = context.auth?.uid;
  if (!uid) throw new functions.https.HttpsError("unauthenticated", "Autenticação obrigatória.");
  if (hasSeniorClaim(context)) return;

  const profile = asRecord(asRecord(raw).arenaAccessProfile);
  const type = profile.type === "company" ? "company" : "driver";
  if (profile.type && profile.type !== "company" && profile.type !== "driver") {
    throw new functions.https.HttpsError("invalid-argument", "Perfil de acesso inválido.");
  }

  if (type === "company") {
    const companyId = readTargetId(profile.companyId);
    await database.runTransaction(async (transaction) => {
      await requireCompanyManager(database, transaction, context, companyId);
      const snapshot = await transaction.get(passRef(database, "company", companyId));
      if (!passIsActive(snapshot.data(), "company", companyId)) {
        throw new functions.https.HttpsError("permission-denied", "Esta empresa não possui um passe Beta ativo para a Arena.");
      }
    });
    return;
  }

  const userSnapshot = await database.collection("users").doc(uid).get();
  if (!userSnapshot.exists || !isActiveAccountRecord(userSnapshot.data() || {}) || !isDriverProfile(userSnapshot.data() || {})) {
    throw new functions.https.HttpsError("permission-denied", "O perfil do motorista não está ativo.");
  }
  const snapshot = await passRef(database, "driver", uid).get();
  if (!passIsActive(snapshot.data(), "driver", uid)) {
    throw new functions.https.HttpsError("permission-denied", "Este motorista não possui um passe Beta ativo para a Arena.");
  }
}

export const searchArenaBetaTargets = functions.region(...CALLABLE_REGIONS).https.onCall(async (raw: unknown, context: functions.https.CallableContext) => {
  if (isWarmPing(raw)) return { success: true, warm: true, targets: [] };
  await requireActiveSenior(context);
  const input = asRecord(raw);
  const type = readTargetType(input.targetType);
  const term = clean(input.query);
  // The Senior picker can browse without typing. Keep the legacy search
  // contract intact for already installed clients.
  if (input.browse === true) {
    if (term.length > 254) throw new functions.https.HttpsError("invalid-argument", "Pesquisa muito longa.");
    const cursor = input.cursor ? readTargetId(input.cursor) : "";
    const fold = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const words = fold(term).split(/\s+/).filter(Boolean);
    const collection = db.collection(type === "company" ? "frotas" : "users");
    const targets: Target[] = [];
    let nextCursor = cursor;
    let hasMore = false;
    // Bound reads per request, including when a filter matches no accounts.
    for (let round = 0; round < (words.length ? 3 : 1); round++) {
      const ordered = collection.orderBy(admin.firestore.FieldPath.documentId());
      const page = await (nextCursor ? ordered.startAfter(nextCursor) : ordered).limit(100).get();
      hasMore = page.size === 100;
      for (const snapshot of page.docs) {
        nextCursor = snapshot.id;
        const data = snapshot.data();
        if (!(type === "company" ? isListedCompanyRecord(data) : isListedDriverRecord(data))) continue;
        const target = targetFromData(type, snapshot.id, data);
        target.companyId = type === "driver" ? clean(data.companyId) : snapshot.id;
        target.companyName = type === "driver" ? clean(data.companyName || data.fleetName).slice(0, 160) : target.name;
        target.photoURL = displayPhoto(type, snapshot.id, data);
        if (!words.every(word => fold([target.name, target.email, target.id].join(" ")).includes(word))) continue;
        targets.push(target);
      }
      if (!hasMore || targets.length >= 50) break;
    }
    // Resolve missing company labels using the authoritative company records.
    const missing = [...new Set(targets.filter(t => t.type === "driver" && !t.companyName && t.companyId && !/[\/\0]/.test(t.companyId)).map(t => t.companyId!))];
    if (missing.length) {
      const companies = await db.getAll(...missing.map(id => db.collection("frotas").doc(id)));
      const names = new Map(companies.map(row => [row.id, clean(row.data()?.companyName || row.data()?.name).slice(0, 160)]));
      targets.forEach(t => { if (!t.companyName && t.companyId) t.companyName = names.get(t.companyId) || ""; });
    }
    targets.sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" }));
    return { success: true, targets, nextCursor: hasMore ? nextCursor : null };
  }
  if (term.length < 2) {
    throw new functions.https.HttpsError("invalid-argument", "Digite pelo menos dois caracteres para pesquisar.");
  }

  const results = new Map<string, Target>();
  const addCompany = (snapshot: FirebaseFirestore.QueryDocumentSnapshot) => {
    const data = snapshot.data();
    if (isListedCompanyRecord(data)) results.set(snapshot.id, { ...targetFromData("company", snapshot.id, data), photoURL: displayPhoto("company", snapshot.id, data) });
  };
  const addDriver = (snapshot: FirebaseFirestore.QueryDocumentSnapshot) => {
    const data = snapshot.data();
    if (isListedDriverRecord(data)) results.set(snapshot.id, { ...targetFromData("driver", snapshot.id, data), companyId: clean(data.companyId), photoURL: displayPhoto("driver", snapshot.id, data) });
  };

  if (type === "company") {
    if (!term.includes("/")) {
      const exact = await db.collection("frotas").doc(term).get();
      if (exact.exists && isListedCompanyRecord(exact.data() || {})) {
        results.set(exact.id, { ...targetFromData("company", exact.id, exact.data() || {}), photoURL: displayPhoto("company", exact.id, exact.data() || {}) });
      }
    }
    const byName = await db.collection("frotas").orderBy("companyName").startAt(term).endAt(term + "\uf8ff").limit(15).get();
    byName.docs.forEach(addCompany);
  } else if (term.includes("@")) {
    const byEmail = await db.collection("users").where("email", "==", term.toLowerCase()).limit(15).get();
    byEmail.docs.forEach(addDriver);
  } else {
    if (!term.includes("/")) {
      const exact = await db.collection("users").doc(term).get();
      if (exact.exists && isListedDriverRecord(exact.data() || {})) {
        results.set(exact.id, { ...targetFromData("driver", exact.id, exact.data() || {}), companyId: clean(exact.get("companyId")), photoURL: displayPhoto("driver", exact.id, exact.data() || {}) });
      }
    }
    const [byName, byFirstName] = await Promise.all([
      db.collection("users").orderBy("name").startAt(term).endAt(term + "\uf8ff").limit(12).get().catch(() => null),
      db.collection("users").orderBy("firstName").startAt(term).endAt(term + "\uf8ff").limit(12).get().catch(() => null),
    ]);
    byName?.docs.forEach(addDriver);
    byFirstName?.docs.forEach(addDriver);
  }

  return { success: true, targets: Array.from(results.values()).slice(0, 15) };
});

export const listArenaBetaPasses = functions.region(...CALLABLE_REGIONS).https.onCall(async (raw: unknown, context: functions.https.CallableContext) => {
  if (isWarmPing(raw)) return { success: true, warm: true, passes: [], audits: [] };
  await requireActiveSenior(context);
  const [drivers, companies, audits] = await Promise.all([
    db.collection(PASS_ROOT).doc("driver").collection("targets").orderBy("updatedAt", "desc").limit(250).get(),
    db.collection(PASS_ROOT).doc("company").collection("targets").orderBy("updatedAt", "desc").limit(250).get(),
    db.collection(AUDIT_COLLECTION).orderBy("createdAt", "desc").limit(50).get(),
  ]);
  const passes = [
    ...drivers.docs.map((snapshot) => passView("driver", snapshot.id, snapshot.data())),
    ...companies.docs.map((snapshot) => passView("company", snapshot.id, snapshot.data())),
  ].sort((a, b) => b.updatedAtMs - a.updatedAtMs).slice(0, 300);
  return {
    success: true,
    passes,
    audits: audits.docs.map((snapshot) => auditView(snapshot.id, snapshot.data())),
  };
});

export const grantArenaBetaPass = functions.region(...CALLABLE_REGIONS).https.onCall(async (raw: unknown, context: functions.https.CallableContext) => {
  if (isWarmPing(raw)) return { success: true, warm: true };
  const actor = await requireActiveSenior(context);
  const input = asRecord(raw);
  const type = readTargetType(input.targetType);
  const targetId = readTargetId(input.targetId);
  const target = await loadTarget(type, targetId);
  const note = clean(input.note).slice(0, 500);
  const reference = passRef(db, type, targetId);
  const auditReference = db.collection(AUDIT_COLLECTION).doc();
  let action: "granted" | "regranted" = "granted";

  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    const previous = snapshot.exists ? snapshot.data() || {} : null;
    if (previous?.status === "active") {
      throw new functions.https.HttpsError("already-exists", "Este perfil já possui um passe Beta ativo.");
    }
    action = previous ? "regranted" : "granted";
    const stamp = admin.firestore.FieldValue.serverTimestamp();
    const passId = type + "_" + encodeURIComponent(targetId);
    transaction.set(reference, {
      schema: SCHEMA,
      id: passId,
      targetType: type,
      targetId,
      targetName: target.name,
      targetEmail: target.email,
      status: "active",
      createdAt: previous?.createdAt || stamp,
      grantedAt: stamp,
      grantedBy: actor.uid,
      revokedAt: null,
      revokedBy: null,
      revocationNote: "",
      note,
      updatedAt: stamp,
      version: 1,
    });
    transaction.create(auditReference, {
      passId,
      targetType: type,
      targetId,
      targetName: target.name,
      action,
      actorId: actor.uid,
      note,
      createdAt: stamp,
    });
  });

  return { success: true, action, passId: type + "_" + encodeURIComponent(targetId) };
});

export const revokeArenaBetaPass = functions.region(...CALLABLE_REGIONS).https.onCall(async (raw: unknown, context: functions.https.CallableContext) => {
  if (isWarmPing(raw)) return { success: true, warm: true };
  const actor = await requireActiveSenior(context);
  const input = asRecord(raw);
  const type = readTargetType(input.targetType);
  const targetId = readTargetId(input.targetId);
  const reason = clean(input.note || input.reason).slice(0, 500);
  const reference = passRef(db, type, targetId);
  const auditReference = db.collection(AUDIT_COLLECTION).doc();

  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists) throw new functions.https.HttpsError("not-found", "Passe Beta não encontrado.");
    const current = snapshot.data() || {};
    if (current.status !== "active") {
      throw new functions.https.HttpsError("failed-precondition", "Este passe já está revogado.");
    }
    const stamp = admin.firestore.FieldValue.serverTimestamp();
    const passId = type + "_" + encodeURIComponent(targetId);
    transaction.update(reference, {
      status: "revoked",
      revokedAt: stamp,
      revokedBy: actor.uid,
      revocationNote: reason,
      updatedAt: stamp,
    });
    transaction.create(auditReference, {
      passId,
      targetType: type,
      targetId,
      targetName: clean(current.targetName),
      action: "revoked",
      actorId: actor.uid,
      note: reason,
      createdAt: stamp,
    });
  });

  return { success: true };
});
