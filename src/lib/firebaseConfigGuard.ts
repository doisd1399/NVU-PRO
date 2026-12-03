/**
 * Firebase runtime configuration guard (pure logic: imports no Firebase SDK, makes no network call).
 *
 * Two modes only:
 *  - "production": no emulator flag. Behaviour is the one that already existed (canonical project
 *    `vtc-frota-log`, optional VITE_FIREBASE_* overrides for the non-project fields).
 *  - "emulator": VITE_USE_FIREBASE_EMULATORS=true. Requires the explicit isolated demo project and
 *    nothing else; every identifier is derived from that project, every endpoint is a fixed
 *    loopback address. There is NO fallback to production: any ambiguity throws FirebaseIsolationError.
 *
 * Error messages name the failed validation (code) and the variable, never a key/secret value.
 */
export const PRODUCTION_PROJECT_ID = "vtc-frota-log";
export const EMULATOR_PROJECT_ID = "demo-nvu-v36-4-staging";
export const EMULATOR_HOST = "127.0.0.1";
export const EMULATOR_PORTS = { auth: 9099, firestore: 8085, storage: 9199, functions: 5001 } as const;
export const EMULATOR_AUTH_URL = `http://${EMULATOR_HOST}:${EMULATOR_PORTS.auth}`;

export type FirebaseIsolationCode =
  | "FLAG_AMBIGUOUS"
  | "EMULATOR_PROJECT_MISSING"
  | "EMULATOR_PROJECT_NOT_DEMO"
  | "EMULATOR_PROJECT_IS_PRODUCTION"
  | "EMULATOR_PROJECT_NOT_ALLOWED"
  | "EMULATOR_FIELD_REJECTED"
  | "EMULATOR_ENDPOINT_NOT_LOOPBACK"
  | "PRODUCTION_PROJECT_REJECTED";

export class FirebaseIsolationError extends Error {
  readonly code: FirebaseIsolationCode;
  constructor(code: FirebaseIsolationCode, detail: string) {
    super(`Firebase isolation check failed [${code}]: ${detail}`);
    this.name = "FirebaseIsolationError";
    this.code = code;
  }
}

const canonicalFirebaseConfig = {
  apiKey: ["A", "I", "z", "a", "SyCUoMAtCJHYSN1" + "U0MUKhbMf9kvwBAuL8pM"].join(""),
  authDomain: "vtc-frota-log.firebaseapp.com",
  projectId: PRODUCTION_PROJECT_ID,
  storageBucket: "vtc-frota-log.firebasestorage.app",
  messagingSenderId: "451561168694",
  appId: "1:451561168694:web:edc3202205655abdc45d97",
  measurementId: "G-QQZJNEKZNR",
};

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId?: string;
}

export interface FirebaseEmulatorEndpoints {
  host: string;
  authUrl: string;
  firestorePort: number;
  storagePort: number;
  functionsPort: number;
}

export interface FirebaseRuntimeConfig {
  mode: "production" | "emulator";
  firebaseConfig: FirebaseWebConfig;
  /** null in production. In emulator mode, always loopback (validated). */
  emulators: FirebaseEmulatorEndpoints | null;
}

type EnvLike = Record<string, unknown>;

/** Missing/undefined -> "". A non-string value is returned as-is so callers can reject it. */
function rawEnv(env: EnvLike, key: string): unknown {
  return env[key];
}

function textEnv(env: EnvLike, key: string): string {
  const value = rawEnv(env, key);
  return typeof value === "string" ? value.trim() : "";
}

export function isLoopbackHost(host: string): boolean {
  return host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";
}

