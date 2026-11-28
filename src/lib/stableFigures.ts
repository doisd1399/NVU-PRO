/**
 * Números calculados que a tela mostra (resumo do período, carreira, atividade) ficam SALVOS no aparelho.
 * Enquanto os dados completos ainda estão chegando (cache parcial, catálogo de empresas, parcerias), a tela mostra o último
 * resultado completo em vez de recalcular com dados incompletos e "pular" quando os dados chegam. Quando os dados completos
 * chegam, o número é recalculado e salvo; se ele mudou, é porque mudou de verdade.
 */
const PREFIX = "nvu.figures.v1:";
const MAX_ENTRIES_PER_VIEWER = 40;

export type SavedFigures<T> = { savedAt: number; value: T };

export function figuresKey(viewerId: string, scope: string): string {
  return viewerId && scope ? `${PREFIX}${encodeURIComponent(viewerId)}:${encodeURIComponent(scope)}` : "";
}

export function readFigures<T>(key: string): SavedFigures<T> | null {
  if (!key) return null;
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "null");
    return raw && Number.isFinite(raw.savedAt) && "value" in raw ? raw as SavedFigures<T> : null;
  } catch { return null; }
}

export function writeFigures<T>(key: string, value: T, savedAt = Date.now()): void {
  if (!key) return;
  try {
    const serialized = JSON.stringify({ savedAt, value });
    if (serialized.length > 64 * 1024) return;
    const viewerPrefix = key.slice(0, key.indexOf(":", PREFIX.length) + 1);
    const siblings = Object.keys(localStorage).filter(item => item.startsWith(viewerPrefix) && item !== key)
      .sort((a, b) => (readFigures(a)?.savedAt || 0) - (readFigures(b)?.savedAt || 0));
    while (siblings.length >= MAX_ENTRIES_PER_VIEWER) localStorage.removeItem(siblings.shift()!);
    localStorage.setItem(key, serialized);
  } catch { /* armazenamento cheio ou indisponível: a tela continua com o cálculo ao vivo */ }
}

export function clearFiguresForViewer(viewerId: string): void {
  try {
    const prefix = `${PREFIX}${encodeURIComponent(viewerId)}:`;
    for (const item of Object.keys(localStorage)) if (item.startsWith(prefix)) localStorage.removeItem(item);
  } catch { /* melhor esforço */ }
}

/** O que mostrar agora: o cálculo completo quando os dados estão completos; senão o último completo salvo; sem nada salvo, o ao vivo. */
export function chooseFigures<T>(live: T, saved: SavedFigures<T> | null, settled: boolean): T {
  return settled || !saved ? live : saved.value;
}
