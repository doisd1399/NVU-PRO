import assert from "node:assert/strict";
import fs from "node:fs/promises";

// 1.0.692: the "Último resultado salvo · atualizando" status line was removed (no saved-data notices), so the ranking
// can no longer move because of it. The podium renders the last known result directly and refreshes in place.
// A return visit within a few minutes does not ask the server to reconsolidate the period again (no "updating" state).
const source = await fs.readFile("src/pages/RankingGlobal.tsx", "utf8");
assert.doesNotMatch(source, /data-testid="ranking-saved-snapshot"/, "no saved-snapshot status line above the podium");
assert.doesNotMatch(source, /Último resultado salvo/, "no saved-data notice in the ranking");
const card = await fs.readFile("src/components/ProfileRankingPerformanceCard.tsx", "utf8");
assert.doesNotMatch(card, /Último resultado salvo/, "no saved-data notice in the profile performance card");
const hook = await fs.readFile("src/hooks/useRankingAggregate.ts", "utf8");
assert.match(hook, /REVISIT_FRESH_MS = 3 \* 60_000/, "recently confirmed aggregates are reused on a return visit");
assert.match(hook, /refreshOnRead && reconciled <= startedAt && !recentlyConfirmed\(requestKey\)/, "a revisit does not mark a confirmed aggregate stale");
assert.match(hook, /if \(last && refreshOnRead && !recentlyConfirmed\(requestKey\)\) void requestEnsure\(\);/, "a revisit does not call ensureRankingAggregates again");
assert.match(hook, /onCanonicalTripUpdated\(\(\) => \{ confirmedAt\.clear\(\);/, "a new trip still forces a fresh consolidation");
console.log("RANKING_NO_LAYOUT_SHIFT_UI_PASS (source)");