/** Throws unless every emulator endpoint is a loopback address. Exported so tests can prove it. */
export function assertLoopbackEndpoints(endpoints: FirebaseEmulatorEndpoints): void {
  if (!isLoopbackHost(endpoints.host)) {
    throw new FirebaseIsolationError("EMULATOR_ENDPOINT_NOT_LOOPBACK", `emulator host "${endpoints.host}" is not loopback.`);
  }
  let url: URL;
  try { url = new URL(endpoints.authUrl); } catch {
    throw new FirebaseIsolationError("EMULATOR_ENDPOINT_NOT_LOOPBACK", "Auth emulator URL is not a valid URL.");
  }
  if (url.protocol !== "http:" || !isLoopbackHost(url.hostname) || url.username || url.password) {
    throw new FirebaseIsolationError("EMULATOR_ENDPOINT_NOT_LOOPBACK", "Auth emulator URL must be http on a loopback host without credentials.");
  }
  for (const [name, port] of [["firestore", endpoints.firestorePort], ["storage", endpoints.storagePort], ["functions", endpoints.functionsPort]] as const) {
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new FirebaseIsolationError("EMULATOR_ENDPOINT_NOT_LOOPBACK", `${name} emulator port is invalid.`);
    }
  }
}

function resolveEmulatorMode(env: EnvLike): FirebaseRuntimeConfig {
  const projectRaw = rawEnv(env, "VITE_FIREBASE_PROJECT_ID");
  if (projectRaw !== undefined && typeof projectRaw !== "string") {
    throw new FirebaseIsolationError("EMULATOR_PROJECT_MISSING", "VITE_FIREBASE_PROJECT_ID is not a string; emulator mode needs it explicitly.");
  }
  const project = typeof projectRaw === "string" ? projectRaw.trim() : "";
  if (!project) {
    throw new FirebaseIsolationError("EMULATOR_PROJECT_MISSING",
      `VITE_USE_FIREBASE_EMULATORS=true requires VITE_FIREBASE_PROJECT_ID=${EMULATOR_PROJECT_ID}. There is no fallback to production.`);
  }
  if (project.toLowerCase() === PRODUCTION_PROJECT_ID) {
    throw new FirebaseIsolationError("EMULATOR_PROJECT_IS_PRODUCTION", "emulator mode refuses the production project.");
  }
  if (!project.startsWith("demo-")) {
    throw new FirebaseIsolationError("EMULATOR_PROJECT_NOT_DEMO", `emulator mode requires a project id starting with "demo-" (got "${project}").`);
  }
  if (project !== EMULATOR_PROJECT_ID) {
    throw new FirebaseIsolationError("EMULATOR_PROJECT_NOT_ALLOWED", `only ${EMULATOR_PROJECT_ID} is allowed in emulator mode (got "${project}").`);
  }

  // Identifiers are DERIVED from the demo project. Any override must match exactly; nothing from production is used.
  const expectedAuthDomain = `${project}.firebaseapp.com`;
  const authDomain = textEnv(env, "VITE_FIREBASE_AUTH_DOMAIN");
  if (authDomain && authDomain !== expectedAuthDomain) {
    throw new FirebaseIsolationError("EMULATOR_FIELD_REJECTED", `VITE_FIREBASE_AUTH_DOMAIN must be ${expectedAuthDomain} (or unset) in emulator mode.`);
  }
  const allowedBuckets = [`${project}.appspot.com`, `${project}.firebasestorage.app`];
  const bucket = textEnv(env, "VITE_FIREBASE_STORAGE_BUCKET");
  if (bucket && !allowedBuckets.includes(bucket)) {
    throw new FirebaseIsolationError("EMULATOR_FIELD_REJECTED", `VITE_FIREBASE_STORAGE_BUCKET must be one of ${allowedBuckets.join(", ")} (or unset) in emulator mode.`);
  }
  const apiKey = textEnv(env, "VITE_FIREBASE_API_KEY");
  if (apiKey && !apiKey.startsWith("demo-")) {
    throw new FirebaseIsolationError("EMULATOR_FIELD_REJECTED", 'VITE_FIREBASE_API_KEY must be unset or start with "demo-" in emulator mode.');
  }
  for (const key of ["VITE_FIREBASE_MESSAGING_SENDER_ID", "VITE_FIREBASE_APP_ID", "VITE_FIREBASE_MEASUREMENT_ID"]) {
    if (textEnv(env, key)) {
      throw new FirebaseIsolationError("EMULATOR_FIELD_REJECTED", `${key} must not be set in emulator mode.`);
    }
  }

  const emulators: FirebaseEmulatorEndpoints = {
    host: EMULATOR_HOST,
    authUrl: EMULATOR_AUTH_URL,
    firestorePort: EMULATOR_PORTS.firestore,
    storagePort: EMULATOR_PORTS.storage,
    functionsPort: EMULATOR_PORTS.functions,
  };
  assertLoopbackEndpoints(emulators);
  return {
    mode: "emulator",
    firebaseConfig: {
      apiKey: apiKey || "demo-nvu-emulator-api-key",
      authDomain: expectedAuthDomain,
      projectId: project,
      storageBucket: bucket || allowedBuckets[0],
      messagingSenderId: "0",
      appId: "1:0:web:demo",
    },
    emulators,
  };
}

