const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadOAuthConfig } = require('../core/oauth-config.cjs');

test('Config local vazia não apaga o ID do cliente Desktop empacotado', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nvu-oauth-config-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const packagedPath = path.join(dir, 'packaged.json');
  const userPath = path.join(dir, 'user.json');
  fs.writeFileSync(packagedPath, JSON.stringify({ clientId: 'packaged.apps.googleusercontent.com' }));
  fs.writeFileSync(userPath, JSON.stringify({ clientId: '', clientSecret: 'local-desktop-secret' }));
  const config = loadOAuthConfig({ packagedPath, userPath, env: {} });
  assert.equal(config.clientId, 'packaged.apps.googleusercontent.com');
  assert.equal(config.clientSecret, 'local-desktop-secret', 'segredo local é preservado sem entrar no pacote público');
});

test('JSON original baixado do Google em formato installed é aceito', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nvu-oauth-downloaded-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const packagedPath = path.join(dir, 'packaged.json');
  const userPath = path.join(dir, 'google-oauth.json');
  fs.writeFileSync(packagedPath, JSON.stringify({}));
  fs.writeFileSync(userPath, JSON.stringify({ installed: {
    client_id: 'downloaded.apps.googleusercontent.com',
    client_secret: 'downloaded-desktop-secret',
    redirect_uris: ['http://localhost']
  } }));
  const config = loadOAuthConfig({ packagedPath, userPath, env: {} });
  assert.equal(config.clientId, 'downloaded.apps.googleusercontent.com');
  assert.equal(config.clientSecret, 'downloaded-desktop-secret');
});

test('ID local não vazio continua como override e ambiente tem prioridade', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nvu-oauth-config-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const packagedPath = path.join(dir, 'packaged.json');
  const userPath = path.join(dir, 'user.json');
  fs.writeFileSync(packagedPath, JSON.stringify({ clientId: 'packaged.apps.googleusercontent.com', clientSecret: 'packaged-desktop-secret' }));
  fs.writeFileSync(userPath, JSON.stringify({ clientId: 'old.apps.googleusercontent.com', clientSecret: 'legacy-secret' }));
  const config = loadOAuthConfig({ packagedPath, userPath, env: {} });
  assert.equal(config.clientId, 'packaged.apps.googleusercontent.com', 'cliente empacotado vence configuração antiga');
  assert.equal(config.clientSecret, 'packaged-desktop-secret', 'credencial empacotada vence segredo local antigo');
  const overridden = loadOAuthConfig({ packagedPath, userPath, env: { NVU_GOOGLE_DESKTOP_CLIENT_ID: 'env.apps.googleusercontent.com', NVU_GOOGLE_DESKTOP_CLIENT_SECRET: 'env-desktop-secret' } });
  assert.equal(overridden.clientId, 'env.apps.googleusercontent.com');
  assert.equal(overridden.clientSecret, 'env-desktop-secret');
});

test('Credenciais completas do pacote dispensam até um JSON local corrompido', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nvu-oauth-packaged-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const packagedPath = path.join(dir, 'packaged.json'), userPath = path.join(dir, 'google-oauth.json');
  fs.writeFileSync(packagedPath, JSON.stringify({ clientId: 'packaged.apps.googleusercontent.com', clientSecret: 'fake-secret-for-test' }));
  fs.writeFileSync(userPath, '{invalid');
  assert.deepEqual(loadOAuthConfig({ packagedPath, userPath, env: {} }), { clientId: 'packaged.apps.googleusercontent.com', clientSecret: 'fake-secret-for-test' });
});
