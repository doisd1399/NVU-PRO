import { useEffect, useMemo, useState } from "react";
import { periodFromKey, RANKING_HISTORY_WINDOW_DAYS, RANKING_RECENT_WINDOW_DAYS } from "../../functions/src/rankingCalendar";
import { buildRankingAggregateDocumentId, rankingAggregateTimestampMs, RANKING_AGGREGATE_RECONCILE_AFTER_MS,
  type RankingAggregateDocument, type RankingAggregatePeriodType } from "../lib/rankingAggregates";
import { ensureRankingAggregate, invalidateRankingAggregateCaches, listenRankingAggregate,
  readCachedRankingAggregate, readRankingAggregateFromServer } from "../repositories/RankingAggregateRepository";
import { onCanonicalTripUpdated } from "../lib/CanonicalTripUpdateEvent";

type RankingAggregateState = { key: string; aggregate: RankingAggregateDocument | null;
  status: "idle" | "loading" | "ready" | "unavailable" | "missing"; error: unknown | null;
  stale: boolean; refreshing: boolean; refreshError?: unknown };
const LOAD_TIMEOUT_MS = 12_000;
/** 1.0.692: voltar à página logo depois não pede de novo ao servidor a consolidação que acabou de ser confirmada
 * (o documento continua ao vivo pelo listener e uma viagem nova invalida esta memória). */
const REVISIT_FRESH_MS = 3 * 60_000;
const confirmedAt = new Map<string, number>();
const recentlyConfirmed = (key: string) => Date.now() - (confirmedAt.get(key) || 0) < REVISIT_FRESH_MS;
const IDLE_STATE: RankingAggregateState = { key: "", aggregate: null, status: "idle", error: null, stale: false, refreshing: false };
/** Voltar à página repete o último estado (mesmo documento, mesmas marcas): não redesenha o Ranking só por isso. */
const sameState = (left: RankingAggregateState, right: RankingAggregateState) =>
  (Object.keys(right) as (keyof RankingAggregateState)[]).every(key => left[key] === right[key])
  && Object.keys(left).length === Object.keys(right).length;