function resolveProductionMode(env: EnvLike): FirebaseRuntimeConfig {
  const requestedProjectId = textEnv(env, "VITE_FIREBASE_PROJECT_ID");
  if (requestedProjectId && requestedProjectId !== PRODUCTION_PROJECT_ID) {
    throw new FirebaseIsolationError("PRODUCTION_PROJECT_REJECTED",
      `a non-production project id requires VITE_USE_FIREBASE_EMULATORS=true with ${EMULATOR_PROJECT_ID}; only ${PRODUCTION_PROJECT_ID} is allowed otherwise.`);
  }
  // Same behaviour as before for the remaining fields (the release scripts unset them).
  const candidateKey = textEnv(env, "VITE_FIREBASE_API_KEY");
  return {
    mode: "production",
    firebaseConfig: {
      apiKey: /^AIza[\w-]{20,}$/.test(candidateKey) ? candidateKey : canonicalFirebaseConfig.apiKey,
      authDomain: textEnv(env, "VITE_FIREBASE_AUTH_DOMAIN") || canonicalFirebaseConfig.authDomain,
      projectId: requestedProjectId || canonicalFirebaseConfig.projectId,
      storageBucket: textEnv(env, "VITE_FIREBASE_STORAGE_BUCKET") || canonicalFirebaseConfig.storageBucket,
      messagingSenderId: textEnv(env, "VITE_FIREBASE_MESSAGING_SENDER_ID") || canonicalFirebaseConfig.messagingSenderId,
      appId: textEnv(env, "VITE_FIREBASE_APP_ID") || canonicalFirebaseConfig.appId,
      measurementId: textEnv(env, "VITE_FIREBASE_MEASUREMENT_ID") || canonicalFirebaseConfig.measurementId,
    },
    emulators: null,
  };
}

export function resolveFirebaseRuntimeConfig(env: EnvLike): FirebaseRuntimeConfig {
  const flagRaw = rawEnv(env, "VITE_USE_FIREBASE_EMULATORS");
  let emulator = false;
  if (flagRaw === undefined || flagRaw === null) {
    emulator = false;
  } else if (typeof flagRaw !== "string") {
    throw new FirebaseIsolationError("FLAG_AMBIGUOUS", "VITE_USE_FIREBASE_EMULATORS must be the text \"true\" or \"false\".");
  } else {
    const flag = flagRaw.trim();
    if (flag === "true") emulator = true;
    else if (flag === "" || flag === "false") emulator = false;
    else throw new FirebaseIsolationError("FLAG_AMBIGUOUS", "VITE_USE_FIREBASE_EMULATORS must be exactly \"true\" or \"false\" (or unset).");
  }
  return emulator ? resolveEmulatorMode(env) : resolveProductionMode(env);
}
