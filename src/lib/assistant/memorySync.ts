/**
 * Continuidade entre aparelhos (Android, Web, Windows): a parte DURÁVEL da memória do assistente (referência da consulta, o que já
 * foi apresentado, como terminaram as falas e o estado das pendências) é gravada num documento por pessoa e escopo
 * (`assistantMemory/{uid}__{escopo}`) e unida com a cópia local por uma regra que não perde nada de nenhum dos lados:
 *  - referência: a MAIOR (nunca volta atrás);
 *  - apresentados: união (se os dois têm, vale o horário mais recente);
 *  - falas: vale o registro mais recente de cada fato;
 *  - pendências: vale o registro com `updatedAt` mais recente (resolvida em outro aparelho vence uma ativa mais antiga).
 * Funções puras e idempotentes (unir duas vezes dá o mesmo resultado), então dois aparelhos gravando ao mesmo tempo convergem.
 * Adiamentos ("ciente", "até avançar") e cobranças continuam locais ao aparelho: não têm marca de remoção, e unir reviveria
 * o que a pessoa acabou de dispensar.
 */
import type { AudioOutcome, MemoryData, PendingRecord } from './memory';

export type DurableMemory = {
  accountId: string; scopeKey: string; rev: number; updatedAtMs: number;
  referenceAt: number | null; presented: Record<string, number>; audio: Record<string, AudioOutcome>; registry: Record<string, PendingRecord>;
};
export const MAX_DURABLE = { presented: 400, audio: 200, registry: 300 } as const;

const newest = <T,>(a: T | undefined, b: T | undefined, at: (v: T) => number): T | undefined => a === undefined ? b : b === undefined ? a : at(b) > at(a) ? b : a;
const capBy = <T,>(rec: Record<string, T>, max: number, at: (v: T) => number): Record<string, T> => {
  const keys = Object.keys(rec); if (keys.length <= max) return rec;
  return Object.fromEntries(keys.sort((x, y) => at(rec[y]) - at(rec[x])).slice(0, max).map(k => [k, rec[k]]));
};

export function toDurable(accountId: string, data: MemoryData, rev = 0): DurableMemory {
  return { accountId, scopeKey: data.scopeKey, rev, updatedAtMs: data.savedAt, referenceAt: data.referenceAt ?? null, presented: { ...(data.presented ?? {}) }, audio: { ...(data.audio ?? {}) }, registry: { ...(data.registry ?? {}) } };
}

export function mergeDurable(local: DurableMemory, remote: DurableMemory | null): DurableMemory {
  if (!remote || remote.scopeKey !== local.scopeKey || remote.accountId !== local.accountId) return local;   // outro escopo/pessoa nunca se mistura
  const presented: Record<string, number> = { ...remote.presented };
  for (const [id, t] of Object.entries(local.presented)) presented[id] = Math.max(t, presented[id] ?? 0);
  const audio: Record<string, AudioOutcome> = { ...remote.audio };
  for (const [id, v] of Object.entries(local.audio)) audio[id] = newest(audio[id], v, x => x.at)!;
  const registry: Record<string, PendingRecord> = { ...remote.registry };
  for (const [id, v] of Object.entries(local.registry)) registry[id] = newest(registry[id], v, x => x.updatedAt)!;
  const refs = [local.referenceAt, remote.referenceAt].filter((x): x is number => typeof x === 'number');
  return { accountId: local.accountId, scopeKey: local.scopeKey, rev: Math.max(local.rev, remote.rev), updatedAtMs: Math.max(local.updatedAtMs, remote.updatedAtMs),
    referenceAt: refs.length ? Math.max(...refs) : null, presented: capBy(presented, MAX_DURABLE.presented, t => t), audio: capBy(audio, MAX_DURABLE.audio, v => v.at), registry: capBy(registry, MAX_DURABLE.registry, r => r.updatedAt) };
}

/** Aplica o resultado da união à memória local (sem tocar no que é só deste aparelho). */
export function adoptDurable(data: MemoryData, merged: DurableMemory): MemoryData {
  if (merged.scopeKey !== data.scopeKey) return data;
  return { ...data, referenceAt: merged.referenceAt, presented: merged.presented, audio: merged.audio, registry: merged.registry };
}

export const durableEquals = (a: DurableMemory, b: DurableMemory): boolean =>
  a.referenceAt === b.referenceAt && JSON.stringify(a.presented) === JSON.stringify(b.presented) && JSON.stringify(a.audio) === JSON.stringify(b.audio) && JSON.stringify(a.registry) === JSON.stringify(b.registry);

/** Documento por pessoa e escopo. O hash é curto e estável; o escopo completo vai dentro do documento e é conferido ao ler. */
export function memoryDocId(accountId: string, scopeKey: string): string {
  let h = 5381; for (let i = 0; i < scopeKey.length; i++) h = ((h * 33) ^ scopeKey.charCodeAt(i)) >>> 0;
  return `${accountId}__${h.toString(36)}`;
}
