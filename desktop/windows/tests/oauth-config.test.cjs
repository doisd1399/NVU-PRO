const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadOAuthConfig } = require('../core/oauth-config.cjs');

test('Config local vazia não apaga cliente Desktop empacotado', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nvu-oauth-config-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const packagedPath = path.join(dir, 'packaged.json');
  const userPath = path.join(dir, 'user.json');
  fs.writeFileSync(packagedPath, JSON.stringify({ clientId: 'packaged.apps.googleusercontent.com', clientSecret: '' }));
  fs.writeFileSync(userPath, JSON.stringify({ clientId: 'old.apps.googleusercontent.com', clientSecret: '' }));
  const config = loadOAuthConfig({ packagedPath, userPath, env: {} });
  assert.equal(config.clientId, 'old.apps.googleusercontent.com', 'ID local não vazio continua sendo override');
  assert.equal(config.clientSecret, '', 'segredo opcional permanece vazio');
});

test('Config local antiga com segredo vazio preserva valor empacotado e ambiente tem prioridade', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nvu-oauth-config-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const packagedPath = path.join(dir, 'packaged.json');
  const userPath = path.join(dir, 'user.json');
  fs.writeFileSync(packagedPath, JSON.stringify({ clientId: 'packaged.apps.googleusercontent.com', clientSecret: 'packaged-value' }));
  fs.writeFileSync(userPath, JSON.stringify({ clientId: '', clientSecret: '' }));
  const config = loadOAuthConfig({ packagedPath, userPath, env: {} });
  assert.equal(config.clientId, 'packaged.apps.googleusercontent.com');
  assert.equal(config.clientSecret, 'packaged-value');
  const overridden = loadOAuthConfig({ packagedPath, userPath, env: { NVU_GOOGLE_DESKTOP_CLIENT_ID: 'env.apps.googleusercontent.com', NVU_GOOGLE_DESKTOP_CLIENT_SECRET: 'env-value' } });
  assert.equal(overridden.clientId, 'env.apps.googleusercontent.com');
  assert.equal(overridden.clientSecret, 'env-value');
});
