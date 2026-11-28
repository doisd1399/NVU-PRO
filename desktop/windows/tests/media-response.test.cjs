const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createWorld } = require('./helpers/fake-main.cjs');
const { mediaTypeOf, parseRange, serveMedia } = require('../core/media-response.cjs');

const sandbox = t => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nvu-media-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; };
const bytes = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 251));
const bodyOf = async response => Buffer.from(await response.arrayBuffer());

test('Tipos de mídia: só áudio/vídeo passam pelo caminho com tamanho e Range', () => {
  assert.equal(mediaTypeOf('/x/voz.MP3'), 'audio/mpeg'); assert.equal(mediaTypeOf('a.ogg'), 'audio/ogg'); assert.equal(mediaTypeOf('v.webm'), 'video/webm');
  for (const other of ['app.js', 'index.html', 'style.css', 'foto.png', 'dados.json', 'mp3', '']) assert.equal(mediaTypeOf(other), null, other);
});

test('Intervalos: formas válidas, sufixo, limite, ignorados e impossíveis', () => {
  assert.deepEqual(parseRange('bytes=0-9', 100), { kind: 'range', start: 0, end: 9 });
  assert.deepEqual(parseRange('bytes=90-', 100), { kind: 'range', start: 90, end: 99 });
  assert.deepEqual(parseRange('bytes=-10', 100), { kind: 'range', start: 90, end: 99 });
  assert.deepEqual(parseRange('bytes=-500', 100), { kind: 'range', start: 0, end: 99 }, 'sufixo maior que o arquivo devolve tudo');
  assert.deepEqual(parseRange('bytes=50-5000', 100), { kind: 'range', start: 50, end: 99 }, 'fim além do arquivo é cortado');
  for (const ignored of [undefined, '', 'bytes=', 'bytes=-', 'items=0-5', 'bytes=0-5,10-20', 'bytes=9-3', 'bytes=a-b']) assert.deepEqual(parseRange(ignored, 100), { kind: 'none' }, String(ignored));
  for (const impossible of ['bytes=100-', 'bytes=500-600', 'bytes=-0']) assert.deepEqual(parseRange(impossible, 100), { kind: 'unsatisfiable' }, impossible);
  assert.deepEqual(parseRange('bytes=0-0', 0), { kind: 'unsatisfiable' });
});

test('Resposta de mídia: 200 com tamanho, 206 com Content-Range e 416, sempre com a Content-Security-Policy', async t => {
  const dir = sandbox(t), file = path.join(dir, 'voz.mp3'); fs.writeFileSync(file, bytes);
  const extra = { 'Content-Security-Policy': "default-src 'self'" };
  const full = await serveMedia(file, 'audio/mpeg', undefined, extra);
  assert.equal(full.status, 200); assert.equal(full.headers.get('content-type'), 'audio/mpeg');
  assert.equal(full.headers.get('content-length'), '1000'); assert.equal(full.headers.get('accept-ranges'), 'bytes');
  assert.equal(full.headers.get('content-security-policy'), "default-src 'self'"); assert.deepEqual(await bodyOf(full), bytes);
  const part = await serveMedia(file, 'audio/mpeg', 'bytes=100-199', extra);
  assert.equal(part.status, 206); assert.equal(part.headers.get('content-range'), 'bytes 100-199/1000'); assert.equal(part.headers.get('content-length'), '100');
  assert.deepEqual(await bodyOf(part), bytes.subarray(100, 200)); assert.equal(part.headers.get('content-security-policy'), "default-src 'self'");
  const tail = await serveMedia(file, 'audio/mpeg', 'bytes=-50'); assert.equal(tail.headers.get('content-range'), 'bytes 950-999/1000'); assert.deepEqual(await bodyOf(tail), bytes.subarray(950));
  const open = await serveMedia(file, 'audio/mpeg', 'bytes=0-'); assert.equal(open.status, 206); assert.equal(open.headers.get('content-length'), '1000');
  const past = await serveMedia(file, 'audio/mpeg', 'bytes=1000-', extra);
  assert.equal(past.status, 416); assert.equal(past.headers.get('content-range'), 'bytes */1000'); assert.equal(past.headers.get('content-security-policy'), "default-src 'self'");
  const empty = path.join(dir, 'vazio.mp3'); fs.writeFileSync(empty, '');
  const none = await serveMedia(empty, 'audio/mpeg'); assert.equal(none.status, 200); assert.equal(none.headers.get('content-length'), '0'); assert.equal((await bodyOf(none)).length, 0);
});

test('O protocolo nvu:// serve as vozes (MP3) com tamanho e Range, e o resto continua pelo caminho original', async t => {
  const dir = sandbox(t), resources = path.join(dir, 'resources');
  fs.mkdirSync(path.join(resources, 'web/audio/nvu/male'), { recursive: true }); fs.mkdirSync(path.join(resources, 'plugin'), { recursive: true });
  fs.writeFileSync(path.join(resources, 'web/index.html'), '<html><script>1</script></html>');
  fs.writeFileSync(path.join(resources, 'web/audio/nvu/male/driver_greet_morning_idle.mp3'), bytes);
  fs.copyFileSync(path.join(__dirname, '../plugin/bin/nvu_scs_telemetry.dll'), path.join(resources, 'plugin/nvu_scs_telemetry.dll'));
  const w = createWorld(dir, { process: { resourcesPath: resources } });
  w.app.isPackaged = true;
  let serve; w.electron.protocol.handle = (scheme, handler) => { if (scheme === 'nvu') serve = handler; };
  const generic = []; w.electron.net.fetch = async url => { generic.push(String(url)); return new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } }); };
  w.start(); await w.settle(); assert.equal(typeof serve, 'function');
  const url = 'nvu://app/audio/nvu/male/driver_greet_morning_idle.mp3';
  const whole = await serve({ url, method: 'GET', headers: new Headers() });
  assert.equal(whole.status, 200); assert.equal(whole.headers.get('content-type'), 'audio/mpeg'); assert.equal(whole.headers.get('content-length'), '1000');
  assert.equal(whole.headers.get('accept-ranges'), 'bytes'); assert.match(whole.headers.get('content-security-policy'), /default-src 'self'/); assert.deepEqual(await bodyOf(whole), bytes);
  const slice = await serve({ url, method: 'GET', headers: new Headers({ range: 'bytes=0-99' }) });
  assert.equal(slice.status, 206); assert.equal(slice.headers.get('content-range'), 'bytes 0-99/1000'); assert.deepEqual(await bodyOf(slice), bytes.subarray(0, 100));
  assert.equal((await serve({ url, method: 'GET' })).status, 200, 'sem cabeçalhos na requisição também funciona');
  assert.deepEqual(generic, [], 'nenhum MP3 passa pelo net.fetch genérico (sem tamanho nem Range)');
  assert.equal((await serve({ url: 'nvu://app/audio/nvu/male/nao_existe.mp3', method: 'GET' })).status, 404);
  fs.writeFileSync(path.join(resources, 'fora.mp3'), bytes);
  assert.equal((await serve({ url: 'nvu://app/..%2ffora.mp3', method: 'GET' })).status, 403, 'não sai da pasta da interface (barra codificada)');
  assert.equal((await serve({ url: 'nvu://app/audio/..%2f..%2f..%2ffora.mp3', method: 'GET' })).status, 403);
  await serve({ url: 'nvu://app/', method: 'GET' }); assert.equal(generic.length, 1, 'a interface continua pelo caminho original');
});
