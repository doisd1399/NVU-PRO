/**
 * `firebase/storage` com os envios de arquivo observados pelo ícone de "carregando" (ver lib/activity.ts).
 * Mesmo comportamento do SDK: só se observa a promessa/tarefa devolvida.
 */
import { uploadBytes as sdkUploadBytes, uploadBytesResumable as sdkUploadBytesResumable, uploadString as sdkUploadString } from "@firebase/storage";
import { trackActivity } from "./activity";

export * from "@firebase/storage";

export const uploadBytes: typeof sdkUploadBytes = ((...args: unknown[]) => trackActivity((sdkUploadBytes as (...a: unknown[]) => Promise<unknown>)(...args))) as typeof sdkUploadBytes;
export const uploadString: typeof sdkUploadString = ((...args: unknown[]) => trackActivity((sdkUploadString as (...a: unknown[]) => Promise<unknown>)(...args))) as typeof sdkUploadString;
export const uploadBytesResumable: typeof sdkUploadBytesResumable = ((...args: unknown[]) => trackActivity((sdkUploadBytesResumable as (...a: unknown[]) => PromiseLike<unknown>)(...args))) as typeof sdkUploadBytesResumable;
