import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { config } from './common.mjs';
import { validateGate } from './gate.mjs';
import { webExtras } from './apk-plan.mjs';

test('web-extra + release cobre os dois catálogos sem repetir IDs', () => {
  const {web, release} = config.profiles;
  const all = [...webExtras(config), ...release];
  assert.equal(new Set(all).size, all.length);
  assert.deepEqual(new Set(all), new Set([...web, ...release]));
  const next = structuredClone(config);
  next.steps.future = { args: [] };
  next.profiles.web.push('future');
  assert.ok(webExtras(next).includes('future'));
  next.profiles.release.push('future');
  assert.ok(!webExtras(next).includes('future'));
  next.profiles.release.push('future');
  assert.throws(() => webExtras(next));
});

test('catálogo incompleto ou sem Android bloqueia a otimização', () => {
  const next = structuredClone(config);
  next.profiles.release = next.profiles.release.filter(id => id !== 'android-device');
  assert.throws(() => webExtras(next));
  assert.throws(() => webExtras({...config, steps: {}}));
});

test('nenhuma etapa parcial aprova uma assinatura', () => {
  for (const profile of ['web-extra', 'quick', 'web', 'release-dev', 'dev-check']) {
    assert.equal(validateGate({schema:1, profile, releaseApproved:true, status:'PASS',
      sourceUnchanged:true}, 'source'), 'QA_RELEASE_NOT_APPROVED');
  }
});

test('a assinatura depende das duas verificações e da aprovação do release', () => {
  const unified = readFileSync('.github/workflows/unified-qa.yml', 'utf8');
  const prefix = unified.slice(0, unified.indexOf('  qa-and-release:'));
  assert.match(prefix, /run\.mjs web-extra/);
  assert.doesNotMatch(prefix, /secrets\.|android-release\.sh|continue-on-error/);
  assert.match(unified, /qa-and-release:\s+needs: \[plan, visual-qa, web-extra, browser\]/);
  assert.ok(unified.includes("needs.visual-qa.result == 'success' && needs.web-extra.result == 'success'"));
  assert.match(unified, /npm run qa:release && npm run qa:gate/);
  assert.ok(unified.indexOf('npm run qa:gate') < unified.indexOf('secrets.RELEASE_KEYSTORE'));
  assert.match(unified, /Publicar APK assinado e evidências\s+if: success\(\)/);
});
