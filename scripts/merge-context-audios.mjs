#!/usr/bin/env node
// Integra ao projeto os MP3 gerados com o gerador do pacote (gerar_audios.py): valida e atualiza o manifesto e o catálogo.
// Uso: node scripts/merge-context-audios.mjs --from <pasta com male/ female/ e os .mp3.json> [--target public/audio/nvu] [--dry-run]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (name, fallback = '') => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const from = opt('--from'), target = path.resolve(root, opt('--target', 'public/audio/nvu')), dry = args.includes('--dry-run');
if (!from) { console.error('Informe --from <pasta com os MP3 novos>'); process.exit(2); }
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const roteiroPath = path.join(target, 'context-roteiro.json'), manifestPath = path.join(target, 'context-manifest.json');
const roteiro = JSON.parse(fs.readFileSync(roteiroPath, 'utf8')), manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const have = (id, voice) => manifest.clips.some(c => c.id === id && c.voice === voice);
const problems = [], added = [];

for (const cue of roteiro.cues) for (const voice of ['male', 'female']) {
  const mp3 = path.join(from, voice, `${cue.id}.mp3`), meta = `${mp3}.json`;
  if (!fs.existsSync(mp3)) continue; // só entra o que foi entregue
  const fail = why => problems.push(`${voice}/${cue.id}: ${why}`);
  if (!fs.existsSync(meta)) { fail('falta o .mp3.json (assinatura do gerador)'); continue; }
  const bytes = fs.readFileSync(mp3); let side;
  try { side = JSON.parse(fs.readFileSync(meta, 'utf8')); } catch { fail('.mp3.json inválido'); continue; }
  const cfg = roteiro.voices[voice];
  if (side.id !== cue.id || side.voice !== voice) fail('o .mp3.json é de outra frase/voz');
  else if (side.text !== cue.text || side.signature?.text !== cue.text) fail('o texto gravado difere do roteiro aprovado');
  else if (side.signature?.engineVoice !== cfg.name || side.signature?.tempo !== cfg.tempo) fail('voz ou velocidade diferentes das aprovadas');
  else if (side.sha256 !== sha(bytes) || side.sizeBytes !== bytes.length) fail('hash/tamanho não conferem com o arquivo');
  else if (bytes.length < 1024 || !(bytes.slice(0, 3).toString('latin1') === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0))) fail('não parece um MP3 válido');
  else if (!(side.durationSeconds >= .3 && side.durationSeconds < 12)) fail('duração fora do esperado');
  else if (have(cue.id, voice) && manifest.clips.find(c => c.id === cue.id && c.voice === voice).sha256 !== side.sha256) fail('já existe um áudio diferente para esta frase (não é sobrescrito)');
  else if (!have(cue.id, voice)) added.push({ cue, voice, mp3, bytes, side });
}
// Cada frase precisa chegar com as DUAS vozes (senão o app não a considera tocável).
for (const id of new Set(added.map(a => a.cue.id))) for (const voice of ['male', 'female'])
  if (!have(id, voice) && !added.some(a => a.cue.id === id && a.voice === voice)) problems.push(`${voice}/${id}: falta a outra voz`);
if (problems.length) { console.error(`REPROVADO (${problems.length}):\n- ${problems.join('\n- ')}`); process.exit(1); }
if (!added.length) { console.log('Nada novo para integrar.'); process.exit(0); }
console.log(`${added.length} MP3 válidos (${new Set(added.map(a => a.cue.id)).size} frases).`);
if (dry) process.exit(0);
for (const a of added) {
  fs.mkdirSync(path.join(target, a.voice), { recursive: true }); fs.writeFileSync(path.join(target, a.voice, `${a.cue.id}.mp3`), a.bytes);
  const { id, voice, path: _p, text, durationSeconds, sizeBytes, sha256, signature } = a.side; manifest.clips.push({ id, voice, path: `${a.voice}/${a.cue.id}.mp3`, text, durationSeconds, sizeBytes, sha256, signature });
}
manifest.revision = roteiro.revision; manifest.expectedCount = roteiro.cues.length * 2; manifest.generatedCount = manifest.clips.length; manifest.complete = manifest.clips.length === manifest.expectedCount;
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
if (path.resolve(target) === path.resolve(root, 'public/audio/nvu')) {
  const r = spawnSync('node', ['scripts/build-context-voice-catalog.mjs'], { cwd: root, encoding: 'utf8' }); process.stdout.write(r.stdout || ''); if (r.status !== 0) { console.error(r.stderr); process.exit(1); }
}
console.log(`Integrado. Manifesto: ${manifest.clips.length}/${manifest.expectedCount} MP3.${manifest.complete ? ' Completo.' : ' Ainda há frases sem áudio.'}`);
