import { downloadPhotoBlob } from "./photoDownload";
import { lastUserInputAt } from "../lib/backgroundWork";

type Record = { key: string; viewerId: string; url: string; blob: Blob; savedAt: number; usedAt: number };
type Ready = Record & { src: string };
const MAX_ROWS = 192, MAX_BYTES = 64 * 1024 * 1024;
const memory = new Map<string, Ready>();
const flights = new Map<string, Promise<string>>();
const listeners = new Map<string, Set<() => void>>();
const viewerListeners = new Set<() => void>();
let viewer = "public", database: Promise<IDBDatabase> | undefined;
export const displayImageKey = (viewerId: string, url: string) => JSON.stringify([viewerId || "public", url]);
export const displayImageViewer = () => viewer;
export function subscribeDisplayViewer(listener: () => void) { viewerListeners.add(listener); return () => { viewerListeners.delete(listener); }; }
const remote = (url: string) => /^https?:\/\//i.test(url);

/**
 * B157 no aparelho: ao entrar no Ranking, 608 ms de script atribuídos ao fim de uma leitura do disco de imagens. Cada
 * foto que ficava pronta avisava a tela na hora, uma por uma, e esse aviso obrigava o React a redesenhar de imediato
 * (interrompendo o desenho da página que estava entrando e refazendo-o de uma vez, sem pausas).
 * Agora os avisos são juntados e entregues numa única vez, logo depois — esperando o toque ou o arraste entre páginas
 * terminar, por no máximo NOTIFY_MAX_WAIT_MS. As fotos continuam as mesmas; só o momento da troca é organizado.
 */
