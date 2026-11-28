import { VOICE_CATALOG } from './voiceCatalog';
import { CONTEXT_PLAYABLE_IDS, isContextCue } from './assistant/contextCatalog';
const CACHE_NAME = 'nvu-voice-v2-approved';
let warmed = false;
let warming: Promise<void> | null = null;
/** Cache Storage só aceita http(s): no Windows (nvu://) os MP3 já são arquivos locais e ele nem é tentado (antes cada tentativa baixava e falhava, competindo com a fala). */
const cacheUsable = () => typeof caches !== 'undefined' && (typeof location === 'undefined' || /^https?:$/.test(location.protocol));
const urlFor = (voice: string, cue: string) => `${import.meta.env.BASE_URL}audio/nvu/${voice}/${cue}.mp3`;
/** Static local assets only. No synthesis, remote provider, credentials or Firebase. */
export function warmVoiceAssets(): Promise<void> {
  if (warmed || !cacheUsable()) return Promise.resolve();
  if (warming) return warming;
  warming = (async () => {
    const cache = await caches.open(CACHE_NAME);
    const urls = ['male', 'female'].flatMap(voice => Object.keys(VOICE_CATALOG).map(cue => urlFor(voice, cue)));
    let index = 0;
    await Promise.all(Array.from({ length: 3 }, async () => {
      for (;;) {
        const url = urls[index++]; if (!url) return;
        if (await cache.match(url)) continue;
        const response = await fetch(url, { credentials: 'same-origin', cache: 'force-cache' });
        if (response.ok && response.headers.get('content-type')?.includes('audio/')) await cache.put(url, response);
      }
    }));
    warmed = (await Promise.all(urls.map(url => cache.match(url)))).every(Boolean);
  })().catch(() => undefined).finally(() => { warming = null; });
  return warming;
}
const CONTEXT_CACHE = 'nvu-voice-context-v3';
let contextWarming: Promise<void> | null = null;
const contextWarmed = new Set<string>();
/** Avisos contextuais (ctx_*) da voz escolhida: baixados em segundo plano, 2 por vez, e mantidos para uso offline. Só arquivos locais. */
export function warmContextVoiceAssets(voice: string): Promise<void> {
  if (!cacheUsable() || contextWarmed.has(voice)) return Promise.resolve();
  if (contextWarming) return contextWarming;
  contextWarming = (async () => {
    const cache = await caches.open(CONTEXT_CACHE);
    const urls = CONTEXT_PLAYABLE_IDS.map(cue => urlFor(voice, cue));
    let index = 0;
    await Promise.all(Array.from({ length: 2 }, async () => {
      for (;;) {
        const url = urls[index++]; if (!url) return;
        if (await cache.match(url)) continue;
        const response = await fetch(url, { credentials: 'same-origin', cache: 'force-cache' });
        if (response.ok && response.headers.get('content-type')?.includes('audio/')) await cache.put(url, response);
      }
    }));
    if ((await Promise.all(urls.map(url => cache.match(url)))).every(Boolean)) contextWarmed.add(voice);
  })().catch(() => undefined).finally(() => { contextWarming = null; });
  return contextWarming;
}
export async function resolveVoiceAsset(voice: string, cue: string): Promise<{ url: string; release: () => void }> {
  const url = urlFor(voice, cue);
  try {
    if (cacheUsable()) {
      const cached = await (await caches.open(isContextCue(cue) ? CONTEXT_CACHE : CACHE_NAME)).match(url);
      if (cached) { const local = URL.createObjectURL(await cached.blob()); return { url: local, release: () => URL.revokeObjectURL(local) }; }
    }
  } catch { /* Browser storage can be denied or full. Android uses bundled assets. */ }
  return { url, release: () => {} };
}
