import type { Firestore } from "firebase/firestore";
import { cacheDisplayImage, cachedDisplayImage, displayImageViewer, readDisplayImage } from "./displayImageStore";
import { lookupRemoteVehiclePhoto } from "./vehiclePhotoRepository";
import { getVehiclePhotoRecord } from "./vehiclePhotoStore";

/**
 * Fotos de veículos da Arena (capas dos desafios, sala, seletor): mostrar NA HORA o que já foi visto, funcionar sem conexão e só ir à rede
 * para conferir se mudou.
 *
 * Por que antes demorava: o Firestore do app não guarda nada em disco (`memoryLocalCache`), então toda visita consultava a rede para
 * descobrir o endereço de cada foto e depois baixava a imagem inteira de novo; sem conexão nem o endereço se descobria.
 *
 * Agora há três camadas, da mais rápida para a mais lenta:
 *  1. memória: o índice (dono + veículo → endereço da foto) e a imagem já decodificada do cofre (`displayImageStore`);
 *  2. disco: o índice (localStorage, por pessoa) e os bytes no cofre (IndexedDB) / a cópia da Garagem do aparelho (`vehiclePhotoStore`);
 *  3. rede: a consulta ao Firestore (com tempo limite) e o download, que só acontecem para conferir/atualizar.
 * O índice é por DONO + VEÍCULO (não por simulador): o código do simulador varia entre quem grava e quem lê.
 */
export type PhotoRef = { userId: string; vehicleId: string; /** códigos prováveis do simulador, o mais provável primeiro (o canônico) */ simulatorIds: readonly string[]; name?: string };

const INDEX_PREFIX = "nvu-arena-photo-index:v1:", MAX_ENTRIES = 160, RECHECK_MS = 90_000, REMOTE_TIMEOUT_MS = 8_000;
type Entry = { url: string; at: number };
const indexes = new Map<string, Map<string, Entry>>();
const checked = new Map<string, { at: number; found: boolean }>();
const flights = new Map<string, Promise<string | null>>();

export const photoRefKey = (ref: Pick<PhotoRef, "userId" | "vehicleId">): string => `${ref.userId}|${ref.vehicleId}`;

function readIndex(viewer: string): Map<string, Entry> {
  let index = indexes.get(viewer);
  if (index) return index;
  index = new Map();
  try {
    const rows = JSON.parse(localStorage.getItem(INDEX_PREFIX + viewer) || "[]") as [string, Entry][];
    for (const [key, entry] of Array.isArray(rows) ? rows : []) if (typeof key === "string" && /^https:\/\//.test(entry?.url || "")) index.set(key, { url: entry.url, at: Number(entry.at) || 0 });
  } catch { /* sem armazenamento: só a memória da sessão */ }
  indexes.set(viewer, index);
  return index;
}
function writeIndex(viewer: string): void {
  const index = readIndex(viewer);
  while (index.size > MAX_ENTRIES) index.delete(index.keys().next().value as string); // o mais antigo sai primeiro
  try { localStorage.setItem(INDEX_PREFIX + viewer, JSON.stringify([...index])); } catch { /* cota cheia: continua só na memória */ }
}
function remember(viewer: string, key: string, url: string): void {
  const index = readIndex(viewer);
  index.delete(key); index.set(key, { url, at: Date.now() });
  writeIndex(viewer);
}
function forget(viewer: string, key: string): void { if (readIndex(viewer).delete(key)) writeIndex(viewer); }

/** O que já está na memória, sem esperar nada: o endereço lembrado + a imagem já guardada. "" quando ainda não dá. */
export function peekVehiclePhoto(ref: PhotoRef): string {
  const viewer = displayImageViewer(), entry = readIndex(viewer).get(photoRefKey(ref));
  return entry ? readDisplayImage(viewer, entry.url) : "";
}

/** Cópia da Garagem do aparelho (a do próprio dono e as já baixadas): `pending` = foto ainda não publicada, que vale mais que a da rede. */
async function localCopy(ref: PhotoRef): Promise<{ src: string; pending: boolean } | null> {
  for (const simulatorId of new Set(ref.simulatorIds.filter(Boolean))) {
    try {
      const record = await getVehiclePhotoRecord({ userId: ref.userId, simulatorId, vehicleId: ref.vehicleId });
      if (record) return { src: record.imageDataUrl, pending: record.status === "pending" || Boolean(record.needsPublication) };
    } catch { /* identidade incompleta ou armazenamento indisponível */ }
  }
  return null;
}

/** Só o que há no aparelho (sem rede): o caminho rápido, que também é o que funciona offline. "" quando não há nada guardado. */
export async function cachedVehiclePhoto(ref: PhotoRef): Promise<string> {
  const viewer = displayImageViewer(), entry = readIndex(viewer).get(photoRefKey(ref));
  const local = await localCopy(ref);
  if (local?.pending) return local.src;
  if (entry) { const src = await cachedDisplayImage(viewer, entry.url); if (src) return src; }
  return local?.src || "";
}

const withTimeout = <T,>(work: Promise<T>, ms: number): Promise<T> => new Promise<T>((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("ARENA_PHOTO_TIMEOUT")), ms);
  work.then(value => { clearTimeout(timer); resolve(value); }, error => { clearTimeout(timer); reject(error); });
});

/**
 * Confere na rede (no máximo a cada 90 s por veículo) e guarda a imagem. Devolve a imagem pronta para exibir, "" quando CONFIRMOU que o
 * veículo não tem foto publicada, ou null quando não deu para saber (sem conexão, tempo esgotado): aí vale o que já estava guardado.
 */
export function refreshVehiclePhoto(database: Firestore, ref: PhotoRef, force = false): Promise<string | null> {
  const viewer = displayImageViewer(), key = photoRefKey(ref), flightKey = viewer + "|" + key;
  const last = checked.get(flightKey);
  if (!force && last && Date.now() - last.at < RECHECK_MS) return Promise.resolve(last.found ? (peekVehiclePhoto(ref) || null) : "");
  if (typeof navigator !== "undefined" && navigator.onLine === false) return Promise.resolve(null);
  const running = flights.get(flightKey);
  if (running) return running;
  const task = (async (): Promise<string | null> => {
    let remote;
    try { remote = await withTimeout(lookupRemoteVehiclePhoto(database, { userId: ref.userId, vehicleId: ref.vehicleId, simulatorIds: ref.simulatorIds, vehicleName: ref.name }, viewer), REMOTE_TIMEOUT_MS); }
    catch { return null; }
    // foto nova ainda não publicada (só neste aparelho): vale a do aparelho, a da rede é a antiga
    const local = await localCopy(ref);
    if (local?.pending) return local.src;
    if (!remote) { forget(viewer, key); checked.set(flightKey, { at: Date.now(), found: false }); return ""; }
    remember(viewer, key, remote.url);
    const src = await cacheDisplayImage(viewer, remote.url); // baixa uma vez e guarda no disco; nas próximas visitas não há download
    checked.set(flightKey, { at: Date.now(), found: true });
    return src || remote.url;
  })();
  flights.set(flightKey, task);
  const clear = () => { if (flights.get(flightKey) === task) flights.delete(flightKey); };
  task.then(clear, clear);
  return task;
}

/** Só para testes: esquece o que foi conferido nesta sessão (o índice em disco continua). */
export function resetArenaPhotoSession(): void { checked.clear(); flights.clear(); indexes.clear(); }
