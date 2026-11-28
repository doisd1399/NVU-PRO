/**
 * Memória do assistente contextual. Separada por conta, papel, empresa e simulador (chave própria de cada escopo):
 * trocar qualquer um deles abre OUTRA memória, nunca reaproveita a anterior.
 * Guarda referências, não conteúdo de tela: última consulta válida, fatos efetivamente comunicados (só depois que o áudio COMEÇOU),
 * marcos anunciados por trabalho, última classificação por escopo de ranking e fatos detectados ainda não falados.
 */
export type AssistantRole = 'driver' | 'admin';
export type MemoryScope = { accountId: string; role: AssistantRole; companyId: string; simulatorKey: string };
type StoragePort = Pick<Storage, 'getItem' | 'setItem'>;

export type WorkMemory = {
  /** Último percentual confirmado visto e quando mudou (ou o carimbo do servidor, quando existe). */
  percent: number | null; changedAt: number; status: string; dueMs: number | null;
  /** Marcos já FALADOS. Na primeira observação, marcos já ultrapassados entram aqui em silêncio (sem narrar histórico). */
  milestones: number[];
  /** Último nível de prazo/ritmo falado (ex.: ctx_driver_deadline_short) e o último aviso de falta de avanço. */
  level: string; stalledAnnouncedAt: number; stalledEpisode: number; resumedPercent: number | null;
};
export type RankMemory = { position: number; score: number | null; ranked: boolean; at: number };
export type PendingFact = { cue: string; at: number; workId?: string };
export type ConsultSnapshot = { at: number; completedWorkIds: string[]; progress: Record<string, number>; partnerOfferIds: string[]; candidateIds: string[]; memberIds: string[] };
export type MemoryData = {
  v: 1; scopeKey: string; savedAt: number;
  consult: ConsultSnapshot | null;
  works: Record<string, WorkMemory>;
  communicated: Record<string, number>;
  pending: Record<string, PendingFact>;
  rank: Record<string, RankMemory>;
  /** Trabalhos citados em avisos de atenção (para saber quando foram resolvidos). Abrir a tela não resolve. */
  alertedWorkIds: string[];
  /** Ids já vistos por origem (candidaturas, propostas, vínculos), para só anunciar novos. */
  seen: Record<string, string[]>;
  /** Qual variação de cada frase tocou por último (alterna para não repetir) e quando foi o último "deu andamento". */
  rotation: Record<string, number>; lastMadeAt: number;
  /** "Já estou ciente" / "lembrar mais tarde": `categoria|id` → até quando o assistente não fala nem lista o item. */
  snoozed: Record<string, number>;
  /** Cobranças já enviadas por trabalho (mensagem do empresário): quando e quantas. Serve para "Cobrado há 35 min, sem resposta". */
  nudges: Record<string, NudgeMemory>;
  /** Adiar "até o motorista avançar": `categoria|id` → progresso visto ao adiar e prazo máximo. Volta sozinho quando o progresso muda. */
  progressSnooze: Record<string, { baseline: number | null; until: number }>;
  /** Última referência válida do "O que aconteceu?" (null = primeiro acesso: ainda não existe). Só avança numa consulta pedida e só quando nada ficou sem apresentar. */
  referenceAt?: number | null;
  /** Acontecimentos efetivamente MOSTRADOS na tela (id → quando). Não comprova compreensão: só diz que a interface os entregou. */
  presented?: Record<string, number>;
  /** Falas pedidas: concluída ou interrompida (por id do fato). */
  audio?: Record<string, AudioOutcome>;
  /** Pendências conhecidas e seu estado. */
  registry?: Record<string, PendingRecord>;
  /** Dicas dispensadas (id → quando). Só deste aparelho: não entra na sincronização entre aparelhos. */
  tips?: Record<string, number>;
};
export type NudgeMemory = { at: number; count: number };
/** Como terminou uma fala pedida: tocou até o fim ou foi interrompida/descartada. */
export type AudioOutcome = { state: 'completed' | 'interrupted'; at: number };
/**
 * Ciclo de vida de uma pendência (cartão de "O que faço agora?"): ativa → resolvida (os dados oficiais confirmaram) ou
 * substituída por outra orientação mais atual do mesmo trabalho. "Adiada" não é um estado gravado aqui: o adiamento só controla a
 * apresentação (continua na lista de adiadas). Abrir a tela, ouvir o aviso ou dispensar o cartão NÃO resolve nada.
 */
