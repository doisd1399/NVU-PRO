// Gera o catálogo TypeScript e a lista nativa dos 174 avisos contextuais a partir das fontes do pacote
// (public/audio/nvu/context-roteiro.json e context-manifest.json). Uso: node scripts/build-context-voice-catalog.mjs [--check]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'public/audio/nvu');
const roteiro = JSON.parse(fs.readFileSync(path.join(dir, 'context-roteiro.json'), 'utf8'));
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'context-manifest.json'), 'utf8'));
const roleOf = { motorista: 'driver', empresario: 'admin', ambos: 'both' };
const clipOf = (id, voice) => manifest.clips.find(c => c.id === id && c.voice === voice);
/** Uma frase só é tocável quando existem os DOIS arquivos (as duas vozes). Sem eles, o app usa a reserva (fallback) ou fica em silêncio. */
const hasAudio = id => Boolean(clipOf(id, 'male') && clipOf(id, 'female'));
const round1 = n => Math.round(n * 10) / 10;
const duration = (cue, voice) => {
  const clip = clipOf(cue.id, voice);
  if (clip) return round1(clip.durationSeconds);
  const fb = roteiro.cues.find(c => c.id === cue.fallback); const fbClip = fb && clipOf(fb.id, voice);
  return fbClip ? round1(fbClip.durationSeconds) : 4;
};
const rows = roteiro.cues.map(c => {
  if (!roleOf[c.role]) throw Error(`papel desconhecido em ${c.id}: ${c.role}`);
  return `  ${JSON.stringify(c.id)}: { role: ${JSON.stringify(roleOf[c.role])}, kind: ${JSON.stringify(c.kind)}, priority: ${c.priority}, action: ${JSON.stringify(c.action)}, category: ${JSON.stringify(c.category)}, supersedes: ${JSON.stringify(c.supersedes)}, seconds: { male: ${duration(c, 'male')}, female: ${duration(c, 'female')} }, audio: ${hasAudio(c.id)}, group: ${JSON.stringify(c.group ?? null)}, fallback: ${JSON.stringify(c.fallback ?? null)}, text: ${JSON.stringify(c.text)} }`;
});
const ts = `/* Gerado por scripts/build-context-voice-catalog.mjs a partir de public/audio/nvu/context-roteiro.json. Não editar à mão. */
export type ContextRole = 'driver' | 'admin' | 'both';
export type ContextKind = 'event' | 'progress' | 'combined' | 'summary';
export type ContextCue = { role: ContextRole; kind: ContextKind; priority: number; action: string; category: string; supersedes: readonly string[]; seconds: { male: number; female: number }; text: string;
  /** Existem os MP3 das duas vozes. false = frase aprovada aguardando gravação (usa a reserva ou fica em silêncio). */ audio: boolean;
  /** Variações da mesma frase (alternam para não repetir). */ group: string | null; /** Outra frase (ou 'progress_tier') usada enquanto o áudio não existe. */ fallback: string | null };
export const CONTEXT_CATALOG_REVISION = ${roteiro.revision};
export const CONTEXT_CATALOG = {
${rows.join(',\n')}
} as const satisfies Record<string, ContextCue>;
export type ContextCueId = keyof typeof CONTEXT_CATALOG;
export const CONTEXT_CUE_IDS = Object.keys(CONTEXT_CATALOG) as ContextCueId[];
export const isContextCue = (id: string): id is ContextCueId => Object.prototype.hasOwnProperty.call(CONTEXT_CATALOG, id);
/** Frases com áudio nas duas vozes (as únicas que o canal de voz consegue tocar). */
export const CONTEXT_PLAYABLE_IDS = CONTEXT_CUE_IDS.filter(id => (CONTEXT_CATALOG[id] as ContextCue).audio);
export const contextVariants = (group: string): ContextCueId[] => CONTEXT_CUE_IDS.filter(id => (CONTEXT_CATALOG[id] as ContextCue).group === group);
`;
const java = `package com.nvu.operacional;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/** Gerado por scripts/build-context-voice-catalog.mjs. Lista fechada dos avisos contextuais (ctx_*) tocáveis pelo canal único de voz. */
final class NvuVoiceContextCues {
    private NvuVoiceContextCues() { }
    static final Set<String> IDS = new HashSet<>(Arrays.asList(
${roteiro.cues.filter(c => hasAudio(c.id)).map(c => `        ${JSON.stringify(c.id)}`).join(',\n')}
    ));
}
`;
const out = [[path.join(root, 'src/lib/assistant/contextCatalog.ts'), ts], [path.join(root, 'android/app/src/main/java/com/nvu/operacional/NvuVoiceContextCues.java'), java]];
let stale = false;
for (const [file, content] of out) {
  if (process.argv.includes('--check')) { if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== content) { console.error('desatualizado:', path.relative(root, file)); stale = true; } }
  else { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); console.log('gerado', path.relative(root, file)); }
}
if (stale) process.exit(1);
