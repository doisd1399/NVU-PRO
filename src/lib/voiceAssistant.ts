import { warmVoiceAssets, warmContextVoiceAssets, resolveVoiceAsset } from './voiceAssetCache';
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { VoiceCueId } from './voiceCatalog';
import { VoiceAssistantController, voiceGain, type VoicePlay, type VoiceSettings, type VoiceTransport } from './voiceAssistantCore';

export type NativeVoiceStatus = { configured: boolean; enabled: boolean; followUp: boolean; accountSet: boolean; respectPhone: boolean; mode: string; lastDecision: string; lastDecisionAt: number };
interface NativeVoice {
  status(): Promise<NativeVoiceStatus>;
  configure(options: VoiceSettings & { userId: string }): Promise<{ busy: boolean }>;
  play(options: { cue: string; token: string; priority: number; expiresAt: number; dedupeKey?: string; chain?: boolean; volume?: number; essential?: boolean }): Promise<{ played: boolean; failed?: boolean }>;
  stop(options: { token?: string }): Promise<void>;
  addListener(name: 'state', listener: (state: { busy: boolean; token?: string; stage?: string }) => void): Promise<PluginListenerHandle>;
}
const Native = registerPlugin<NativeVoice>('NvuVoice');
const native = () => Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('NvuVoice');
/** Estado da voz nativa do Modo Pro (Android): o que está ligado e por que o último aviso falou ou ficou quieto. Fora do Android: null. */
export async function readNativeVoiceStatus(): Promise<NativeVoiceStatus | null> {
  if (!native()) return null;
  try { return await Native.status(); } catch { return null; }   // APK antigo sem o método: simplesmente não mostra
}

class AssistantTransport implements VoiceTransport {
  private player: HTMLAudioElement | null = null;
  private finish: ((result: 'played' | 'blocked' | 'failed' | 'skipped') => void) | null = null;
  private token = '';
  private nativeStarted: (() => void) | null = null;
  private configured = Promise.resolve();
  private listening = false;
  configure(settings: VoiceSettings, userId: string) {
    if (this.player) this.player.volume = voiceGain(Math.min(settings.volume, settings.maxVolume));
    if (!native()) { if (settings.enabled && userId) void warmVoiceAssets().then(() => settings.context ? warmContextVoiceAssets(settings.voice) : undefined); return; }
    if (!this.listening) {
      this.listening = true;
      void Native.addListener('state', state => {
        voiceAssistant.setExternalBusy(state.busy);
        if (state.token === this.token && state.stage === 'started') this.nativeStarted?.();
      }).catch(() => { this.listening = false; });
    }
    this.configured = this.configured.then(async () => {
      const state = await Native.configure({ ...settings, volume: voiceGain(Math.min(settings.volume, settings.maxVolume)), userId });
      voiceAssistant.setExternalBusy(state.busy);
    }).catch(() => undefined);
  }
  play(request: VoicePlay): ReturnType<VoiceTransport['play']> {
    this.token = request.token;
    if (native()) {
      this.nativeStarted = request.onStart;
      return Promise.race([this.configured, new Promise<void>(resolve => setTimeout(resolve, 1500))]).then(() => this.token !== request.token || Date.now() >= request.expiresAt ? { played: false, failed: false } : Native.play({ cue: request.cue, token: request.token,
        priority: request.priority, expiresAt: request.expiresAt, dedupeKey: request.dedupeKey, chain: request.chain === true,
        volume: voiceGain(request.volume), essential: request.essential === true })).then(result =>
        result.played ? 'played' : result.failed ? 'failed' : 'skipped').catch(() => 'failed');
    }
    return this.playWeb(request);
  }
  private async playWeb(request: VoicePlay): ReturnType<VoiceTransport['play']> {
    if (typeof Audio === 'undefined') return 'failed';
    const asset = await resolveVoiceAsset(request.voice, request.cue);
    if (this.token !== request.token || Date.now() >= request.expiresAt) { asset.release(); return 'skipped'; }
    const player = new Audio(asset.url);
    this.player = player;
    player.volume = voiceGain(request.volume);
    player.preload = 'auto';
    return new Promise<'played' | 'blocked' | 'failed' | 'skipped'>(resolve => {
      let finished = false;
      const timer = setTimeout(() => done('failed'), 15_000);
      const done = (result: 'played' | 'blocked' | 'failed' | 'skipped') => {
        if (finished) return; finished = true; clearTimeout(timer);
        player.onended = player.onerror = null;
        asset.release(); player.pause(); player.removeAttribute('src'); player.load();
        if (this.player === player) { this.player = null; this.finish = null; }
        resolve(result);
      };
      this.finish = done;
      player.onended = () => done('played');
      player.onerror = () => done('failed');
      // Call play synchronously when invoked by a trusted user gesture.
      void player.play().then(() => { if (!finished) request.onStart(); }).catch(error =>
        done(error?.name === 'NotAllowedError' ? 'blocked' : 'failed'));
    });
  }
  stop() {
    if (native() && this.token) void Native.stop({ token: this.token }).catch(() => undefined);
    this.nativeStarted = null; this.token = '';
    this.finish?.('skipped');
  }
}

export const voiceAssistant = new VoiceAssistantController({ transport: new AssistantTransport(),
  storage: () => { try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; } } });

export const VOICE_CUE_EVENT = 'nvu:voice-cue';
export type ConfirmedVoiceEvent = { cue: VoiceCueId; eventId: string; userId: string; companyId: string; at: number };
/** Observational only: never throw into registration or operational commands. */
export function emitVoiceCue(event: Omit<ConfirmedVoiceEvent, 'at'>) {
  try { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(VOICE_CUE_EVENT, { detail: { ...event, at: Date.now() } })); } catch { /* silent audio failure */ }
}

/** V2 intentionally disables automatic page narration. */
export function voiceCueForRoute(_pathname: string, _state: unknown): VoiceCueId | undefined { return undefined; }
