import { queryPrivateUsers } from "./privateUserProfiles";
import type { User as FirebaseAuthUser } from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  setDoc,
  where,
  writeBatch,
  type DocumentReference,
} from "firebase/firestore";
import { legacyNotificationCompatibility } from "../config/legacyNotifications";
import { auth, db } from "../lib/firebase";
import {
  approvedApplicationField,
  resolveCanonicalProfileName,
  selectNewestApprovedApplication,
  type IdentityApplication,
} from "../lib/canonicalIdentity";
import { resolvePersistedUserProfilePhoto } from "../lib/profilePhotoRecovery";

interface UserDocumentRecord {
  id: string;
  data: Record<string, any>;
}

interface ReferenceMigrationSpec {
  collectionName: string;
  fields: string[];
}

const REFERENCE_MIGRATIONS: ReferenceMigrationSpec[] = [
  { collectionName: "trabalhos", fields: ["motoristaId", "driverId"] },
  { collectionName: "companyMembers", fields: ["userId"] },
  { collectionName: "notifications", fields: ["userId"] },
  ...(legacyNotificationCompatibility.resolveLegacy
    ? [{ collectionName: "notificacoes", fields: ["userId"] }]
    : []),
  {
    collectionName: "recruitment_applications",
    fields: ["userId", "approvedUserId"],
  },
  {
    collectionName: "jobDemands",
    fields: ["userId", "driverId", "requestedBy", "requestedById"],
  },
  {
    collectionName: "solicitacoes_motoristas",
    fields: ["motoristaId", "adminId"],
  },
  {
    collectionName: "historico_viagens",
    fields: ["motoristaId", "driverId", "userId"],
  },
  { collectionName: "frotas", fields: ["ownerId", "userId"] },
];

function hasUsefulValue(value: unknown) {
  if (value == null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value as object).length > 0;
  return true;
}

function scoreUserDocument(record: UserDocumentRecord, canonicalUid: string) {
  const data = record.data;
  let score = record.id === canonicalUid ? 100 : 0;
  if (data.status === "active") score += 30;
  if (data.role === "admin" || data.roles?.includes?.("admin")) score += 25;
  if (hasUsefulValue(data.companyId)) score += 15;
  if (hasUsefulValue(data.profilePhotoURL)) score += 12;
  if (hasUsefulValue(data.name) && data.name !== "Motorista") score += 10;
  if (hasUsefulValue(data.memberships)) score += 8;
  if (hasUsefulValue(data.whatsapp)) score += 3;
  return score;
}

function mergeUsefulDocuments(records: UserDocumentRecord[], canonicalUid: string) {
  const sorted = [...records].sort(
    (a, b) => scoreUserDocument(a, canonicalUid) - scoreUserDocument(b, canonicalUid),
  );
  const merged: Record<string, any> = {};

  for (const record of sorted) {
    for (const [key, value] of Object.entries(record.data)) {
      if (hasUsefulValue(value)) merged[key] = value;
    }
  }

  const roles = new Set<string>();
  const memberships: Record<string, any> = {};
  for (const record of records) {
    const role = record.data.role;
    if (role === "admin" || role === "driver" || role === "senior") {
      roles.add(role);
    }
    if (Array.isArray(record.data.roles)) {
      record.data.roles.forEach((item: unknown) => {
        if (item === "admin" || item === "driver" || item === "senior") {
          roles.add(item);
        }
      });
    }
    if (record.data.memberships && typeof record.data.memberships === "object") {
      Object.assign(memberships, record.data.memberships);
    }
  }

  return { merged, roles, memberships };
}

async function commitUpdatesInChunks(
  updates: Array<{ ref: DocumentReference; data: Record<string, unknown> }>,
) {
  const CHUNK_SIZE = 350;
  for (let index = 0; index < updates.length; index += CHUNK_SIZE) {
    const batch = writeBatch(db);
    for (const update of updates.slice(index, index + CHUNK_SIZE)) {
      batch.update(update.ref, update.data);
    }
    await batch.commit();
  }
}

async function migrateSimulatorMembers(oldUserId: string, canonicalUserId: string) {
  const snapshot = await getDocs(
    query(collection(db, "simulator_members"), where("userId", "==", oldUserId)),
  );

  const operations: Array<{
    oldRef: DocumentReference;
    newRef: DocumentReference;
    data: Record<string, unknown>;
  }> = [];

  snapshot.docs.forEach((memberDocument) => {
    const data = memberDocument.data();
    const companyId = typeof data.companyId === "string" ? data.companyId : "";
    if (!companyId) return;
    operations.push({
      oldRef: memberDocument.ref,
      newRef: doc(db, "simulator_members", `${canonicalUserId}_${companyId}`),
      data: { ...data, userId: canonicalUserId },
    });
  });

  for (let index = 0; index < operations.length; index += 180) {
    const batch = writeBatch(db);
    for (const operation of operations.slice(index, index + 180)) {
      batch.set(operation.newRef, operation.data, { merge: true });
      batch.delete(operation.oldRef);
    }
    await batch.commit();
  }
}

