import { doc, onSnapshot, type Unsubscribe } from "firebase/firestore";
import { auth, db, functions } from "../lib/firebase";
import { httpsCallable } from "../lib/regionalCallable";

export type ArenaBetaTargetType = "driver" | "company";
export type ArenaBetaPassStatus = "active" | "revoked";

export type ArenaBetaTarget = { id: string; type: ArenaBetaTargetType; name: string; email: string; photoURL?: string; companyName?: string; companyId?: string };
export type ArenaBetaPassRecord = {
  id: string; targetType: ArenaBetaTargetType; targetId: string; targetName: string; targetEmail: string;
  status: ArenaBetaPassStatus; createdAtMs: number; grantedAtMs: number; grantedBy: string;
  revokedAtMs: number; revokedBy: string; revocationNote: string; note: string; updatedAtMs: number; version: 1;
};
export type ArenaBetaAuditRecord = {
  id: string; passId: string; targetType: ArenaBetaTargetType; targetId: string; targetName: string;
  action: "granted" | "regranted" | "revoked"; actorId: string; note: string; createdAtMs: number;
};
export type ArenaAccessProfile =
  | { type: "driver" }
  | { type: "company"; companyId: string };

type ListResponse = { success: true; passes: ArenaBetaPassRecord[]; audits: ArenaBetaAuditRecord[] };
type SearchResponse = { success: true; targets: ArenaBetaTarget[]; nextCursor?: string | null };

const call = async <T,>(name: string, data: Record<string, unknown>, timeout = 30_000): Promise<T> => {
  const result = await httpsCallable<Record<string, unknown>, T>(functions, name, { timeout })(data);
  return result.data;
};

/**
 * Este valor apenas indica o perfil selecionado na interface.
 * O servidor valida novamente o UID ou o vínculo de gestão e o passe correspondente.
 */
export function getArenaAccessProfile(): ArenaAccessProfile {
  const uid = auth.currentUser?.uid || "";
  if (uid) {
    try {
      const role =
        localStorage.getItem("nvu.session.v5.active-role." + uid) ||
        localStorage.getItem("activeRole") ||
        "";
      const companyId =
        localStorage.getItem("nvu.session.v5.active-company." + uid) ||
        localStorage.getItem("activeCompanyId") ||
        "";
      if (role === "admin" && companyId.trim()) return { type: "company", companyId: companyId.trim() };
    } catch {
      // Sem preferência local confiável, o padrão seguro é o passe individual.
    }
  }
  return { type: "driver" };
}

export const arenaBetaAccessService = {
  subscribeAccess(
    targetType: ArenaBetaTargetType,
    targetId: string,
    handlers: { onData: (pass: ArenaBetaPassRecord | null) => void; onError: (error: unknown) => void },
  ): Unsubscribe {
    return onSnapshot(
      doc(db, "arena_beta_access", targetType, "targets", targetId),
      (snapshot) => {
        handlers.onData(
          snapshot.exists()
            ? ({
                id: snapshot.id,
                targetType,
                targetId,
                ...(snapshot.data() as Omit<ArenaBetaPassRecord, "id" | "targetType" | "targetId">),
              } as ArenaBetaPassRecord)
            : null,
        );
      },
      handlers.onError,
    );
  },
  list(): Promise<ListResponse> {
    return call<ListResponse>("listArenaBetaPasses", {});
  },
  searchTargets(targetType: ArenaBetaTargetType, query: string): Promise<SearchResponse> {
    return call<SearchResponse>("searchArenaBetaTargets", { targetType, query });
  },
  browseTargets(targetType: ArenaBetaTargetType, query = "", cursor = ""): Promise<SearchResponse> {
    return call<SearchResponse>("searchArenaBetaTargets", { targetType, query, browse: true, cursor });
  },
  grant(targetType: ArenaBetaTargetType, targetId: string, note = ""): Promise<{ success: true; action: "granted" | "regranted"; passId: string }> {
    return call("grantArenaBetaPass", { targetType, targetId, note });
  },
  revoke(targetType: ArenaBetaTargetType, targetId: string, note = ""): Promise<{ success: true }> {
    return call("revokeArenaBetaPass", { targetType, targetId, note });
  },
};