const NOTIFY_DELAY_MS = 32, NOTIFY_QUIET_MS = 150, NOTIFY_RETRY_MS = 80, NOTIFY_MAX_WAIT_MS = 400;
const pendingNotify = new Set<string>();
let notifyTimer: ReturnType<typeof setTimeout> | null = null;
let notifyQueuedAt = 0;
const clock = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
function userBusy() {
  const pager = typeof document !== "undefined" && document.documentElement.classList.contains("nvu-pager-active");
  return pager || clock() - lastUserInputAt() < NOTIFY_QUIET_MS;
}
function flushNotify() {
  notifyTimer = null;
  if (userBusy() && clock() - notifyQueuedAt < NOTIFY_MAX_WAIT_MS) { notifyTimer = setTimeout(flushNotify, NOTIFY_RETRY_MS); return; }
  const keys = [...pendingNotify];
  pendingNotify.clear();
  keys.forEach(key => listeners.get(key)?.forEach(listener => listener()));
}
function notify(key: string) {
  if (!listeners.get(key)?.size) return;
  pendingNotify.add(key);
  if (!notifyTimer) { notifyQueuedAt = clock(); notifyTimer = setTimeout(flushNotify, NOTIFY_DELAY_MS); }
}
function open(): Promise<IDBDatabase> {
  if (!database) database = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("nvu-display-images-v1", 1);
    let expired = false;
    const timer = setTimeout(() => { expired = true; reject(new Error("IMAGE_CACHE_TIMEOUT")); }, 2000);
    req.onupgradeneeded = () => { const s = req.result.createObjectStore("images", { keyPath: "key" }); s.createIndex("viewer", "viewerId"); };
    req.onsuccess = () => { if (expired) return req.result.close(); clearTimeout(timer); req.result.onversionchange = () => { req.result.close(); database = undefined; }; resolve(req.result); };
    req.onerror = req.onblocked = () => { clearTimeout(timer); reject(new Error("IMAGE_CACHE_UNAVAILABLE")); };
  }).catch(error => { database = undefined; throw error; });
  return database;
}
async function access<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore, result: (value: T) => void) => void): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("images", mode); let value: T;
    const timer = setTimeout(() => { try { tx.abort(); } catch { /* complete */ } reject(new Error("IMAGE_CACHE_TIMEOUT")); }, 2000);
    tx.oncomplete = () => { clearTimeout(timer); resolve(value); };
    tx.onerror = tx.onabort = () => { clearTimeout(timer); reject(new Error("IMAGE_CACHE_UNAVAILABLE")); };
    try { work(tx.objectStore("images"), result => { value = result; }); } catch (error) { clearTimeout(timer); reject(error); }
  });
}
function valid(row: Record | undefined, key: string): row is Record {
  return !!row && row.key === key && row.key === displayImageKey(row.viewerId, row.url)
    && row.blob instanceof Blob && row.blob.size > 0 && row.blob.size <= 10 * 1024 * 1024
    && /^image\//.test(row.blob.type) && Number.isFinite(row.savedAt);
}
function remember(row: Record): string {
  const old = memory.get(row.key);
  if (old && old.savedAt === row.savedAt) return old.src;
  const next = { ...row, src: URL.createObjectURL(row.blob) };
  memory.delete(row.key); memory.set(row.key, next);
  if (old) setTimeout(() => URL.revokeObjectURL(old.src), 30_000);
  for (const [key, value] of memory) {
    if (memory.size <= MAX_ROWS) break;
    if (listeners.get(key)?.size) continue;
    memory.delete(key); URL.revokeObjectURL(value.src);
  }
  notify(row.key);
  return next.src;
}
export function readDisplayImage(viewerId: string, url: string): string {
  const row = memory.get(displayImageKey(viewerId, url));
  return row?.src || "";
}
export function subscribeDisplayImage(viewerId: string, url: string, listener: () => void) {
  const key = displayImageKey(viewerId, url), set = listeners.get(key) || new Set();
  set.add(listener); listeners.set(key, set);
  return () => { set.delete(listener); if (!set.size) listeners.delete(key); };
}
const hydrations = new Map<string, Promise<void>>();
/** Resolves once the persisted copies of this viewer are in memory (or storage proved unavailable). */
export function displayImagesHydrated(viewerId: string): Promise<void> {
  return hydrations.get(viewerId || "public") || hydrateDisplayImages(viewerId || "public");
}
export function hydrateDisplayImages(viewerId: string): Promise<void> {
  // 1.0.710: uma única leitura do disco por usuário. Antes cada chamada repetia o getAll de até 192 imagens.
  const running = hydrations.get(viewerId);
  if (running) return running;
  const task = readPersistedImages(viewerId).then(ok => { if (!ok && hydrations.get(viewerId) === task) hydrations.delete(viewerId); });
  hydrations.set(viewerId, task);
  return task;
}
async function readPersistedImages(viewerId: string): Promise<boolean> {
  try {
    const rows = await access<Record[]>("readonly", (store, done) => { store.index("viewer").getAll(viewerId, MAX_ROWS).onsuccess = e => done((e.target as IDBRequest).result); });
    if (viewer !== viewerId) return false;
    rows.forEach(row => { if (valid(row, row.key)) remember(row); });
    return true;
  } catch { return false; /* Rendering works even when persistent storage is unavailable. */ }
}
export function activateDisplayViewer(viewerId: string) {
  const next = viewerId || "public";
  if (viewer !== next) {
    viewer = next;
    // Bytes stay on disk under the original owner; a new account cannot select them.
    for (const [key, row] of memory) if (row.viewerId !== next) { URL.revokeObjectURL(row.src); memory.delete(key); }
    // A memória do usuário anterior foi descartada; uma volta futura a ele precisa ler o disco de novo.
    for (const id of hydrations.keys()) if (id !== next) hydrations.delete(id);
    viewerListeners.forEach(listener => listener());
  }
  void hydrateDisplayImages(next);
}
async function save(row: Record): Promise<void> {
  try {
    await access<void>("readwrite", (store, done) => {
      store.put(row);
      store.getAll().onsuccess = e => {
        const rows = ((e.target as IDBRequest).result as Record[]).sort((a,b) => b.usedAt - a.usedAt);
        let bytes = 0;
        rows.forEach((r, index) => { bytes += r.blob.size; if (index >= MAX_ROWS || bytes > MAX_BYTES) store.delete(r.key); });
        done();
      };
    });
  } catch { /* Cache failure never prevents display or consumes the trip journal budget. */ }
}
let activeDownloads = 0;
const waiting: (() => void)[] = [];
/** Exact-URL bytes, shared by every page. Cached hits never require a network request. */
export async function cacheDisplayImage(viewerId: string, url: string, force = false): Promise<string> {
  if (!remote(url)) return url;
  const key = displayImageKey(viewerId, url), existing = flights.get(key);
  if (existing) return existing;
  const task = (async () => {
    let local: Record | undefined = memory.get(key);
    if (!local) {
      try { local = await access<Record>("readonly", (s, done) => { s.get(key).onsuccess = e => done((e.target as IDBRequest).result); }); } catch { /* optional */ }
    }
    const source = valid(local, key) ? remember(local) : "";
    // Versioned Firebase URLs change when edited. Revalidate mutable URLs daily in background.
    if (!force && local && source && (Date.now() - local.savedAt < 86_400_000 || /firebasestorage\.googleapis\.com/.test(url))) {
      if (Date.now() - local.usedAt > 60_000) void save({ ...local, usedAt: Date.now() });
      return source;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) return source || url;
    if (activeDownloads >= 2) await new Promise<void>(resolve => waiting.push(resolve)); else activeDownloads++;
    try {
      const blob = await downloadPhotoBlob(url, { preferCache: !force });
      const row = { key, viewerId, url, blob, savedAt: Date.now(), usedAt: Date.now() };
      await save(row);
      return viewer === viewerId ? remember(row) : source || url;
    } catch { return source || url; }
    finally { const next = waiting.shift(); if (next) next(); else activeDownloads--; }
  })();
  flights.set(key, task);
  try { return await task; } finally { if (flights.get(key) === task) flights.delete(key); }
}
/**
 * Só o que JÁ está guardado (memória ou disco), sem baixar nada: serve para mostrar a imagem na hora e para funcionar sem conexão.
 * Devolve "" quando a imagem ainda não foi guardada.
 */
export async function cachedDisplayImage(viewerId: string, url: string): Promise<string> {
  if (!remote(url)) return url;
  const key = displayImageKey(viewerId, url), hit = memory.get(key);
  if (hit) return hit.src;
  try {
    const row = await access<Record | undefined>("readonly", (s, done) => { s.get(key).onsuccess = e => done((e.target as IDBRequest).result); });
    return valid(row, key) && viewer === viewerId ? remember(row) : "";
  } catch { return ""; }
}
export async function repairDisplayImage(viewerId: string, url: string) {
  const key = displayImageKey(viewerId, url), row = memory.get(key);
  if (row) { URL.revokeObjectURL(row.src); memory.delete(key); }
  notify(key);
  try { await access<void>("readwrite", (s, done) => { s.delete(key); done(); }); } catch { /* optional */ }
  return cacheDisplayImage(viewerId, url, true);
}
