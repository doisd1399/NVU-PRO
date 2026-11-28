// Integridade dos 446 MP3 do assistente contextual (223 frases × 2 vozes), catálogo TS, lista nativa e cache offline.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(import.meta.dirname, '..');
const dir = path.join(root, 'public/audio/nvu');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const roteiro = JSON.parse(fs.readFileSync(path.join(dir, 'context-roteiro.json'), 'utf8'));
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'context-manifest.json'), 'utf8'));
// Roteiro rev. 5: 174 frases do pacote + 33 frases de incentivo (boletim) + 1 frase do aviso de conquista (v118) + 14 frases de direcionamento por categoria (v122), todas gravadas nas duas vozes.
assert.equal(roteiro.cues.length, 223); assert.equal(roteiro.revision, 7); assert.deepEqual(manifest.errors ?? [], []);
const withAudio = roteiro.cues.filter(c => manifest.clips.some(k => k.id === c.id && k.voice === 'male') && manifest.clips.some(k => k.id === c.id && k.voice === 'female'));
const pending = roteiro.cues.filter(c => !withAudio.includes(c));
assert.equal(pending.length, 0, 'catálogo completo: 223 frases com as duas vozes (446 MP3)'); assert.equal(manifest.clips.length, 446);
assert.equal(withAudio.length * 2, manifest.clips.length, 'todo clipe do manifesto pertence a uma frase do roteiro e tem as duas vozes');
for (const c of pending) { assert(c.fallback === 'progress_tier' || c.fallback == null || roteiro.cues.some(x => x.id === c.fallback && withAudio.includes(x)), `${c.id}: reserva inválida`); }
assert.equal(roteiro.cues.filter(c => c.source === 'revisao-4-incentivo').length, 33);
for (const c of roteiro.cues.filter(c => c.source === 'revisao-4-incentivo')) assert.doesNotMatch(c.text, /\d/, `${c.id}: áudio universal não fala número`);
assert.equal(roteiro.cues.filter(c => c.id.startsWith('ctx_rank_position_')).length, 100, 'posições 1 a 100');
assert.equal(roteiro.cues.length - 100 - 33 - 1 - 15, 74, '74 falas de acompanhamento e gestão (+ 33 do boletim + 1 de conquista + 15 de direcionamento)');
for (let n = 1; n <= 100; n++) assert(roteiro.cues.some(c => c.id === `ctx_rank_position_${String(n).padStart(3, '0')}`), `posição ${n}`);
assert(roteiro.cues.some(c => c.id === 'ctx_rank_current_uncovered'), 'gravação universal acima de 100');
assert.deepEqual(manifest.voices, { male: { name: 'pt-BR-AntonioNeural', tempo: 1.24 }, female: { name: 'pt-BR-FranciscaNeural', tempo: 1.12 } }, 'vozes e velocidade preservadas');

// Arquivos finais: hash, tamanho, duração e texto idênticos ao manifesto/roteiro.
let seconds = 0;
for (const voice of ['male', 'female']) for (const cue of withAudio) {
  const clip = manifest.clips.find(c => c.id === cue.id && c.voice === voice); assert(clip, `${voice}:${cue.id} ausente no manifesto`);
  assert.equal(clip.path, `${voice}/${cue.id}.mp3`); assert.equal(clip.text, cue.text, `texto de ${cue.id}`);
  const bytes = fs.readFileSync(path.join(dir, clip.path));
  assert.equal(bytes.length, clip.sizeBytes, `tamanho ${clip.path}`); assert.equal(sha(bytes), clip.sha256, `sha256 ${clip.path}`);
  assert(bytes.length >= 1024 && clip.durationSeconds >= .3 && clip.durationSeconds < 12, `duração ${clip.path}`);
  assert.equal(bytes.slice(0, 3).toString('latin1') === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0), true, `${clip.path} é MP3`);
  seconds += clip.durationSeconds;
}
// Os áudios originais restaurados do Modo Pro continuam exatamente como estavam.
const original = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
assert.equal(original.clips.length, 98, 'originais: 49 frases × 2 vozes');
for (const clip of original.clips) assert.equal(sha(fs.readFileSync(path.join(dir, clip.path))), clip.sha256, `original alterado: ${clip.path}`);
for (const cue of roteiro.cues) assert(!original.clips.some(c => c.id === cue.id), 'nenhum ctx_ sobrescreve um áudio original');
if (pending.length) console.log(`AVISO: ${pending.length} frases aprovadas ainda aguardam áudio (${pending.length * 2} MP3).`);