async function migrateUserReferences(oldUserId: string, canonicalUserId: string) {
  // Keep updates isolated by collection. A legacy reference in a protected
  // collection must never make the authorized companyMembers migration fail.
  const updateMapsByCollection = new Map<
    string,
    Map<string, { ref: DocumentReference; data: Record<string, unknown> }>
  >();
  const failures: Array<{ collectionName: string; field: string; error: unknown }> = [];

  // Cada consulta é independente e já isola o próprio erro: feitas em paralelo, a migração leva o tempo da mais lenta
  // (antes, ~15 consultas em fila bastavam para estourar o limite de login em rede móvel).
  const lookups = REFERENCE_MIGRATIONS.flatMap((migration) => migration.fields.map((field) => ({ migration, field })));
  const results = await Promise.all(
    lookups.map(async ({ migration, field }) => {
      try {
        const snapshot = await getDocs(
          query(collection(db, migration.collectionName), where(field, "==", oldUserId)),
        );
        return { migration, field, snapshot, error: null as unknown };
      } catch (error) {
        return { migration, field, snapshot: null, error };
      }
    }),
  );
  for (const { migration, field, snapshot, error } of results) {
    if (!snapshot) {
      failures.push({ collectionName: migration.collectionName, field, error });
      continue;
    }
    const updateMap =
      updateMapsByCollection.get(migration.collectionName) || new Map();
    updateMapsByCollection.set(migration.collectionName, updateMap);
    snapshot.docs.forEach((referenceDocument) => {
      const existing = updateMap.get(referenceDocument.ref.path);
      updateMap.set(referenceDocument.ref.path, {
        ref: referenceDocument.ref,
        data: {
          ...(existing?.data ?? {}),
          [field]: canonicalUserId,
        },
      });
    });
  }

  try {
    await migrateSimulatorMembers(oldUserId, canonicalUserId);
  } catch (error) {
    failures.push({
      collectionName: "simulator_members",
      field: "userId/documentId",
      error,
    });
  }

  for (const [collectionName, updateMap] of updateMapsByCollection) {
    if (updateMap.size === 0) continue;
    try {
      await commitUpdatesInChunks(Array.from(updateMap.values()));
    } catch (error) {
      failures.push({
        collectionName,
        field: "commit",
        error,
      });
    }
  }

  failures.forEach((failure) => {
    console.warn(
      `[NVU Login] Migração pendente em ${failure.collectionName}.${failure.field}`,
      failure.error,
    );
  });

  return failures.length === 0;
}

async function loadApprovedIdentityApplication(
  userId: string,
  normalizedEmail: string,
): Promise<IdentityApplication | null> {
  const applications = new Map<string, IdentityApplication>();
  const identityQueries = [
    query(
      collection(db, "recruitment_applications"),
      where("userId", "==", userId),
    ),
    ...(auth.currentUser?.emailVerified ? [query(
      collection(db, "recruitment_applications"),
      where("email", "==", normalizedEmail),
    )] : []),
  ];

  const snapshots = await Promise.allSettled(
    identityQueries.map((identityQuery) => getDocs(identityQuery)),
  );

  snapshots.forEach((result) => {
    if (result.status !== "fulfilled") return;
    result.value.docs.forEach((applicationDocument) => {
      applications.set(applicationDocument.id, {
        id: applicationDocument.id,
        ...(applicationDocument.data() as IdentityApplication),
      });
    });
  });

  return selectNewestApprovedApplication(Array.from(applications.values()));
}