export function useRankingAggregate(options: { simulatorId?: string; periodType?: RankingAggregatePeriodType;
  periodKey?: string; enabled?: boolean; refreshOnRead?: boolean }) {
  const simulatorId = String(options.simulatorId || "").trim(), periodKey = String(options.periodKey || "").trim();
  const periodType = options.periodType, refreshOnRead = options.refreshOnRead === true;
  const requestKey = useMemo(() => options.enabled === true && simulatorId && periodType && periodKey
    ? buildRankingAggregateDocumentId(simulatorId, periodKey) : "", [options.enabled, simulatorId, periodType, periodKey]);
  const initial = (): RankingAggregateState => {
    if (!requestKey) return IDLE_STATE;
    const aggregate = readCachedRankingAggregate(simulatorId, periodKey);
    return { key: requestKey, aggregate, status: aggregate ? "ready" : "loading", error: null, stale: Boolean(aggregate), refreshing: true };
  };
  const [state, setStoredState] = useState<RankingAggregateState>(initial);
  const [epoch, setEpoch] = useState(0);
  useEffect(() => onCanonicalTripUpdated(() => { confirmedAt.clear(); invalidateRankingAggregateCaches(); setEpoch(value => value + 1); }), []);
  useEffect(() => {
    if (!requestKey || !periodType) { setStoredState(IDLE_STATE); return; }
    const setState = (next: RankingAggregateState) => setStoredState(previous => sameState(previous, next) ? previous : next);
    let active = true, stopped = false, inFlight = false, pollAttempt = 0;
    let last = state.key === requestKey ? state.aggregate : null;
    last ||= readCachedRankingAggregate(simulatorId, periodKey);
    let poll: ReturnType<typeof setTimeout> | null = null;
    const startedAt = Date.now();
    const period = periodFromKey(periodType, periodKey);
    const outsideRepairWindow = Boolean(period && period.start.getTime() < startedAt - RANKING_HISTORY_WINDOW_DAYS * 86400000);
    // An older server only knows the recent window: a refusal for an older, closed period means "not consolidated", not a failure.
    const olderThanRecent = Boolean(period && period.start.getTime() < startedAt - RANKING_RECENT_WINDOW_DAYS * 86400000);
    const publish = (aggregate: RankingAggregateDocument, stale: boolean) => {
      if (!active) return;
      last = aggregate;
      setState({ key: requestKey, aggregate, status: "ready", error: null, stale, refreshing: stale && !stopped });
    };
    const fail = (error: unknown) => {
      if (!active) return;
      stopped = true;
      if (poll) clearTimeout(poll);
      setState({ key: requestKey, aggregate: last, status: last ? "ready" : "unavailable",
        error: last ? null : error, stale: Boolean(last), refreshing: false, refreshError: error });
    };
    // This deadline starts at mount, before any SDK callback. It also bounds a silent listener.
    const deadline = setTimeout(() => fail(new Error("Tempo limite ao carregar a classificação.")), LOAD_TIMEOUT_MS);
    const requestEnsure = async () => {
      if (!active || stopped || inFlight) return;
      if (outsideRepairWindow) {
        stopped = true;
        clearTimeout(deadline);
        if (last) publish(last, true);
        else setState({ key: requestKey, aggregate: null, status: "missing", error: null, stale: false, refreshing: false });
        return;
      }
      inFlight = true;
      try {
        const result = await ensureRankingAggregate(simulatorId, periodType, periodKey);
        if (!active) return;
        if (result.status === "ready" || result.status === "rebuilt") {
          const confirmed = await readRankingAggregateFromServer(simulatorId, periodKey);
          if (confirmed) { stopped = true; clearTimeout(deadline); if (poll) clearTimeout(poll); confirmedAt.set(requestKey, Date.now()); publish(confirmed, false); return; }
        }
        if (!stopped) poll = setTimeout(() => { void requestEnsure(); }, Math.min(4_000, 1000 * 2 ** pollAttempt++));
      } catch (error) {
        if (olderThanRecent && String((error as { code?: unknown })?.code || "").replace(/^functions\//, "") === "failed-precondition") {
          stopped = true; clearTimeout(deadline);
          if (last) publish(last, true);
          else setState({ key: requestKey, aggregate: null, status: "missing", error: null, stale: false, refreshing: false });
          return;
        }
        fail(error);
      }
      finally { inFlight = false; }
    };
    // Uma volta à página com a mesma classificação já na tela não passa por "atualizando" (o listener confirma em seguida).
    setStoredState(previous => previous.key === requestKey && previous.status === "ready" && last && previous.aggregate === last ? previous
      : { key: requestKey, aggregate: last, status: last ? "ready" : "loading", error: null, stale: Boolean(last), refreshing: true });
    const unsubscribe = listenRankingAggregate(simulatorId, periodType, periodKey, aggregate => {
      if (!active) return;
      if (!aggregate) { void requestEnsure(); return; }
      const reconciled = rankingAggregateTimestampMs(aggregate.lastReconciledAt);
      // Closed history older than the recent window, reconciled after it ended, does not change: never re-ask for it.
      const settledHistory = Boolean(period && aggregate.complete && olderThanRecent && period.end.getTime() <= startedAt && reconciled >= period.end.getTime());
      const stale = !settledHistory && ((refreshOnRead && reconciled <= startedAt && !recentlyConfirmed(requestKey)) || !reconciled || Date.now() - reconciled > RANKING_AGGREGATE_RECONCILE_AFTER_MS);
      publish(aggregate, stale);
      if (stale) void requestEnsure();
      else { stopped = true; clearTimeout(deadline); if (poll) clearTimeout(poll); }
    }, fail);
    // An open period must refresh even when the SDK stays silent and a previous snapshot exists.
    if (last && refreshOnRead && !recentlyConfirmed(requestKey)) void requestEnsure();
    return () => { active = false; stopped = true; clearTimeout(deadline); if (poll) clearTimeout(poll); unsubscribe(); };
  }, [requestKey, simulatorId, periodType, periodKey, refreshOnRead, epoch]);
  if (!requestKey) return IDLE_STATE;
  return state.key === requestKey ? state : initial();
}