// Catálogo TS e lista nativa sincronizados com o roteiro.
const sync = spawnSync('node', ['scripts/build-context-voice-catalog.mjs', '--check'], { cwd: root, encoding: 'utf8' });
assert.equal(sync.status, 0, `catálogo TS/Java desatualizado: ${sync.stderr}`);
const java = fs.readFileSync(path.join(root, 'android/app/src/main/java/com/nvu/operacional/NvuVoiceContextCues.java'), 'utf8');
for (const cue of withAudio) assert(java.includes(`"${cue.id}"`), `lista nativa sem ${cue.id}`);
for (const cue of pending) assert(!java.includes(`"${cue.id}"`), `${cue.id} sem áudio não pode estar na lista nativa`);
assert(fs.readFileSync(path.join(root, 'android/app/src/main/java/com/nvu/operacional/NvuVoicePlayback.java'), 'utf8').includes('NvuVoiceContextCues.IDS.contains(cue)'));

// Cache offline: só arquivos locais, 2 por vez, hash conferido depois, voz escolhida.
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'nvu-ctx-assets-'));
const previous = { caches: globalThis.caches, fetch: globalThis.fetch }; const entries = new Map(); let downloads = 0, parallel = 0, peak = 0;
globalThis.caches = { open: async () => ({ match: async url => entries.get(url)?.clone(), put: async (url, response) => { entries.set(url, response.clone()); } }) };
globalThis.fetch = async url => { assert(String(url).startsWith('/audio/nvu/male/ctx_'), 'só áudio contextual local da voz escolhida'); downloads++; parallel++; peak = Math.max(peak, parallel);
  await new Promise(r => setTimeout(r, 1)); parallel--; return new Response(fs.readFileSync(path.join(root, 'public', String(url))), { headers: { 'content-type': 'audio/mpeg' } }); };
try {
  const bundle = path.join(temp, 'cache.mjs');
  await build({ entryPoints: [path.join(root, 'src/lib/voiceAssetCache.ts')], bundle: true, format: 'esm', platform: 'node', outfile: bundle, define: { 'import.meta.env.BASE_URL': '"/"' } });
  const cache = await import(pathToFileURL(bundle).href);
  await Promise.all([cache.warmContextVoiceAssets('male'), cache.warmContextVoiceAssets('male')]);
  assert.equal(downloads, 223); assert.equal(entries.size, 223); assert(peak <= 2, `no máximo 2 downloads simultâneos (pico ${peak})`);
  globalThis.fetch = async () => { throw Error('offline'); };
  for (const clip of manifest.clips.filter(c => c.voice === 'male')) {
    const asset = await cache.resolveVoiceAsset('male', clip.id); assert(asset.url.startsWith('blob:'), 'toca offline');
    const bytes = Buffer.from(await (await previous.fetch(asset.url)).arrayBuffer()); assert.equal(sha(bytes), clip.sha256); asset.release();
  }
  await cache.warmContextVoiceAssets('male'); assert.equal(downloads, 223, 'segunda aquecida não baixa de novo');
  globalThis.caches = { open: async () => { throw Error('storage denied'); } };
  const fallback = await cache.resolveVoiceAsset('female', 'ctx_rank_position_001'); assert.equal(fallback.url, '/audio/nvu/female/ctx_rank_position_001.mp3', 'armazenamento negado cai no arquivo local');
} finally { Object.assign(globalThis, previous); fs.rmSync(temp, { recursive: true, force: true }); }
console.log(`CONTEXT_ASSETS_PASS: ${manifest.clips.length} MP3 (${Math.round(seconds)} s no total), hashes, 98 originais intactos, catálogo TS/Java sincronizados e cache offline verificado.`);
