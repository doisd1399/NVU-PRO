// A integração dos MP3 novos aceita só o que confere (texto, voz, hash, duas vozes) e não sobrescreve nada.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
const root = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nvu-merge-'));
try {
  const target = path.join(tmp, 'nvu'), from = path.join(tmp, 'novos'); fs.mkdirSync(target, { recursive: true });
  for (const f of ['context-roteiro.json', 'context-manifest.json']) fs.copyFileSync(path.join(root, 'public/audio/nvu', f), path.join(target, f));
  const roteiro = JSON.parse(fs.readFileSync(path.join(target, 'context-roteiro.json'), 'utf8'));
  const cue = roteiro.cues.find(c => c.id === 'ctx_driver_status_ontrack_1'); assert(cue);
  // O catálogo real já está completo (446/446): para exercitar a integração, a cópia de trabalho "esquece" os 2 clipes desta frase.
  const manifestPath = path.join(target, 'context-manifest.json'), full = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(full.clips.length, 446); full.clips = full.clips.filter(c => c.id !== cue.id); fs.writeFileSync(manifestPath, JSON.stringify(full, null, 2));
  const make = (voice, over = {}, mutateBytes = false) => {
    const dir = path.join(from, voice); fs.mkdirSync(dir, { recursive: true });
    const bytes = Buffer.concat([Buffer.from('ID3'), crypto.randomBytes(4000)]); const cfg = roteiro.voices[voice];
    fs.writeFileSync(path.join(dir, `${cue.id}.mp3`), mutateBytes ? Buffer.concat([bytes, Buffer.from('x')]) : bytes);
    const side = { id: cue.id, voice, path: `${voice}/${cue.id}.mp3`, text: cue.text, durationSeconds: 3.2, sizeBytes: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
      signature: { text: cue.text, engineVoice: cfg.name, tempo: cfg.tempo, sampleRate: 44100, channels: 1, bitrate: '128k', loudnessFilter: 'loudnorm=I=-18.5:TP=-1.5:LRA=7' }, ...over };
    fs.writeFileSync(path.join(dir, `${cue.id}.mp3.json`), JSON.stringify(side));
  };
  const run = (...extra) => spawnSync('node', ['scripts/merge-context-audios.mjs', '--from', from, '--target', target, ...extra], { cwd: root, encoding: 'utf8' });
  make('male'); let r = run('--dry-run'); assert.equal(r.status, 1, 'só uma voz: reprovado'); assert.match(r.stderr, /falta a outra voz/);
  fs.rmSync(from, { recursive: true, force: true }); make('male'); make('female', { text: 'outro texto' }); r = run(); assert.equal(r.status, 1); assert.match(r.stderr, /texto/);
  fs.rmSync(from, { recursive: true, force: true }); make('male'); make('female', {}, true); r = run(); assert.equal(r.status, 1); assert.match(r.stderr, /hash/);
  fs.rmSync(from, { recursive: true, force: true }); make('male'); make('female', { signature: { text: cue.text, engineVoice: 'outra-voz', tempo: 1 } }); r = run(); assert.equal(r.status, 1); assert.match(r.stderr, /voz ou velocidade/);
  const before = fs.readFileSync(path.join(target, 'context-manifest.json'), 'utf8'); assert.equal(fs.existsSync(path.join(target, 'male')), false, 'reprovado não copia nada');
  fs.rmSync(from, { recursive: true, force: true }); make('male'); make('female'); r = run(); assert.equal(r.status, 0, r.stderr + r.stdout); assert.match(r.stdout, /Integrado/);
  const manifest = JSON.parse(fs.readFileSync(path.join(target, 'context-manifest.json'), 'utf8')); assert.equal(manifest.clips.length, 446);
  assert(fs.existsSync(path.join(target, 'male', `${cue.id}.mp3`)) && fs.existsSync(path.join(target, 'female', `${cue.id}.mp3`)));
  assert.notEqual(fs.readFileSync(path.join(target, 'context-manifest.json'), 'utf8'), before);
  r = run(); assert.equal(r.status, 0); assert.match(r.stdout, /Nada novo/, 'repetir é idempotente');
  console.log('CONTEXT_MERGE_AUDIOS_PASS: aceita só texto, voz, hash e duas vozes conferidos; não sobrescreve; idempotente.');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
