import { useEffect, useState } from "react";
import { doc, getDoc, onSnapshot } from "firebase/firestore";
import { db } from "../lib/firebase";
import { readPublicProfile, writePublicProfile, type PublicProfileKind } from "../lib/publicProfileCache";

export type PublicProfileStatus = "idle" | "loading" | "ready" | "missing" | "error";
export type PublicProfileState = { data: Record<string, any> | null; status: PublicProfileStatus; /** Mostrando a cópia salva; o servidor ainda não confirmou. */ stale: boolean };
const IDLE: PublicProfileState = { data: null, status: "idle", stale: false };
const collectionOf = (kind: PublicProfileKind) => (kind === "company" ? "public_companies" : "public_users");

/** Cópia local → mostra na hora; o servidor confirma e mantém atualizado (um único documento, uma única leitura). */
function initial(kind: PublicProfileKind, id: string, seed?: Record<string, unknown> | null): PublicProfileState {
  if (!id) return IDLE;
  const cached = readPublicProfile(kind, id);
  if (cached) return { data: { id, ...cached }, status: "ready", stale: true };
  if (seed && Object.keys(seed).length > 0) return { data: { id, ...seed }, status: "ready", stale: true };
  return { data: null, status: "loading", stale: false };
}

export function usePublicProfile(kind: PublicProfileKind, id: string | undefined, seed?: Record<string, unknown> | null): PublicProfileState {
  const key = `${kind}:${id || ""}`;
  const [state, setState] = useState<{ key: string; value: PublicProfileState }>(() => ({ key, value: initial(kind, id || "", seed) }));
  useEffect(() => {
    const target = id || "";
    if (!target) { setState({ key, value: IDLE }); return; }
    let active = true;
    setState(previous => (previous.key === key && previous.value.data ? previous : { key, value: initial(kind, target, seed) }));
    const stop = onSnapshot(doc(db, collectionOf(kind), target), { includeMetadataChanges: true }, snapshot => {
      if (!active) return;
      const fromCache = snapshot.metadata.fromCache, exists = snapshot.exists();
      if (exists) {
        const data = { id: target, ...snapshot.data() };
        if (!fromCache) writePublicProfile(kind, target, data);
        setState({ key, value: { data, status: "ready", stale: fromCache } });
      } else if (!fromCache) {
        // O servidor confirmou que não existe (apagado ou id inválido).
        setState({ key, value: { data: null, status: "missing", stale: false } });
      }
    }, () => {
      if (!active) return;
      setState(previous => (previous.key === key && previous.value.data ? { key, value: { ...previous.value, stale: true } } : { key, value: { data: null, status: "error", stale: false } }));
    });
    return () => { active = false; stop(); };
  }, [key]);
  return state.key === key ? state.value : initial(kind, id || "", seed);
}

export const usePublicCompany = (companyId: string | undefined, seed?: Record<string, unknown> | null) => usePublicProfile("company", companyId, seed);
export const usePublicUser = (userId: string | undefined, seed?: Record<string, unknown> | null) => usePublicProfile("user", userId, seed);

/** Aquece a cópia local (ex.: ao abrir o card do ranking) para o perfil abrir já preenchido. */
export async function prefetchPublicProfile(kind: PublicProfileKind, id: string): Promise<void> {
  if (!id || readPublicProfile(kind, id)) return;
  try { const snapshot = await getDoc(doc(db, collectionOf(kind), id)); if (snapshot.exists()) writePublicProfile(kind, id, { id, ...snapshot.data() }); } catch { /* o perfil carrega normalmente ao abrir */ }
}
