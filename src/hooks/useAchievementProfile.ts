import { useEffect, useMemo, useState } from "react";
import type { AchievementKind } from "../../functions/src/achievementsCatalog";
import { readCachedAchievementDoc, subscribeAchievementProfile } from "../services/achievementsService";
import { buildAchievementsView, type AchievementsView } from "../lib/achievements/view";
import { useLiveCalendarReference } from "./useLiveCalendarReference";

/** 1.0.692: perfis já confirmados nesta sessão abrem prontos ao voltar à página (sem "Carregando conquistas…" a cada visita);
 * o listener continua atualizando em tempo real. */
const confirmedProfiles = new Set<string>();
const openingStatus = (key: string): "loading" | "ready" => confirmedProfiles.has(key) ? "ready" : "loading";

export type AchievementProfileState = { status: "loading" | "ready" | "error"; view: AchievementsView; fromCache: boolean };

/** Perfil de conquistas de um motorista ou empresa (qualquer pessoa logada pode ver). Abre com a cópia local e atualiza em tempo real. */
export function useAchievementProfile(kind: AchievementKind, subjectId: string | undefined | null, enabled = true): AchievementProfileState {
  const id = String(subjectId || "").trim();
  const today = useLiveCalendarReference("utc");
  const [raw, setRaw] = useState<{ key: string; doc: unknown | null; status: "loading" | "ready" | "error"; fromCache: boolean }>(() => ({ key: `${kind}:${id}`, doc: id ? readCachedAchievementDoc(kind, id) : null, status: openingStatus(`${kind}:${id}`), fromCache: true }));
  useEffect(() => {
    const key = `${kind}:${id}`;
    if (!enabled || !id) { setRaw({ key, doc: null, status: "loading", fromCache: true }); return; }
    setRaw(prev => prev.key === key ? prev : { key, doc: readCachedAchievementDoc(kind, id), status: openingStatus(key), fromCache: true });
    return subscribeAchievementProfile(kind, id, (doc, fromCache) => { if (!fromCache) confirmedProfiles.add(key); setRaw(prev => prev.key === key && prev.doc === doc && prev.status === "ready" && prev.fromCache === fromCache ? prev : { key, doc, status: "ready", fromCache }); }, () => setRaw(prev => ({ ...prev, key, status: prev.doc ? "ready" : "error" })));
  }, [enabled, id, kind]);
  const nowMs = today.getTime();
  const view = useMemo(() => buildAchievementsView(raw.key === `${kind}:${id}` ? raw.doc : null, kind, id, nowMs), [raw, kind, id, nowMs]);
  return { status: raw.key === `${kind}:${id}` ? raw.status : "loading", view, fromCache: raw.fromCache };
}