export type PendingRecord = { id: string; kind: string; entityId: string; status: 'active' | 'resolved' | 'superseded'; firstSeenAt: number; lastSeenAt: number; updatedAt: number;
  fact: string; resolution?: string; resolvedAt?: number; supersededBy?: string };
const MAX = { tips: 120, presented: 400, audio: 200, registry: 300, nudges: 300, progressSnooze: 300, snoozed: 300, works: 200, communicated: 600, pending: 80, rank: 40, alerted: 200, seen: 400 };
export const PENDING_TTL_MS = 30 * 60_000;

export const scopeKeyOf = (s: MemoryScope): string => JSON.stringify([s.accountId, s.role, s.companyId, s.simulatorKey]);
const storageKey = (s: MemoryScope) => `nvu.assistant.v1.${encodeURIComponent(s.accountId)}.${encodeURIComponent(scopeKeyOf(s))}`;
const empty = (scope: MemoryScope, now: number): MemoryData => ({ v: 1, scopeKey: scopeKeyOf(scope), savedAt: now, consult: null, works: {}, communicated: {}, pending: {}, rank: {}, alertedWorkIds: [], seen: {}, rotation: {}, snoozed: {}, nudges: {}, progressSnooze: {}, lastMadeAt: 0, referenceAt: null, presented: {}, audio: {}, registry: {} });
const cap = <T,>(record: Record<string, T>, max: number, age: (v: T) => number): Record<string, T> => {
  const keys = Object.keys(record); if (keys.length <= max) return record;
  return Object.fromEntries(keys.sort((a, b) => age(record[b]) - age(record[a])).slice(0, max).map(k => [k, record[k]]));
};

