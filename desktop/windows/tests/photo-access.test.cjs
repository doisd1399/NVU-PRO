const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PHOTO_HOSTS, photoResponseHeaders } = require('../core/photo-access.cjs');
const { createWorld } = require('./helpers/fake-main.cjs');

const origin = 'nvu://app';
const photo = extra => ({ url: 'https://firebasestorage.googleapis.com/v0/b/qa/o/foto?alt=media', method: 'GET', resourceType: 'xhr', responseHeaders: { 'content-type': ['image/webp'] }, ...extra });

test('Fotos no Windows: a leitura dos bytes é liberada só para a interface da NVU', () => {
  const headers = photoResponseHeaders(photo(), origin);
  assert.deepEqual(headers['Access-Control-Allow-Origin'], [origin]);
  assert.deepEqual(headers['content-type'], ['image/webp'], 'os outros cabeçalhos seguem como vieram');
});

test('Fotos no Windows: envios, outros servidores e respostas que já têm permissão não mudam', () => {
  assert.equal(photoResponseHeaders(photo({ method: 'POST' }), origin), null);
  assert.equal(photoResponseHeaders(photo({ method: 'OPTIONS' }), origin), null);
  assert.equal(photoResponseHeaders(photo({ resourceType: 'image' }), origin), null);
  assert.equal(photoResponseHeaders(photo({ url: 'https://example.com/foto.png' }), origin), null);
  assert.equal(photoResponseHeaders(photo({ url: 'https://firebasestorage.googleapis.com.example.com/foto.png' }), origin), null);
  assert.equal(photoResponseHeaders(photo({ url: 'http://storage.googleapis.com/foto.png' }), origin), null);
  assert.equal(photoResponseHeaders(photo({ responseHeaders: { 'access-control-allow-origin': ['*'] } }), origin), null);
});

test('Fotos no Windows: os mesmos servidores do download nativo do Android', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../../src/services/photoDownload.ts'), 'utf8');
  const native = [...source.match(/NATIVE_HOSTS = new Set\(\[([\s\S]*?)\]\)/)[1].matchAll(/"([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual([...PHOTO_HOSTS].sort(), native.sort());
});

test('Fotos no Windows: o aplicativo registra a liberação ao abrir', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nvu-photo-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const w = createWorld(dir); w.start(); await w.settle();
  assert(w.state.photoAccess, 'onHeadersReceived registrado');
  assert.deepEqual(w.state.photoAccess.filter.urls, PHOTO_HOSTS.map(host => `https://${host}/*`));
  let answer; w.state.photoAccess.listener(photo(), value => { answer = value; });
  assert.deepEqual(answer.responseHeaders['Access-Control-Allow-Origin'], [origin]);
  w.app.emit('before-quit');
});
