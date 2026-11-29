import { useEffect, useState } from "react";
import { competitionService } from "../../services/competitionService";
import type { Competition, Pass, Settings, WalletEntry } from "../../lib/competitions";

export type CompetitionsData = {
  mine: Competition[]; events: Competition[]; drafts: Competition[]; passes: Pass[]; wallet: WalletEntry[]; settings: Settings | null;
  ready: boolean; error: boolean; fromCache: boolean;
};
const EMPTY: CompetitionsData = { mine: [], events: [], drafts: [], passes: [], wallet: [], settings: null, ready: false, error: false, fromCache: false };

/** Todas as leituras da área de Competições (tempo real, filtradas pelas regras do Firestore). Sem usuário, nada é lido. */
export function useCompetitionsData(uid: string, organization: boolean): CompetitionsData {
  const [data, setData] = useState<CompetitionsData & { key: string }>({ ...EMPTY, key: "" });
  useEffect(() => {
    if (!uid) return;
    const key = `${uid}|${organization}`;
    const patch = (next: Partial<CompetitionsData>) => setData(current => ({ ...(current.key === key ? current : { ...EMPTY }), key, ...next }));
    const fail = () => patch({ error: true, ready: true });
    const stops = [
      competitionService.subscribeMine(uid, { onData: (mine, cache) => patch({ mine, ready: true, fromCache: cache, error: false }), onError: fail }),
      competitionService.subscribeEvents({ onData: events => patch({ events }), onError: fail }),
      competitionService.subscribePasses(uid, { onData: passes => patch({ passes }), onError: fail }),
      competitionService.subscribeWallet(uid, { onData: wallet => patch({ wallet }), onError: fail }),
      competitionService.subscribeSettings({ onData: settings => patch({ settings }), onError: () => undefined }),
      ...(organization ? [competitionService.subscribeEventDrafts({ onData: drafts => patch({ drafts }), onError: () => undefined })] : []),
    ];
    return () => stops.forEach(stop => stop());
  }, [uid, organization]);
  return data.key === `${uid}|${organization}` ? data : EMPTY;
}
