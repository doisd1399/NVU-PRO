import { useEffect, useState } from "react";
import { onAuthTeardown } from "../../lib/authLifecycle";
import { competitionService } from "../../services/competitionService";
import type { Competition, Pass, Settings, WalletEntry } from "../../lib/competitions";

export type CompetitionsData = {
  mine: Competition[]; events: Competition[]; drafts: Competition[]; passes: Pass[]; wallet: WalletEntry[]; settings: Settings | null;
  ready: boolean; error: boolean; fromCache: boolean;
};
const EMPTY: CompetitionsData = { mine: [], events: [], drafts: [], passes: [], wallet: [], settings: null, ready: false, error: false, fromCache: false };

/**
 * As leituras em tempo real (desafios, eventos, passes, carteira, ajustes) ficam abertas e COMPARTILHADAS entre as telas da Arena: ao sair de uma tela
 * para outra (ex.: da lista de desafios para "Novo desafio") elas não são fechadas e abertas de novo, então a tela nova já abre com tudo preenchido.
 * Depois que ninguém usa mais, ficam abertas mais um minuto (voltar rápido continua instantâneo) e então são fechadas.
 */
type Entry = { data: CompetitionsData; listeners: Set<(data: CompetitionsData) => void>; stops: (() => void)[]; idle: ReturnType<typeof setTimeout> | null };
const entries = new Map<string, Entry>();
const RETAIN_MS = 60_000;

function open(uid: string, organization: boolean, key: string): Entry {
  const found = entries.get(key);
  if (found) { if (found.idle) { clearTimeout(found.idle); found.idle = null; } return found; }
  const entry: Entry = { data: EMPTY, listeners: new Set(), stops: [], idle: null };
  const patch = (next: Partial<CompetitionsData>) => { entry.data = { ...entry.data, ...next }; entry.listeners.forEach(listener => listener(entry.data)); };
  const fail = () => patch({ error: true, ready: true });
  entry.stops = [
    competitionService.subscribeMine(uid, { onData: (mine, cache) => patch({ mine, ready: true, fromCache: cache, error: false }), onError: fail }),
    competitionService.subscribeEvents({ onData: events => patch({ events }), onError: fail }),
    competitionService.subscribePasses(uid, { onData: passes => patch({ passes }), onError: fail }),
    competitionService.subscribeWallet(uid, { onData: wallet => patch({ wallet }), onError: fail }),
    competitionService.subscribeSettings({ onData: settings => patch({ settings }), onError: () => undefined }),
    ...(organization ? [competitionService.subscribeEventDrafts({ onData: drafts => patch({ drafts }), onError: () => undefined })] : []),
  ];
  entries.set(key, entry);
  return entry;
}
function close(key: string, entry: Entry) { entry.stops.forEach(stop => stop()); entry.listeners.clear(); if (entries.get(key) === entry) entries.delete(key); }
onAuthTeardown(() => { for (const [key, entry] of [...entries]) close(key, entry); });

/** Todas as leituras da área de Competições (tempo real, filtradas pelas regras do Firestore). Sem usuário, nada é lido. */
export function useCompetitionsData(uid: string, organization: boolean): CompetitionsData {
  const key = `${uid}|${organization}`;
  const [state, setState] = useState<{ key: string; data: CompetitionsData }>(() => ({ key, data: uid ? entries.get(key)?.data ?? EMPTY : EMPTY }));
  useEffect(() => {
    if (!uid) return;
    const entry = open(uid, organization, key), listener = (data: CompetitionsData) => setState({ key, data });
    setState({ key, data: entry.data });
    entry.listeners.add(listener);
    return () => {
      entry.listeners.delete(listener);
      if (!entry.listeners.size && !entry.idle) entry.idle = setTimeout(() => close(key, entry), RETAIN_MS);
    };
  }, [uid, organization, key]);
  return uid && state.key === key ? state.data : EMPTY;
}
