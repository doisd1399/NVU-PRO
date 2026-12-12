const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { GoogleAuth, classifyTokenFailure } = require('../core/google-auth.cjs');

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nvu-auth-')); t.after(() => { fs.rmSync(dir, { recursive: true, force: true }); delete globalThis.__realFetch; });
  const vault = path.join(dir, 'google-session.enc'); fs.writeFileSync(vault, Buffer.from('encrypted-refresh-token'));
  const safeStorage = { isEncryptionAvailable: () => true, decryptString: () => 'refresh-token', encryptString: v => Buffer.from(v) };
  const auth = new GoogleAuth({ config: { clientId: 'qa.apps.googleusercontent.com' }, vault, safeStorage, openExternal: async () => {} });
  const real = globalThis.fetch; t.after(() => { globalThis.fetch = real; });
  return { auth, vault, answer: handler => { globalThis.fetch = async (...args) => handler(...args); } };
}
const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test('Sessão do Google restaurada: credencial revogada é identificada e removida; rede e indisponibilidade preservam a sessão salva', async t => {
  const f = fixture(t);
  f.answer(async () => json(400, { error: 'invalid_grant' }));
  await assert.rejects(f.auth.restore(), e => e.code === 'GOOGLE_TOKEN_REVOKED' && /^GOOGLE_TOKEN_REVOKED: /.test(e.message));
  assert.equal(fs.existsSync(f.vault), false, 'credencial morta removida');
  fs.writeFileSync(f.vault, Buffer.from('x'));
  f.answer(async () => { throw new TypeError('fetch failed'); });
  await assert.rejects(f.auth.restore(), e => e.code === 'GOOGLE_NETWORK'); assert.equal(fs.existsSync(f.vault), true, 'sem rede a sessão salva continua');
  f.answer(async () => json(503, {})); await assert.rejects(f.auth.restore(), e => e.code === 'GOOGLE_UNAVAILABLE'); assert.equal(fs.existsSync(f.vault), true);
  f.answer(async () => json(401, { error: 'invalid_client' })); await assert.rejects(f.auth.restore(), e => e.code === 'GOOGLE_CLIENT_INVALID'); assert.equal(fs.existsSync(f.vault), true);
  f.answer(async () => json(400, { error: 'something_else' })); await assert.rejects(f.auth.restore(), e => e.code === 'GOOGLE_TOKEN_EXCHANGE_FAILED');
});
test('Sem credencial salva a restauração é silenciosa; cofre do Windows indisponível tem código próprio', async t => {
  const f = fixture(t); fs.rmSync(f.vault); assert.equal(await f.auth.restore(), null);
  fs.writeFileSync(f.vault, 'x'); f.auth.safeStorage = { isEncryptionAvailable: () => false };
  await assert.rejects(f.auth.restore(), /WINDOWS_CREDENTIAL_STORAGE_UNAVAILABLE/);
});

test('Login Desktop usa loopback na raiz e envia o mesmo redirect_uri na troca do código', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nvu-auth-loopback-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const realFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = realFetch; });
  let authorizationUrl, tokenBody;
  const auth = new GoogleAuth({
    config: { clientId: 'qa.apps.googleusercontent.com', clientSecret: '' },
    vault: path.join(dir, 'google-session.enc'),
    safeStorage: { isEncryptionAvailable: () => true, encryptString: value => Buffer.from(value) },
    openExternal: async raw => {
      authorizationUrl = new URL(raw);
      const redirect = authorizationUrl.searchParams.get('redirect_uri');
      assert.match(redirect, /^http:\/\/127\.0\.0\.1:\d+$/, 'redirect Desktop sem caminho adicional');
      const callback = new URL(redirect);
      callback.searchParams.set('code', 'authorization-code-for-test');
      callback.searchParams.set('state', authorizationUrl.searchParams.get('state'));
      await new Promise((resolve, reject) => {
        const request = http.get(callback, response => {
          response.resume();
          response.on('end', resolve);
        });
        request.on('error', reject);
      });
    },
  });
  auth.verify = async idToken => { assert.equal(idToken, 'qa-id-token'); };
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://oauth2.googleapis.com/token');
    tokenBody = new URLSearchParams(options.body);
    return json(200, { id_token: 'qa-id-token' });
  };
  const result = await auth.signIn();
  const redirect = authorizationUrl.searchParams.get('redirect_uri');
  assert.equal(new URL(redirect).pathname, '/');
  assert.equal(tokenBody.get('grant_type'), 'authorization_code');
  assert.equal(tokenBody.get('redirect_uri'), redirect);
  assert.equal(tokenBody.get('code'), 'authorization-code-for-test');
  assert.ok(tokenBody.get('code_verifier')?.length >= 43, 'PKCE verifier enviado');
  assert.equal(tokenBody.has('client_secret'), false, 'cliente Desktop público não exige segredo embutido');
  assert.equal(result.idToken, 'qa-id-token');
});

test('Troca de código inclui o segredo OAuth local quando configurado', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nvu-auth-secret-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const realFetch = globalThis.fetch; t.after(() => { globalThis.fetch = realFetch; });
  let tokenBody;
  const auth = new GoogleAuth({
    config: { clientId: 'qa.apps.googleusercontent.com', clientSecret: 'qa-local-desktop-secret' },
    vault: path.join(dir, 'google-session.enc'),
    safeStorage: { isEncryptionAvailable: () => true, encryptString: value => Buffer.from(value) },
    openExternal: async raw => {
      const authorizationUrl = new URL(raw);
      const callback = new URL(authorizationUrl.searchParams.get('redirect_uri'));
      callback.searchParams.set('code', 'authorization-code-for-test');
      callback.searchParams.set('state', authorizationUrl.searchParams.get('state'));
      await new Promise((resolve, reject) => {
        const request = http.get(callback, response => { response.resume(); response.on('end', resolve); });
        request.on('error', reject);
      });
    },
  });
  auth.verify = async idToken => { assert.equal(idToken, 'qa-id-token'); };
  globalThis.fetch = async (_url, options) => {
    tokenBody = new URLSearchParams(options.body);
    return json(200, { id_token: 'qa-id-token' });
  };
  await auth.signIn();
  assert.equal(tokenBody.get('client_secret'), 'qa-local-desktop-secret');
});

test('Falhas OAuth de redirect e código de autorização têm códigos distintos', () => {
  assert.equal(classifyTokenFailure(400, { error: 'redirect_uri_mismatch' })[0], 'GOOGLE_REDIRECT_URI_MISMATCH');
  assert.equal(classifyTokenFailure(400, { error: 'invalid_request', error_description: 'client_secret is missing.' })[0], 'GOOGLE_CLIENT_SECRET_REQUIRED');
  assert.equal(classifyTokenFailure(400, { error: 'invalid_request', error_description: 'Missing required parameter: client_secret' })[0], 'GOOGLE_CLIENT_SECRET_REQUIRED');
  assert.equal(classifyTokenFailure(400, { error: 'invalid_request' })[0], 'GOOGLE_INVALID_REQUEST');
  assert.equal(classifyTokenFailure(400, { error: 'invalid_grant' }, 'authorization_code')[0], 'GOOGLE_AUTH_CODE_REJECTED');
  assert.equal(classifyTokenFailure(400, { error: 'invalid_grant' }, 'refresh_token')[0], 'GOOGLE_TOKEN_REVOKED');
});
