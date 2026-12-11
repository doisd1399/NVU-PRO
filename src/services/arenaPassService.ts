import {
  collection,
  doc,
  endAt,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  startAt,
  where,
  type Unsubscribe,
} from "firebase/firestore";
import { auth, db } from "../lib/firebase";

export type ArenaPassTargetType = "driver" | "company";
export type ArenaPassStatus = "active" | "revoked";

export type ArenaPassTarget = {
  id: string;
  type: ArenaPassTargetType;
  name: string;
  email: string;
};

export type ArenaPassRecord = {
  id: string;
  targetType: ArenaPassTargetType;
  targetId: string;
  targetName: string;
  targetEmail: string;
  environment: "beta";
  status: ArenaPassStatus;
  createdAt?: unknown;
  grantedAt?: unknown;
  grantedBy: string;
  revokedAt?: unknown;
  revokedBy?: string | null;
  note?: string;
  updatedAt?: unknown;
  version: 1;
};

export type ArenaPassAuditRecord = {
  id: string;
  passId: string;
  targetType: ArenaPassTargetType;
  targetId: string;
  targetName: string;
  action: "granted" | "regranted" | "revoked";
  actorId: string;
  createdAt?: unknown;
};

const PASSES_COLLECTION = "arena_access_passes";
const AUDIT_COLLECTION = "arena_access_pass_audits";

const clean = (value: unknown) => String(value ?? "").trim();

const isActiveRecord = (data: Record<string, any>) => {
  const status = clean(data.status || data.situacao || "active").toLowerCase();
  return (
    ["active", "approved", "ativo", ""].includes(status) &&
    data.deleted !== true &&
    data.softDeleted !== true &&
    data.excluida !== true &&
    data.excluido !== true
  );
};

const isDriverRecord = (data: Record<string, any>) => {
  const role = clean(data.role).toLowerCase();
  const roles = Array.isArray(data.roles)
    ? data.roles.map((item: unknown) => clean(item).toLowerCase())
    : [];
  // Contas antigas sem campos de papel são motoristas por padrão no NVU.
  return (
    role === "driver" ||
    roles.includes("driver") ||
    (!role && roles.length === 0)
  );
};

const toTarget = (
  type: ArenaPassTargetType,
  id: string,
  data: Record<string, any>,
): ArenaPassTarget => {
  const firstName = clean(data.firstName || data.nome);
  const lastName = clean(data.lastName || data.sobrenome);
  const name =
    clean(
      type === "company"
        ? data.companyName || data.name || data.nome
        : data.name || data.displayName || data.nome,
    ) ||
    [firstName, lastName].filter(Boolean).join(" ") ||
    clean(data.email) ||
    id;

  return {
    id,
    type,
    name,
    email: clean(
      type === "company"
        ? data.ownerEmail || data.email
        : data.email,
    ).toLowerCase(),
  };
};

export function getArenaPassId(
  targetType: ArenaPassTargetType,
  targetId: string,
): string {
  const normalizedId = clean(targetId);
  if (!normalizedId || normalizedId.includes("/")) {
    throw new Error("Identificação inválida para concessão do passe.");
  }
  return targetType + "_" + encodeURIComponent(normalizedId);
}

/**
 * Busca empresas por nome/ID e motoristas por nome, e-mail ou UID.
 * As consultas são limitadas para evitar baixar a base inteira do NVU.
 */
export async function searchArenaPassTargets(
  targetType: ArenaPassTargetType,
  searchTerm: string,
): Promise<ArenaPassTarget[]> {
  const term = clean(searchTerm);
  if (term.length < 2) return [];

  const records = new Map<string, ArenaPassTarget>();

  const addSnapshot = (
    snapshot: { docs: Array<{ id: string; data: () => Record<string, any> }> },
  ) => {
    snapshot.docs.forEach((document) => {
      const data = document.data();
      if (
        isActiveRecord(data) &&
        (targetType !== "driver" || isDriverRecord(data))
      ) {
        records.set(document.id, toTarget(targetType, document.id, data));
      }
    });
  };

  if (targetType === "company") {
    if (!term.includes("/")) {
      const exact = await getDoc(doc(db, "frotas", term));
      if (exact.exists() && isActiveRecord(exact.data())) {
        records.set(exact.id, toTarget("company", exact.id, exact.data()));
      }
    }

    const snapshot = await getDocs(
      query(
        collection(db, "frotas"),
        orderBy("companyName"),
        startAt(term),
        endAt(term + "\uf8ff"),
        limit(15),
      ),
    );
    addSnapshot(snapshot);
    return Array.from(records.values()).slice(0, 15);
  }

  if (!term.includes("/")) {
    const exact = await getDoc(doc(db, "users", term));
    if (
      exact.exists() &&
      isActiveRecord(exact.data()) &&
      isDriverRecord(exact.data())
    ) {
      records.set(exact.id, toTarget("driver", exact.id, exact.data()));
    }
  }

  if (term.includes("@")) {
    const byEmail = await getDocs(
      query(
        collection(db, "users"),
        where("email", "==", term.toLowerCase()),
        limit(10),
      ),
    );
    addSnapshot(byEmail);
  } else {
    const nameQueries = await Promise.all([
      getDocs(
        query(
          collection(db, "users"),
          orderBy("name"),
          startAt(term),
          endAt(term + "\uf8ff"),
          limit(10),
        ),
      ).catch(() => null),
      getDocs(
        query(
          collection(db, "users"),
          orderBy("firstName"),
          startAt(term),
          endAt(term + "\uf8ff"),
          limit(10),
        ),
      ).catch(() => null),
    ]);

    nameQueries.forEach((snapshot) => {
      if (snapshot) addSnapshot(snapshot);
    });
  }

  return Array.from(records.values()).slice(0, 15);
}

