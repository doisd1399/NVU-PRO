/**
 * `firebase/firestore` com as gravações observadas pelo ícone de "carregando" (ver lib/activity.ts). Tudo o mais é
 * reexportado sem mudança. O build usa este arquivo no lugar de `firebase/firestore` (alias no vite.config.ts); o
 * comportamento das funções é idêntico: só se observa a promessa que elas devolvem.
 */
import {
  addDoc as sdkAddDoc, deleteDoc as sdkDeleteDoc, runTransaction as sdkRunTransaction, setDoc as sdkSetDoc,
  updateDoc as sdkUpdateDoc, writeBatch as sdkWriteBatch,
} from "@firebase/firestore";
import { trackActivity } from "./activity";

export * from "@firebase/firestore";

export const setDoc: typeof sdkSetDoc = ((...args: unknown[]) => trackActivity((sdkSetDoc as (...a: unknown[]) => Promise<void>)(...args))) as typeof sdkSetDoc;
export const updateDoc: typeof sdkUpdateDoc = ((...args: unknown[]) => trackActivity((sdkUpdateDoc as (...a: unknown[]) => Promise<void>)(...args))) as typeof sdkUpdateDoc;
export const deleteDoc: typeof sdkDeleteDoc = ((...args: unknown[]) => trackActivity((sdkDeleteDoc as (...a: unknown[]) => Promise<void>)(...args))) as typeof sdkDeleteDoc;
export const addDoc: typeof sdkAddDoc = ((...args: unknown[]) => trackActivity((sdkAddDoc as (...a: unknown[]) => Promise<unknown>)(...args))) as typeof sdkAddDoc;
export const runTransaction: typeof sdkRunTransaction = ((...args: unknown[]) => trackActivity((sdkRunTransaction as (...a: unknown[]) => Promise<unknown>)(...args))) as typeof sdkRunTransaction;
export const writeBatch: typeof sdkWriteBatch = ((...args: unknown[]) => {
  const batch = (sdkWriteBatch as (...a: unknown[]) => ReturnType<typeof sdkWriteBatch>)(...args);
  const commit = batch.commit.bind(batch);
  batch.commit = () => trackActivity(commit());
  return batch;
}) as typeof sdkWriteBatch;
