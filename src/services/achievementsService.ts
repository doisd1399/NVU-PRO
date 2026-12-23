import { collection, doc, limit, onSnapshot as firestoreOnSnapshot, orderBy, query } from "firebase/firestore";
import { db } from "../lib/firebase";
import { subscribeAfterBoot } from "../lib/bootScheduler";
import { shareLingeringListener } from "../lib/lingeringListener";
import type { AchievementKind } from "../../functions/src/achievementsCatalog";

/** Na abertura do app esta escuta espera a primeira tela (ver bootScheduler); a última lista salva aparece na hora. */
const onSnapshot: typeof firestoreOnSnapshot = ((...args: unknown[]) =>
  subscribeAfterBoot("achievements", () => (firestoreOnSnapshot as (...a: unknown[]) => () => void)(...args))) as unknown as typeof firestoreOnSnapshot;

/** Perfil de conquistas (público para quem está logado; só o servidor grava). Cópia local para abrir na hora, mesmo sem rede. */
export const achievementProfileId = (kind: AchievementKind, id: string): string => `${kind}_${id}`;
const cacheKey = (kind: AchievementKind, id: string) => `nvu:achievements:v1:${kind}:${id}`;

export function readCachedAchievementDoc(kind: AchievementKind, id: string): unknown | null {
  try { const raw = typeof window === "undefined" ? null : window.localStorage.getItem(cacheKey(kind, id)); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
function writeCachedAchievementDoc(kind: AchievementKind, id: string, data: unknown): void {
  try { window.localStorage.setItem(cacheKey(kind, id), JSON.stringify(data)); } catch { /* sem armazenamento: só não guarda */ }
}

/** `doc` é null quando o perfil ainda não existe (nenhuma viagem contada). */
// 1.0.716: uma escuta por perfil, aberta por alguns minutos depois de sair da página (voltar à Empresa/perfil não reabre
// a escuta nem recalcula as conquistas com um documento novo e igual ao anterior).
// A espera da abertura do app fica por fora: quem sai antes dela não deixa uma escuta para abrir depois, sem leitor.
export function subscribeAchievementProfile(kind: AchievementKind, id: string, next: (doc: unknown | null, fromCache: boolean) => void, onError: (error: unknown) => void): () => void {
  return subscribeAfterBoot("achievements", () => shareLingeringListener<{ data: unknown | null; fromCache: boolean }>(
    `achievement_profiles/${achievementProfileId(kind, id)}`,
    (emit, fail) => firestoreOnSnapshot(doc(db, "achievement_profiles", achievementProfileId(kind, id)), { includeMetadataChanges: true }, snapshot => {
      const data = snapshot.exists() ? snapshot.data() : null;
      if (data) writeCachedAchievementDoc(kind, id, data);
      // Um "não existe" vindo só do cache local não prova que não há conquistas: espera o servidor.
      if (!data && snapshot.metadata.fromCache) return;
      emit({ data, fromCache: snapshot.metadata.fromCache });
    }, fail),
    { next: value => next(value.data, value.fromCache), error: onError },
  ));
}

export type UnlockRow = { id: string; achievementId: string; tier: number; unlockedAtMs: number; createdAtMs: number; retroactive: boolean };
/** Desbloqueios mais recentes (o assistente observa este fluxo para avisar). `fromCache` = ainda não confirmado pelo servidor. */
export function subscribeRecentUnlocks(kind: AchievementKind, id: string, next: (rows: UnlockRow[], fromCache: boolean) => void, onError: (error: unknown) => void, max = 15): () => void {
  const q = query(collection(db, "achievement_profiles", achievementProfileId(kind, id), "unlocks"), orderBy("createdAtMs", "desc"), limit(max));
  return onSnapshot(q, { includeMetadataChanges: true }, snapshot => next(snapshot.docs.map(d => {
    const v = d.data() as Record<string, unknown>;
    return { id: d.id, achievementId: String(v.achievementId ?? ""), tier: Number(v.tier) || 0, unlockedAtMs: Number(v.unlockedAtMs) || 0, createdAtMs: Number(v.createdAtMs) || 0, retroactive: v.retroactive === true };
  }), snapshot.metadata.fromCache), onError);
}
