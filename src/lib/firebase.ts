import { initializeApp } from "firebase/app";
import { browserLocalPersistence, connectAuthEmulator, getAuth, setPersistence } from "firebase/auth";
import {
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  connectFirestoreEmulator,
  disableNetwork,
  type Firestore,
} from "firebase/firestore";
import { connectStorageEmulator, getStorage } from "firebase/storage";
import { connectFunctionsEmulator, getFunctions } from "firebase/functions";
import { resolveFirebaseRuntimeConfig } from "./firebaseConfigGuard";

// All environment validation (emulator flag, demo project, derived identifiers, loopback endpoints)
// lives in firebaseConfigGuard.ts, which fails closed: it throws instead of falling back to production.
const runtimeConfig = resolveFirebaseRuntimeConfig((import.meta.env || {}) as Record<string, unknown>);
const firebaseConfig = runtimeConfig.firebaseConfig;
const emulatorEndpoints = runtimeConfig.emulators;
const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
if (emulatorEndpoints) {
  connectAuthEmulator(auth, emulatorEndpoints.authUrl, { disableWarnings: true });
}
// Explicitly preserve Firebase Auth across WebView/browser restarts. An
// explicit logOutApp() remains the only path that clears the Auth session.
// Windows uses the same local persistence as Android: restoring the session
// from the Google token vault needs the network, so with memory-only Auth the
// desktop app could not even open offline. The Firebase session now lives in the
// per-user app data folder; signing out clears it.
export const authPersistenceReady: Promise<boolean> = setPersistence(
  auth,
  browserLocalPersistence,
)
  .then(() => true)
  .catch((error) => {
    console.warn("[NVU Auth] local persistence unavailable", error);
    return false;
  });
let db: Firestore;
try {
  // Firestore persistence is intentionally disabled here. The previous
  // IndexedDB-backed cache could initialize successfully and then throw an
  // uncaught QuotaExceededError while persisting query targets. That async
  // failure reached the root boundary and was incorrectly shown as a session
  // failure. Auth persistence and the app's bounded first-paint caches remain
  // available; Firestore itself uses the SDK's safe in-memory cache.
  db = initializeFirestore(app, {
    localCache: memoryLocalCache(),
  });
} catch (error) {
  // Keep one Firestore instance even if a hot-reload or host integration has
  // already initialized it. Never let cache initialization block Auth/routes.
  console.warn("[NVU Firestore] memory cache initialization reused existing instance", error);
  db = getFirestore(app);
}
export { db };
export const storage = getStorage(app);
export const functions = getFunctions(app, "us-central1");
if (emulatorEndpoints) {
  connectFirestoreEmulator(db, emulatorEndpoints.host, emulatorEndpoints.firestorePort);
  connectStorageEmulator(storage, emulatorEndpoints.host, emulatorEndpoints.storagePort);
  connectFunctionsEmulator(functions, emulatorEndpoints.host, emulatorEndpoints.functionsPort);
}

/**
 * B166: teste automático de fluidez (Painel Sênior › Medições de desempenho). A rodada "só dados salvos" abre o app com
 * o Firestore desligado, antes de qualquer escuta, para medir só o desenho das páginas. A marca vale para uma abertura
 * (é apagada aqui) e o teste religa o Firestore ao terminar; se o app fechar no meio, a abertura seguinte já é normal.
 */
try {
  if (typeof window !== "undefined" && window.localStorage.getItem("nvu.perf.autotest.offline") === "1") {
    window.localStorage.removeItem("nvu.perf.autotest.offline");
    void disableNetwork(db).catch(() => undefined);
  }
} catch {
  // Medição opcional.
}
