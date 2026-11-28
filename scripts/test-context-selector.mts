// Os 63 cenários do pacote, executados contra o seletor TypeScript do projeto (dados fictícios: teste controlado, não validação em aparelho).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { selectDriver, selectRanking, selectBusiness, highestNewMilestone } from '../src/lib/assistant/selector.ts';
import { CONTEXT_CATALOG, isContextCue } from '../src/lib/assistant/contextCatalog.ts';
const fixtures = JSON.parse(fs.readFileSync(new URL('./fixtures/context-voice-scenarios.json', import.meta.url), 'utf8'));
const fns: Record<string, (...a: any[]) => unknown> = { driver: selectDriver, ranking: selectRanking, business: selectBusiness, milestone: highestNewMilestone };
assert.equal(fixtures.cases.length, 63, 'o pacote traz 63 cenários');
const failures: string[] = [];
for (const c of fixtures.cases) {
  const actual = fns[c.fn](...c.args);
  if (actual !== c.expected) failures.push(`${c.name}: esperado ${c.expected}, obtido ${actual}`);
  if (typeof actual === 'string') assert.ok(isContextCue(actual) && CONTEXT_CATALOG[actual], `cue fora do catálogo: ${actual}`);
}
assert.deepEqual(failures, []);
console.log(`CONTEXT_SELECTOR_PASS ${fixtures.cases.length}/${fixtures.cases.length}`);