export async function unifyUserDocument(user: FirebaseAuthUser) {
  if (!user.uid || !user.email) {
    throw new Error("Usuário autenticado sem UID ou e-mail válido.");
  }

  const normalizedEmail = user.email.trim().toLowerCase();
  const emailCandidates = Array.from(
    new Set([normalizedEmail, user.email.trim()].filter(Boolean)),
  );

  // As três leituras abaixo não dependem uma da outra: rodar em paralelo corta a espera de login de várias idas e voltas
  // ao servidor para uma só (em rede móvel fraca, a soma delas passava do limite e a conta aparecia como "vínculo não confirmado").
  const [emailSnapshots, canonicalSnapshot, approvedIdentityApplication] = await Promise.all([
    // Only verified e-mail ownership can recover historical identity records.
    Promise.all(user.emailVerified ? emailCandidates.map((emailCandidate) => queryPrivateUsers({ email: emailCandidate })) : []),
    getDoc(doc(db, "users", user.uid)),
    loadApprovedIdentityApplication(user.uid, normalizedEmail),
  ]);

  const recordsById = new Map<string, UserDocumentRecord>();
  emailSnapshots.forEach((emailSnapshot) => {
    emailSnapshot.docs.forEach((userDocument) => {
      recordsById.set(userDocument.id, {
        id: userDocument.id,
        data: userDocument.data(),
      });
    });
  });
  if (canonicalSnapshot.exists()) {
    recordsById.set(user.uid, {
      id: user.uid,
      data: canonicalSnapshot.data(),
    });
  }

  const records = Array.from(recordsById.values());
  const canonicalRecord = recordsById.get(user.uid)?.data ?? null;
  const { merged, roles, memberships } = mergeUsefulDocuments(records, user.uid);
  const preservedProfilePhotoURL = resolvePersistedUserProfilePhoto(
    canonicalRecord,
    {
      profilePhotoURL: approvedApplicationField(
        approvedIdentityApplication,
        "applicationPhotoURL",
      ),
    },
    merged,
    ...records.map((record) => record.data),
  );
  const preservedAuthPhotoURL =
    (typeof user.photoURL === "string" && user.photoURL.trim()) ||
    (typeof merged.authPhotoURL === "string" && merged.authPhotoURL.trim()) ||
    null;

  if (roles.size === 0) roles.add("driver");
  // `companyMembers` is the authorization source of truth. A newly-created
  // users/{uid} document must therefore never self-assign admin/senior fields:
  // Firestore rules correctly reject that client-side privilege escalation.
  // Existing canonical authorization fields are preserved and memberships are
  // migrated separately below.
  const canonicalRole =
    canonicalRecord?.role === "admin" || canonicalRecord?.role === "senior"
      ? canonicalRecord.role
      : "driver";
  const canonicalRoles = Array.isArray(canonicalRecord?.roles)
    ? canonicalRecord.roles.filter(
        (role: unknown): role is string =>
          role === "admin" || role === "driver" || role === "senior",
      )
    : [];
  const finalRole = canonicalSnapshot.exists()
    ? canonicalRole
    : "driver";
  const finalRoles = canonicalSnapshot.exists()
    ? Array.from(new Set([...(canonicalRoles.length ? canonicalRoles : [canonicalRole])]))
    : ["driver"];

  if (Object.keys(memberships).length === 0 && merged.companyId) {
    memberships[merged.companyId] = {
      role: finalRole,
      roles: Array.from(roles),
      status: merged.status || (finalRole === "admin" ? "active" : "pending"),
    };
  }

  const hasActiveRecord = records.some((record) => record.data.status === "active");
  const finalStatus =
    canonicalSnapshot.exists() &&
    (canonicalRecord?.status === "active" ||
      canonicalRecord?.status === "pending" ||
      canonicalRecord?.status === "rejected")
      ? canonicalRecord.status
      : hasActiveRecord
        ? "active"
        : merged.status || "pending";

  const persistedCanonicalName =
    canonicalRecord && typeof canonicalRecord.name === "string"
      ? canonicalRecord.name.trim()
      : "";

  const finalUserData = {
    ...merged,
    id: user.uid,
    email: normalizedEmail,
    // Once the canonical users/{uid} document has a name, it is authoritative.
    // Approved applications, Google displayName and legacy duplicate documents
    // are initialization/recovery fallbacks only; they must not overwrite a
    // profile edit during login, resume or identity reconciliation.
    name:
      persistedCanonicalName ||
      resolveCanonicalProfileName({
        approvedApplication: approvedIdentityApplication,
        canonicalRecord,
        mergedRecord: merged,
        googleDisplayName: user.displayName,
        email: normalizedEmail,
      }),
    whatsapp:
      approvedApplicationField(approvedIdentityApplication, "whatsapp") ||
      merged.whatsapp ||
      "",
    authPhotoURL: preservedAuthPhotoURL,
    ...(preservedProfilePhotoURL && {
      profilePhotoURL: preservedProfilePhotoURL,
    }),
    role: finalRole,
    roles: finalRoles,
    status: finalStatus,
    memberships,
    canonicalUserId: user.uid,
    updatedAt: new Date().toISOString(),
  };

  // Do not write legacy authorization fields during canonical-user creation.
  // On first Google login, an old admin/driver document may be the only source
  // of profile metadata, but `/users/{uid}` creation is intentionally limited by
  // Firestore Rules. The active companyMembers rows below remain authoritative.
  const canonicalWriteData: Record<string, unknown> = {
    id: user.uid,
    email: finalUserData.email,
    name: finalUserData.name,
    authPhotoURL: finalUserData.authPhotoURL,
    ...(finalUserData.profilePhotoURL && {
      profilePhotoURL: finalUserData.profilePhotoURL,
    }),
    whatsapp: finalUserData.whatsapp,
    canonicalUserId: user.uid,
    updatedAt: finalUserData.updatedAt,
  };
  if (!canonicalSnapshot.exists()) {
    canonicalWriteData.role = "driver";
    canonicalWriteData.roles = ["driver"];
    canonicalWriteData.status = "active";
  }

  // The canonical document is saved before any legacy cleanup. A cleanup or
  // migration failure must never erase the only identity record.
  // Login may have started before an approval/profile edit. Re-read inside the
  // write transaction so a delayed Google reconciliation cannot restore the
  // older name/photo after the approval has committed.
  await runTransaction(db, async tx => {
    const userRef = doc(db, "users", user.uid);
    const latest = await tx.get(userRef);
    const current = latest.data() || {};
    const patch = { ...canonicalWriteData };
    if (latest.exists()) {
      delete patch.role; delete patch.roles; delete patch.status;
      if (typeof current.name === "string" && current.name.trim()) patch.name = current.name.trim();
      const latestPhoto = resolvePersistedUserProfilePhoto(current);
      if (latestPhoto) patch.profilePhotoURL = latestPhoto;
      if (current.profilePhotoSource === "user_edit" && typeof current.profilePhotoURL === "string")
        patch.profilePhotoURL = current.profilePhotoURL;
      if (typeof current.whatsapp === "string" && current.whatsapp.trim()) patch.whatsapp = current.whatsapp;
      const application = approvedIdentityApplication;
      // Repair the previous release's approved-but-still-Google identity once,
      // only for this account's exact current approved driver application.
      if (current.approvedIdentityVersion !== 2 && application?.type === "driver_application" &&
          application.userId === user.uid && application.id === current.approvedIdentityApplicationId &&
          application.id === current.currentRecruitmentApplicationId && current.currentRecruitmentStatus === "approved" &&
          application.companyId === current.currentRecruitmentCompanyId && application.isCurrent !== false &&
          !application.accessRevokedAt && !application.accessRevokedReason) {
        if (current.profileNameSource !== "user_edit" && typeof application.fullName === "string" && application.fullName.trim())
          Object.assign(patch, { name: application.fullName.trim(), profileNameSource: "recruitment_application", profileNameUpdatedAt: finalUserData.updatedAt });
        const formPhoto = approvedApplicationField(application, "applicationPhotoURL");
        if (current.profilePhotoSource !== "user_edit" && current.profileNameSource !== "user_edit" && formPhoto)
          Object.assign(patch, { profilePhotoURL: formPhoto, profilePhotoSource: "recruitment_application", profilePhotoUpdatedAt: finalUserData.updatedAt });
        patch.approvedIdentityVersion = 2;
      }
    }
    tx.set(userRef, patch, { merge: true });
    Object.assign(finalUserData, current, patch);
  });

  const duplicateIds = records
    .map((record) => record.id)
    .filter((id) => id !== user.uid);
  const migratedLegacyUserIds: string[] = [];
  const pendingLegacyUserIds: string[] = [];

  for (const oldUserId of duplicateIds) {
    const migrationComplete = await migrateUserReferences(oldUserId, user.uid);
    if (migrationComplete) {
      migratedLegacyUserIds.push(oldUserId);
      // Deleting a duplicate users document is optional cleanup. Normal users
      // are not allowed to delete arbitrary user documents, so this failure must
      // not turn a successful membership migration into a false login failure.
      try {
        await deleteDoc(doc(db, "users", oldUserId));
      } catch (cleanupError) {
        console.info(
          "[NVU Login] Documento legado mantido; referências já migradas.",
          { oldUserId, cleanupError },
        );
      }
    } else {
      pendingLegacyUserIds.push(oldUserId);
      try {
        await setDoc(
          doc(db, "users", oldUserId),
          {
            mergedInto: user.uid,
            canonicalUserId: user.uid,
            mergePending: true,
            updatedAt: new Date().toISOString(),
          },
          { merge: true },
        );
      } catch (markerError) {
        console.warn(
          "[NVU Login] Não foi possível marcar a migração legada como pendente.",
          { oldUserId, markerError },
        );
      }
    }
  }

  return {
    user: finalUserData,
    canonicalUserId: user.uid,
    legacyUserIds: duplicateIds,
    migratedLegacyUserIds,
    pendingLegacyUserIds,
    migrationComplete: pendingLegacyUserIds.length === 0,
  };
}
