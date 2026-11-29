import { useEffect, useState } from "react";
import { useSessionStore } from "../../context/AppContext";
import { auth } from "../../lib/firebase";

/** O perfil tem marca de Sênior? É só uma pista da tela; quem decide é sempre o servidor (e as regras do Firestore). */
export const looksLikeOrganization = (user: { role?: string; roles?: string[] } | null | undefined): boolean => Boolean(user && (user.role === "senior" || (Array.isArray(user.roles) && user.roles.includes("senior"))));

/**
 * A pessoa é da organização da NVU? Na prática a permissão vem da marca (claim) `senior` do login, a mesma que o servidor e as regras usam;
 * o perfil do app nem sempre traz `role: senior`. Por isso a tela confere o login, o estado de sessão Sênior e o perfil.
 */
export function useOrganization(): boolean {
  const session = useSessionStore() as { currentUser?: { id?: string; role?: string; roles?: string[] } | null; isSeniorAuthenticated?: boolean };
  const uid = String(session.currentUser?.id || "");
  const [claim, setClaim] = useState(false);
  useEffect(() => {
    let alive = true;
    const user = auth.currentUser as { getIdTokenResult?: () => Promise<{ claims?: Record<string, unknown> }> } | null;
    if (!user || typeof user.getIdTokenResult !== "function") { setClaim(false); return; }
    user.getIdTokenResult().then(token => {
      const claims = token.claims || {};
      if (alive) setClaim(claims.senior === true || claims.role === "senior" || (Array.isArray(claims.roles) && (claims.roles as unknown[]).includes("senior")));
    }, () => { if (alive) setClaim(false); });
    return () => { alive = false; };
  }, [uid, session.isSeniorAuthenticated]);
  return claim || Boolean(session.isSeniorAuthenticated) || looksLikeOrganization(session.currentUser as never);
}