export class AssistantMemory {
  data: MemoryData;
  /** Avisado depois de cada gravação (a sincronização entre aparelhos usa para agendar o envio). */
  onSave?: () => void;
  constructor(readonly scope: MemoryScope, private storage: () => StoragePort | null, private now: () => number = Date.now) {
    this.data = this.read();
  }
  private read(): MemoryData {
    try {
      const raw = JSON.parse(this.storage()?.getItem(storageKey(this.scope)) || 'null');
      // Uma memória gravada para outro escopo (ou formato) nunca é aproveitada.
      if (raw && raw.v === 1 && raw.scopeKey === scopeKeyOf(this.scope) && typeof raw.works === 'object') return { ...empty(this.scope, this.now()), ...raw };
    } catch { /* armazenamento indisponível ou corrompido: começa limpo */ }
    return empty(this.scope, this.now());
  }
  save(): void {
    const d = this.data; d.savedAt = this.now();
    d.works = cap(d.works, MAX.works, w => w.changedAt); d.communicated = cap(d.communicated, MAX.communicated, t => t);
    d.pending = cap(d.pending, MAX.pending, p => p.at); d.rank = cap(d.rank, MAX.rank, r => r.at);
    d.alertedWorkIds = d.alertedWorkIds.slice(-MAX.alerted);
    for (const [k, until] of Object.entries(d.snoozed)) if (until <= this.now()) delete d.snoozed[k];
    d.snoozed = cap(d.snoozed, MAX.snoozed, t => t);
    for (const [k, v] of Object.entries(d.progressSnooze ?? {})) if (v.until <= this.now()) delete d.progressSnooze[k];
    d.progressSnooze = cap(d.progressSnooze ?? {}, MAX.progressSnooze, v => v.until);
    d.nudges = cap(d.nudges ?? {}, MAX.nudges, v => v.at);
    d.presented = cap(d.presented ?? {}, MAX.presented, t => t); d.audio = cap(d.audio ?? {}, MAX.audio, v => v.at);
    d.registry = cap(d.registry ?? {}, MAX.registry, r => r.updatedAt); d.tips = cap(d.tips ?? {}, MAX.tips, t => t);
    for (const k of Object.keys(d.seen)) d.seen[k] = d.seen[k].slice(-MAX.seen);
    try { this.storage()?.setItem(storageKey(this.scope), JSON.stringify(d)); } catch { /* a voz nunca bloqueia o app */ }
    try { this.onSave?.(); } catch { /* observador nunca atrapalha */ }
  }
  wasCommunicated = (factKey: string) => factKey in this.data.communicated;
  /** Só chamado quando o áudio realmente começou; colocar na fila não conta como comunicado. */
  markCommunicated(factKey: string): void { this.data.communicated[factKey] = this.now(); delete this.data.pending[factKey]; this.save(); }
  work(id: string): WorkMemory | undefined { return this.data.works[id]; }
  setWork(id: string, patch: Partial<WorkMemory>): WorkMemory {
    const cur = this.data.works[id] ?? { percent: null, changedAt: this.now(), status: '', dueMs: null, milestones: [], level: '', stalledAnnouncedAt: 0, stalledEpisode: 0, resumedPercent: null };
    return (this.data.works[id] = { ...cur, ...patch });
  }
  addPending(factKey: string, fact: PendingFact): void { if (!this.data.pending[factKey]) { this.data.pending[factKey] = fact; } }
  dropPending(factKey: string): void { delete this.data.pending[factKey]; }
  /** Fatos detectados que ainda não tocaram e continuam dentro da validade. */
  livePending(): [string, PendingFact][] {
    const t = this.now();
    for (const [k, p] of Object.entries(this.data.pending)) if (t - p.at > PENDING_TTL_MS) delete this.data.pending[k];
    return Object.entries(this.data.pending);
  }
  /** Adiado por tempo OU "até o motorista avançar": no segundo caso volta assim que o progresso confirmado do trabalho mudar. */
  isSnoozed(category: string, entityId: string): boolean {
    const key = `${category}|${entityId}`, until = this.data.snoozed?.[key];
    if (typeof until === 'number' && until > this.now()) return true;
    const ps = this.data.progressSnooze?.[key];
    return Boolean(ps) && ps.until > this.now() && (this.work(entityId)?.percent ?? null) === ps.baseline;
  }
  /** Adia até o progresso do trabalho mudar (limite máximo `maxMs`, para nunca esconder para sempre). */
  snoozeUntilProgress(category: string, entityId: string, maxMs: number): void {
    const key = `${category}|${entityId}`;
    this.data.progressSnooze = { ...(this.data.progressSnooze ?? {}), [key]: { baseline: this.work(entityId)?.percent ?? null, until: this.now() + maxMs } };
    const next = { ...(this.data.snoozed ?? {}) }; delete next[key]; this.data.snoozed = next; this.save();
  }
  /** Cobrança enviada ao motorista sobre o trabalho. */
  recordNudge(workId: string): void { const cur = this.data.nudges?.[workId]; this.data.nudges = { ...(this.data.nudges ?? {}), [workId]: { at: this.now(), count: (cur?.count ?? 0) + 1 } }; this.save(); }
  nudge(workId: string): NudgeMemory | undefined { return this.data.nudges?.[workId]; }
  snooze(category: string, entityId: string, ms: number): void { this.data.snoozed = { ...(this.data.snoozed ?? {}), [`${category}|${entityId}`]: this.now() + ms }; this.save(); }
  unsnooze(category: string, entityId: string): void { const key = `${category}|${entityId}`; const next = { ...(this.data.snoozed ?? {}) }; delete next[key]; this.data.snoozed = next; const ps = { ...(this.data.progressSnooze ?? {}) }; delete ps[key]; this.data.progressSnooze = ps; this.save(); }
  snoozedEntries(): { category: string; entityId: string; until: number }[] {
    const t = this.now();
    const timed = Object.entries(this.data.snoozed ?? {}).filter(([, until]) => until > t).map(([k, until]) => { const i = k.indexOf('|'); return { category: k.slice(0, i), entityId: k.slice(i + 1), until }; });
    const byProgress = Object.entries(this.data.progressSnooze ?? {}).filter(([k, v]) => v.until > t && (this.work(k.slice(k.indexOf('|') + 1))?.percent ?? null) === v.baseline).map(([k, v]) => { const i = k.indexOf('|'); return { category: k.slice(0, i), entityId: k.slice(i + 1), until: v.until }; });
    return [...timed, ...byProgress];
  }
  rotationIndex(group: string): number { return this.data.rotation[group] ?? 0; }
  advanceRotation(group: string): void { this.data.rotation[group] = (this.data.rotation[group] ?? 0) + 1; }
  rank(key: string): RankMemory | undefined { return this.data.rank[key]; }
  setRank(key: string, value: RankMemory): void { this.data.rank[key] = value; }
  seen(source: string): Set<string> { return new Set(this.data.seen[source] ?? []); }
  setSeen(source: string, ids: Iterable<string>): void { this.data.seen[source] = [...new Set(ids)]; }
  setConsult(snapshot: ConsultSnapshot): void { this.data.consult = snapshot; this.save(); }