export function subscribeArenaPasses(
  onData: (passes: ArenaPassRecord[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(
      collection(db, PASSES_COLLECTION),
      orderBy("updatedAt", "desc"),
      limit(300),
    ),
    (snapshot) => {
      onData(
        snapshot.docs.map((document) => ({
          id: document.id,
          ...(document.data() as Omit<ArenaPassRecord, "id">),
        })),
      );
    },
    onError,
  );
}

export function subscribeArenaPassAudits(
  onData: (events: ArenaPassAuditRecord[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(
      collection(db, AUDIT_COLLECTION),
      orderBy("createdAt", "desc"),
      limit(50),
    ),
    (snapshot) => {
      onData(
        snapshot.docs.map((document) => ({
          id: document.id,
          ...(document.data() as Omit<ArenaPassAuditRecord, "id">),
        })),
      );
    },
    onError,
  );
}

export async function grantArenaPass(
  target: ArenaPassTarget,
  note = "",
): Promise<void> {
  const actorId = auth.currentUser?.uid;
  if (!actorId) throw new Error("Sua sessão expirou. Entre novamente.");

  const passId = getArenaPassId(target.type, target.id);
  const targetName = clean(target.name).slice(0, 160) || target.id;
  const passRef = doc(db, PASSES_COLLECTION, passId);
  const auditRef = doc(collection(db, AUDIT_COLLECTION));

  await runTransaction(db, async (transaction) => {
    const current = await transaction.get(passRef);
    const currentData = current.exists()
      ? (current.data() as Record<string, any>)
      : null;

    if (currentData?.status === "active") {
      throw new Error("Este usuário já possui um passe Beta ativo.");
    }

    transaction.set(passRef, {
      id: passId,
      targetType: target.type,
      targetId: target.id,
      targetName,
      targetEmail: target.email || "",
      environment: "beta",
      status: "active",
      createdAt: currentData?.createdAt || serverTimestamp(),
      grantedAt: serverTimestamp(),
      grantedBy: actorId,
      revokedAt: null,
      revokedBy: null,
      note: clean(note).slice(0, 500),
      updatedAt: serverTimestamp(),
      version: 1,
    });

    transaction.set(auditRef, {
      id: auditRef.id,
      passId,
      targetType: target.type,
      targetId: target.id,
      targetName,
      action: currentData ? "regranted" : "granted",
      actorId,
      createdAt: serverTimestamp(),
    });
  });
}

export async function revokeArenaPass(passId: string): Promise<void> {
  const actorId = auth.currentUser?.uid;
  if (!actorId) throw new Error("Sua sessão expirou. Entre novamente.");

  const passRef = doc(db, PASSES_COLLECTION, passId);
  const auditRef = doc(collection(db, AUDIT_COLLECTION));

  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(passRef);
    if (!snapshot.exists()) {
      throw new Error("Passe não encontrado.");
    }

    const current = snapshot.data() as Record<string, any>;
    if (current.status !== "active") {
      throw new Error("Este passe já está revogado.");
    }

    transaction.update(passRef, {
      status: "revoked",
      revokedAt: serverTimestamp(),
      revokedBy: actorId,
      updatedAt: serverTimestamp(),
    });

    transaction.set(auditRef, {
      id: auditRef.id,
      passId,
      targetType: current.targetType,
      targetId: current.targetId,
      targetName: current.targetName,
      action: "revoked",
      actorId,
      createdAt: serverTimestamp(),
    });
  });
}

/**
 * Ponto único de validação para a futura entrada da Arena.
 * A conta de motorista consulta apenas seu passe individual; a conta
 * empresarial consulta apenas o passe da empresa. Não há herança automática.
 */
export async function hasArenaBetaAccess(
  targetType: ArenaPassTargetType,
  targetId: string,
): Promise<boolean> {
  const passId = getArenaPassId(targetType, targetId);
  const snapshot = await getDoc(doc(db, PASSES_COLLECTION, passId));
  if (!snapshot.exists()) return false;

  const pass = snapshot.data() as Record<string, any>;
  return (
    pass.status === "active" &&
    pass.environment === "beta" &&
    pass.targetType === targetType &&
    pass.targetId === targetId
  );
}
