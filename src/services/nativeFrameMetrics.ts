import { Capacitor, registerPlugin } from "@capacitor/core";

/**
 * B167: quadros e memória medidos pelo Android (NvuFrameMetricsPlugin), fora do JavaScript. No navegador e em APKs
 * sem o plugin as funções devolvem null e nada muda.
 */
export type NativeMemory = {
  pssMb?: number; javaHeapMb?: number; nativeHeapMb?: number; deviceTotalMb?: number; deviceAvailMb?: number;
  lowMemory?: boolean; memoryClassMb?: number; lowRamDevice?: boolean;
  /** B170: "debug" = Debug.getMemoryInfo (leitura na hora); sem o campo, APK antigo (leitura limitada pelo Android). */
  pssSource?: string;
};
export type NativeFrameWindow = {
  windowMs: number; frames: number; intervals: number; maxIntervalMs: number; over33: number; over50: number; over100: number;
  maxFrameMs: number; slowFrames: number; droppedReported: number; hist: number[]; refreshHz: number; memory?: NativeMemory;
  /** B172: etapas (ms) do quadro mais longo, e o maior bloqueio da thread principal do Android com o que ela executava. */
  worstStages?: Record<string, number>;
  blocked?: { ms: number; stack: string };
};
/** B172: taxa atual da tela, taxas aceitas, taxa pedida pelo app (0 = escolha do sistema) e economia de bateria. */
export type NativeDisplay = { hz: number; supported: number[]; requested: number; powerSave: boolean };
type FrameMetricsPlugin = {
  start: () => Promise<{ refreshHz?: number }>;
  stop: () => Promise<NativeFrameWindow>;
  memory: () => Promise<NativeMemory>;
  display: () => Promise<NativeDisplay>;
};
const PLUGIN = "NvuFrameMetrics";
const plugin = registerPlugin<FrameMetricsPlugin>(PLUGIN);
const available = () => { try { return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable(PLUGIN); } catch { return false; } };

export async function startNativeFrames(): Promise<boolean> {
  if (!available()) return false;
  try { await plugin.start(); return true; } catch { return false; }
}
export async function stopNativeFrames(): Promise<NativeFrameWindow | null> {
  if (!available()) return null;
  try { return await plugin.stop(); } catch { return null; }
}
export async function nativeMemory(): Promise<NativeMemory | null> {
  if (!available()) return null;
  try { return await plugin.memory(); } catch { return null; }
}
export async function nativeDisplay(): Promise<NativeDisplay | null> {
  if (!available()) return null;
  try { return await plugin.display(); } catch { return null; }
}
/**
 * Memória JavaScript em uso (MB) quando o WebView informa (Chromium). Aproximada: sem a opção de medida precisa o
 * Chromium arredonda e guarda o valor por um tempo (no aparelho ficou parada em 48,1 MB); serve só para tendência longa.
 */
export function jsHeapMb(): number | null {
  const memory = (performance as Performance & { memory?: { usedJSHeapSize?: number } }).memory;
  return memory?.usedJSHeapSize ? Math.round(memory.usedJSHeapSize / 104857.6) / 10 : null;
}