  // ───────────────────────── Diário: referência, apresentado, áudio, pendências ─────────────────────────
  reference(): number | null { return this.data.referenceAt ?? null; }
  /** Cria a referência (primeiro acesso) ou a avança. Nunca volta atrás. Só chamado por uma consulta pedida, nunca ao abrir o app. */
  setReference(at: number): void { if (this.data.referenceAt == null || at > this.data.referenceAt) { this.data.referenceAt = at; this.pruneJournal(); this.save(); } }
  presentedIds(): Record<string, number> { return this.data.presented ?? {}; }
  /** Marca como apresentados SOMENTE os itens que a tela mostrou. Os demais continuam disponíveis. */
  markPresented(ids: string[], at = this.now()): void { const next = { ...(this.data.presented ?? {}) }; for (const id of ids) if (id) next[id] = at; this.data.presented = next; this.save(); }
  /** Ids apresentados que ficaram antes da referência já não precisam ser lembrados (a consulta não os considera mais). */
  private pruneJournal(): void {
    const ref = this.data.referenceAt ?? 0, keep: Record<string, number> = {};
    // id de acontecimento começa pela hora (13 dígitos); os demais ids (derivados) guardam só o carimbo de apresentação.
    for (const [id, t] of Object.entries(this.data.presented ?? {})) { const at = /^\d{13}_/.test(id) ? Number(id.slice(0, 13)) : t; if (at > ref) keep[id] = t; }
    this.data.presented = keep;
  }
  /** Dica dispensada há menos que `cooldownMs` (ou para sempre quando `cooldownMs` é null). */
  tipHidden(id: string, cooldownMs: number | null): boolean { const at = this.data.tips?.[id]; return at != null && (cooldownMs == null || this.now() - at < cooldownMs); }
  dismissTip(id: string): void { this.data.tips = { ...(this.data.tips ?? {}), [id]: this.now() }; this.save(); }
  recordAudio(factId: string, state: AudioOutcome['state']): void { this.data.audio = { ...(this.data.audio ?? {}), [factId]: { state, at: this.now() } }; this.save(); }
  audioOutcome(factId: string): AudioOutcome | undefined { return this.data.audio?.[factId]; }
  registry(): Record<string, PendingRecord> { return this.data.registry ?? {}; }
  putRegistry(records: PendingRecord[]): void { if (!records.length) return; const next = { ...(this.data.registry ?? {}) }; for (const r of records) next[r.id] = r; this.data.registry = next; this.save(); }
}
